-- =====================================================================
-- Fase 1C, Etapa 3 — Escalas, trocas, indisponibilidade, roteiro do culto e manual dos ministérios
--
-- Cada ministério define as suas funções de escala (quantas pessoas, em que dias, em que momentos do culto).
-- O líder gera a escala do mês (rodízio justo, respeita indisponibilidade e conflitos), revisa e publica.
-- "Ministrar a Palavra" quem define são os pastores. Troca: a pessoa pede, um colega aceita, o líder aprova.
-- Roteiro do culto (sequência, responsáveis e músicas): veem os escalados do culto e a liderança.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Ministérios novos: Adoração (som, dízimos e ofertas, Palavra) e Limpeza
-- ---------------------------------------------------------------------
do $$
declare v_igreja uuid;
begin
  select id into v_igreja from public.grupos where tipo = 'igreja' order by criado_em limit 1;
  if v_igreja is null then return; end if;
  if not exists (select 1 from public.grupos where tipo = 'ministerio' and nome = 'Adoração') then
    insert into public.grupos (tipo, nome, pai_id, publico, descricao, atuacoes) values
      ('ministerio', 'Adoração', v_igreja, true,
       'Cuida do andamento do culto: som, momento dos dízimos e ofertas e a ministração da Palavra.',
       array['Som', 'Dízimos e ofertas']);
  end if;
  if not exists (select 1 from public.grupos where tipo = 'ministerio' and nome = 'Limpeza') then
    insert into public.grupos (tipo, nome, pai_id, publico, descricao, atuacoes) values
      ('ministerio', 'Limpeza', v_igreja, true,
       'Deixa a casa pronta para o culto: limpeza todo sábado.', array['Limpeza']);
  end if;
end $$;

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('momentos_culto', '[{"id":"chegada","nome":"Chegada"},{"id":"louvor","nome":"Louvor"},{"id":"palavra","nome":"Palavra"},{"id":"final","nome":"Encerramento"}]',
   'Momentos do culto, usados para evitar conflito de escala.', true)
on conflict (chave) do nothing;

create or replace function public.categoria_notificacao(p_origem text)
returns text language sql immutable set search_path = public as $$
  select case p_origem
    when 'aviso' then 'avisos' when 'ministracao' then 'culto'
    when 'gc_material' then 'estudo_gc' when 'familia' then 'familia'
    when 'aniversario' then 'aniversarios'
    when 'oracao' then 'oracao' when 'oracao_pedido' then 'oracao'
    when 'mural' then 'mural' when 'mural_grupo' then 'mural'
    when 'chat' then 'chat'
    when 'evento' then 'agenda' when 'evento_cancelado' then 'agenda' when 'inscricao' then 'agenda'
    when 'escala' then 'escalas' when 'escala_lembrete' then 'escalas' when 'escala_troca' then 'escalas'
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.escala_funcoes (
  id          uuid primary key default gen_random_uuid(),
  grupo_id    uuid not null references public.grupos (id) on delete cascade,
  nome        text not null check (length(trim(nome)) between 1 and 60),
  atuacao     text check (atuacao is null or length(atuacao) <= 60), -- quem pode: participante com esta atuação (nulo = qualquer um)
  quantidade  smallint not null default 1 check (quantidade between 1 and 20),
  quando      text not null default 'cultos' check (quando in ('cultos', 'dia')), -- nos cultos destes dias | no dia, sem culto (limpeza)
  dias        smallint[] not null default '{0}' check (cardinality(dias) between 1 and 7 and dias <@ '{0,1,2,3,4,5,6}'::smallint[]),
  momentos    text[] not null default '{chegada,louvor,palavra,final}'
              check (cardinality(momentos) >= 1 and momentos <@ '{chegada,louvor,palavra,final}'::text[]),
  define      text not null default 'lider' check (define in ('lider', 'pastores')),
  instrucoes  text not null default '' check (length(instrucoes) <= 2000),
  ordem       smallint not null default 0,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (grupo_id, nome)
);

create table public.escalas (
  id            uuid primary key default gen_random_uuid(),
  funcao_id     uuid not null references public.escala_funcoes (id) on delete cascade,
  evento_id     uuid references public.eventos (id) on delete cascade,
  data          date not null,
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  status        text not null default 'pendente' check (status in ('pendente', 'confirmado', 'recusou')),
  motivo        text check (length(motivo) <= 300),
  publicada     boolean not null default false,
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index escalas_vaga_idx on public.escalas (funcao_id, coalesce(evento_id, '00000000-0000-0000-0000-000000000000'::uuid), data, pessoa_id);
create index escalas_pessoa_idx on public.escalas (pessoa_id, data);
create index escalas_evento_idx on public.escalas (evento_id);
create index escalas_data_idx on public.escalas (data);
create trigger escalas_atualizado before update on public.escalas
  for each row execute function public.tocar_atualizado_em();

create table public.indisponibilidades (
  id         uuid primary key default gen_random_uuid(),
  pessoa_id  uuid not null references public.pessoas (id) on delete cascade default public.eu(),
  de         date not null,
  ate        date not null,
  motivo     text not null default '' check (length(motivo) <= 200),
  criado_em  timestamptz not null default now(),
  check (ate >= de and ate - de <= 366)
);
create index indisponibilidades_pessoa_idx on public.indisponibilidades (pessoa_id, de);

create table public.trocas_escala (
  id             uuid primary key default gen_random_uuid(),
  escala_id      uuid not null references public.escalas (id) on delete cascade,
  pedido_por     uuid not null references public.pessoas (id) on delete cascade,
  substituto_id  uuid references public.pessoas (id) on delete set null,
  status         text not null default 'aberta' check (status in ('aberta', 'aceita', 'aprovada', 'recusada', 'cancelada')),
  motivo         text not null default '' check (length(motivo) <= 300),
  decidida_por   uuid references public.pessoas (id) on delete set null,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create unique index trocas_escala_aberta_idx on public.trocas_escala (escala_id) where status in ('aberta', 'aceita');
create trigger trocas_escala_atualizado before update on public.trocas_escala
  for each row execute function public.tocar_atualizado_em();

create table public.musicas (
  id         uuid primary key default gen_random_uuid(),
  titulo     text not null check (length(trim(titulo)) between 1 and 120),
  artista    text not null default '' check (length(artista) <= 120),
  tom        text not null default '' check (length(tom) <= 8),
  link       text not null default '' check (link = '' or (link ~ '^https?://' and length(link) <= 500)),
  criado_por uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em  timestamptz not null default now()
);
create unique index musicas_unica_idx on public.musicas (lower(titulo), lower(artista));

create table public.roteiro_itens (
  id                uuid primary key default gen_random_uuid(),
  evento_id         uuid not null references public.eventos (id) on delete cascade,
  ordem             smallint not null,
  titulo            text not null check (length(trim(titulo)) between 1 and 120),
  duracao_min       smallint check (duracao_min between 1 and 240),
  funcao_id         uuid references public.escala_funcoes (id) on delete set null, -- responsável = quem está escalado nesta função
  responsavel_texto text not null default '' check (length(responsavel_texto) <= 120),
  observacao        text not null default '' check (length(observacao) <= 1000)
);
create index roteiro_itens_evento_idx on public.roteiro_itens (evento_id, ordem);

create table public.roteiro_musicas (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.roteiro_itens (id) on delete cascade,
  musica_id  uuid not null references public.musicas (id) on delete cascade,
  ordem      smallint not null,
  tom        text not null default '' check (length(tom) <= 8)
);
create index roteiro_musicas_item_idx on public.roteiro_musicas (item_id, ordem);
create index roteiro_musicas_musica_idx on public.roteiro_musicas (musica_id);

create table public.ministerio_manuais (
  grupo_id       uuid primary key references public.grupos (id) on delete cascade,
  texto          text not null default '' check (length(texto) <= 30000),
  atualizado_por uuid references public.pessoas (id) on delete set null,
  atualizado_em  timestamptz not null default now()
);

-- Tudo passa pelas funções abaixo (sem leitura ou escrita direta), menos a própria indisponibilidade
alter table public.escala_funcoes enable row level security;
alter table public.escalas enable row level security;
alter table public.indisponibilidades enable row level security;
alter table public.trocas_escala enable row level security;
alter table public.musicas enable row level security;
alter table public.roteiro_itens enable row level security;
alter table public.roteiro_musicas enable row level security;
alter table public.ministerio_manuais enable row level security;

create policy indisponibilidades_minhas on public.indisponibilidades for all
  using (pessoa_id = public.eu()) with check (pessoa_id = public.eu());
grant select, insert, delete on public.indisponibilidades to authenticated;

-- ---------------------------------------------------------------------
-- Quem pode o quê
-- ---------------------------------------------------------------------
-- Monta a escala do ministério: liderança dele, pastores e ADM
create or replace function public.gere_escala(p_grupo uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or coalesce(public.lidera_grupo(p_grupo), false)
$$;

-- Escala esta função ("Ministrar a Palavra": só pastores)
create or replace function public.pode_escalar(p_funcao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case f.define when 'pastores' then public.tem_papel_minimo('pastor') else public.gere_escala(f.grupo_id) end
                     from public.escala_funcoes f where f.id = p_funcao), false)
$$;

create or replace function public.lidera_algum_ministerio()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.funcoes f join public.grupos g on g.id = f.grupo_id
                  where f.pessoa_id = public.eu() and g.tipo = 'ministerio' and f.funcao in ('lider', 'colider')
                    and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))
