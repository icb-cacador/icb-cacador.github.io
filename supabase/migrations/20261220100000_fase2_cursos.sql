-- =====================================================================
-- Fase 2, Etapa 4 — Cursos (presencial + online simples)
--
-- Curso (catálogo) → turmas → aulas. Aula presencial tem data (entra na Agenda) e chamada;
-- aula online tem vídeo (YouTube) e a pessoa marca "assisti". Frequência mínima por curso.
-- Encerrar a turma conclui quem atingiu a frequência e gera o certificado (código de
-- verificação público). Concluir o curso marca sozinho o passo do Trilho ligado a ele.
-- Criam cursos: pastores/ADM e líderes de ministério (para o seu ministério).
-- Professores (por turma) fazem aulas e chamada. A pessoa se inscreve pelo app.
-- Questionários, notas e boletim ficam para uma etapa seguinte.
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
    when 'evento' then 'agenda' when 'evento_cancelado' then 'agenda' when 'inscricao' then 'agenda'
    when 'escala' then 'escalas' when 'escala_lembrete' then 'escalas' when 'escala_troca' then 'escalas'
    when 'discipulado' then 'discipulado' when 'discipulado_lembrete' then 'discipulado'
    when 'raizes' then 'raizes' when 'raizes_sem_responsavel' then 'raizes' when 'raizes_lembrete' then 'raizes'
    when 'raizes_gc' then 'raizes'
    when 'trilho' then 'trilho' when 'trilho_pedido' then 'trilho' when 'trilho_apto' then 'trilho'
    when 'curso' then 'cursos'
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.cursos (
  id                 uuid primary key default gen_random_uuid(),
  nome               text not null check (length(trim(nome)) between 1 and 80),
  descricao          text check (descricao is null or length(descricao) <= 2000),
  proposito          public.proposito not null default 'discipulado',
  ministerio_id      uuid references public.grupos (id) on delete set null,
  frequencia_minima  smallint not null default 75 check (frequencia_minima between 0 and 100),
  ativo              boolean not null default true,
  criado_por         uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em          timestamptz not null default now()
);

create table public.turmas (
  id                  uuid primary key default gen_random_uuid(),
  curso_id            uuid not null references public.cursos (id) on delete cascade,
  nome                text not null check (length(trim(nome)) between 1 and 80),
  inicio              date,
  local               text not null default '' check (length(local) <= 200),
  vagas               int check (vagas is null or vagas between 1 and 1000),
  inscricoes_abertas  boolean not null default true,
  status              text not null default 'andamento' check (status in ('andamento', 'encerrada')),
  encerrada_em        timestamptz,
  criado_por          uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em           timestamptz not null default now()
);
create index turmas_curso_idx on public.turmas (curso_id);

create table public.turma_professores (
  turma_id  uuid not null references public.turmas (id) on delete cascade,
  pessoa_id uuid not null references public.pessoas (id) on delete cascade,
  primary key (turma_id, pessoa_id)
);

