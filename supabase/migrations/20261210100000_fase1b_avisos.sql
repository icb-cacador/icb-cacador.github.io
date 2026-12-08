-- =====================================================================
-- Fase 1B, Etapa 1 — Avisos oficiais e preferências de notificação
-- =====================================================================

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('avisos', 'publicar_todos', '{pastor,adm}', '{}', 'Publicar avisos para a igreja toda e para qualquer grupo');

-- ---------------------------------------------------------------------
-- Público de um grupo: ele e os grupos abaixo (rede → supervisão → GCs)
-- ---------------------------------------------------------------------
create or replace function public.grupo_e_abaixo(g uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with recursive arvore(id, nivel) as (
    select id, 0 from public.grupos where id = g
    union all
    select f.id, a.nivel + 1 from public.grupos f join arvore a on f.pai_id = a.id where a.nivel < 5
  )
  select id from arvore
$$;

-- Participantes e liderança do grupo (e dos grupos abaixo dele)
create or replace function public.pessoas_do_publico(g uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select gm.pessoa_id from public.grupo_membros gm
   where gm.grupo_id in (select public.grupo_e_abaixo(g)) and gm.status = 'ativo' and gm.saiu_em is null
  union
  select f.pessoa_id from public.funcoes f
   where f.grupo_id in (select public.grupo_e_abaixo(g))
     and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
  union
  -- supervisão dos grupos acima (quem cuida do grupo também fica sabendo)
  select f.pessoa_id from public.funcoes f
   where f.funcao = 'supervisor'
     and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
     and f.grupo_id in (with recursive acima(id, pai, nivel) as (
                          select id, pai_id, 0 from public.grupos where id = g
                          union all
                          select gr.id, gr.pai_id, a.nivel + 1 from public.grupos gr join acima a on gr.id = a.pai where a.nivel < 5)
                        select id from acima)
$$;

-- Só a liderança do público (nulo = toda a liderança da igreja, pastores e ADM)
create or replace function public.lideranca_do_publico(g uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select f.pessoa_id from public.funcoes f
   where f.funcao in ('lider', 'colider', 'supervisor')
     and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
     and (g is null or f.grupo_id in (select public.grupo_e_abaixo(g)))
  union
  select p.pessoa_id from public.pessoas_do_publico(g) p(pessoa_id)
   where g is not null and exists (select 1 from public.funcoes f where f.pessoa_id = p.pessoa_id and f.funcao = 'supervisor'
                                     and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))
  union
  select id from public.pessoas where g is null and papel in ('pastor', 'adm') and ativo
$$;

-- Posso avisar este grupo? (nulo = igreja toda)
create or replace function public.pode_avisar(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_permissao('avisos', 'publicar_todos')
      or (g is not null and (
            public.lidera_grupo(g)
            or exists (select 1 from public.funcoes f
                        where f.pessoa_id = public.eu() and f.grupo_id = g and f.funcao = 'supervisor'
                          and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))))
$$;

-- Vejo os avisos deste grupo? (nulo = igreja toda: todos os logados)
create or replace function public.ve_avisos_do_grupo(g uuid, so_lideranca boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null
     and (public.pode_avisar(g)
          or case when so_lideranca then public.eu() in (select public.lideranca_do_publico(g))
                  else g is null or public.eu() in (select public.pessoas_do_publico(g)) end)
$$;

-- ---------------------------------------------------------------------
-- Avisos
-- ---------------------------------------------------------------------
create table public.avisos (
  id            uuid primary key default gen_random_uuid(),
  titulo        text not null check (length(trim(titulo)) between 1 and 80),
  texto         text not null check (length(trim(texto)) between 1 and 2000),
  link          text check (link is null or link ~ '^https://'),
  grupo_id      uuid references public.grupos (id) on delete cascade,
  so_lideranca  boolean not null default false,
  fixado_ate    date,
  enviar_push   boolean not null default true,
  publicar_em   timestamptz not null default now(),
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index avisos_publicar_idx on public.avisos (publicar_em desc);
create index avisos_grupo_idx on public.avisos (grupo_id);
create trigger avisos_atualizado before update on public.avisos
  for each row execute function public.tocar_atualizado_em();

alter table public.avisos enable row level security;
create policy avisos_ver on public.avisos for select
  using (public.ve_avisos_do_grupo(grupo_id, so_lideranca) and (publicar_em <= now() or public.pode_avisar(grupo_id)));
create policy avisos_criar on public.avisos for insert
  with check (public.pode_avisar(grupo_id) and criado_por = public.eu());
create policy avisos_editar on public.avisos for update
  using (public.pode_avisar(grupo_id) and (criado_por = public.eu() or public.tem_permissao('avisos', 'publicar_todos')))
  with check (public.pode_avisar(grupo_id));
create policy avisos_apagar on public.avisos for delete
  using (criado_por = public.eu() or public.tem_permissao('avisos', 'publicar_todos'));
grant select, insert, update, delete on public.avisos to authenticated;

create trigger auditar_avisos after insert or update or delete on public.avisos
  for each row execute function public.auditar_alteracao();

-- ---------------------------------------------------------------------
-- Fila: público "grupo" e entregas por pessoa (para o horário de silêncio)
-- ---------------------------------------------------------------------
alter table public.notificacoes add column grupo_id uuid references public.grupos (id) on delete set null;
alter table public.notificacoes add column so_lideranca boolean not null default false;
alter table public.notificacoes drop constraint notificacoes_publico_check;
alter table public.notificacoes add constraint notificacoes_publico_check
  check (publico in ('todos', 'lideres_gc', 'pessoas', 'grupo'));

create table public.notificacao_entregas (
  notificacao_id uuid not null references public.notificacoes (id) on delete cascade,
  pessoa_id      uuid not null references public.pessoas (id) on delete cascade,
  entregue_em    timestamptz not null default now(),
  primary key (notificacao_id, pessoa_id)
);
alter table public.notificacao_entregas enable row level security;
revoke all on public.notificacao_entregas from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Preferências: categorias (ausente = ligada) e horário de silêncio
-- ---------------------------------------------------------------------
create table public.preferencias_notificacao (
  pessoa_id       uuid primary key references public.pessoas (id) on delete cascade default public.eu(),
  categorias      jsonb not null default '{}'::jsonb check (jsonb_typeof(categorias) = 'object'),
  silencio        boolean not null default true,
  silencio_inicio time not null default '22:00',
  silencio_fim    time not null default '07:00',
  atualizado_em   timestamptz not null default now()
);
create trigger preferencias_notificacao_atualizado before update on public.preferencias_notificacao
  for each row execute function public.tocar_atualizado_em();
alter table public.preferencias_notificacao enable row level security;
create policy preferencias_minhas on public.preferencias_notificacao for all
  using (pessoa_id = public.eu()) with check (pessoa_id = public.eu());
grant select, insert, update on public.preferencias_notificacao to authenticated;

create or replace function public.categoria_notificacao(p_origem text)
returns text language sql immutable as $$
  select case p_origem
    when 'aviso' then 'avisos' when 'ministracao' then 'culto'
    when 'gc_material' then 'estudo_gc' when 'familia' then 'familia' else 'outros' end
$$;

-- A pessoa está no horário de silêncio agora? (sem preferência = 22:00 às 07:00)
create or replace function public.em_silencio(p uuid, t timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(pr.silencio, true) and (
    case when coalesce(pr.silencio_inicio, '22:00') <= coalesce(pr.silencio_fim, '07:00')
      then (t at time zone 'America/Sao_Paulo')::time >= coalesce(pr.silencio_inicio, '22:00')
       and (t at time zone 'America/Sao_Paulo')::time <  coalesce(pr.silencio_fim, '07:00')
      else (t at time zone 'America/Sao_Paulo')::time >= coalesce(pr.silencio_inicio, '22:00')
        or (t at time zone 'America/Sao_Paulo')::time <  coalesce(pr.silencio_fim, '07:00') end)
  from (select 1) x
  left join public.preferencias_notificacao pr on pr.pessoa_id = p
$$;

-- Quem deve receber (independente de silêncio e de já ter recebido)
create or replace function public.publico_da_notificacao(p_notificacao uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id
    from public.notificacoes n
    join public.pessoas p on p.ativo and p.exclusao_solicitada_em is null
    left join public.preferencias_notificacao pr on pr.pessoa_id = p.id
   where n.id = p_notificacao
     and coalesce((pr.categorias ->> public.categoria_notificacao(n.origem))::boolean, true)
     and case n.publico
           when 'todos' then not n.so_lideranca or p.id in (select public.lideranca_do_publico(null))
           when 'lideres_gc' then p.papel in ('pastor', 'adm') or public.lidera_algum_gc(p.id)
           when 'pessoas' then p.id = any (coalesce(n.pessoas, '{}'))
           when 'grupo' then case when n.so_lideranca then p.id in (select public.lideranca_do_publico(n.grupo_id))
                                  else p.id in (select public.pessoas_do_publico(n.grupo_id)) end
         end
$$;

-- Aparelhos que recebem agora: fora do silêncio e que ainda não receberam
drop function public.push_destinos(uuid);
create function public.push_destinos(p_notificacao uuid)
returns table (inscricao_id uuid, pessoa_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select i.id, i.pessoa_id, i.endpoint, i.p256dh, i.auth
    from public.publico_da_notificacao(p_notificacao) alvo(id)
    join public.push_inscricoes i on i.pessoa_id = alvo.id
   where not public.em_silencio(alvo.id)
     and not exists (select 1 from public.notificacao_entregas e
                      where e.notificacao_id = p_notificacao and e.pessoa_id = alvo.id)
$$;

drop function public.push_concluir(uuid, int, int, uuid[]);
-- Horário original de cada notificação (para desistir depois de 20 h)
alter table public.notificacoes add column criada_para timestamptz;
update public.notificacoes set criada_para = agendada_para;
create or replace function public.guardar_horario_original()
returns trigger language plpgsql as $$
begin
  new.criada_para := coalesce(new.criada_para, new.agendada_para);
  return new;
end $$;
create trigger notificacoes_horario_original before insert on public.notificacoes
  for each row execute function public.guardar_horario_original();

-- Registra quem recebeu. Se alguém ficou para depois (silêncio), volta para a fila em 15 min.
create or replace function public.push_concluir(p_notificacao uuid, p_enviados int, p_falhas int,
                                                p_remover uuid[], p_pessoas uuid[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare v_falta boolean;
begin
  insert into public.notificacao_entregas (notificacao_id, pessoa_id)
    select p_notificacao, x from unnest(coalesce(p_pessoas, '{}')) x
    on conflict do nothing;
  delete from public.push_inscricoes where id = any (coalesce(p_remover, '{}'));
  select exists (
    select 1 from public.publico_da_notificacao(p_notificacao) alvo(id)
     where exists (select 1 from public.push_inscricoes i where i.pessoa_id = alvo.id)
       and not exists (select 1 from public.notificacao_entregas e
                        where e.notificacao_id = p_notificacao and e.pessoa_id = alvo.id))
    and (select coalesce(criada_para, agendada_para) > now() - interval '20 hours'
           from public.notificacoes where id = p_notificacao)
  into v_falta;
  update public.notificacoes
     set enviados = enviados + p_enviados, falhas = falhas + p_falhas,
         status = case when v_falta then 'agendada' else 'enviada' end,
         agendada_para = case when v_falta then now() + interval '15 minutes' else agendada_para end,
         enviada_em = case when v_falta then enviada_em else now() end
   where id = p_notificacao;
end $$;

-- ---------------------------------------------------------------------
-- Aviso publicado → notificação (respeita o agendamento)
-- ---------------------------------------------------------------------
create or replace function public.avisar_aviso()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_corpo text;
begin
  if tg_op = 'DELETE' then
    update public.notificacoes set status = 'cancelada'
     where origem = 'aviso' and origem_id = old.id and status = 'agendada';
    return old;
  end if;
  v_corpo := coalesce((select nome from public.grupos where id = new.grupo_id) || ' · ', '')
             || left(regexp_replace(new.texto, '\s+', ' ', 'g'), 180);
  update public.notificacoes
     set titulo = new.titulo, corpo = v_corpo, agendada_para = new.publicar_em, criada_para = new.publicar_em,
         status = case when new.enviar_push then 'agendada' else 'cancelada' end
   where origem = 'aviso' and origem_id = new.id and status = 'agendada'
     and not exists (select 1 from public.notificacao_entregas e where e.notificacao_id = notificacoes.id);
  if not found and new.enviar_push
     and not exists (select 1 from public.notificacoes where origem = 'aviso' and origem_id = new.id and status <> 'cancelada') then
    insert into public.notificacoes (titulo, corpo, url, publico, grupo_id, so_lideranca, agendada_para, origem, origem_id)
    values (new.titulo, v_corpo, '#/avisos/' || new.id, case when new.grupo_id is null then 'todos' else 'grupo' end,
            new.grupo_id, new.so_lideranca, new.publicar_em, 'aviso', new.id);
  end if;
  return new;
end $$;
create trigger avisar_aviso after insert or update of titulo, texto, publicar_em, enviar_push or delete on public.avisos
  for each row execute function public.avisar_aviso();

-- ---------------------------------------------------------------------
-- RPCs para as telas
-- ---------------------------------------------------------------------
-- Grupos para os quais posso mandar aviso
create or replace function public.grupos_que_posso_avisar()
returns table (id uuid, nome text, tipo public.tipo_grupo, pessoas int)
language sql stable security definer set search_path = public as $$
  select g.id, g.nome, g.tipo, (select count(*)::int from public.pessoas_do_publico(g.id))
    from public.grupos g
   where g.ativo and g.tipo <> 'igreja' and public.pode_avisar(g.id)
   order by case g.tipo when 'rede' then 0 when 'supervisao' then 1 when 'grupo_da_casa' then 2 else 3 end, g.nome
$$;

-- Avisos que vejo (com autor, grupo e situação do envio para quem publicou)
create or replace function public.avisos_lista(p_limite int default 50)
returns table (id uuid, titulo text, texto text, link text, grupo_id uuid, grupo text, so_lideranca boolean, fixado_ate date,
               enviar_push boolean, publicar_em timestamptz, autor text, autor_foto text, meu boolean,
               posso_editar boolean, push_status text, push_enviados int)
language sql stable security definer set search_path = public as $$
  select a.id, a.titulo, a.texto, a.link, a.grupo_id, g.nome, a.so_lideranca, a.fixado_ate, a.enviar_push, a.publicar_em,
         p.nome, p.foto_url, a.criado_por = public.eu(),
         public.pode_avisar(a.grupo_id) and (a.criado_por = public.eu() or public.tem_permissao('avisos', 'publicar_todos')),
         case when public.pode_avisar(a.grupo_id) then n.status end,
         case when public.pode_avisar(a.grupo_id) then n.enviados end
    from public.avisos a
    left join public.grupos g on g.id = a.grupo_id
    left join public.pessoas p on p.id = a.criado_por
    left join lateral (select status, enviados from public.notificacoes
                        where origem = 'aviso' and origem_id = a.id order by criado_em desc limit 1) n on true
   where public.ve_avisos_do_grupo(a.grupo_id, a.so_lideranca)
     and (a.publicar_em <= now() or public.pode_avisar(a.grupo_id))
   order by (a.fixado_ate >= current_date) desc nulls last, a.publicar_em desc
   limit least(greatest(coalesce(p_limite, 50), 1), 200)
$$;

alter function public.grupo_e_abaixo(uuid) set search_path = public;
alter function public.categoria_notificacao(text) set search_path = public;
alter function public.guardar_horario_original() set search_path = public;
alter function public.sem_acento(text) set search_path = public;
alter function public.publicacao_padrao_ministracao(date) set search_path = public;
alter function public.preparar_ministracao() set search_path = public;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.grupo_e_abaixo(uuid), public.pessoas_do_publico(uuid), public.lideranca_do_publico(uuid), public.pode_avisar(uuid), public.ve_avisos_do_grupo(uuid, boolean),
  public.categoria_notificacao(text), public.em_silencio(uuid, timestamptz), public.publico_da_notificacao(uuid),
  public.push_destinos(uuid), public.push_concluir(uuid, int, int, uuid[], uuid[]),
  public.guardar_horario_original(), public.avisar_aviso(), public.grupos_que_posso_avisar(), public.avisos_lista(int)
  from public, anon;
grant execute on function
  public.pode_avisar(uuid), public.ve_avisos_do_grupo(uuid, boolean), public.grupos_que_posso_avisar(), public.avisos_lista(int)
  to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.push_destinos(uuid), public.push_concluir(uuid, int, int, uuid[], uuid[]) to service_role;
  end if;
end $$;