$$;

-- Roteiro: escalados do culto + liderança (pastores, ADM, líderes de ministério)
create or replace function public.ve_roteiro(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or public.lidera_algum_ministerio()
      or exists (select 1 from public.escalas s where s.evento_id = p_evento and s.pessoa_id = public.eu()
                    and s.publicada and s.status <> 'recusou')
$$;

create or replace function public.edita_roteiro()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or public.lidera_algum_ministerio()
$$;

-- A pessoa pode servir nesta função? (até existir o Trilho: ser membro e participar do ministério com a atuação marcada)
create or replace function public.pode_servir(p_pessoa uuid, p_funcao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when f.define = 'pastores'
             then exists (select 1 from public.pessoas p where p.id = p_pessoa and p.ativo and public.nivel_papel(p.papel) >= 2)
           else exists (select 1 from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id
                         where gm.grupo_id = f.grupo_id and gm.pessoa_id = p_pessoa and gm.status = 'ativo'
                           and gm.saiu_em is null and p.ativo and public.nivel_papel(p.papel) >= 2
                           and (f.atuacao is null or f.atuacao = any (gm.atuacoes))) end
      from public.escala_funcoes f where f.id = p_funcao), false)
$$;

create or replace function public.indisponivel(p_pessoa uuid, p_data date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.indisponibilidades i where i.pessoa_id = p_pessoa and p_data between i.de and i.ate)
$$;

-- Conflito: no mesmo culto só se os momentos se cruzam; em outro culto, se os horários se cruzam
create or replace function public.conflito_escala(p_pessoa uuid, p_funcao uuid, p_evento uuid, p_data date, p_ignorar uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare f public.escala_funcoes; v text;
begin
  select * into f from public.escala_funcoes where id = p_funcao;
  if p_evento is not null then
    select ef.nome into v from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
     where s.pessoa_id = p_pessoa and s.evento_id = p_evento and s.id is distinct from p_ignorar
       and s.status <> 'recusou' and s.funcao_id <> p_funcao and ef.momentos && f.momentos limit 1;
    if v is not null then return 'já está em ' || v || ' no mesmo momento do culto'; end if;
    select e2.titulo into v from public.escalas s
      join public.eventos e2 on e2.id = s.evento_id
      join public.eventos e on e.id = p_evento
     where s.pessoa_id = p_pessoa and s.evento_id <> p_evento and s.id is distinct from p_ignorar and s.status <> 'recusou'
       and tstzrange(e.inicio, e.fim) && tstzrange(e2.inicio, e2.fim) limit 1;
    if v is not null then return 'já está escalado(a) em ' || v || ' no mesmo horário'; end if;
  else
    select ef.nome into v from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
     where s.pessoa_id = p_pessoa and s.data = p_data and s.evento_id is null and s.id is distinct from p_ignorar
       and s.status <> 'recusou' and s.funcao_id <> p_funcao limit 1;
    if v is not null then return 'já está em ' || v || ' neste dia'; end if;
  end if;
  return null;
end $$;

-- Quem decide sobre a função (líderes do ministério ou, na Palavra, os pastores)
create or replace function public.lideres_da_funcao(p_funcao uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array(
    select distinct x from (
      select fu.pessoa_id x from public.escala_funcoes f
        join public.funcoes fu on fu.grupo_id = f.grupo_id and fu.funcao in ('lider', 'colider')
       where f.id = p_funcao and f.define = 'lider' and fu.inicio <= current_date and (fu.fim is null or fu.fim >= current_date)
      union
      select p.id from public.escala_funcoes f, public.pessoas p
       where f.id = p_funcao and f.define = 'pastores' and p.ativo and p.papel in ('pastor', 'adm')
    ) t where x is not null), '{}')
$$;

-- Texto de "quando" de uma escala
create or replace function public.quando_escala(p_evento uuid, p_data date)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select e.titulo || ' · ' || public.quando_evento(e.inicio) from public.eventos e where e.id = p_evento),
                  (array['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'])[extract(dow from p_data)::int + 1] || ' ' || to_char(p_data, 'DD/MM'))
$$;

-- Lembrete na véspera, às 19h (sai da fila se a escala mudar)
create or replace function public.agendar_lembrete_escala(p_escala uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s record; v_quando timestamptz;
begin
  update public.notificacoes set status = 'cancelada'
   where origem = 'escala_lembrete' and origem_id = p_escala and status = 'agendada';
  select e.*, f.nome funcao, f.instrucoes into s from public.escalas e join public.escala_funcoes f on f.id = e.funcao_id
   where e.id = p_escala and e.publicada and e.status <> 'recusou';
  if not found then return; end if;
  v_quando := public.instante_local(s.data - 1, '19:00');
  if v_quando <= now() then return; end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para, criado_por)
  values ('Amanhã você serve: ' || s.funcao,
          public.quando_escala(s.evento_id, s.data) || case when s.instrucoes <> '' then E'\n' || left(s.instrucoes, 300) else '' end,
          '#/escalas', 'pessoas', array[s.pessoa_id], 'escala_lembrete', s.id, v_quando, null);