create table public.aulas (
  id          uuid primary key default gen_random_uuid(),
  turma_id    uuid not null references public.turmas (id) on delete cascade,
  titulo      text not null check (length(trim(titulo)) between 1 and 120),
  descricao   text check (descricao is null or length(descricao) <= 2000),
  inicio      timestamptz,
  duracao_min int not null default 90 check (duracao_min between 15 and 600),
  local       text not null default '' check (length(local) <= 200),
  video_url   text check (video_url is null or video_url ~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/'),
  evento_id   uuid references public.eventos (id) on delete set null,
  criado_em   timestamptz not null default now(),
  check (inicio is not null or video_url is not null)
);
create index aulas_turma_idx on public.aulas (turma_id, inicio);

create table public.matriculas (
  id            uuid primary key default gen_random_uuid(),
  turma_id      uuid not null references public.turmas (id) on delete cascade,
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  status        text not null default 'ativa' check (status in ('ativa', 'concluida', 'nao_concluiu', 'cancelada')),
  inscrito_em   timestamptz not null default now(),
  inscrito_por  uuid references public.pessoas (id) on delete set null default public.eu(),
  concluida_em  timestamptz,
  frequencia    smallint,
  certificado   text unique,
  unique (turma_id, pessoa_id)
);
create index matriculas_pessoa_idx on public.matriculas (pessoa_id);

create table public.presencas (
  aula_id    uuid not null references public.aulas (id) on delete cascade,
  pessoa_id  uuid not null references public.pessoas (id) on delete cascade,
  presente   boolean not null,
  marcado_por uuid references public.pessoas (id) on delete set null default public.eu(),
  marcado_em timestamptz not null default now(),
  primary key (aula_id, pessoa_id)
);

alter table public.trilho_requisitos add column curso_id uuid references public.cursos (id) on delete set null;

alter table public.cursos enable row level security;
alter table public.turmas enable row level security;
alter table public.turma_professores enable row level security;
alter table public.aulas enable row level security;
alter table public.matriculas enable row level security;
alter table public.presencas enable row level security;

-- Os cursos do Trilho já entram no catálogo e ligados aos passos
insert into public.cursos (nome, descricao, proposito, criado_por)
select r.nome,
  case r.nome when 'Curso de Membresia' then 'Fazer parte da nossa Família-Igreja.'
              when 'Curso CCE' then 'Maturidade espiritual.'
              when 'Curso CTD' then 'Descobrir o meu ministério.'
              when 'Curso de Liderança' then 'A minha missão de vida.' end,
  case r.nome when 'Curso CTD' then 'servico'::public.proposito when 'Curso de Liderança' then 'missoes'::public.proposito
              when 'Curso de Membresia' then 'comunhao'::public.proposito else 'discipulado'::public.proposito end,
  null
from public.trilho_requisitos r where r.tipo = 'curso' and r.ativo;
update public.trilho_requisitos r set curso_id = c.id from public.cursos c where r.tipo = 'curso' and r.ativo and c.nome = r.nome;

-- ---------------------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------------------
create or replace function public.pode_criar_curso()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or public.lidera_algum_ministerio()
$$;

create or replace function public.gere_curso(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or exists (
    select 1 from public.cursos where id = c and ministerio_id is not null and coalesce(public.lidera_grupo(ministerio_id), false))
$$;

create or replace function public.ensina_turma(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.turma_professores where turma_id = t and pessoa_id = public.eu())
      or public.gere_curso((select curso_id from public.turmas where id = t))
$$;

-- Aulas que já contam para a frequência: presenciais que já começaram e todas as online
create or replace function public.aula_conta(a public.aulas)
returns boolean language sql stable set search_path = public as $$
  select (a.inicio is not null and a.inicio <= now()) or (a.inicio is null and a.video_url is not null)
$$;

create or replace function public.frequencia_matricula(p_turma uuid, p_pessoa uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when count(*) = 0 then null
              else round(100.0 * count(*) filter (where pr.presente) / count(*))::int end
  from public.aulas a left join public.presencas pr on pr.aula_id = a.id and pr.pessoa_id = p_pessoa
  where a.turma_id = p_turma and public.aula_conta(a)
$$;

create or replace function public.novo_codigo_certificado()
returns text language plpgsql volatile set search_path = public as $$
declare c text; alfabeto text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    c := '';
    for i in 1..10 loop c := c || substr(alfabeto, 1 + floor(random() * length(alfabeto))::int, 1); end loop;
    c := substr(c, 1, 5) || '-' || substr(c, 6, 5);
    exit when not exists (select 1 from public.matriculas where certificado = c);
  end loop;
  return c;
end $$;

-- Inscrição no Curso de Membresia leva o visitante do Raízes para a etapa "Curso de Membresia"
create or replace function public.funil_curso(p uuid, c uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.trilho_requisitos r join public.trilho_etapas e on e.id = r.etapa_id
                 where r.curso_id = c and r.ativo and e.ativo and 'membro' = any (e.libera)) then return; end if;
  insert into public.raizes_contatos (visitante_id, tipo, anotacao, por)
  select v.id, 'etapa', 'Etapa atualizada sozinha: Curso de Membresia (inscrição no curso)', null
  from public.raizes_visitantes v
  where v.pessoa_id = p and public.ordem_etapa_raizes(v.etapa) between 1 and public.ordem_etapa_raizes('curso_membresia') - 1;
  update public.raizes_visitantes set etapa = 'curso_membresia', etapa_em = now()
  where pessoa_id = p and public.ordem_etapa_raizes(etapa) between 1 and public.ordem_etapa_raizes('curso_membresia') - 1;
end $$;

-- Cria ou atualiza o evento da Agenda de uma aula presencial
create or replace function public.sincronizar_evento_aula(p_aula uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.aulas; t public.turmas; c public.cursos; v_ev uuid;
begin
  select * into a from public.aulas where id = p_aula;
  select * into t from public.turmas where id = a.turma_id;
  select * into c from public.cursos where id = t.curso_id;
  if a.inicio is null then
    if a.evento_id is not null then
      update public.aulas set evento_id = null where id = a.id;
      delete from public.eventos where id = a.evento_id;
    end if;
    return;
  end if;
  if a.evento_id is null then
    insert into public.eventos (titulo, descricao, tipo, proposito, inicio, fim, local, publico, avisar)
    values (left(c.nome || ' · ' || a.titulo, 120), 'Aula da turma ' || t.nome || '. Veja em Crescer → Cursos.', 'reuniao', c.proposito,
            a.inicio, a.inicio + make_interval(mins => a.duracao_min), coalesce(nullif(a.local, ''), t.local), 'todos', false)
    returning id into v_ev;
    update public.aulas set evento_id = v_ev where id = a.id;
  else
    update public.eventos set titulo = left(c.nome || ' · ' || a.titulo, 120), inicio = a.inicio,
      fim = a.inicio + make_interval(mins => a.duracao_min), local = coalesce(nullif(a.local, ''), t.local), proposito = c.proposito
    where id = a.evento_id;
  end if;
end $$;

-- O Trilho passa a reconhecer o curso concluído no app
create or replace function public.estado_requisito(p uuid, r uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare q public.trilho_requisitos; s text;
begin
  select * into q from public.trilho_requisitos where id = r;
  if q.tipo = 'tempo_gc' then
    return case when exists (
      select 1 from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id and g.tipo = 'grupo_da_casa' and g.ativo
      where gm.pessoa_id = p and gm.status = 'ativo' and gm.saiu_em is null
        and coalesce(gm.entrou_em, current_date) <= current_date - make_interval(months => coalesce(q.parametro, 0)))
      then 'feito' else 'falta' end;
  elsif q.tipo = 'discipulador' then
    return case when exists (select 1 from public.discipulados where discipulo_id = p and fim is null) then 'feito' else 'falta' end;
  end if;
  if q.curso_id is not null and exists (select 1 from public.matriculas m join public.turmas t on t.id = m.turma_id
                                       where m.pessoa_id = p and m.status = 'concluida' and t.curso_id = q.curso_id) then
    return 'feito';
  end if;
  select status into s from public.pessoa_requisitos where pessoa_id = p and requisito_id = r;
  if s = 'confirmado' then return 'feito'; end if;
  if s = 'pedido' then return 'pedido'; end if;
  if q.tipo = 'batismo' and exists (select 1 from public.pessoas where id = p and batizado) then return 'pedido'; end if;
  return 'falta';
end $$;

-- ---------------------------------------------------------------------
-- Leitura
-- ---------------------------------------------------------------------
-- Catálogo (cursos ativos com turmas) e as minhas matrículas
create or replace function public.cursos_lista()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app para ver os cursos.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pode_criar', public.pode_criar_curso(),
    'pastor', public.tem_papel_minimo('pastor'),
    'ministerios', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome) order by g.nome)
      from public.grupos g where g.tipo = 'ministerio' and g.ativo
        and (public.tem_papel_minimo('pastor') or coalesce(public.lidera_grupo(g.id), false))), '[]'),
    'cursos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'proposito', c.proposito, 'frequencia_minima', c.frequencia_minima,
        'ministerio_id', c.ministerio_id, 'ministerio', (select nome from public.grupos where id = c.ministerio_id),
        'gere', public.gere_curso(c.id),
        'no_trilho', (select string_agg('Etapa ' || e.ordem, ', ' order by e.ordem) from public.trilho_requisitos r
                      join public.trilho_etapas e on e.id = r.etapa_id where r.curso_id = c.id and r.ativo and e.ativo),
        'concluido', exists (select 1 from public.matriculas m join public.turmas t on t.id = m.turma_id
                             where t.curso_id = c.id and m.pessoa_id = v_eu and m.status = 'concluida'),
        'turmas', coalesce((select jsonb_agg(jsonb_build_object(
            'id', t.id, 'nome', t.nome, 'inicio', t.inicio, 'local', t.local, 'vagas', t.vagas, 'status', t.status,
            'inscricoes_abertas', t.inscricoes_abertas,
            'inscritos', (select count(*) from public.matriculas m where m.turma_id = t.id and m.status <> 'cancelada'),
            'aulas', (select count(*) from public.aulas a where a.turma_id = t.id),
            'proxima_aula', (select min(a.inicio) from public.aulas a where a.turma_id = t.id and a.inicio > now()),
            'minha', (select m.status from public.matriculas m where m.turma_id = t.id and m.pessoa_id = v_eu),
            'ensino', public.ensina_turma(t.id)) order by t.status, t.inicio desc nulls last)
          from public.turmas t where t.curso_id = c.id
            and (t.status = 'andamento' or public.ensina_turma(t.id)
                 or exists (select 1 from public.matriculas m where m.turma_id = t.id and m.pessoa_id = v_eu))), '[]')
      ) order by c.nome) from public.cursos c where c.ativo), '[]'),
    'minhas', coalesce((select jsonb_agg(jsonb_build_object(
        'turma_id', t.id, 'turma', t.nome, 'curso', c.nome, 'status', m.status, 'certificado', m.certificado,
        'frequencia', coalesce(m.frequencia, public.frequencia_matricula(t.id, v_eu)), 'frequencia_minima', c.frequencia_minima,
        'proxima_aula', (select min(a.inicio) from public.aulas a where a.turma_id = t.id and a.inicio > now()))
        order by m.status = 'ativa' desc, m.inscrito_em desc)
      from public.matriculas m join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
      where m.pessoa_id = v_eu and m.status <> 'cancelada'), '[]'));
