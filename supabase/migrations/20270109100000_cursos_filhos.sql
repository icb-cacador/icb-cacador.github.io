-- =====================================================================
-- v0.36.0 — Cursos para os filhos (ex.: Projeto Caminho)
--
-- Um curso pode ser marcado "para os filhos", com idade mínima e máxima. Nele, quem matricula é o
-- pai, a mãe ou o responsável (a partir de Minha família) e só depois de autorizar a participação.
-- O filho não tem login: os avisos vão para os responsáveis. As aulas não entram na Agenda e o
-- local só aparece para as famílias matriculadas e para a equipe da turma.
-- =====================================================================

alter table public.cursos
  add column para_filhos  boolean not null default false,
  add column idade_minima smallint check (idade_minima between 0 and 17),
  add column idade_maxima smallint check (idade_maxima between 0 and 17),
  add constraint cursos_idades check (idade_minima is null or idade_maxima is null or idade_minima <= idade_maxima);

-- Autorização do responsável (quem autorizou e quando)
alter table public.matriculas
  add column autorizado_por uuid references public.pessoas (id) on delete set null,
  add column autorizado_em  timestamptz;

-- ---------------------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------------------
-- Filho(a) sob a minha responsabilidade (menor, sem login)
create or replace function public.e_meu_filho(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p <> public.eu() and public.sou_responsavel_por(p)
    and exists (select 1 from public.pessoas where id = p and crianca and ativo), false)
$$;

-- Tenho um filho matriculado (ou que já passou) nesta turma?
create or replace function public.filho_na_turma(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.matriculas m where m.turma_id = t and m.status <> 'cancelada' and public.e_meu_filho(m.pessoa_id))
$$;

