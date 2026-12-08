-- =====================================================================
-- Fase 1C, Etapa 1 — Relatório de culto
-- Preenche e vê: a liderança (pastores, ADM e a liderança do Raízes) e o Boas-vindas.
-- Até as escalas (Etapa 3), "Boas-vindas" = quem serve no Raízes; depois, quem estiver escalado no culto.
-- Pessoas (adultos e crianças), tema, decisões (aceitar Jesus, batismo, reconciliação) e visitantes.
-- Visitantes e decisões com nome entram no acompanhamento do Raízes.
-- =====================================================================

create or replace function public.grupo_raizes()
returns uuid language sql stable security definer set search_path = public as $$
  select ((select valor from public.configuracoes where chave = 'raizes_grupo') #>> '{}')::uuid
$$;

create or replace function public.lidera_raizes()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.lidera_grupo(public.grupo_raizes()), false)
$$;

-- Serve no Raízes (participante ativo do ministério; o Boas-vindas faz parte dele)
create or replace function public.serve_raizes()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.participa_do_grupo(public.grupo_raizes()), false)
$$;

create or replace function public.ve_relatorios_culto()
returns boolean language sql stable security definer set search_path = public as $$
  select public.lidera_raizes() or public.serve_raizes() or public.tem_papel_minimo('pastor')
$$;

