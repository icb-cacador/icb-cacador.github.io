-- =====================================================================
-- Fase 1C, Etapa 2 — Inscrições em eventos e Pix com conferência manual
-- Quem se inscreve: qualquer pessoa logada que vê o evento; inscreve junto cônjuge e filhos
-- (família cadastrada) e convidados só pelo nome.
-- Valor: adulto + criança (opcional, até uma idade). Vagas esgotadas: encerra.
-- Pagamento: Pix estático (QR com valor); a tesouraria anexa o comprovante, confere o nome
-- e marca como pago. Também marcam: pastores, ADM e quem gere o evento (criador/responsável).
-- =====================================================================

-- Configuração do evento
alter table public.eventos
  add column inscricoes     boolean not null default false,
  add column vagas          int check (vagas is null or vagas between 1 and 100000),
  add column inscricao_ate  timestamptz,
  add column valor_adulto   numeric(10,2) not null default 0 check (valor_adulto between 0 and 100000),
  add column valor_crianca  numeric(10,2) check (valor_crianca is null or valor_crianca between 0 and 100000),
  add column idade_crianca  int not null default 12 check (idade_crianca between 0 and 17),
  add column perguntas      jsonb not null default '[]'::jsonb check (jsonb_typeof(perguntas) = 'array');

-- Dados do Pix da igreja (editáveis pelo ADM em Cadastro e privacidade)
insert into public.configuracoes (chave, valor, descricao) values
  ('pix', '{"chave": "contato.icbcacador@gmail.com", "recebedor": "Associacao Evangelica Casa da Bencao", "cidade": "CACADOR"}',
   'Pix da igreja: chave, nome do recebedor (igual ao banco) e cidade')
on conflict (chave) do nothing;

-- Tesouraria: confere pagamentos de qualquer evento
insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('financeiro', 'conferir', '{pastor,adm}', '{tesoureiro}', 'Conferir pagamentos de inscrições (anexar comprovante e marcar como pago)')
on conflict do nothing;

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
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.inscricoes (
  id             uuid primary key default gen_random_uuid(),
  evento_id      uuid not null references public.eventos (id) on delete cascade,
  responsavel_id uuid not null references public.pessoas (id) on delete cascade,
  status         text not null default 'ativa' check (status in ('ativa', 'cancelada')),
  valor_total    numeric(10,2) not null default 0 check (valor_total >= 0),
  pagamento      text not null check (pagamento in ('gratis', 'pendente', 'pago')),
  pago_em        timestamptz,
  pago_por       uuid references public.pessoas (id) on delete set null,
  comprovante    text,
  obs_pagamento  text not null default '' check (length(obs_pagamento) <= 500),
  respostas      jsonb not null default '{}'::jsonb,
  criado_em      timestamptz not null default now(),
  cancelada_em   timestamptz,
  cancelada_por  uuid references public.pessoas (id) on delete set null
);
create unique index inscricoes_uma_ativa on public.inscricoes (evento_id, responsavel_id) where status = 'ativa';
create index inscricoes_evento_idx on public.inscricoes (evento_id);
create index inscricoes_pendentes_idx on public.inscricoes (pagamento) where status = 'ativa' and pagamento = 'pendente';

create table public.inscricao_pessoas (
  id            uuid primary key default gen_random_uuid(),
  inscricao_id  uuid not null references public.inscricoes (id) on delete cascade,
  pessoa_id     uuid references public.pessoas (id) on delete set null,
  nome          text not null check (length(nome) between 2 and 120),
  crianca       boolean not null default false,
  valor         numeric(10,2) not null default 0
);
create index inscricao_pessoas_inscricao_idx on public.inscricao_pessoas (inscricao_id);
create index inscricao_pessoas_pessoa_idx on public.inscricao_pessoas (pessoa_id);

-- ---------------------------------------------------------------------
-- Quem gere as inscrições de um evento / quem confere pagamentos
-- ---------------------------------------------------------------------
create or replace function public.gere_inscricoes(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.eventos e where e.id = p_evento
                   and public.edita_evento(e.criado_por, e.responsavel_id, e.fixo_id))
$$;