end $$;

-- ---------------------------------------------------------------------
-- Funções do ministério
-- ---------------------------------------------------------------------
create or replace function public.salvar_funcao_escala(p_id uuid, p_grupo uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_define text; v_atual public.escala_funcoes;
begin
  if p_id is not null then
    select * into v_atual from public.escala_funcoes where id = p_id;
    if not found then raise exception 'Função não encontrada.'; end if;
    p_grupo := v_atual.grupo_id;
  end if;
  if not public.gere_escala(p_grupo) then
    raise exception 'Só a liderança do ministério monta as escalas.' using errcode = '42501';
  end if;
  v_define := coalesce(p_dados ->> 'define', v_atual.define, 'lider');
  if v_define is distinct from coalesce(v_atual.define, 'lider') and not public.tem_papel_minimo('pastor') then
    raise exception 'Só pastores mudam quem define esta função.' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.escala_funcoes (grupo_id, nome, atuacao, quantidade, quando, dias, momentos, define, instrucoes, ordem)
    values (p_grupo, trim(p_dados ->> 'nome'), nullif(trim(p_dados ->> 'atuacao'), ''),
            coalesce((p_dados ->> 'quantidade')::smallint, 1), coalesce(p_dados ->> 'quando', 'cultos'),
            coalesce(array(select jsonb_array_elements_text(p_dados -> 'dias')::smallint), '{0}'),
            coalesce(array(select jsonb_array_elements_text(p_dados -> 'momentos')), '{chegada,louvor,palavra,final}'),
            v_define, coalesce(p_dados ->> 'instrucoes', ''),
            coalesce((select max(ordem) + 1 from public.escala_funcoes where grupo_id = p_grupo), 0))
    returning id into v_id;
  else
    update public.escala_funcoes set
      nome = coalesce(trim(p_dados ->> 'nome'), nome),
      atuacao = case when p_dados ? 'atuacao' then nullif(trim(p_dados ->> 'atuacao'), '') else atuacao end,
      quantidade = coalesce((p_dados ->> 'quantidade')::smallint, quantidade),
      quando = coalesce(p_dados ->> 'quando', quando),
      dias = case when p_dados ? 'dias' then array(select jsonb_array_elements_text(p_dados -> 'dias')::smallint) else dias end,
      momentos = case when p_dados ? 'momentos' then array(select jsonb_array_elements_text(p_dados -> 'momentos')) else momentos end,
      define = v_define,
      instrucoes = coalesce(p_dados ->> 'instrucoes', instrucoes),
      ativo = coalesce((p_dados ->> 'ativo')::boolean, ativo)
     where id = p_id;
  end if;
  return v_id;
end $$;

-- Apaga a função; se já tem escala, só desativa (o histórico fica)
create or replace function public.apagar_funcao_escala(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_grupo uuid;
begin
  select grupo_id into v_grupo from public.escala_funcoes where id = p_id;
  if v_grupo is null or not public.gere_escala(v_grupo) then
    raise exception 'Só a liderança do ministério monta as escalas.' using errcode = '42501';
  end if;
  delete from public.escalas where funcao_id = p_id and data >= public.hoje_local() and not publicada;
  if exists (select 1 from public.escalas where funcao_id = p_id) then
    update public.escala_funcoes set ativo = false where id = p_id;
  else
    delete from public.escala_funcoes where id = p_id;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Vagas do período (cada culto/dia × função)
-- ---------------------------------------------------------------------
create or replace function public.vagas_escala(p_grupo uuid, p_de date, p_ate date)
returns table (funcao_id uuid, evento_id uuid, data date, inicio timestamptz, titulo text)
language sql stable security definer set search_path = public as $$
  select f.id, e.id, (e.inicio at time zone 'America/Sao_Paulo')::date, e.inicio, e.titulo
    from public.escala_funcoes f
    join public.eventos e on e.tipo = 'culto' and not e.cancelado
     and (e.inicio at time zone 'America/Sao_Paulo')::date between p_de and p_ate
     and extract(dow from e.inicio at time zone 'America/Sao_Paulo')::smallint = any (f.dias)
   where f.grupo_id = p_grupo and f.ativo and f.quando = 'cultos'
  union all
  select f.id, null, d::date, public.instante_local(d::date, '08:00'), f.nome
    from public.escala_funcoes f, generate_series(p_de, p_ate, interval '1 day') d
   where f.grupo_id = p_grupo and f.ativo and f.quando = 'dia' and extract(dow from d)::smallint = any (f.dias)
$$;

-- Escala do mês de um ministério (a liderança vê o rascunho; quem serve vê o publicado)
create or replace function public.escala_mes(p_grupo uuid, p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_de date := date_trunc('month', p_mes)::date; v_ate date; v_gere boolean := public.gere_escala(p_grupo);
begin
  v_ate := (v_de + interval '1 month')::date - 1;
  if not (v_gere or public.participa_do_grupo(p_grupo) or public.tem_papel_minimo('pastor')) then
    raise exception 'A escala aparece para quem serve no ministério.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'gere', v_gere,
    'pastor', public.tem_papel_minimo('pastor'),
    'funcoes', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'atuacao', f.atuacao,
        'quantidade', f.quantidade, 'quando', f.quando, 'dias', f.dias, 'momentos', f.momentos, 'define', f.define,
        'instrucoes', f.instrucoes, 'posso', public.pode_escalar(f.id)) order by f.ordem, f.nome)
      from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo), '[]'),
    'vagas', coalesce((select jsonb_agg(jsonb_build_object(
        'funcao_id', v.funcao_id, 'evento_id', v.evento_id, 'data', v.data, 'inicio', v.inicio, 'titulo', v.titulo,
        'pessoas', coalesce((select jsonb_agg(jsonb_build_object('escala_id', s.id, 'pessoa_id', s.pessoa_id, 'nome', p.nome,
              'foto_url', p.foto_url, 'status', s.status, 'motivo', case when v_gere then s.motivo end, 'publicada', s.publicada,
              'troca', (select t.status from public.trocas_escala t where t.escala_id = s.id and t.status in ('aberta', 'aceita'))) order by p.nome)
            from public.escalas s join public.pessoas p on p.id = s.pessoa_id
           where s.funcao_id = v.funcao_id and s.data = v.data and s.evento_id is not distinct from v.evento_id
             and (v_gere or s.publicada)), '[]')) order by v.inicio, (select ordem from public.escala_funcoes where id = v.funcao_id), v.funcao_id)
      from public.vagas_escala(p_grupo, v_de, v_ate) v), '[]'),
    'rascunho', (select count(*) from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                  where v_gere and f.grupo_id = p_grupo and not s.publicada and s.data between v_de and v_ate
                    and public.pode_escalar(f.id)),
    -- quem pode servir em cada função, com quantas vezes já foi escalado no mês e os dias em que não pode
    'pessoas', case when v_gere then coalesce((select jsonb_agg(x order by x ->> 'nome') from (
        select jsonb_build_object('id', p.id, 'nome', p.nome,
          'funcoes', array(select f.id from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo and public.pode_servir(p.id, f.id)),
          'vezes', (select count(*) from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                     where s.pessoa_id = p.id and f.grupo_id = p_grupo and s.data between v_de and v_ate and s.status <> 'recusou'),
          'indisponivel', coalesce((select jsonb_agg(jsonb_build_object('de', i.de, 'ate', i.ate, 'motivo', i.motivo))
              from public.indisponibilidades i where i.pessoa_id = p.id and i.ate >= v_de and i.de <= v_ate), '[]')) x
          from public.pessoas p
         where p.ativo and exists (select 1 from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo and public.pode_servir(p.id, f.id))
      ) t), '[]') end
  );
