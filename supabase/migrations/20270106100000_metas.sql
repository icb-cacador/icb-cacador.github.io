-- Minhas metas: metas pessoais do ano em quatro pilares, com passos, porcentagem e diário.
-- São privadas: só a própria pessoa lê e muda (nem a liderança tem tela ou RPC para ver).

create table public.metas (
  id            uuid primary key default gen_random_uuid(),
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  ano           int not null check (ano between 2026 and 2100),
  pilar         text not null check (pilar in ('deus', 'familia', 'pessoal', 'ministerio')),
  titulo        text not null check (length(trim(titulo)) between 3 and 120),
  porque        text check (length(porque) <= 500),
  versiculo     text check (length(versiculo) <= 60),
  resultado     text check (length(resultado) <= 200),
  medida        text not null default 'passos' check (medida in ('passos', 'quantidade', 'percentual')),
  alvo          int check (alvo between 1 and 100000),
  unidade       text check (length(unidade) <= 30),
  progresso     int not null default 0 check (progresso >= 0),
  prazo         date,
  status        text not null default 'andamento' check (status in ('andamento', 'pausada', 'concluida')),
  concluida_em  timestamptz,
  criada_em     timestamptz not null default now(),
  check (medida <> 'quantidade' or alvo is not null),
  check (medida <> 'percentual' or progresso <= 100)
);
create index metas_pessoa_idx on public.metas (pessoa_id, ano);

create table public.meta_passos (
  id        uuid primary key default gen_random_uuid(),
  meta_id   uuid not null references public.metas (id) on delete cascade,
  ordem     int not null,
  titulo    text not null check (length(trim(titulo)) between 1 and 120),
  prazo     date,
  feito_em  timestamptz
);
create index meta_passos_meta_idx on public.meta_passos (meta_id, ordem);

create table public.meta_comentarios (
  id         uuid primary key default gen_random_uuid(),
  meta_id    uuid not null references public.metas (id) on delete cascade,
  texto      text not null check (length(trim(texto)) between 1 and 1000),
  criado_em  timestamptz not null default now()
);
create index meta_comentarios_meta_idx on public.meta_comentarios (meta_id, criado_em desc);

-- Sem acesso direto: tudo passa pelas funções abaixo
alter table public.metas enable row level security;
alter table public.meta_passos enable row level security;
alter table public.meta_comentarios enable row level security;
revoke all on public.metas, public.meta_passos, public.meta_comentarios from anon, authenticated;

create or replace function public.meta_percentual(m public.metas)
returns int language sql stable security definer set search_path = public as $$
  select case
    when m.status = 'concluida' then 100
    when m.medida = 'percentual' then m.progresso
    when m.medida = 'quantidade' then least(100, floor(m.progresso * 100.0 / m.alvo))::int
    else coalesce((select floor(count(feito_em) * 100.0 / nullif(count(*), 0))::int from public.meta_passos where meta_id = m.id), 0) end
$$;

create or replace function public.meta_json(m public.metas)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(m) - 'pessoa_id' || jsonb_build_object(
    'percentual', public.meta_percentual(m),
    'passos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'titulo', p.titulo, 'prazo', p.prazo, 'feito', p.feito_em is not null)
                                         order by p.ordem) from public.meta_passos p where p.meta_id = m.id), '[]'),
    'comentarios', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'texto', c.texto, 'criado_em', c.criado_em)
                                              order by c.criado_em desc, c.id) from public.meta_comentarios c where c.meta_id = m.id), '[]'))
$$;

-- A meta, se for minha (trava a linha para quem vai mudar)
create or replace function public.minha_meta_ou_erro(p_id uuid)
returns public.metas language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); m public.metas;
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  select * into m from public.metas where id = p_id and pessoa_id = v_eu for update;
  if m.id is null then raise exception 'Meta não encontrada.'; end if;
  return m;
end $$;