create or replace function public.confere_pagamento(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_permissao('financeiro', 'conferir') or public.gere_inscricoes(p_evento)
$$;

alter table public.inscricoes enable row level security;
alter table public.inscricao_pessoas enable row level security;
create policy inscricoes_ver on public.inscricoes for select
  using (responsavel_id = public.eu() or public.confere_pagamento(evento_id));
create policy inscricao_pessoas_ver on public.inscricao_pessoas for select
  using (exists (select 1 from public.inscricoes i where i.id = inscricao_id
                   and (i.responsavel_id = public.eu() or public.confere_pagamento(i.evento_id))));
grant select on public.inscricoes, public.inscricao_pessoas to authenticated;

-- ---------------------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------------------
-- É criança no dia do evento? (pela data de nascimento; sem data, pelo cadastro)
create or replace function public.crianca_no_evento(p_pessoa uuid, e public.eventos)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select extract(year from age((e.inicio at time zone 'America/Sao_Paulo')::date, p.nascimento)) <= e.idade_crianca
       from public.pessoas p where p.id = p_pessoa and p.nascimento is not null),
    (select p.crianca from public.pessoas p where p.id = p_pessoa), false)
$$;

create or replace function public.valor_inscrito(e public.eventos, p_crianca boolean)
returns numeric language sql immutable as $$
  select case when p_crianca then coalesce(e.valor_crianca, e.valor_adulto) else e.valor_adulto end
$$;

create or replace function public.ocupadas(p_evento uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.inscricao_pessoas ip join public.inscricoes i on i.id = ip.inscricao_id
   where i.evento_id = p_evento and i.status = 'ativa'
$$;

-- Posso inscrever esta pessoa? Eu, o cônjuge (responsável ativo da mesma família) e os filhos.
create or replace function public.posso_inscrever(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p = public.eu() or exists (
    select 1 from public.familia_membros eu_fm
    join public.familia_membros outro on outro.familia_id = eu_fm.familia_id
   where eu_fm.pessoa_id = public.eu() and eu_fm.papel = 'responsavel' and eu_fm.status = 'ativo'
     and outro.pessoa_id = p and outro.status = 'ativo')
$$;

-- Prazo: até inscricao_ate ou até o início do evento
create or replace function public.inscricao_aberta(e public.eventos)
returns boolean language sql stable as $$
  select e.inscricoes and not e.cancelado and now() < coalesce(e.inscricao_ate, e.inicio)
$$;

-- ---------------------------------------------------------------------
-- Para a página do evento: configuração, vagas, minha inscrição e quem posso inscrever
-- ---------------------------------------------------------------------
create or replace function public.inscricao_info(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e public.eventos; v_eu uuid := public.eu(); v_minha jsonb; v_ocupadas int;
begin
  select * into e from public.eventos where id = p_evento;
  if e.id is null or not e.inscricoes or v_eu is null
     or not (public.ve_publico_evento(e.publico, e.grupos) or v_eu in (e.criado_por, e.responsavel_id)) then
    return null;
  end if;
  v_ocupadas := public.ocupadas(e.id);
  select jsonb_build_object('id', i.id, 'valor_total', i.valor_total, 'pagamento', i.pagamento, 'pago_em', i.pago_em,
           'respostas', i.respostas, 'criado_em', i.criado_em,
           'pessoas', (select jsonb_agg(jsonb_build_object('nome', ip.nome, 'crianca', ip.crianca, 'valor', ip.valor) order by ip.crianca, ip.nome)
                         from public.inscricao_pessoas ip where ip.inscricao_id = i.id))
    into v_minha
    from public.inscricoes i where i.evento_id = e.id and i.responsavel_id = v_eu and i.status = 'ativa';
  return jsonb_build_object(
    'aberta', public.inscricao_aberta(e),
    'ate', coalesce(e.inscricao_ate, e.inicio),
    'vagas', e.vagas,
    'restantes', case when e.vagas is null then null else greatest(e.vagas - v_ocupadas, 0) end,
    'inscritos', v_ocupadas,
    'valor_adulto', e.valor_adulto, 'valor_crianca', e.valor_crianca, 'idade_crianca', e.idade_crianca,
    'perguntas', e.perguntas,
    'gere', public.gere_inscricoes(e.id),
    'confere', public.confere_pagamento(e.id),
    'minha', v_minha,
    -- eu, cônjuge e filhos; já inscritos (por qualquer pessoa) aparecem marcados
    'familia', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'eu', p.id = v_eu,
                    'crianca', public.crianca_no_evento(p.id, e),
                    'inscrito', exists (select 1 from public.inscricao_pessoas ip join public.inscricoes i on i.id = ip.inscricao_id
                                         where i.evento_id = e.id and i.status = 'ativa' and ip.pessoa_id = p.id))
                  order by p.id <> v_eu, p.crianca, p.nome), '[]'::jsonb)
                  from public.pessoas p
                 where p.ativo and public.posso_inscrever(p.id)));