end $$;

create or replace function public.turma_detalhe(p_turma uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); t public.turmas; c public.cursos; v_ensina boolean; v_minha public.matriculas;
begin
  select * into t from public.turmas where id = p_turma;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  select * into c from public.cursos where id = t.curso_id;
  v_ensina := public.ensina_turma(t.id);
  select * into v_minha from public.matriculas where turma_id = t.id and pessoa_id = v_eu;
  if not v_ensina and v_minha.id is null and t.status <> 'andamento' then
    raise exception 'Esta turma já foi encerrada.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', t.id, 'nome', t.nome, 'inicio', t.inicio, 'local', t.local, 'vagas', t.vagas, 'status', t.status,
    'inscricoes_abertas', t.inscricoes_abertas, 'encerrada_em', t.encerrada_em,
    'curso', jsonb_build_object('id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'frequencia_minima', c.frequencia_minima),
    'ensino', v_ensina, 'gere', public.gere_curso(c.id),
    'professores', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.nome)
      from public.turma_professores tp join public.pessoas p on p.id = tp.pessoa_id where tp.turma_id = t.id), '[]'),
    'inscritos', (select count(*) from public.matriculas m where m.turma_id = t.id and m.status <> 'cancelada'),
    'minha', case when v_minha.id is null then null else jsonb_build_object(
      'id', v_minha.id, 'status', v_minha.status, 'certificado', v_minha.certificado,
      'frequencia', coalesce(v_minha.frequencia, public.frequencia_matricula(t.id, v_eu))) end,
    'aulas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'titulo', a.titulo, 'descricao', a.descricao, 'inicio', a.inicio, 'duracao_min', a.duracao_min,
        'local', coalesce(nullif(a.local, ''), t.local), 'local_proprio', a.local,
        'video_url', case when v_ensina or v_minha.status in ('ativa', 'concluida', 'nao_concluiu') then a.video_url end,
        'tem_video', a.video_url is not null, 'conta', public.aula_conta(a),
        'presente', (select pr.presente from public.presencas pr where pr.aula_id = a.id and pr.pessoa_id = v_eu),
        'presentes', case when v_ensina then (select count(*) from public.presencas pr where pr.aula_id = a.id and pr.presente) end)
        order by a.inicio nulls last, a.criado_em)
      from public.aulas a where a.turma_id = t.id), '[]'),
    'alunos', case when v_ensina then coalesce((select jsonb_agg(jsonb_build_object(
        'matricula_id', m.id, 'pessoa_id', p.id, 'nome', p.nome, 'status', m.status, 'certificado', m.certificado,
        'frequencia', coalesce(m.frequencia, public.frequencia_matricula(t.id, p.id)),
        'presencas', coalesce((select jsonb_object_agg(pr.aula_id, pr.presente) from public.presencas pr
                               join public.aulas a on a.id = pr.aula_id where a.turma_id = t.id and pr.pessoa_id = p.id), '{}'))
        order by p.nome)
      from public.matriculas m join public.pessoas p on p.id = m.pessoa_id
      where m.turma_id = t.id and m.status <> 'cancelada'), '[]') end);
