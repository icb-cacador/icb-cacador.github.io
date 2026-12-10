-- =====================================================================
-- Fase 2 · Etapa 7 — Questionários, notas e boletim dos Cursos
-- Questionários pertencem ao curso e valem para todas as turmas. Perguntas de
-- múltipla escolha (corrigidas na hora) e abertas (o professor corrige).
-- Até 3 tentativas, vale a maior nota. Nota mínima opcional por curso: se
-- houver, o certificado exige frequência E nota.
-- =====================================================================

alter table public.cursos add column nota_minima smallint check (nota_minima is null or nota_minima between 1 and 100);
alter table public.matriculas add column nota smallint;

create table public.questionarios (
  id         uuid primary key default gen_random_uuid(),
  curso_id   uuid not null references public.cursos (id) on delete cascade,
  titulo     text not null check (length(trim(titulo)) between 1 and 120),
  instrucoes text check (instrucoes is null or length(instrucoes) <= 1000),
  apos_aula  smallint check (apos_aula is null or apos_aula between 1 and 100),  -- abre depois da N-ésima aula; nulo = desde o início
  ordem      int not null default 0,
  ativo      boolean not null default true,
  criado_por uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em  timestamptz not null default now()
);
create index questionarios_curso_idx on public.questionarios (curso_id, ordem);

create table public.questoes (
  id              uuid primary key default gen_random_uuid(),
  questionario_id uuid not null references public.questionarios (id) on delete cascade,
  ordem           int not null default 0,
  tipo            text not null check (tipo in ('escolha', 'aberta')),
  enunciado       text not null check (length(trim(enunciado)) between 1 and 1000),
  opcoes          jsonb,       -- escolha: lista de textos
  correta         smallint,    -- escolha: posição da opção certa (0, 1, …)
  pontos          smallint not null default 1 check (pontos between 1 and 10),
  check (tipo = 'aberta' or (jsonb_typeof(opcoes) = 'array' and jsonb_array_length(opcoes) between 2 and 6
                             and correta between 0 and jsonb_array_length(opcoes) - 1))
);
create index questoes_questionario_idx on public.questoes (questionario_id, ordem);

create table public.tentativas (
  id              uuid primary key default gen_random_uuid(),
  questionario_id uuid not null references public.questionarios (id) on delete cascade,
  matricula_id    uuid not null references public.matriculas (id) on delete cascade,
  numero          smallint not null check (numero between 1 and 3),
  respostas       jsonb not null default '{}',   -- {questao_id: posição | texto}
  correcoes       jsonb not null default '{}',   -- abertas: {questao_id: pontos}
  nota            smallint,                      -- 0–100; nulo enquanto aguarda correção
  status          text not null check (status in ('aguardando', 'corrigida')),
  enviada_em      timestamptz not null default now(),
  corrigida_por   uuid references public.pessoas (id) on delete set null,
  corrigida_em    timestamptz,
  unique (questionario_id, matricula_id, numero)
);
create index tentativas_matricula_idx on public.tentativas (matricula_id);

alter table public.questionarios enable row level security;
alter table public.questoes enable row level security;
alter table public.tentativas enable row level security;
revoke all on public.questionarios, public.questoes, public.tentativas from anon, authenticated;