end $$;

-- ---------------------------------------------------------------------
-- Inscrever
-- p_convidados: [{nome, crianca}]  p_respostas: {id_da_pergunta: resposta}
-- ---------------------------------------------------------------------
create or replace function public.inscrever(p_evento uuid, p_pessoas uuid[], p_convidados jsonb default '[]', p_respostas jsonb default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare e public.eventos; v_eu uuid := public.eu(); v_id uuid; v_total numeric := 0; v_n int; v_p uuid;
        v_c jsonb; v_crianca boolean; v_nome text; q jsonb; v_resp jsonb := '{}'::jsonb; v_r text;
begin
  if v_eu is null then raise exception 'Entre no app para se inscrever.' using errcode = '42501'; end if;
  -- trava o evento: duas inscrições ao mesmo tempo não passam do limite de vagas
  select * into e from public.eventos where id = p_evento for update;
  if e.id is null or not (public.ve_publico_evento(e.publico, e.grupos) or v_eu in (e.criado_por, e.responsavel_id)) then
    raise exception 'Evento não encontrado.' using errcode = '42501';
  end if;
  if not e.inscricoes then raise exception 'Este evento não tem inscrições.'; end if;
  if not public.inscricao_aberta(e) then raise exception 'As inscrições deste evento estão encerradas.'; end if;
  if exists (select 1 from public.inscricoes where evento_id = e.id and responsavel_id = v_eu and status = 'ativa') then
    raise exception 'Você já tem uma inscrição neste evento. Para mudar, cancele e faça de novo.';
  end if;
  p_pessoas := array(select distinct x from unnest(coalesce(p_pessoas, '{}')) x);
  p_convidados := coalesce(p_convidados, '[]'::jsonb);
  if jsonb_typeof(p_convidados) <> 'array' or jsonb_array_length(p_convidados) > 20 then raise exception 'Convidados inválidos.'; end if;
  v_n := cardinality(p_pessoas) + jsonb_array_length(p_convidados);
  if v_n = 0 then raise exception 'Escolha quem vai participar.'; end if;
  foreach v_p in array p_pessoas loop
    if not public.posso_inscrever(v_p) then
      raise exception 'Você só pode inscrever você, o cônjuge e os filhos da sua família.' using errcode = '42501';
    end if;
    if exists (select 1 from public.inscricao_pessoas ip join public.inscricoes i on i.id = ip.inscricao_id
                where i.evento_id = e.id and i.status = 'ativa' and ip.pessoa_id = v_p) then
      raise exception '% já está inscrito(a) neste evento.', (select nome from public.pessoas where id = v_p);
    end if;
  end loop;
  for v_c in select * from jsonb_array_elements(p_convidados) loop
    if length(trim(coalesce(v_c->>'nome', ''))) < 2 then raise exception 'Informe o nome de cada convidado.'; end if;
  end loop;
  if e.vagas is not null and public.ocupadas(e.id) + v_n > e.vagas then
    raise exception 'Não há vagas suficientes (restam %).', greatest(e.vagas - public.ocupadas(e.id), 0);
  end if;
  -- perguntas: só guarda as que existem; obrigatórias precisam de resposta
  for q in select * from jsonb_array_elements(e.perguntas) loop
    v_r := left(trim(coalesce(p_respostas->>(q->>'id'), '')), 300);
    if coalesce((q->>'obrigatoria')::boolean, false) and v_r = '' then
      raise exception 'Responda: %', q->>'texto';
    end if;
    if v_r <> '' then v_resp := v_resp || jsonb_build_object(q->>'id', v_r); end if;
  end loop;

  insert into public.inscricoes (evento_id, responsavel_id, pagamento, respostas)
  values (e.id, v_eu, 'pendente', v_resp) returning id into v_id;
  foreach v_p in array p_pessoas loop
    v_crianca := public.crianca_no_evento(v_p, e);
    insert into public.inscricao_pessoas (inscricao_id, pessoa_id, nome, crianca, valor)
    select v_id, v_p, p.nome, v_crianca, public.valor_inscrito(e, v_crianca) from public.pessoas p where p.id = v_p;
  end loop;
  for v_c in select * from jsonb_array_elements(p_convidados) loop
    v_nome := left(regexp_replace(trim(v_c->>'nome'), '\s+', ' ', 'g'), 120);
    v_crianca := coalesce((v_c->>'crianca')::boolean, false);
    insert into public.inscricao_pessoas (inscricao_id, nome, crianca, valor)
    values (v_id, v_nome, v_crianca, public.valor_inscrito(e, v_crianca));
  end loop;
  select coalesce(sum(valor), 0) into v_total from public.inscricao_pessoas where inscricao_id = v_id;
  update public.inscricoes set valor_total = v_total, pagamento = case when v_total = 0 then 'gratis' else 'pendente' end
   where id = v_id;
  return v_id;
end $$;

-- Cancelar: a própria pessoa (enquanto não pago) ou quem gere/confere
create or replace function public.cancelar_inscricao(p_inscricao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.inscricoes;
begin
  select * into i from public.inscricoes where id = p_inscricao;
  if i.id is null or i.status <> 'ativa' then raise exception 'Inscrição não encontrada.'; end if;
  if not public.confere_pagamento(i.evento_id) then
    if i.responsavel_id <> public.eu() then raise exception 'Sem permissão.' using errcode = '42501'; end if;
    if i.pagamento = 'pago' then
      raise exception 'O pagamento já foi confirmado. Fale com a tesouraria ou o responsável pelo evento para cancelar.';
    end if;
  end if;
  update public.inscricoes set status = 'cancelada', cancelada_em = now(), cancelada_por = public.eu() where id = i.id;
end $$;

-- Marcar pago (com comprovante opcional) ou voltar para pendente
create or replace function public.marcar_pagamento(p_inscricao uuid, p_pago boolean, p_comprovante text default null, p_obs text default null)
returns void language plpgsql security definer set search_path = public as $$
declare i public.inscricoes; e public.eventos;
begin
  select * into i from public.inscricoes where id = p_inscricao;
  if i.id is null then raise exception 'Inscrição não encontrada.'; end if;
  if not public.confere_pagamento(i.evento_id) then
    raise exception 'Só a tesouraria, pastores, ADM e quem gere o evento confirmam pagamentos.' using errcode = '42501';
  end if;
  if i.pagamento = 'gratis' then raise exception 'Esta inscrição é gratuita.'; end if;
  if i.status <> 'ativa' then raise exception 'Esta inscrição foi cancelada.'; end if;
  if p_comprovante is not null and split_part(p_comprovante, '/', 1) <> i.id::text then
    raise exception 'Comprovante inválido.';
  end if;
  update public.inscricoes
     set pagamento = case when p_pago then 'pago' else 'pendente' end,
         pago_em = case when p_pago then now() end,
         pago_por = case when p_pago then public.eu() end,
         comprovante = coalesce(p_comprovante, comprovante),
         obs_pagamento = coalesce(left(trim(p_obs), 500), obs_pagamento)
   where id = i.id;
  perform public.registrar_auditoria(case when p_pago then 'pagamento_confirmado' else 'pagamento_desfeito' end,
                                     'inscricoes', i.id::text, 'R$ ' || i.valor_total);
  if p_pago and i.pagamento <> 'pago' then
    select * into e from public.eventos where id = i.evento_id;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Pagamento confirmado ✓', 'Sua inscrição em ' || e.titulo || ' está confirmada.',
            '#/agenda/' || e.id, 'pessoas', array[i.responsavel_id], 'inscricao', i.id);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Lista de inscritos (quem gere ou confere)
-- ---------------------------------------------------------------------
create or replace function public.inscritos_evento(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.confere_pagamento(p_evento) then null else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'responsavel', p.nome, 'responsavel_id', p.id, 'celular', p.celular,
      'valor_total', i.valor_total, 'pagamento', i.pagamento, 'pago_em', i.pago_em,
      'pago_por', (select nome from public.pessoas where id = i.pago_por),
      'comprovante', i.comprovante, 'obs_pagamento', i.obs_pagamento, 'respostas', i.respostas, 'criado_em', i.criado_em,
      'pessoas', (select jsonb_agg(jsonb_build_object('nome', ip.nome, 'crianca', ip.crianca, 'valor', ip.valor,
                                                       'convidado', ip.pessoa_id is null) order by ip.crianca, ip.nome)
                    from public.inscricao_pessoas ip where ip.inscricao_id = i.id))
      order by i.criado_em)
      from public.inscricoes i join public.pessoas p on p.id = i.responsavel_id
     where i.evento_id = p_evento and i.status = 'ativa'), '[]'::jsonb) end
