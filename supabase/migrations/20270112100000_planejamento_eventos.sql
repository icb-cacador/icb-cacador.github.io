-- Planejamento de eventos: tarefas com responsável e prazo contado a partir da data do evento, lista de materiais,
-- programação do dia, modelos prontos e avisos. Criam: pastores, ADM e líderes de ministério. A equipe do evento vê tudo.

create table public.planejamento_areas (
  nome        text primary key check (length(trim(nome)) between 2 and 60),
  ordem       int not null default 0,
  pessoa_id   uuid references public.pessoas (id) on delete set null,
  pessoa_nome text check (length(pessoa_nome) <= 80)
);
create table public.planejamento_modelos (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (length(trim(nome)) between 2 and 80),
  tarefas       jsonb not null default '[]', -- [{titulo, area, dias, detalhe}]; dias negativos = antes do evento
  itens         jsonb not null default '[]', -- [{nome, quantidade, origem}]
  programa      jsonb not null default '[]', -- [{hora, titulo, quem}]
  atualizado_em timestamptz not null default now()
);
create unique index planejamento_modelos_nome_idx on public.planejamento_modelos (lower(trim(nome)));
create table public.planejamentos (
  id             uuid primary key default gen_random_uuid(),
  evento_id      uuid not null unique references public.eventos (id) on delete cascade,
  modelo         text,
  coordenador_id uuid references public.pessoas (id) on delete set null,
  data_base      date not null, -- a data do evento usada para contar os prazos
  programa       jsonb not null default '[]',
  avisado_em     timestamptz,   -- antes disso é rascunho: ninguém é avisado
  encerrado_em   timestamptz,
  funcionou      text check (length(funcionou) <= 1000),
  melhorar       text check (length(melhorar) <= 1000),
  criado_por     uuid references public.pessoas (id) on delete set null,
  criado_em      timestamptz not null default now()
);
create table public.planejamento_tarefas (
  id                  uuid primary key default gen_random_uuid(),
  planejamento_id     uuid not null references public.planejamentos (id) on delete cascade,
  titulo              text not null check (length(trim(titulo)) between 2 and 200),
  detalhe             text check (length(detalhe) <= 1000),
  area                text check (length(area) <= 60),
  prazo               date not null,
  responsavel_id      uuid references public.pessoas (id) on delete set null,
  responsavel_nome    text check (length(responsavel_nome) <= 80), -- quem não tem conta
  ajudantes           uuid[] not null default '{}',
  aceite              text not null default 'pendente' check (aceite in ('pendente', 'aceita', 'recusada')),
  recusa              text check (length(recusa) <= 300),
  feita_em            timestamptz,
  feita_por           uuid references public.pessoas (id) on delete set null,
  avisada_em          timestamptz,
  ajudantes_avisados  uuid[] not null default '{}',
  atraso_avisado      boolean not null default false,
  ordem               int not null default 0,
  check (responsavel_id is null or responsavel_nome is null)
);
create index planejamento_tarefas_plano_idx on public.planejamento_tarefas (planejamento_id, prazo);
create index planejamento_tarefas_pessoa_idx on public.planejamento_tarefas (responsavel_id) where feita_em is null;
create table public.planejamento_itens (
  id              uuid primary key default gen_random_uuid(),
  planejamento_id uuid not null references public.planejamentos (id) on delete cascade,
  nome            text not null check (length(trim(nome)) between 1 and 120),
  quantidade      text check (length(quantidade) <= 40),
  origem          text not null default 'comprar' check (origem in ('temos', 'comprar', 'emprestar', 'doacao')),
  quem            text check (length(quem) <= 80),
  pronto          boolean not null default false,
  ordem           int not null default 0
);
create index planejamento_itens_plano_idx on public.planejamento_itens (planejamento_id);

-- Sem acesso direto: tudo passa pelas funções abaixo
alter table public.planejamento_areas enable row level security;
alter table public.planejamento_modelos enable row level security;
alter table public.planejamentos enable row level security;
alter table public.planejamento_tarefas enable row level security;
alter table public.planejamento_itens enable row level security;
revoke all on public.planejamento_areas, public.planejamento_modelos, public.planejamentos, public.planejamento_tarefas,
  public.planejamento_itens from anon, authenticated;

-- ---------------------------------------------------------------------
-- Auxiliares internas
-- ---------------------------------------------------------------------
create or replace function public.gere_planejamento(p public.planejamentos)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null and (public.tem_papel_minimo('pastor') or coalesce(public.eu() in (p.coordenador_id, p.criado_por), false))
$$;

create or replace function public.ve_planejamento(p public.planejamentos)
returns boolean language sql stable security definer set search_path = public as $$
  select public.gere_planejamento(p) or exists (select 1 from public.planejamento_tarefas t
    where t.planejamento_id = p.id and (t.responsavel_id = public.eu() or public.eu() = any (t.ajudantes)))
$$;

/* Devolve o planejamento se a pessoa puder ver (ou gerir); senão, para tudo */
create or replace function public.planejamento_ou_erro(p_id uuid, p_gerir boolean default true)
returns public.planejamentos language plpgsql stable security definer set search_path = public as $$
declare v public.planejamentos;
begin
  select * into v from public.planejamentos where id = p_id;
  if v.id is null or not public.ve_planejamento(v) then raise exception 'Planejamento não encontrado.'; end if;
  if p_gerir and not public.gere_planejamento(v) then
    raise exception 'Você não pode mudar este planejamento. Fale com quem coordena o evento.' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function public.pode_planejar_ou_erro()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pode_criar_evento() then
    raise exception 'Você não pode criar planejamentos. Eles são criados por pastores, ADM e líderes de ministério.' using errcode = '42501';
  end if;
end $$;

-- Responsável é sempre um adulto com conta; menores só ajudam
create or replace function public.conferir_responsavel(p uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare v public.pessoas;
begin
  if p is null then return; end if;
  select * into v from public.pessoas where id = p and ativo;
  if v.id is null or public.nivel_papel(v.papel) < public.nivel_papel('membro') then raise exception 'Escolha um responsável que seja membro da igreja.'; end if;
  if v.crianca or v.nascimento > (public.hoje_local() - interval '18 years')::date then
    raise exception '% tem menos de 18 anos: pode ajudar, com um adulto responsável.', split_part(v.nome, ' ', 1);
  end if;
end $$;

create or replace function public.avisar_planejamento(p_pessoas uuid[], p_titulo text, p_corpo text, p_url text, p_plano uuid, p_origem text default 'planejamento')
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(cardinality(array_remove(p_pessoas, null)), 0) = 0 then return; end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, criado_por)
  values (left(p_titulo, 100), left(p_corpo, 280), p_url, 'pessoas', array_remove(p_pessoas, null), p_origem, p_plano, null);
end $$;

-- Um aviso por pessoa, com tudo o que ela recebeu de novo (só depois que o planejamento saiu do rascunho)
create or replace function public.avisar_tarefas_novas(p_plano uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v public.planejamentos; e public.eventos; r record; n int := 0; v_url text := '#/planejamento/' || p_plano; v_quando text;
begin
  select * into v from public.planejamentos where id = p_plano;
  if v.avisado_em is null or v.encerrado_em is not null then return 0; end if;
  select * into e from public.eventos where id = v.evento_id;
  v_quando := e.titulo || ', ' || to_char(e.inicio at time zone 'America/Sao_Paulo', 'DD/MM');
  for r in select responsavel_id p, count(*) q, min(titulo) t, min(prazo) d from public.planejamento_tarefas
            where planejamento_id = p_plano and responsavel_id is not null and avisada_em is null and feita_em is null
              and aceite = 'pendente' group by 1 loop
    perform public.avisar_planejamento(array[r.p], case when r.q = 1 then 'Uma tarefa para você' else r.q || ' tarefas para você' end,
      v_quando || case when r.q = 1 then ': ' || r.t || ', até ' || to_char(r.d, 'DD/MM') else '' end || '. Abra e diga se consegue.', v_url, p_plano);
    n := n + 1;
  end loop;
  update public.planejamento_tarefas set avisada_em = now() where planejamento_id = p_plano and responsavel_id is not null and avisada_em is null;
  for r in select a p, count(*) q, min(t.titulo) t from public.planejamento_tarefas t cross join unnest(t.ajudantes) a
            where t.planejamento_id = p_plano and t.feita_em is null and a <> all (t.ajudantes_avisados) and a is distinct from public.eu() group by 1 loop
    perform public.avisar_planejamento(array[r.p], 'Contamos com a sua ajuda', v_quando || ': ' || case when r.q = 1 then r.t else r.q || ' tarefas' end || '.', v_url, p_plano);
    n := n + 1;
  end loop;
  update public.planejamento_tarefas set ajudantes_avisados = ajudantes where planejamento_id = p_plano and ajudantes_avisados <> ajudantes;
  return n;
end $$;

create or replace function public.pessoa_curta(p uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'nome', nome, 'foto_url', foto_url) from public.pessoas where id = p
$$;

create or replace function public.tarefa_planejamento_json(t public.planejamento_tarefas, p_gere boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'titulo', t.titulo, 'detalhe', t.detalhe, 'area', t.area, 'prazo', t.prazo, 'aceite', t.aceite,
    'recusa', case when p_gere or t.responsavel_id = public.eu() then t.recusa end,
    'feita', t.feita_em is not null, 'feita_em', t.feita_em, 'feita_por', (select nome from public.pessoas where id = t.feita_por),
    'responsavel', public.pessoa_curta(t.responsavel_id), 'responsavel_nome', t.responsavel_nome,
    'ajudantes', coalesce((select jsonb_agg(public.pessoa_curta(a)) from unnest(t.ajudantes) a), '[]'),
    'minha', coalesce(t.responsavel_id = public.eu(), false), 'ajudo', public.eu() = any (t.ajudantes))
$$;

-- p_tarefas: [{titulo, detalhe, area, prazo, responsavel_id, responsavel_nome}]
create or replace function public.inserir_tarefas_planejamento(p_plano public.planejamentos, p_tarefas jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare x jsonb; v_resp uuid; v_nome text; v_ordem int;
begin
  if jsonb_typeof(p_tarefas) <> 'array' or jsonb_array_length(p_tarefas) > 80 then raise exception 'Use no máximo 80 tarefas de cada vez.'; end if;
  select coalesce(max(ordem), 0) into v_ordem from public.planejamento_tarefas where planejamento_id = p_plano.id;
  for x in select * from jsonb_array_elements(p_tarefas) loop
    v_ordem := v_ordem + 1;
    v_resp := nullif(x ->> 'responsavel_id', '')::uuid;
    v_nome := case when v_resp is null then nullif(trim(coalesce(x ->> 'responsavel_nome', '')), '') end;
    perform public.conferir_responsavel(v_resp);
    insert into public.planejamento_tarefas (planejamento_id, titulo, detalhe, area, prazo, responsavel_id, responsavel_nome, aceite, avisada_em, ordem)
    values (p_plano.id, trim(x ->> 'titulo'), nullif(trim(coalesce(x ->> 'detalhe', '')), ''), nullif(trim(coalesce(x ->> 'area', '')), ''),
      (x ->> 'prazo')::date, v_resp, v_nome, case when v_resp = public.eu() or v_nome is not null then 'aceita' else 'pendente' end,
      case when v_resp = public.eu() then now() end, v_ordem);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Ver
-- ---------------------------------------------------------------------
create or replace function public.planejamentos()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_hoje date := public.hoje_local();
begin
  if v_eu is null then raise exception 'Você precisa entrar no app.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pode_criar', public.pode_criar_evento(), 'pode_ajustar', public.tem_papel_minimo('pastor'),
    'minhas', coalesce((select jsonb_agg(public.tarefa_planejamento_json(t, false) || jsonb_build_object('plano', p.id, 'evento', e.titulo, 'inicio', e.inicio)
                                 order by t.prazo, t.ordem)
                          from public.planejamento_tarefas t join public.planejamentos p on p.id = t.planejamento_id join public.eventos e on e.id = p.evento_id
                         where t.feita_em is null and p.encerrado_em is null and not e.cancelado
                           and (p.avisado_em is not null or public.gere_planejamento(p))
                           and ((t.responsavel_id = v_eu and t.aceite <> 'recusada') or v_eu = any (t.ajudantes))), '[]'),
    'lista', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'evento', e.titulo, 'inicio', e.inicio, 'cancelado', e.cancelado,
                                 'rascunho', p.avisado_em is null, 'encerrado', p.encerrado_em is not null, 'gere', public.gere_planejamento(p),
                                 'coordenador', (select nome from public.pessoas where id = p.coordenador_id)) || c.contas
                                 order by e.inicio)
                         from public.planejamentos p join public.eventos e on e.id = p.evento_id
                         cross join lateral (select jsonb_build_object('total', count(*), 'feitas', count(t.feita_em),
                             'atrasadas', count(*) filter (where t.feita_em is null and t.prazo < v_hoje),
                             'sem_pessoa', count(*) filter (where t.feita_em is null and ((t.responsavel_id is null and t.responsavel_nome is null) or t.aceite = 'recusada')),
                             'proxima', min(t.prazo) filter (where t.feita_em is null and t.prazo >= v_hoje)) contas
                           from public.planejamento_tarefas t where t.planejamento_id = p.id) c
                        where public.ve_planejamento(p) and (p.avisado_em is not null or public.gere_planejamento(p))
                          and (p.encerrado_em is null or p.encerrado_em > now() - interval '400 days')), '[]'));
