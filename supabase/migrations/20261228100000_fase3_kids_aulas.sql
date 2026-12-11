-- =====================================================================
-- Fase 3 · Etapa 4 — Kids: aulas
-- A liderança do Kids cadastra a aula de cada domingo (texto bíblico,
-- objetivo, roteiro, pergunta para casa, links e um PDF). A equipe vê a aula
-- da semana e o histórico; quem está escalado recebe lembrete no sábado.
-- Os pais veem "O que aprendeu hoje" das aulas em que o filho esteve na sala;
-- a notificação para os pais começa DESLIGADA (a liderança liga).
-- A função "Recepção Kids" entra na escala, desligada.
-- =====================================================================

update public.configuracoes set valor = valor || '{"aviso_pais": false}'
 where chave = 'kids' and not (valor ? 'aviso_pais');

-- Recepção Kids na escala (desligada até a liderança ligar)
insert into public.escala_funcoes (grupo_id, nome, atuacao, quantidade, quando, dias, momentos, define, instrucoes, ordem, ativo)
select g.id, 'Recepção Kids', 'Recepção Kids', 1, 'cultos', '{0}', '{chegada,final}', 'lider',
       'Recebe as crianças na chegada, faz a entrada na sala e confere o código na saída.', 2, false
  from public.grupos g where g.id = public.grupo_kids()
on conflict (grupo_id, nome) do nothing;

create table public.kids_aulas (
  id            uuid primary key default gen_random_uuid(),
  data          date not null unique,
  titulo        text not null check (length(trim(titulo)) between 1 and 120),
  referencia    text check (length(referencia) <= 80),
  objetivo      text not null default '' check (length(objetivo) <= 600),
  roteiro       text not null default '' check (length(roteiro) <= 8000),
  pergunta      text not null default '' check (length(pergunta) <= 300), -- para conversar em casa
  links         jsonb not null default '[]' check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 5),
  arquivo       text,          -- caminho no bucket 'kids'
  arquivo_nome  text check (length(arquivo_nome) <= 120),
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger kids_aulas_atualizado before update on public.kids_aulas
  for each row execute function public.tocar_atualizado_em();
alter table public.kids_aulas enable row level security;
revoke all on public.kids_aulas from anon, authenticated;

create or replace function public.kids_aviso_pais_ligado()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (valor ->> 'aviso_pais')::boolean from public.configuracoes where chave = 'kids'), false)
$$;

-- Filhos (de quem chama) que estiveram na sala num culto do dia
create or replace function public.meus_filhos_no_dia(p_dia date)
returns table (nome text) language sql stable security definer set search_path = public as $$
  select distinct c.nome from public.kids_presencas k
    join public.eventos e on e.id = k.evento_id
    join public.pessoas c on c.id = k.crianca_id
   where (e.inicio at time zone 'America/Sao_Paulo')::date = p_dia
     and c.id <> public.eu() and public.sou_responsavel_por(c.id)
$$;

-- ---------------------------------------------------------------------
-- Aulas: lista, detalhe, salvar, apagar
-- ---------------------------------------------------------------------
create or replace function public.kids_aula_json(a public.kids_aulas)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'data', a.data, 'titulo', a.titulo, 'referencia', a.referencia,
    'objetivo', a.objetivo, 'roteiro', a.roteiro, 'pergunta', a.pergunta, 'links', a.links,
    'arquivo', a.arquivo, 'arquivo_nome', a.arquivo_nome, 'atualizado_em', a.atualizado_em)
$$;

create or replace function public.kids_aulas(p_anteriores int default 12)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := public.hoje_local();
begin
  if not public.equipe_kids() then
    raise exception 'As aulas são da equipe do Kids.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'posso_editar', public.lidera_kids(),
    'aviso_pais', public.kids_aviso_pais_ligado(),
    'proximas', coalesce((select jsonb_agg(public.kids_aula_json(a) order by a.data) from public.kids_aulas a where a.data >= v_hoje), '[]'),
    'anteriores', coalesce((select jsonb_agg(x order by x ->> 'data' desc) from (
        select public.kids_aula_json(a) x from public.kids_aulas a where a.data < v_hoje
         order by a.data desc limit greatest(1, least(coalesce(p_anteriores, 12), 200))) y), '[]'));
end $$;