$$;

-- Alertas de saúde e alimentação dos inscritos (só quem gere o evento; fica na auditoria)
create or replace function public.alertas_saude_evento(p_evento uuid)
returns table (nome text, alergias text, restricoes_alimentares text, medicacoes text, condicoes text,
               emergencia_nome text, emergencia_telefone text)
language plpgsql security definer set search_path = public as $$
begin
  if not (public.gere_inscricoes(p_evento) or public.tem_permissao('saude', 'ver')) then
    raise exception 'Só quem gere o evento vê os alertas de saúde.' using errcode = '42501';
  end if;
  perform public.registrar_auditoria('ver', 'pessoa_saude', p_evento::text, 'viu os alertas de saúde dos inscritos no evento');
  return query
    select ip.nome, nullif(s.alergias, ''), nullif(s.restricoes_alimentares, ''), nullif(s.medicacoes, ''), nullif(s.condicoes, ''),
           nullif(s.emergencia_nome, ''), nullif(s.emergencia_telefone, '')
      from public.inscricao_pessoas ip
      join public.inscricoes i on i.id = ip.inscricao_id
      join public.pessoa_saude s on s.pessoa_id = ip.pessoa_id
     where i.evento_id = p_evento and i.status = 'ativa' and public.consentiu(ip.pessoa_id, 'saude')
       and coalesce(nullif(s.alergias, ''), nullif(s.restricoes_alimentares, ''), nullif(s.medicacoes, ''), nullif(s.condicoes, '')) is not null
     order by ip.nome;