-- Posso preencher o relatório deste culto?
create or replace function public.pode_relatar_culto(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.ve_relatorios_culto()
     and exists (select 1 from public.eventos e where e.id = p_evento and e.tipo = 'culto' and not e.cancelado
                   and (e.inicio at time zone 'America/Sao_Paulo')::date <= public.hoje_local())
$$;


create table public.culto_relatorios (
  id               uuid primary key default gen_random_uuid(),
  evento_id        uuid not null unique references public.eventos (id) on delete cascade,
  adultos          int not null default 0 check (adultos between 0 and 100000),
  criancas         int not null default 0 check (criancas between 0 and 100000),
  tema             text not null default '' check (length(tema) <= 200),
  ministrou        text not null default '' check (length(ministrou) <= 120),
  aceitaram_jesus  int not null default 0 check (aceitaram_jesus between 0 and 10000),
  batismos         int not null default 0 check (batismos between 0 and 10000),
  reconciliacoes   int not null default 0 check (reconciliacoes between 0 and 10000),
  observacoes      text not null default '' check (length(observacoes) <= 2000),
  preenchido_por   uuid references public.pessoas (id) on delete set null,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create trigger culto_relatorios_atualizado before update on public.culto_relatorios
  for each row execute function public.tocar_atualizado_em();
alter table public.culto_relatorios enable row level security;
create policy culto_relatorios_ver on public.culto_relatorios for select using (public.ve_relatorios_culto());
grant select on public.culto_relatorios to authenticated;

-- Visitantes e decisões vindos do culto entram no Raízes
alter table public.raizes_visitantes drop constraint raizes_visitantes_origem_check;
alter table public.raizes_visitantes add constraint raizes_visitantes_origem_check check (origem in ('cartao', 'gc', 'culto'));
alter table public.raizes_visitantes add column evento_id uuid references public.eventos (id) on delete set null;
alter table public.raizes_visitantes add column culto_relatorio_id uuid references public.culto_relatorios (id) on delete set null;
alter table public.raizes_visitantes add column decisao text
  check (decisao is null or decisao in ('aceitou_jesus', 'batismo', 'reconciliacao'));

-- ---------------------------------------------------------------------
-- Salvar (cria ou atualiza). Visitantes novos são acrescentados (sem repetir o mesmo nome).
-- Os números de decisões nunca ficam menores que os nomes informados.
-- ---------------------------------------------------------------------
create or replace function public.salvar_relatorio_culto(p_evento uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v jsonb; d jsonb := coalesce(p_dados, '{}'::jsonb); v_nome text; v_decisao text;
        n_jesus int; n_batismo int; n_recon int;
begin
  if not public.pode_relatar_culto(p_evento) then
    raise exception 'Só a liderança e o Boas-vindas (Raízes) preenchem o relatório, a partir do dia do culto.' using errcode = '42501';
  end if;
  for v in select * from jsonb_array_elements(coalesce(d->'visitantes', '[]'::jsonb)) loop
    if length(trim(coalesce(v->>'nome', ''))) < 2 then raise exception 'Informe o nome de cada visitante.'; end if;
    if v->>'decisao' is not null and v->>'decisao' not in ('aceitou_jesus', 'batismo', 'reconciliacao') then
      raise exception 'Decisão inválida.';
    end if;
  end loop;

  insert into public.culto_relatorios (evento_id, preenchido_por) values (p_evento, public.eu())
    on conflict (evento_id) do nothing;
  select id into v_id from public.culto_relatorios where evento_id = p_evento;

  for v in select * from jsonb_array_elements(coalesce(d->'visitantes', '[]'::jsonb)) loop
    v_nome := left(regexp_replace(trim(v->>'nome'), '\s+', ' ', 'g'), 120);
    v_decisao := nullif(v->>'decisao', '');
    if not exists (select 1 from public.raizes_visitantes where culto_relatorio_id = v_id and lower(nome) = lower(v_nome)) then
      insert into public.raizes_visitantes (nome, celular, origem, evento_id, culto_relatorio_id, registrado_por,
                                            primeira_vez, quer_gc, decisao, pedido_oracao)
      values (v_nome, nullif(left(trim(coalesce(v->>'celular', '')), 20), ''), 'culto', p_evento, v_id, public.eu(),
              (v->>'primeira_vez')::boolean, coalesce((v->>'quer_gc')::boolean, false), v_decisao,
              nullif(left(trim(coalesce(v->>'pedido_oracao', '')), 2000), ''));
    end if;
  end loop;

  select count(*) filter (where decisao = 'aceitou_jesus'), count(*) filter (where decisao = 'batismo'),
         count(*) filter (where decisao = 'reconciliacao')
    into n_jesus, n_batismo, n_recon
    from public.raizes_visitantes where culto_relatorio_id = v_id;

  update public.culto_relatorios set
    adultos = greatest(coalesce((d->>'adultos')::int, 0), 0),
    criancas = greatest(coalesce((d->>'criancas')::int, 0), 0),
    tema = left(trim(coalesce(d->>'tema', '')), 200),
    ministrou = left(trim(coalesce(d->>'ministrou', '')), 120),
    aceitaram_jesus = greatest(coalesce((d->>'aceitaram_jesus')::int, 0), n_jesus),
    batismos = greatest(coalesce((d->>'batismos')::int, 0), n_batismo),
    reconciliacoes = greatest(coalesce((d->>'reconciliacoes')::int, 0), n_recon),
    observacoes = left(trim(coalesce(d->>'observacoes', '')), 2000),
    preenchido_por = public.eu()
  where id = v_id;
  return v_id;
end $$;

-- Um relatório (com os visitantes registrados nele)
create or replace function public.relatorio_culto(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.ve_relatorios_culto() then null else jsonb_build_object(
    'pode_preencher', public.pode_relatar_culto(p_evento),
    'relatorio', (select to_jsonb(r) || jsonb_build_object('preenchido_por_nome', (select nome from public.pessoas where id = r.preenchido_por))
                    from public.culto_relatorios r where r.evento_id = p_evento),
    'visitantes', coalesce((select jsonb_agg(jsonb_build_object('nome', v.nome, 'celular', v.celular, 'decisao', v.decisao,
                                                                'primeira_vez', v.primeira_vez, 'quer_gc', v.quer_gc) order by v.criado_em)
                              from public.raizes_visitantes v
                              join public.culto_relatorios r on r.id = v.culto_relatorio_id
                             where r.evento_id = p_evento), '[]'::jsonb)) end
$$;

-- Cultos de um período, com ou sem relatório (para a lista e os totais)
create or replace function public.relatorios_culto(p_de date, p_ate date)
returns table (evento_id uuid, titulo text, inicio timestamptz, relatorio_id uuid, adultos int, criancas int, tema text,
               aceitaram_jesus int, batismos int, reconciliacoes int, visitantes int)
language sql stable security definer set search_path = public as $$
  select e.id, e.titulo, e.inicio, r.id, r.adultos, r.criancas, r.tema, r.aceitaram_jesus, r.batismos, r.reconciliacoes,
         (select count(*)::int from public.raizes_visitantes v where v.culto_relatorio_id = r.id)
    from public.eventos e
    left join public.culto_relatorios r on r.evento_id = e.id
   where public.ve_relatorios_culto() and e.tipo = 'culto' and not e.cancelado
     and (e.inicio at time zone 'America/Sao_Paulo')::date between p_de and least(p_ate, public.hoje_local())
   order by e.inicio desc
$$;

-- Para o Início de quem é do Raízes (liderança e Boas-vindas): cultos de domingo dos últimos 3 dias ainda sem relatório
-- (as reuniões de oração podem ter relatório, mas não ficam cobrando)
create or replace function public.relatorios_culto_pendentes()
returns table (evento_id uuid, titulo text, inicio timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.titulo, e.inicio from public.eventos e
   where (public.lidera_raizes() or public.serve_raizes()) and e.tipo = 'culto' and not e.cancelado
     and extract(dow from e.inicio at time zone 'America/Sao_Paulo') = 0
     and e.fim < now() and e.inicio > now() - interval '3 days'
     and not exists (select 1 from public.culto_relatorios r where r.evento_id = e.id)
   order by e.inicio
$$;

-- Lista do Raízes: agora também com o culto e a decisão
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
      'culto', case when e.id is not null then e.titulo || ' · ' || to_char(e.inicio at time zone 'America/Sao_Paulo', 'DD/MM') end,
      'decisao', v.decisao,
      'criado_em', v.criado_em, 'contato_em', v.contato_em,
      'contato_por', (select nome from public.pessoas where id = v.contato_por),
      'registrado_por', (select nome from public.pessoas where id = v.registrado_por))
    order by v.etapa = 'arquivado', v.etapa <> 'novo', v.criado_em desc)
    from public.raizes_visitantes v
    left join public.bairros b on b.id = v.bairro_id
    left join public.grupos g on g.id = v.grupo_id
    left join public.eventos e on e.id = v.evento_id), '[]'::jsonb);
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.grupo_raizes(), public.lidera_raizes(), public.serve_raizes(), public.pode_relatar_culto(uuid), public.ve_relatorios_culto(),
  public.salvar_relatorio_culto(uuid, jsonb), public.relatorio_culto(uuid), public.relatorios_culto(date, date),
  public.relatorios_culto_pendentes()
  from public, anon;
grant execute on function
  public.lidera_raizes(), public.serve_raizes(), public.pode_relatar_culto(uuid), public.ve_relatorios_culto(),
  public.salvar_relatorio_culto(uuid, jsonb), public.relatorio_culto(uuid), public.relatorios_culto(date, date),
  public.relatorios_culto_pendentes()
  to authenticated;
revoke execute on function public.grupo_raizes() from authenticated;
