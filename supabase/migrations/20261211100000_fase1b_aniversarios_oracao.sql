-- =====================================================================
-- Fase 1B, Etapa 2 — Aniversariantes e pedidos de oração
-- =====================================================================

-- ---------------------------------------------------------------------
-- Categorias de notificação novas (Configurações → Notificações)
-- ---------------------------------------------------------------------
create or replace function public.categoria_notificacao(p_origem text)
returns text language sql immutable set search_path = public as $$
  select case p_origem
    when 'aviso' then 'avisos' when 'ministracao' then 'culto'
    when 'gc_material' then 'estudo_gc' when 'familia' then 'familia'
    when 'aniversario' then 'aniversarios'
    when 'oracao' then 'oracao' when 'oracao_pedido' then 'oracao'
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Grupos da Casa e liderança de uma pessoa
-- ---------------------------------------------------------------------
create or replace function public.gcs_da_pessoa(p uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select gm.grupo_id from public.grupo_membros gm
    join public.grupos g on g.id = gm.grupo_id and g.tipo = 'grupo_da_casa' and g.ativo
   where gm.pessoa_id = p and gm.status = 'ativo' and gm.saiu_em is null
  union
  select f.grupo_id from public.funcoes f
    join public.grupos g on g.id = f.grupo_id and g.tipo = 'grupo_da_casa' and g.ativo
   where f.pessoa_id = p and f.funcao in ('lider', 'colider', 'anfitriao')
     and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
$$;

-- Quem cuida da pessoa: líder, colíder e supervisão dos GCs dela, pastores e ADM (sem ela mesma)
create or replace function public.lideranca_da_pessoa(p uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select x from (
    select l.pessoa_id from public.gcs_da_pessoa(p) g(id)
      cross join lateral public.lideranca_do_publico(g.id) l(pessoa_id)
    union
    select id from public.pessoas where papel in ('pastor', 'adm') and ativo
  ) t(x)
  where x <> p
$$;

-- =====================================================================
-- 1. Aniversariantes
-- =====================================================================
insert into public.configuracoes (chave, valor, descricao, publico) values
  ('aniversarios', '{"publico": "gc_lideranca", "parabens": true}',
   'Notificação de aniversário às 08:00. publico: gc_lideranca, lideranca, todos ou ninguem. parabens: o aniversariante recebe uma mensagem.', false);

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('aniversarios', 'configurar', '{pastor,adm}', '{}', 'Escolher quem recebe a notificação de aniversário');

-- Data do aniversário num ano (29/02 vira 28/02 nos anos que não são bissextos)
create or replace function public.data_aniversario(n date, ano int)
returns date language sql immutable set search_path = public as $$
  select case when extract(month from n) = 2 and extract(day from n) = 29
               and not (ano % 4 = 0 and (ano % 100 <> 0 or ano % 400 = 0))
              then make_date(ano, 2, 28)
              else make_date(ano, extract(month from n)::int, extract(day from n)::int) end
$$;

create or replace function public.proximo_aniversario(n date, de date)
returns date language sql immutable set search_path = public as $$
  select case when d >= de then d else public.data_aniversario(n, extract(year from de)::int + 1) end
    from (select public.data_aniversario(n, extract(year from de)::int) d) x
$$;

-- Quem entra na lista: adultos ativos com data de nascimento, membros ou participantes de GC
create or replace function public.entra_nos_aniversariantes(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pessoas x
                  where x.id = p and x.ativo and not x.crianca and x.nascimento is not null
                    and x.exclusao_solicitada_em is null
                    and (x.papel <> 'visitante' or exists (select 1 from public.gcs_da_pessoa(p))))
$$;

-- Vejo o aniversário desta pessoa? (privacidade: "mostrar meu aniversário")
create or replace function public.ve_aniversario(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null and (
       p = public.eu()
    or public.tem_papel_minimo('pastor')
    or public.eu() in (select public.lideranca_da_pessoa(p))
    or (public.tem_papel_minimo('membro')
        and coalesce((select (privacidade ->> 'aniversario')::boolean from public.pessoas where id = p), true)))
$$;

-- Aniversariantes de um período (p_de + p_dias), opcionalmente só de alguns grupos
create or replace function public.aniversariantes(p_de date, p_dias int, p_grupos uuid[] default null)
returns table (pessoa_id uuid, nome text, foto_url text, data date, hoje boolean, grupos text, celular text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto_url, a.data,
         a.data = (now() at time zone 'America/Sao_Paulo')::date,
         (select string_agg(g.nome, ', ' order by g.nome) from public.grupos g where g.id in (select public.gcs_da_pessoa(p.id))),
         case when p.id = public.eu() or public.tem_papel_minimo('pastor')
                or public.eu() in (select public.lideranca_da_pessoa(p.id))
                or coalesce((p.privacidade ->> 'telefone')::boolean, false)
              then p.celular end
    from public.pessoas p
    cross join lateral (select public.proximo_aniversario(p.nascimento, p_de) as data) a
   where public.entra_nos_aniversariantes(p.id)
     and a.data <= p_de + least(greatest(coalesce(p_dias, 0), 0), 366)
     and public.ve_aniversario(p.id)
     and (p_grupos is null or cardinality(p_grupos) = 0
          or exists (select 1 from unnest(p_grupos) g
                      where p.id in (select public.pessoas_do_publico(g))))
   order by a.data, p.nome
$$;

-- Configuração de quem recebe a notificação (pastor/ADM)
create or replace function public.configurar_aniversarios(p_publico text, p_parabens boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('aniversarios', 'configurar') then
    raise exception 'Sem permissão para configurar os aniversários.';
  end if;
  if p_publico not in ('gc_lideranca', 'lideranca', 'todos', 'ninguem') then
    raise exception 'Opção inválida.';
  end if;
  update public.configuracoes
     set valor = jsonb_build_object('publico', p_publico, 'parabens', coalesce(p_parabens, true))
   where chave = 'aniversarios';
end $$;

-- Todo dia às 08:00: parabéns ao aniversariante e aviso para quem cuida dele
create or replace function public.agendar_aniversarios(p_dia date default (now() at time zone 'America/Sao_Paulo')::date)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb; v_publico text; v_parabens boolean; r record; v_alvo uuid[];
  v_total int := 0; v_nomes text[] := '{}'; v_ids uuid[] := '{}';
begin
  select valor into v_cfg from public.configuracoes where chave = 'aniversarios';
  v_publico := coalesce(v_cfg ->> 'publico', 'gc_lideranca');
  v_parabens := coalesce((v_cfg ->> 'parabens')::boolean, true);

  for r in
    select p.id, p.nome, split_part(trim(p.nome), ' ', 1) as primeiro,
           coalesce((p.privacidade ->> 'aniversario')::boolean, true) as mostrar
      from public.pessoas p
     where public.entra_nos_aniversariantes(p.id)
       and public.data_aniversario(p.nascimento, extract(year from p_dia)::int) = p_dia
     order by p.nome
  loop
    if v_parabens and not exists (select 1 from public.notificacoes
                                   where origem = 'parabens' and origem_id = r.id and criado_em > now() - interval '20 hours') then
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
      values ('Feliz aniversário, ' || r.primeiro || '! 🎉',
              'A família ICB Caçador celebra a sua vida hoje. Que Deus te abençoe muito!',
              '#/', 'pessoas', array[r.id], 'parabens', r.id);
      v_total := v_total + 1;
    end if;

    if r.mostrar and v_publico in ('gc_lideranca', 'lideranca')
       and not exists (select 1 from public.notificacoes
                        where origem = 'aniversario' and origem_id = r.id and criado_em > now() - interval '20 hours') then
      v_alvo := array(
        select x from (
          select l from public.lideranca_da_pessoa(r.id) l
          union
          select pd.x from public.gcs_da_pessoa(r.id) g(id)
            cross join lateral public.pessoas_do_publico(g.id) pd(x)
           where v_publico = 'gc_lideranca'
        ) t(x) where x <> r.id);
      if cardinality(v_alvo) > 0 then
        insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
        values ('Hoje é aniversário de ' || r.nome || ' 🎂', 'Que tal mandar uma mensagem de parabéns?',
                '#/aniversariantes', 'pessoas', v_alvo, 'aniversario', r.id);
        v_total := v_total + 1;
      end if;
    end if;

    if r.mostrar then
      v_nomes := v_nomes || r.nome;
      v_ids := v_ids || r.id;
    end if;
  end loop;

  -- Igreja toda: uma notificação só, com todos os aniversariantes do dia
  if v_publico = 'todos' and cardinality(v_nomes) > 0
     and not exists (select 1 from public.notificacoes
                      where origem = 'aniversario' and origem_id is null and criado_em > now() - interval '20 hours') then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem)
    values (case when cardinality(v_nomes) = 1 then 'Hoje é aniversário de ' || v_nomes[1] || ' 🎂'
                 else 'Aniversariantes de hoje 🎂' end,
            case when cardinality(v_nomes) = 1 then 'Que tal mandar uma mensagem de parabéns?'
                 else array_to_string(v_nomes, ', ') end,
            '#/aniversariantes', 'pessoas',
            array(select id from public.pessoas where ativo and papel <> 'visitante' and id <> all (v_ids)),
            'aniversario');
    v_total := v_total + 1;
  end if;
  return v_total;
end $$;

-- =====================================================================
-- 2. Pedidos de oração
-- =====================================================================
create table public.pedidos_oracao (
  id            uuid primary key default gen_random_uuid(),
  pessoa_id     uuid not null default public.eu() references public.pessoas (id) on delete cascade,
  texto         text not null check (length(trim(texto)) between 3 and 1000),
  visibilidade  text not null default 'igreja' check (visibilidade in ('igreja', 'lideranca')),
  anonimo       boolean not null default false,
  oculto        boolean not null default false,
  encerrado_em  timestamptz,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index pedidos_oracao_pessoa_idx on public.pedidos_oracao (pessoa_id);
create index pedidos_oracao_criado_idx on public.pedidos_oracao (criado_em desc);
create trigger pedidos_oracao_atualizado before update on public.pedidos_oracao
  for each row execute function public.tocar_atualizado_em();

create table public.oracoes (
  pedido_id  uuid not null references public.pedidos_oracao (id) on delete cascade,
  pessoa_id  uuid not null default public.eu() references public.pessoas (id) on delete cascade,
  dia        date not null default (now() at time zone 'America/Sao_Paulo')::date,
  criado_em  timestamptz not null default now(),
  primary key (pedido_id, pessoa_id, dia)
);

alter table public.pedidos_oracao enable row level security;
alter table public.oracoes enable row level security;

-- Vejo este pedido? Igreja = membros; liderança = quem cuida do autor. Pastores e ADM veem todos.
create or replace function public.ve_pedido_oracao(p_pedido uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.pedidos_oracao po
     where po.id = p_pedido and public.eu() is not null
       and (po.pessoa_id = public.eu()
            or public.tem_papel_minimo('pastor')
            or (not po.oculto and case po.visibilidade
                  when 'igreja' then public.tem_papel_minimo('membro')
                  else public.eu() in (select public.lideranca_da_pessoa(po.pessoa_id)) end)))
$$;

-- A tabela em si só é lida pelo autor e por pastores/ADM (os outros usam pedidos_oracao_lista,
-- que esconde o nome nos pedidos anônimos)
create policy pedidos_oracao_ver on public.pedidos_oracao for select
  using (pessoa_id = public.eu() or public.tem_papel_minimo('pastor'));
create policy pedidos_oracao_criar on public.pedidos_oracao for insert
  with check (pessoa_id = public.eu() and not oculto and encerrado_em is null);
create policy pedidos_oracao_editar on public.pedidos_oracao for update
  using (pessoa_id = public.eu() or public.tem_papel_minimo('pastor'))
  with check (pessoa_id = public.eu() or public.tem_papel_minimo('pastor'));
create policy pedidos_oracao_apagar on public.pedidos_oracao for delete
  using (pessoa_id = public.eu() or public.tem_papel_minimo('pastor'));

create policy oracoes_ver on public.oracoes for select
  using (pessoa_id = public.eu() or public.tem_papel_minimo('pastor'));
create policy oracoes_criar on public.oracoes for insert
  with check (pessoa_id = public.eu() and public.ve_pedido_oracao(pedido_id));

-- Só pastor/ADM ocultam; o autor não muda de dono nem desoculta
create or replace function public.proteger_pedido_oracao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.pessoa_id <> old.pessoa_id then raise exception 'O autor do pedido não pode mudar.'; end if;
  if new.oculto is distinct from old.oculto and not public.tem_papel_minimo('pastor') then
    raise exception 'Só pastores e ADM podem ocultar pedidos.';
  end if;
  if new.criado_em <> old.criado_em then new.criado_em := old.criado_em; end if;
  return new;
end $$;
create trigger proteger_pedido_oracao before update on public.pedidos_oracao
  for each row execute function public.proteger_pedido_oracao();

-- Pedido para a liderança → push para quem cuida do autor. Apagado/encerrado → cancela o que estava na fila.
create or replace function public.avisar_pedido_oracao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_alvo uuid[]; v_quem text;
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (new.encerrado_em is not null or new.oculto)) then
    update public.notificacoes set status = 'cancelada'
     where origem in ('oracao', 'oracao_pedido') and origem_id = coalesce(new.id, old.id) and status = 'agendada';
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' and new.visibilidade = 'lideranca' then
    v_alvo := array(select public.lideranca_da_pessoa(new.pessoa_id));
    v_quem := case when new.anonimo then 'Pedido anônimo'
                   else (select nome from public.pessoas where id = new.pessoa_id) end;
    if cardinality(v_alvo) > 0 then
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
      values ('Novo pedido de oração 🙏', v_quem || ': “' || left(regexp_replace(new.texto, '\s+', ' ', 'g'), 150) || '”',
              '#/oracao/' || new.id, 'pessoas', v_alvo, 'oracao_pedido', new.id);
    end if;
  end if;
  return new;
end $$;
create trigger avisar_pedido_oracao after insert or update of encerrado_em, oculto or delete on public.pedidos_oracao
  for each row execute function public.avisar_pedido_oracao();

-- "Orei por você" → um resumo para o autor (no máximo um a cada 3 horas por pedido)
create or replace function public.avisar_oracao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_autor uuid; v_texto text; v_ultimo timestamptz; v_n int; v_corpo text; v_id uuid;
begin
  select pessoa_id, texto into v_autor, v_texto from public.pedidos_oracao where id = new.pedido_id;
  if v_autor is null or v_autor = new.pessoa_id then return new; end if;
  select max(coalesce(enviada_em, agendada_para)) into v_ultimo
    from public.notificacoes where origem = 'oracao' and origem_id = new.pedido_id and status = 'enviada';
  select count(distinct pessoa_id) into v_n from public.oracoes
   where pedido_id = new.pedido_id and pessoa_id <> v_autor and criado_em > coalesce(v_ultimo, '-infinity'::timestamptz);
  v_corpo := case when v_n <= 1 then 'Alguém orou' else v_n || ' pessoas oraram' end
             || ' pelo seu pedido: “' || left(regexp_replace(v_texto, '\s+', ' ', 'g'), 80) || '”';
  update public.notificacoes set corpo = v_corpo
   where origem = 'oracao' and origem_id = new.pedido_id and status = 'agendada'
   returning id into v_id;
  if v_id is null then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
    values ('Estão orando por você 🙏', v_corpo, '#/oracao/' || new.pedido_id, 'pessoas', array[v_autor],
            'oracao', new.pedido_id,
            greatest(now() + interval '15 minutes', coalesce(v_ultimo + interval '3 hours', now())));
  end if;
  return new;
end $$;
create trigger avisar_oracao after insert on public.oracoes
  for each row execute function public.avisar_oracao();

-- Pedidos que vejo (nome escondido nos anônimos, menos para o autor e pastores/ADM)
create or replace function public.pedidos_oracao_lista(p_limite int default 100)
returns table (id uuid, texto text, visibilidade text, anonimo boolean, autor text, autor_foto text, meu boolean,
               oculto boolean, encerrado boolean, criado_em timestamptz, total int, orei_hoje boolean, posso_moderar boolean)
language sql stable security definer set search_path = public as $$
  select po.id, po.texto, po.visibilidade, po.anonimo,
         case when not po.anonimo or po.pessoa_id = public.eu() or public.tem_papel_minimo('pastor') then p.nome end,
         case when not po.anonimo or po.pessoa_id = public.eu() or public.tem_papel_minimo('pastor') then p.foto_url end,
         po.pessoa_id = public.eu(), po.oculto, po.encerrado_em is not null, po.criado_em,
         (select count(distinct o.pessoa_id)::int from public.oracoes o where o.pedido_id = po.id),
         exists (select 1 from public.oracoes o where o.pedido_id = po.id and o.pessoa_id = public.eu()
                    and o.dia = (now() at time zone 'America/Sao_Paulo')::date),
         public.tem_papel_minimo('pastor')
    from public.pedidos_oracao po
    join public.pessoas p on p.id = po.pessoa_id
   where public.ve_pedido_oracao(po.id)
     and (po.encerrado_em is null or po.encerrado_em > now() - interval '30 days' or po.pessoa_id = public.eu())
   order by (po.encerrado_em is not null), po.criado_em desc
   limit least(greatest(coalesce(p_limite, 100), 1), 300)
$$;

-- Orar por um pedido (uma vez por dia por pessoa); devolve o total de pessoas que oraram
create or replace function public.orar(p_pedido uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_total int;
begin
  if not public.ve_pedido_oracao(p_pedido) then raise exception 'Pedido não encontrado.'; end if;
  if exists (select 1 from public.pedidos_oracao where id = p_pedido and encerrado_em is not null) then
    raise exception 'Este pedido foi encerrado.';
  end if;
  insert into public.oracoes (pedido_id, pessoa_id) values (p_pedido, public.eu()) on conflict do nothing;
  select count(distinct pessoa_id)::int into v_total from public.oracoes where pedido_id = p_pedido;
  return v_total;
end $$;

-- =====================================================================
-- 3. Agendador diário dos aniversários (08:00 de Brasília = 11:00 UTC)
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('aniversarios-do-dia', '0 11 * * *', 'select public.agendar_aniversarios()');
  end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.gcs_da_pessoa(uuid), public.lideranca_da_pessoa(uuid), public.data_aniversario(date, int),
  public.proximo_aniversario(date, date), public.entra_nos_aniversariantes(uuid), public.ve_aniversario(uuid),
  public.aniversariantes(date, int, uuid[]), public.configurar_aniversarios(text, boolean), public.agendar_aniversarios(date),
  public.ve_pedido_oracao(uuid), public.proteger_pedido_oracao(), public.avisar_pedido_oracao(), public.avisar_oracao(),
  public.pedidos_oracao_lista(int), public.orar(uuid)
  from public, anon;
grant execute on function
  public.aniversariantes(date, int, uuid[]), public.configurar_aniversarios(text, boolean),
  public.ve_pedido_oracao(uuid), public.pedidos_oracao_lista(int), public.orar(uuid)
  to authenticated;
revoke execute on function public.proteger_pedido_oracao(), public.avisar_pedido_oracao(), public.avisar_oracao()
  from authenticated;
grant select, insert, update, delete on public.pedidos_oracao to authenticated;
grant select, insert on public.oracoes to authenticated;