end $$;

-- ---------------------------------------------------------------------
-- Montar: gerar automático, escalar à mão, tirar, publicar
-- ---------------------------------------------------------------------
create or replace function public.escalar(p_funcao uuid, p_evento uuid, p_data date, p_pessoa uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_conflito text; v_nome text; e public.eventos;
begin
  if not public.pode_escalar(p_funcao) then
    raise exception 'Você não monta a escala desta função.' using errcode = '42501';
  end if;
  if p_evento is not null then
    select * into e from public.eventos where id = p_evento;
    if not found or e.cancelado then raise exception 'Culto não encontrado ou cancelado.'; end if;
    p_data := (e.inicio at time zone 'America/Sao_Paulo')::date;
  end if;
  if p_data < public.hoje_local() then raise exception 'Esta data já passou.'; end if;
  select nome into v_nome from public.pessoas where id = p_pessoa;
  if not public.pode_servir(p_pessoa, p_funcao) then
    raise exception '% não serve nesta função (precisa ser membro e participar do ministério com a função marcada).', coalesce(v_nome, 'A pessoa');
  end if;
  if public.indisponivel(p_pessoa, p_data) then
    raise exception '% marcou que não pode nesse dia.', v_nome;
  end if;
  v_conflito := public.conflito_escala(p_pessoa, p_funcao, p_evento, p_data);
  if v_conflito is not null then raise exception '% %.', v_nome, v_conflito; end if;
  if exists (select 1 from public.escalas where funcao_id = p_funcao and evento_id is not distinct from p_evento
               and data = p_data and pessoa_id = p_pessoa) then
    raise exception '% já está nesta escala.', v_nome;
  end if;
  insert into public.escalas (funcao_id, evento_id, data, pessoa_id) values (p_funcao, p_evento, p_data, p_pessoa)
  returning id into v_id;
  return v_id;
end $$;

-- Preenche as vagas vazias do mês (só datas futuras, como rascunho): rodízio justo, sem indisponível nem conflito
create or replace function public.gerar_escala(p_grupo uuid, p_mes date)
returns int language plpgsql security definer set search_path = public as $$
declare v_de date := greatest(date_trunc('month', p_mes)::date, public.hoje_local()); v_ate date;
        v record; v_pessoa uuid; v_faltam int; v_n int := 0;
begin
  if not public.gere_escala(p_grupo) then
    raise exception 'Só a liderança do ministério monta as escalas.' using errcode = '42501';
  end if;
  v_ate := (date_trunc('month', p_mes) + interval '1 month')::date - 1;
  for v in select vg.*, f.quantidade, f.define from public.vagas_escala(p_grupo, v_de, v_ate) vg
             join public.escala_funcoes f on f.id = vg.funcao_id
            where public.pode_escalar(f.id) and f.define = 'lider'
            -- em cada culto, primeiro as funções com menos gente que pode servir (violão antes de vocal)
            order by vg.inicio, (select count(*) from public.pessoas p where public.pode_servir(p.id, f.id)), f.ordem loop
    v_faltam := v.quantidade - (select count(*) from public.escalas s where s.funcao_id = v.funcao_id and s.data = v.data
                                  and s.evento_id is not distinct from v.evento_id and s.status <> 'recusou');
    while v_faltam > 0 loop
      select p.id into v_pessoa from public.pessoas p
       where public.pode_servir(p.id, v.funcao_id)
         and not public.indisponivel(p.id, v.data)
         and not exists (select 1 from public.escalas s where s.funcao_id = v.funcao_id and s.data = v.data
                           and s.evento_id is not distinct from v.evento_id and s.pessoa_id = p.id)
         and public.conflito_escala(p.id, v.funcao_id, v.evento_id, v.data) is null
       order by
         -- quem serviu menos neste ministério (mês e últimos 60 dias) vem primeiro
         (select count(*) from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
           where s.pessoa_id = p.id and f.grupo_id = p_grupo and s.status <> 'recusou'
             and s.data between v.data - 60 and v_ate),
         -- não repetir a mesma pessoa em datas seguidas
         (select max(s.data) from public.escalas s where s.pessoa_id = p.id and s.funcao_id = v.funcao_id and s.data < v.data) nulls first,
         random()
       limit 1;
      exit when v_pessoa is null;
      insert into public.escalas (funcao_id, evento_id, data, pessoa_id) values (v.funcao_id, v.evento_id, v.data, v_pessoa);
      v_n := v_n + 1;
      v_faltam := v_faltam - 1;
      v_pessoa := null;
    end loop;
  end loop;
  return v_n;
end $$;

create or replace function public.tirar_da_escala(p_escala uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.escalas; v_funcao text;
begin
  select * into s from public.escalas where id = p_escala;
  if not found or not public.pode_escalar(s.funcao_id) then
    raise exception 'Você não monta a escala desta função.' using errcode = '42501';
  end if;
  select nome into v_funcao from public.escala_funcoes where id = s.funcao_id;
  update public.notificacoes set status = 'cancelada'
   where origem = 'escala_lembrete' and origem_id = p_escala and status = 'agendada';
  delete from public.escalas where id = p_escala;
  if s.publicada and s.data >= public.hoje_local() and s.status <> 'recusou' then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Escala alterada: ' || v_funcao, 'Você não está mais escalado(a) em ' || public.quando_escala(s.evento_id, s.data) || '.',
            '#/escalas', 'pessoas', array[s.pessoa_id], 'escala', s.funcao_id);
  end if;
end $$;

-- Publica o rascunho do mês: cada pessoa recebe um aviso com as suas datas e o lembrete na véspera
create or replace function public.publicar_escala(p_grupo uuid, p_mes date)
returns int language plpgsql security definer set search_path = public as $$
declare v_de date := date_trunc('month', p_mes)::date; v_ate date; v_ids uuid[]; v_grupo text; r record;
begin
  if not public.gere_escala(p_grupo) then
    raise exception 'Só a liderança do ministério publica as escalas.' using errcode = '42501';
  end if;
  v_ate := (v_de + interval '1 month')::date - 1;
  select nome into v_grupo from public.grupos where id = p_grupo;
  with pub as (
    update public.escalas s set publicada = true
      from public.escala_funcoes f
     where f.id = s.funcao_id and f.grupo_id = p_grupo and not s.publicada and s.data between v_de and v_ate
       and public.pode_escalar(f.id)
    returning s.id)
  select array_agg(id) into v_ids from pub;
  for r in
    select s.pessoa_id, string_agg(f.nome || ': ' || public.quando_escala(s.evento_id, s.data), E'\n' order by s.data) linhas, count(*) n
      from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
     where s.id = any (coalesce(v_ids, '{}')) and s.data >= public.hoje_local()
     group by s.pessoa_id
  loop
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Você está na escala · ' || v_grupo, r.linhas || E'\nConfirme no app.', '#/escalas', 'pessoas', array[r.pessoa_id], 'escala', p_grupo);
  end loop;
  perform public.agendar_lembrete_escala(x) from unnest(coalesce(v_ids, '{}')) x;
  return coalesce(cardinality(v_ids), 0);
end $$;

-- ---------------------------------------------------------------------
-- Quem está escalado: confirmar, não poder, pedir troca
-- ---------------------------------------------------------------------
create or replace function public.responder_escala(p_escala uuid, p_confirmar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s public.escalas; v_funcao text; v_lideres uuid[];
begin
  select * into s from public.escalas where id = p_escala;
  if not found or s.pessoa_id <> public.eu() or not s.publicada then
    raise exception 'Escala não encontrada.' using errcode = '42501';
  end if;
  if s.data < public.hoje_local() then raise exception 'Esta data já passou.'; end if;
  update public.escalas set status = case when p_confirmar then 'confirmado' else 'recusou' end,
         motivo = case when p_confirmar then null else nullif(left(trim(coalesce(p_motivo, '')), 300), '') end
   where id = p_escala;
  update public.trocas_escala set status = 'cancelada' where escala_id = p_escala and status in ('aberta', 'aceita') and not p_confirmar;
  perform public.agendar_lembrete_escala(p_escala);
  if not p_confirmar and s.status <> 'recusou' then
    select nome into v_funcao from public.escala_funcoes where id = s.funcao_id;
    v_lideres := array_remove(public.lideres_da_funcao(s.funcao_id), s.pessoa_id);
    if cardinality(v_lideres) > 0 then
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
      values ((select split_part(nome, ' ', 1) from public.pessoas where id = s.pessoa_id) || ' não pode servir: ' || v_funcao,
              public.quando_escala(s.evento_id, s.data) || coalesce(' · ' || nullif(trim(p_motivo), ''), '') || E'\nEscolha outra pessoa na escala.',
              '#/escalas/' || (select grupo_id from public.escala_funcoes where id = s.funcao_id) || '?mes=' || to_char(s.data, 'YYYY-MM'),
              'pessoas', v_lideres, 'escala', s.id);
    end if;
  end if;
end $$;

-- Colegas que podem assumir (mesma função, sem conflito nem indisponibilidade)
create or replace function public.colegas_para_troca(p_escala uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array(
    select p.id from public.escalas s, public.pessoas p
     where s.id = p_escala and p.id <> s.pessoa_id and public.pode_servir(p.id, s.funcao_id)
       and not public.indisponivel(p.id, s.data)
       and not exists (select 1 from public.escalas o where o.funcao_id = s.funcao_id and o.data = s.data
                         and o.evento_id is not distinct from s.evento_id and o.pessoa_id = p.id)
       and public.conflito_escala(p.id, s.funcao_id, s.evento_id, s.data) is null), '{}')
$$;

create or replace function public.pedir_troca(p_escala uuid, p_motivo text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.escalas; v_id uuid; v_colegas uuid[]; v_funcao text;
begin
  select * into s from public.escalas where id = p_escala;
  if not found or s.pessoa_id <> public.eu() or not s.publicada or s.status = 'recusou' then
    raise exception 'Escala não encontrada.' using errcode = '42501';
  end if;
  if s.data < public.hoje_local() then raise exception 'Esta data já passou.'; end if;
  if exists (select 1 from public.trocas_escala where escala_id = p_escala and status in ('aberta', 'aceita')) then
    raise exception 'Você já pediu troca para esta data.';
  end if;
  insert into public.trocas_escala (escala_id, pedido_por, motivo) values (p_escala, s.pessoa_id, left(trim(coalesce(p_motivo, '')), 300))
  returning id into v_id;
  v_colegas := public.colegas_para_troca(p_escala);
  select nome into v_funcao from public.escala_funcoes where id = s.funcao_id;
  if cardinality(v_colegas) > 0 then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Pode assumir? ' || v_funcao,
            (select split_part(nome, ' ', 1) from public.pessoas where id = s.pessoa_id) || ' precisa de troca em '
              || public.quando_escala(s.evento_id, s.data) || '.',
            '#/escalas', 'pessoas', v_colegas, 'escala_troca', v_id);
  elsif cardinality(public.lideres_da_funcao(s.funcao_id)) > 0 then
    -- ninguém da função está livre: a liderança precisa resolver
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Troca sem substituto: ' || v_funcao,
            (select split_part(nome, ' ', 1) from public.pessoas where id = s.pessoa_id) || ' pediu troca em '
              || public.quando_escala(s.evento_id, s.data) || ' e ninguém da mesma função está livre.',
            '#/escalas/' || (select grupo_id from public.escala_funcoes where id = s.funcao_id) || '?mes=' || to_char(s.data, 'YYYY-MM'),
            'pessoas', array_remove(public.lideres_da_funcao(s.funcao_id), s.pessoa_id), 'escala_troca', v_id);
  end if;
  return v_id;
end $$;

create or replace function public.cancelar_troca(p_troca uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.trocas_escala set status = 'cancelada'
   where id = p_troca and pedido_por = public.eu() and status in ('aberta', 'aceita');
  if not found then raise exception 'Pedido de troca não encontrado.' using errcode = '42501'; end if;
end $$;

create or replace function public.aceitar_troca(p_troca uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.trocas_escala; s public.escalas; v_funcao text; v_lideres uuid[];
begin
  select * into t from public.trocas_escala where id = p_troca for update;
  if not found or t.status <> 'aberta' then raise exception 'Este pedido de troca não está mais aberto.'; end if;
  select * into s from public.escalas where id = t.escala_id;
  if not (public.eu() = any (public.colegas_para_troca(s.id))) then
    raise exception 'Você não pode assumir esta escala (função, data ou conflito).' using errcode = '42501';
  end if;
  update public.trocas_escala set status = 'aceita', substituto_id = public.eu() where id = p_troca;
  select nome into v_funcao from public.escala_funcoes where id = s.funcao_id;
  v_lideres := public.lideres_da_funcao(s.funcao_id);
  -- quem monta a escala aprova; se a pessoa que aceitou é líder, já vale
  if public.pode_escalar(s.funcao_id) or cardinality(v_lideres) = 0 then
    perform public.efetivar_troca(p_troca, public.eu());
    return;
  end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
  values ('Troca para aprovar: ' || v_funcao,
          (select split_part(nome, ' ', 1) from public.pessoas where id = public.eu()) || ' assume no lugar de '
            || (select split_part(nome, ' ', 1) from public.pessoas where id = s.pessoa_id) || ' em ' || public.quando_escala(s.evento_id, s.data) || '.',
          '#/escalas', 'pessoas', v_lideres, 'escala_troca', p_troca);
end $$;

-- Interna: troca a pessoa da escala e avisa os dois
create or replace function public.efetivar_troca(p_troca uuid, p_por uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.trocas_escala; s public.escalas; v_funcao text; v_quando text;
begin
  select * into t from public.trocas_escala where id = p_troca;
  select * into s from public.escalas where id = t.escala_id;
  select nome into v_funcao from public.escala_funcoes where id = s.funcao_id;
  v_quando := public.quando_escala(s.evento_id, s.data);
  update public.trocas_escala set status = 'aprovada', decidida_por = p_por where id = p_troca;
  update public.escalas set pessoa_id = t.substituto_id, status = 'confirmado', motivo = null where id = s.id;
  perform public.agendar_lembrete_escala(s.id);
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id) values
    ('Troca feita: ' || v_funcao, 'Você não serve mais em ' || v_quando || '. Obrigado por avisar!', '#/escalas', 'pessoas', array[t.pedido_por], 'escala_troca', p_troca),
    ('Você assumiu: ' || v_funcao, v_quando || '. Obrigado por servir!', '#/escalas', 'pessoas', array[t.substituto_id], 'escala_troca', p_troca);
end $$;

create or replace function public.decidir_troca(p_troca uuid, p_aprovar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t public.trocas_escala; s public.escalas; v_funcao text;
begin
  select * into t from public.trocas_escala where id = p_troca for update;
  if not found or t.status <> 'aceita' then raise exception 'Esta troca não está esperando aprovação.'; end if;
  select * into s from public.escalas where id = t.escala_id;
  if not public.pode_escalar(s.funcao_id) then
    raise exception 'Só quem monta a escala aprova a troca.' using errcode = '42501';
  end if;
  if p_aprovar then
    if public.conflito_escala(t.substituto_id, s.funcao_id, s.evento_id, s.data, s.id) is not null
       or public.indisponivel(t.substituto_id, s.data) then
      raise exception 'Quem aceitou não pode mais nesta data (conflito ou indisponibilidade).';
    end if;
    perform public.efetivar_troca(p_troca, public.eu());
  else
    update public.trocas_escala set status = 'recusada', decidida_por = public.eu() where id = p_troca;
    select nome into v_funcao from public.escala_funcoes where id = s.funcao_id;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Troca não aprovada: ' || v_funcao, 'Você continua escalado(a) em ' || public.quando_escala(s.evento_id, s.data) || '. Fale com a liderança.',
            '#/escalas', 'pessoas', array_remove(array[t.pedido_por, t.substituto_id], null), 'escala_troca', p_troca);
  end if;
end $$;

-- Minhas escalas + trocas que posso assumir + trocas para eu aprovar
create or replace function public.minhas_escalas()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'escalas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'funcao', f.nome, 'grupo', g.nome, 'grupo_id', g.id, 'evento_id', s.evento_id,
        'titulo', coalesce(e.titulo, f.nome), 'inicio', e.inicio, 'data', s.data, 'status', s.status,
        'instrucoes', f.instrucoes,
        'troca', (select jsonb_build_object('id', t.id, 'status', t.status, 'substituto', (select nome from public.pessoas where id = t.substituto_id))
                    from public.trocas_escala t where t.escala_id = s.id and t.status in ('aberta', 'aceita')),
        'colegas', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'funcao', f2.nome) order by f2.nome, p.nome)
            from public.escalas o join public.escala_funcoes f2 on f2.id = o.funcao_id join public.pessoas p on p.id = o.pessoa_id
           where o.id <> s.id and o.publicada and o.status <> 'recusou' and o.data = s.data
             and o.evento_id is not distinct from s.evento_id and f2.grupo_id = f.grupo_id), '[]')
      ) order by s.data, e.inicio)
      from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id join public.grupos g on g.id = f.grupo_id
      left join public.eventos e on e.id = s.evento_id
     where s.pessoa_id = public.eu() and s.publicada and s.data >= public.hoje_local()), '[]'),
    'posso_assumir', coalesce((select jsonb_agg(jsonb_build_object(
        'troca_id', t.id, 'funcao', f.nome, 'grupo', g.nome, 'quando', public.quando_escala(s.evento_id, s.data),
        'pedido_por', p.nome, 'motivo', t.motivo) order by s.data)
      from public.trocas_escala t join public.escalas s on s.id = t.escala_id join public.escala_funcoes f on f.id = s.funcao_id
      join public.grupos g on g.id = f.grupo_id join public.pessoas p on p.id = t.pedido_por
     where t.status = 'aberta' and s.data >= public.hoje_local() and public.eu() = any (public.colegas_para_troca(s.id))), '[]'),
    'aprovar', coalesce((select jsonb_agg(jsonb_build_object(
        'troca_id', t.id, 'funcao', f.nome, 'grupo', g.nome, 'quando', public.quando_escala(s.evento_id, s.data),
        'pedido_por', p.nome, 'substituto', q.nome, 'motivo', t.motivo) order by s.data)
      from public.trocas_escala t join public.escalas s on s.id = t.escala_id join public.escala_funcoes f on f.id = s.funcao_id
      join public.grupos g on g.id = f.grupo_id join public.pessoas p on p.id = t.pedido_por join public.pessoas q on q.id = t.substituto_id
     where t.status = 'aceita' and s.data >= public.hoje_local() and public.pode_escalar(f.id)), '[]'),
    'ministerios', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'gere', public.gere_escala(g.id)) order by g.nome)
      from public.grupos g where g.tipo = 'ministerio' and g.ativo
       and exists (select 1 from public.escala_funcoes f where f.grupo_id = g.id and f.ativo)
       and (public.gere_escala(g.id) or public.participa_do_grupo(g.id)
            or exists (select 1 from public.escala_funcoes f where f.grupo_id = g.id and f.ativo and f.define = 'pastores'
                         and public.tem_papel_minimo('pastor')))), '[]')
  )
