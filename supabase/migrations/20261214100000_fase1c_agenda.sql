-- =====================================================================
-- Fase 1C, Etapa 1 — Agenda
-- Cultos fixos (geram as datas sozinhos), eventos avulsos e o encontro de cada grupo.
-- Criam eventos: pastores, ADM e líderes de ministério/equipe (para qualquer público).
-- Cultos fixos: só pastores e ADM. Cada evento tem a tag de propósito (obrigatória).
-- =====================================================================

create or replace function public.categoria_notificacao(p_origem text)
returns text language sql immutable set search_path = public as $$
  select case p_origem
    when 'aviso' then 'avisos' when 'ministracao' then 'culto'
    when 'gc_material' then 'estudo_gc' when 'familia' then 'familia'
    when 'aniversario' then 'aniversarios'
    when 'oracao' then 'oracao' when 'oracao_pedido' then 'oracao'
    when 'mural' then 'mural' when 'mural_grupo' then 'mural'
    when 'chat' then 'chat'
    when 'evento' then 'agenda' when 'evento_cancelado' then 'agenda'
    else 'outros' end
$$;

-- "Hoje" no horário da igreja
create or replace function public.hoje_local()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- Data + hora local → instante
create or replace function public.instante_local(d date, t time)
returns timestamptz language sql immutable set search_path = public as $$
  select (d + t) at time zone 'America/Sao_Paulo'
$$;

-- ---------------------------------------------------------------------
-- Quem cria e quem vê
-- ---------------------------------------------------------------------
create or replace function public.pode_criar_evento()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor')
      or exists (select 1 from public.funcoes f join public.grupos g on g.id = f.grupo_id
                  where f.pessoa_id = public.eu() and f.funcao in ('lider', 'colider')
                    and g.tipo in ('ministerio', 'equipe') and g.ativo
                    and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))
$$;