-- ---------------------------------------------------------------------
-- Regras auxiliares
-- ---------------------------------------------------------------------
-- Quem monta os questionários: quem cuida do curso ou ensina em alguma turma dele
create or replace function public.edita_questionarios(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.gere_curso(c) or exists (
    select 1 from public.turma_professores tp join public.turmas t on t.id = tp.turma_id
     where t.curso_id = c and tp.pessoa_id = public.eu())
$$;

-- O questionário já abriu nesta turma?
create or replace function public.questionario_aberto(q public.questionarios, p_turma uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select q.ativo and (q.apos_aula is null or (
    select count(*) from public.aulas a where a.turma_id = p_turma and public.aula_conta(a)) >= q.apos_aula)
$$;

-- Nota de uma tentativa (nula se ainda há aberta sem correção)
create or replace function public.nota_tentativa(p_questionario uuid, p_respostas jsonb, p_correcoes jsonb)
returns smallint language sql stable security definer set search_path = public as $$
  with q as (
    select x.id, x.tipo, x.pontos,
           case when x.tipo = 'escolha' then
                  case when (p_respostas ->> x.id::text) ~ '^\d+$' and (p_respostas ->> x.id::text)::int = x.correta
                       then x.pontos else 0 end
                when p_correcoes ? x.id::text then least(x.pontos, greatest(0, (p_correcoes ->> x.id::text)::numeric))
                else null end as feitos
      from public.questoes x where x.questionario_id = p_questionario)
  select case when sum(pontos) = 0 or bool_or(feitos is null) then null
              else round(100.0 * sum(feitos) / sum(pontos))::smallint end
    from q
$$;

-- Nota final da matrícula: média da melhor nota de cada questionário ativo e já liberado na turma
-- (sem resposta = 0; os que ainda não abriram não contam).
-- Nula se o curso não tem questionários.
create or replace function public.nota_matricula(p_matricula uuid)
returns smallint language sql stable security definer set search_path = public as $$
  select case when count(*) = 0 then null else round(avg(coalesce(melhor, 0)))::smallint end
    from (select (select max(t.nota) from public.tentativas t where t.questionario_id = q.id and t.matricula_id = m.id) as melhor
            from public.matriculas m join public.turmas tu on tu.id = m.turma_id
            join public.questionarios q on q.curso_id = tu.curso_id and q.ativo
           where m.id = p_matricula and public.questionario_aberto(q, m.turma_id)) x
$$;

-- ---------------------------------------------------------------------
-- Montar (professor / quem cuida do curso)
-- ---------------------------------------------------------------------
create or replace function public.questionarios_curso(p_curso uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.cursos;
begin
  select * into c from public.cursos where id = p_curso;
  if c.id is null then raise exception 'Curso não encontrado.'; end if;
  if not public.edita_questionarios(c.id) then
    raise exception 'Só quem ensina ou cuida do curso monta os questionários.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'curso', jsonb_build_object('id', c.id, 'nome', c.nome, 'nota_minima', c.nota_minima, 'frequencia_minima', c.frequencia_minima),
    'gere', public.gere_curso(c.id),
    'questionarios', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'titulo', q.titulo, 'instrucoes', q.instrucoes, 'apos_aula', q.apos_aula, 'ativo', q.ativo,
        'tem_respostas', exists (select 1 from public.tentativas t where t.questionario_id = q.id),
        'questoes', coalesce((select jsonb_agg(jsonb_build_object(
            'id', x.id, 'tipo', x.tipo, 'enunciado', x.enunciado, 'opcoes', x.opcoes, 'correta', x.correta, 'pontos', x.pontos)
            order by x.ordem) from public.questoes x where x.questionario_id = q.id), '[]'))
        order by q.ordem, q.criado_em) from public.questionarios q where q.curso_id = c.id), '[]'));
end $$;