end $$;

-- Pessoas para escolher professor ou matricular (só para quem ensina/gere)
create or replace function public.pessoas_para_curso()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not (public.pode_criar_curso() or exists (select 1 from public.turma_professores where pessoa_id = public.eu())) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'papel', papel) order by nome)
    from public.pessoas where ativo and not coalesce(crianca, false) and nome <> ''), '[]');
end $$;

-- Verificação pública do certificado (pelo código)
create or replace function public.verificar_certificado(p_codigo text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('nome', p.nome, 'curso', c.nome, 'turma', t.nome, 'concluida_em', m.concluida_em,
                            'frequencia', m.frequencia, 'codigo', m.certificado)
  from public.matriculas m join public.pessoas p on p.id = m.pessoa_id
  join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
  where m.certificado = upper(trim(p_codigo)) and m.status = 'concluida'
$$;

-- ---------------------------------------------------------------------
-- Cursos e turmas
-- ---------------------------------------------------------------------
create or replace function public.salvar_curso(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_min uuid := nullif(p_dados ->> 'ministerio_id', '')::uuid;
begin
  if not public.pode_criar_curso() then raise exception 'Só pastores e líderes de ministério criam cursos.' using errcode = '42501'; end if;
  if v_id is not null and not public.gere_curso(v_id) then raise exception 'Você não cuida deste curso.' using errcode = '42501'; end if;
  if not public.tem_papel_minimo('pastor') then
    if v_min is null or not coalesce(public.lidera_grupo(v_min), false) then
      raise exception 'Escolha o ministério que você lidera.' using errcode = '42501';
    end if;
  end if;
  if coalesce(trim(p_dados ->> 'nome'), '') = '' then raise exception 'Dê um nome para o curso.'; end if;
  if v_id is null then
    insert into public.cursos (nome, descricao, proposito, ministerio_id, frequencia_minima)
    values (trim(p_dados ->> 'nome'), nullif(trim(p_dados ->> 'descricao'), ''), coalesce(p_dados ->> 'proposito', 'discipulado')::public.proposito,
            v_min, coalesce((p_dados ->> 'frequencia_minima')::smallint, 75))
    returning id into v_id;
  else
    update public.cursos set nome = trim(p_dados ->> 'nome'), descricao = nullif(trim(p_dados ->> 'descricao'), ''),
      proposito = coalesce(p_dados ->> 'proposito', proposito::text)::public.proposito, ministerio_id = v_min,
      frequencia_minima = coalesce((p_dados ->> 'frequencia_minima')::smallint, frequencia_minima),
      ativo = coalesce((p_dados ->> 'ativo')::boolean, ativo)
    where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.salvar_turma(p_id uuid, p_curso uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_curso uuid; prof uuid;
begin
  v_curso := coalesce((select curso_id from public.turmas where id = p_id), p_curso);
  if not public.gere_curso(v_curso) then raise exception 'Você não cuida deste curso.' using errcode = '42501'; end if;
  if coalesce(trim(p_dados ->> 'nome'), '') = '' then raise exception 'Dê um nome para a turma.'; end if;
  if v_id is null then
    insert into public.turmas (curso_id, nome, inicio, local, vagas, inscricoes_abertas)
    values (v_curso, trim(p_dados ->> 'nome'), nullif(p_dados ->> 'inicio', '')::date, coalesce(trim(p_dados ->> 'local'), ''),
            nullif(p_dados ->> 'vagas', '')::int, coalesce((p_dados ->> 'inscricoes_abertas')::boolean, true))
    returning id into v_id;
  else
    update public.turmas set nome = trim(p_dados ->> 'nome'), inicio = nullif(p_dados ->> 'inicio', '')::date,
      local = coalesce(trim(p_dados ->> 'local'), ''), vagas = nullif(p_dados ->> 'vagas', '')::int,
      inscricoes_abertas = coalesce((p_dados ->> 'inscricoes_abertas')::boolean, inscricoes_abertas)
    where id = v_id;
  end if;
  if p_dados ? 'professores' then
    delete from public.turma_professores where turma_id = v_id
      and not (pessoa_id = any (array(select jsonb_array_elements_text(p_dados -> 'professores'))::uuid[]));
    for prof in select jsonb_array_elements_text(p_dados -> 'professores')::uuid loop
      if not exists (select 1 from public.turma_professores where turma_id = v_id and pessoa_id = prof) then
        insert into public.turma_professores (turma_id, pessoa_id) values (v_id, prof);
        if prof <> public.eu() then
          insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
          select 'Cursos', 'Você é professor(a) da turma ' || t.nome || ' de ' || c.nome || '.', '#/cursos/turma/' || t.id, 'pessoas', array[prof], 'curso', t.id
          from public.turmas t join public.cursos c on c.id = t.curso_id where t.id = v_id;
        end if;
      end if;
    end loop;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Aulas e chamada
-- ---------------------------------------------------------------------
create or replace function public.salvar_aula(p_id uuid, p_turma uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_turma uuid; v_novo boolean := p_id is null; t public.turmas; c public.cursos; v_inicio timestamptz; v_video text;
begin
  v_turma := coalesce((select turma_id from public.aulas where id = p_id), p_turma);
  if not public.ensina_turma(v_turma) then raise exception 'Só quem ensina nesta turma cuida das aulas.' using errcode = '42501'; end if;
  select * into t from public.turmas where id = v_turma;
  if t.status = 'encerrada' then raise exception 'A turma já foi encerrada.'; end if;
  if coalesce(trim(p_dados ->> 'titulo'), '') = '' then raise exception 'Dê um título para a aula.'; end if;
  v_inicio := nullif(p_dados ->> 'inicio', '')::timestamptz;
  v_video := nullif(trim(p_dados ->> 'video_url'), '');
  if v_inicio is null and v_video is null then raise exception 'Informe a data da aula ou o link do vídeo.'; end if;
  if v_video is not null and v_video !~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/' then
    raise exception 'O vídeo precisa ser um link do YouTube.';
  end if;
  if v_novo then
    insert into public.aulas (turma_id, titulo, descricao, inicio, duracao_min, local, video_url)
    values (v_turma, trim(p_dados ->> 'titulo'), nullif(trim(p_dados ->> 'descricao'), ''), v_inicio,
            coalesce((p_dados ->> 'duracao_min')::int, 90), coalesce(trim(p_dados ->> 'local'), ''), v_video)
    returning id into v_id;
  else
    update public.aulas set titulo = trim(p_dados ->> 'titulo'), descricao = nullif(trim(p_dados ->> 'descricao'), ''), inicio = v_inicio,
      duracao_min = coalesce((p_dados ->> 'duracao_min')::int, duracao_min), local = coalesce(trim(p_dados ->> 'local'), ''), video_url = v_video
    where id = v_id;
  end if;
  perform public.sincronizar_evento_aula(v_id);
  if v_novo then
    select * into c from public.cursos where id = t.curso_id;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    select c.nome, 'Nova aula: ' || trim(p_dados ->> 'titulo')
             || case when v_inicio is not null then ' · ' || public.quando_evento(v_inicio) else ' (vídeo)' end,
           '#/cursos/turma/' || t.id, 'pessoas', array_agg(m.pessoa_id), 'curso', v_id
    from public.matriculas m where m.turma_id = t.id and m.status = 'ativa'
    having count(*) > 0;
  end if;
  return v_id;
end $$;

create or replace function public.apagar_aula(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.aulas;
begin
  select * into a from public.aulas where id = p_id;
  if a.id is null then raise exception 'Aula não encontrada.'; end if;
  if not public.ensina_turma(a.turma_id) then raise exception 'Só quem ensina nesta turma cuida das aulas.' using errcode = '42501'; end if;
  delete from public.aulas where id = p_id;
  if a.evento_id is not null then delete from public.eventos where id = a.evento_id; end if;
end $$;

-- Chamada: o professor marca presença ou falta
create or replace function public.marcar_presenca(p_aula uuid, p_pessoa uuid, p_presente boolean)
returns void language plpgsql security definer set search_path = public as $$
declare a public.aulas;
begin
  select * into a from public.aulas where id = p_aula;
  if a.id is null then raise exception 'Aula não encontrada.'; end if;
  if not public.ensina_turma(a.turma_id) then raise exception 'Só quem ensina nesta turma faz a chamada.' using errcode = '42501'; end if;
  if (select status from public.turmas where id = a.turma_id) = 'encerrada' then raise exception 'A turma já foi encerrada.'; end if;
  if not exists (select 1 from public.matriculas where turma_id = a.turma_id and pessoa_id = p_pessoa and status = 'ativa') then
    raise exception 'Esta pessoa não está matriculada na turma.';
  end if;
  insert into public.presencas (aula_id, pessoa_id, presente) values (p_aula, p_pessoa, p_presente)
  on conflict (aula_id, pessoa_id) do update set presente = excluded.presente, marcado_por = public.eu(), marcado_em = now();
end $$;

-- Aula online: a própria pessoa marca que assistiu
create or replace function public.assisti_aula(p_aula uuid, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare a public.aulas; v_eu uuid := public.eu();
begin
  select * into a from public.aulas where id = p_aula;
  if a.id is null or a.video_url is null then raise exception 'Esta aula não tem vídeo.'; end if;
  if not exists (select 1 from public.matriculas where turma_id = a.turma_id and pessoa_id = v_eu and status = 'ativa') then
    raise exception 'Inscreva-se na turma para marcar a aula.' using errcode = '42501';
  end if;
  if p_sim then
    insert into public.presencas (aula_id, pessoa_id, presente) values (p_aula, v_eu, true)
    on conflict (aula_id, pessoa_id) do update set presente = true, marcado_por = v_eu, marcado_em = now();
  else
    delete from public.presencas where aula_id = p_aula and pessoa_id = v_eu and marcado_por = v_eu;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Inscrição e matrícula
-- ---------------------------------------------------------------------
create or replace function public.inscrever_turma(p_turma uuid, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); t public.turmas; v_status text;
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  select * into t from public.turmas where id = p_turma;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  select status into v_status from public.matriculas where turma_id = t.id and pessoa_id = v_eu;
  if not p_sim then
    if v_status <> 'ativa' or v_status is null then raise exception 'Você não está inscrito nesta turma.'; end if;
    update public.matriculas set status = 'cancelada' where turma_id = t.id and pessoa_id = v_eu;
    return;
  end if;
  if v_status in ('ativa', 'concluida') then raise exception 'Você já está nesta turma.'; end if;
  if t.status <> 'andamento' or not t.inscricoes_abertas then raise exception 'As inscrições desta turma estão fechadas.'; end if;
  if t.vagas is not null and (select count(*) from public.matriculas where turma_id = t.id and status = 'ativa') >= t.vagas then
    raise exception 'As vagas desta turma acabaram.';
  end if;
  insert into public.matriculas (turma_id, pessoa_id, inscrito_por) values (t.id, v_eu, v_eu)
  on conflict (turma_id, pessoa_id) do update set status = 'ativa', inscrito_em = now(), inscrito_por = v_eu;
  perform public.funil_curso(v_eu, t.curso_id);
end $$;

-- Professor ou quem cuida do curso matricula alguém (ou tira)
create or replace function public.matricular(p_turma uuid, p_pessoa uuid, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare t public.turmas; c public.cursos;
begin
  select * into t from public.turmas where id = p_turma;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  if not public.ensina_turma(t.id) then raise exception 'Só quem ensina nesta turma matricula.' using errcode = '42501'; end if;
  if t.status = 'encerrada' then raise exception 'A turma já foi encerrada.'; end if;
  if not p_sim then
    update public.matriculas set status = 'cancelada' where turma_id = t.id and pessoa_id = p_pessoa and status = 'ativa';
    return;
  end if;
  insert into public.matriculas (turma_id, pessoa_id) values (t.id, p_pessoa)
  on conflict (turma_id, pessoa_id) do update set status = 'ativa', inscrito_em = now(), inscrito_por = public.eu()
    where matriculas.status in ('cancelada', 'nao_concluiu');
  select * into c from public.cursos where id = t.curso_id;
  if p_pessoa <> public.eu() then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values (c.nome, 'Você foi matriculado(a) na turma ' || t.nome || '.', '#/cursos/turma/' || t.id, 'pessoas', array[p_pessoa], 'curso', t.id);
  end if;
  perform public.funil_curso(p_pessoa, t.curso_id);
end $$;

-- Conclui uma matrícula (certificado + Trilho) ou desfaz
create or replace function public.concluir_matricula_interno(p_matricula uuid, p_sim boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matriculas; t public.turmas; c public.cursos;
begin
  select * into m from public.matriculas where id = p_matricula;
  select * into t from public.turmas where id = m.turma_id;
  select * into c from public.cursos where id = t.curso_id;
  if p_sim then
    update public.matriculas set status = 'concluida', concluida_em = coalesce(concluida_em, now()),
      frequencia = public.frequencia_matricula(t.id, m.pessoa_id), certificado = coalesce(certificado, public.novo_codigo_certificado())
    where id = m.id;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Curso concluído! 🎓', 'Parabéns! Você concluiu ' || c.nome || '. O certificado está em Crescer → Cursos.',
            '#/cursos/turma/' || t.id, 'pessoas', array[m.pessoa_id], 'curso', m.id);
    perform public.avaliar_trilho(m.pessoa_id);
  else
    update public.matriculas set status = 'nao_concluiu', concluida_em = null,
      frequencia = public.frequencia_matricula(t.id, m.pessoa_id), certificado = null
    where id = m.id;
  end if;
end $$;

-- Encerra a turma: conclui quem atingiu a frequência mínima
create or replace function public.encerrar_turma(p_turma uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.turmas; c public.cursos; m record; v_ok int := 0; v_nao int := 0; f int;
begin
  select * into t from public.turmas where id = p_turma;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  if not public.ensina_turma(t.id) then raise exception 'Só quem ensina nesta turma encerra.' using errcode = '42501'; end if;
  if t.status = 'encerrada' then raise exception 'A turma já foi encerrada.'; end if;
  select * into c from public.cursos where id = t.curso_id;
  if not exists (select 1 from public.aulas a where a.turma_id = t.id and public.aula_conta(a)) then
    raise exception 'A turma ainda não teve aulas.';
  end if;
  for m in select * from public.matriculas where turma_id = t.id and status = 'ativa' loop
    f := coalesce(public.frequencia_matricula(t.id, m.pessoa_id), 0);
    perform public.concluir_matricula_interno(m.id, f >= c.frequencia_minima);
    if f >= c.frequencia_minima then v_ok := v_ok + 1; else v_nao := v_nao + 1; end if;
  end loop;
  update public.turmas set status = 'encerrada', encerrada_em = now(), inscricoes_abertas = false where id = t.id;
  perform public.registrar_auditoria('turma_encerrada', 'turmas', t.id::text, jsonb_build_object('concluiram', v_ok, 'nao', v_nao)::text);
  return jsonb_build_object('concluiram', v_ok, 'nao_concluiram', v_nao);
end $$;

-- Depois de encerrar: o professor pode concluir ou desfazer alguém (casos especiais)
create or replace function public.concluir_matricula(p_matricula uuid, p_sim boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matriculas;
begin
  select * into m from public.matriculas where id = p_matricula;
  if m.id is null then raise exception 'Matrícula não encontrada.'; end if;
  if not public.ensina_turma(m.turma_id) then raise exception 'Só quem ensina nesta turma.' using errcode = '42501'; end if;
  if m.status = 'cancelada' then raise exception 'Esta matrícula foi cancelada.'; end if;
  perform public.concluir_matricula_interno(m.id, p_sim);
  perform public.registrar_auditoria(case when p_sim then 'matricula_concluida' else 'matricula_nao_concluida' end, 'matriculas', m.pessoa_id::text, null);
end $$;

-- Dados do certificado para imprimir (a própria pessoa ou quem ensina)
create or replace function public.certificado(p_turma uuid, p_pessoa uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p uuid := coalesce(p_pessoa, public.eu()); r jsonb;
begin
  if p <> public.eu() and not public.ensina_turma(p_turma) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select jsonb_build_object('nome', pe.nome, 'curso', c.nome, 'descricao', c.descricao, 'turma', t.nome, 'inicio', t.inicio,
           'concluida_em', m.concluida_em, 'frequencia', m.frequencia, 'codigo', m.certificado,
           'professores', (select string_agg(x.nome, ', ' order by x.nome) from public.turma_professores tp
                           join public.pessoas x on x.id = tp.pessoa_id where tp.turma_id = t.id))
  into r
  from public.matriculas m join public.pessoas pe on pe.id = m.pessoa_id
  join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
  where m.turma_id = p_turma and m.pessoa_id = p and m.status = 'concluida';
  if r is null then raise exception 'Certificado não encontrado.'; end if;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Trilho: os passos do tipo curso mostram e guardam o curso ligado
-- ---------------------------------------------------------------------
create or replace function public.meu_trilho(p_pessoa uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p uuid := coalesce(p_pessoa, public.eu()); atual uuid; v_pessoa jsonb;
begin
  if p is null then raise exception 'Entre no app para ver o Trilho.' using errcode = '42501'; end if;
  if not public.ve_trilho(p) then raise exception 'Você não pode ver o Trilho desta pessoa.' using errcode = '42501'; end if;
  perform public.avaliar_trilho(p);
  atual := public.etapa_atual_trilho(p);
  select jsonb_build_object('id', id, 'nome', nome, 'papel', papel, 'eu', id = public.eu()) into v_pessoa from public.pessoas where id = p;
  return jsonb_build_object(
    'pessoa', v_pessoa,
    'pode_aprovar', p <> public.eu() and public.pode_aprovar_trilho(),
    'etapas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'ordem', e.ordem, 'nome', e.nome, 'descricao', e.descricao, 'cor', e.cor, 'libera', e.libera,
        'pode_aprovar', p <> public.eu() and public.pode_aprovar_trilho(e.id),
        'status', case when ap.status = 'aprovada' then 'concluida' when ap.status = 'pendente' then 'aguardando'
                       when e.id = atual then 'atual' else 'proxima' end,
        'concluida_em', case when ap.status = 'aprovada' then ap.decidido_em end,
        'aprovado_por', case when ap.status = 'aprovada' then (select nome from public.pessoas where id = ap.decidido_por) end,
        'comentario', case when ap.status = 'aprovada' then ap.comentario
                           else (select r.comentario from public.trilho_aprovacoes r where r.pessoa_id = p and r.etapa_id = e.id
                                 and r.status = 'recusada' order by r.decidido_em desc limit 1) end,
        'aprovacao_id', case when ap.status = 'pendente' then ap.id end,
        'requisitos', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.id, 'nome', r.nome, 'descricao', r.descricao, 'tipo', r.tipo, 'parametro', r.parametro,
            'obrigatorio', r.obrigatorio, 'curso_id', r.curso_id, 'automatico', public.requisito_automatico(r.tipo),
            'estado', public.estado_requisito(p, r.id), 'data', pr.data,
            'confirmado_por', (select nome from public.pessoas where id = pr.confirmado_por)) order by r.ordem)
          from public.trilho_requisitos r
          left join public.pessoa_requisitos pr on pr.requisito_id = r.id and pr.pessoa_id = p
          where r.etapa_id = e.id and r.ativo), '[]')
      ) order by e.ordem)
      from public.trilho_etapas e
      left join lateral (select a.* from public.trilho_aprovacoes a where a.pessoa_id = p and a.etapa_id = e.id
                         and a.status in ('aprovada', 'pendente') order by a.status = 'aprovada' desc limit 1) ap on true
      where e.ativo), '[]'));
end $$;

create or replace function public.trilho_config()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('trilho', 'gerir') then raise exception 'Só o ADM edita o Trilho.' using errcode = '42501'; end if;
  return jsonb_build_object('config', public.config_trilho(),
    'cursos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome) order by nome) from public.cursos where ativo), '[]'),
    'etapas', coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'ordem', e.ordem, 'nome', e.nome, 'descricao', e.descricao, 'cor', e.cor,
      'libera', e.libera, 'aprovadores', e.aprovadores,
      'requisitos', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.nome, 'descricao', r.descricao, 'tipo', r.tipo,
                     'parametro', r.parametro, 'obrigatorio', r.obrigatorio, 'curso_id', r.curso_id) order by r.ordem)
                    from public.trilho_requisitos r where r.etapa_id = e.id and r.ativo), '[]')) order by e.ordem)
    from public.trilho_etapas e where e.ativo), '[]'));
