-- =====================================================================
-- Fase 3 · Etapa 3 — Kids
-- Salas por faixa etária; presença das crianças em cada culto; check-in
-- com código (pelos pais no app ou pela equipe) e saída só com o código
-- conferido — o check-in começa DESLIGADO (liga em Kids → Configurar);
-- alergias e medicações para a equipe escalada e a liderança do Kids;
-- "chamar o responsável"; cadastro rápido de criança visitante;
-- aniversariantes do Kids e frequência por culto.
-- =====================================================================

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('kids', '{"checkin": false}', 'Kids: check-in com código e saída conferida (ligado/desligado)', false)
on conflict (chave) do nothing;

-- ---------------------------------------------------------------------
-- Quem é quem
-- ---------------------------------------------------------------------
create or replace function public.grupo_kids()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.grupos where tipo = 'ministerio' and lower(nome) = 'kids' order by criado_em limit 1
$$;

-- Liderança do Kids, pastores e ADM: configuram salas e check-in
create or replace function public.lidera_kids()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or coalesce(public.lidera_grupo(public.grupo_kids()), false)
$$;

-- Equipe do Kids (qualquer participante) e quem lidera
create or replace function public.equipe_kids()
returns boolean language sql stable security definer set search_path = public as $$
  select public.lidera_kids() or coalesce(public.participa_do_grupo(public.grupo_kids()), false)
$$;

create or replace function public.escalado_kids(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                  where s.evento_id = p_evento and s.pessoa_id = public.eu() and s.publicada
                    and s.status <> 'recusou' and f.grupo_id = public.grupo_kids())
$$;

-- Alergias e medicações: liderança do Kids, quem está escalado no culto e quem já vê saúde
create or replace function public.ve_saude_kids(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.lidera_grupo(public.grupo_kids()), false) or public.escalado_kids(p_evento)
      or public.tem_permissao('saude', 'ver')
$$;

create or replace function public.kids_checkin_ligado()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (valor ->> 'checkin')::boolean from public.configuracoes where chave = 'kids'), false)
$$;