create or replace function public.salvar_questionario(p_id uuid, p_curso uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_curso uuid; v_respostas boolean := false; x jsonb; i int := 0; v_tipo text; v_opcoes jsonb;
begin
  v_curso := coalesce((select curso_id from public.questionarios where id = p_id), p_curso);
  if v_curso is null then raise exception 'Curso não encontrado.'; end if;
  if not public.edita_questionarios(v_curso) then
    raise exception 'Só quem ensina ou cuida do curso monta os questionários.' using errcode = '42501';
  end if;
  if coalesce(trim(p_dados ->> 'titulo'), '') = '' then raise exception 'Dê um título para o questionário.'; end if;

  if v_id is null then
    insert into public.questionarios (curso_id, titulo, instrucoes, apos_aula, ordem)
    values (v_curso, trim(p_dados ->> 'titulo'), nullif(trim(p_dados ->> 'instrucoes'), ''),
            nullif(p_dados ->> 'apos_aula', '')::smallint,
            coalesce((select max(ordem) + 1 from public.questionarios where curso_id = v_curso), 0))
    returning id into v_id;
  else
    v_respostas := exists (select 1 from public.tentativas where questionario_id = v_id);
    update public.questionarios set titulo = trim(p_dados ->> 'titulo'), instrucoes = nullif(trim(p_dados ->> 'instrucoes'), ''),
      apos_aula = nullif(p_dados ->> 'apos_aula', '')::smallint, ativo = coalesce((p_dados ->> 'ativo')::boolean, ativo)
    where id = v_id;
  end if;

  -- Com respostas, as perguntas ficam como estão (mudar mudaria notas já dadas)
  if p_dados ? 'questoes' and not v_respostas then
    if jsonb_array_length(coalesce(p_dados -> 'questoes', '[]')) = 0 then raise exception 'Coloque pelo menos uma pergunta.'; end if;
    if jsonb_array_length(p_dados -> 'questoes') > 50 then raise exception 'Use no máximo 50 perguntas por questionário.'; end if;
    delete from public.questoes where questionario_id = v_id;
    for x in select * from jsonb_array_elements(p_dados -> 'questoes') loop
      i := i + 1;
      v_tipo := coalesce(x ->> 'tipo', 'escolha');
      if coalesce(trim(x ->> 'enunciado'), '') = '' then raise exception 'A pergunta % está sem texto.', i; end if;
      if v_tipo = 'escolha' then
        select coalesce(jsonb_agg(to_jsonb(trim(o))), '[]') into v_opcoes
          from jsonb_array_elements_text(coalesce(x -> 'opcoes', '[]')) o where trim(o) <> '';
        if jsonb_array_length(v_opcoes) < 2 then raise exception 'A pergunta % precisa de pelo menos 2 opções.', i; end if;
        if jsonb_array_length(v_opcoes) > 6 then raise exception 'A pergunta % pode ter no máximo 6 opções.', i; end if;
        if (x ->> 'correta') is null or (x ->> 'correta')::int not between 0 and jsonb_array_length(v_opcoes) - 1 then
          raise exception 'Marque a opção certa da pergunta %.', i;
        end if;
      else
        v_opcoes := null;
      end if;
      insert into public.questoes (questionario_id, ordem, tipo, enunciado, opcoes, correta, pontos)
      values (v_id, i, v_tipo, trim(x ->> 'enunciado'), v_opcoes,
              case when v_tipo = 'escolha' then (x ->> 'correta')::smallint end,
              least(10, greatest(1, coalesce((x ->> 'pontos')::smallint, 1))));
    end loop;
  end if;
  return v_id;
end $$;

create or replace function public.apagar_questionario(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_curso uuid := (select curso_id from public.questionarios where id = p_id);
begin
  if v_curso is null then raise exception 'Questionário não encontrado.'; end if;
  if not public.edita_questionarios(v_curso) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  if exists (select 1 from public.tentativas where questionario_id = p_id) then
    raise exception 'Este questionário já tem respostas. Desative em vez de apagar.';
  end if;
  delete from public.questionarios where id = p_id;
end $$;

create or replace function public.salvar_nota_minima(p_curso uuid, p_nota smallint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gere_curso(p_curso) then
    raise exception 'Só quem cuida do curso define a nota mínima.' using errcode = '42501';
  end if;
  if p_nota is not null and p_nota not between 1 and 100 then raise exception 'A nota mínima vai de 1 a 100.'; end if;
  update public.cursos set nota_minima = p_nota where id = p_curso;
end $$;

-- ---------------------------------------------------------------------
-- Responder (aluno)
-- ---------------------------------------------------------------------
create or replace function public.abrir_questionario(p_questionario uuid, p_turma uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q public.questionarios; tu public.turmas; m public.matriculas; v_usadas int; v_melhor smallint; v_gabarito boolean; v_aguardando boolean;
begin
  select * into q from public.questionarios where id = p_questionario;
  select * into tu from public.turmas where id = p_turma;
  if q.id is null or tu.id is null or tu.curso_id <> q.curso_id then raise exception 'Questionário não encontrado.'; end if;
  select * into m from public.matriculas where turma_id = tu.id and pessoa_id = public.eu() and status <> 'cancelada';
  if m.id is null then raise exception 'Só quem está na turma responde.' using errcode = '42501'; end if;
  if not public.questionario_aberto(q, tu.id) then raise exception 'Este questionário ainda não abriu.'; end if;
  select count(*), max(nota), bool_or(status = 'aguardando') into v_usadas, v_melhor, v_aguardando
    from public.tentativas where questionario_id = q.id and matricula_id = m.id;
  -- O gabarito aparece depois da última tentativa, com nota 100 ou com a turma encerrada
  v_gabarito := v_usadas >= 3 or v_melhor = 100 or tu.status = 'encerrada';
  return jsonb_build_object(
    'id', q.id, 'titulo', q.titulo, 'instrucoes', q.instrucoes,
    'pode_responder', m.status = 'ativa' and tu.status = 'andamento' and v_usadas < 3 and coalesce(v_melhor, 0) < 100 and not coalesce(v_aguardando, false),
    'aguardando', coalesce(v_aguardando, false),
    'restam', greatest(0, 3 - v_usadas), 'melhor', v_melhor,
    'questoes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'tipo', x.tipo, 'enunciado', x.enunciado, 'opcoes', x.opcoes, 'pontos', x.pontos,
        'correta', case when v_gabarito then x.correta end) order by x.ordem)
      from public.questoes x where x.questionario_id = q.id), '[]'),
    'tentativas', coalesce((select jsonb_agg(jsonb_build_object(
        'numero', t.numero, 'nota', t.nota, 'status', t.status, 'enviada_em', t.enviada_em, 'respostas', t.respostas,
        'resultado', (select jsonb_object_agg(x.id, case
              when x.tipo = 'escolha' then to_jsonb((t.respostas ->> x.id::text) ~ '^\d+$' and (t.respostas ->> x.id::text)::int = x.correta)
              else coalesce(t.correcoes -> x.id::text, 'null'::jsonb) end)
            from public.questoes x where x.questionario_id = q.id)) order by t.numero)
      from public.tentativas t where t.questionario_id = q.id and t.matricula_id = m.id), '[]'));
