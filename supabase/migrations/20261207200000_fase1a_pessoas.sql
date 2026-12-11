-- =====================================================================
-- ICB Caçador — Fase 1A, Etapa 1: Pessoas
-- Cadastro completo, família (cônjuge, filhos sem login, responsáveis
-- autorizados), consentimentos (LGPD), saúde em tabela separada,
-- negócios, bairros, diretório com privacidade configurável.
-- Também já cria a estrutura mínima de Grupos da Casa (rede + 5 GCs)
-- para o assistente de primeiro acesso; a gestão vem na Etapa 2.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Modo sistema: funções internas (SECURITY DEFINER) ligam esta marca
-- para fazer operações que o app sozinho não pode (ex.: anonimizar).
-- Só vale dentro da transação. O usuário não tem como ligá-la pela API.
-- ---------------------------------------------------------------------
create or replace function public.modo_sistema()
returns boolean language sql stable set search_path = public as $$
  select coalesce(current_setting('icb.sistema', true), '') = '1'
$$;

-- ---------------------------------------------------------------------
-- Bairros (lista fechada, editável pelo ADM)
-- ---------------------------------------------------------------------
create table public.bairros (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null unique,
  ordem         int not null default 100,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger bairros_atualizado before update on public.bairros
  for each row execute function public.tocar_atualizado_em();

insert into public.bairros (nome) values
  ('Aeroporto'), ('Alto Bonito'), ('Bello'), ('Berger'), ('Bom Jesus'), ('Bom Sucesso'),
  ('Castelhano'), ('Centro'), ('Champagnat'), ('DER'), ('Figueroa'), ('Gioppo'),
  ('Industrial'), ('Jung'), ('Kurtz'), ('Martello'), ('Morada do Sol'), ('Municípios'),
  ('Nossa Senhora Salete'), ('Paraíso'), ('Rancho Fundo'), ('Reunidas'),
  ('Santa Catarina'), ('São Cristóvão'), ('Sorgatto'), ('Taquara Verde');
insert into public.bairros (nome, ordem) values
  ('Interior (área rural)', 900), ('Outra cidade', 901);

-- ---------------------------------------------------------------------
-- Pessoas: cadastro completo
-- ---------------------------------------------------------------------
alter table public.pessoas
  add column celular               text,
  add column nascimento            date,
  add column sexo                  text check (sexo in ('masculino', 'feminino')),
  add column estado_civil          text check (estado_civil in ('solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo')),
  add column cep                   text,
  add column endereco              text,
  add column numero                text,
  add column complemento           text,
  add column bairro_id             uuid references public.bairros (id) on delete set null,
  add column cidade                text,
  add column uf                    text,
  add column como_conheceu         text,
  add column conversao_data        date,
  add column batizado              boolean,
  add column batismo_data          date,
  add column profissao             text,
  add column talentos              text[] not null default '{}',
  -- O que os outros membros podem ver (a pessoa decide; o ADM define o máximo)
  add column privacidade           jsonb not null default '{"telefone": false, "aniversario": true, "bairro": false}',
  -- Criança cadastrada pelos pais: não tem login
  add column crianca               boolean not null default false,
  add column cadastro_concluido_em timestamptz,
  add column termos_versao         text,
  add column exclusao_solicitada_em timestamptz;

create index pessoas_bairro_idx on public.pessoas (bairro_id);

-- Proteções extras de campos (além do papel)
create or replace function public.proteger_campos_pessoa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.modo_sistema() or auth.uid() is null then
    return new;
  end if;
  if new.crianca is distinct from old.crianca and not public.tem_permissao('pessoas', 'editar_todas') then
    raise exception 'Você não pode alterar este campo.' using errcode = '42501';
  end if;
  if new.exclusao_solicitada_em is distinct from old.exclusao_solicitada_em
     and not public.tem_permissao('pessoas', 'editar_todas') then
    raise exception 'Use a opção "Pedir exclusão" no seu perfil.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger pessoas_proteger_campos before update on public.pessoas
  for each row execute function public.proteger_campos_pessoa();

-- A proteção de papel/vínculo passa a respeitar o modo sistema (anonimização)
create or replace function public.proteger_papel()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.modo_sistema() then
    return new;
  end if;
  if new.papel is distinct from old.papel then
    if auth.uid() is not null then
      if not public.tem_permissao('pessoas', 'alterar_papel') then
        raise exception 'Você não tem permissão para alterar papéis.' using errcode = '42501';
      end if;
      if old.auth_user_id = auth.uid() then
        raise exception 'Você não pode alterar o seu próprio papel.' using errcode = '42501';
      end if;
    end if;
  end if;
  if new.ativo is distinct from old.ativo and auth.uid() is not null
     and not public.tem_permissao('pessoas', 'editar_todas') then
    raise exception 'Você não tem permissão para ativar ou desativar cadastros.' using errcode = '42501';
  end if;
  if old.papel = 'adm' and old.ativo and (new.papel <> 'adm' or not new.ativo) and (
    select count(*) from public.pessoas where papel = 'adm' and ativo and id <> old.id) = 0 then
    raise exception 'Precisa existir pelo menos um ADM.' using errcode = '42501';
  end if;
  if new.auth_user_id is distinct from old.auth_user_id and auth.uid() is not null then
    raise exception 'O vínculo com a conta de login não pode ser alterado.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Família
-- papel: 'responsavel' (adulto: você e o cônjuge) ou 'filho' (sem login)
-- status: 'convidado' até o cônjuge aceitar
-- ---------------------------------------------------------------------
create table public.familias (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  criado_por    uuid references public.pessoas (id) on delete set null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger familias_atualizado before update on public.familias
  for each row execute function public.tocar_atualizado_em();

create table public.familia_membros (
  id            uuid primary key default gen_random_uuid(),
  familia_id    uuid not null references public.familias (id) on delete cascade,
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  papel         text not null check (papel in ('responsavel', 'filho')),
  status        text not null default 'ativo' check (status in ('ativo', 'convidado')),
  convidado_por uuid references public.pessoas (id) on delete set null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (familia_id, pessoa_id)
);
create index familia_membros_pessoa_idx on public.familia_membros (pessoa_id);
create trigger familia_membros_atualizado before update on public.familia_membros
  for each row execute function public.tocar_atualizado_em();

-- Sou responsável (adulto ativo da família) por esta pessoa?
-- Vale para a própria pessoa, para os filhos e para o cônjuge.
create or replace function public.sou_responsavel_por(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p = public.eu() or exists (
    select 1
    from public.familia_membros eu_fm
    join public.familia_membros outro on outro.familia_id = eu_fm.familia_id
    where eu_fm.pessoa_id = public.eu() and eu_fm.papel = 'responsavel' and eu_fm.status = 'ativo'
      and outro.pessoa_id = p and outro.status = 'ativo' and outro.papel = 'filho'
  )
$$;

-- Estamos na mesma família (ativos)?
create or replace function public.mesma_familia(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.familia_membros a
    join public.familia_membros b on b.familia_id = a.familia_id
    where a.pessoa_id = public.eu() and a.status = 'ativo'
      and b.pessoa_id = p and b.status = 'ativo'
  )
$$;

-- Faço parte desta família (ativo ou convidado)?
create or replace function public.na_familia(f uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.familia_membros
                 where familia_id = f and pessoa_id = public.eu())
$$;

-- Responsáveis autorizados a retirar a criança (usado no Kids, Fase 3)
create table public.responsaveis_autorizados (
  id            uuid primary key default gen_random_uuid(),
  crianca_id    uuid not null references public.pessoas (id) on delete cascade,
  nome          text not null,
  telefone      text,
  parentesco    text,
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index responsaveis_crianca_idx on public.responsaveis_autorizados (crianca_id);
create trigger responsaveis_atualizado before update on public.responsaveis_autorizados
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Consentimentos (LGPD): registro imutável; o último de cada tipo vale.
-- ---------------------------------------------------------------------
create table public.consentimentos (
  id             uuid primary key default gen_random_uuid(),
  pessoa_id      uuid not null references public.pessoas (id) on delete cascade,
  tipo           text not null check (tipo in ('termos', 'privacidade', 'saude', 'imagem', 'email')),
  aceito         boolean not null,
  versao         text,
  meio           text not null default 'app' check (meio in ('app', 'responsavel', 'presencial')),
  registrado_por uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em      timestamptz not null default now()
);
create index consentimentos_pessoa_idx on public.consentimentos (pessoa_id, tipo, criado_em desc);

-- Consentimento vigente (último registro do tipo)
create or replace function public.consentiu(p uuid, p_tipo text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select aceito from public.consentimentos
                   where pessoa_id = p and tipo = p_tipo
                   order by criado_em desc, id desc limit 1), false)
$$;

-- ---------------------------------------------------------------------
-- Saúde e alimentação: tabela separada, só com consentimento próprio.
-- Liderança vê só pela função ver_saude(), que registra na auditoria.
-- ---------------------------------------------------------------------
create table public.pessoa_saude (
  pessoa_id              uuid primary key references public.pessoas (id) on delete cascade,
  alergias               text,
  medicacoes             text,
  restricoes_alimentares text,
  condicoes              text,
  emergencia_nome        text,
  emergencia_telefone    text,
  atualizado_em          timestamptz not null default now()
);
create trigger pessoa_saude_atualizado before update on public.pessoa_saude
  for each row execute function public.tocar_atualizado_em();

-- Retirou o consentimento de saúde → os dados de saúde são apagados
create or replace function public.apagar_saude_sem_consentimento()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'saude' and not new.aceito then
    delete from public.pessoa_saude where pessoa_id = new.pessoa_id;
  end if;
  return new;
end $$;
create trigger consentimentos_saude after insert on public.consentimentos
  for each row execute function public.apagar_saude_sem_consentimento();

-- Auditoria de saúde SEM copiar os dados sensíveis
create or replace function public.auditar_saude()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.auditoria (pessoa_id, acao, tabela, registro_id, detalhe)
  values (public.eu(),
          case tg_op when 'INSERT' then 'inserir' when 'UPDATE' then 'alterar' else 'excluir' end,
          'pessoa_saude', coalesce(new.pessoa_id, old.pessoa_id)::text, 'dados de saúde (conteúdo não registrado)');
  return coalesce(new, old);
end $$;
create trigger auditar_pessoa_saude after insert or update or delete on public.pessoa_saude
  for each row execute function public.auditar_saude();

-- ---------------------------------------------------------------------
-- Negócios (empreendedores). A Vitrine de Serviços usa na Fase 3.
-- ---------------------------------------------------------------------
create table public.negocios (
  id            uuid primary key default gen_random_uuid(),
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  nome          text not null,
  categoria     text,
  descricao     text,
  contato       text,
  instagram     text,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index negocios_pessoa_idx on public.negocios (pessoa_id);
create trigger negocios_atualizado before update on public.negocios
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Grupos da Casa: campos do encontro + participantes
-- ---------------------------------------------------------------------
alter table public.grupos
  add column perfil      text check (perfil in ('homens', 'mulheres', 'jovens', 'casais', 'diamante', 'misto')),
  add column dia_semana  smallint check (dia_semana between 0 and 6), -- 0 = domingo
  add column horario     time,
  add column bairro_id   uuid references public.bairros (id) on delete set null,
  add column endereco    text, -- visível só para participantes (Etapa 2)
  add column status      text not null default 'aberto' check (status in ('aberto', 'multiplicando', 'pausado')),
  add column descricao   text;

create table public.grupo_membros (
  id            uuid primary key default gen_random_uuid(),
  grupo_id      uuid not null references public.grupos (id) on delete cascade,
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  status        text not null default 'pendente' check (status in ('pendente', 'ativo')),
  entrou_em     date,
  saiu_em       date,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index grupo_membros_vigente_idx on public.grupo_membros (grupo_id, pessoa_id) where saiu_em is null;
create index grupo_membros_pessoa_idx on public.grupo_membros (pessoa_id);
create trigger grupo_membros_atualizado before update on public.grupo_membros
  for each row execute function public.tocar_atualizado_em();

-- Participo (ativo) deste grupo?
create or replace function public.participa_do_grupo(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.grupo_membros
                 where grupo_id = g and pessoa_id = public.eu() and status = 'ativo' and saiu_em is null)
$$;

-- Lidero (líder/colíder) este grupo ou o supervisiono (função no grupo pai)?
create or replace function public.lidera_grupo(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.funcoes f
    where f.pessoa_id = public.eu()
      and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
      and (
        (f.grupo_id = g and f.funcao in ('lider', 'colider'))
        or (f.funcao = 'supervisor' and f.grupo_id in (
              select pai_id from public.grupos where id = g
              union
              select gp.pai_id from public.grupos gp where gp.id = (select pai_id from public.grupos where id = g)))
      )
  )
$$;

-- Estrutura atual: uma rede e cinco Grupos da Casa
do $$
declare
  v_igreja uuid;
  v_rede uuid;
  v_mateus uuid;
begin
  select id into v_igreja from public.grupos where tipo = 'igreja' order by criado_em limit 1;
  insert into public.grupos (tipo, nome, pai_id, publico) values ('rede', 'Grupos da Casa', v_igreja, true)
    returning id into v_rede;
  insert into public.grupos (tipo, nome, pai_id, perfil, publico) values
    ('grupo_da_casa', 'Alex e Jadhe',        v_rede, 'casais',   true),
    ('grupo_da_casa', 'Glacilda e Shirley',  v_rede, 'diamante', true),
    ('grupo_da_casa', 'Altair e Luiz',       v_rede, 'homens',   true),
    ('grupo_da_casa', 'João e Gisele',       v_rede, 'jovens',   true),
    ('grupo_da_casa', 'Edina e Josi',        v_rede, 'mulheres', true);
  -- Mateus é o supervisor da rede (se já tiver feito login)
  select id into v_mateus from public.pessoas where lower(email) = 'adm.inicial@icbcacador.com.br';
  if v_mateus is not null then
    insert into public.funcoes (pessoa_id, grupo_id, funcao) values (v_mateus, v_rede, 'supervisor');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Configurações novas
-- ---------------------------------------------------------------------
insert into public.configuracoes (chave, valor, descricao, publico) values
  ('versao_termos', '"2026-12-07"',
   'Versão vigente dos Termos de Uso e da Política de Privacidade. Ao mudar, todos aceitam de novo.', true),
  ('como_conheceu', '["Amigo ou família", "Instagram", "Passei em frente", "Evento da igreja", "Outro"]',
   'Opções de "Como conheceu a igreja".', true),
  ('diretorio', '{
     "papeis": {
       "visitante": {"ver": false, "campos": []},
       "membro":    {"ver": true,  "campos": ["gc", "telefone", "aniversario"]},
       "lider":     {"ver": true,  "campos": ["gc", "telefone", "aniversario", "bairro"]}
     },
     "mostrar_visitantes": false
   }',
   'Quem vê a lista "Pessoas da igreja" e quais informações. Telefone, aniversário e bairro só aparecem se a própria pessoa permitir. Pastores e ADM veem tudo.',
   false);

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('saude', 'ver',          '{pastor,adm}', '{}', 'Ver dados de saúde e alimentação (fica registrado na auditoria)'),
  ('consentimentos', 'ver', '{pastor,adm}', '{}', 'Ver os consentimentos (LGPD) das pessoas'),
  ('pessoas', 'anonimizar', '{adm}',        '{}', 'Atender pedidos de exclusão (anonimizar cadastro)'),
  ('grupos', 'ver_membros', '{pastor,adm}', '{supervisor}', 'Ver participantes de todos os Grupos da Casa');

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.bairros                  enable row level security;
alter table public.familias                 enable row level security;
alter table public.familia_membros          enable row level security;
alter table public.responsaveis_autorizados enable row level security;
alter table public.consentimentos           enable row level security;
alter table public.pessoa_saude             enable row level security;
alter table public.negocios                 enable row level security;
alter table public.grupo_membros            enable row level security;

-- bairros: todos leem (inclusive o cartão do visitante sem login); ADM edita
create policy bairros_ler on public.bairros for select using (true);
create policy bairros_editar on public.bairros for all
  using (public.tem_permissao('configuracoes', 'editar'))
  with check (public.tem_permissao('configuracoes', 'editar'));

-- pessoas: família vê família; responsável edita os filhos
create policy pessoas_ver_familia on public.pessoas for select
  using (public.mesma_familia(id));
create policy pessoas_editar_filhos on public.pessoas for update
  using (crianca and public.sou_responsavel_por(id))
  with check (crianca and public.sou_responsavel_por(id));

-- familias: quem faz parte (inclusive convidado) vê; escrita só por funções
create policy familias_ver on public.familias for select
  using (public.na_familia(id) or public.tem_permissao('pessoas', 'ver_todas'));
create policy familias_renomear on public.familias for update
  using (exists (select 1 from public.familia_membros fm where fm.familia_id = familias.id
                 and fm.pessoa_id = public.eu() and fm.papel = 'responsavel' and fm.status = 'ativo'));

create policy familia_membros_ver on public.familia_membros for select
  using (public.na_familia(familia_id) or public.tem_permissao('pessoas', 'ver_todas'));

-- responsáveis autorizados: os pais gerem; pastor/ADM veem
create policy responsaveis_gerir on public.responsaveis_autorizados for all
  using (public.sou_responsavel_por(crianca_id) and crianca_id <> public.eu())
  with check (public.sou_responsavel_por(crianca_id) and crianca_id <> public.eu());
create policy responsaveis_ver_todos on public.responsaveis_autorizados for select
  using (public.tem_permissao('pessoas', 'ver_todas'));

-- consentimentos: só inserir (nunca alterar/apagar); a pessoa e os pais
create policy consentimentos_ver on public.consentimentos for select
  using (public.sou_responsavel_por(pessoa_id) or public.tem_permissao('consentimentos', 'ver'));
create policy consentimentos_registrar on public.consentimentos for insert
  with check (public.sou_responsavel_por(pessoa_id) and registrado_por = public.eu()
              and (meio = 'app' and pessoa_id = public.eu() or meio = 'responsavel' and pessoa_id <> public.eu()));

-- saúde: só a própria pessoa (ou os pais, para filhos) e só com consentimento
create policy saude_ver on public.pessoa_saude for select
  using (public.sou_responsavel_por(pessoa_id));
create policy saude_inserir on public.pessoa_saude for insert
  with check (public.sou_responsavel_por(pessoa_id) and public.consentiu(pessoa_id, 'saude'));
create policy saude_alterar on public.pessoa_saude for update
  using (public.sou_responsavel_por(pessoa_id))
  with check (public.sou_responsavel_por(pessoa_id) and public.consentiu(pessoa_id, 'saude'));
create policy saude_apagar on public.pessoa_saude for delete
  using (public.sou_responsavel_por(pessoa_id));

-- negócios: a pessoa gere os seus; pastor/ADM veem
create policy negocios_proprios on public.negocios for all
  using (pessoa_id = public.eu()) with check (pessoa_id = public.eu());
create policy negocios_ver_todos on public.negocios for select
  using (public.tem_permissao('pessoas', 'ver_todas'));

-- participantes de grupo
create policy grupo_membros_ver on public.grupo_membros for select
  using (pessoa_id = public.eu()
         or public.participa_do_grupo(grupo_id)
         or public.lidera_grupo(grupo_id)
         or public.tem_permissao('grupos', 'ver_membros'));
-- a pessoa só pode PEDIR para entrar
create policy grupo_membros_pedir on public.grupo_membros for insert
  with check (pessoa_id = public.eu() and status = 'pendente' and saiu_em is null);
-- a pessoa pode cancelar o próprio pedido
create policy grupo_membros_cancelar on public.grupo_membros for delete
  using (pessoa_id = public.eu() and status = 'pendente');
-- líderes, supervisores e quem gere grupos aprovam, adicionam e removem
create policy grupo_membros_gerir on public.grupo_membros for all
  using (public.lidera_grupo(grupo_id) or public.tem_permissao('grupos', 'gerir'))
  with check (public.lidera_grupo(grupo_id) or public.tem_permissao('grupos', 'gerir'));

-- Auditoria das tabelas novas (saúde tem a sua, sem conteúdo)
create trigger auditar_familias after insert or update or delete on public.familias
  for each row execute function public.auditar_alteracao();
create trigger auditar_familia_membros after insert or update or delete on public.familia_membros
  for each row execute function public.auditar_alteracao();
create trigger auditar_responsaveis after insert or update or delete on public.responsaveis_autorizados
  for each row execute function public.auditar_alteracao();
create trigger auditar_consentimentos after insert on public.consentimentos
  for each row execute function public.auditar_alteracao();
create trigger auditar_grupo_membros after insert or update or delete on public.grupo_membros
  for each row execute function public.auditar_alteracao();
create trigger auditar_bairros after insert or update or delete on public.bairros
  for each row execute function public.auditar_alteracao();

-- =====================================================================
-- Funções do app (RPC)
-- =====================================================================

-- Família --------------------------------------------------------------
create or replace function public.criar_familia(p_nome text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_f uuid;
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  if exists (select 1 from public.familia_membros where pessoa_id = v_eu and status = 'ativo') then
    raise exception 'Você já faz parte de uma família.';
  end if;
  insert into public.familias (nome, criado_por) values (coalesce(nullif(trim(p_nome), ''), 'Minha família'), v_eu)
    returning id into v_f;
  insert into public.familia_membros (familia_id, pessoa_id, papel, status) values (v_f, v_eu, 'responsavel', 'ativo');
  return v_f;
end $$;

-- Convida o cônjuge pelo e-mail da conta dele(a) no app
create or replace function public.convidar_conjuge(p_familia uuid, p_email text)
returns text language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_outro uuid; v_nome text;
begin
  if not exists (select 1 from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu
                 and papel = 'responsavel' and status = 'ativo') then
    raise exception 'Você não é responsável por esta família.' using errcode = '42501';
  end if;
  if (select count(*) from public.familia_membros where familia_id = p_familia and papel = 'responsavel') >= 2 then
    raise exception 'Esta família já tem dois responsáveis.';
  end if;
  select id, nome into v_outro, v_nome from public.pessoas
    where lower(email) = lower(trim(p_email)) and ativo and auth_user_id is not null and not crianca;
  if v_outro is null then
    raise exception 'Não encontramos ninguém com esse e-mail no app. Peça para a pessoa entrar no app primeiro.';
  end if;
  if v_outro = v_eu then raise exception 'Esse é o seu próprio e-mail.'; end if;
  if exists (select 1 from public.familia_membros where pessoa_id = v_outro and status = 'ativo') then
    raise exception 'Essa pessoa já faz parte de outra família.';
  end if;
  insert into public.familia_membros (familia_id, pessoa_id, papel, status, convidado_por)
    values (p_familia, v_outro, 'responsavel', 'convidado', v_eu)
    on conflict (familia_id, pessoa_id) do nothing;
  return v_nome;
end $$;

create or replace function public.responder_convite_familia(p_familia uuid, p_aceitar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if not exists (select 1 from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu and status = 'convidado') then
    raise exception 'Convite não encontrado.';
  end if;
  if p_aceitar then
    if exists (select 1 from public.familia_membros where pessoa_id = v_eu and status = 'ativo') then
      raise exception 'Saia da sua família atual antes de aceitar.';
    end if;
    update public.familia_membros set status = 'ativo' where familia_id = p_familia and pessoa_id = v_eu;
    update public.pessoas set estado_civil = coalesce(estado_civil, 'casado') where id = v_eu;
  else
    delete from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu;
  end if;
end $$;

create or replace function public.sair_da_familia(p_familia uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if not exists (select 1 from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu and papel = 'responsavel') then
    raise exception 'Você não faz parte desta família.';
  end if;
  if (select count(*) from public.familia_membros where familia_id = p_familia and papel = 'responsavel' and status = 'ativo' and pessoa_id <> v_eu) = 0
     and exists (select 1 from public.familia_membros where familia_id = p_familia and papel = 'filho') then
    raise exception 'Você é o único responsável pelos filhos desta família. Fale com a secretaria da igreja.';
  end if;
  delete from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu;
  if not exists (select 1 from public.familia_membros where familia_id = p_familia) then
    delete from public.familias where id = p_familia;
  end if;
end $$;

-- Cadastra um filho (criança, sem login)
create or replace function public.adicionar_filho(p_familia uuid, p_nome text, p_nascimento date, p_sexo text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_filho uuid;
begin
  if not exists (select 1 from public.familia_membros where familia_id = p_familia and pessoa_id = v_eu
                 and papel = 'responsavel' and status = 'ativo') then
    raise exception 'Você não é responsável por esta família.' using errcode = '42501';
  end if;
  if coalesce(trim(p_nome), '') = '' then raise exception 'Informe o nome.'; end if;
  if p_nascimento is null or p_nascimento > current_date then raise exception 'Informe a data de nascimento.'; end if;
  insert into public.pessoas (nome, nascimento, sexo, crianca, papel, cadastro_concluido_em)
    values (trim(p_nome), p_nascimento, nullif(p_sexo, ''), true, 'visitante', now())
    returning id into v_filho;
  insert into public.familia_membros (familia_id, pessoa_id, papel, status, convidado_por)
    values (p_familia, v_filho, 'filho', 'ativo', v_eu);
  return v_filho;
end $$;

create or replace function public.remover_filho(p_filho uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.sou_responsavel_por(p_filho) and p_filho <> public.eu()) then
    raise exception 'Você não é responsável por esta criança.' using errcode = '42501';
  end if;
  perform set_config('icb.sistema', '1', true);
  delete from public.familia_membros where pessoa_id = p_filho;
  delete from public.responsaveis_autorizados where crianca_id = p_filho;
  delete from public.pessoa_saude where pessoa_id = p_filho;
  update public.pessoas set ativo = false where id = p_filho and crianca;
  perform set_config('icb.sistema', '', true);
end $$;

-- Tela "Minha família": membros (com nomes) e convites recebidos
create or replace function public.minha_familia()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_f uuid;
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  select familia_id into v_f from public.familia_membros where pessoa_id = v_eu and status = 'ativo' limit 1;
  return jsonb_build_object(
    'familia', (select jsonb_build_object('id', f.id, 'nome', f.nome) from public.familias f where f.id = v_f),
    'membros', coalesce((select jsonb_agg(jsonb_build_object(
        'pessoa_id', p.id, 'nome', p.nome, 'foto_url', p.foto_url, 'papel', fm.papel, 'status', fm.status,
        'nascimento', p.nascimento, 'sexo', p.sexo, 'eu', p.id = v_eu) order by fm.papel desc, p.nascimento nulls first)
      from public.familia_membros fm join public.pessoas p on p.id = fm.pessoa_id
      where fm.familia_id = v_f), '[]'),
    'convites', coalesce((select jsonb_agg(jsonb_build_object(
        'familia_id', f.id, 'familia', f.nome, 'convidado_por', q.nome))
      from public.familia_membros fm join public.familias f on f.id = fm.familia_id
      left join public.pessoas q on q.id = fm.convidado_por
      where fm.pessoa_id = v_eu and fm.status = 'convidado'), '[]')
  );
end $$;

-- Liderança: ver dados de saúde (registra quem viu) ------------------
create or replace function public.ver_saude(p_pessoa uuid)
returns setof public.pessoa_saude language plpgsql security definer set search_path = public as $$
begin
  if not (public.sou_responsavel_por(p_pessoa) or public.tem_permissao('saude', 'ver')) then
    raise exception 'Você não tem permissão para ver dados de saúde.' using errcode = '42501';
  end if;
  if p_pessoa <> public.eu() then
    perform public.registrar_auditoria('ver', 'pessoa_saude', p_pessoa::text, 'viu os dados de saúde');
  end if;
  return query select * from public.pessoa_saude where pessoa_id = p_pessoa;
end $$;

-- Diretório "Pessoas da igreja" ----------------------------------------
create or replace function public.diretorio()
returns table (
  id uuid, nome text, foto_url text, papel public.papel_global,
  grupos text, telefone text, aniversario text, bairro text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_papel public.papel_global := public.meu_papel();
  v_cfg jsonb;
  v_tudo boolean := public.tem_permissao('pessoas', 'ver_todas');
  v_campos jsonb;
  v_visitantes boolean;
begin
  if v_papel is null then
    raise exception 'Entre no app primeiro.' using errcode = '42501';
  end if;
  select valor into v_cfg from public.configuracoes where chave = 'diretorio';
  v_cfg := coalesce(v_cfg, '{}'::jsonb);
  if not v_tudo and not coalesce((v_cfg #>> array['papeis', v_papel::text, 'ver'])::boolean, false) then
    return;
  end if;
  v_campos := case when v_tudo then '["gc","telefone","aniversario","bairro"]'::jsonb
                   else coalesce(v_cfg #> array['papeis', v_papel::text, 'campos'], '[]'::jsonb) end;
  v_visitantes := v_tudo or coalesce((v_cfg ->> 'mostrar_visitantes')::boolean, false);

  return query
  select p.id, p.nome, p.foto_url, p.papel,
    case when v_campos ? 'gc' then (
      select string_agg(coalesce(case g.perfil
               when 'homens' then 'Homens' when 'mulheres' then 'Mulheres' when 'jovens' then 'Jovens'
               when 'casais' then 'Casais' when 'diamante' then 'Diamante' when 'misto' then 'Misto' end || ' · ', '')
             || g.nome, ', ' order by g.nome)
      from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
      where gm.pessoa_id = p.id and gm.status = 'ativo' and gm.saiu_em is null and g.tipo = 'grupo_da_casa')
    end,
    case when v_campos ? 'telefone' and (v_tudo or p.id = public.eu() or coalesce((p.privacidade ->> 'telefone')::boolean, false))
         then p.celular end,
    case when v_campos ? 'aniversario' and (v_tudo or p.id = public.eu() or coalesce((p.privacidade ->> 'aniversario')::boolean, false))
         then to_char(p.nascimento, 'DD/MM') end,
    case when v_campos ? 'bairro' and (v_tudo or p.id = public.eu() or coalesce((p.privacidade ->> 'bairro')::boolean, false))
         then (select b.nome from public.bairros b where b.id = p.bairro_id) end
  from public.pessoas p
  where p.ativo and not p.crianca and p.auth_user_id is not null
    and (v_visitantes or p.papel <> 'visitante' or p.id = public.eu())
  order by p.nome;
end $$;

-- LGPD: exportar meus dados --------------------------------------------
create or replace function public.meus_dados()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'gerado_em', now(),
    'cadastro', (select to_jsonb(p) - 'auth_user_id' from public.pessoas p where p.id = v_eu),
    'saude', (select to_jsonb(s) from public.pessoa_saude s where s.pessoa_id = v_eu),
    'consentimentos', coalesce((select jsonb_agg(to_jsonb(c) - 'registrado_por' order by c.criado_em)
                                from public.consentimentos c where c.pessoa_id = v_eu), '[]'),
    'familia', coalesce((select jsonb_agg(jsonb_build_object(
                           'familia', f.nome, 'pessoa', p.nome, 'papel', fm.papel, 'status', fm.status,
                           'nascimento', case when p.crianca then p.nascimento end))
                         from public.familia_membros meu
                         join public.familias f on f.id = meu.familia_id
                         join public.familia_membros fm on fm.familia_id = f.id
                         join public.pessoas p on p.id = fm.pessoa_id
                         where meu.pessoa_id = v_eu), '[]'),
    'grupos', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.nome, 'status', gm.status,
                           'entrou_em', gm.entrou_em, 'saiu_em', gm.saiu_em))
                        from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
                        where gm.pessoa_id = v_eu), '[]'),
    'funcoes', coalesce((select jsonb_agg(jsonb_build_object('funcao', fu.funcao, 'grupo', g.nome,
                           'inicio', fu.inicio, 'fim', fu.fim))
                         from public.funcoes fu left join public.grupos g on g.id = fu.grupo_id
                         where fu.pessoa_id = v_eu), '[]'),
    'negocios', coalesce((select jsonb_agg(to_jsonb(n) - 'pessoa_id') from public.negocios n where n.pessoa_id = v_eu), '[]')
  );
end $$;

-- LGPD: pedir exclusão (o ADM atende, anonimizando) ---------------------
create or replace function public.pedir_exclusao(p_cancelar boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  perform set_config('icb.sistema', '1', true);
  update public.pessoas set exclusao_solicitada_em = case when p_cancelar then null else now() end where id = v_eu;
  perform set_config('icb.sistema', '', true);
  perform public.registrar_auditoria(case when p_cancelar then 'cancelar_exclusao' else 'pedir_exclusao' end,
                                     'pessoas', v_eu::text, null);
end $$;

-- Anonimiza o cadastro: apaga dados pessoais, mantém só o histórico
-- necessário (consentimentos dados e números agregados).
create or replace function public.anonimizar_pessoa(p_pessoa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_auth uuid;
begin
  if not public.tem_permissao('pessoas', 'anonimizar') then
    raise exception 'Você não tem permissão para excluir cadastros.' using errcode = '42501';
  end if;
  if p_pessoa = public.eu() then
    raise exception 'Você não pode excluir o seu próprio cadastro por aqui.' using errcode = '42501';
  end if;
  if (select papel from public.pessoas where id = p_pessoa) = 'adm' then
    raise exception 'Tire o papel de ADM antes de excluir este cadastro.' using errcode = '42501';
  end if;
  perform public.registrar_auditoria('anonimizar', 'pessoas', p_pessoa::text, 'cadastro anonimizado (LGPD)');
  perform set_config('icb.sistema', '1', true);
  select auth_user_id into v_auth from public.pessoas where id = p_pessoa;
  -- Filhos que só tinham esta pessoa como responsável também são anonimizados
  update public.pessoas c set nome = 'Cadastro removido', nascimento = null, sexo = null, ativo = false
   where c.crianca and c.id in (
     select f.pessoa_id from public.familia_membros f
     join public.familia_membros r on r.familia_id = f.familia_id and r.pessoa_id = p_pessoa
     where f.papel = 'filho')
   and not exists (
     select 1 from public.familia_membros f2
     join public.familia_membros r2 on r2.familia_id = f2.familia_id
     where f2.pessoa_id = c.id and r2.papel = 'responsavel' and r2.status = 'ativo' and r2.pessoa_id <> p_pessoa);
  delete from public.pessoa_saude where pessoa_id = p_pessoa;
  delete from public.negocios where pessoa_id = p_pessoa;
  delete from public.familia_membros where pessoa_id = p_pessoa;
  delete from public.familias f where not exists (
    select 1 from public.familia_membros fm where fm.familia_id = f.id and fm.papel = 'responsavel');
  update public.grupo_membros set saiu_em = current_date where pessoa_id = p_pessoa and saiu_em is null;
  update public.funcoes set fim = current_date where pessoa_id = p_pessoa and (fim is null or fim > current_date);
  update public.pessoas set
    nome = 'Cadastro removido', email = null, foto_url = null, celular = null, nascimento = null,
    sexo = null, estado_civil = null, cep = null, endereco = null, numero = null, complemento = null,
    bairro_id = null, cidade = null, uf = null, como_conheceu = null, conversao_data = null,
    batizado = null, batismo_data = null, profissao = null, talentos = '{}',
    ativo = false, auth_user_id = null, exclusao_solicitada_em = null
  where id = p_pessoa;
  -- Tira os dados pessoais das cópias guardadas na auditoria
  update public.auditoria set dados_antes = null, dados_depois = null
   where tabela in ('pessoas', 'familia_membros', 'grupo_membros') and registro_id = p_pessoa::text;
  -- Remove a conta de login (se o Supabase permitir; senão fica sem vínculo)
  if v_auth is not null then
    begin
      delete from auth.users where id = v_auth;
    exception when others then null;
    end;
  end if;
  perform set_config('icb.sistema', '', true);
end $$;

-- =====================================================================
-- Privilégios
-- =====================================================================
grant select on public.bairros to anon, authenticated;
grant insert, update, delete on public.bairros to authenticated;
grant select, update (nome) on public.familias to authenticated;
grant select on public.familia_membros to authenticated;
grant select, insert, update, delete on public.responsaveis_autorizados to authenticated;
grant select, insert on public.consentimentos to authenticated;
grant select, insert, update, delete on public.pessoa_saude, public.negocios, public.grupo_membros to authenticated;
revoke all on public.familias, public.familia_membros, public.responsaveis_autorizados,
  public.consentimentos, public.pessoa_saude, public.negocios, public.grupo_membros from anon;

-- Funções de gatilho e utilitárias: não chamáveis pela API
revoke execute on function public.proteger_campos_pessoa() from public, anon, authenticated;
revoke execute on function public.apagar_saude_sem_consentimento() from public, anon, authenticated;
revoke execute on function public.auditar_saude() from public, anon, authenticated;
revoke execute on function public.modo_sistema() from public, anon, authenticated;

-- RPCs só para quem está logado
do $$
declare f text;
begin
  foreach f in array array[
    'criar_familia(text)', 'convidar_conjuge(uuid, text)', 'responder_convite_familia(uuid, boolean)',
    'sair_da_familia(uuid)', 'adicionar_filho(uuid, text, date, text)', 'remover_filho(uuid)',
    'ver_saude(uuid)', 'diretorio()', 'minha_familia()', 'meus_dados()', 'pedir_exclusao(boolean)', 'anonimizar_pessoa(uuid)',
    'sou_responsavel_por(uuid)', 'mesma_familia(uuid)', 'na_familia(uuid)', 'consentiu(uuid, text)',
    'participa_do_grupo(uuid)', 'lidera_grupo(uuid)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