-- Quem recebe os avisos da matrícula: a própria pessoa ou, se for menor, os responsáveis
create or replace function public.destinatarios_matricula(p uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select r from public.responsaveis_da_crianca(p) r where (select crianca from public.pessoas where id = p)
  union
  select id from public.pessoas where id = p and not crianca
$$;

-- Idade que vale para a turma: no dia em que ela começa (ou hoje, se já começou)
create or replace function public.idade_na_turma(p_pessoa uuid, p_turma uuid)
returns int language sql stable security definer set search_path = public as $$
  select public.idade_em(p.nascimento, greatest(coalesce(t.inicio, public.hoje_local()), public.hoje_local()))
    from public.pessoas p, public.turmas t where p.id = p_pessoa and t.id = p_turma
$$;

create or replace function public.idade_serve(p_pessoa uuid, p_turma uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.idade_na_turma(p_pessoa, p_turma) between coalesce(c.idade_minima, 0) and coalesce(c.idade_maxima, 17), false)
    from public.turmas t join public.cursos c on c.id = t.curso_id where t.id = p_turma
$$;

-- ---------------------------------------------------------------------
-- O pai, a mãe ou o responsável matricula o filho (ou cancela)
-- ---------------------------------------------------------------------
create or replace function public.matricular_filho(p_turma uuid, p_filho uuid, p_sim boolean default true, p_autorizo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); t public.turmas; c public.cursos; v_status text; v_nome text;
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  if not public.e_meu_filho(p_filho) then raise exception 'Você não é responsável por este cadastro.' using errcode = '42501'; end if;
  select * into t from public.turmas where id = p_turma for update;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  select * into c from public.cursos where id = t.curso_id;
  select split_part(nome, ' ', 1) into v_nome from public.pessoas where id = p_filho;
  select status into v_status from public.matriculas where turma_id = t.id and pessoa_id = p_filho;
  if not p_sim then
    if v_status is distinct from 'ativa' then raise exception '% não está nesta turma.', v_nome; end if;
    update public.matriculas set status = 'cancelada' where turma_id = t.id and pessoa_id = p_filho;
    return;
  end if;
  if not c.para_filhos or not c.ativo then raise exception 'Este curso não é para os filhos.'; end if;
  if v_status in ('ativa', 'concluida') then raise exception '% já está nesta turma.', v_nome; end if;
  if t.status <> 'andamento' or not t.inscricoes_abertas then raise exception 'As inscrições desta turma estão fechadas.'; end if;
  if not public.idade_serve(p_filho, t.id) then
    raise exception 'Esta turma é para % a % anos.', coalesce(c.idade_minima, 0), coalesce(c.idade_maxima, 17);
  end if;
  if not coalesce(p_autorizo, false) then raise exception 'Marque a autorização para matricular.'; end if;
  if t.vagas is not null and (select count(*) from public.matriculas where turma_id = t.id and status = 'ativa') >= t.vagas then
    raise exception 'As vagas desta turma acabaram.';
  end if;
  insert into public.matriculas (turma_id, pessoa_id, inscrito_por, autorizado_por, autorizado_em) values (t.id, p_filho, v_eu, v_eu, now())
  on conflict (turma_id, pessoa_id) do update set status = 'ativa', inscrito_em = now(), inscrito_por = v_eu, autorizado_por = v_eu, autorizado_em = now();
  -- A equipe da turma fica sabendo (sem nome de menor no aviso)
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
  select c.nome, 'Nova matrícula na turma ' || t.nome || '.', '#/cursos/turma/' || t.id, 'pessoas', array_agg(tp.pessoa_id), 'curso', t.id
    from public.turma_professores tp where tp.turma_id = t.id and tp.pessoa_id <> v_eu having count(*) > 0;
end $$;

-- ---------------------------------------------------------------------
-- Funções que já existiam, agora atentas aos cursos para os filhos
-- ---------------------------------------------------------------------
create or replace function public.salvar_curso(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_min uuid := nullif(p_dados ->> 'ministerio_id', '')::uuid; v_filhos boolean; v_antes boolean; v_aula uuid;
begin
  if not public.pode_criar_curso() then raise exception 'Só pastores e líderes de ministério criam cursos.' using errcode = '42501'; end if;
  if v_id is not null and not public.gere_curso(v_id) then raise exception 'Você não cuida deste curso.' using errcode = '42501'; end if;
  if not public.tem_papel_minimo('pastor') then
    if v_min is null or not coalesce(public.lidera_grupo(v_min), false) then
      raise exception 'Escolha o ministério que você lidera.' using errcode = '42501';
    end if;
  end if;
  if coalesce(trim(p_dados ->> 'nome'), '') = '' then raise exception 'Dê um nome para o curso.'; end if;
  select para_filhos into v_antes from public.cursos where id = v_id;
  v_filhos := coalesce((p_dados ->> 'para_filhos')::boolean, v_antes, false);
  if v_antes and not v_filhos and exists (select 1 from public.turmas where curso_id = v_id) then
    raise exception 'Este curso já tem turma para os filhos. Para mudar, crie outro curso.';
  end if;
  if v_filhos and not coalesce(v_antes, false) and exists (select 1 from public.matriculas m join public.turmas t on t.id = m.turma_id
      join public.pessoas p on p.id = m.pessoa_id where t.curso_id = v_id and m.status = 'ativa' and not p.crianca) then
    raise exception 'Este curso tem adultos matriculados. Para os filhos, crie outro curso.';
  end if;
  if v_filhos and coalesce(nullif(p_dados ->> 'idade_minima', '')::int, 0) > coalesce(nullif(p_dados ->> 'idade_maxima', '')::int, 17) then
    raise exception 'A idade mínima não pode ser maior que a máxima.';
  end if;
  if v_id is null then
    insert into public.cursos (nome, descricao, proposito, ministerio_id, frequencia_minima, para_filhos, idade_minima, idade_maxima)
    values (trim(p_dados ->> 'nome'), nullif(trim(p_dados ->> 'descricao'), ''), coalesce(p_dados ->> 'proposito', 'discipulado')::public.proposito,
            v_min, coalesce((p_dados ->> 'frequencia_minima')::smallint, 75), v_filhos,
            case when v_filhos then nullif(p_dados ->> 'idade_minima', '')::smallint end, case when v_filhos then nullif(p_dados ->> 'idade_maxima', '')::smallint end)
    returning id into v_id;
  else
    update public.cursos set nome = trim(p_dados ->> 'nome'), descricao = nullif(trim(p_dados ->> 'descricao'), ''),
      proposito = coalesce(p_dados ->> 'proposito', proposito::text)::public.proposito, ministerio_id = v_min,
      frequencia_minima = coalesce((p_dados ->> 'frequencia_minima')::smallint, frequencia_minima),
      ativo = coalesce((p_dados ->> 'ativo')::boolean, ativo), para_filhos = v_filhos,
      idade_minima = case when not v_filhos then null when p_dados ? 'idade_minima' then nullif(p_dados ->> 'idade_minima', '')::smallint else idade_minima end,
      idade_maxima = case when not v_filhos then null when p_dados ? 'idade_maxima' then nullif(p_dados ->> 'idade_maxima', '')::smallint else idade_maxima end
    where id = v_id;
    if v_filhos and not v_antes then
      for v_aula in select a.id from public.aulas a join public.turmas t on t.id = a.turma_id where t.curso_id = v_id loop
        perform public.sincronizar_evento_aula(v_aula);
      end loop;
    end if;
  end if;
  return v_id;
end $$;

-- Aula de curso para os filhos não vira evento da Agenda
create or replace function public.sincronizar_evento_aula(p_aula uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.aulas; t public.turmas; c public.cursos; v_ev uuid;
begin
  select * into a from public.aulas where id = p_aula;
  select * into t from public.turmas where id = a.turma_id;
  select * into c from public.cursos where id = t.curso_id;
  if a.inicio is null or c.para_filhos then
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
        'gere', public.gere_curso(c.id), 'para_filhos', c.para_filhos, 'idade_minima', c.idade_minima, 'idade_maxima', c.idade_maxima,
        'no_trilho', (select string_agg('Etapa ' || e.ordem, ', ' order by e.ordem) from public.trilho_requisitos r
                      join public.trilho_etapas e on e.id = r.etapa_id where r.curso_id = c.id and r.ativo and e.ativo),
        'concluido', exists (select 1 from public.matriculas m join public.turmas t on t.id = m.turma_id
                             where t.curso_id = c.id and m.pessoa_id = v_eu and m.status = 'concluida'),
        'turmas', coalesce((select jsonb_agg(jsonb_build_object(
            'id', t.id, 'nome', t.nome, 'inicio', t.inicio, 'local', case when not c.para_filhos or public.ensina_turma(t.id) or public.filho_na_turma(t.id) then t.local else '' end, 'vagas', t.vagas, 'status', t.status,
            'inscricoes_abertas', t.inscricoes_abertas,
            'inscritos', (select count(*) from public.matriculas m where m.turma_id = t.id and m.status <> 'cancelada'),
            'aulas', (select count(*) from public.aulas a where a.turma_id = t.id),
            'proxima_aula', (select min(a.inicio) from public.aulas a where a.turma_id = t.id and a.inicio > now()),
            'minha', (select m.status from public.matriculas m where m.turma_id = t.id and m.pessoa_id = v_eu),
            'ensino', public.ensina_turma(t.id), 'filho', public.filho_na_turma(t.id)) order by t.status, t.inicio desc nulls last)
          from public.turmas t where t.curso_id = c.id
            and (t.status = 'andamento' or public.ensina_turma(t.id)
                 or public.filho_na_turma(t.id)
                 or exists (select 1 from public.matriculas m where m.turma_id = t.id and m.pessoa_id = v_eu))), '[]')
      ) order by c.nome) from public.cursos c where c.ativo), '[]'),
    'minhas', coalesce((select jsonb_agg(jsonb_build_object(
        'turma_id', t.id, 'turma', t.nome, 'curso', c.nome, 'status', m.status, 'certificado', m.certificado,
        'frequencia', coalesce(m.frequencia, public.frequencia_matricula(t.id, v_eu)), 'frequencia_minima', c.frequencia_minima,
        'proxima_aula', (select min(a.inicio) from public.aulas a where a.turma_id = t.id and a.inicio > now()))
        order by m.status = 'ativa' desc, m.inscrito_em desc)
      from public.matriculas m join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
      where m.pessoa_id = v_eu and m.status <> 'cancelada'), '[]'),
    'dos_filhos', coalesce((select jsonb_agg(jsonb_build_object(
        'turma_id', t.id, 'turma', t.nome, 'curso', c.nome, 'filho', p.nome, 'status', m.status,
        'frequencia', coalesce(m.frequencia, public.frequencia_matricula(t.id, p.id)), 'frequencia_minima', c.frequencia_minima,
        'proxima_aula', (select min(a.inicio) from public.aulas a where a.turma_id = t.id and a.inicio > now()))
        order by m.status = 'ativa' desc, p.nome)
      from public.matriculas m join public.pessoas p on p.id = m.pessoa_id
      join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
      where m.status <> 'cancelada' and public.e_meu_filho(p.id)), '[]'));