end $$;

create or replace function public.planejamento(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id, false); e public.eventos; v_gere boolean := public.gere_planejamento(v);
begin
  if v.avisado_em is null and not v_gere then raise exception 'Este planejamento ainda está sendo montado.'; end if;
  select * into e from public.eventos where id = v.evento_id;
  return jsonb_build_object('id', v.id, 'modelo', v.modelo, 'gere', v_gere, 'rascunho', v.avisado_em is null, 'encerrado', v.encerrado_em is not null,
    'funcionou', v.funcionou, 'melhorar', v.melhorar, 'programa', v.programa, 'data_base', v.data_base,
    'data_evento', (e.inicio at time zone 'America/Sao_Paulo')::date,
    'evento', jsonb_build_object('id', e.id, 'titulo', e.titulo, 'inicio', e.inicio, 'fim', e.fim, 'local', e.local, 'cancelado', e.cancelado, 'tipo', e.tipo),
    'coordenador', public.pessoa_curta(v.coordenador_id),
    'ultima', public.ultima_avaliacao(v.modelo, v.id),
    'tarefas', coalesce((select jsonb_agg(public.tarefa_planejamento_json(t, v_gere) order by t.prazo, t.ordem)
                           from public.planejamento_tarefas t where t.planejamento_id = v.id), '[]'),
    'itens', coalesce((select jsonb_agg(to_jsonb(i) - 'planejamento_id' order by i.ordem, i.nome) from public.planejamento_itens i where i.planejamento_id = v.id), '[]'));
end $$;

-- O que ficou anotado na última vez que o mesmo modelo foi usado
create or replace function public.ultima_avaliacao(p_modelo text, p_fora uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('evento', e.titulo, 'inicio', e.inicio, 'funcionou', p.funcionou, 'melhorar', p.melhorar)
    from public.planejamentos p join public.eventos e on e.id = p.evento_id
   where p.modelo = p_modelo and p.encerrado_em is not null and p.id is distinct from p_fora and coalesce(p.funcionou, p.melhorar) is not null
   order by e.inicio desc limit 1
$$;

create or replace function public.planejamento_do_evento(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', (select p.id from public.planejamentos p where p.evento_id = p_evento and public.ve_planejamento(p)
              and (p.avisado_em is not null or public.gere_planejamento(p))),
    'pode_criar', public.pode_criar_evento() and not exists (select 1 from public.planejamentos p where p.evento_id = p_evento))
$$;

/* Linha no Início: o que espera por mim */
create or replace function public.planejamento_pendentes()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'responder', count(*) filter (where t.responsavel_id = public.eu() and t.aceite = 'pendente'),
    'atrasadas', count(*) filter (where t.responsavel_id = public.eu() and t.aceite = 'aceita' and t.prazo < public.hoje_local()),
    'proximas', count(*) filter (where (t.aceite = 'aceita' or t.responsavel_id is distinct from public.eu()) and t.prazo between public.hoje_local() and public.hoje_local() + 2
                                   and (t.responsavel_id = public.eu() or public.eu() = any (t.ajudantes))),
    'recusadas', count(*) filter (where p.coordenador_id = public.eu() and t.aceite = 'recusada'))
    from public.planejamento_tarefas t join public.planejamentos p on p.id = t.planejamento_id join public.eventos e on e.id = p.evento_id
   where t.feita_em is null and p.avisado_em is not null and p.encerrado_em is null and not e.cancelado
     and public.eu() is not null and (t.responsavel_id = public.eu() or public.eu() = any (t.ajudantes) or p.coordenador_id = public.eu())
$$;

-- ---------------------------------------------------------------------
-- Criar
-- ---------------------------------------------------------------------
create or replace function public.eventos_para_planejar()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.pode_planejar_ou_erro();
  return jsonb_build_object(
    'eventos', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'titulo', e.titulo, 'inicio', e.inicio,
                                   'comum', e.fixo_id is not null and not e.editado) order by e.inicio)
                           from public.eventos e
                          where not e.cancelado and e.inicio > now() and e.inicio < now() + interval '400 days'
                            and (public.ve_publico_evento(e.publico, e.grupos) or public.eu() in (e.criado_por, e.responsavel_id))
                            and not exists (select 1 from public.planejamentos p where p.evento_id = e.id)), '[]'),
    'modelos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'tarefas', jsonb_array_length(tarefas)) order by nome)
                           from public.planejamento_modelos), '[]'));
end $$;

