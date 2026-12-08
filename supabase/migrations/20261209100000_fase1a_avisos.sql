-- =====================================================================
-- Fase 1A — complementos: família por busca, notificações push,
-- estudo dos Grupos da Casa só para a liderança e ministração do culto.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilitário: comparar nomes sem acento e sem maiúsculas
-- ---------------------------------------------------------------------
create or replace function public.sem_acento(t text)
returns text language sql immutable as $$
  select translate(lower(coalesce(t, '')),
    'áàâãäåéèêëíìîïóòôõöúùûüçñ', 'aaaaaaeeeeiiiiooooouuuucn')
$$;

-- =====================================================================
-- 1. Notificações (fila) e inscrições de push
-- =====================================================================

-- Chaves VAPID e segredo do agendador. Só o sistema (service_role) lê.
create table public.push_config (
  id            boolean primary key default true check (id),
  chave_publica text,
  chave_privada jsonb,
  segredo       text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  criado_em     timestamptz not null default now()
);
insert into public.push_config (id) values (true);

-- Cada aparelho em que a pessoa ativou as notificações
create table public.push_inscricoes (
  id            uuid primary key default gen_random_uuid(),
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  endpoint      text not null unique check (endpoint ~ '^https://'),
  p256dh        text not null,
  auth          text not null,
  aparelho      text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index push_inscricoes_pessoa_idx on public.push_inscricoes (pessoa_id);
create trigger push_inscricoes_atualizado before update on public.push_inscricoes
  for each row execute function public.tocar_atualizado_em();

-- Fila de envios. publico: todos | lideres_gc | pessoas (lista em "pessoas")
create table public.notificacoes (
  id            uuid primary key default gen_random_uuid(),
  titulo        text not null check (length(trim(titulo)) > 0),
  corpo         text,
  url           text check (url is null or url ~ '^#/'),
  publico       text not null check (publico in ('todos', 'lideres_gc', 'pessoas')),
  pessoas       uuid[],
  agendada_para timestamptz not null default now(),
  status        text not null default 'agendada' check (status in ('agendada', 'enviando', 'enviada', 'cancelada')),
  reservada_em  timestamptz,
  enviada_em    timestamptz,
  enviados      int not null default 0,
  falhas        int not null default 0,
  origem        text,
  origem_id     uuid,
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now()
);
create index notificacoes_fila_idx on public.notificacoes (agendada_para) where status = 'agendada';
create index notificacoes_origem_idx on public.notificacoes (origem, origem_id);

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('notificacoes', 'ver',     '{pastor,adm}', '{}', 'Ver as notificações enviadas e agendadas'),
  ('ministracoes', 'publicar', '{pastor,adm}', '{}', 'Publicar a ministração do culto de domingo (esboço e capa)');

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('push_funcao_url', '"https://jhbcpclyiydxjjarcuzq.supabase.co/functions/v1/push"',
   'Endereço da função que envia as notificações push.', false);

-- Lidera (líder ou colíder) algum Grupo da Casa ou é supervisor?
create or replace function public.lidera_algum_gc(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.funcoes f
    left join public.grupos g on g.id = f.grupo_id
    where f.pessoa_id = p
      and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
      and ((f.funcao in ('lider', 'colider') and g.tipo = 'grupo_da_casa') or f.funcao = 'supervisor'))
$$;

-- Vê o estudo dos Grupos da Casa? (líder, colíder, supervisor, pastores e ADM)
create or replace function public.ve_material_gc()
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null
     and (public.lidera_algum_gc(public.eu()) or public.meu_papel() in ('pastor', 'adm')
          or public.tem_permissao('materiais', 'editar'))
$$;

-- Quem recebe uma notificação: aparelhos das pessoas do público
create or replace function public.push_destinos(p_notificacao uuid)
returns table (inscricao_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select i.id, i.endpoint, i.p256dh, i.auth
    from public.notificacoes n
    join public.pessoas p on p.ativo and p.exclusao_solicitada_em is null
    join public.push_inscricoes i on i.pessoa_id = p.id
   where n.id = p_notificacao
     and case n.publico
           when 'todos' then true
           when 'lideres_gc' then p.papel in ('pastor', 'adm') or public.lidera_algum_gc(p.id)
           when 'pessoas' then p.id = any (coalesce(n.pessoas, '{}'))
         end
$$;

-- O envio (função "push") reserva as notificações vencidas
create or replace function public.push_reservar(p_limite int default 10)
returns setof public.notificacoes language sql security definer set search_path = public as $$
  update public.notificacoes n set status = 'enviando', reservada_em = now()
   where n.id in (
     select id from public.notificacoes
      where (status = 'agendada' and agendada_para <= now())
         or (status = 'enviando' and reservada_em < now() - interval '10 minutes')
      order by agendada_para
      limit p_limite
      for update skip locked)
  returning n.*
$$;

-- …e registra o resultado; aparelhos que não existem mais são removidos
create or replace function public.push_concluir(p_notificacao uuid, p_enviados int, p_falhas int, p_remover uuid[])
returns void language sql security definer set search_path = public as $$
  delete from public.push_inscricoes where id = any (coalesce(p_remover, '{}'));
  update public.notificacoes
     set status = 'enviada', enviada_em = now(), enviados = p_enviados, falhas = p_falhas
   where id = p_notificacao;
$$;

-- Chave pública VAPID (o app precisa dela para inscrever o aparelho)
create or replace function public.push_chave_publica()
returns text language sql stable security definer set search_path = public as $$
  select chave_publica from public.push_config where id
$$;

-- Ativar notificações neste aparelho (se o aparelho era de outra pessoa, passa a ser seu)
create or replace function public.salvar_push(p_endpoint text, p_p256dh text, p_auth text, p_aparelho text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Inscrição de notificação inválida.';
  end if;
  if (select count(*) from public.push_inscricoes where pessoa_id = v_eu) >= 10
     and not exists (select 1 from public.push_inscricoes where endpoint = p_endpoint) then
    delete from public.push_inscricoes where id = (
      select id from public.push_inscricoes where pessoa_id = v_eu order by atualizado_em limit 1);
  end if;
  insert into public.push_inscricoes (pessoa_id, endpoint, p256dh, auth, aparelho)
  values (v_eu, p_endpoint, p_p256dh, p_auth, left(p_aparelho, 120))
  on conflict (endpoint) do update
    set pessoa_id = excluded.pessoa_id, p256dh = excluded.p256dh, auth = excluded.auth, aparelho = excluded.aparelho;
end $$;

-- Desativar (ou sair do app neste aparelho)
create or replace function public.remover_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_inscricoes where endpoint = p_endpoint and pessoa_id = public.eu()
$$;

-- Quantos aparelhos meus recebem notificações
create or replace function public.meus_aparelhos_push()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.push_inscricoes where pessoa_id = public.eu()
$$;

alter table public.push_config     enable row level security;
alter table public.push_inscricoes enable row level security;
alter table public.notificacoes    enable row level security;

create policy push_inscricoes_minhas on public.push_inscricoes for select using (pessoa_id = public.eu());
create policy notificacoes_ver on public.notificacoes for select using (public.tem_permissao('notificacoes', 'ver'));

revoke all on public.push_config from public, anon, authenticated;
grant select on public.push_inscricoes, public.notificacoes to authenticated;

-- =====================================================================
-- 2. Família: achar quem já está no app
-- =====================================================================
create or replace function public.buscar_para_familia(p_termo text)
returns table (id uuid, nome text, foto_url text, em_familia boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_t text := trim(coalesce(p_termo, ''));
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  if length(v_t) < 3 then return; end if;
  return query
    select p.id, p.nome, p.foto_url,
           exists (select 1 from public.familia_membros fm where fm.pessoa_id = p.id and fm.status = 'ativo')
      from public.pessoas p
     where p.ativo and not p.crianca and p.auth_user_id is not null and p.exclusao_solicitada_em is null
       and p.id <> v_eu
       and (public.sem_acento(p.nome) like '%' || public.sem_acento(v_t) || '%'
            or (v_t like '%@%' and lower(p.email) = lower(v_t)))
     order by p.nome
     limit 10;
end $$;

create or replace function public.convidar_para_familia(p_familia uuid, p_pessoa uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_nome text; v_familia text;
begin
  if not exists (select 1 from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu
                 and papel = 'responsavel' and status = 'ativo') then
    raise exception 'Você não é responsável por esta família.' using errcode = '42501';
  end if;
  if (select count(*) from public.familia_membros where familia_id = p_familia and papel = 'responsavel') >= 2 then
    raise exception 'Esta família já tem dois responsáveis.';
  end if;
  select nome into v_nome from public.pessoas
   where id = p_pessoa and ativo and auth_user_id is not null and not crianca;
  if v_nome is null then raise exception 'Pessoa não encontrada.'; end if;
  if p_pessoa = v_eu then raise exception 'Você já faz parte desta família.'; end if;
  if exists (select 1 from public.familia_membros where pessoa_id = p_pessoa and status = 'ativo') then
    raise exception 'Essa pessoa já faz parte de outra família.';
  end if;
  insert into public.familia_membros (familia_id, pessoa_id, papel, status, convidado_por)
    values (p_familia, p_pessoa, 'responsavel', 'convidado', v_eu)
    on conflict (familia_id, pessoa_id) do nothing;
  if found then
    select nome into v_familia from public.familias where id = p_familia;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Convite de família',
            (select split_part(nome, ' ', 1) from public.pessoas where id = v_eu) || ' convidou você para a ' || v_familia || '.',
            '#/perfil/familia', 'pessoas', array[p_pessoa], 'familia', p_familia);
  end if;
  return v_nome;
end $$;

-- =====================================================================
-- 3. Estudo dos Grupos da Casa: só a liderança vê; push ao publicar
-- =====================================================================
drop policy gc_materiais_ler on public.gc_materiais;
create policy gc_materiais_ler on public.gc_materiais for select using (public.ve_material_gc());

create or replace function public.material_da_semana(p_data date default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('semana', m.semana, 'tema', m.tema, 'referencia', m.referencia, 'link', m.link)
    from public.gc_materiais m
   where public.ve_material_gc()
     and m.semana = public.segunda_da_semana(coalesce(p_data, current_date))
$$;

create or replace function public.avisar_material_gc()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_corpo text;
begin
  if new.semana < public.segunda_da_semana(current_date) then return new; end if;
  v_corpo := new.tema || coalesce(' · ' || new.referencia, '') || ' — semana de ' || to_char(new.semana, 'DD/MM') || '.';
  -- Ainda na fila? só atualiza o texto
  update public.notificacoes set titulo = 'Novo estudo dos Grupos da Casa', corpo = v_corpo
   where origem = 'gc_material' and origem_id = new.id and status = 'agendada';
  if found then return new; end if;
  -- Avisa na publicação e quando o link do estudo chega depois
  if tg_op = 'INSERT' or (new.link is not null and old.link is null) then
    insert into public.notificacoes (titulo, corpo, url, publico, origem, origem_id)
    values ('Novo estudo dos Grupos da Casa', v_corpo, '#/estudos', 'lideres_gc', 'gc_material', new.id);
  end if;
  return new;
end $$;
create trigger avisar_material_gc after insert or update of tema, referencia, link on public.gc_materiais
  for each row execute function public.avisar_material_gc();

-- =====================================================================
-- 4. Ministração do culto de domingo (esboço + capa), com push agendado
-- =====================================================================
create table public.ministracoes (
  id            uuid primary key default gen_random_uuid(),
  data_culto    date not null unique check (extract(isodow from data_culto) = 7),
  titulo        text not null check (length(trim(titulo)) > 0),
  texto_base    text,
  serie         text,
  capa_url      text check (capa_url is null or capa_url ~ '^https://'),
  esboco_url    text check (esboco_url is null or esboco_url ~ '^https://'),
  publicar_em   timestamptz not null,
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger ministracoes_atualizado before update on public.ministracoes
  for each row execute function public.tocar_atualizado_em();

-- Padrão: sábado anterior, 18:00 (horário de Brasília)
create or replace function public.publicacao_padrao_ministracao(p_data date)
returns timestamptz language sql immutable as $$
  select ((p_data - 1) + time '18:00') at time zone 'America/Sao_Paulo'
$$;

create or replace function public.preparar_ministracao()
returns trigger language plpgsql as $$
begin
  new.publicar_em := coalesce(new.publicar_em, public.publicacao_padrao_ministracao(new.data_culto));
  return new;
end $$;
create trigger preparar_ministracao before insert on public.ministracoes
  for each row execute function public.preparar_ministracao();

create or replace function public.avisar_ministracao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_titulo text; v_corpo text;
begin
  if tg_op = 'DELETE' then
    update public.notificacoes set status = 'cancelada'
     where origem = 'ministracao' and origem_id = old.id and status = 'agendada';
    return old;
  end if;
  v_titulo := case when extract(day from new.data_culto) <= 7 then 'Culto de Santa Ceia' else 'Culto de Celebração' end
              || ': ' || new.titulo;
  v_corpo := coalesce(new.texto_base || ' · ', '') || 'Domingo, ' || to_char(new.data_culto, 'DD/MM') || ', às 09:30. '
             || case when new.esboco_url is not null then 'O esboço da mensagem já está no app.' else 'Te esperamos!' end;
  update public.notificacoes set titulo = v_titulo, corpo = v_corpo, agendada_para = new.publicar_em
   where origem = 'ministracao' and origem_id = new.id and status = 'agendada';
  if not found and not exists (select 1 from public.notificacoes where origem = 'ministracao' and origem_id = new.id)
     and new.data_culto >= current_date then
    insert into public.notificacoes (titulo, corpo, url, publico, agendada_para, origem, origem_id)
    values (v_titulo, v_corpo, '#/culto', 'todos', new.publicar_em, 'ministracao', new.id);
  end if;
  return new;
end $$;
create trigger avisar_ministracao after insert or update or delete on public.ministracoes
  for each row execute function public.avisar_ministracao();

alter table public.ministracoes enable row level security;
create policy ministracoes_ver on public.ministracoes for select
  using ((public.eu() is not null and publicar_em <= now()) or public.tem_permissao('ministracoes', 'publicar'));
create policy ministracoes_editar on public.ministracoes for all
  using (public.tem_permissao('ministracoes', 'publicar')) with check (public.tem_permissao('ministracoes', 'publicar'));
grant select, insert, update, delete on public.ministracoes to authenticated;

create trigger auditar_ministracoes after insert or update or delete on public.ministracoes
  for each row execute function public.auditar_alteracao();

-- Situação do push de cada ministração (para quem publica)
create or replace function public.ministracoes_gestao()
returns table (id uuid, data_culto date, titulo text, texto_base text, serie text, capa_url text, esboco_url text,
               publicar_em timestamptz, push_status text, push_enviados int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tem_permissao('ministracoes', 'publicar') then
    raise exception 'Só pastores e ADM publicam a ministração.' using errcode = '42501';
  end if;
  return query
    select m.id, m.data_culto, m.titulo, m.texto_base, m.serie, m.capa_url, m.esboco_url, m.publicar_em,
           n.status, n.enviados
      from public.ministracoes m
      left join lateral (select status, enviados from public.notificacoes
                          where origem = 'ministracao' and origem_id = m.id
                          order by criado_em desc limit 1) n on true
     order by m.data_culto desc
     limit 30;
end $$;

-- =====================================================================
-- 5. Agendador: a cada minuto, se houver notificação vencida, chama a função
--    (só no Supabase; nos testes locais as extensões não existem)
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net with schema extensions;
    perform cron.schedule('enviar-push', '* * * * *', $job$
      select net.http_post(
        url := (select valor #>> '{}' from public.configuracoes where chave = 'push_funcao_url'),
        headers := jsonb_build_object('Content-Type', 'application/json',
                                      'x-segredo', (select segredo from public.push_config where id)),
        body := '{"acao":"enviar"}'::jsonb,
        timeout_milliseconds := 55000)
      where exists (select 1 from public.notificacoes
                     where (status = 'agendada' and agendada_para <= now())
                        or (status = 'enviando' and reservada_em < now() - interval '10 minutes'))
        and exists (select 1 from public.push_config where id and chave_publica is not null)
    $job$);
  end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.sem_acento(text), public.lidera_algum_gc(uuid), public.ve_material_gc(), public.push_destinos(uuid),
  public.push_reservar(int), public.push_concluir(uuid, int, int, uuid[]), public.push_chave_publica(),
  public.salvar_push(text, text, text, text), public.remover_push(text), public.meus_aparelhos_push(),
  public.buscar_para_familia(text), public.convidar_para_familia(uuid, uuid), public.avisar_material_gc(),
  public.publicacao_padrao_ministracao(date), public.preparar_ministracao(), public.avisar_ministracao(),
  public.ministracoes_gestao()
  from public, anon;
grant execute on function
  public.sem_acento(text), public.ve_material_gc(), public.push_chave_publica(),
  public.salvar_push(text, text, text, text), public.remover_push(text), public.meus_aparelhos_push(),
  public.buscar_para_familia(text), public.convidar_para_familia(uuid, uuid),
  public.publicacao_padrao_ministracao(date), public.ministracoes_gestao()
  to authenticated;
-- Só o sistema de envio (service_role) usa a fila
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, update on public.push_config to service_role;
    grant execute on function public.push_destinos(uuid), public.push_reservar(int),
      public.push_concluir(uuid, int, int, uuid[]) to service_role;
  end if;
end $$;