create or replace function public.responsaveis_da_crianca(p_crianca uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct r.pessoa_id
    from public.familia_membros f
    join public.familia_membros r on r.familia_id = f.familia_id and r.papel = 'responsavel' and r.status = 'ativo'
   where f.pessoa_id = p_crianca and f.papel = 'filho' and f.status = 'ativo'
$$;

create or replace function public.idade_em(p_nascimento date, p_dia date)
returns int language sql immutable set search_path = public as $$
  select extract(year from age(p_dia, p_nascimento))::int
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.kids_salas (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null check (length(trim(nome)) between 1 and 60),
  idade_min  smallint not null check (idade_min between 0 and 17),
  idade_max  smallint not null check (idade_max between 0 and 17),
  ordem      smallint not null default 0,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now(),
  check (idade_max >= idade_min)
);
insert into public.kids_salas (nome, idade_min, idade_max) values ('Sala Kids', 1, 12);

-- Eventos (além dos cultos do Kids) em que a liderança abriu o Kids
create table public.kids_eventos_abertos (
  evento_id  uuid primary key references public.eventos (id) on delete cascade,
  aberto_por uuid references public.pessoas (id) on delete set null default public.eu(),
  aberto_em  timestamptz not null default now()
);

create table public.kids_presencas (
  id            uuid primary key default gen_random_uuid(),
  evento_id     uuid not null references public.eventos (id) on delete cascade,
  crianca_id    uuid not null references public.pessoas (id) on delete cascade,
  sala_id       uuid references public.kids_salas (id) on delete set null,
  codigo        text check (codigo ~ '^[A-Z0-9]{4}$'), -- nulo: check-in desligado (só presença)
  origem        text not null default 'equipe' check (origem in ('responsavel', 'equipe')),
  entrada_em    timestamptz not null default now(),
  entrada_por   uuid references public.pessoas (id) on delete set null default public.eu(),
  saida_em      timestamptz,
  saida_por     uuid references public.pessoas (id) on delete set null,
  retirado_por  text check (length(retirado_por) <= 120),
  saida_motivo  text check (length(saida_motivo) <= 300), -- saída liberada sem o código
  chamado_em    timestamptz,
  unique (evento_id, crianca_id)
);
create index kids_presencas_crianca_idx on public.kids_presencas (crianca_id);

alter table public.kids_salas enable row level security;
alter table public.kids_eventos_abertos enable row level security;
alter table public.kids_presencas enable row level security;
revoke all on public.kids_salas, public.kids_eventos_abertos, public.kids_presencas from anon, authenticated;

-- ---------------------------------------------------------------------
-- Cultos do Kids
-- ---------------------------------------------------------------------
-- Dias dos cultos com Kids: os dias das funções de escala do Kids (padrão: domingo)
create or replace function public.dias_kids()
returns smallint[] language sql stable security definer set search_path = public as $$
  select coalesce((select array_agg(distinct d) from public.escala_funcoes f, unnest(f.dias) d
                    where f.grupo_id = public.grupo_kids() and f.ativo and f.quando = 'cultos'), '{0}')
$$;

-- O evento tem Kids hoje?
create or replace function public.evento_kids_hoje(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.eventos e
                  where e.id = p_evento and not e.cancelado
                    and (e.inicio at time zone 'America/Sao_Paulo')::date = public.hoje_local()
                    and ((e.tipo = 'culto' and extract(dow from e.inicio at time zone 'America/Sao_Paulo')::smallint = any (public.dias_kids()))
                         or exists (select 1 from public.kids_eventos_abertos k where k.evento_id = e.id)))
$$;

-- Os pais fazem a entrada a partir de 1 hora antes até o fim
create or replace function public.entrada_aberta(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.evento_kids_hoje(p_evento) and exists (
    select 1 from public.eventos e where e.id = p_evento and now() between e.inicio - interval '1 hour' and e.fim)
$$;

create or replace function public.sala_da_crianca(p_crianca uuid, p_dia date)
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.kids_salas s, public.pessoas p
   where p.id = p_crianca and s.ativo
     and (p.nascimento is null or public.idade_em(p.nascimento, p_dia) between s.idade_min and s.idade_max)
   order by (p.nascimento is null), s.ordem, s.idade_min limit 1
$$;

create or replace function public.novo_codigo_kids(p_evento uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  letras constant text := 'ACDEFHJKMNPRTUVWXY3479';
  v text;
begin
  loop
    v := '';
    for i in 1 .. 4 loop
      v := v || substr(letras, 1 + floor(random() * length(letras))::int, 1);
    end loop;
    exit when not exists (select 1 from public.kids_presencas where evento_id = p_evento and codigo = v);
  end loop;
  return v;
end $$;

-- Para o menu: equipe do Kids ou responsável por alguma criança
create or replace function public.ve_kids()
returns boolean language sql stable security definer set search_path = public as $$
  select public.equipe_kids() or exists (
    select 1 from public.familia_membros eu_fm
    join public.familia_membros f on f.familia_id = eu_fm.familia_id and f.papel = 'filho' and f.status = 'ativo'
    join public.pessoas c on c.id = f.pessoa_id and c.crianca and c.ativo
   where eu_fm.pessoa_id = public.eu() and eu_fm.papel = 'responsavel' and eu_fm.status = 'ativo')
$$;

-- ---------------------------------------------------------------------
-- Tela inicial do Kids
-- ---------------------------------------------------------------------
create or replace function public.kids_inicio()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_eu uuid := public.eu();
  v_hoje date := public.hoje_local();
  v_cultos jsonb;
  v_culto uuid;
begin
  if not public.ve_kids() then
    raise exception 'O Kids aparece para a equipe do Kids e para os pais.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'evento_id', e.id, 'titulo', e.titulo, 'inicio', e.inicio, 'fim', e.fim,
           'entrada_aberta', public.entrada_aberta(e.id),
           'presentes', (select count(*) from public.kids_presencas k where k.evento_id = e.id and k.saida_em is null),
           'escalado', public.escalado_kids(e.id)) order by e.inicio), '[]')
    into v_cultos
    from public.eventos e
   where (e.inicio at time zone 'America/Sao_Paulo')::date = v_hoje and public.evento_kids_hoje(e.id);
  -- culto atual para a entrada dos pais: o primeiro com a entrada aberta
  select (c ->> 'evento_id')::uuid into v_culto from jsonb_array_elements(v_cultos) c
   where (c ->> 'entrada_aberta')::boolean order by c ->> 'inicio' limit 1;

  return jsonb_build_object(
    'checkin', public.kids_checkin_ligado(),
    'equipe', public.equipe_kids(),
    'lidera', public.lidera_kids(),
    'cultos_hoje', v_cultos,
    'culto_entrada', v_culto,
    'meus_filhos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.nome,
        'idade', case when c.nascimento is not null then public.idade_em(c.nascimento, v_hoje) end,
        'sala', (select s.nome from public.kids_salas s where s.id = coalesce(k.sala_id, public.sala_da_crianca(c.id, v_hoje))),
        'presenca', case when k.id is not null then jsonb_build_object(
          'codigo', k.codigo, 'entrada_em', k.entrada_em, 'saida_em', k.saida_em, 'retirado_por', k.retirado_por) end)
        order by c.nascimento desc nulls last, c.nome)
      from public.pessoas c
      left join public.kids_presencas k on k.crianca_id = c.id and k.evento_id = v_culto
     where c.crianca and c.ativo and c.id <> v_eu and public.sou_responsavel_por(c.id)
       and (c.nascimento is null or public.idade_em(c.nascimento, v_hoje) <= 17)), '[]'),
    'aniversariantes', coalesce((select jsonb_agg(jsonb_build_object(
        'nome', c.nome, 'dia', extract(day from c.nascimento)::int,
        'faz', extract(year from v_hoje)::int - extract(year from c.nascimento)::int)
        order by extract(day from c.nascimento), c.nome)
      from public.pessoas c
     where c.crianca and c.ativo and c.nascimento is not null
       and extract(month from c.nascimento) = extract(month from v_hoje)
       and public.idade_em(c.nascimento, v_hoje) <= (select coalesce(max(idade_max), 12) from public.kids_salas where ativo)), '[]'),
    'salas', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'idade_min', s.idade_min,
        'idade_max', s.idade_max, 'ordem', s.ordem) order by s.ordem, s.idade_min)
      from public.kids_salas s where s.ativo), '[]'),
    'frequencia', case when public.lidera_kids() then coalesce((select jsonb_agg(x order by x ->> 'inicio' desc) from (
        select jsonb_build_object('titulo', e.titulo, 'inicio', e.inicio, 'total', count(*),
                 'salas', (select jsonb_object_agg(coalesce(s.nome, 'Sem sala'), n) from (
                    select k2.sala_id, count(*) n from public.kids_presencas k2 where k2.evento_id = e.id group by k2.sala_id) q
                    left join public.kids_salas s on s.id = q.sala_id)) x
          from public.kids_presencas k join public.eventos e on e.id = k.evento_id
         group by e.id, e.titulo, e.inicio
         order by e.inicio desc limit 8) y), '[]') end,
    'outros_eventos', case when public.lidera_kids() then coalesce((select jsonb_agg(jsonb_build_object(
        'evento_id', e.id, 'titulo', e.titulo, 'inicio', e.inicio,
        'aberto', exists (select 1 from public.kids_eventos_abertos a where a.evento_id = e.id)) order by e.inicio)
      from public.eventos e
     where not e.cancelado and (e.inicio at time zone 'America/Sao_Paulo')::date between v_hoje and v_hoje + 7
       and not (e.tipo = 'culto' and extract(dow from e.inicio at time zone 'America/Sao_Paulo')::smallint = any (public.dias_kids()))), '[]') end
  );