-- Para escolher responsável e ajudantes: quem planeja ou coordena algum evento (mesmo sem ser líder)
create or replace function public.pessoas_para_tarefa(p_termo text)
returns table (id uuid, nome text, foto_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto_url from public.pessoas p
   where (public.pode_criar_evento() or exists (select 1 from public.planejamentos x where x.coordenador_id = public.eu()))
     and p.ativo and not p.crianca and public.nivel_papel(p.papel) >= public.nivel_papel('membro')
     and length(trim(p_termo)) >= 2 and public.sem_acento(p.nome) like '%' || public.sem_acento(trim(p_termo)) || '%'
   order by p.nome limit 8
$$;

/* As tarefas do modelo com o prazo calculado e quem costuma cuidar de cada área */
create or replace function public.preparar_planejamento(p_evento uuid, p_modelo uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_data date; m public.planejamento_modelos;
begin
  perform public.pode_planejar_ou_erro();
  select (inicio at time zone 'America/Sao_Paulo')::date into v_data from public.eventos where id = p_evento;
  if v_data is null then raise exception 'Evento não encontrado.'; end if;
  select * into m from public.planejamento_modelos where id = p_modelo;
  return jsonb_build_object('ultima', public.ultima_avaliacao(m.nome),
    'tarefas', coalesce((select jsonb_agg(x || jsonb_build_object('prazo', v_data + (x ->> 'dias')::int, 'passou', v_data + (x ->> 'dias')::int < public.hoje_local(),
                            'responsavel', public.pessoa_curta(a.pessoa_id), 'responsavel_nome', case when a.pessoa_id is null then a.pessoa_nome end)
                            order by (x ->> 'dias')::int, n)
                           from jsonb_array_elements(m.tarefas) with ordinality y(x, n) left join public.planejamento_areas a on a.nome = x ->> 'area'), '[]'));
end $$;

create or replace function public.criar_planejamento(p_evento uuid, p_modelo uuid, p_coordenador uuid, p_tarefas jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare e public.eventos; m public.planejamento_modelos; v public.planejamentos;
begin
  perform public.pode_planejar_ou_erro();
  select * into e from public.eventos where id = p_evento;
  if e.id is null or not (public.ve_publico_evento(e.publico, e.grupos) or coalesce(public.eu() in (e.criado_por, e.responsavel_id), false)) then
    raise exception 'Evento não encontrado.';
  end if;
  if e.cancelado then raise exception 'Este evento foi cancelado. Não dá para planejar.'; end if;
  if exists (select 1 from public.planejamentos where evento_id = p_evento) then raise exception 'Este evento já tem um planejamento. Procure na lista.'; end if;
  perform public.conferir_responsavel(p_coordenador);
  select * into m from public.planejamento_modelos where id = p_modelo;
  insert into public.planejamentos (evento_id, modelo, coordenador_id, data_base, programa, criado_por)
  values (p_evento, m.nome, coalesce(p_coordenador, public.eu()), (e.inicio at time zone 'America/Sao_Paulo')::date, coalesce(m.programa, '[]'), public.eu())
  returning * into v;
  perform public.inserir_tarefas_planejamento(v, coalesce(p_tarefas, '[]'));
  insert into public.planejamento_itens (planejamento_id, nome, quantidade, origem, ordem)
  select v.id, x ->> 'nome', nullif(x ->> 'quantidade', ''), coalesce(x ->> 'origem', 'comprar'), n
    from jsonb_array_elements(coalesce(m.itens, '[]')) with ordinality y(x, n);
  return v.id;
end $$;

-- Junta tarefas a um planejamento que já existe (de outro modelo, por exemplo)
create or replace function public.incluir_tarefas_planejamento(p_id uuid, p_tarefas jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id);
begin
  perform public.inserir_tarefas_planejamento(v, p_tarefas);
  perform public.avisar_tarefas_novas(v.id);
end $$;

-- ---------------------------------------------------------------------
-- Tarefas
-- ---------------------------------------------------------------------
-- p_dados: {titulo, detalhe, area, prazo, responsavel_id, responsavel_nome, ajudantes: [uuid]}
create or replace function public.salvar_tarefa_planejamento(p_plano uuid, p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_plano); t public.planejamento_tarefas; v_id uuid := p_id;
  v_resp uuid := nullif(p_dados ->> 'responsavel_id', '')::uuid;
  v_nome text := case when nullif(p_dados ->> 'responsavel_id', '') is null then nullif(trim(coalesce(p_dados ->> 'responsavel_nome', '')), '') end;
  v_ajuda uuid[];
begin
  if length(trim(coalesce(p_dados ->> 'titulo', ''))) < 2 then raise exception 'Escreva o que precisa ser feito: a descrição está vazia.'; end if;
  if nullif(p_dados ->> 'prazo', '') is null then raise exception 'Escolha até quando: a data é obrigatória.'; end if;
  v_ajuda := array(select distinct p.id from jsonb_array_elements_text(coalesce(p_dados -> 'ajudantes', '[]')) x join public.pessoas p on p.id = x::uuid
                    where p.ativo and not p.crianca and public.nivel_papel(p.papel) >= public.nivel_papel('membro') and p.id is distinct from v_resp order by 1);
  if cardinality(v_ajuda) > 15 then raise exception 'Cada tarefa pode ter até 15 ajudantes. Há pessoas demais.'; end if;
  if p_id is null then
    perform public.inserir_tarefas_planejamento(v, jsonb_build_array(p_dados));
    select id into v_id from public.planejamento_tarefas where planejamento_id = v.id order by ordem desc limit 1;
  else
    select * into t from public.planejamento_tarefas where id = p_id and planejamento_id = v.id for update;
    if t.id is null then raise exception 'Tarefa não encontrada.'; end if;
    if v_resp is distinct from t.responsavel_id then perform public.conferir_responsavel(v_resp); end if;
    update public.planejamento_tarefas set titulo = trim(p_dados ->> 'titulo'), detalhe = nullif(trim(coalesce(p_dados ->> 'detalhe', '')), ''),
      area = nullif(trim(coalesce(p_dados ->> 'area', '')), ''), prazo = (p_dados ->> 'prazo')::date,
      atraso_avisado = atraso_avisado and prazo = (p_dados ->> 'prazo')::date
     where id = t.id;
    -- Outra pessoa: começa de novo (aviso e resposta)
    if v_resp is distinct from t.responsavel_id or v_nome is distinct from t.responsavel_nome then
      update public.planejamento_tarefas set responsavel_id = v_resp, responsavel_nome = v_nome, recusa = null, atraso_avisado = false,
        aceite = case when v_resp = public.eu() or v_nome is not null then 'aceita' else 'pendente' end,
        avisada_em = case when v_resp = public.eu() then now() end where id = t.id;
    end if;
  end if;
  update public.planejamento_tarefas set ajudantes = v_ajuda, ajudantes_avisados = array(select x from unnest(ajudantes_avisados) x where x = any (v_ajuda)) where id = v_id;
  perform public.avisar_tarefas_novas(v.id);
  return v_id;
end $$;

create or replace function public.apagar_tarefa_planejamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.planejamento_ou_erro((select planejamento_id from public.planejamento_tarefas where id = p_id));
  delete from public.planejamento_tarefas where id = p_id;
end $$;

create or replace function public.responder_tarefa_planejamento(p_id uuid, p_sim boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.planejamento_tarefas; v public.planejamentos; v_motivo text := nullif(trim(coalesce(p_motivo, '')), ''); v_nome text; v_evento text;
begin
  select * into t from public.planejamento_tarefas where id = p_id and responsavel_id = public.eu() for update;
  if t.id is null then raise exception 'Esta tarefa não está mais com você.'; end if;
  if t.feita_em is not null then raise exception 'Esta tarefa já foi concluída.'; end if;
  if length(v_motivo) > 300 then raise exception 'O recado pode ter até 300 letras: está longo demais.'; end if;
  if t.aceite = (case when p_sim then 'aceita' else 'recusada' end) then return; end if;
  update public.planejamento_tarefas set aceite = case when p_sim then 'aceita' else 'recusada' end, recusa = case when not p_sim then v_motivo end where id = t.id;
  if p_sim then return; end if;
  select * into v from public.planejamentos where id = t.planejamento_id;
  select split_part(nome, ' ', 1) into v_nome from public.pessoas where id = public.eu();
  select titulo into v_evento from public.eventos where id = v.evento_id;
  perform public.avisar_planejamento(array_remove(array[coalesce(v.coordenador_id, v.criado_por)], public.eu()), v_nome || ' não consegue fazer uma tarefa',
    v_evento || ': ' || t.titulo || '. Escolha outra pessoa.', '#/planejamento/' || v.id, v.id);
end $$;

-- Quem faz, quem ajuda e quem coordena marcam como feita (ou desmarcam)
create or replace function public.concluir_tarefa_planejamento(p_id uuid, p_feita boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t public.planejamento_tarefas; v public.planejamentos;
begin
  select * into t from public.planejamento_tarefas where id = p_id for update;
  v := public.planejamento_ou_erro(t.planejamento_id, false);
  if not (public.gere_planejamento(v) or coalesce(t.responsavel_id = public.eu(), false) or public.eu() = any (t.ajudantes)) then
    raise exception 'Você só pode concluir as suas tarefas.' using errcode = '42501';
  end if;
  update public.planejamento_tarefas set feita_em = case when p_feita then now() end, feita_por = case when p_feita then public.eu() end,
    aceite = case when p_feita and aceite = 'pendente' and responsavel_id = public.eu() then 'aceita' else aceite end where id = t.id;
end $$;

-- ---------------------------------------------------------------------
-- Planejamento
-- ---------------------------------------------------------------------
create or replace function public.avisar_equipe_planejamento(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id);
begin
  update public.planejamentos set avisado_em = coalesce(avisado_em, now()) where id = v.id;
  return public.avisar_tarefas_novas(v.id);
end $$;

-- A data do evento mudou: p_mudar move as tarefas abertas junto; sem isso, os prazos ficam como estão
create or replace function public.ajustar_prazos_planejamento(p_id uuid, p_mudar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id); e public.eventos; v_nova date; v_pessoas uuid[];
begin
  select * into e from public.eventos where id = v.evento_id;
  v_nova := (e.inicio at time zone 'America/Sao_Paulo')::date;
  if v_nova = v.data_base then return; end if;
  if p_mudar then
    update public.planejamento_tarefas set prazo = prazo + (v_nova - v.data_base), atraso_avisado = false where planejamento_id = v.id and feita_em is null;
    if v.avisado_em is not null and v.encerrado_em is null then
      v_pessoas := array(select distinct responsavel_id from public.planejamento_tarefas where planejamento_id = v.id and feita_em is null
                           and responsavel_id is not null and aceite <> 'recusada' and responsavel_id is distinct from public.eu());
      perform public.avisar_planejamento(v_pessoas, 'Os prazos mudaram', e.titulo || ' passou para ' || to_char(v_nova, 'DD/MM') || '. Veja as novas datas das suas tarefas.',
        '#/planejamento/' || v.id, v.id);
    end if;
  end if;
  update public.planejamentos set data_base = v_nova where id = v.id;
end $$;

create or replace function public.trocar_coordenador_planejamento(p_id uuid, p_pessoa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id);
begin
  if p_pessoa is null then raise exception 'Escolha quem coordena: é obrigatório.'; end if;
  perform public.conferir_responsavel(p_pessoa);
  update public.planejamentos set coordenador_id = p_pessoa where id = v.id;
  if p_pessoa is distinct from public.eu() and p_pessoa is distinct from v.coordenador_id then
    perform public.avisar_planejamento(array[p_pessoa], 'Você coordena um evento', (select titulo from public.eventos where id = v.evento_id) || '. Abra para ver as tarefas e a equipe.',
      '#/planejamento/' || v.id, v.id);
  end if;
end $$;

create or replace function public.salvar_programa_planejamento(p_id uuid, p_programa jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id);
begin
  if jsonb_typeof(p_programa) <> 'array' or jsonb_array_length(p_programa) > 40 then raise exception 'A programação pode ter até 40 momentos: há itens demais.'; end if;
  update public.planejamentos set programa = coalesce((select jsonb_agg(jsonb_build_object('hora', to_char((x ->> 'hora')::time, 'HH24:MI'),
      'titulo', left(trim(x ->> 'titulo'), 120), 'quem', nullif(left(trim(coalesce(x ->> 'quem', '')), 80), '')) order by (x ->> 'hora')::time)
      from jsonb_array_elements(p_programa) x where trim(coalesce(x ->> 'titulo', '')) <> '' and coalesce(x ->> 'hora', '') <> ''), '[]') where id = v.id;
end $$;

-- Lista de materiais: toda a equipe inclui, marca e tira
create or replace function public.salvar_item_planejamento(p_plano uuid, p_id uuid, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_plano, false);
begin
  if trim(coalesce(p_dados ->> 'nome', '')) = '' then raise exception 'Escreva o nome do item: está em branco, não dá para salvar.'; end if;
  if p_id is null then
    if (select count(*) from public.planejamento_itens where planejamento_id = v.id) >= 150 then raise exception 'A lista já tem 150 itens.'; end if;
    insert into public.planejamento_itens (planejamento_id, nome, quantidade, origem, quem, ordem)
    values (v.id, trim(p_dados ->> 'nome'), nullif(trim(coalesce(p_dados ->> 'quantidade', '')), ''), coalesce(p_dados ->> 'origem', 'comprar'),
      nullif(trim(coalesce(p_dados ->> 'quem', '')), ''), (select coalesce(max(ordem), 0) + 1 from public.planejamento_itens where planejamento_id = v.id));
  else
    update public.planejamento_itens set nome = trim(p_dados ->> 'nome'), quantidade = nullif(trim(coalesce(p_dados ->> 'quantidade', '')), ''),
      origem = coalesce(p_dados ->> 'origem', origem), quem = nullif(trim(coalesce(p_dados ->> 'quem', '')), '') where id = p_id and planejamento_id = v.id;
  end if;
end $$;

create or replace function public.marcar_item_planejamento(p_id uuid, p_pronto boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.planejamento_ou_erro((select planejamento_id from public.planejamento_itens where id = p_id), false);
  update public.planejamento_itens set pronto = p_pronto where id = p_id;
end $$;

create or replace function public.apagar_item_planejamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.planejamento_ou_erro((select planejamento_id from public.planejamento_itens where id = p_id), false);
  delete from public.planejamento_itens where id = p_id;
end $$;

create or replace function public.encerrar_planejamento(p_id uuid, p_encerrar boolean, p_funcionou text, p_melhorar text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id);
begin
  if p_encerrar and (select inicio from public.eventos where id = v.evento_id) > now() then raise exception 'O evento ainda não aconteceu. Encerre depois dele.'; end if;
  if greatest(length(p_funcionou), length(p_melhorar)) > 1000 then raise exception 'Cada resposta pode ter até 1000 letras: está longa demais, não dá para salvar.'; end if;
  update public.planejamentos set funcionou = nullif(trim(coalesce(p_funcionou, '')), ''), melhorar = nullif(trim(coalesce(p_melhorar, '')), ''),
    encerrado_em = case when p_encerrar then coalesce(encerrado_em, now()) end where id = v.id;
end $$;

create or replace function public.apagar_planejamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id);
begin
  update public.notificacoes set status = 'cancelada' where origem = 'planejamento' and origem_id = v.id and status = 'agendada';
  delete from public.planejamentos where id = v.id;
end $$;

-- ---------------------------------------------------------------------
-- Modelos e áreas (pastores e ADM)
-- ---------------------------------------------------------------------
create or replace function public.ajustes_planejamento()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.pode_planejar_ou_erro();
  return jsonb_build_object('pode', public.tem_papel_minimo('pastor'),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('nome', a.nome, 'pessoa', public.pessoa_curta(a.pessoa_id), 'pessoa_nome', a.pessoa_nome) order by a.ordem, a.nome)
                         from public.planejamento_areas a), '[]'),
    'modelos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'tarefas', tarefas, 'itens', itens, 'programa', programa) order by nome)
                           from public.planejamento_modelos), '[]'));