end $$;

create or replace function public.enviar_respostas(p_questionario uuid, p_turma uuid, p_respostas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.questionarios; tu public.turmas; m public.matriculas; v_num int; v_nota smallint; v_abertas boolean;
        v_resp jsonb := '{}'; x record; v_id uuid; v_falta int := 0;
begin
  select * into q from public.questionarios where id = p_questionario;
  select * into tu from public.turmas where id = p_turma;
  if q.id is null or tu.id is null or tu.curso_id <> q.curso_id then raise exception 'Questionário não encontrado.'; end if;
  select * into m from public.matriculas where turma_id = tu.id and pessoa_id = public.eu() and status = 'ativa';
  if m.id is null then raise exception 'Só quem está cursando a turma responde.' using errcode = '42501'; end if;
  if tu.status <> 'andamento' then raise exception 'A turma já foi encerrada.'; end if;
  if not public.questionario_aberto(q, tu.id) then raise exception 'Este questionário ainda não abriu.'; end if;
  if exists (select 1 from public.tentativas where questionario_id = q.id and matricula_id = m.id and nota = 100) then
    raise exception 'Você já tirou nota máxima neste questionário.';
  end if;
  if exists (select 1 from public.tentativas where questionario_id = q.id and matricula_id = m.id and status = 'aguardando') then
    raise exception 'Aguarde o professor corrigir a tentativa anterior.';
  end if;
  select count(*) + 1 into v_num from public.tentativas where questionario_id = q.id and matricula_id = m.id;
  if v_num > 3 then raise exception 'Você já usou as 3 tentativas.'; end if;

  -- Guarda só respostas válidas das perguntas deste questionário
  for x in select * from public.questoes where questionario_id = q.id order by ordem loop
    if x.tipo = 'escolha' then
      if (p_respostas ->> x.id::text) ~ '^\d+$' and (p_respostas ->> x.id::text)::int < jsonb_array_length(x.opcoes) then
        v_resp := v_resp || jsonb_build_object(x.id::text, (p_respostas ->> x.id::text)::int);
      else v_falta := v_falta + 1; end if;
    else
      if length(trim(coalesce(p_respostas ->> x.id::text, ''))) between 1 and 4000 then
        v_resp := v_resp || jsonb_build_object(x.id::text, trim(p_respostas ->> x.id::text));
      else v_falta := v_falta + 1; end if;
    end if;
  end loop;
  if v_falta > 0 then
    raise exception 'Responda todas as perguntas antes de enviar.';
  end if;

  v_abertas := exists (select 1 from public.questoes where questionario_id = q.id and tipo = 'aberta');
  v_nota := case when v_abertas then null else public.nota_tentativa(q.id, v_resp, '{}') end;
  insert into public.tentativas (questionario_id, matricula_id, numero, respostas, nota, status)
  values (q.id, m.id, v_num, v_resp, v_nota, case when v_abertas then 'aguardando' else 'corrigida' end)
  returning id into v_id;

  if v_abertas then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    select 'Respostas para corrigir', (select nome from public.pessoas where id = m.pessoa_id) || ' respondeu "' || q.titulo || '".',
           '#/cursos/turma/' || tu.id, 'pessoas', array_agg(tp.pessoa_id), 'curso', v_id
      from public.turma_professores tp where tp.turma_id = tu.id having count(*) > 0;
  end if;
  return jsonb_build_object('numero', v_num, 'nota', v_nota, 'aguardando', v_abertas);
end $$;

-- ---------------------------------------------------------------------
-- Corrigir (professor)
-- ---------------------------------------------------------------------
create or replace function public.respostas_questionario(p_questionario uuid, p_turma uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q public.questionarios; tu public.turmas;
begin
  select * into q from public.questionarios where id = p_questionario;
  select * into tu from public.turmas where id = p_turma;
  if q.id is null or tu.id is null or tu.curso_id <> q.curso_id then raise exception 'Questionário não encontrado.'; end if;
  if not public.ensina_turma(tu.id) then raise exception 'Só quem ensina nesta turma vê as respostas.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'id', q.id, 'titulo', q.titulo,
    'questoes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'enunciado', x.enunciado,
        'opcoes', x.opcoes, 'correta', x.correta, 'pontos', x.pontos) order by x.ordem)
      from public.questoes x where x.questionario_id = q.id), '[]'),
    'tentativas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'nome', p.nome, 'numero', t.numero, 'nota', t.nota, 'status', t.status, 'enviada_em', t.enviada_em,
        'respostas', t.respostas, 'correcoes', t.correcoes)
        order by t.status = 'aguardando' desc, p.nome, t.numero)
      from public.tentativas t join public.matriculas m on m.id = t.matricula_id join public.pessoas p on p.id = m.pessoa_id
      where t.questionario_id = q.id and m.turma_id = tu.id), '[]'));