end $$;

-- ---------------------------------------------------------------------
-- Entrada (check-in ou presença)
-- ---------------------------------------------------------------------
create or replace function public.kids_entrada(p_evento uuid, p_criancas uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_equipe boolean := public.equipe_kids();
  v_checkin boolean := public.kids_checkin_ligado();
  v_codigo text;
  v_dia date;
  c uuid;
  v_nome text;
begin
  if coalesce(cardinality(p_criancas), 0) = 0 then
    raise exception 'Escolha pelo menos uma criança.';
  end if;
  if not public.evento_kids_hoje(p_evento) then
    raise exception 'A entrada no Kids é só no dia do culto.';
  end if;
  if not v_equipe then
    if not v_checkin then
      raise exception 'A entrada pelo app está desligada. A equipe do Kids marca a presença na sala.' using errcode = '42501';
    end if;
    if not public.entrada_aberta(p_evento) then
      raise exception 'A entrada abre 1 hora antes do culto.';
    end if;
  end if;
  select (inicio at time zone 'America/Sao_Paulo')::date into v_dia from public.eventos where id = p_evento;
  if v_checkin then
    v_codigo := public.novo_codigo_kids(p_evento);
  end if;
  foreach c in array p_criancas loop
    select nome into v_nome from public.pessoas where id = c and crianca and ativo;
    if v_nome is null then
      raise exception 'Criança não encontrada.';
    end if;
    if not (v_equipe or public.sou_responsavel_por(c)) then
      raise exception 'Você não é responsável por %.', v_nome using errcode = '42501';
    end if;
    if exists (select 1 from public.kids_presencas where evento_id = p_evento and crianca_id = c and saida_em is null) then
      raise exception '% já está na sala.', v_nome;
    end if;
    insert into public.kids_presencas (evento_id, crianca_id, sala_id, codigo, origem)
    values (p_evento, c, public.sala_da_crianca(c, v_dia), v_codigo, case when public.sou_responsavel_por(c) and not v_equipe then 'responsavel' else 'equipe' end)
    on conflict (evento_id, crianca_id) do update
      set sala_id = excluded.sala_id, codigo = excluded.codigo, origem = excluded.origem,
          entrada_em = now(), entrada_por = public.eu(), saida_em = null, saida_por = null,
          retirado_por = null, saida_motivo = null, chamado_em = null;
  end loop;
  return jsonb_build_object('codigo', v_codigo);
end $$;

-- Desfaz uma presença marcada por engano (só sem código)
create or replace function public.kids_desmarcar(p_presenca uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.equipe_kids() then
    raise exception 'Só a equipe do Kids.' using errcode = '42501';
  end if;
  delete from public.kids_presencas where id = p_presenca and codigo is null;
  if not found then
    raise exception 'Com check-in, a criança sai pela saída com o código.';
  end if;
end $$;

create or replace function public.kids_trocar_sala(p_presenca uuid, p_sala uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.equipe_kids() then
    raise exception 'Só a equipe do Kids.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.kids_salas where id = p_sala and ativo) then
    raise exception 'Sala não encontrada.';
  end if;
  update public.kids_presencas set sala_id = p_sala where id = p_presenca;
end $$;

-- Quem pode retirar a criança: os responsáveis da família e os autorizados
create or replace function public.quem_retira(p_crianca uuid)
returns table (nome text, telefone text, parentesco text) language sql stable security definer set search_path = public as $$
  select p.nome, p.celular, 'Responsável' from public.pessoas p
   where p.id in (select public.responsaveis_da_crianca(p_crianca))
  union all
  select a.nome, a.telefone, coalesce(nullif(a.parentesco, ''), 'Autorizado(a)') from public.responsaveis_autorizados a
   where a.crianca_id = p_crianca
$$;

-- ---------------------------------------------------------------------
-- Saída: com o código; sem ele, só a liderança, com o motivo (fica na auditoria)
-- ---------------------------------------------------------------------
create or replace function public.kids_saida(p_presenca uuid, p_codigo text, p_retirado_por text, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  k public.kids_presencas;
  v_crianca text;
  v_ids uuid[];
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
begin
  if not public.equipe_kids() then
    raise exception 'Só a equipe do Kids.' using errcode = '42501';
  end if;
  select * into k from public.kids_presencas where id = p_presenca;
  if k.id is null or k.saida_em is not null then
    raise exception 'Esta criança não está na sala.';
  end if;
  if k.codigo is null then
    raise exception 'Esta entrada foi sem código: use "Desmarcar".';
  end if;
  if not exists (select 1 from public.quem_retira(k.crianca_id) q where q.nome = p_retirado_por) then
    raise exception 'Escolha quem está buscando, entre os responsáveis e autorizados.';
  end if;
  if upper(trim(coalesce(p_codigo, ''))) <> k.codigo then
    if v_motivo is null then
      raise exception 'O código não confere.';
    end if;
    if not coalesce(public.lidera_grupo(public.grupo_kids()), false) and not public.tem_papel_minimo('pastor') then
      raise exception 'Sem o código, só a liderança do Kids libera a saída.' using errcode = '42501';
    end if;
    if length(v_motivo) < 5 then
      raise exception 'Escreva o motivo de liberar sem o código.';
    end if;
    perform public.registrar_auditoria('kids_saida_sem_codigo', 'kids_presencas', k.id::text, v_motivo);
  else
    v_motivo := null;
  end if;
  update public.kids_presencas set saida_em = now(), saida_por = public.eu(), retirado_por = p_retirado_por,
         saida_motivo = v_motivo where id = k.id;

  select nome into v_crianca from public.pessoas where id = k.crianca_id;
  select array_agg(r) into v_ids from public.responsaveis_da_crianca(k.crianca_id) r
   where exists (select 1 from public.pessoas p where p.id = r and p.auth_user_id is not null);
  if coalesce(cardinality(v_ids), 0) > 0 then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Saída do Kids', split_part(v_crianca, ' ', 1) || ' saiu da sala às '
            || to_char(now() at time zone 'America/Sao_Paulo', 'HH24"h"MI') || ' com ' || p_retirado_por || '.',
            '#/kids', 'pessoas', v_ids, 'kids_saida', k.id);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Chamar o responsável
-- ---------------------------------------------------------------------
create or replace function public.kids_chamar(p_presenca uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.kids_presencas;
  v_crianca text;
  v_ids uuid[];
begin
  if not public.equipe_kids() then
    raise exception 'Só a equipe do Kids.' using errcode = '42501';
  end if;
  select * into k from public.kids_presencas where id = p_presenca and saida_em is null;
  if k.id is null then
    raise exception 'Esta criança não está na sala.';
  end if;
  if k.chamado_em > now() - interval '2 minutes' then
    raise exception 'Os responsáveis acabaram de ser chamados. Aguarde um pouco.';
  end if;
  select nome into v_crianca from public.pessoas where id = k.crianca_id;
  select array_agg(r) into v_ids from public.responsaveis_da_crianca(k.crianca_id) r
   where exists (select 1 from public.pessoas p where p.id = r and p.auth_user_id is not null);
  if coalesce(cardinality(v_ids), 0) > 0 then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Venha até a sala do Kids', 'A equipe do Kids precisa de você (' || split_part(v_crianca, ' ', 1) || ').',
            '#/kids', 'pessoas', v_ids, 'kids_chamar', k.id);
    update public.kids_presencas set chamado_em = now() where id = k.id;
  end if;
  return jsonb_build_object('avisados', coalesce(cardinality(v_ids), 0),
    'telefones', coalesce((select jsonb_agg(jsonb_build_object('nome', q.nome, 'telefone', q.telefone))
                             from public.quem_retira(k.crianca_id) q where q.telefone is not null), '[]'));
end $$;

-- ---------------------------------------------------------------------
-- A sala do dia, para a equipe
-- ---------------------------------------------------------------------
create or replace function public.kids_sala(p_evento uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_saude boolean := public.ve_saude_kids(p_evento);
  v_dia date;
  v_max int;
  r jsonb;
begin
  if not public.equipe_kids() then
    raise exception 'A sala do Kids é da equipe do Kids.' using errcode = '42501';
  end if;
  select (inicio at time zone 'America/Sao_Paulo')::date into v_dia from public.eventos where id = p_evento;
  if v_dia is null then
    raise exception 'Culto não encontrado.';
  end if;
  select coalesce(max(idade_max), 12) into v_max from public.kids_salas where ativo;
  select jsonb_build_object(
    'evento', (select jsonb_build_object('id', e.id, 'titulo', e.titulo, 'inicio', e.inicio, 'fim', e.fim)
                 from public.eventos e where e.id = p_evento),
    'hoje', public.evento_kids_hoje(p_evento),
    'checkin', public.kids_checkin_ligado(),
    've_saude', v_saude,
    'lidera', coalesce(public.lidera_grupo(public.grupo_kids()), false) or public.tem_papel_minimo('pastor'),
    'salas', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome) order by s.ordem, s.idade_min)
                         from public.kids_salas s where s.ativo), '[]'),
    'presentes', coalesce((select jsonb_agg(jsonb_build_object(
        'presenca_id', k.id, 'crianca_id', c.id, 'nome', c.nome,
        'idade', case when c.nascimento is not null then public.idade_em(c.nascimento, v_dia) end,
        'sala_id', k.sala_id, 'com_codigo', k.codigo is not null, 'origem', k.origem,
        'entrada_em', k.entrada_em, 'saida_em', k.saida_em, 'retirado_por', k.retirado_por,
        'sem_codigo', k.saida_motivo is not null,
        'visitante', not exists (select 1 from public.familia_membros f where f.pessoa_id = c.id and f.status = 'ativo'),
        'quem_retira', coalesce((select jsonb_agg(jsonb_build_object('nome', q.nome, 'telefone', q.telefone, 'parentesco', q.parentesco))
                                   from public.quem_retira(c.id) q), '[]'),
        'saude', case when v_saude and public.consentiu(c.id, 'saude') then
                   (select jsonb_strip_nulls(jsonb_build_object(
                      'alergias', nullif(trim(ps.alergias), ''), 'medicacoes', nullif(trim(ps.medicacoes), ''),
                      'restricoes', nullif(trim(ps.restricoes_alimentares), ''), 'condicoes', nullif(trim(ps.condicoes), ''),
                      'emergencia', nullif(trim(concat_ws(' · ', ps.emergencia_nome, ps.emergencia_telefone)), '')))
                      from public.pessoa_saude ps where ps.pessoa_id = c.id) end)
        order by k.saida_em is not null, c.nome)
      from public.kids_presencas k join public.pessoas c on c.id = k.crianca_id
     where k.evento_id = p_evento), '[]'),
    'criancas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.nome,
        'idade', case when c.nascimento is not null then public.idade_em(c.nascimento, v_dia) end)
        order by c.nome)
      from public.pessoas c
     where c.crianca and c.ativo
       and (c.nascimento is null or public.idade_em(c.nascimento, v_dia) <= v_max)
       and not exists (select 1 from public.kids_presencas k where k.evento_id = p_evento and k.crianca_id = c.id and k.saida_em is null)), '[]')
  ) into r;
  if v_saude and jsonb_array_length(r -> 'presentes') > 0 then
    perform public.registrar_auditoria('ver', 'pessoa_saude', p_evento::text, 'viu a saúde das crianças do Kids no culto');
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Criança visitante: a equipe cadastra na hora e já faz a entrada
-- ---------------------------------------------------------------------
create or replace function public.kids_cadastrar_visitante(p_evento uuid, d jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_crianca uuid;
  v_nasc date := nullif(d ->> 'nascimento', '')::date;
  v_resp text := trim(coalesce(d ->> 'responsavel_nome', ''));
  v_cel text := trim(coalesce(d ->> 'responsavel_celular', ''));
  v_alergias text := nullif(trim(coalesce(d ->> 'alergias', '')), '');
  v_medic text := nullif(trim(coalesce(d ->> 'medicacoes', '')), '');
begin
  if not public.equipe_kids() then
    raise exception 'Só a equipe do Kids.' using errcode = '42501';
  end if;
  if v_nasc is null or v_nasc > public.hoje_local() then
    raise exception 'Informe a data de nascimento.';
  end if;
  if not public.nome_completo_valido(v_resp) then
    raise exception 'Informe o nome completo do responsável.';
  end if;
  if length(regexp_replace(v_cel, '\D', '', 'g')) not between 10 and 11 then
    raise exception 'Confira o celular do responsável, com DDD.';
  end if;
  insert into public.pessoas (nome, nascimento, sexo, crianca, papel, cadastro_concluido_em)
  values (trim(coalesce(d ->> 'nome', '')), v_nasc, nullif(d ->> 'sexo', ''), true, 'visitante', now())
  returning id into v_crianca;
  insert into public.responsaveis_autorizados (crianca_id, nome, telefone, parentesco)
  values (v_crianca, public.formatar_nome(v_resp), v_cel, left(coalesce(nullif(trim(d ->> 'parentesco'), ''), 'Responsável'), 60));
  if v_alergias is not null or v_medic is not null then
    insert into public.consentimentos (pessoa_id, tipo, aceito, meio) values (v_crianca, 'saude', true, 'presencial');
    insert into public.pessoa_saude (pessoa_id, alergias, medicacoes, emergencia_nome, emergencia_telefone)
    values (v_crianca, left(v_alergias, 1000), left(v_medic, 1000), public.formatar_nome(v_resp), v_cel);
  end if;
  return jsonb_build_object('crianca_id', v_crianca) || public.kids_entrada(p_evento, array[v_crianca]);
end $$;

-- A liderança liga a criança visitante à família de quem tem conta
create or replace function public.kids_adultos(p_termo text)
returns table (id uuid, nome text) language sql stable security definer set search_path = public as $$
  select p.id, p.nome from public.pessoas p
   where public.lidera_kids() and p.ativo and not p.crianca and p.auth_user_id is not null
     and length(trim(coalesce(p_termo, ''))) >= 2
     and public.sem_acento(p.nome) like '%' || public.sem_acento(trim(p_termo)) || '%'
   order by p.nome limit 20
$$;

create or replace function public.kids_vincular_familia(p_crianca uuid, p_responsavel uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_familia uuid;
  v_nome text;
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.pessoas where id = p_crianca and crianca and ativo) then
    raise exception 'Criança não encontrada.';
  end if;
  if exists (select 1 from public.familia_membros where pessoa_id = p_crianca and status = 'ativo') then
    raise exception 'Esta criança já está numa família.';
  end if;
  select nome into v_nome from public.pessoas where id = p_responsavel and ativo and not crianca;
  if v_nome is null then
    raise exception 'Responsável não encontrado.';
  end if;
  select familia_id into v_familia from public.familia_membros
   where pessoa_id = p_responsavel and papel = 'responsavel' and status = 'ativo' order by criado_em limit 1;
  if v_familia is null then
    insert into public.familias (nome, criado_por) values ('Família ' || split_part(v_nome, ' ', -1), public.eu())
    returning id into v_familia;
    insert into public.familia_membros (familia_id, pessoa_id, papel, status)
    values (v_familia, p_responsavel, 'responsavel', 'ativo');
  end if;
  insert into public.familia_membros (familia_id, pessoa_id, papel, status)
  values (v_familia, p_crianca, 'filho', 'ativo');
  perform public.registrar_auditoria('kids_vincular', 'familia_membros', p_crianca::text, 'ligou a criança à família de ' || v_nome);
end $$;

-- ---------------------------------------------------------------------
-- Configuração (liderança do Kids, pastores e ADM)
-- ---------------------------------------------------------------------
create or replace function public.kids_configurar(p_checkin boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids.' using errcode = '42501';
  end if;
  insert into public.configuracoes (chave, valor, descricao) values ('kids', jsonb_build_object('checkin', p_checkin), 'Kids')
  on conflict (chave) do update set valor = public.configuracoes.valor || jsonb_build_object('checkin', p_checkin);
  perform public.registrar_auditoria('configurar', 'configuracoes', 'kids',
    case when p_checkin then 'ligou o check-in do Kids' else 'desligou o check-in do Kids' end);
end $$;

-- p_salas: [{id?, nome, idade_min, idade_max}] — salas que ficam de fora são desativadas
create or replace function public.kids_salvar_salas(p_salas jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
  i int := 0;
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids.' using errcode = '42501';
  end if;
  if coalesce(jsonb_array_length(p_salas), 0) = 0 then
    raise exception 'Deixe pelo menos uma sala.';
  end if;
  for s in select * from jsonb_array_elements(p_salas) loop
    i := i + 1;
    if (s ->> 'idade_max')::int < (s ->> 'idade_min')::int then
      raise exception 'Na sala "%", a idade final é menor que a inicial.', s ->> 'nome';
    end if;
    v_id := nullif(s ->> 'id', '')::uuid;
    if v_id is not null and exists (select 1 from public.kids_salas where id = v_id) then
      update public.kids_salas set nome = trim(s ->> 'nome'), idade_min = (s ->> 'idade_min')::smallint,
             idade_max = (s ->> 'idade_max')::smallint, ordem = i, ativo = true where id = v_id;
    else
      insert into public.kids_salas (nome, idade_min, idade_max, ordem)
      values (trim(s ->> 'nome'), (s ->> 'idade_min')::smallint, (s ->> 'idade_max')::smallint, i)
      returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  update public.kids_salas set ativo = false where not (id = any (v_ids));
end $$;

create or replace function public.kids_abrir_evento(p_evento uuid, p_aberto boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids.' using errcode = '42501';
  end if;
  if p_aberto then
    insert into public.kids_eventos_abertos (evento_id) values (p_evento) on conflict do nothing;
  else
    delete from public.kids_eventos_abertos where evento_id = p_evento;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Notificações do Kids: categoria própria, que a pessoa não desliga
-- ---------------------------------------------------------------------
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
    when 'repertorio' then 'escalas'
    when 'discipulado' then 'discipulado' when 'discipulado_lembrete' then 'discipulado'
    when 'raizes' then 'raizes' when 'raizes_sem_responsavel' then 'raizes' when 'raizes_lembrete' then 'raizes'
    when 'raizes_gc' then 'raizes'
    when 'trilho' then 'trilho' when 'trilho_pedido' then 'trilho' when 'trilho_apto' then 'trilho'
    when 'curso' then 'cursos'
    when 'devocional' then 'devocional' when 'devocional_autor' then 'devocional'
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    else 'outros' end
$$;

create or replace function public.publico_da_notificacao(p_notificacao uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id
    from public.notificacoes n
    join public.pessoas p on p.ativo and p.exclusao_solicitada_em is null
    left join public.preferencias_notificacao pr on pr.pessoa_id = p.id
   where n.id = p_notificacao
     and (public.categoria_notificacao(n.origem) in ('cultura', 'kids')
          or coalesce((pr.categorias ->> public.categoria_notificacao(n.origem))::boolean, true))
     and case n.publico
           when 'todos' then not n.so_lideranca or p.id in (select public.lideranca_do_publico(null))
           when 'lideres_gc' then p.papel in ('pastor', 'adm') or public.lidera_algum_gc(p.id)
           when 'pessoas' then p.id = any (coalesce(n.pessoas, '{}'))
           when 'grupo' then case when n.so_lideranca then p.id in (select public.lideranca_do_publico(n.grupo_id))
                                  else p.id in (select public.pessoas_do_publico(n.grupo_id)) end
         end
$$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.grupo_kids(), public.lidera_kids(), public.equipe_kids(), public.escalado_kids(uuid), public.ve_saude_kids(uuid),
  public.kids_checkin_ligado(), public.responsaveis_da_crianca(uuid), public.dias_kids(), public.evento_kids_hoje(uuid),
  public.entrada_aberta(uuid), public.sala_da_crianca(uuid, date), public.novo_codigo_kids(uuid), public.quem_retira(uuid)
  from public, anon, authenticated;
revoke execute on function
  public.ve_kids(), public.kids_inicio(), public.kids_entrada(uuid, uuid[]), public.kids_desmarcar(uuid),
  public.kids_trocar_sala(uuid, uuid), public.kids_saida(uuid, text, text, text), public.kids_chamar(uuid),
  public.kids_sala(uuid), public.kids_cadastrar_visitante(uuid, jsonb), public.kids_adultos(text),
  public.kids_vincular_familia(uuid, uuid), public.kids_configurar(boolean), public.kids_salvar_salas(jsonb),
  public.kids_abrir_evento(uuid, boolean)
  from public, anon;
grant execute on function
  public.ve_kids(), public.kids_inicio(), public.kids_entrada(uuid, uuid[]), public.kids_desmarcar(uuid),
  public.kids_trocar_sala(uuid, uuid), public.kids_saida(uuid, text, text, text), public.kids_chamar(uuid),
  public.kids_sala(uuid), public.kids_cadastrar_visitante(uuid, jsonb), public.kids_adultos(text),
  public.kids_vincular_familia(uuid, uuid), public.kids_configurar(boolean), public.kids_salvar_salas(jsonb),
  public.kids_abrir_evento(uuid, boolean)
  to authenticated;