$$;

-- ---------------------------------------------------------------------
-- Escala de um culto e roteiro
-- ---------------------------------------------------------------------
create or replace function public.escala_do_culto(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.ve_roteiro(p_evento) then coalesce((
    select jsonb_agg(jsonb_build_object('grupo', g.nome, 'funcao', f.nome, 'funcao_id', f.id, 'momentos', f.momentos,
        'pessoas', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'status', s.status, 'eu', s.pessoa_id = public.eu()) order by p.nome)
            from public.escalas s join public.pessoas p on p.id = s.pessoa_id
           where s.funcao_id = f.id and s.evento_id = p_evento and s.publicada and s.status <> 'recusou'), '[]'))
      order by g.nome, f.ordem, f.nome)
      from public.escala_funcoes f join public.grupos g on g.id = f.grupo_id
     where f.quando = 'cultos' and (
       exists (select 1 from public.escalas s where s.funcao_id = f.id and s.evento_id = p_evento and s.publicada)
       or (f.ativo and exists (select 1 from public.eventos e where e.id = p_evento and e.tipo = 'culto'
                                 and extract(dow from e.inicio at time zone 'America/Sao_Paulo')::smallint = any (f.dias))))), '[]') end
$$;

create or replace function public.roteiro(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_roteiro(p_evento) then
    raise exception 'O roteiro aparece para quem está escalado no culto e para a liderança.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'posso_editar', public.edita_roteiro(),
    'escala', public.escala_do_culto(p_evento),
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'titulo', i.titulo, 'duracao_min', i.duracao_min, 'observacao', i.observacao,
        'funcao_id', i.funcao_id, 'funcao', f.nome, 'responsavel_texto', i.responsavel_texto,
        'responsaveis', coalesce((select jsonb_agg(p.nome order by p.nome) from public.escalas s join public.pessoas p on p.id = s.pessoa_id
            where s.funcao_id = i.funcao_id and s.evento_id = p_evento and s.publicada and s.status <> 'recusou'), '[]'),
        'musicas', coalesce((select jsonb_agg(jsonb_build_object('musica_id', m.id, 'titulo', m.titulo, 'artista', m.artista,
              'tom', coalesce(nullif(rm.tom, ''), m.tom), 'link', m.link) order by rm.ordem)
            from public.roteiro_musicas rm join public.musicas m on m.id = rm.musica_id where rm.item_id = i.id), '[]')
      ) order by i.ordem)
      from public.roteiro_itens i left join public.escala_funcoes f on f.id = i.funcao_id where i.evento_id = p_evento), '[]'),
    -- funções que dá para ligar a um momento (as escaláveis em cultos)
    'funcoes', case when public.edita_roteiro() then coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'grupo', g.nome) order by g.nome, f.ordem)
      from public.escala_funcoes f join public.grupos g on g.id = f.grupo_id where f.ativo and f.quando = 'cultos'), '[]') end,
    -- último roteiro de um culto igual, para reaproveitar
    'anterior', case when public.edita_roteiro() then (
      select jsonb_build_object('evento_id', e2.id, 'titulo', e2.titulo, 'inicio', e2.inicio)
        from public.eventos e join public.eventos e2 on e2.id <> e.id and e2.inicio < e.inicio and e2.tipo = 'culto'
             and (e2.fixo_id = e.fixo_id or e2.titulo = e.titulo
                  or extract(dow from e2.inicio at time zone 'America/Sao_Paulo') = extract(dow from e.inicio at time zone 'America/Sao_Paulo'))
       where e.id = p_evento and exists (select 1 from public.roteiro_itens i where i.evento_id = e2.id)
       order by (e2.fixo_id is not distinct from e.fixo_id) desc, e2.inicio desc limit 1) end
  );