end $$;

create or replace function public.corrigir_tentativa(p_tentativa uuid, p_pontos jsonb)
returns smallint language plpgsql security definer set search_path = public as $$
declare t public.tentativas; m public.matriculas; q public.questionarios; v_corr jsonb := '{}'; x record; v_nota smallint; v_p numeric;
begin
  select * into t from public.tentativas where id = p_tentativa;
  if t.id is null then raise exception 'Resposta não encontrada.'; end if;
  select * into m from public.matriculas where id = t.matricula_id;
  select * into q from public.questionarios where id = t.questionario_id;
  if not public.ensina_turma(m.turma_id) then raise exception 'Só quem ensina nesta turma corrige.' using errcode = '42501'; end if;
  for x in select * from public.questoes where questionario_id = q.id and tipo = 'aberta' loop
    v_p := nullif(p_pontos ->> x.id::text, '')::numeric;
    if v_p is null then raise exception 'Dê os pontos de todas as perguntas abertas.'; end if;
    if v_p < 0 or v_p > x.pontos then raise exception 'Os pontos de uma pergunta vão de 0 a %.', x.pontos; end if;
    v_corr := v_corr || jsonb_build_object(x.id::text, v_p);
  end loop;
  v_nota := public.nota_tentativa(q.id, t.respostas, v_corr);
  update public.tentativas set correcoes = v_corr, nota = v_nota, status = 'corrigida',
         corrigida_por = public.eu(), corrigida_em = now()
   where id = t.id;
  if t.status = 'aguardando' then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Questionário corrigido', '"' || q.titulo || '": sua nota foi ' || v_nota || '.',
            '#/cursos/turma/' || m.turma_id, 'pessoas', array[m.pessoa_id], 'curso', t.id);
  end if;
  return v_nota;
end $$;