end $$;

create or replace function public.pastor_planejamento_ou_erro()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tem_papel_minimo('pastor') then raise exception 'Você não pode mudar os modelos nem as áreas. Fale com um pastor.' using errcode = '42501'; end if;
end $$;

-- p_areas: a lista inteira, na ordem: [{nome, pessoa_id, pessoa_nome}]
create or replace function public.salvar_areas_planejamento(p_areas jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0;
begin
  perform public.pastor_planejamento_ou_erro();
  if jsonb_typeof(p_areas) <> 'array' or jsonb_array_length(p_areas) > 40 then raise exception 'Use no máximo 40 áreas.'; end if;
  delete from public.planejamento_areas where nome not in (select trim(y ->> 'nome') from jsonb_array_elements(p_areas) y);
  for x in select * from jsonb_array_elements(p_areas) loop
    n := n + 1;
    perform public.conferir_responsavel(nullif(x ->> 'pessoa_id', '')::uuid);
    insert into public.planejamento_areas (nome, ordem, pessoa_id, pessoa_nome)
    values (trim(x ->> 'nome'), n, nullif(x ->> 'pessoa_id', '')::uuid, case when nullif(x ->> 'pessoa_id', '') is null then nullif(trim(coalesce(x ->> 'pessoa_nome', '')), '') end)
    on conflict (nome) do update set ordem = excluded.ordem, pessoa_id = excluded.pessoa_id, pessoa_nome = excluded.pessoa_nome;
  end loop;
end $$;

create or replace function public.salvar_modelo_planejamento(p_id uuid, p_nome text, p_tarefas jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_tarefas jsonb;
begin
  perform public.pastor_planejamento_ou_erro();
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'O modelo precisa de um nome. Não dá para salvar sem ele.'; end if;
  if exists (select 1 from public.planejamento_modelos where lower(trim(nome)) = lower(trim(p_nome)) and id is distinct from p_id) then raise exception 'Já existe um modelo com esse nome.'; end if;
  if jsonb_array_length(p_tarefas) > 80 then raise exception 'Use no máximo 80 tarefas.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('titulo', left(trim(x ->> 'titulo'), 200), 'area', nullif(trim(coalesce(x ->> 'area', '')), ''), 'dias', (x ->> 'dias')::int,
           'detalhe', nullif(left(trim(coalesce(x ->> 'detalhe', '')), 1000), '')) order by (x ->> 'dias')::int, n), '[]') into v_tarefas
    from jsonb_array_elements(p_tarefas) with ordinality y(x, n) where length(trim(coalesce(x ->> 'titulo', ''))) >= 2;
  if p_id is null then
    insert into public.planejamento_modelos (nome, tarefas) values (trim(p_nome), v_tarefas) returning id into v_id;
  else
    update public.planejamentos set modelo = trim(p_nome) where modelo = (select nome from public.planejamento_modelos where id = p_id);
    update public.planejamento_modelos set nome = trim(p_nome), tarefas = v_tarefas, atualizado_em = now() where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.apagar_modelo_planejamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.pastor_planejamento_ou_erro();
  delete from public.planejamento_modelos where id = p_id;
end $$;

-- Guarda as tarefas, a lista e a programação deste evento para a próxima vez (mesmo nome = substitui)
create or replace function public.planejamento_como_modelo(p_id uuid, p_nome text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.planejamentos := public.planejamento_ou_erro(p_id); v_tarefas jsonb; v_itens jsonb; v_modelo uuid;
begin
  perform public.pastor_planejamento_ou_erro();
  select coalesce(jsonb_agg(jsonb_build_object('titulo', titulo, 'area', area, 'dias', prazo - v.data_base, 'detalhe', detalhe) order by prazo, ordem), '[]')
    into v_tarefas from public.planejamento_tarefas where planejamento_id = v.id;
  select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'quantidade', quantidade, 'origem', origem) order by ordem), '[]')
    into v_itens from public.planejamento_itens where planejamento_id = v.id;
  v_modelo := public.salvar_modelo_planejamento((select id from public.planejamento_modelos where lower(trim(nome)) = lower(trim(p_nome))), p_nome, v_tarefas);
  update public.planejamento_modelos set itens = v_itens, programa = (select coalesce(jsonb_agg(x - 'quem'), '[]') from jsonb_array_elements(v.programa) x) where id = v_modelo;
  update public.planejamentos set modelo = trim(p_nome) where id = v.id;
end $$;

