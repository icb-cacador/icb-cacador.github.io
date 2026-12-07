-- =====================================================================
-- ICB Caçador — Fase 1A, Etapa 3: Relatório semanal do GC,
-- material da semana e cartão do visitante (Raízes).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Ajudantes
-- ---------------------------------------------------------------------
-- Segunda-feira da semana de uma data (as semanas vão de segunda a domingo)
create or replace function public.segunda_da_semana(d date)
returns date language sql immutable as $$
  select date_trunc('week', d)::date
$$;

-- Data do último encontro de um GC (pelo dia da semana); sem dia → hoje
create or replace function public.ultimo_encontro(g uuid)
returns date language sql stable security definer set search_path = public as $$
  select case when dia_semana is null then current_date
              else current_date - ((extract(dow from current_date)::int - dia_semana + 7) % 7) end
  from public.grupos where id = g
$$;

-- ---------------------------------------------------------------------
-- Material da semana (tema do estudo dos Grupos da Casa)
-- ---------------------------------------------------------------------
create table public.gc_materiais (
  id            uuid primary key default gen_random_uuid(),
  semana        date not null unique check (extract(isodow from semana) = 1),
  tema          text not null check (length(trim(tema)) > 0),
  referencia    text,      -- ex.: "Jo 15.1-8"
  link          text check (link is null or link ~ '^https://'),
  criado_por    uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger gc_materiais_atualizado before update on public.gc_materiais
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- Relatório semanal
-- ---------------------------------------------------------------------
create table public.gc_relatorios (
  id             uuid primary key default gen_random_uuid(),
  grupo_id       uuid not null references public.grupos (id) on delete cascade,
  semana         date not null check (extract(isodow from semana) = 1),
  houve_encontro boolean not null,
  data_encontro  date,
  justificativa  text,
  tema           text,
  testemunhos    text,  -- testemunhos e pedidos de oração
  cuidado        text,  -- observações de cuidado: só liderança, supervisão e pastores
  enviado_por    uuid references public.pessoas (id) on delete set null,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  unique (grupo_id, semana),
  check (houve_encontro and data_encontro is not null and justificativa is null
         or not houve_encontro and nullif(trim(justificativa), '') is not null and data_encontro is null),
  check (data_encontro is null or data_encontro between semana and semana + 6)
);
create index gc_relatorios_semana_idx on public.gc_relatorios (semana);
create trigger gc_relatorios_atualizado before update on public.gc_relatorios
  for each row execute function public.tocar_atualizado_em();

create table public.gc_presencas (
  relatorio_id uuid not null references public.gc_relatorios (id) on delete cascade,
  pessoa_id    uuid not null references public.pessoas (id) on delete cascade,
  primary key (relatorio_id, pessoa_id)
);
create index gc_presencas_pessoa_idx on public.gc_presencas (pessoa_id);

-- ---------------------------------------------------------------------
-- Raízes: visitantes (cartão do visitante e visitantes dos GCs).
-- O funil completo (responsável, etapas, kanban) vem na Fase 2.
-- ---------------------------------------------------------------------
create table public.raizes_visitantes (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null check (length(trim(nome)) between 2 and 120),
  celular        text check (celular is null or length(celular) <= 20),
  bairro_id      uuid references public.bairros (id) on delete set null,
  como_conheceu  text check (como_conheceu is null or length(como_conheceu) <= 80),
  primeira_vez   boolean,
  quer_gc        boolean not null default false,
  pedido_oracao  text check (pedido_oracao is null or length(pedido_oracao) <= 2000),
  origem         text not null check (origem in ('cartao', 'gc')),
  grupo_id       uuid references public.grupos (id) on delete set null,   -- GC onde visitou
  relatorio_id   uuid references public.gc_relatorios (id) on delete set null,
  registrado_por uuid references public.pessoas (id) on delete set null,
  etapa          text not null default 'novo'
                 check (etapa in ('novo', 'contato', 'visitou_gc', 'discipulado', 'curso_membresia', 'membro', 'arquivado')),
  contato_em     timestamptz,
  contato_por    uuid references public.pessoas (id) on delete set null,
  observacoes    text,
  consentiu_em   timestamptz,
  termos_versao  text,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index raizes_visitantes_etapa_idx on public.raizes_visitantes (etapa, criado_em desc);
create index raizes_visitantes_celular_idx on public.raizes_visitantes (celular);
create trigger raizes_visitantes_atualizado before update on public.raizes_visitantes
  for each row execute function public.tocar_atualizado_em();

-- Ministério Raízes (o ADM pode trocar em configurações)
insert into public.configuracoes (chave, valor, descricao, publico)
select 'raizes_grupo', to_jsonb(id::text), 'Ministério que cuida dos visitantes (Raízes).', false
  from public.grupos where tipo = 'ministerio' and nome = 'Raízes' order by criado_em limit 1;

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('justificativas_gc', '["Feriado", "Chuva ou frio", "Líder indisponível", "Evento da igreja", "Outro"]',
   'Motivos sugeridos quando não houve encontro do Grupo da Casa.', false);

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('relatorios', 'ver',     '{pastor,adm}', '{}', 'Ver os relatórios de todos os Grupos da Casa'),
  ('materiais', 'editar',   '{pastor,adm}', '{}', 'Cadastrar o tema e o material da semana dos Grupos da Casa'),
  ('raizes', 'ver',         '{pastor,adm}', '{}', 'Ver e acompanhar os visitantes (além de quem serve no Raízes)');

-- Sirvo no Raízes (ou tenho a permissão)?
create or replace function public.atende_raizes()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_permissao('raizes', 'ver')
      or coalesce(public.participa_do_grupo(((select valor from public.configuracoes where chave = 'raizes_grupo') #>> '{}')::uuid), false)
$$;

-- Vejo os relatórios deste grupo?
create or replace function public.ve_relatorios(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.lidera_grupo(g) or public.tem_permissao('relatorios', 'ver')
$$;

-- =====================================================================
-- RLS (escrita só pelas RPCs; leitura conforme o papel)
-- =====================================================================
alter table public.gc_materiais      enable row level security;
alter table public.gc_relatorios     enable row level security;
alter table public.gc_presencas      enable row level security;
alter table public.raizes_visitantes enable row level security;

create policy gc_materiais_ler on public.gc_materiais for select using (public.tem_papel_minimo('visitante'));
create policy gc_materiais_editar on public.gc_materiais for all
  using (public.tem_permissao('materiais', 'editar')) with check (public.tem_permissao('materiais', 'editar'));

create policy gc_relatorios_ver on public.gc_relatorios for select using (public.ve_relatorios(grupo_id));
create policy gc_presencas_ver on public.gc_presencas for select
  using (pessoa_id = public.eu() or exists (select 1 from public.gc_relatorios r where r.id = relatorio_id and public.ve_relatorios(r.grupo_id)));

create policy raizes_ver on public.raizes_visitantes for select
  using (public.atende_raizes() or (grupo_id is not null and public.lidera_grupo(grupo_id)));

grant select on public.gc_materiais, public.gc_relatorios, public.gc_presencas, public.raizes_visitantes to authenticated;
grant insert, update, delete on public.gc_materiais to authenticated;

create trigger auditar_gc_materiais after insert or update or delete on public.gc_materiais
  for each row execute function public.auditar_alteracao();
create trigger auditar_gc_relatorios after insert or update or delete on public.gc_relatorios
  for each row execute function public.auditar_alteracao();
create trigger auditar_raizes_visitantes after update or delete on public.raizes_visitantes
  for each row execute function public.auditar_alteracao();

-- =====================================================================
-- RPCs — relatório
-- =====================================================================

-- Dados para preencher (ou editar) o relatório de uma semana.
-- Semana nula → a semana do último encontro do grupo.
create or replace function public.relatorio_gc(p_grupo uuid, p_semana date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_semana date;
  r public.gc_relatorios;
begin
  if not public.ve_relatorios(p_grupo) then
    raise exception 'Só a liderança do grupo, a supervisão e os pastores veem os relatórios.' using errcode = '42501';
  end if;
  v_semana := public.segunda_da_semana(coalesce(p_semana, public.ultimo_encontro(p_grupo)));
  select * into r from public.gc_relatorios where grupo_id = p_grupo and semana = v_semana;
  return jsonb_build_object(
    'semana', v_semana,
    'data_sugerida', least(current_date, v_semana + coalesce(
        ((select dia_semana from public.grupos where id = p_grupo) + 6) % 7, current_date - v_semana)),
    'pode_editar', public.lidera_grupo(p_grupo) or public.tem_permissao('grupos', 'gerir'),
    'material', (select jsonb_build_object('tema', m.tema, 'referencia', m.referencia, 'link', m.link)
                   from public.gc_materiais m where m.semana = v_semana),
    'justificativas', (select valor from public.configuracoes where chave = 'justificativas_gc'),
    'participantes', coalesce((
      select jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', p.nome, 'foto_url', p.foto_url) order by p.nome)
      from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id
      where gm.grupo_id = p_grupo and gm.status = 'ativo' and p.ativo
        and coalesce(gm.entrou_em, v_semana) <= v_semana + 6
        and (gm.saiu_em is null or gm.saiu_em >= v_semana)), '[]'::jsonb),
    'relatorio', case when r.id is null then null else jsonb_build_object(
      'id', r.id, 'houve_encontro', r.houve_encontro, 'data_encontro', r.data_encontro,
      'justificativa', r.justificativa, 'tema', r.tema, 'testemunhos', r.testemunhos, 'cuidado', r.cuidado,
      'enviado_por', (select nome from public.pessoas where id = r.enviado_por), 'atualizado_em', r.atualizado_em,
      'presentes', coalesce((select jsonb_agg(pessoa_id) from public.gc_presencas where relatorio_id = r.id), '[]'::jsonb),
      'visitantes', coalesce((select jsonb_agg(jsonb_build_object('nome', v.nome, 'celular', v.celular) order by v.criado_em)
                              from public.raizes_visitantes v where v.relatorio_id = r.id), '[]'::jsonb)) end
  );
end $$;

-- Salva (ou corrige) o relatório. Pode ser reenviado: substitui presença e
-- não duplica visitantes (mesmo nome no mesmo relatório).
create or replace function public.salvar_relatorio_gc(p_grupo uuid, p_semana date, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d jsonb := coalesce(p_dados, '{}');
  v_semana date := public.segunda_da_semana(p_semana);
  v_houve boolean := coalesce((d->>'houve_encontro')::boolean, true);
  v_data date := nullif(d->>'data_encontro', '')::date;
  v_id uuid;
  v jsonb;
begin
  if not (public.lidera_grupo(p_grupo) or public.tem_permissao('grupos', 'gerir')) then
    raise exception 'Só a liderança do grupo pode enviar o relatório.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.grupos where id = p_grupo and tipo = 'grupo_da_casa') then
    raise exception 'Grupo da Casa não encontrado.';
  end if;
  if v_semana is null or v_semana > public.segunda_da_semana(current_date) then
    raise exception 'Não dá para enviar relatório de uma semana que ainda não começou.';
  end if;
  if v_houve then
    if v_data is null then raise exception 'Informe a data do encontro.'; end if;
    if v_data > current_date then raise exception 'A data do encontro não pode ser no futuro.'; end if;
    if v_data not between v_semana and v_semana + 6 then raise exception 'A data do encontro precisa ser dentro da semana escolhida.'; end if;
  elsif nullif(trim(d->>'justificativa'), '') is null then
    raise exception 'Conte o motivo de não ter havido encontro.';
  end if;

  insert into public.gc_relatorios as r (grupo_id, semana, houve_encontro, data_encontro, justificativa, tema, testemunhos, cuidado, enviado_por)
  values (p_grupo, v_semana, v_houve, case when v_houve then v_data end,
          case when not v_houve then trim(d->>'justificativa') end,
          case when v_houve then nullif(trim(d->>'tema'), '') end,
          nullif(trim(d->>'testemunhos'), ''), nullif(trim(d->>'cuidado'), ''), public.eu())
  on conflict (grupo_id, semana) do update set
    houve_encontro = excluded.houve_encontro, data_encontro = excluded.data_encontro,
    justificativa = excluded.justificativa, tema = excluded.tema, testemunhos = excluded.testemunhos,
    cuidado = excluded.cuidado, enviado_por = excluded.enviado_por
  returning r.id into v_id;

  -- Presença: só participantes do grupo naquela semana
  delete from public.gc_presencas where relatorio_id = v_id;
  if v_houve then
    insert into public.gc_presencas (relatorio_id, pessoa_id)
    select distinct v_id, x::uuid from jsonb_array_elements_text(coalesce(d->'presentes', '[]')) x
     where exists (select 1 from public.grupo_membros gm where gm.grupo_id = p_grupo and gm.pessoa_id = x::uuid
                     and gm.status = 'ativo' and (gm.saiu_em is null or gm.saiu_em >= v_semana));

    -- Visitantes do encontro → Raízes
    for v in select * from jsonb_array_elements(coalesce(d->'visitantes', '[]')) loop
      if nullif(trim(v->>'nome'), '') is not null and not exists (
           select 1 from public.raizes_visitantes where relatorio_id = v_id and lower(nome) = lower(trim(v->>'nome'))) then
        insert into public.raizes_visitantes (nome, celular, origem, grupo_id, relatorio_id, registrado_por, primeira_vez)
        values (trim(v->>'nome'), nullif(trim(v->>'celular'), ''), 'gc', p_grupo, v_id, public.eu(), true);
      end if;
    end loop;
  end if;
  return v_id;
end $$;

-- Histórico de relatórios de um GC
create or replace function public.relatorios_gc(p_grupo uuid, p_limite int default 12)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_relatorios(p_grupo) then
    raise exception 'Só a liderança do grupo, a supervisão e os pastores veem os relatórios.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(x order by x->>'semana' desc) from (
    select jsonb_build_object(
      'semana', r.semana, 'houve_encontro', r.houve_encontro, 'data_encontro', r.data_encontro,
      'justificativa', r.justificativa, 'tema', r.tema, 'testemunhos', r.testemunhos, 'cuidado', r.cuidado,
      'presentes', (select count(*) from public.gc_presencas where relatorio_id = r.id),
      'visitantes', (select count(*) from public.raizes_visitantes where relatorio_id = r.id),
      'enviado_por', (select nome from public.pessoas where id = r.enviado_por)) x
    from public.gc_relatorios r where r.grupo_id = p_grupo
    order by r.semana desc limit greatest(1, least(p_limite, 104))) s), '[]'::jsonb);
end $$;

-- Situação dos relatórios dos GCs que eu acompanho (semana do último encontro de cada um)
create or replace function public.situacao_relatorios()
returns table (grupo_id uuid, semana date, situacao text, presentes int, participantes int)
language sql stable security definer set search_path = public as $$
  select g.id, s.semana,
         case when r.id is null then 'pendente' when r.houve_encontro then 'enviado' else 'sem_encontro' end,
         (select count(*)::int from public.gc_presencas p where p.relatorio_id = r.id),
         (select count(*)::int from public.grupo_membros gm where gm.grupo_id = g.id and gm.status = 'ativo' and gm.saiu_em is null)
    from public.grupos g
    cross join lateral (select public.segunda_da_semana(public.ultimo_encontro(g.id)) semana) s
    left join public.gc_relatorios r on r.grupo_id = g.id and r.semana = s.semana
   where g.tipo = 'grupo_da_casa' and g.ativo and g.status <> 'pausado' and public.ve_relatorios(g.id)
$$;

-- =====================================================================
-- RPCs — material da semana (leitura pública aos logados pela tabela)
-- =====================================================================
create or replace function public.material_da_semana(p_data date default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('semana', m.semana, 'tema', m.tema, 'referencia', m.referencia, 'link', m.link)
    from public.gc_materiais m
   where m.semana = public.segunda_da_semana(coalesce(p_data, current_date))
$$;

-- =====================================================================
-- RPCs — cartão do visitante (sem login) e Raízes
-- =====================================================================
create or replace function public.registrar_visitante(p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  d jsonb := coalesce(p_dados, '{}');
  v_nome text := trim(d->>'nome');
  v_cel text := nullif(regexp_replace(coalesce(d->>'celular', ''), '\D', '', 'g'), '');
  v_bairro uuid;
  v_existente uuid;
begin
  -- Robôs preenchem o campo escondido: fingimos que deu certo
  if nullif(d->>'site', '') is not null then return; end if;
  if coalesce((d->>'aceite')::boolean, false) is not true then
    raise exception 'Para enviar, é preciso concordar com a Política de Privacidade.';
  end if;
  if v_nome is null or length(v_nome) < 2 then raise exception 'Informe o seu nome.'; end if;
  if length(v_nome) > 120 then raise exception 'Nome muito longo.'; end if;
  if v_cel is null or length(v_cel) not between 10 and 11 then
    raise exception 'Informe um celular com DDD, por exemplo (49) 99999-9999.';
  end if;
  if (select count(*) from public.raizes_visitantes where origem = 'cartao' and criado_em > now() - interval '1 hour') >= 300 then
    raise exception 'Muitos cadastros agora. Tente de novo em alguns minutos.';
  end if;
  select id into v_bairro from public.bairros where id = nullif(d->>'bairro_id', '')::uuid;
  v_cel := case when length(v_cel) = 11
                then format('(%s) %s-%s', substr(v_cel, 1, 2), substr(v_cel, 3, 5), substr(v_cel, 8))
                else format('(%s) %s-%s', substr(v_cel, 1, 2), substr(v_cel, 3, 4), substr(v_cel, 7)) end;

  -- Mesmo celular nas últimas 12 horas: atualiza em vez de duplicar
  select id into v_existente from public.raizes_visitantes
   where celular = v_cel and origem = 'cartao' and criado_em > now() - interval '12 hours'
   order by criado_em desc limit 1;
  if v_existente is not null then
    update public.raizes_visitantes set
      nome = v_nome, bairro_id = coalesce(v_bairro, bairro_id),
      como_conheceu = coalesce(left(nullif(d->>'como_conheceu', ''), 80), como_conheceu),
      quer_gc = coalesce((d->>'quer_gc')::boolean, quer_gc),
      pedido_oracao = coalesce(left(nullif(trim(d->>'pedido_oracao'), ''), 2000), pedido_oracao)
     where id = v_existente;
    return;
  end if;
  insert into public.raizes_visitantes (nome, celular, bairro_id, como_conheceu, primeira_vez, quer_gc, pedido_oracao,
                                        origem, consentiu_em, termos_versao, registrado_por)
  values (v_nome, v_cel, v_bairro, left(nullif(d->>'como_conheceu', ''), 80), (d->>'primeira_vez')::boolean,
          coalesce((d->>'quer_gc')::boolean, false), left(nullif(trim(d->>'pedido_oracao'), ''), 2000),
          'cartao', now(), (select valor #>> '{}' from public.configuracoes where chave = 'versao_termos'), public.eu());
end $$;

-- Lista do Raízes (quem serve no Raízes e pastores)
create or replace function public.raizes_lista()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.atende_raizes() then
    raise exception 'Esta lista é para quem serve no Ministério Raízes.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', v.id, 'nome', v.nome, 'celular', v.celular, 'bairro', b.nome, 'como_conheceu', v.como_conheceu,
      'primeira_vez', v.primeira_vez, 'quer_gc', v.quer_gc, 'pedido_oracao', v.pedido_oracao,
      'origem', v.origem, 'gc', g.nome, 'etapa', v.etapa, 'observacoes', v.observacoes,
      'criado_em', v.criado_em, 'contato_em', v.contato_em,
      'contato_por', (select nome from public.pessoas where id = v.contato_por),
      'registrado_por', (select nome from public.pessoas where id = v.registrado_por))
    order by v.etapa = 'arquivado', v.etapa <> 'novo', v.criado_em desc)
    from public.raizes_visitantes v
    left join public.bairros b on b.id = v.bairro_id
    left join public.grupos g on g.id = v.grupo_id), '[]'::jsonb);
end $$;

create or replace function public.atualizar_visitante(p_id uuid, p_etapa text default null, p_observacoes text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.atende_raizes() then
    raise exception 'Só quem serve no Ministério Raízes pode atualizar visitantes.' using errcode = '42501';
  end if;
  if p_etapa is not null and p_etapa not in ('novo', 'contato', 'visitou_gc', 'discipulado', 'curso_membresia', 'membro', 'arquivado') then
    raise exception 'Etapa inválida.';
  end if;
  update public.raizes_visitantes set
    etapa = coalesce(p_etapa, etapa),
    observacoes = case when p_observacoes is null then observacoes else nullif(trim(p_observacoes), '') end,
    contato_em = case when p_etapa is not null and p_etapa <> 'novo' and contato_em is null then now()
                      when p_etapa = 'novo' then null else contato_em end,
    contato_por = case when p_etapa is not null and p_etapa <> 'novo' and contato_em is null then public.eu()
                       when p_etapa = 'novo' then null else contato_por end
  where id = p_id;
  if not found then raise exception 'Visitante não encontrado.'; end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.segunda_da_semana(date), public.ultimo_encontro(uuid), public.atende_raizes(), public.ve_relatorios(uuid),
  public.relatorio_gc(uuid, date), public.salvar_relatorio_gc(uuid, date, jsonb), public.relatorios_gc(uuid, int),
  public.situacao_relatorios(), public.material_da_semana(date), public.registrar_visitante(jsonb),
  public.raizes_lista(), public.atualizar_visitante(uuid, text, text)
  from public, anon;
grant execute on function
  public.segunda_da_semana(date), public.ultimo_encontro(uuid), public.atende_raizes(), public.ve_relatorios(uuid),
  public.relatorio_gc(uuid, date), public.salvar_relatorio_gc(uuid, date, jsonb), public.relatorios_gc(uuid, int),
  public.situacao_relatorios(), public.material_da_semana(date), public.registrar_visitante(jsonb),
  public.raizes_lista(), public.atualizar_visitante(uuid, text, text)
  to authenticated;
-- O cartão do visitante funciona sem login
grant execute on function public.registrar_visitante(jsonb) to anon;