-- publico: todos (todos os logados) | grupos (quem é dos grupos escolhidos, com a liderança) | lideranca
create or replace function public.ve_publico_evento(p_publico text, p_grupos uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null and (
    p_publico = 'todos'
    or public.tem_papel_minimo('pastor')
    or (p_publico = 'grupos' and exists (
          select 1 from unnest(coalesce(p_grupos, '{}')) g
           where public.pode_avisar(g) or public.eu() in (select public.pessoas_do_publico(g))))
    or (p_publico = 'lideranca' and public.eu() in (select public.lideranca_do_publico(null))))
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.eventos_fixos (
  id             uuid primary key default gen_random_uuid(),
  titulo         text not null check (length(trim(titulo)) between 1 and 120),
  descricao      text not null default '' check (length(descricao) <= 2000),
  tipo           text not null default 'culto' check (tipo in ('culto', 'reuniao', 'evento')),
  proposito      public.proposito not null,
  dia_semana     smallint not null check (dia_semana between 0 and 6), -- 0 = domingo
  horario        time not null,
  duracao_min    int not null default 120 check (duracao_min between 15 and 1440),
  -- semanal | so a primeira do mês | todas menos a primeira do mês
  regra          text not null default 'semanal' check (regra in ('semanal', 'primeira_do_mes', 'exceto_primeira')),
  local          text not null default '' check (length(local) <= 200),
  publico        text not null default 'todos' check (publico in ('todos', 'grupos', 'lideranca')),
  grupos         uuid[] not null default '{}',
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  check (publico <> 'grupos' or cardinality(grupos) > 0)
);
create trigger eventos_fixos_atualizado before update on public.eventos_fixos
  for each row execute function public.tocar_atualizado_em();

create table public.eventos (
  id              uuid primary key default gen_random_uuid(),
  fixo_id         uuid references public.eventos_fixos (id) on delete set null,
  data_fixa       date,               -- data da ocorrência de um culto fixo
  titulo          text not null check (length(trim(titulo)) between 1 and 120),
  descricao       text not null default '' check (length(descricao) <= 4000),
  tipo            text not null default 'evento' check (tipo in ('culto', 'reuniao', 'evento')),
  proposito       public.proposito not null,
  inicio          timestamptz not null,
  fim             timestamptz not null,
  local           text not null default '' check (length(local) <= 200),
  publico         text not null default 'todos' check (publico in ('todos', 'grupos', 'lideranca')),
  grupos          uuid[] not null default '{}',
  responsavel_id  uuid references public.pessoas (id) on delete set null default public.eu(),
  cancelado       boolean not null default false,
  editado         boolean not null default false, -- ocorrência de culto fixo mudada à mão
  avisar          boolean not null default true,
  criado_por      uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  check (fim >= inicio),
  check (publico <> 'grupos' or cardinality(grupos) > 0),
  unique (fixo_id, data_fixa)
);
create index eventos_inicio_idx on public.eventos (inicio);
create index eventos_grupos_idx on public.eventos using gin (grupos);
create trigger eventos_atualizado before update on public.eventos
  for each row execute function public.tocar_atualizado_em();

alter table public.eventos_fixos enable row level security;
alter table public.eventos enable row level security;

create or replace function public.edita_evento(p_criado_por uuid, p_responsavel uuid, p_fixo uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor')
      or (p_fixo is null and public.eu() is not null and public.eu() in (p_criado_por, p_responsavel))
$$;

create policy eventos_fixos_ver on public.eventos_fixos for select using (public.eu() is not null);
create policy eventos_fixos_gerir on public.eventos_fixos for all
  using (public.tem_papel_minimo('pastor')) with check (public.tem_papel_minimo('pastor'));

create policy eventos_ver on public.eventos for select
  using (public.ve_publico_evento(publico, grupos) or criado_por = public.eu() or responsavel_id = public.eu());
create policy eventos_criar on public.eventos for insert
  with check (fixo_id is null and criado_por = public.eu() and public.pode_criar_evento());
create policy eventos_editar on public.eventos for update
  using (public.edita_evento(criado_por, responsavel_id, fixo_id))
  with check (public.edita_evento(criado_por, responsavel_id, fixo_id));
create policy eventos_apagar on public.eventos for delete
  using (fixo_id is null and public.edita_evento(criado_por, responsavel_id, fixo_id));

-- Ocorrência de culto fixo mexida à mão não é mais sobrescrita pelo cadastro do fixo
create or replace function public.proteger_evento()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.modo_sistema() then
      new.cancelado := false;
      new.editado := false;
      new.criado_em := now();
    end if;
    return new;
  end if;
  if new.fixo_id is distinct from old.fixo_id or new.data_fixa is distinct from old.data_fixa
     or new.criado_por is distinct from old.criado_por or new.criado_em <> old.criado_em then
    raise exception 'Esses dados do evento não podem ser alterados.';
  end if;
  if not public.modo_sistema() and new.fixo_id is not null
     and (new.titulo, new.descricao, new.inicio, new.fim, new.local, new.tipo, new.proposito, new.publico, new.grupos)
         is distinct from (old.titulo, old.descricao, old.inicio, old.fim, old.local, old.tipo, old.proposito, old.publico, old.grupos) then
    new.editado := true;
  end if;
  return new;
end $$;
create trigger proteger_evento before insert or update on public.eventos
  for each row execute function public.proteger_evento();

-- ---------------------------------------------------------------------
-- Datas dos cultos fixos (próximas 12 semanas; roda todo dia e quando o cadastro muda)
-- ---------------------------------------------------------------------
create or replace function public.gerar_ocorrencias(p_fixo uuid default null, p_semanas int default 12)
returns int language plpgsql security definer set search_path = public as $$
declare f public.eventos_fixos; v_n int := 0; v_hoje date := public.hoje_local(); v_datas date[];
        v_antes text := coalesce(current_setting('icb.sistema', true), '');
begin
  perform set_config('icb.sistema', '1', true);
  for f in select * from public.eventos_fixos where p_fixo is null or id = p_fixo loop
    v_datas := case when not f.ativo then '{}'::date[] else array(
      select d::date from generate_series(v_hoje, v_hoje + p_semanas * 7, interval '1 day') d
       where extract(dow from d) = f.dia_semana
         and case f.regra when 'primeira_do_mes' then extract(day from d) <= 7
                          when 'exceto_primeira' then extract(day from d) > 7
                          else true end) end;
    -- datas futuras que não valem mais (e que ninguém mexeu à mão)
    delete from public.eventos
     where fixo_id = f.id and data_fixa >= v_hoje and not editado and not (data_fixa = any (v_datas));
    insert into public.eventos (fixo_id, data_fixa, titulo, descricao, tipo, proposito, inicio, fim, local,
                                publico, grupos, responsavel_id, criado_por, avisar)
    select f.id, d, f.titulo, f.descricao, f.tipo, f.proposito,
           public.instante_local(d, f.horario), public.instante_local(d, f.horario) + make_interval(mins => f.duracao_min),
           f.local, f.publico, f.grupos, null, null, false
      from unnest(v_datas) d
    on conflict (fixo_id, data_fixa) do update
       set titulo = excluded.titulo, descricao = excluded.descricao, tipo = excluded.tipo, proposito = excluded.proposito,
           inicio = excluded.inicio, fim = excluded.fim, local = excluded.local, publico = excluded.publico, grupos = excluded.grupos
     where not eventos.editado and eventos.data_fixa >= v_hoje;
    v_n := v_n + cardinality(v_datas);
  end loop;
  perform set_config('icb.sistema', v_antes, true);
  return v_n;
end $$;

create or replace function public.fixo_mudou()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.gerar_ocorrencias(new.id);
  return new;
end $$;
create trigger eventos_fixos_gerar after insert or update on public.eventos_fixos
  for each row execute function public.fixo_mudou();

-- Cultos e reuniões fixas da ICB Caçador
insert into public.eventos_fixos (titulo, tipo, proposito, dia_semana, horario, duracao_min, regra, local, descricao) values
  ('Culto de Celebração', 'culto', 'adoracao', 0, '09:30', 120, 'exceto_primeira', 'ICB Caçador · Rua Coronel Vidal Ramos, 386', ''),
  ('Culto de Santa Ceia', 'culto', 'adoracao', 0, '09:30', 120, 'primeira_do_mes', 'ICB Caçador · Rua Coronel Vidal Ramos, 386',
   'Primeiro domingo do mês: celebramos juntos a Ceia do Senhor.'),
  ('Reunião de Oração', 'culto', 'adoracao', 4, '15:30', 90, 'semanal', 'ICB Caçador · Rua Coronel Vidal Ramos, 386', ''),
  ('Oração e Louvor', 'culto', 'adoracao', 5, '19:30', 90, 'semanal', 'ICB Caçador · Rua Coronel Vidal Ramos, 386', '');

-- ---------------------------------------------------------------------
-- Notificações: evento novo e evento cancelado (para o público do evento)
-- ---------------------------------------------------------------------
create or replace function public.quando_evento(t timestamptz)
returns text language sql immutable set search_path = public as $$
  select (array['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'])[extract(dow from t at time zone 'America/Sao_Paulo')::int + 1]
         || ' ' || to_char(t at time zone 'America/Sao_Paulo', 'DD/MM')
         || ' às ' || replace(to_char(t at time zone 'America/Sao_Paulo', 'HH24"h"MI'), 'h00', 'h')
$$;

create or replace function public.notificar_evento(e public.eventos, p_titulo text, p_corpo text, p_origem text)
returns void language plpgsql security definer set search_path = public as $$
declare v_pessoas uuid[];
begin
  if e.publico = 'grupos' then
    v_pessoas := array(select distinct x from unnest(e.grupos) g, public.pessoas_do_publico(g) x);
    if cardinality(v_pessoas) = 0 then return; end if;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values (p_titulo, p_corpo, '#/agenda/' || e.id, 'pessoas', v_pessoas, p_origem, e.id);
  else
    insert into public.notificacoes (titulo, corpo, url, publico, so_lideranca, origem, origem_id)
    values (p_titulo, p_corpo, '#/agenda/' || e.id, 'todos', e.publico = 'lideranca', p_origem, e.id);
  end if;
end $$;

create or replace function public.avisar_evento()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.fixo_id is null and new.avisar and not new.cancelado and new.inicio > now() then
      perform public.notificar_evento(new, 'Novo na agenda: ' || new.titulo,
        public.quando_evento(new.inicio) || case when new.local <> '' then ' · ' || new.local else '' end, 'evento');
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    update public.notificacoes set status = 'cancelada' where origem = 'evento' and origem_id = old.id and status = 'agendada';
    return old;
  end if;
  if new.cancelado and not old.cancelado then
    update public.notificacoes set status = 'cancelada' where origem = 'evento' and origem_id = new.id and status = 'agendada';
    if new.inicio > now() and not public.modo_sistema() then
      perform public.notificar_evento(new, 'Cancelado: ' || new.titulo,
        'Não vai acontecer ' || public.quando_evento(new.inicio) || '.', 'evento_cancelado');
    end if;
  end if;
  return new;
end $$;
create trigger avisar_evento after insert or update of cancelado or delete on public.eventos
  for each row execute function public.avisar_evento();

-- ---------------------------------------------------------------------
-- Leitura
-- ---------------------------------------------------------------------
-- Agenda entre duas datas: eventos que vejo + o encontro dos grupos de que participo
create or replace function public.agenda(p_de date, p_ate date)
returns table (id uuid, origem text, tipo text, titulo text, inicio timestamptz, fim timestamptz, local text,
               proposito public.proposito, grupo_id uuid, grupo_tipo public.tipo_grupo, grupo text,
               cancelado boolean, publico text, fixo boolean, posso_editar boolean)
language sql stable security definer set search_path = public as $$
  with periodo as (
    select greatest(p_de, public.hoje_local() - 400) de, least(p_ate, greatest(p_de, public.hoje_local() - 400) + 120) ate
  )
  select e.id, 'evento', e.tipo, e.titulo, e.inicio, e.fim, e.local, e.proposito,
         case when cardinality(e.grupos) = 1 then e.grupos[1] end,
         (select g.tipo from public.grupos g where cardinality(e.grupos) = 1 and g.id = e.grupos[1]),
         (select string_agg(g.nome, ', ' order by g.nome) from public.grupos g where g.id = any (e.grupos)),
         e.cancelado, e.publico, e.fixo_id is not null,
         public.edita_evento(e.criado_por, e.responsavel_id, e.fixo_id)
    from public.eventos e, periodo pr
   where e.inicio >= public.instante_local(pr.de, '00:00') and e.inicio < public.instante_local(pr.ate + 1, '00:00')
     and (public.ve_publico_evento(e.publico, e.grupos) or e.criado_por = public.eu() or e.responsavel_id = public.eu())
  union all
  select g.id, 'grupo', 'reuniao',
         case g.tipo when 'grupo_da_casa' then 'Grupo da Casa ' || g.nome else g.nome end,
         public.instante_local(d::date, g.horario), public.instante_local(d::date, g.horario) + interval '2 hours',
         coalesce(nullif(g.endereco, ''), b.nome, ''),
         case g.tipo when 'grupo_da_casa' then 'comunhao'::public.proposito else 'servico'::public.proposito end,
         g.id, g.tipo, g.nome, false, 'grupos', true, false
    from public.grupos g
    left join public.bairros b on b.id = g.bairro_id
    cross join periodo pr
    cross join generate_series(pr.de, pr.ate, interval '1 day') d
   where g.ativo and g.tipo <> 'igreja' and g.dia_semana is not null and g.horario is not null
     and extract(dow from d) = g.dia_semana
     and (exists (select 1 from public.grupo_membros gm where gm.grupo_id = g.id and gm.pessoa_id = public.eu()
                     and gm.status = 'ativo' and gm.saiu_em is null)
          or exists (select 1 from public.funcoes f where f.grupo_id = g.id and f.pessoa_id = public.eu()
                        and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)))
   order by 5, 4
$$;

create or replace function public.evento_detalhe(p_evento uuid)
returns table (id uuid, tipo text, titulo text, descricao text, inicio timestamptz, fim timestamptz, local text,
               proposito public.proposito, publico text, grupos jsonb, responsavel_id uuid, responsavel text,
               responsavel_foto text, cancelado boolean, fixo boolean, editado boolean, avisar boolean, posso_editar boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.tipo, e.titulo, e.descricao, e.inicio, e.fim, e.local, e.proposito, e.publico,
         coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'tipo', g.tipo) order by g.nome)
                     from public.grupos g where g.id = any (e.grupos)), '[]'::jsonb),
         e.responsavel_id, p.nome, p.foto_url, e.cancelado, e.fixo_id is not null, e.editado, e.avisar,
         public.edita_evento(e.criado_por, e.responsavel_id, e.fixo_id)
    from public.eventos e
    left join public.pessoas p on p.id = e.responsavel_id
   where e.id = p_evento
     and (public.ve_publico_evento(e.publico, e.grupos) or e.criado_por = public.eu() or e.responsavel_id = public.eu())
