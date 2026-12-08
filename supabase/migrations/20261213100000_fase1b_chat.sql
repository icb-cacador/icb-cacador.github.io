-- =====================================================================
-- Fase 1B, Etapa 4 — Chat (um só motor: conversa de grupo e conversa direta)
-- Grupo: só quem participa do grupo ou tem função nele (sem supervisão de cima, sem pastor de fora).
-- Direta: qualquer membro com qualquer membro. Ninguém mais lê.
-- Visitantes não têm chat. Só texto nesta etapa. Push juntando as mensagens de cada conversa.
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
    else 'outros' end
$$;

-- Conteúdo das conversas não aparece na lista de notificações da gestão
drop policy notificacoes_ver on public.notificacoes;
create policy notificacoes_ver on public.notificacoes for select
  using (public.tem_permissao('notificacoes', 'ver') and origem is distinct from 'chat');

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.conversas (
  id         uuid primary key default gen_random_uuid(),
  grupo_id   uuid unique references public.grupos (id) on delete cascade,
  pessoa_a   uuid references public.pessoas (id) on delete cascade,
  pessoa_b   uuid references public.pessoas (id) on delete cascade,
  criada_em  timestamptz not null default now(),
  ultima_em  timestamptz,
  check ((grupo_id is not null and pessoa_a is null and pessoa_b is null)
      or (grupo_id is null and pessoa_a is not null and pessoa_b is not null and pessoa_a < pessoa_b)),
  unique (pessoa_a, pessoa_b)
);
create index conversas_a_idx on public.conversas (pessoa_a);
create index conversas_b_idx on public.conversas (pessoa_b);

create table public.mensagens (
  id           uuid primary key default gen_random_uuid(),
  conversa_id  uuid not null references public.conversas (id) on delete cascade,
  autor_id     uuid not null default public.eu() references public.pessoas (id) on delete cascade,
  texto        text not null default '' check (length(texto) <= 2000),
  apagada      boolean not null default false,
  criado_em    timestamptz not null default now(),
  check (apagada or length(trim(texto)) > 0)
);
create index mensagens_conversa_idx on public.mensagens (conversa_id, criado_em desc);

-- Por pessoa: até onde leu e se silenciou a conversa
create table public.conversa_estado (
  conversa_id  uuid not null references public.conversas (id) on delete cascade,
  pessoa_id    uuid not null references public.pessoas (id) on delete cascade,
  lida_ate     timestamptz,
  silenciada   boolean not null default false,
  primary key (conversa_id, pessoa_id)
);

alter table public.conversas enable row level security;
alter table public.mensagens enable row level security;
alter table public.conversa_estado enable row level security;

-- ---------------------------------------------------------------------
-- Quem está em cada conversa
-- ---------------------------------------------------------------------
-- Pessoas do chat de um grupo: participantes ativos + funções vigentes no próprio grupo (membros para cima)
create or replace function public.membros_do_chat(g uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.pessoas p
   where p.ativo and public.nivel_papel(p.papel) >= public.nivel_papel('membro')
     and exists (select 1 from public.grupos gr where gr.id = g and gr.ativo)
     and (exists (select 1 from public.grupo_membros gm
                   where gm.grupo_id = g and gm.pessoa_id = p.id and gm.status = 'ativo' and gm.saiu_em is null)
          or exists (select 1 from public.funcoes f
                      where f.grupo_id = g and f.pessoa_id = p.id
                        and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)))
$$;