-- Sem ano: em dezembro, quem não tem metas neste ano já planeja o próximo
create or replace function public.minhas_metas(p_ano int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_hoje date := public.hoje_local(); v_este int; v_ano int; v_novo int;
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  v_este := extract(year from v_hoje)::int;
  v_novo := case when extract(month from v_hoje) = 12 then v_este + 1 else v_este end;
  v_ano := coalesce(p_ano, case when exists (select 1 from public.metas where pessoa_id = v_eu and ano = v_este) then v_este else v_novo end);
  return jsonb_build_object('ano', v_ano, 'pode_criar', v_ano in (v_este, v_novo),
    'anos', (select jsonb_agg(a order by a) from (select ano a from public.metas where pessoa_id = v_eu union select v_novo union select v_ano) x),
    'metas', coalesce((select jsonb_agg(public.meta_json(m) order by (m.status = 'concluida'), (m.status = 'pausada'), m.criada_em)
                         from public.metas m where m.pessoa_id = v_eu and m.ano = v_ano), '[]'));
end $$;

create or replace function public.minha_meta(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  select public.meta_json(m) into v from public.metas m where m.id = p_id and m.pessoa_id = public.eu();
  if v is null then raise exception 'Meta não encontrada.'; end if;
  return v;
end $$;

-- Poucas metas: até 2 em andamento por pilar, por ano
create or replace function public.conferir_limite_metas(p_pessoa uuid, p_ano int, p_pilar text, p_fora uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('metas' || p_pessoa::text));
  if (select count(*) from public.metas where pessoa_id = p_pessoa and ano = p_ano and pilar = p_pilar and status = 'andamento'
        and id is distinct from p_fora) >= 2 then
    raise exception 'Você já tem 2 metas em andamento neste pilar. Conclua ou pause uma antes: poucas metas, bem cuidadas, dão mais fruto.';
  end if;
end $$;

-- p_dados: {ano, pilar, titulo, porque, versiculo, resultado, medida, alvo, unidade, prazo, passos: [{id?, titulo, prazo}]}
create or replace function public.salvar_meta(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_eu uuid := public.eu(); m public.metas; v_id uuid; x record; v_ids uuid[] := '{}'; v_passo uuid; v_este int := extract(year from public.hoje_local())::int;
  v_ano int := (p_dados ->> 'ano')::int; v_pilar text := p_dados ->> 'pilar'; v_titulo text := trim(coalesce(p_dados ->> 'titulo', ''));
  v_medida text := coalesce(p_dados ->> 'medida', 'passos'); v_alvo int := nullif(p_dados ->> 'alvo', '')::int;
  v_prazo date := nullif(p_dados ->> 'prazo', '')::date; v_passos jsonb := coalesce(p_dados -> 'passos', '[]');
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  if p_id is not null then
    m := public.minha_meta_ou_erro(p_id);
    v_ano := m.ano;
  elsif v_ano is null or v_ano not in (v_este, v_este + 1) then
    raise exception 'Escolha metas para este ano ou para o próximo.';
  end if;
  if v_pilar is null or v_pilar not in ('deus', 'familia', 'pessoal', 'ministerio') then raise exception 'Escolha o pilar da meta.'; end if;
  if length(v_titulo) not between 3 and 120 then raise exception 'Escreva a meta em uma frase curta (até 120 letras).'; end if;
  if v_medida not in ('passos', 'quantidade', 'percentual') then raise exception 'Escolha como você vai medir a meta.'; end if;
  if v_medida = 'quantidade' and (v_alvo is null or v_alvo not between 1 and 100000) then
    raise exception 'Informe a quantidade que você quer alcançar.';
  end if;
  if jsonb_typeof(v_passos) <> 'array' or jsonb_array_length(v_passos) > 12 then raise exception 'Use no máximo 12 passos.'; end if;
  if v_medida = 'passos' and jsonb_array_length(v_passos) = 0 then raise exception 'Divida a meta em pelo menos um passo.'; end if;
  if exists (select 1 from jsonb_array_elements(v_passos) e where length(trim(coalesce(e ->> 'titulo', ''))) not between 1 and 120) then
    raise exception 'Cada passo precisa de um texto (até 120 letras).';
  end if;
  if v_prazo is not null and extract(year from v_prazo) <> v_ano then raise exception 'Escolha uma data dentro de %.', v_ano; end if;

  if m.id is null or (m.status = 'andamento' and m.pilar <> v_pilar) then
    perform public.conferir_limite_metas(v_eu, v_ano, v_pilar, p_id);
  end if;
  if m.id is null then
    if (select count(*) from public.metas where pessoa_id = v_eu and ano = v_ano) >= 40 then raise exception 'Você já criou muitas metas neste ano.'; end if;
    insert into public.metas (pessoa_id, ano, pilar, titulo, medida, alvo) values (v_eu, v_ano, v_pilar, v_titulo, v_medida, v_alvo) returning id into v_id;
  else
    v_id := m.id;
  end if;
  update public.metas set pilar = v_pilar, titulo = v_titulo, porque = nullif(trim(p_dados ->> 'porque'), ''),
    versiculo = nullif(trim(p_dados ->> 'versiculo'), ''), resultado = nullif(trim(p_dados ->> 'resultado'), ''),
    -- Mudar a forma de medir recomeça a contagem
    progresso = case when medida = v_medida then progresso else 0 end, medida = v_medida,
    alvo = case when v_medida = 'quantidade' then v_alvo end,
    unidade = case when v_medida = 'quantidade' then nullif(trim(p_dados ->> 'unidade'), '') end, prazo = v_prazo
  where id = v_id;

  -- Passos: os que já existiam continuam marcados
  for x in select e, n from jsonb_array_elements(v_passos) with ordinality as t(e, n) loop
    v_passo := nullif(x.e ->> 'id', '')::uuid;
    if v_passo is not null then
      update public.meta_passos set titulo = trim(x.e ->> 'titulo'), prazo = nullif(x.e ->> 'prazo', '')::date, ordem = x.n
       where id = v_passo and meta_id = v_id;
      if not found then raise exception 'Passo não encontrado. Abra a meta de novo.'; end if;
    else
      insert into public.meta_passos (meta_id, ordem, titulo, prazo)
      values (v_id, x.n, trim(x.e ->> 'titulo'), nullif(x.e ->> 'prazo', '')::date) returning id into v_passo;
    end if;
    v_ids := v_ids || v_passo;
  end loop;
  delete from public.meta_passos where meta_id = v_id and not (id = any (v_ids));
  return v_id;
end $$;

create or replace function public.marcar_passo_meta(p_passo uuid, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas;
begin
  m := public.minha_meta_ou_erro((select meta_id from public.meta_passos where id = p_passo));
  update public.meta_passos set feito_em = case when p_sim then coalesce(feito_em, now()) end where id = p_passo;
end $$;

create or replace function public.registrar_progresso_meta(p_meta uuid, p_valor int)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas;
begin
  m := public.minha_meta_ou_erro(p_meta);
  if m.medida = 'passos' then raise exception 'Nesta meta a porcentagem vem dos passos concluídos.'; end if;
  if p_valor is null or p_valor < 0 or p_valor > (case when m.medida = 'percentual' then 100 else 100000 end) then
    raise exception 'Informe um valor válido.';
  end if;
  update public.metas set progresso = p_valor where id = m.id;
end $$;

create or replace function public.mudar_situacao_meta(p_meta uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas;
begin
  m := public.minha_meta_ou_erro(p_meta);
  if p_status is null or p_status not in ('andamento', 'pausada', 'concluida') then raise exception 'Situação inválida.'; end if;
  if p_status = 'andamento' and m.status <> 'andamento' then perform public.conferir_limite_metas(m.pessoa_id, m.ano, m.pilar, m.id); end if;
  update public.metas set status = p_status,
    concluida_em = case when p_status = 'concluida' then coalesce(concluida_em, now()) end where id = m.id;
end $$;

create or replace function public.comentar_meta(p_meta uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas;
begin
  m := public.minha_meta_ou_erro(p_meta);
  if length(trim(coalesce(p_texto, ''))) not between 1 and 1000 then raise exception 'Escreva o comentário (até 1000 letras).'; end if;
  insert into public.meta_comentarios (meta_id, texto) values (m.id, trim(p_texto));
end $$;

create or replace function public.apagar_comentario_meta(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas;
begin
  m := public.minha_meta_ou_erro((select meta_id from public.meta_comentarios where id = p_id));
  delete from public.meta_comentarios where id = p_id;
end $$;

create or replace function public.apagar_meta(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas;
begin
  m := public.minha_meta_ou_erro(p_id);
  delete from public.metas where id = m.id;
end $$;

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
    when 'leitura' then 'leitura' when 'metas' then 'metas'
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    when 'kids_aprendeu' then 'kids_aulas'
    else 'outros' end
$$;

-- Lembrete mensal, no dia 1º às 08:00 (menos em janeiro), para quem tem meta em andamento. O texto não cita as metas.
create or replace function public.agendar_lembrete_metas(p_dia date default public.hoje_local())
returns int language plpgsql security definer set search_path = public as $$
declare v_pessoas uuid[]; v_quando timestamptz := public.instante_local(p_dia, '08:00');
begin
  if extract(day from p_dia) <> 1 or extract(month from p_dia) = 1 then return 0; end if;
  if exists (select 1 from public.notificacoes where origem = 'metas' and status <> 'cancelada'
               and (coalesce(criada_para, agendada_para) at time zone 'America/Sao_Paulo')::date = p_dia) then return 0; end if;
  v_pessoas := array(select distinct pessoa_id from public.metas where ano = extract(year from p_dia)::int and status = 'andamento');
  if cardinality(v_pessoas) = 0 then return 0; end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, agendada_para, criada_para, criado_por)
  values ('Como estão suas metas?', 'Um mês novo começou. Reserve 5 minutos para marcar o que avançou e escolher o próximo passo.',
          '#/metas', 'pessoas', v_pessoas, 'metas', greatest(v_quando, now()), v_quando, null);
  return cardinality(v_pessoas);
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lembrete-metas', '15 9 1 * *', 'select public.agendar_lembrete_metas()');
  end if;
end $$;

-- LGPD: as metas entram em "baixar meus dados" e são apagadas quando o cadastro é anonimizado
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
    'metas', coalesce((select jsonb_agg(public.meta_json(m) order by m.ano, m.criada_em) from public.metas m where m.pessoa_id = v_eu), '[]')
  );
end $$;

create or replace function public.apagar_metas_anonimizado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.metas where pessoa_id = new.id;
  return new;
end $$;
create trigger pessoas_metas_anonimizado after update of nome on public.pessoas
  for each row when (new.nome = 'Cadastro removido' and old.nome is distinct from new.nome) execute function public.apagar_metas_anonimizado();

revoke execute on function public.meta_percentual(public.metas), public.meta_json(public.metas), public.minha_meta_ou_erro(uuid),
  public.conferir_limite_metas(uuid, int, text, uuid), public.agendar_lembrete_metas(date), public.apagar_metas_anonimizado(),
  public.minhas_metas(int), public.minha_meta(uuid), public.salvar_meta(uuid, jsonb), public.marcar_passo_meta(uuid, boolean),
  public.registrar_progresso_meta(uuid, int), public.mudar_situacao_meta(uuid, text), public.comentar_meta(uuid, text),
  public.apagar_comentario_meta(uuid), public.apagar_meta(uuid) from public, anon, authenticated;
grant execute on function public.minhas_metas(int), public.minha_meta(uuid), public.salvar_meta(uuid, jsonb),
  public.marcar_passo_meta(uuid, boolean), public.registrar_progresso_meta(uuid, int), public.mudar_situacao_meta(uuid, text),
  public.comentar_meta(uuid, text), public.apagar_comentario_meta(uuid), public.apagar_meta(uuid) to authenticated;