end $$;

create or replace function public.salvar_trilho(p_etapas jsonb, p_config jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare et jsonb; rq jsonb; v_id uuid; v_req uuid; i int := 0; j int; etapas_vivas uuid[] := '{}'; reqs_vivos uuid[];
begin
  if not public.tem_permissao('trilho', 'gerir') then raise exception 'Só o ADM edita o Trilho.' using errcode = '42501'; end if;
  if jsonb_typeof(p_etapas) <> 'array' or jsonb_array_length(p_etapas) = 0 then raise exception 'O Trilho precisa de pelo menos uma etapa.'; end if;
  for et in select * from jsonb_array_elements(p_etapas) loop
    i := i + 1;
    if coalesce(trim(et ->> 'nome'), '') = '' then raise exception 'Dê um nome para a etapa %.', i; end if;
    v_id := nullif(et ->> 'id', '')::uuid;
    if v_id is not null and exists (select 1 from public.trilho_etapas where id = v_id) then
      update public.trilho_etapas set ordem = i, nome = trim(et ->> 'nome'), descricao = nullif(trim(et ->> 'descricao'), ''),
        cor = nullif(et ->> 'cor', ''), ativo = true,
        libera = coalesce(array(select jsonb_array_elements_text(et -> 'libera')), '{}'),
        aprovadores = coalesce(array(select jsonb_array_elements_text(et -> 'aprovadores')), '{pastores,lideres_raizes}')
      where id = v_id;
    else
      insert into public.trilho_etapas (ordem, nome, descricao, cor, libera, aprovadores)
      values (i, trim(et ->> 'nome'), nullif(trim(et ->> 'descricao'), ''), nullif(et ->> 'cor', ''),
              coalesce(array(select jsonb_array_elements_text(et -> 'libera')), '{}'),
              coalesce(array(select jsonb_array_elements_text(et -> 'aprovadores')), '{pastores,lideres_raizes}'))
      returning id into v_id;
    end if;
    if (select cardinality(aprovadores) from public.trilho_etapas where id = v_id) = 0 then
      raise exception 'Escolha quem aprova a etapa "%".', trim(et ->> 'nome');
    end if;
    etapas_vivas := etapas_vivas || v_id;
    reqs_vivos := '{}'; j := 0;
    for rq in select * from jsonb_array_elements(coalesce(et -> 'requisitos', '[]')) loop
      j := j + 1;
      if coalesce(trim(rq ->> 'nome'), '') = '' then raise exception 'Dê um nome para o requisito % da etapa "%".', j, trim(et ->> 'nome'); end if;
      v_req := nullif(rq ->> 'id', '')::uuid;
      if v_req is not null and exists (select 1 from public.trilho_requisitos where id = v_req and etapa_id = v_id) then
        update public.trilho_requisitos set ordem = j, nome = trim(rq ->> 'nome'), descricao = nullif(trim(rq ->> 'descricao'), ''),
          tipo = coalesce(rq ->> 'tipo', 'outro'), parametro = nullif(rq ->> 'parametro', '')::int,
          obrigatorio = coalesce((rq ->> 'obrigatorio')::boolean, true), ativo = true,
          curso_id = case when coalesce(rq ->> 'tipo', 'outro') = 'curso' then nullif(rq ->> 'curso_id', '')::uuid end
        where id = v_req;
      else
        insert into public.trilho_requisitos (etapa_id, ordem, nome, descricao, tipo, parametro, obrigatorio, curso_id)
        values (v_id, j, trim(rq ->> 'nome'), nullif(trim(rq ->> 'descricao'), ''), coalesce(rq ->> 'tipo', 'outro'),
                nullif(rq ->> 'parametro', '')::int, coalesce((rq ->> 'obrigatorio')::boolean, true),
                case when coalesce(rq ->> 'tipo', 'outro') = 'curso' then nullif(rq ->> 'curso_id', '')::uuid end)
        returning id into v_req;
      end if;
      reqs_vivos := reqs_vivos || v_req;
    end loop;
    update public.trilho_requisitos set ativo = false where etapa_id = v_id and not (id = any (reqs_vivos));
  end loop;
  update public.trilho_etapas set ativo = false where not (id = any (etapas_vivas));
  if p_config is not null then
    update public.configuracoes set valor = jsonb_build_object(
      'exigir_servir', coalesce((p_config ->> 'exigir_servir')::boolean, false),
      'exigir_discipular', coalesce((p_config ->> 'exigir_discipular')::boolean, false))
    where chave = 'trilho';
  end if;
  perform public.registrar_auditoria('trilho_editado', 'trilho_etapas', null::text, jsonb_build_object('etapas', jsonb_array_length(p_etapas))::text);
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke all on public.cursos, public.turmas, public.turma_professores, public.aulas, public.matriculas, public.presencas from anon, authenticated;
revoke execute on function
  public.pode_criar_curso(), public.gere_curso(uuid), public.ensina_turma(uuid), public.aula_conta(public.aulas),
  public.frequencia_matricula(uuid, uuid), public.novo_codigo_certificado(), public.funil_curso(uuid, uuid),
  public.sincronizar_evento_aula(uuid), public.concluir_matricula_interno(uuid, boolean),
  public.cursos_lista(), public.turma_detalhe(uuid), public.pessoas_para_curso(), public.verificar_certificado(text),
  public.salvar_curso(uuid, jsonb), public.salvar_turma(uuid, uuid, jsonb), public.salvar_aula(uuid, uuid, jsonb), public.apagar_aula(uuid),
  public.marcar_presenca(uuid, uuid, boolean), public.assisti_aula(uuid, boolean), public.inscrever_turma(uuid, boolean),
  public.matricular(uuid, uuid, boolean), public.encerrar_turma(uuid), public.concluir_matricula(uuid, boolean), public.certificado(uuid, uuid)
  from public, anon;
revoke execute on function public.funil_curso(uuid, uuid), public.sincronizar_evento_aula(uuid), public.concluir_matricula_interno(uuid, boolean),
  public.novo_codigo_certificado() from authenticated;
grant execute on function
  public.cursos_lista(), public.turma_detalhe(uuid), public.pessoas_para_curso(), public.verificar_certificado(text),
  public.salvar_curso(uuid, jsonb), public.salvar_turma(uuid, uuid, jsonb), public.salvar_aula(uuid, uuid, jsonb), public.apagar_aula(uuid),
  public.marcar_presenca(uuid, uuid, boolean), public.assisti_aula(uuid, boolean), public.inscrever_turma(uuid, boolean),
  public.matricular(uuid, uuid, boolean), public.encerrar_turma(uuid), public.concluir_matricula(uuid, boolean), public.certificado(uuid, uuid)
  to authenticated;
-- A verificação do certificado é pública (quem recebe o PDF confere pelo código)
grant execute on function public.verificar_certificado(text) to anon;