create or replace function public.pessoas_da_conversa(c uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select x from public.conversas cv, public.membros_do_chat(cv.grupo_id) x
   where cv.id = c and cv.grupo_id is not null
  union
  select p.id from public.conversas cv
    join public.pessoas p on p.id in (cv.pessoa_a, cv.pessoa_b)
   where cv.id = c and cv.grupo_id is null
     and p.ativo and public.nivel_papel(p.papel) >= public.nivel_papel('membro')
$$;

create or replace function public.participa_conversa(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null and public.tem_papel_minimo('membro')
     and public.eu() in (select public.pessoas_da_conversa(c))
$$;

create policy conversas_ver on public.conversas for select using (public.participa_conversa(id));

create policy mensagens_ver on public.mensagens for select using (public.participa_conversa(conversa_id));
create policy mensagens_enviar on public.mensagens for insert
  with check (autor_id = public.eu() and not apagada and public.participa_conversa(conversa_id));

create policy conversa_estado_meu on public.conversa_estado for select using (pessoa_id = public.eu());

-- Cada grupo (menos a igreja) já nasce com a sua conversa
create or replace function public.criar_conversa_do_grupo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo <> 'igreja' then
    insert into public.conversas (grupo_id) values (new.id) on conflict (grupo_id) do nothing;
  end if;
  return new;
end $$;
create trigger grupos_conversa after insert on public.grupos
  for each row execute function public.criar_conversa_do_grupo();
insert into public.conversas (grupo_id) select id from public.grupos where tipo <> 'igreja'
  on conflict (grupo_id) do nothing;

-- Mensagens: horário do servidor; depois de enviada só pode ser apagada (pelo autor, via apagar_mensagem)
create or replace function public.proteger_mensagem()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.modo_sistema() then
      new.criado_em := now();
      new.apagada := false;
    end if;
    return new;
  end if;
  if new.conversa_id <> old.conversa_id or new.autor_id <> old.autor_id or new.criado_em <> old.criado_em
     or not (new.apagada and new.texto = '') then
    raise exception 'A mensagem não pode ser alterada, só apagada.';
  end if;
  return new;
end $$;
create trigger proteger_mensagem before insert or update on public.mensagens
  for each row execute function public.proteger_mensagem();

-- ---------------------------------------------------------------------
-- Push: uma notificação por conversa, juntando as mensagens novas
-- (sai 1 min depois; no máximo uma a cada 5 min; quem abre a conversa sai da lista)
-- ---------------------------------------------------------------------
create or replace function public.avisar_mensagem()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_conv public.conversas; v_alvo uuid[]; v_titulo text; v_autor text; v_trecho text;
        v_pend uuid; v_desde timestamptz; v_n int; v_ultimo timestamptz; v_corpo text;
begin
  update public.conversas set ultima_em = new.criado_em
   where id = new.conversa_id and (ultima_em is null or ultima_em < new.criado_em)
   returning * into v_conv;
  if v_conv.id is null then select * into v_conv from public.conversas where id = new.conversa_id; end if;
  -- quem envia já leu tudo até aqui
  insert into public.conversa_estado (conversa_id, pessoa_id, lida_ate) values (new.conversa_id, new.autor_id, new.criado_em)
    on conflict (conversa_id, pessoa_id) do update set lida_ate = greatest(conversa_estado.lida_ate, excluded.lida_ate);

  v_alvo := array(select x from public.pessoas_da_conversa(new.conversa_id) x
                   where x <> new.autor_id
                     and not exists (select 1 from public.conversa_estado e
                                      where e.conversa_id = new.conversa_id and e.pessoa_id = x and e.silenciada));
  select nome into v_autor from public.pessoas where id = new.autor_id;
  v_trecho := left(regexp_replace(new.texto, '\s+', ' ', 'g'), 140);
  if v_conv.grupo_id is not null then
    select nome into v_titulo from public.grupos where id = v_conv.grupo_id;
    v_trecho := split_part(trim(v_autor), ' ', 1) || ': ' || v_trecho;
  else
    v_titulo := v_autor;
  end if;

  -- uma que ainda não saiu para ninguém? junta nela
  select id, criado_em into v_pend, v_desde from public.notificacoes n
   where n.origem = 'chat' and n.origem_id = new.conversa_id and n.status = 'agendada'
     and not exists (select 1 from public.notificacao_entregas e where e.notificacao_id = n.id)
   order by n.criado_em limit 1;
  if v_pend is not null then
    select count(*) into v_n from public.mensagens
     where conversa_id = new.conversa_id and criado_em >= v_desde and not apagada;
    v_corpo := case when v_n > 1 then v_n || ' mensagens novas · ' else '' end || v_trecho;
    if cardinality(v_alvo) = 0 then
      update public.notificacoes set status = 'cancelada' where id = v_pend;
    else
      update public.notificacoes set corpo = v_corpo, pessoas = v_alvo where id = v_pend;
    end if;
  elsif cardinality(v_alvo) > 0 then
    select max(enviada_em) into v_ultimo from public.notificacoes
     where origem = 'chat' and origem_id = new.conversa_id and status = 'enviada';
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
    values (v_titulo, v_trecho, '#/conversas/' || new.conversa_id, 'pessoas', v_alvo, 'chat', new.conversa_id,
            greatest(now() + interval '1 minute', coalesce(v_ultimo + interval '5 minutes', now())));
  end if;
  return new;
end $$;
create trigger avisar_mensagem after insert on public.mensagens
  for each row execute function public.avisar_mensagem();

-- ---------------------------------------------------------------------
-- Ações
-- ---------------------------------------------------------------------
create or replace function public.abrir_conversa_grupo(p_grupo uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.eu() is null or not public.tem_papel_minimo('membro')
     or public.eu() not in (select public.membros_do_chat(p_grupo)) then
    raise exception 'Você não participa deste grupo.';
  end if;
  insert into public.conversas (grupo_id) values (p_grupo) on conflict (grupo_id) do nothing;
  select id into v_id from public.conversas where grupo_id = p_grupo;
  return v_id;
end $$;

create or replace function public.abrir_conversa_direta(p_pessoa uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_id uuid; v_a uuid; v_b uuid;
begin
  if v_eu is null or not public.tem_papel_minimo('membro') then
    raise exception 'O chat é para membros da igreja.';
  end if;
  if p_pessoa is null or p_pessoa = v_eu then raise exception 'Escolha outra pessoa.'; end if;
  if not exists (select 1 from public.pessoas where id = p_pessoa and ativo
                   and public.nivel_papel(papel) >= public.nivel_papel('membro')) then
    raise exception 'Só é possível conversar com membros da igreja.';
  end if;
  v_a := least(v_eu, p_pessoa); v_b := greatest(v_eu, p_pessoa);
  insert into public.conversas (pessoa_a, pessoa_b) values (v_a, v_b) on conflict (pessoa_a, pessoa_b) do nothing;
  select id into v_id from public.conversas where pessoa_a = v_a and pessoa_b = v_b;
  return v_id;
end $$;

-- Li até agora: também tira a pessoa do push que ainda não saiu
create or replace function public.marcar_lida(p_conversa uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.participa_conversa(p_conversa) then return; end if;
  insert into public.conversa_estado (conversa_id, pessoa_id, lida_ate) values (p_conversa, public.eu(), now())
    on conflict (conversa_id, pessoa_id) do update set lida_ate = now();
  update public.notificacoes set pessoas = array_remove(pessoas, public.eu())
   where origem = 'chat' and origem_id = p_conversa and status = 'agendada' and public.eu() = any (pessoas);
  update public.notificacoes set status = 'cancelada'
   where origem = 'chat' and origem_id = p_conversa and status = 'agendada' and cardinality(coalesce(pessoas, '{}')) = 0;
end $$;

create or replace function public.silenciar_conversa(p_conversa uuid, p_silenciar boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.participa_conversa(p_conversa) then raise exception 'Conversa não encontrada.'; end if;
  insert into public.conversa_estado (conversa_id, pessoa_id, silenciada) values (p_conversa, public.eu(), coalesce(p_silenciar, false))
    on conflict (conversa_id, pessoa_id) do update set silenciada = coalesce(p_silenciar, false);
end $$;

create or replace function public.apagar_mensagem(p_mensagem uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.mensagens set apagada = true, texto = ''
   where id = p_mensagem and autor_id = public.eu() and not apagada;
  if not found then raise exception 'Mensagem não encontrada.'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Leitura
-- ---------------------------------------------------------------------
-- Minhas conversas: as dos meus grupos (sempre) e as diretas que já têm mensagem
create or replace function public.conversas_lista()
returns table (id uuid, grupo_id uuid, grupo_tipo public.tipo_grupo, outro_id uuid, titulo text, foto text,
               ultima_texto text, ultima_autor text, ultima_minha boolean, ultima_em timestamptz,
               nao_lidas int, silenciada boolean)
language sql stable security definer set search_path = public as $$
  with minhas as (
    select cv.* from public.conversas cv
     where cv.grupo_id is not null and public.eu() in (select public.membros_do_chat(cv.grupo_id))
    union all
    select cv.* from public.conversas cv
     where cv.grupo_id is null and public.eu() in (cv.pessoa_a, cv.pessoa_b) and cv.ultima_em is not null
  )
  select m.id, m.grupo_id, g.tipo,
         case when m.grupo_id is null then case when m.pessoa_a = public.eu() then m.pessoa_b else m.pessoa_a end end,
         coalesce(g.nome, o.nome), o.foto_url,
         u.texto, split_part(trim(ua.nome), ' ', 1), u.autor_id = public.eu(), m.ultima_em,
         (select count(*)::int from public.mensagens x
           where x.conversa_id = m.id and x.autor_id <> public.eu() and not x.apagada
             and x.criado_em > coalesce(e.lida_ate, '-infinity'::timestamptz)),
         coalesce(e.silenciada, false)
    from minhas m
    left join public.grupos g on g.id = m.grupo_id
    left join public.pessoas o on m.grupo_id is null
                              and o.id = case when m.pessoa_a = public.eu() then m.pessoa_b else m.pessoa_a end
    left join public.conversa_estado e on e.conversa_id = m.id and e.pessoa_id = public.eu()
    left join lateral (select x.texto, x.autor_id, x.apagada from public.mensagens x
                        where x.conversa_id = m.id order by x.criado_em desc limit 1) u on true
    left join public.pessoas ua on ua.id = u.autor_id
   where public.tem_papel_minimo('membro')
   order by m.ultima_em desc nulls last, coalesce(g.nome, o.nome)
$$;

-- Total de não lidas (para o selo do Início)
create or replace function public.conversas_nao_lidas()
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(nao_lidas), 0)::int from public.conversas_lista() where not silenciada
$$;

-- Cabeçalho da conversa e quem está nela
create or replace function public.conversa_info(p_conversa uuid)
returns table (id uuid, grupo_id uuid, grupo_tipo public.tipo_grupo, outro_id uuid, titulo text, foto text,
               silenciada boolean, pessoas jsonb)
language sql stable security definer set search_path = public as $$
  select cv.id, cv.grupo_id, g.tipo,
         case when cv.grupo_id is null then case when cv.pessoa_a = public.eu() then cv.pessoa_b else cv.pessoa_a end end,
         coalesce(g.nome, o.nome), o.foto_url, coalesce(e.silenciada, false),
         coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'foto_url', p.foto_url) order by p.nome)
                     from public.pessoas p where p.id in (select public.pessoas_da_conversa(cv.id))), '[]'::jsonb)
    from public.conversas cv
    left join public.grupos g on g.id = cv.grupo_id
    left join public.pessoas o on cv.grupo_id is null
                              and o.id = case when cv.pessoa_a = public.eu() then cv.pessoa_b else cv.pessoa_a end
    left join public.conversa_estado e on e.conversa_id = cv.id and e.pessoa_id = public.eu()
   where cv.id = p_conversa and public.participa_conversa(cv.id)
$$;

-- Mensagens (mais novas primeiro; p_antes para carregar as anteriores)
create or replace function public.mensagens_lista(p_conversa uuid, p_antes timestamptz default null, p_limite int default 50)
returns table (id uuid, autor_id uuid, autor text, autor_foto text, texto text, apagada boolean,
               criado_em timestamptz, minha boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.autor_id, p.nome, p.foto_url, m.texto, m.apagada, m.criado_em, m.autor_id = public.eu()
    from public.mensagens m
    join public.pessoas p on p.id = m.autor_id
   where m.conversa_id = p_conversa and public.participa_conversa(p_conversa)
     and (p_antes is null or m.criado_em < p_antes)
   order by m.criado_em desc
   limit least(greatest(coalesce(p_limite, 50), 1), 100)
$$;

-- Com quem posso iniciar uma conversa (membros, menos eu)
create or replace function public.pessoas_para_conversar(p_termo text default null)
returns table (id uuid, nome text, foto_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto_url from public.pessoas p
   where public.tem_papel_minimo('membro') and p.ativo and p.id <> public.eu()
     and public.nivel_papel(p.papel) >= public.nivel_papel('membro')
     and (coalesce(trim(p_termo), '') = '' or public.sem_acento(p.nome) like '%' || public.sem_acento(trim(p_termo)) || '%')
   order by p.nome
   limit 50
$$;

-- ---------------------------------------------------------------------
-- Tempo real (Supabase Realtime respeita o RLS de "mensagens")
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.mensagens';
  end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.membros_do_chat(uuid), public.pessoas_da_conversa(uuid), public.participa_conversa(uuid),
  public.criar_conversa_do_grupo(), public.proteger_mensagem(), public.avisar_mensagem(),
  public.abrir_conversa_grupo(uuid), public.abrir_conversa_direta(uuid), public.marcar_lida(uuid),
  public.silenciar_conversa(uuid, boolean), public.apagar_mensagem(uuid),
  public.conversas_lista(), public.conversas_nao_lidas(), public.conversa_info(uuid),
  public.mensagens_lista(uuid, timestamptz, int), public.pessoas_para_conversar(text)
  from public, anon;
grant execute on function
  public.participa_conversa(uuid),
  public.abrir_conversa_grupo(uuid), public.abrir_conversa_direta(uuid), public.marcar_lida(uuid),
  public.silenciar_conversa(uuid, boolean), public.apagar_mensagem(uuid),
  public.conversas_lista(), public.conversas_nao_lidas(), public.conversa_info(uuid),
  public.mensagens_lista(uuid, timestamptz, int), public.pessoas_para_conversar(text)
  to authenticated;
revoke execute on function public.membros_do_chat(uuid), public.pessoas_da_conversa(uuid),
  public.criar_conversa_do_grupo(), public.proteger_mensagem(), public.avisar_mensagem() from authenticated;
grant select on public.conversas, public.conversa_estado to authenticated;
grant select, insert on public.mensagens to authenticated;