end $$;

-- Tesouraria: pagamentos a conferir de todos os eventos (e os confirmados nos últimos 30 dias)
create or replace function public.pagamentos_a_conferir()
returns table (inscricao_id uuid, evento_id uuid, evento text, evento_inicio timestamptz, responsavel text, pessoas text,
               valor_total numeric, pagamento text, pago_em timestamptz, pago_por text, comprovante text, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, e.id, e.titulo, e.inicio, p.nome,
         (select string_agg(ip.nome, ', ' order by ip.crianca, ip.nome) from public.inscricao_pessoas ip where ip.inscricao_id = i.id),
         i.valor_total, i.pagamento, i.pago_em, (select nome from public.pessoas where id = i.pago_por), i.comprovante, i.criado_em
    from public.inscricoes i
    join public.eventos e on e.id = i.evento_id
    join public.pessoas p on p.id = i.responsavel_id
   where public.confere_pagamento(e.id) and i.status = 'ativa'
     and (i.pagamento = 'pendente' or (i.pagamento = 'pago' and i.pago_em > now() - interval '30 days'))
   order by i.pagamento = 'pago', e.inicio, i.criado_em
$$;

-- ---------------------------------------------------------------------
-- Storage: bucket privado "comprovantes" (pasta = id da inscrição)
-- ---------------------------------------------------------------------
create or replace function public.confere_comprovante(p_nome text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.inscricoes i
                  where i.id::text = split_part(p_nome, '/', 1) and public.confere_pagamento(i.evento_id))
$$;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('comprovantes', 'comprovantes', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
    on conflict (id) do nothing;
    execute $p$create policy comprovantes_ver on storage.objects for select to authenticated
      using (bucket_id = 'comprovantes' and public.confere_comprovante(name))$p$;
    execute $p$create policy comprovantes_enviar on storage.objects for insert to authenticated
      with check (bucket_id = 'comprovantes' and public.confere_comprovante(name))$p$;
    execute $p$create policy comprovantes_apagar on storage.objects for delete to authenticated
      using (bucket_id = 'comprovantes' and public.confere_comprovante(name))$p$;
  end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.gere_inscricoes(uuid), public.confere_pagamento(uuid), public.crianca_no_evento(uuid, public.eventos), public.posso_inscrever(uuid),
  public.valor_inscrito(public.eventos, boolean), public.ocupadas(uuid), public.inscricao_aberta(public.eventos),
  public.inscricao_info(uuid), public.inscrever(uuid, uuid[], jsonb, jsonb), public.cancelar_inscricao(uuid),
  public.marcar_pagamento(uuid, boolean, text, text), public.inscritos_evento(uuid), public.alertas_saude_evento(uuid),
  public.pagamentos_a_conferir(), public.confere_comprovante(text)
  from public, anon;
grant execute on function
  public.gere_inscricoes(uuid), public.confere_pagamento(uuid),
  public.inscricao_info(uuid), public.inscrever(uuid, uuid[], jsonb, jsonb), public.cancelar_inscricao(uuid),
  public.marcar_pagamento(uuid, boolean, text, text), public.inscritos_evento(uuid), public.alertas_saude_evento(uuid),
  public.pagamentos_a_conferir(), public.confere_comprovante(text)
  to authenticated;