end $$;

create or replace function public.turma_detalhe(p_turma uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); t public.turmas; c public.cursos; v_ensina boolean; v_local boolean; v_filho boolean; v_minha public.matriculas;
begin
  select * into t from public.turmas where id = p_turma;
  if t.id is null then raise exception 'Turma não encontrada.'; end if;
  select * into c from public.cursos where id = t.curso_id;
  v_ensina := public.ensina_turma(t.id);
  select * into v_minha from public.matriculas where turma_id = t.id and pessoa_id = v_eu;
  v_filho := public.filho_na_turma(t.id);
  v_local := not c.para_filhos or v_ensina or v_filho;
  if not v_ensina and not v_filho and v_minha.id is null and t.status <> 'andamento' then
    raise exception 'Esta turma já foi encerrada.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', t.id, 'nome', t.nome, 'inicio', t.inicio, 'local', case when v_local then t.local else '' end, 'vagas', t.vagas, 'status', t.status,
    'inscricoes_abertas', t.inscricoes_abertas, 'encerrada_em', t.encerrada_em,
    'curso', jsonb_build_object('id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'frequencia_minima', c.frequencia_minima,
      'para_filhos', c.para_filhos, 'idade_minima', c.idade_minima, 'idade_maxima', c.idade_maxima),
    'ensino', v_ensina, 'gere', public.gere_curso(c.id),
    'professores', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.nome)
      from public.turma_professores tp join public.pessoas p on p.id = tp.pessoa_id where tp.turma_id = t.id), '[]'),
    'inscritos', (select count(*) from public.matriculas m where m.turma_id = t.id and m.status <> 'cancelada'),
    'minha', case when v_minha.id is null then null else jsonb_build_object(
      'id', v_minha.id, 'status', v_minha.status, 'certificado', v_minha.certificado,
      'frequencia', coalesce(v_minha.frequencia, public.frequencia_matricula(t.id, v_eu))) end,
    'filhos', case when c.para_filhos then coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'idade', public.idade_na_turma(p.id, t.id), 'serve', public.idade_serve(p.id, t.id),
        'status', m.status, 'certificado', m.certificado, 'frequencia', coalesce(m.frequencia, public.frequencia_matricula(t.id, p.id)),
        'presencas', coalesce((select jsonb_object_agg(pr.aula_id, pr.presente) from public.presencas pr
                               join public.aulas a on a.id = pr.aula_id where a.turma_id = t.id and pr.pessoa_id = p.id), '{}'))
        order by p.nascimento)
      from public.pessoas p left join public.matriculas m on m.pessoa_id = p.id and m.turma_id = t.id
      where p.id in (select f.pessoa_id from public.familia_membros eu_fm join public.familia_membros f on f.familia_id = eu_fm.familia_id
                      where eu_fm.pessoa_id = v_eu and f.papel = 'filho') and public.e_meu_filho(p.id)), '[]') else '[]'::jsonb end,
    'aulas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'titulo', a.titulo, 'descricao', a.descricao, 'inicio', a.inicio, 'duracao_min', a.duracao_min,
        'local', case when v_local then coalesce(nullif(a.local, ''), t.local) else '' end, 'local_proprio', case when v_local then a.local else '' end,
        'video_url', case when v_ensina or v_filho or v_minha.status in ('ativa', 'concluida', 'nao_concluiu') then a.video_url end,
        'tem_video', a.video_url is not null, 'conta', public.aula_conta(a),
        'presente', (select pr.presente from public.presencas pr where pr.aula_id = a.id and pr.pessoa_id = v_eu),
        'presentes', case when v_ensina then (select count(*) from public.presencas pr where pr.aula_id = a.id and pr.presente) end)
        order by a.inicio nulls last, a.criado_em)
      from public.aulas a where a.turma_id = t.id), '[]'),
    'alunos', case when v_ensina then coalesce((select jsonb_agg(jsonb_build_object(
        'matricula_id', m.id, 'pessoa_id', p.id, 'nome', p.nome,
        'idade', case when p.crianca then public.idade_em(p.nascimento, public.hoje_local()) end,
        'responsaveis', case when p.crianca then coalesce((select jsonb_agg(jsonb_build_object('nome', x.nome, 'telefone', x.celular) order by x.nome)
                          from public.pessoas x where x.id in (select public.responsaveis_da_crianca(p.id))), '[]') end, 'status', m.status, 'certificado', m.certificado,
        'frequencia', coalesce(m.frequencia, public.frequencia_matricula(t.id, p.id)),
        'presencas', coalesce((select jsonb_object_agg(pr.aula_id, pr.presente) from public.presencas pr
                               join public.aulas a on a.id = pr.aula_id where a.turma_id = t.id and pr.pessoa_id = p.id), '{}'))
        order by p.nome)
      from public.matriculas m join public.pessoas p on p.id = m.pessoa_id
      where m.turma_id = t.id and m.status <> 'cancelada'), '[]') end);