end $$;

-- Grava o roteiro inteiro (sequência, responsáveis e músicas)
create or replace function public.salvar_roteiro(p_evento uuid, p_itens jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare it jsonb; v_item uuid; v_ordem int := 0; v_m int; m jsonb;
begin
  if not public.edita_roteiro() or not public.ve_roteiro(p_evento) then
    raise exception 'Só a liderança edita o roteiro do culto.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.eventos where id = p_evento) then raise exception 'Culto não encontrado.'; end if;
  if jsonb_array_length(coalesce(p_itens, '[]')) > 60 then raise exception 'Roteiro grande demais (até 60 momentos).'; end if;
  delete from public.roteiro_itens where evento_id = p_evento;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_ordem := v_ordem + 1;
    insert into public.roteiro_itens (evento_id, ordem, titulo, duracao_min, funcao_id, responsavel_texto, observacao)
    values (p_evento, v_ordem, trim(it ->> 'titulo'), nullif(it ->> 'duracao_min', '')::smallint,
            (select id from public.escala_funcoes where id = nullif(it ->> 'funcao_id', '')::uuid),
            coalesce(trim(it ->> 'responsavel_texto'), ''), coalesce(trim(it ->> 'observacao'), ''))
    returning id into v_item;
    v_m := 0;
    for m in select * from jsonb_array_elements(coalesce(it -> 'musicas', '[]')) loop
      v_m := v_m + 1;
      insert into public.roteiro_musicas (item_id, musica_id, ordem, tom)
      values (v_item, (m ->> 'musica_id')::uuid, v_m, coalesce(trim(m ->> 'tom'), ''));
    end loop;
  end loop;
end $$;

create or replace function public.buscar_musicas(p_texto text default '')
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.edita_roteiro() then coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', m.id, 'titulo', m.titulo, 'artista', m.artista, 'tom', m.tom, 'link', m.link,
             'vezes', (select count(*) from public.roteiro_musicas rm where rm.musica_id = m.id),
             'ultima', (select max(e.inicio) from public.roteiro_musicas rm join public.roteiro_itens i on i.id = rm.item_id
                          join public.eventos e on e.id = i.evento_id where rm.musica_id = m.id)) x
      from public.musicas m
     where coalesce(trim(p_texto), '') = '' or m.titulo ilike '%' || trim(p_texto) || '%' or m.artista ilike '%' || trim(p_texto) || '%'
     order by m.titulo limit 30) t), '[]') end
