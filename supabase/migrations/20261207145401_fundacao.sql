-- =====================================================================
-- ICB Caçador — Fase 0: Fundação
-- Pessoas, papéis globais, grupos (base), funções por escopo,
-- permissões editáveis, configurações, conteúdos da cultura e auditoria.
-- Toda tabela nasce com RLS ligada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type public.papel_global as enum ('visitante', 'membro', 'lider', 'pastor', 'adm');

create type public.tipo_grupo as enum (
  'igreja', 'rede', 'supervisao', 'grupo_da_casa', 'ministerio', 'equipe', 'sala_kids', 'turma', 'comissao_evento'
);

-- Os cinco propósitos: tag obrigatória em eventos, conteúdos, finanças…
create type public.proposito as enum ('missoes', 'adoracao', 'comunhao', 'discipulado', 'servico');

-- ---------------------------------------------------------------------
-- Utilitário: atualiza "atualizado_em" automaticamente
-- ---------------------------------------------------------------------
create or replace function public.tocar_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

-- Nível numérico de cada papel (o mais alto vale)
create or replace function public.nivel_papel(p public.papel_global)
returns int language sql immutable as $$
  select case p
    when 'visitante' then 1
    when 'membro'    then 2
    when 'lider'     then 3
    when 'pastor'    then 4
    when 'adm'       then 5
  end
$$;