-- ---------------------------------------------------------------------
-- Questionários e boletim da turma (aluno vê o seu; quem ensina vê todos)
-- ---------------------------------------------------------------------
create or replace function public.questionarios_turma(p_turma uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tu public.turmas; c public.cursos; v_ensina boolean; m public.matriculas;
begin
  select * into tu from public.turmas where id = p_turma;
  if tu.id is null then raise exception 'Turma não encontrada.'; end if;
  select * into c from public.cursos where id = tu.curso_id;
  v_ensina := public.ensina_turma(tu.id);
  select * into m from public.matriculas where turma_id = tu.id and pessoa_id = public.eu() and status <> 'cancelada';
  if not v_ensina and m.id is null then return null; end if;
  return jsonb_build_object(
    'nota_minima', c.nota_minima, 'frequencia_minima', c.frequencia_minima,
    'edita', public.edita_questionarios(c.id), 'ensino', v_ensina,
    'questionarios', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'titulo', q.titulo, 'apos_aula', q.apos_aula, 'aberto', public.questionario_aberto(q, tu.id),
        'perguntas', (select count(*) from public.questoes x where x.questionario_id = q.id),
        'minhas', case when m.id is not null then (select count(*) from public.tentativas t where t.questionario_id = q.id and t.matricula_id = m.id) end,
        'minha_nota', case when m.id is not null then (select max(t.nota) from public.tentativas t where t.questionario_id = q.id and t.matricula_id = m.id) end,
        'aguardando', case when m.id is not null then exists (select 1 from public.tentativas t where t.questionario_id = q.id
                                                               and t.matricula_id = m.id and t.status = 'aguardando') end,
        'respostas', case when v_ensina then (select count(distinct t.matricula_id) from public.tentativas t
                                               join public.matriculas mm on mm.id = t.matricula_id where t.questionario_id = q.id and mm.turma_id = tu.id) end,
        'para_corrigir', case when v_ensina then (select count(*) from public.tentativas t join public.matriculas mm on mm.id = t.matricula_id
                                                   where t.questionario_id = q.id and mm.turma_id = tu.id and t.status = 'aguardando') end)
        order by q.ordem, q.criado_em)
      from public.questionarios q where q.curso_id = c.id and q.ativo), '[]'),
    'meu_boletim', case when m.id is not null then jsonb_build_object(
        'frequencia', coalesce(m.frequencia, public.frequencia_matricula(tu.id, m.pessoa_id)),
        'nota', coalesce(m.nota, public.nota_matricula(m.id)), 'status', m.status) end,
    'boletim', case when v_ensina then coalesce((select jsonb_agg(jsonb_build_object(
        'nome', p.nome, 'status', mm.status,
        'frequencia', coalesce(mm.frequencia, public.frequencia_matricula(tu.id, p.id)),
        'nota', coalesce(mm.nota, public.nota_matricula(mm.id))) order by p.nome)
      from public.matriculas mm join public.pessoas p on p.id = mm.pessoa_id
      where mm.turma_id = tu.id and mm.status <> 'cancelada'), '[]') end);
end $$;

-- ---------------------------------------------------------------------
-- Conclusão passa a considerar a nota (quando o curso tem nota mínima)
-- ---------------------------------------------------------------------
create or replace function public.aprovado_no_curso(p_matricula uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.frequencia_matricula(m.turma_id, m.pessoa_id), 0) >= c.frequencia_minima
     and (c.nota_minima is null or public.nota_matricula(m.id) is null or public.nota_matricula(m.id) >= c.nota_minima)
    from public.matriculas m join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
   where m.id = p_matricula
$$;

create or replace function public.concluir_matricula_interno(p_matricula uuid, p_sim boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matriculas; t public.turmas; c public.cursos;
begin
  select * into m from public.matriculas where id = p_matricula;
  select * into t from public.turmas where id = m.turma_id;
  select * into c from public.cursos where id = t.curso_id;
  if p_sim then
    update public.matriculas set status = 'concluida', concluida_em = coalesce(concluida_em, now()),
      frequencia = public.frequencia_matricula(t.id, m.pessoa_id), nota = public.nota_matricula(m.id),
      certificado = coalesce(certificado, public.novo_codigo_certificado())
    where id = m.id;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Curso concluído! 🎓', 'Parabéns! Você concluiu ' || c.nome || '. O certificado está em Crescer → Cursos.',
            '#/cursos/turma/' || t.id, 'pessoas', array[m.pessoa_id], 'curso', m.id);
    perform public.avaliar_trilho(m.pessoa_id);
  else
    update public.matriculas set status = 'nao_concluiu', concluida_em = null,
      frequencia = public.frequencia_matricula(t.id, m.pessoa_id), nota = public.nota_matricula(m.id), certificado = null
    where id = m.id;
  end if;