-- ---------------------------------------------------------------------
-- Avisos do dia (8h): faltam 2 dias, é hoje, e uma vez quando atrasa. Segunda-feira: resumo para quem coordena
-- ---------------------------------------------------------------------
create or replace function public.avisos_planejamento()
returns int language plpgsql security definer set search_path = public as $$
declare v_hoje date := public.hoje_local(); r record; n int := 0;
begin
  if exists (select 1 from public.notificacoes where origem = 'planejamento_lembrete' and (criado_em at time zone 'America/Sao_Paulo')::date = v_hoje) then return 0; end if;
  for r in
    with abertas as (
      select t.*, e.titulo evento from public.planejamento_tarefas t join public.planejamentos p on p.id = t.planejamento_id join public.eventos e on e.id = p.evento_id
       where t.feita_em is null and t.aceite <> 'recusada' and p.avisado_em is not null and p.encerrado_em is null and not e.cancelado),
    linhas as (
      select responsavel_id pessoa, id, titulo, evento, planejamento_id, case when prazo = v_hoje then 'hoje' when prazo > v_hoje then 'em2' else 'atrasada' end tipo
        from abertas where responsavel_id is not null and (prazo in (v_hoje, v_hoje + 2) or (prazo < v_hoje and not atraso_avisado))
      union all
      select a, id, titulo, evento, planejamento_id, case when prazo = v_hoje then 'hoje' else 'em2' end
        from abertas cross join unnest(ajudantes) a where prazo in (v_hoje, v_hoje + 2))
    select pessoa, count(*) q, min(titulo) titulo, min(evento) evento, min(planejamento_id::text) plano, min(tipo) tipo,
           count(*) filter (where tipo = 'hoje') hoje, count(*) filter (where tipo = 'em2') em2, count(*) filter (where tipo = 'atrasada') atrasadas
      from linhas group by pessoa
  loop
    if r.q = 1 then
      perform public.avisar_planejamento(array[r.pessoa], case r.tipo when 'hoje' then 'É hoje: ' when 'em2' then 'Faltam 2 dias: ' else 'Passou do prazo: ' end || r.titulo,
        r.evento || case r.tipo when 'atrasada' then '. Já fez? Marque no app. Se não conseguir, avise quem coordena.' else '. Quando terminar, marque no app.' end,
        '#/planejamento/' || r.plano, r.plano::uuid, 'planejamento_lembrete');
    else
      perform public.avisar_planejamento(array[r.pessoa], 'Suas tarefas dos eventos', concat_ws(', ', case when r.atrasadas > 0 then r.atrasadas || ' fora do prazo' end,
        case when r.hoje > 0 then r.hoje || ' para hoje' end, case when r.em2 > 0 then r.em2 || ' para daqui a 2 dias' end) || '.', '#/planejamento', null, 'planejamento_lembrete');
    end if;
    n := n + 1;
  end loop;
  update public.planejamento_tarefas t set atraso_avisado = true from public.planejamentos p join public.eventos e on e.id = p.evento_id
   where p.id = t.planejamento_id and t.feita_em is null and t.aceite <> 'recusada' and t.responsavel_id is not null and t.prazo < v_hoje and not t.atraso_avisado
     and p.avisado_em is not null and p.encerrado_em is null and not e.cancelado;

  if extract(dow from v_hoje) = 1 then
    for r in
      select coordenador_id pessoa, string_agg(evento || ': ' || texto, '. ' order by inicio) || '.' corpo from (
        select p.coordenador_id, e.titulo evento, e.inicio, concat_ws(', ',
            nullif(count(*) filter (where t.prazo between v_hoje and v_hoje + 6), 0) || ' para esta semana',
            nullif(count(*) filter (where t.prazo < v_hoje), 0) || ' fora do prazo',
            nullif(count(*) filter (where (t.responsavel_id is null and t.responsavel_nome is null) or t.aceite = 'recusada'), 0) || ' sem responsável') texto
          from public.planejamentos p join public.eventos e on e.id = p.evento_id join public.planejamento_tarefas t on t.planejamento_id = p.id and t.feita_em is null
         where p.coordenador_id is not null and p.avisado_em is not null and p.encerrado_em is null and not e.cancelado
         group by p.id, e.titulo, e.inicio) x where texto <> '' group by 1
    loop
      perform public.avisar_planejamento(array[r.pessoa], 'Eventos: a sua semana', r.corpo, '#/planejamento', null, 'planejamento_lembrete');
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('avisos-planejamento', '0 11 * * *', 'select public.avisos_planejamento()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Modelos da ICB Caçador (as áreas começam sem nomes: os pastores escolhem no app)
-- ---------------------------------------------------------------------
insert into public.planejamento_areas (nome, ordem) values
  ('Pastores', 1),
  ('Louvor', 2),
  ('Mídia', 3),
  ('Recepção', 4),
  ('Raízes', 5),
  ('Estrutura', 6),
  ('Tesouraria', 7),
  ('Kids', 8),
  ('Cursos', 9),
  ('Grupos da Casa', 10),
  ('Intercessão', 11),
  ('Mesa da Fartura', 12),
  ('Mulheres', 13),
  ('Homens', 14),
  ('Jovens', 15);
insert into public.planejamento_modelos (nome, tarefas, itens) values
  ('Culto especial', '[
    {"dias": -45, "titulo": "Definir o tema e quem prega", "area": "Pastores"},
    {"dias": -30, "titulo": "Escolher as músicas e marcar os ensaios", "area": "Louvor", "detalhe": "Para a cantata de Natal, comece 60 dias antes."},
    {"dias": -30, "titulo": "Fazer a arte", "area": "Mídia"},
    {"dias": -21, "titulo": "Começar a divulgação", "area": "Mídia"},
    {"dias": -21, "titulo": "Decidir a decoração e a lembrança, se houver", "area": "Responsável do evento"},
    {"dias": -14, "titulo": "Fazer as escalas no app", "area": "Responsável do evento", "detalhe": "Peça aos líderes de cada ministério."},
    {"dias": -7, "titulo": "Ensaio geral", "area": "Louvor"},
    {"dias": -1, "titulo": "Montar o ambiente e preparar a recepção dos visitantes", "area": "Recepção"},
    {"dias": 2, "titulo": "Falar com os visitantes", "area": "Raízes"},
    {"dias": 7, "titulo": "Avaliar em uma conversa de 15 minutos", "area": "Responsável do evento"}]', '[]'),
  ('Dia das Mães ou dos Pais', '[
    {"dias": -45, "titulo": "Definir o tema e quem prega", "area": "Pastores"},
    {"dias": -30, "titulo": "Escolher as músicas e marcar os ensaios", "area": "Louvor", "detalhe": "Para a cantata de Natal, comece 60 dias antes."},
    {"dias": -30, "titulo": "Fazer a arte", "area": "Mídia"},
    {"dias": -30, "titulo": "Definir as apresentações", "area": "Responsável do evento"},
    {"dias": -21, "titulo": "Começar a divulgação", "area": "Mídia"},
    {"dias": -21, "titulo": "Decidir a decoração", "area": "Responsável do evento"},
    {"dias": -14, "titulo": "Comprar as lembranças", "area": "Responsável do evento"},
    {"dias": -14, "titulo": "Fazer as escalas no app", "area": "Responsável do evento", "detalhe": "Peça aos líderes de cada ministério."},
    {"dias": -7, "titulo": "Ensaiar as apresentações", "area": "Responsável do evento"},
    {"dias": -7, "titulo": "Ensaio geral", "area": "Louvor"},
    {"dias": -1, "titulo": "Montar o ambiente e preparar a recepção dos visitantes", "area": "Recepção"},
    {"dias": 2, "titulo": "Falar com os visitantes", "area": "Raízes"},
    {"dias": 7, "titulo": "Avaliar em uma conversa de 15 minutos", "area": "Responsável do evento"}]', '[]'),
  ('Culto com pregador convidado', '[
    {"dias": -60, "titulo": "Convidar o pregador", "area": "Pastores"},
    {"dias": -30, "titulo": "Fazer a arte", "area": "Mídia"},
    {"dias": -21, "titulo": "Começar a divulgação", "area": "Mídia"},
    {"dias": -14, "titulo": "Confirmar data, tema e horário com o pregador", "area": "Pastores"},
    {"dias": -14, "titulo": "Fazer as escalas no app", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Preparar o café para o convidado, antes do culto", "area": "Recepção"},
    {"dias": 2, "titulo": "Falar com os visitantes", "area": "Raízes"},
    {"dias": 7, "titulo": "Agradecer o pregador e avaliar", "area": "Responsável do evento"}]', '[]'),
  ('Culto da Amizade', '[
    {"dias": -45, "titulo": "Definir o tema", "area": "Pastores"},
    {"dias": -30, "titulo": "Fazer a arte e o convite", "area": "Mídia"},
    {"dias": -21, "titulo": "Pedir que cada pessoa pense em três amigos", "area": "Pastores"},
    {"dias": -14, "titulo": "Começar os convites pessoais, também nos Grupos da Casa", "area": "Grupos da Casa"},
    {"dias": -14, "titulo": "Definir a recepção e a lista de compras", "area": "Recepção"},
    {"dias": -7, "titulo": "Imprimir os cartões e testar os códigos", "area": "Recepção"},
    {"dias": -7, "titulo": "Confirmar a equipe e fazer as escalas", "area": "Responsável do evento"},
    {"dias": -2, "titulo": "Fazer as compras", "area": "Recepção"},
    {"dias": -1, "titulo": "Limpar, montar a mesa e testar som, telão e internet", "area": "Estrutura"},
    {"dias": 0, "titulo": "Receber, entregar o cartão e acolher quem tomar uma decisão", "area": "Recepção", "detalhe": "Os pastores acompanham quem tomar uma decisão."},
    {"dias": 0, "titulo": "Dividir os visitantes e preencher o relatório do culto", "area": "Raízes"},
    {"dias": 2, "titulo": "Fazer o primeiro contato com cada visitante", "area": "Raízes"},
    {"dias": 7, "titulo": "Avaliar em uma conversa de 15 minutos", "area": "Responsável do evento"}]', '[{"nome": "Café", "origem": "comprar"}, {"nome": "Chá", "origem": "comprar"}, {"nome": "Suco", "origem": "comprar"}, {"nome": "Bolachas", "origem": "comprar"}, {"nome": "Copos e guardanapos", "origem": "comprar"}, {"nome": "Cartões do visitante", "origem": "comprar"}, {"nome": "Canetas", "origem": "temos"}]'),
  ('Batismo', '[
    {"dias": -30, "titulo": "Abrir as inscrições", "area": "Pastores"},
    {"dias": -21, "titulo": "Conversar com cada pessoa", "area": "Pastores"},
    {"dias": -14, "titulo": "Dar a aula de preparo", "area": "Cursos"},
    {"dias": -7, "titulo": "Garantir o local, a água, as roupas e as toalhas", "area": "Estrutura"},
    {"dias": -7, "titulo": "Preparar os certificados e convidar as famílias", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Montar o batistério e o lugar para trocar de roupa", "area": "Estrutura"},
    {"dias": 0, "titulo": "Fotografar quem autorizou", "area": "Mídia"},
    {"dias": 7, "titulo": "Registrar o batismo no app e indicar o próximo passo", "area": "Pastores"},
    {"dias": 7, "titulo": "Imprimir a foto e o certificado para entregar na igreja", "area": "Responsável do evento"}]', '[{"nome": "Roupas", "origem": "temos"}, {"nome": "Toalhas", "origem": "emprestar"}, {"nome": "Certificados", "origem": "comprar"}]'),
  ('Encontro de fim de semana', '[
    {"dias": -90, "titulo": "Reservar o local e definir a equipe", "area": "Pastores"},
    {"dias": -75, "titulo": "Aprovar o custo e o valor da inscrição", "area": "Tesouraria"},
    {"dias": -60, "titulo": "Abrir as inscrições no app", "area": "Cursos"},
    {"dias": -45, "titulo": "Dividir as ministrações e preparar o material", "area": "Pastores"},
    {"dias": -21, "titulo": "Reunir e orientar a equipe", "area": "Responsável do evento"},
    {"dias": -14, "titulo": "Avisar a igreja que o culto do domingo será às 18h", "area": "Mídia"},
    {"dias": -7, "titulo": "Confirmar inscritos, comida e transporte", "area": "Responsável do evento"},
    {"dias": -7, "titulo": "Montar a escala de oração", "area": "Intercessão"},
    {"dias": 0, "titulo": "Receber os participantes", "area": "Recepção"},
    {"dias": 7, "titulo": "Fechar as contas", "area": "Tesouraria"},
    {"dias": 7, "titulo": "Avaliar com a equipe", "area": "Responsável do evento"},
    {"dias": 14, "titulo": "Ligar cada participante a um Grupo da Casa", "area": "Grupos da Casa"}]', '[]'),
  ('Curso', '[
    {"dias": -45, "titulo": "Definir professor, datas e turma", "area": "Cursos"},
    {"dias": -30, "titulo": "Abrir as inscrições no app e divulgar", "area": "Cursos"},
    {"dias": -14, "titulo": "Preparar o material", "area": "Responsável do evento"},
    {"dias": -3, "titulo": "Conferir os inscritos e a sala", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Começar a marcar a presença no app", "area": "Responsável do evento", "detalhe": "Em cada aula."},
    {"dias": 63, "titulo": "Emitir os certificados e indicar a próxima etapa", "area": "Cursos", "detalhe": "Até 7 dias depois da última aula. O prazo considera um curso de 9 semanas."}]', '[]'),
  ('Formatura ou Aliança', '[
    {"dias": -21, "titulo": "Confirmar quem concluiu", "area": "Cursos"},
    {"dias": -14, "titulo": "Preparar os certificados e combinar o momento no culto", "area": "Pastores"},
    {"dias": -7, "titulo": "Avisar os participantes e as famílias", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Entregar os certificados no culto", "area": "Pastores"}]', '[]'),
  ('Mutirão', '[
    {"dias": -21, "titulo": "Levantar o que precisa ser feito", "area": "Estrutura"},
    {"dias": -14, "titulo": "Listar os materiais e ver o que já temos", "area": "Estrutura"},
    {"dias": -10, "titulo": "Aprovar o custo", "area": "Tesouraria"},
    {"dias": -7, "titulo": "Convidar os voluntários e dividir as tarefas", "area": "Estrutura"},
    {"dias": -3, "titulo": "Comprar os materiais e combinar o lanche", "area": "Estrutura"},
    {"dias": 0, "titulo": "Tirar fotos do antes e depois, limpar e guardar tudo", "area": "Estrutura"},
    {"dias": 7, "titulo": "Fechar as contas", "area": "Tesouraria"},
    {"dias": 7, "titulo": "Anotar o que ficou para o próximo", "area": "Estrutura"}]', '[]'),
  ('Casas de Paz', '[
    {"dias": -45, "titulo": "Definir o formato, as semanas e o material", "area": "Pastores"},
    {"dias": -30, "titulo": "Convidar quem conduz", "area": "Grupos da Casa"},
    {"dias": -28, "titulo": "Anunciar no culto e começar os 21 dias de atos de bondade", "area": "Pastores"},
    {"dias": -14, "titulo": "Convidar as famílias para abrir as casas", "area": "Grupos da Casa", "detalhe": "Na última semana dos atos de bondade."},
    {"dias": -14, "titulo": "Orientar quem conduz", "area": "Pastores"},
    {"dias": -7, "titulo": "Confirmar as casas e entregar o material", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Orar pelas casas no culto e enviar", "area": "Pastores"},
    {"dias": 7, "titulo": "Anotar quem participou e os pedidos de oração", "area": "Responsável do evento", "detalhe": "Toda semana, com quem conduz."},
    {"dias": 42, "titulo": "Convidar para a festa e para um Grupo da Casa", "area": "Responsável do evento", "detalhe": "Na última semana."},
    {"dias": 56, "titulo": "Encaminhar os contatos ao Raízes", "area": "Raízes"}]', '[]'),
  ('Festa das crianças', '[
    {"dias": -60, "titulo": "Definir data, tema, local e programação", "area": "Kids"},
    {"dias": -45, "titulo": "Aprovar o custo", "area": "Tesouraria"},
    {"dias": -30, "titulo": "Divulgar para as famílias", "area": "Mídia"},
    {"dias": -21, "titulo": "Escalar e orientar os voluntários", "area": "Kids"},
    {"dias": -14, "titulo": "Comprar o material, o lanche e os brindes", "area": "Kids"},
    {"dias": -7, "titulo": "Conferir alergias e autorizações de foto", "area": "Kids"},
    {"dias": 0, "titulo": "Registrar a entrada e a saída das crianças no app", "area": "Kids"},
    {"dias": 7, "titulo": "Fechar as contas", "area": "Tesouraria"},
    {"dias": 7, "titulo": "Avaliar com a equipe", "area": "Kids"}]', '[]'),
  ('Encontro de mulheres ou de homens', '[
    {"dias": -60, "titulo": "Confirmar quem vai falar e o tema", "area": "Responsável do evento"},
    {"dias": -30, "titulo": "Abrir as inscrições e divulgar", "area": "Mídia"},
    {"dias": -14, "titulo": "Definir a comida e a decoração", "area": "Responsável do evento"},
    {"dias": -7, "titulo": "Fazer as escalas de louvor, recepção e Kids", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Receber e registrar quem veio pela primeira vez", "area": "Recepção"},
    {"dias": 2, "titulo": "Falar com quem veio pela primeira vez", "area": "Raízes"},
    {"dias": 7, "titulo": "Agradecer quem falou e avaliar", "area": "Responsável do evento"}]', '[]'),
  ('Confraternização', '[
    {"dias": -90, "titulo": "Definir local, horário e formato", "area": "Responsável do evento"},
    {"dias": -21, "titulo": "Sortear o amigo secreto, se houver", "area": "Responsável do evento"},
    {"dias": -14, "titulo": "Divulgar e combinar o que cada um leva", "area": "Responsável do evento", "detalhe": "Cada um leva carne e bebida. A igreja fornece pão e saladas."},
    {"dias": -2, "titulo": "Comprar o que falta", "area": "Responsável do evento"},
    {"dias": 0, "titulo": "Montar, receber e limpar", "area": "Estrutura"}]', '[{"nome": "Pão", "origem": "comprar"}, {"nome": "Saladas", "origem": "comprar"}]'),
  ('Mesa da Fartura', '[
    {"dias": -14, "titulo": "Definir as famílias e os alimentos que mais faltam", "area": "Mesa da Fartura"},
    {"dias": -7, "titulo": "Avisar no culto, no app e nos Grupos da Casa", "area": "Mídia"},
    {"dias": 0, "titulo": "Receber, organizar e anotar o total", "area": "Mesa da Fartura"},
    {"dias": 3, "titulo": "Entregar às famílias", "area": "Mesa da Fartura"},
    {"dias": 7, "titulo": "Divulgar o resultado no culto", "area": "Mídia"}]', '[]'),
  ('Café dos visitantes', '[
    {"dias": -7, "titulo": "Convidar cada visitante pessoalmente", "area": "Raízes"},
    {"dias": -2, "titulo": "Confirmar quem vem e comprar o café", "area": "Recepção"},
    {"dias": 0, "titulo": "Receber e apresentar os Grupos da Casa", "area": "Raízes"},
    {"dias": 3, "titulo": "Anotar o próximo passo de cada pessoa", "area": "Raízes"}]', '[{"nome": "Café", "origem": "comprar"}, {"nome": "Algo para comer", "origem": "comprar"}, {"nome": "Copos e guardanapos", "origem": "comprar"}]');

-- ---------------------------------------------------------------------
-- Funções redefinidas (cópias das últimas versões, com o planejamento)
-- ---------------------------------------------------------------------
create or replace function public.categoria_notificacao(p_origem text)
returns text language sql immutable set search_path = public as $$
  select case p_origem
    when 'aviso' then 'avisos' when 'ministracao' then 'culto'
    when 'culto_live_30' then 'culto' when 'culto_live' then 'culto'
    when 'gc_material' then 'estudo_gc' when 'familia' then 'familia'
    when 'aniversario' then 'aniversarios'
    when 'oracao' then 'oracao' when 'oracao_pedido' then 'oracao'
    when 'mural' then 'mural' when 'mural_grupo' then 'mural'
    when 'chat' then 'chat'
    when 'evento' then 'agenda' when 'evento_cancelado' then 'agenda' when 'inscricao' then 'agenda'
    when 'escala' then 'escalas' when 'escala_lembrete' then 'escalas' when 'escala_troca' then 'escalas'
    when 'repertorio' then 'escalas' when 'kids_aula' then 'escalas'
    when 'discipulado' then 'discipulado' when 'discipulado_lembrete' then 'discipulado'
    when 'raizes' then 'raizes' when 'raizes_sem_responsavel' then 'raizes' when 'raizes_lembrete' then 'raizes'
    when 'raizes_gc' then 'raizes'
    when 'trilho' then 'trilho' when 'trilho_pedido' then 'trilho' when 'trilho_apto' then 'trilho'
    when 'curso' then 'cursos'
    when 'devocional' then 'devocional' when 'devocional_autor' then 'devocional'
    when 'leitura' then 'leitura' when 'metas' then 'metas' when 'metas_partilha' then 'metas'
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    when 'kids_aprendeu' then 'kids_aulas'
    when 'aconselhamento' then 'aconselhamento' when 'aconselhamento_lembrete' then 'aconselhamento'
    when 'aconselhamento_pendente' then 'aconselhamento'
    when 'planejamento' then 'planejamento' when 'planejamento_lembrete' then 'planejamento'
    else 'outros' end
$$;

create or replace function public.apagar_dados_pessoa(p uuid, p_nome text)
returns void language plpgsql security definer set search_path = public as $$
declare v_visitas uuid[]; v_origens uuid[]; v_alvo uuid;
begin
  v_visitas := array(select id from public.raizes_visitantes where pessoa_id = p);
  -- Avisos que citam a pessoa ou o que ela escreveu
  v_origens := v_visitas
    || array(select id from public.pedidos_oracao where pessoa_id = p)
    || array(select id from public.posts where autor_id = p)
    || array(select distinct conversa_id from public.mensagens where autor_id = p)
    || array(select id from public.escalas where pessoa_id = p)
    || array(select id from public.trilho_aprovacoes where pessoa_id = p)
    || array(select id from public.aconselhamento_pedidos where pessoa_id = p);
  delete from public.notificacoes
   where origem_id = any (v_origens) or pessoas = array[p]
      or (length(trim(p_nome)) >= 5 and strpos(trim(p_nome), ' ') > 0
          and strpos(titulo || ' ' || coalesce(corpo, ''), trim(p_nome)) > 0);
  update public.notificacoes set pessoas = array_remove(pessoas, p) where p = any (pessoas);
  delete from public.notificacao_entregas where pessoa_id = p;
  delete from public.push_inscricoes where pessoa_id = p;
  delete from public.preferencias_notificacao where pessoa_id = p;

  -- Vida devocional e metas
  delete from public.devocional_reflexoes where pessoa_id = p;
  delete from public.anotacoes_ministracao where pessoa_id = p;
  delete from public.leituras_feitas where pessoa_id = p;
  delete from public.plano_participantes where pessoa_id = p;
  delete from public.metas where pessoa_id = p;
  delete from public.meta_revisoes where pessoa_id = p;
  delete from public.meta_conversas where autor_id = p;
  update public.metas set compartilhada_com = null where compartilhada_com = p;

  -- Aconselhamento: os pedidos da pessoa e, se ela atendia, a agenda
  delete from public.aconselhamento_pedidos where pessoa_id = p;
  delete from public.aconselhamento_conselheiros where pessoa_id = p;

  -- Planejamento de eventos: as tarefas ficam, sem a pessoa
  update public.planejamento_tarefas set responsavel_id = null, recusa = null, aceite = 'pendente', avisada_em = null where responsavel_id = p;
  update public.planejamento_tarefas set ajudantes = array_remove(ajudantes, p), ajudantes_avisados = array_remove(ajudantes_avisados, p)
   where p = any (ajudantes) or p = any (ajudantes_avisados);
  update public.planejamento_tarefas set feita_por = null where feita_por = p;
  update public.planejamentos set coordenador_id = null where coordenador_id = p;
  update public.planejamentos set criado_por = null where criado_por = p;
  update public.planejamento_areas set pessoa_id = null where pessoa_id = p;

  -- Oração, mural e conversas (a mensagem vira "apagada", para a conversa do outro continuar)
  delete from public.pedidos_oracao where pessoa_id = p;
  delete from public.post_reacoes where pessoa_id = p;
  delete from public.post_comentarios where autor_id = p;
  delete from public.posts where autor_id = p;
  update public.mensagens set texto = '', apagada = true where autor_id = p and not apagada;
  delete from public.conversa_estado where pessoa_id = p;

  -- Discipulado: encerra e apaga o que foi anotado sobre a pessoa
  update public.discipulado_encontros e set tema = null, conversa = null, proximos_passos = null
    from public.discipulados d where d.id = e.discipulado_id and d.discipulo_id = p;
  update public.discipulados set fim = greatest(inicio, public.hoje_local())
   where fim is null and p in (discipulo_id, discipulador_id);

  -- Raízes: cartão do visitante e anotações dos contatos
  update public.raizes_contatos set anotacao = null where visitante_id = any (v_visitas);
  update public.raizes_visitantes set nome = 'Cadastro removido', celular = null, bairro_id = null,
    como_conheceu = null, pedido_oracao = null, observacoes = null,
    etapa = case when etapa = 'membro' then etapa else 'arquivado' end
   where id = any (v_visitas);

  -- Trilho e cursos: ficam a etapa e a nota, sem os textos
  update public.trilho_aprovacoes set comentario = null where pessoa_id = p;
  update public.tentativas t set respostas = '{}', correcoes = '{}'
    from public.matriculas m where m.id = t.matricula_id and m.pessoa_id = p;
  update public.matriculas set status = 'cancelada' where pessoa_id = p and status = 'ativa';

  -- Escalas: sai das próximas; as passadas ficam sem o motivo
  delete from public.escalas where pessoa_id = p and data >= public.hoje_local();
  update public.escalas set motivo = '' where pessoa_id = p and motivo <> '';
  update public.trocas_escala set motivo = '' where pedido_por = p and motivo <> '';
  delete from public.indisponibilidades where pessoa_id = p;
  delete from public.musica_notas where pessoa_id = p;

  -- Inscrições: ficam o valor e o comprovante (registro financeiro), sem nomes nem respostas
  update public.inscricao_pessoas set nome = 'Cadastro removido' where pessoa_id = p;
  update public.inscricao_pessoas ip set nome = 'Convidado'
    from public.inscricoes i where i.id = ip.inscricao_id and i.responsavel_id = p and ip.pessoa_id is null;
  update public.inscricoes set respostas = '{}', obs_pagamento = '',
    contato_nome = null, contato_celular = null, contato_email = null where responsavel_id = p;

  -- Saúde e Kids (quando quem sai é uma criança)
  delete from public.pessoa_saude where pessoa_id = p;
  delete from public.negocios where pessoa_id = p;
  delete from public.responsaveis_autorizados where crianca_id = p;
  update public.kids_presencas set retirado_por = null, saida_motivo = null where crianca_id = p;

  -- Cópias guardadas na auditoria: fica quem fez e quando, sem o conteúdo
  v_alvo := p;
  update public.auditoria set dados_antes = null, dados_depois = null
   where (dados_antes is not null or dados_depois is not null)
     and ((tabela = 'pessoas' and registro_id = v_alvo::text)
          or (tabela = 'raizes_visitantes' and registro_id = any (v_visitas::text[]))
          or v_alvo::text in (dados_antes ->> 'pessoa_id', dados_depois ->> 'pessoa_id',
                              dados_antes ->> 'crianca_id', dados_depois ->> 'crianca_id'));
  update public.auditoria set detalhe = null
   where registro_id = v_alvo::text and tabela in ('trilho_aprovacoes', 'familia_membros') and detalhe is not null;
end $$;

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
    'negocios', coalesce((select jsonb_agg(to_jsonb(n) - 'pessoa_id') from public.negocios n where n.pessoa_id = v_eu), '[]'),
    'metas', coalesce((select jsonb_agg(public.meta_json(m) order by m.ano, m.criada_em) from public.metas m where m.pessoa_id = v_eu), '[]'),
    'metas_revisoes', coalesce((select jsonb_agg(to_jsonb(r) - 'pessoa_id' order by r.ano, r.periodo desc)
                                from public.meta_revisoes r where r.pessoa_id = v_eu), '[]')
  ) || jsonb_build_object(
    'devocional_reflexoes', coalesce((select jsonb_agg(jsonb_build_object('data', d.data, 'devocional', d.titulo,
                                        'texto', r.texto, 'no_mural', r.post_id is not null) order by d.data)
                                      from public.devocional_reflexoes r join public.devocionais d on d.id = r.devocional_id
                                      where r.pessoa_id = v_eu), '[]'),
    'anotacoes_mensagem', coalesce((select jsonb_agg(jsonb_build_object('data', m.data_culto, 'mensagem', m.titulo,
                                      'texto', a.texto) order by m.data_culto)
                                    from public.anotacoes_ministracao a join public.ministracoes m on m.id = a.ministracao_id
                                    where a.pessoa_id = v_eu), '[]'),
    'planos_leitura', coalesce((select jsonb_agg(jsonb_build_object('plano', pl.nome,
                                  'participa_desde', (select pp.entrou_em from public.plano_participantes pp
                                                       where pp.plano_id = pl.id and pp.pessoa_id = v_eu),
                                  'dias_lidos', coalesce((select jsonb_agg(jsonb_build_object('dia', l.dia, 'feito_em', l.feito_em) order by l.dia)
                                                            from public.leituras_feitas l
                                                           where l.plano_id = pl.id and l.pessoa_id = v_eu), '[]')) order by pl.inicio)
                                from public.planos_leitura pl
                                where exists (select 1 from public.plano_participantes x where x.plano_id = pl.id and x.pessoa_id = v_eu)
                                   or exists (select 1 from public.leituras_feitas x where x.plano_id = pl.id and x.pessoa_id = v_eu)), '[]'),
    'aconselhamento', coalesce((select jsonb_agg(jsonb_build_object('inicio', ac.inicio, 'assunto', ac.motivo, 'status', ac.status,
                                  'observacao', ac.resposta, 'pedido_em', ac.criado_em) order by ac.inicio)
                                from public.aconselhamento_pedidos ac where ac.pessoa_id = v_eu), '[]'),
    'tarefas_eventos', coalesce((select jsonb_agg(jsonb_build_object('evento', ev.titulo, 'tarefa', pt.titulo, 'prazo', pt.prazo,
                                  'situacao', case when pt.feita_em is not null then 'feita' else pt.aceite end, 'recado', pt.recusa,
                                  'como', case when pt.responsavel_id = v_eu then 'responsável' else 'ajudante' end) order by pt.prazo)
                                 from public.planejamento_tarefas pt join public.planejamentos pl on pl.id = pt.planejamento_id
                                 join public.eventos ev on ev.id = pl.evento_id
                                where pl.avisado_em is not null and (pt.responsavel_id = v_eu or v_eu = any (pt.ajudantes))), '[]'),
    'pedidos_oracao', coalesce((select jsonb_agg(to_jsonb(o) - 'pessoa_id' order by o.criado_em)
                                from public.pedidos_oracao o where o.pessoa_id = v_eu), '[]'),
    'mural', coalesce((select jsonb_agg(jsonb_build_object('texto', po.texto, 'grupo', g.nome,
                         'fotos', cardinality(po.fotos), 'criado_em', po.criado_em) order by po.criado_em)
                       from public.posts po left join public.grupos g on g.id = po.grupo_id
                       where po.autor_id = v_eu), '[]'),
    'mural_comentarios', coalesce((select jsonb_agg(jsonb_build_object('texto', c.texto, 'criado_em', c.criado_em) order by c.criado_em)
                                   from public.post_comentarios c where c.autor_id = v_eu), '[]'),
    'mensagens_enviadas', coalesce((select jsonb_agg(jsonb_build_object('para', coalesce(g.nome, o.nome),
                                      'texto', ms.texto, 'criado_em', ms.criado_em) order by ms.criado_em)
                                    from public.mensagens ms join public.conversas cv on cv.id = ms.conversa_id
                                    left join public.grupos g on g.id = cv.grupo_id
                                    left join public.pessoas o on o.id = case when cv.pessoa_a = v_eu then cv.pessoa_b else cv.pessoa_a end
                                    where ms.autor_id = v_eu and not ms.apagada), '[]')
  ) || jsonb_build_object(
    -- O conteúdo dos encontros é da liderança (a pessoa também não o vê no app); saem as datas
    'discipulado', coalesce((select jsonb_agg(jsonb_build_object('discipulador', dr.nome, 'inicio', d.inicio, 'fim', d.fim,
                               'encontros', coalesce((select jsonb_agg(e.data order by e.data) from public.discipulado_encontros e
                                                       where e.discipulado_id = d.id), '[]')) order by d.inicio)
                             from public.discipulados d join public.pessoas dr on dr.id = d.discipulador_id
                             where d.discipulo_id = v_eu), '[]'),
    'trilho', coalesce((select jsonb_agg(jsonb_build_object('etapa', et.nome, 'requisito', rq.nome, 'status', pr.status, 'data', pr.data)
                                         order by et.ordem, rq.ordem)
                        from public.pessoa_requisitos pr join public.trilho_requisitos rq on rq.id = pr.requisito_id
                        join public.trilho_etapas et on et.id = rq.etapa_id where pr.pessoa_id = v_eu), '[]'),
    'cursos', coalesce((select jsonb_agg(jsonb_build_object('curso', c.nome, 'turma', t.nome, 'status', m.status,
                          'inscrito_em', m.inscrito_em, 'concluida_em', m.concluida_em, 'frequencia', m.frequencia,
                          'nota', m.nota, 'certificado', m.certificado,
                          'presencas', coalesce((select jsonb_agg(jsonb_build_object('aula', a.titulo, 'data', a.inicio, 'presente', pq.presente) order by a.inicio)
                                                   from public.presencas pq join public.aulas a on a.id = pq.aula_id
                                                  where a.turma_id = t.id and pq.pessoa_id = v_eu), '[]'),
                          'questionarios', coalesce((select jsonb_agg(jsonb_build_object('questionario', q.titulo, 'numero', te.numero,
                                                       'nota', te.nota, 'respostas', te.respostas, 'enviada_em', te.enviada_em) order by te.enviada_em)
                                                       from public.tentativas te join public.questionarios q on q.id = te.questionario_id
                                                      where te.matricula_id = m.id), '[]')) order by m.inscrito_em)
                        from public.matriculas m join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
                        where m.pessoa_id = v_eu), '[]'),
    'cursos_dos_filhos', coalesce((select jsonb_agg(jsonb_build_object('filho', p.nome, 'curso', c.nome, 'turma', t.nome, 'status', m.status,
                          'inscrito_em', m.inscrito_em, 'autorizado_em', m.autorizado_em, 'concluida_em', m.concluida_em, 'certificado', m.certificado,
                          'presencas', coalesce((select jsonb_agg(jsonb_build_object('aula', a.titulo, 'data', a.inicio, 'presente', pq.presente) order by a.inicio)
                                                   from public.presencas pq join public.aulas a on a.id = pq.aula_id
                                                  where a.turma_id = t.id and pq.pessoa_id = p.id), '[]')) order by p.nome, m.inscrito_em)
                        from public.matriculas m join public.pessoas p on p.id = m.pessoa_id
                        join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
                        where public.e_meu_filho(p.id)), '[]'),
    'presencas_grupo', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.nome, 'semana', gr.semana) order by gr.semana)
                                 from public.gc_presencas gp join public.gc_relatorios gr on gr.id = gp.relatorio_id
                                 join public.grupos g on g.id = gr.grupo_id where gp.pessoa_id = v_eu), '[]'),
    'escalas', coalesce((select jsonb_agg(jsonb_build_object('data', s.data, 'funcao', ef.nome, 'ministerio', g.nome,
                           'status', s.status, 'motivo', s.motivo) order by s.data)
                         from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
                         join public.grupos g on g.id = ef.grupo_id
                         where s.pessoa_id = v_eu and s.publicada), '[]'),
    'indisponibilidades', coalesce((select jsonb_agg(jsonb_build_object('de', i.de, 'ate', i.ate, 'motivo', i.motivo) order by i.de)
                                    from public.indisponibilidades i where i.pessoa_id = v_eu), '[]'),
    'anotacoes_musicas', coalesce((select jsonb_agg(jsonb_build_object('musica', mu.titulo, 'texto', n.texto) order by mu.titulo)
                                   from public.musica_notas n join public.musicas mu on mu.id = n.musica_id
                                   where n.pessoa_id = v_eu), '[]'),
    'inscricoes', coalesce((select jsonb_agg(jsonb_build_object('evento', ev.titulo, 'data', ev.inicio, 'status', i.status,
                              'valor_total', i.valor_total, 'pagamento', i.pagamento, 'respostas', i.respostas,
                              'pessoas', (select jsonb_agg(ip.nome order by ip.nome) from public.inscricao_pessoas ip where ip.inscricao_id = i.id))
                              order by i.criado_em)
                            from public.inscricoes i join public.eventos ev on ev.id = i.evento_id
                            where i.responsavel_id = v_eu), '[]'),
    'cartao_visitante', coalesce((select jsonb_agg(jsonb_build_object('nome', v.nome, 'celular', v.celular, 'primeira_vez', v.primeira_vez,
                                    'como_conheceu', v.como_conheceu, 'quer_gc', v.quer_gc, 'pedido_oracao', v.pedido_oracao,
                                    'consentiu_em', v.consentiu_em, 'criado_em', v.criado_em) order by v.criado_em)
                                  from public.raizes_visitantes v where v.pessoa_id = v_eu), '[]'),
    'notificacoes', jsonb_build_object(
      'preferencias', (select to_jsonb(pn) - 'pessoa_id' from public.preferencias_notificacao pn where pn.pessoa_id = v_eu),
      'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('aparelho', pi.aparelho, 'criado_em', pi.criado_em) order by pi.criado_em)
                             from public.push_inscricoes pi where pi.pessoa_id = v_eu), '[]'))
  );
end $$;

revoke execute on function
  public.gere_planejamento(public.planejamentos),
  public.ve_planejamento(public.planejamentos),
  public.planejamento_ou_erro(uuid, boolean),
  public.pode_planejar_ou_erro(),
  public.conferir_responsavel(uuid),
  public.avisar_planejamento(uuid[], text, text, text, uuid, text),
  public.avisar_tarefas_novas(uuid),
  public.pessoa_curta(uuid),
  public.tarefa_planejamento_json(public.planejamento_tarefas, boolean),
  public.inserir_tarefas_planejamento(public.planejamentos, jsonb),
  public.planejamentos(),
  public.planejamento(uuid),
  public.ultima_avaliacao(text, uuid),
  public.planejamento_do_evento(uuid),
  public.planejamento_pendentes(),
  public.eventos_para_planejar(),
  public.pessoas_para_tarefa(text),
  public.preparar_planejamento(uuid, uuid),
  public.criar_planejamento(uuid, uuid, uuid, jsonb),
  public.incluir_tarefas_planejamento(uuid, jsonb),
  public.salvar_tarefa_planejamento(uuid, uuid, jsonb),
  public.apagar_tarefa_planejamento(uuid),
  public.responder_tarefa_planejamento(uuid, boolean, text),
  public.concluir_tarefa_planejamento(uuid, boolean),
  public.avisar_equipe_planejamento(uuid),
  public.ajustar_prazos_planejamento(uuid, boolean),
  public.trocar_coordenador_planejamento(uuid, uuid),
  public.salvar_programa_planejamento(uuid, jsonb),
  public.salvar_item_planejamento(uuid, uuid, jsonb),
  public.marcar_item_planejamento(uuid, boolean),
  public.apagar_item_planejamento(uuid),
  public.encerrar_planejamento(uuid, boolean, text, text),
  public.apagar_planejamento(uuid),
  public.ajustes_planejamento(),
  public.pastor_planejamento_ou_erro(),
  public.salvar_areas_planejamento(jsonb),
  public.salvar_modelo_planejamento(uuid, text, jsonb),
  public.apagar_modelo_planejamento(uuid),
  public.planejamento_como_modelo(uuid, text),
  public.avisos_planejamento()
  from public, anon, authenticated;
grant execute on function
  public.planejamentos(),
  public.planejamento(uuid),
  public.planejamento_do_evento(uuid),
  public.planejamento_pendentes(),
  public.eventos_para_planejar(),
  public.pessoas_para_tarefa(text),
  public.preparar_planejamento(uuid, uuid),
  public.criar_planejamento(uuid, uuid, uuid, jsonb),
  public.incluir_tarefas_planejamento(uuid, jsonb),
  public.salvar_tarefa_planejamento(uuid, uuid, jsonb),
  public.apagar_tarefa_planejamento(uuid),
  public.responder_tarefa_planejamento(uuid, boolean, text),
  public.concluir_tarefa_planejamento(uuid, boolean),
  public.avisar_equipe_planejamento(uuid),
  public.ajustar_prazos_planejamento(uuid, boolean),
  public.trocar_coordenador_planejamento(uuid, uuid),
  public.salvar_programa_planejamento(uuid, jsonb),
  public.salvar_item_planejamento(uuid, uuid, jsonb),
  public.marcar_item_planejamento(uuid, boolean),
  public.apagar_item_planejamento(uuid),
  public.encerrar_planejamento(uuid, boolean, text, text),
  public.apagar_planejamento(uuid),
  public.ajustes_planejamento(),
  public.salvar_areas_planejamento(jsonb),
  public.salvar_modelo_planejamento(uuid, text, jsonb),
  public.apagar_modelo_planejamento(uuid),
  public.planejamento_como_modelo(uuid, text)
  to authenticated;