-- ---------------------------------------------------------------------
-- Configurações gerais (chave/valor). Editáveis só pelo ADM.
-- ---------------------------------------------------------------------
create table public.configuracoes (
  chave         text primary key,
  valor         jsonb not null,
  descricao     text,
  publico       boolean not null default false, -- pode ser lido sem login
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger configuracoes_atualizado before update on public.configuracoes
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Pessoas (Fase 0: dados básicos; o cadastro completo vem na Fase 1A)
-- ---------------------------------------------------------------------
create table public.pessoas (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users (id) on delete set null,
  nome          text not null default '',
  email         text,
  foto_url      text,
  papel         public.papel_global not null default 'visitante',
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index pessoas_papel_idx on public.pessoas (papel);
create trigger pessoas_atualizado before update on public.pessoas
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Grupos (entidade genérica; detalhada na Fase 1A)
-- Hierarquia: Igreja → Rede → (Supervisão) → Grupo da Casa
-- ---------------------------------------------------------------------
create table public.grupos (
  id            uuid primary key default gen_random_uuid(),
  tipo          public.tipo_grupo not null,
  nome          text not null,
  pai_id        uuid references public.grupos (id) on delete restrict,
  publico       boolean not null default false,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index grupos_pai_idx on public.grupos (pai_id);
create trigger grupos_atualizado before update on public.grupos
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Funções por escopo: liderança é sempre "de algo".
-- grupo_id nulo = função geral (ex.: tesoureiro da igreja).
-- ---------------------------------------------------------------------
create table public.funcoes (
  id            uuid primary key default gen_random_uuid(),
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  grupo_id      uuid references public.grupos (id) on delete cascade,
  funcao        text not null check (funcao ~ '^[a-z_]+$'),
  -- valores usados: lider, colider, anfitriao, lider_treinamento, supervisor,
  -- membro, discipulador, responsavel_evento, tesoureiro, professor…
  inicio        date not null default current_date,
  fim           date,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (fim is null or fim >= inicio)
);
create index funcoes_pessoa_idx on public.funcoes (pessoa_id);
create index funcoes_grupo_idx on public.funcoes (grupo_id);
create trigger funcoes_atualizado before update on public.funcoes
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Permissões editáveis pelo ADM (não fixas no código)
-- Cada linha diz quais papéis globais podem executar uma ação num recurso.
-- Funções de escopo (ex.: líder do Raízes) entram em "funcoes_permitidas".
-- ---------------------------------------------------------------------
create table public.permissoes (
  recurso             text not null,
  acao                text not null,
  papeis              public.papel_global[] not null default '{}',
  funcoes_permitidas  text[] not null default '{}',
  descricao           text,
  atualizado_em       timestamptz not null default now(),
  primary key (recurso, acao)
);
create trigger permissoes_atualizado before update on public.permissoes
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Conteúdos da cultura (visão, missão, valores…) — editáveis, nunca fixos
-- ---------------------------------------------------------------------
create table public.cultura_conteudos (
  id            uuid primary key default gen_random_uuid(),
  tipo          text not null check (tipo in (
                  'visao', 'missao', 'declaracao', 'proposito', 'valor',
                  'caracteristica', 'trilho_etapa', 'prioridade', 'texto')),
  ordem         int not null default 0,
  titulo        text not null,
  subtitulo     text,
  texto         text,
  referencia    text,     -- referência bíblica, ex.: "Fp 3.20"
  proposito     public.proposito,
  cor           text,
  publico       boolean not null default true,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index cultura_tipo_idx on public.cultura_conteudos (tipo, ordem);
create trigger cultura_atualizado before update on public.cultura_conteudos
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Auditoria: quem viu/alterou o quê
-- ---------------------------------------------------------------------
create table public.auditoria (
  id            bigint generated always as identity primary key,
  pessoa_id     uuid references public.pessoas (id) on delete set null,
  acao          text not null,          -- inserir | alterar | excluir | ver | alterar_papel…
  tabela        text,
  registro_id   text,
  dados_antes   jsonb,
  dados_depois  jsonb,
  detalhe       text,
  criado_em     timestamptz not null default now()
);
create index auditoria_criado_idx on public.auditoria (criado_em desc);
create index auditoria_tabela_idx on public.auditoria (tabela, registro_id);

-- =====================================================================
-- Funções auxiliares para as políticas (SECURITY DEFINER para não
-- cair em recursão de RLS). Todas fixam search_path por segurança.
-- =====================================================================

-- Id da pessoa logada
create or replace function public.eu()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.pessoas where auth_user_id = auth.uid() and ativo
$$;

-- Papel global da pessoa logada (anônimo → null)
create or replace function public.meu_papel()
returns public.papel_global language sql stable security definer set search_path = public as $$
  select papel from public.pessoas where auth_user_id = auth.uid() and ativo
$$;

-- A pessoa logada tem pelo menos o papel informado?
create or replace function public.tem_papel_minimo(minimo public.papel_global)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.nivel_papel(public.meu_papel()) >= public.nivel_papel(minimo), false)
$$;

-- A pessoa logada tem a função (vigente) no grupo? grupo nulo = em qualquer grupo
create or replace function public.tem_funcao(p_funcao text, p_grupo uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.funcoes f
    where f.pessoa_id = public.eu()
      and f.funcao = p_funcao
      and (p_grupo is null or f.grupo_id = p_grupo)
      and f.inicio <= current_date
      and (f.fim is null or f.fim >= current_date)
  )
$$;

-- Consulta a tabela de permissões: papel global OU função de escopo
create or replace function public.tem_permissao(p_recurso text, p_acao text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.permissoes pm
    where pm.recurso = p_recurso and pm.acao = p_acao
      and (
        public.meu_papel() = any (pm.papeis)
        or exists (
          select 1 from public.funcoes f
          where f.pessoa_id = public.eu()
            and f.funcao = any (pm.funcoes_permitidas)
            and f.inicio <= current_date
            and (f.fim is null or f.fim >= current_date)
        )
      )
  )
$$;

-- Registra um evento de auditoria (usado pelo app para "quem viu" dados sensíveis)
create or replace function public.registrar_auditoria(
  p_acao text, p_tabela text, p_registro text, p_detalhe text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.auditoria (pessoa_id, acao, tabela, registro_id, detalhe)
  values (public.eu(), p_acao, p_tabela, p_registro, p_detalhe)
$$;

-- Trigger genérico de auditoria de alterações
create or replace function public.auditar_alteracao()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_id text;
begin
  if tg_op = 'DELETE' then
    v_id := (to_jsonb(old) ->> 'id');
    if v_id is null then v_id := (to_jsonb(old) ->> 'chave'); end if;
    insert into public.auditoria (pessoa_id, acao, tabela, registro_id, dados_antes)
    values (public.eu(), 'excluir', tg_table_name, v_id, to_jsonb(old));
    return old;
  end if;
  v_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'chave',
                   (to_jsonb(new) ->> 'recurso') || '.' || (to_jsonb(new) ->> 'acao'));
  if tg_op = 'INSERT' then
    insert into public.auditoria (pessoa_id, acao, tabela, registro_id, dados_depois)
    values (public.eu(), 'inserir', tg_table_name, v_id, to_jsonb(new));
  else
    if to_jsonb(old) - 'atualizado_em' = to_jsonb(new) - 'atualizado_em' then
      return new; -- nada mudou de fato
    end if;
    insert into public.auditoria (pessoa_id, acao, tabela, registro_id, dados_antes, dados_depois)
    values (public.eu(), 'alterar', tg_table_name, v_id, to_jsonb(old), to_jsonb(new));
  end if;
  return new;
end $$;

create trigger auditar_pessoas after insert or update or delete on public.pessoas
  for each row execute function public.auditar_alteracao();
create trigger auditar_funcoes after insert or update or delete on public.funcoes
  for each row execute function public.auditar_alteracao();
create trigger auditar_permissoes after insert or update or delete on public.permissoes
  for each row execute function public.auditar_alteracao();
create trigger auditar_configuracoes after insert or update or delete on public.configuracoes
  for each row execute function public.auditar_alteracao();
create trigger auditar_cultura after insert or update or delete on public.cultura_conteudos
  for each row execute function public.auditar_alteracao();
create trigger auditar_grupos after insert or update or delete on public.grupos
  for each row execute function public.auditar_alteracao();

-- =====================================================================
-- Proteção do papel: ninguém muda o próprio papel; só quem tem
-- permissão "pessoas.alterar_papel" muda o papel de outros.
-- Também impede remover o último ADM.
-- =====================================================================
create or replace function public.proteger_papel()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.papel is distinct from old.papel then
    -- chamadas internas do sistema (sem usuário logado: migrações, gatilho de cadastro)
    if auth.uid() is not null then
      if not public.tem_permissao('pessoas', 'alterar_papel') then
        raise exception 'Você não tem permissão para alterar papéis.' using errcode = '42501';
      end if;
      if old.auth_user_id = auth.uid() then
        raise exception 'Você não pode alterar o seu próprio papel.' using errcode = '42501';
      end if;
    end if;
  end if;
  -- Ativar/desativar cadastro: só quem edita todas as pessoas
  if new.ativo is distinct from old.ativo and auth.uid() is not null
     and not public.tem_permissao('pessoas', 'editar_todas') then
    raise exception 'Você não tem permissão para ativar ou desativar cadastros.' using errcode = '42501';
  end if;
  -- Nunca deixar a igreja sem ADM ativo
  if old.papel = 'adm' and old.ativo and (new.papel <> 'adm' or not new.ativo) and (
    select count(*) from public.pessoas where papel = 'adm' and ativo and id <> old.id) = 0 then
    raise exception 'Precisa existir pelo menos um ADM.' using errcode = '42501';
  end if;
  -- Ninguém (pelo app) troca o vínculo com a conta de login
  if new.auth_user_id is distinct from old.auth_user_id and auth.uid() is not null then
    raise exception 'O vínculo com a conta de login não pode ser alterado.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger pessoas_proteger_papel before update on public.pessoas
  for each row execute function public.proteger_papel();

-- RPC usada pela tela de ADM (fica registrada na auditoria pelo trigger)
create or replace function public.alterar_papel(p_pessoa uuid, p_papel public.papel_global)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not public.tem_permissao('pessoas', 'alterar_papel') then
    raise exception 'Você não tem permissão para alterar papéis.' using errcode = '42501';
  end if;
  update public.pessoas set papel = p_papel where id = p_pessoa;
  if not found then
    raise exception 'Pessoa não encontrada.';
  end if;
end $$;

-- =====================================================================
-- Novo login → cria a pessoa como Visitante.
-- Se o e-mail for o do ADM inicial (configuracoes.adm_inicial_email),
-- vira ADM automaticamente.
-- =====================================================================
create or replace function public.criar_pessoa_ao_cadastrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_adm_email text;
  v_nome text;
  v_existente uuid;
begin
  select lower(valor #>> '{}') into v_adm_email
    from public.configuracoes where chave = 'adm_inicial_email';

  v_nome := coalesce(new.raw_user_meta_data ->> 'full_name',
                     new.raw_user_meta_data ->> 'name',
                     split_part(new.email, '@', 1), '');

  -- Se já existe uma pessoa com esse e-mail sem login (cadastrada antes), vincula
  select id into v_existente from public.pessoas
    where auth_user_id is null and lower(email) = lower(new.email) limit 1;

  if v_existente is not null then
    update public.pessoas set auth_user_id = new.id where id = v_existente;
  else
    insert into public.pessoas (auth_user_id, nome, email, foto_url, papel)
    values (new.id, v_nome, new.email,
            new.raw_user_meta_data ->> 'avatar_url',
            case when v_adm_email is not null and lower(new.email) = v_adm_email
                 then 'adm'::public.papel_global else 'visitante'::public.papel_global end);
  end if;
  return new;
end $$;

create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.criar_pessoa_ao_cadastrar();

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.configuracoes     enable row level security;
alter table public.pessoas           enable row level security;
alter table public.grupos            enable row level security;
alter table public.funcoes           enable row level security;
alter table public.permissoes        enable row level security;
alter table public.cultura_conteudos enable row level security;
alter table public.auditoria         enable row level security;

-- configuracoes: públicas para todos; o resto só para logados; editar só ADM
create policy configuracoes_ler on public.configuracoes for select
  using (publico or public.tem_papel_minimo('visitante'));
create policy configuracoes_editar on public.configuracoes for all
  using (public.tem_permissao('configuracoes', 'editar'))
  with check (public.tem_permissao('configuracoes', 'editar'));

-- pessoas: cada um vê e edita a si mesmo; quem tem permissão vê/edita todos.
-- (Na Fase 1A entra a visão "básica" de outros membros com privacidade.)
create policy pessoas_ver_propria on public.pessoas for select
  using (auth_user_id = auth.uid());
create policy pessoas_ver_todas on public.pessoas for select
  using (public.tem_permissao('pessoas', 'ver_todas'));
create policy pessoas_editar_propria on public.pessoas for update
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());
create policy pessoas_editar_todas on public.pessoas for update
  using (public.tem_permissao('pessoas', 'editar_todas'))
  with check (public.tem_permissao('pessoas', 'editar_todas'));
-- Exclusão definitiva não é feita pelo app (LGPD: anonimização na Fase 1A)

-- grupos: públicos para todos; demais para logados; gerir conforme permissão
create policy grupos_ler on public.grupos for select
  using (publico or public.tem_papel_minimo('visitante'));
create policy grupos_gerir on public.grupos for all
  using (public.tem_permissao('grupos', 'gerir'))
  with check (public.tem_permissao('grupos', 'gerir'));

-- funcoes: a pessoa vê as próprias; quem gere vê/edita todas
create policy funcoes_ver_proprias on public.funcoes for select
  using (pessoa_id = public.eu());
create policy funcoes_ver_todas on public.funcoes for select
  using (public.tem_permissao('funcoes', 'gerir'));
create policy funcoes_gerir on public.funcoes for all
  using (public.tem_permissao('funcoes', 'gerir'))
  with check (public.tem_permissao('funcoes', 'gerir'));

-- permissoes: logados leem (o app usa para montar menus); só ADM edita
create policy permissoes_ler on public.permissoes for select
  using (public.tem_papel_minimo('visitante'));
create policy permissoes_editar on public.permissoes for all
  using (public.meu_papel() = 'adm')
  with check (public.meu_papel() = 'adm');

-- cultura: conteúdo público é lido por todos (inclusive sem login); edição por permissão
create policy cultura_ler on public.cultura_conteudos for select
  using ((publico and ativo) or public.tem_permissao('cultura', 'editar'));
create policy cultura_editar on public.cultura_conteudos for all
  using (public.tem_permissao('cultura', 'editar'))
  with check (public.tem_permissao('cultura', 'editar'));

-- auditoria: só leitura, só para quem tem permissão. Escrita apenas por triggers/RPC.
create policy auditoria_ler on public.auditoria for select
  using (public.tem_permissao('auditoria', 'ver'));

-- =====================================================================
-- Privilégios (o Supabase já concede por padrão; explícito para clareza)
-- =====================================================================
grant usage on schema public to anon, authenticated;
grant select on public.configuracoes, public.cultura_conteudos, public.grupos to anon;
grant select, insert, update, delete on
  public.configuracoes, public.pessoas, public.grupos, public.funcoes,
  public.permissoes, public.cultura_conteudos to authenticated;
grant select on public.auditoria to authenticated;
revoke insert, update, delete on public.auditoria from anon, authenticated;
grant execute on function public.alterar_papel(uuid, public.papel_global) to authenticated;
grant execute on function public.registrar_auditoria(text, text, text, text) to authenticated;
revoke execute on function public.registrar_auditoria(text, text, text, text) from public, anon;