end $$;

create or replace function public.encerrar_turma(p_turma uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.turmas; c public.cursos; m record; v_ok int := 0; v_nao int := 0; v_aprovado boolean;
begin
  select * into t from public.turmas where id = p_turma;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  if not public.ensina_turma(t.id) then raise exception 'Só quem ensina nesta turma encerra.' using errcode = '42501'; end if;
  if t.status = 'encerrada' then raise exception 'A turma já foi encerrada.'; end if;
  select * into c from public.cursos where id = t.curso_id;
  if not exists (select 1 from public.aulas a where a.turma_id = t.id and public.aula_conta(a)) then
    raise exception 'A turma ainda não teve aulas.';
  end if;
  if exists (select 1 from public.tentativas te join public.matriculas mm on mm.id = te.matricula_id
              where mm.turma_id = t.id and mm.status = 'ativa' and te.status = 'aguardando') then
    raise exception 'Corrija as respostas abertas dos questionários antes de encerrar a turma.';
  end if;
  for m in select * from public.matriculas where turma_id = t.id and status = 'ativa' loop
    v_aprovado := public.aprovado_no_curso(m.id);
    perform public.concluir_matricula_interno(m.id, v_aprovado);
    if v_aprovado then v_ok := v_ok + 1; else v_nao := v_nao + 1; end if;
  end loop;
  update public.turmas set status = 'encerrada', encerrada_em = now(), inscricoes_abertas = false where id = t.id;
  perform public.registrar_auditoria('turma_encerrada', 'turmas', t.id::text, jsonb_build_object('concluiram', v_ok, 'nao', v_nao)::text);
  return jsonb_build_object('concluiram', v_ok, 'nao_concluiram', v_nao);
end $$;

-- Certificado mostra a nota quando o curso tem questionários
create or replace function public.certificado(p_turma uuid, p_pessoa uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p uuid := coalesce(p_pessoa, public.eu()); r jsonb;
begin
  if p <> public.eu() and not public.ensina_turma(p_turma) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select jsonb_build_object('nome', pe.nome, 'curso', c.nome, 'descricao', c.descricao, 'turma', t.nome, 'inicio', t.inicio,
           'concluida_em', m.concluida_em, 'frequencia', m.frequencia, 'nota', m.nota, 'codigo', m.certificado,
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
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.edita_questionarios(uuid), public.questionario_aberto(public.questionarios, uuid),
  public.nota_tentativa(uuid, jsonb, jsonb), public.nota_matricula(uuid), public.aprovado_no_curso(uuid),
  public.questionarios_curso(uuid), public.salvar_questionario(uuid, uuid, jsonb), public.apagar_questionario(uuid),
  public.salvar_nota_minima(uuid, smallint), public.abrir_questionario(uuid, uuid), public.enviar_respostas(uuid, uuid, jsonb),
  public.respostas_questionario(uuid, uuid), public.corrigir_tentativa(uuid, jsonb), public.questionarios_turma(uuid)
from public, anon;
revoke execute on function
  public.edita_questionarios(uuid), public.questionario_aberto(public.questionarios, uuid),
  public.nota_tentativa(uuid, jsonb, jsonb), public.nota_matricula(uuid), public.aprovado_no_curso(uuid)
from authenticated;
grant execute on function
  public.questionarios_curso(uuid), public.salvar_questionario(uuid, uuid, jsonb), public.apagar_questionario(uuid),
  public.salvar_nota_minima(uuid, smallint), public.abrir_questionario(uuid, uuid), public.enviar_respostas(uuid, uuid, jsonb),
  public.respostas_questionario(uuid, uuid), public.corrigir_tentativa(uuid, jsonb), public.questionarios_turma(uuid)
to authenticated;