$$;

-- Grupos que posso escolher como público (todos os ativos, menos a igreja)
create or replace function public.grupos_para_evento()
returns table (id uuid, nome text, tipo public.tipo_grupo)
language sql stable security definer set search_path = public as $$
  select g.id, g.nome, g.tipo from public.grupos g
   where public.pode_criar_evento() and g.ativo and g.tipo <> 'igreja'
   order by case g.tipo when 'ministerio' then 0 when 'equipe' then 1 when 'grupo_da_casa' then 2 else 3 end, g.nome
$$;

-- Para escolher o responsável (membros para cima)
create or replace function public.pessoas_para_responsavel(p_termo text default null)
returns table (id uuid, nome text, foto_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto_url from public.pessoas p
   where public.pode_criar_evento() and p.ativo
     and public.nivel_papel(p.papel) >= public.nivel_papel('membro')
     and (coalesce(trim(p_termo), '') = '' or public.sem_acento(p.nome) like '%' || public.sem_acento(trim(p_termo)) || '%')
   order by p.nome
   limit 30
$$;

-- ---------------------------------------------------------------------
-- Agendamento diário (onde existe pg_cron)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('gerar-agenda', '0 8 * * *', 'select public.gerar_ocorrencias()');
  end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.hoje_local(), public.instante_local(date, time), public.pode_criar_evento(), public.ve_publico_evento(text, uuid[]),
  public.edita_evento(uuid, uuid, uuid), public.proteger_evento(), public.gerar_ocorrencias(uuid, int), public.fixo_mudou(),
  public.quando_evento(timestamptz), public.notificar_evento(public.eventos, text, text, text), public.avisar_evento(),
  public.agenda(date, date), public.evento_detalhe(uuid), public.grupos_para_evento(), public.pessoas_para_responsavel(text)
  from public, anon;
grant execute on function
  public.hoje_local(), public.instante_local(date, time), public.pode_criar_evento(), public.ve_publico_evento(text, uuid[]),
  public.edita_evento(uuid, uuid, uuid), public.quando_evento(timestamptz),
  public.agenda(date, date), public.evento_detalhe(uuid), public.grupos_para_evento(), public.pessoas_para_responsavel(text)
  to authenticated;
revoke execute on function public.proteger_evento(), public.gerar_ocorrencias(uuid, int), public.fixo_mudou(),
  public.notificar_evento(public.eventos, text, text, text), public.avisar_evento() from authenticated;
grant select, insert, update, delete on public.eventos, public.eventos_fixos to authenticated;