end $$;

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
  if v_inicio is null and (select para_filhos from public.cursos where id = t.curso_id) then
    raise exception 'Nos cursos para os filhos, toda aula precisa de data (a equipe faz a chamada).';
  end if;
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
           '#/cursos/turma/' || t.id, 'pessoas', array_agg(distinct d.pessoa), 'curso', v_id
    from public.matriculas m cross join lateral (select public.destinatarios_matricula(m.pessoa_id) as pessoa) d where m.turma_id = t.id and m.status = 'ativa'
    having count(*) > 0;
  end if;
  return v_id;
end $$;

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
  if (select para_filhos from public.cursos where id = t.curso_id) then
    raise exception 'Este curso é para os filhos: quem matricula é o pai, a mãe ou o responsável.';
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

-- Menor de idade só entra pela mão do responsável; a equipe pode tirar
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
  if exists (select 1 from public.pessoas where id = p_pessoa and crianca) or (select para_filhos from public.cursos where id = t.curso_id) then
    raise exception 'Quem matricula os filhos é o pai, a mãe ou o responsável, pelo app.';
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
    select 'Curso concluído! 🎓', case when p.crianca then split_part(p.nome, ' ', 1) || ' concluiu ' else 'Parabéns! Você concluiu ' end
             || c.nome || '. O certificado está em Crescer → Cursos.',
            '#/cursos/turma/' || t.id, 'pessoas', array(select public.destinatarios_matricula(p.id)), 'curso', m.id
      from public.pessoas p where p.id = m.pessoa_id and exists (select 1 from public.destinatarios_matricula(p.id));
    if not (select crianca from public.pessoas where id = m.pessoa_id) then perform public.avaliar_trilho(m.pessoa_id); end if;
  else
    update public.matriculas set status = 'nao_concluiu', concluida_em = null,
      frequencia = public.frequencia_matricula(t.id, m.pessoa_id), nota = public.nota_matricula(m.id), certificado = null
    where id = m.id;
  end if;