$$;

create or replace function public.salvar_musica(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.edita_roteiro() then raise exception 'Só a liderança cadastra músicas.' using errcode = '42501'; end if;
  if p_id is null then
    select id into v_id from public.musicas
     where lower(titulo) = lower(trim(p_dados ->> 'titulo')) and lower(artista) = lower(coalesce(trim(p_dados ->> 'artista'), ''));
    if v_id is not null then return v_id; end if;
    insert into public.musicas (titulo, artista, tom, link)
    values (trim(p_dados ->> 'titulo'), coalesce(trim(p_dados ->> 'artista'), ''), coalesce(trim(p_dados ->> 'tom'), ''),
            coalesce(trim(p_dados ->> 'link'), ''))
    returning id into v_id;
    return v_id;
  end if;
  update public.musicas set titulo = coalesce(trim(p_dados ->> 'titulo'), titulo), artista = coalesce(trim(p_dados ->> 'artista'), artista),
         tom = coalesce(trim(p_dados ->> 'tom'), tom), link = coalesce(trim(p_dados ->> 'link'), link)
   where id = p_id;
  return p_id;
end $$;

-- ---------------------------------------------------------------------
-- Manual do ministério
-- ---------------------------------------------------------------------
create or replace function public.manual_ministerio(p_grupo uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.gere_escala(p_grupo) or public.participa_do_grupo(p_grupo) then jsonb_build_object(
    'texto', coalesce(m.texto, ''), 'atualizado_em', m.atualizado_em,
    'atualizado_por', (select nome from public.pessoas where id = m.atualizado_por),
    'posso_editar', public.gere_escala(p_grupo),
    'funcoes', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'instrucoes', f.instrucoes) order by f.ordem, f.nome)
        from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo and f.instrucoes <> ''), '[]'))
  end
    from (select 1) x left join public.ministerio_manuais m on m.grupo_id = p_grupo
$$;