create or replace function public.kids_aula(p_aula uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a public.kids_aulas;
begin
  select * into a from public.kids_aulas where id = p_aula;
  if a.id is null then
    raise exception 'Aula não encontrada.';
  end if;
  if public.equipe_kids() then
    return public.kids_aula_json(a) || jsonb_build_object('posso_editar', public.lidera_kids(), 'equipe', true);
  end if;
  -- Pais: só o resumo, e só de aula em que o filho esteve na sala
  if exists (select 1 from public.meus_filhos_no_dia(a.data)) then
    return jsonb_build_object('id', a.id, 'data', a.data, 'titulo', a.titulo, 'referencia', a.referencia,
      'objetivo', a.objetivo, 'pergunta', a.pergunta, 'equipe', false,
      'filhos', (select jsonb_agg(split_part(nome, ' ', 1) order by nome) from public.meus_filhos_no_dia(a.data)));
  end if;
  raise exception 'Esta aula é da equipe do Kids.' using errcode = '42501';
end $$;

create or replace function public.salvar_kids_aula(p_aula uuid, d jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_links jsonb := coalesce(d -> 'links', '[]');
  l jsonb;
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids cadastra as aulas.' using errcode = '42501';
  end if;
  if nullif(d ->> 'data', '') is null then
    raise exception 'Informe a data da aula.';
  end if;
  if jsonb_typeof(v_links) <> 'array' or jsonb_array_length(v_links) > 5 then
    raise exception 'Até 5 links por aula.';
  end if;
  for l in select * from jsonb_array_elements(v_links) loop
    if coalesce(l ->> 'url', '') !~ '^https://' then
      raise exception 'O link "%" precisa começar com https://', coalesce(l ->> 'titulo', l ->> 'url');
    end if;
  end loop;
  if exists (select 1 from public.kids_aulas where data = (d ->> 'data')::date and id is distinct from p_aula) then
    raise exception 'Já existe uma aula nessa data.';
  end if;
  if p_aula is null then
    insert into public.kids_aulas (data, titulo, referencia, objetivo, roteiro, pergunta, links, arquivo, arquivo_nome)
    values ((d ->> 'data')::date, trim(d ->> 'titulo'), nullif(trim(d ->> 'referencia'), ''), coalesce(trim(d ->> 'objetivo'), ''),
            coalesce(d ->> 'roteiro', ''), coalesce(trim(d ->> 'pergunta'), ''), v_links,
            nullif(d ->> 'arquivo', ''), nullif(d ->> 'arquivo_nome', ''))
    returning id into v_id;
  else
    update public.kids_aulas set data = (d ->> 'data')::date, titulo = trim(d ->> 'titulo'),
           referencia = nullif(trim(d ->> 'referencia'), ''), objetivo = coalesce(trim(d ->> 'objetivo'), ''),
           roteiro = coalesce(d ->> 'roteiro', ''), pergunta = coalesce(trim(d ->> 'pergunta'), ''), links = v_links,
           arquivo = nullif(d ->> 'arquivo', ''), arquivo_nome = nullif(d ->> 'arquivo_nome', '')
     where id = p_aula returning id into v_id;
    if v_id is null then
      raise exception 'Aula não encontrada.';
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.apagar_kids_aula(p_aula uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_arquivo text;
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids.' using errcode = '42501';
  end if;
  delete from public.kids_aulas where id = p_aula returning arquivo into v_arquivo;
  return v_arquivo; -- o app apaga o PDF do armazenamento
end $$;

create or replace function public.kids_configurar_aviso_pais(p_ligado boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.lidera_kids() then
    raise exception 'Só a liderança do Kids.' using errcode = '42501';
  end if;
  update public.configuracoes set valor = valor || jsonb_build_object('aviso_pais', p_ligado) where chave = 'kids';
  perform public.registrar_auditoria('configurar', 'configuracoes', 'kids',
    case when p_ligado then 'ligou o aviso "O que aprendeu hoje" para os pais' else 'desligou o aviso "O que aprendeu hoje" para os pais' end);
end $$;

-- ---------------------------------------------------------------------
-- Lembretes: sábado 18h para a equipe escalada; domingo 17h para os pais
-- (só com o aviso ligado). Rodam todo dia; cada aula avisa uma vez.
-- ---------------------------------------------------------------------
create or replace function public.agendar_avisos_kids(p_dia date default public.hoje_local())
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.kids_aulas;
  v_ids uuid[];
begin
  -- Véspera: aula de amanhã para quem está escalado no Kids amanhã
  select * into a from public.kids_aulas where data = p_dia + 1;
  if a.id is not null and not exists (select 1 from public.notificacoes where origem = 'kids_aula' and origem_id = a.id) then
    select array_agg(distinct s.pessoa_id) into v_ids
      from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
     where f.grupo_id = public.grupo_kids() and s.data = a.data and s.publicada and s.status <> 'recusou';
    if coalesce(cardinality(v_ids), 0) > 0 then
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
      values ('Aula do Kids amanhã', a.titulo || coalesce(' (' || a.referencia || ')', ''), '#/kids/aula/' || a.id,
              'pessoas', v_ids, 'kids_aula', a.id, ((p_dia + time '18:00') at time zone 'America/Sao_Paulo'));
    end if;
  end if;
  -- Dia da aula: o que as crianças aprenderam, para os pais
  select * into a from public.kids_aulas where data = p_dia;
  if a.id is not null and public.kids_aviso_pais_ligado()
     and not exists (select 1 from public.notificacoes where origem = 'kids_aprendeu' and origem_id = a.id) then
    select array_agg(distinct r) into v_ids
      from public.kids_presencas k
      join public.eventos e on e.id = k.evento_id and (e.inicio at time zone 'America/Sao_Paulo')::date = p_dia
      cross join lateral public.responsaveis_da_crianca(k.crianca_id) r
     where exists (select 1 from public.pessoas p where p.id = r and p.auth_user_id is not null);
    if coalesce(cardinality(v_ids), 0) > 0 then
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
      values ('O que aprenderam hoje no Kids', a.titulo || case when a.pergunta <> '' then '. Para conversar em casa: ' || a.pergunta else '' end,
              '#/kids/aula/' || a.id, 'pessoas', v_ids, 'kids_aprendeu', a.id,
              greatest(now(), (p_dia + time '17:00') at time zone 'America/Sao_Paulo'));
    end if;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 12:00 em Caçador (15:00 UTC): agenda o da véspera (18h) e o dos pais (17h)
    perform cron.schedule('avisos-kids', '0 15 * * *', 'select public.agendar_avisos_kids()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- "O que aprendeu hoje" na tela inicial do Kids (pais)
-- ---------------------------------------------------------------------
create or replace function public.kids_aprendeu()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'data', a.data, 'titulo', a.titulo, 'referencia', a.referencia,
           'pergunta', a.pergunta,
           'filhos', (select jsonb_agg(split_part(nome, ' ', 1) order by nome) from public.meus_filhos_no_dia(a.data)))
           order by a.data desc), '[]')
    from public.kids_aulas a
   where a.data between public.hoje_local() - 13 and public.hoje_local()
     and exists (select 1 from public.meus_filhos_no_dia(a.data))
$$;

-- Aula da semana para a equipe (a próxima a partir de hoje)
create or replace function public.kids_aula_semana()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.equipe_kids() then
    (select jsonb_build_object('id', a.id, 'data', a.data, 'titulo', a.titulo, 'referencia', a.referencia)
       from public.kids_aulas a where a.data >= public.hoje_local() order by a.data limit 1) end
$$;

-- Função "Recepção Kids" da escala (para ligar/desligar na configuração do Kids)
create or replace function public.kids_recepcao_escala()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.lidera_kids() then
    (select jsonb_build_object('id', f.id, 'ativo', f.ativo) from public.escala_funcoes f
      where f.grupo_id = public.grupo_kids() and f.nome = 'Recepção Kids') end
$$;

-- ---------------------------------------------------------------------
-- Notificações: equipe → Escalas; pais → categoria própria, que dá para desligar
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
    when 'repertorio' then 'escalas' when 'kids_aula' then 'escalas'
    when 'discipulado' then 'discipulado' when 'discipulado_lembrete' then 'discipulado'
    when 'raizes' then 'raizes' when 'raizes_sem_responsavel' then 'raizes' when 'raizes_lembrete' then 'raizes'
    when 'raizes_gc' then 'raizes'
    when 'trilho' then 'trilho' when 'trilho_pedido' then 'trilho' when 'trilho_apto' then 'trilho'
    when 'curso' then 'cursos'
    when 'devocional' then 'devocional' when 'devocional_autor' then 'devocional'
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    when 'kids_aprendeu' then 'kids_aulas'
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- PDF da aula: bucket privado; a equipe baixa, a liderança envia e apaga
-- ---------------------------------------------------------------------
create or replace function public.kids_arquivo_ver()
returns boolean language sql stable security definer set search_path = public as $$
  select public.equipe_kids()
$$;
create or replace function public.kids_arquivo_editar()
returns boolean language sql stable security definer set search_path = public as $$
  select public.lidera_kids()
$$;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('kids', 'kids', false, 10485760, array['application/pdf'])
    on conflict (id) do nothing;
    execute $p$create policy kids_arquivos_ver on storage.objects for select to authenticated
      using (bucket_id = 'kids' and public.kids_arquivo_ver())$p$;
    execute $p$create policy kids_arquivos_enviar on storage.objects for insert to authenticated
      with check (bucket_id = 'kids' and split_part(name, '/', 1) = 'aulas' and public.kids_arquivo_editar())$p$;
    execute $p$create policy kids_arquivos_apagar on storage.objects for delete to authenticated
      using (bucket_id = 'kids' and public.kids_arquivo_editar())$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.kids_aviso_pais_ligado(), public.meus_filhos_no_dia(date), public.kids_aula_json(public.kids_aulas),
  public.agendar_avisos_kids(date)
  from public, anon, authenticated;
revoke execute on function
  public.kids_aulas(int), public.kids_aula(uuid), public.salvar_kids_aula(uuid, jsonb), public.apagar_kids_aula(uuid),
  public.kids_configurar_aviso_pais(boolean), public.kids_aprendeu(), public.kids_aula_semana(),
  public.kids_arquivo_ver(), public.kids_arquivo_editar(), public.kids_recepcao_escala()
  from public, anon;
grant execute on function
  public.kids_aulas(int), public.kids_aula(uuid), public.salvar_kids_aula(uuid, jsonb), public.apagar_kids_aula(uuid),
  public.kids_configurar_aviso_pais(boolean), public.kids_aprendeu(), public.kids_aula_semana(),
  public.kids_arquivo_ver(), public.kids_arquivo_editar(), public.kids_recepcao_escala()
  to authenticated;