end $$;

create or replace function public.certificado(p_turma uuid, p_pessoa uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p uuid := coalesce(p_pessoa, public.eu()); r jsonb;
begin
  if p <> public.eu() and not public.ensina_turma(p_turma) and not public.e_meu_filho(p) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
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

-- Filho tirado da família também sai das turmas
create or replace function public.remover_filho(p_filho uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.sou_responsavel_por(p_filho) and p_filho <> public.eu()) then
    raise exception 'Você não é responsável por esta criança.' using errcode = '42501';
  end if;
  perform set_config('icb.sistema', '1', true);
  update public.matriculas set status = 'cancelada' where pessoa_id = p_filho and status = 'ativa';
  delete from public.familia_membros where pessoa_id = p_filho;
  delete from public.responsaveis_autorizados where crianca_id = p_filho;
  delete from public.pessoa_saude where pessoa_id = p_filho;
  update public.pessoas set ativo = false where id = p_filho and crianca;
  perform set_config('icb.sistema', '', true);
end $$;

-- "Baixar meus dados" passa a levar também os cursos dos filhos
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

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function public.e_meu_filho(uuid), public.filho_na_turma(uuid), public.destinatarios_matricula(uuid),
  public.idade_na_turma(uuid, uuid), public.idade_serve(uuid, uuid), public.matricular_filho(uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.matricular_filho(uuid, uuid, boolean, boolean) to authenticated;

-- A Política de Privacidade mudou (item 8): o app pede o aceite da nova versão na próxima entrada
update public.configuracoes set valor = '"2026-12-29"' where chave = 'versao_termos';