create or replace function public.salvar_manual_ministerio(p_grupo uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gere_escala(p_grupo) then
    raise exception 'Só a liderança do ministério edita o manual.' using errcode = '42501';
  end if;
  insert into public.ministerio_manuais (grupo_id, texto, atualizado_por, atualizado_em)
  values (p_grupo, coalesce(p_texto, ''), public.eu(), now())
  on conflict (grupo_id) do update set texto = excluded.texto, atualizado_por = excluded.atualizado_por, atualizado_em = now();
end $$;

-- ---------------------------------------------------------------------
-- Relatório de culto: agora preenche quem está escalado no Raízes (Boas-vindas) naquele culto.
-- Se o culto não tem escala do Raízes publicada, vale como antes (quem serve no Raízes).
-- ---------------------------------------------------------------------
create or replace function public.escalado_boas_vindas(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                  where s.evento_id = p_evento and s.publicada and f.grupo_id = public.grupo_raizes())
      then exists (select 1 from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                    where s.evento_id = p_evento and s.publicada and s.status <> 'recusou'
                      and f.grupo_id = public.grupo_raizes() and s.pessoa_id = public.eu())
    else public.serve_raizes() end
$$;

create or replace function public.pode_relatar_culto(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.lidera_raizes() or public.tem_papel_minimo('pastor') or public.escalado_boas_vindas(p_evento))
     and exists (select 1 from public.eventos e where e.id = p_evento and e.tipo = 'culto' and not e.cancelado
                   and (e.inicio at time zone 'America/Sao_Paulo')::date <= public.hoje_local())
$$;

create or replace function public.relatorios_culto_pendentes()
returns table (evento_id uuid, titulo text, inicio timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.titulo, e.inicio from public.eventos e
   where e.tipo = 'culto' and not e.cancelado
     and extract(dow from e.inicio at time zone 'America/Sao_Paulo') = 0
     and e.fim < now() and e.inicio > now() - interval '3 days'
     and not exists (select 1 from public.culto_relatorios r where r.evento_id = e.id)
     and (public.lidera_raizes() or public.escalado_boas_vindas(e.id))
   order by e.inicio
$$;

-- ---------------------------------------------------------------------
-- Funções iniciais de escala (a liderança ajusta depois)
-- ---------------------------------------------------------------------
insert into public.escala_funcoes (grupo_id, nome, atuacao, quantidade, quando, dias, momentos, define, instrucoes, ordem)
select g.id, x.nome, x.atuacao, x.qtd, x.quando, x.dias::smallint[], x.momentos::text[], x.define, x.instrucoes, x.ordem
  from (values
    ('Raízes', 'Boas-vindas', 'Recepção', 2, 'cultos', '{0}', '{chegada,final}', 'lider',
     'Chegue 30 minutos antes. Receba quem chega na porta, acolha os visitantes (cartão de visitante) e, no fim, preencha o relatório do culto no app.', 0),
    ('Adoração', 'Som', 'Som', 1, 'cultos', '{0}', '{chegada,louvor,palavra,final}', 'lider',
     'Chegue 1 hora antes para ligar e testar o som com o louvor.', 0),
    ('Adoração', 'Dízimos e ofertas', 'Dízimos e ofertas', 1, 'cultos', '{0}', '{louvor}', 'lider',
     'Prepare uma palavra curta sobre fidelidade e conduza o momento dos dízimos e ofertas.', 1),
    ('Adoração', 'Ministrar a Palavra', null, 1, 'cultos', '{0}', '{palavra}', 'pastores',
     'Envie o esboço até quinta-feira para preparar a membresia e os Grupos da Casa.', 2),
    ('Louvor', 'Vocal', 'Vocal', 2, 'cultos', '{0,5}', '{louvor}', 'lider', 'Ensaio combinado com a liderança do Louvor.', 0),
    ('Louvor', 'Violão', 'Violão', 1, 'cultos', '{0,5}', '{louvor}', 'lider', '', 1),
    ('Louvor', 'Teclado', 'Teclado', 1, 'cultos', '{0,5}', '{louvor}', 'lider', '', 2),
    ('Louvor', 'Bateria', 'Bateria', 1, 'cultos', '{0,5}', '{louvor}', 'lider', '', 3),
    ('Louvor', 'Projeção', 'Projeção', 1, 'cultos', '{0,5}', '{chegada,louvor,palavra,final}', 'lider', 'Deixe as letras e a capa da ministração prontas antes do culto.', 4),
    ('Kids', 'Professor(a)', 'Professor(a)', 1, 'cultos', '{0}', '{palavra}', 'lider', 'A aula do dia fica nos materiais do Kids.', 0),
    ('Kids', 'Auxiliar', 'Auxiliar', 1, 'cultos', '{0}', '{palavra}', 'lider', '', 1),
    ('Limpeza', 'Limpeza', null, 3, 'dia', '{6}', '{chegada,louvor,palavra,final}', 'lider', 'Limpeza do salão, banheiros e sala Kids. Combinem o horário entre vocês.', 0)
  ) as x(grupo, nome, atuacao, qtd, quando, dias, momentos, define, instrucoes, ordem)
  join public.grupos g on g.tipo = 'ministerio' and g.nome = x.grupo
on conflict (grupo_id, nome) do nothing;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke all on public.escala_funcoes, public.escalas, public.trocas_escala, public.musicas,
              public.roteiro_itens, public.roteiro_musicas, public.ministerio_manuais from anon, authenticated;
revoke execute on function
  public.gere_escala(uuid), public.pode_escalar(uuid), public.lidera_algum_ministerio(), public.ve_roteiro(uuid),
  public.edita_roteiro(), public.pode_servir(uuid, uuid), public.indisponivel(uuid, date),
  public.conflito_escala(uuid, uuid, uuid, date, uuid), public.lideres_da_funcao(uuid), public.quando_escala(uuid, date),
  public.agendar_lembrete_escala(uuid), public.salvar_funcao_escala(uuid, uuid, jsonb), public.apagar_funcao_escala(uuid),
  public.vagas_escala(uuid, date, date), public.escala_mes(uuid, date), public.escalar(uuid, uuid, date, uuid),
  public.gerar_escala(uuid, date), public.tirar_da_escala(uuid), public.publicar_escala(uuid, date),
  public.responder_escala(uuid, boolean, text), public.colegas_para_troca(uuid), public.pedir_troca(uuid, text),
  public.cancelar_troca(uuid), public.aceitar_troca(uuid), public.efetivar_troca(uuid, uuid), public.decidir_troca(uuid, boolean),
  public.minhas_escalas(), public.escala_do_culto(uuid), public.roteiro(uuid), public.salvar_roteiro(uuid, jsonb),
  public.buscar_musicas(text), public.salvar_musica(uuid, jsonb), public.manual_ministerio(uuid),
  public.salvar_manual_ministerio(uuid, text), public.escalado_boas_vindas(uuid)
  from public, anon;
grant execute on function
  public.gere_escala(uuid), public.ve_roteiro(uuid), public.edita_roteiro(), public.lidera_algum_ministerio(),
  public.salvar_funcao_escala(uuid, uuid, jsonb), public.apagar_funcao_escala(uuid),
  public.escala_mes(uuid, date), public.escalar(uuid, uuid, date, uuid),
  public.gerar_escala(uuid, date), public.tirar_da_escala(uuid), public.publicar_escala(uuid, date),
  public.responder_escala(uuid, boolean, text), public.pedir_troca(uuid, text),
  public.cancelar_troca(uuid), public.aceitar_troca(uuid), public.decidir_troca(uuid, boolean),
  public.minhas_escalas(), public.escala_do_culto(uuid), public.roteiro(uuid), public.salvar_roteiro(uuid, jsonb),
  public.buscar_musicas(text), public.salvar_musica(uuid, jsonb), public.manual_ministerio(uuid),
  public.salvar_manual_ministerio(uuid, text)
  to authenticated;
