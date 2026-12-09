-- =====================================================================
-- Fase 2, Etapa 3 — Trilho de crescimento com aprovações
--
-- Etapas (4 + o centro "Adorar a Deus", que é só texto) com requisitos configuráveis pelo ADM.
-- "O trilho sugere, uma pessoa aprova": quando todos os requisitos obrigatórios de uma etapa
-- estão cumpridos (e as anteriores concluídas), nasce uma pendência para quem aprova a etapa
-- (padrão: pastores e liderança do Raízes). Aprovar a etapa que libera "membro" muda o papel
-- de Visitante para Membro. Servir e discipular só passam a ser exigidos quando o ADM ligar.
-- Requisitos manuais (curso, encontro, aliança, batismo, entrevista, outro): a pessoa avisa
-- "Já fiz" e quem aprova confirma (ou marca direto). Tempo de GC e ter discipulador: automáticos.
-- Quem já é Membro (ou liderança) entra com a etapa 1 concluída.
-- =====================================================================

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('trilho', '{"exigir_servir": false, "exigir_discipular": false}',
   'Trilho: exigir a etapa que libera "servir" para entrar nas escalas e a que libera "discipular" para ser indicado como discipulador.', false)
on conflict (chave) do nothing;

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('trilho', 'gerir', '{adm}', '{}', 'Editar as etapas e os requisitos do Trilho e o que cada etapa libera')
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
    when 'escala' then 'escalas' when 'escala_lembrete' then 'escalas' when 'escala_troca' then 'escalas'
    when 'discipulado' then 'discipulado' when 'discipulado_lembrete' then 'discipulado'
    when 'raizes' then 'raizes' when 'raizes_sem_responsavel' then 'raizes' when 'raizes_lembrete' then 'raizes'
    when 'raizes_gc' then 'raizes'
    when 'trilho' then 'trilho' when 'trilho_pedido' then 'trilho' when 'trilho_apto' then 'trilho'
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.trilho_etapas (
  id          uuid primary key default gen_random_uuid(),
  ordem       smallint not null default 0,
  nome        text not null check (length(trim(nome)) between 1 and 60),
  descricao   text check (descricao is null or length(descricao) <= 600),
  cor         text check (cor is null or cor ~ '^#[0-9A-Fa-f]{6}$'),
  libera      text[] not null default '{}' check (libera <@ array['membro', 'servir', 'discipular', 'liderar']),
  aprovadores text[] not null default '{pastores,lideres_raizes}' check (aprovadores <@ array['pastores', 'lideres_raizes']),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now()
);

create table public.trilho_requisitos (
  id          uuid primary key default gen_random_uuid(),
  etapa_id    uuid not null references public.trilho_etapas (id) on delete cascade,
  ordem       smallint not null default 0,
  nome        text not null check (length(trim(nome)) between 1 and 80),
  descricao   text check (descricao is null or length(descricao) <= 400),
  tipo        text not null default 'outro'
              check (tipo in ('curso', 'encontro', 'alianca', 'batismo', 'entrevista', 'tempo_gc', 'discipulador', 'outro')),
  parametro   int check (parametro is null or parametro between 0 and 120),
  obrigatorio boolean not null default true,
  ativo       boolean not null default true
);
create index trilho_requisitos_etapa_idx on public.trilho_requisitos (etapa_id, ordem);

create table public.pessoa_requisitos (
  pessoa_id      uuid not null references public.pessoas (id) on delete cascade,
  requisito_id   uuid not null references public.trilho_requisitos (id) on delete cascade,
  status         text not null check (status in ('pedido', 'confirmado')),
  data           date,
  informado_em   timestamptz,
  confirmado_por uuid references public.pessoas (id) on delete set null,
  confirmado_em  timestamptz,
  primary key (pessoa_id, requisito_id)
);

create table public.trilho_aprovacoes (
  id           uuid primary key default gen_random_uuid(),
  pessoa_id    uuid not null references public.pessoas (id) on delete cascade,
  etapa_id     uuid not null references public.trilho_etapas (id) on delete cascade,
  status       text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada')),
  criado_em    timestamptz not null default now(),
  decidido_por uuid references public.pessoas (id) on delete set null,
  decidido_em  timestamptz,
  comentario   text check (comentario is null or length(comentario) <= 600)
);
create unique index trilho_aprovacoes_viva_idx on public.trilho_aprovacoes (pessoa_id, etapa_id) where status in ('pendente', 'aprovada');
create index trilho_aprovacoes_pendente_idx on public.trilho_aprovacoes (status, criado_em) where status = 'pendente';

alter table public.trilho_etapas enable row level security;
alter table public.trilho_requisitos enable row level security;
alter table public.pessoa_requisitos enable row level security;
alter table public.trilho_aprovacoes enable row level security;

-- ---------------------------------------------------------------------
-- Carga inicial (o ADM edita tudo depois pela tela)
-- ---------------------------------------------------------------------
do $$
declare e uuid;
begin
  insert into public.trilho_etapas (ordem, nome, descricao, cor, libera) values
    (1, 'Conhecendo Cristo', 'Fazer parte da nossa Família-Igreja.', '#2F6F73', '{membro}') returning id into e;
  insert into public.trilho_requisitos (etapa_id, ordem, nome, tipo, obrigatorio) values
    (e, 1, 'Curso de Membresia', 'curso', true),
    (e, 2, 'Encontro com Deus', 'encontro', false),
    (e, 3, 'Batismo', 'batismo', true),
    (e, 4, 'Entrevista com o pastor', 'entrevista', true),
    (e, 5, 'Aliança de Membresia', 'alianca', false);

  insert into public.trilho_etapas (ordem, nome, descricao, cor, libera) values
    (2, 'Crescendo em Cristo', 'Maturidade espiritual.', '#5E8F6B', '{discipular}') returning id into e;
  insert into public.trilho_requisitos (etapa_id, ordem, nome, tipo, parametro, obrigatorio) values
    (e, 1, 'Curso CCE', 'curso', null, true),
    (e, 2, 'Encontro de Princípios', 'encontro', null, true),
    (e, 3, 'Ter um discipulador', 'discipulador', null, true),
    (e, 4, 'Aliança de Maturidade', 'alianca', null, true);

  insert into public.trilho_etapas (ordem, nome, descricao, cor, libera) values
    (3, 'Servindo Cristo', 'Descobrir o meu ministério.', '#B5751F', '{servir}') returning id into e;
  insert into public.trilho_requisitos (etapa_id, ordem, nome, tipo, parametro, obrigatorio) values
    (e, 1, 'Curso CTD', 'curso', null, true),
    (e, 2, 'Reencontro com Deus', 'encontro', null, true),
    (e, 3, 'Participar de um Grupo da Casa', 'tempo_gc', 3, true),
    (e, 4, 'Aliança de Ministério', 'alianca', null, true);

  insert into public.trilho_etapas (ordem, nome, descricao, cor, libera) values
    (4, 'Compartilhando Cristo', 'A minha missão de vida.', '#8A5A7A', '{liderar}') returning id into e;
  insert into public.trilho_requisitos (etapa_id, ordem, nome, tipo, obrigatorio) values
    (e, 1, 'Curso de Liderança', 'curso', true),
    (e, 2, 'Encontro de Santidade', 'encontro', true),
    (e, 3, 'Aliança de Missões', 'alianca', true);
end $$;

-- Quem já é Membro (ou liderança) entra com a etapa 1 concluída
insert into public.trilho_aprovacoes (pessoa_id, etapa_id, status, decidido_em, comentario)
select p.id, (select id from public.trilho_etapas where ordem = 1), 'aprovada', now(), 'Já era Membro quando o Trilho começou.'
from public.pessoas p where p.ativo and public.nivel_papel(p.papel) >= 2;

-- ---------------------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------------------
create or replace function public.config_trilho()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select valor from public.configuracoes where chave = 'trilho'), '{}'::jsonb)
$$;

create or replace function public.requisito_automatico(t text)
returns boolean language sql immutable set search_path = public as $$
  select t in ('tempo_gc', 'discipulador')
$$;

-- feito | pedido | falta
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
  select status into s from public.pessoa_requisitos where pessoa_id = p and requisito_id = r;
  if s = 'confirmado' then return 'feito'; end if;
  if s = 'pedido' then return 'pedido'; end if;
  -- Marcou "batizado" no perfil: conta como aviso, a liderança confirma
  if q.tipo = 'batismo' and exists (select 1 from public.pessoas where id = p and batizado) then return 'pedido'; end if;
  return 'falta';
end $$;

create or replace function public.etapa_concluida(p uuid, e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trilho_aprovacoes where pessoa_id = p and etapa_id = e and status = 'aprovada')
$$;

-- Primeira etapa ativa ainda não concluída
create or replace function public.etapa_atual_trilho(p uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select e.id from public.trilho_etapas e
  where e.ativo and not public.etapa_concluida(p, e.id)
  order by e.ordem limit 1
$$;

create or replace function public.etapa_apta(p uuid, e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select e = public.etapa_atual_trilho(p)
     and not exists (select 1 from public.trilho_requisitos r
                     where r.etapa_id = e and r.ativo and r.obrigatorio and public.estado_requisito(p, r.id) <> 'feito')
$$;

-- Pode aprovar esta etapa (ou alguma, com e nulo)
create or replace function public.pode_aprovar_trilho(e uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('adm') or exists (
    select 1 from public.trilho_etapas t where (e is null or t.id = e) and t.ativo and (
      ('pastores' = any (t.aprovadores) and public.tem_papel_minimo('pastor'))
      or ('lideres_raizes' = any (t.aprovadores) and public.lidera_raizes())))
$$;

-- Quem recebe os avisos de uma etapa (sem ninguém: os ADMs)
create or replace function public.aprovadores_trilho(e uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  with t as (select aprovadores from public.trilho_etapas where id = e),
  q as (
    select p.id from public.pessoas p, t where p.ativo and p.papel = 'pastor' and 'pastores' = any (t.aprovadores)
    union
    select f.pessoa_id from public.funcoes f join public.pessoas p on p.id = f.pessoa_id and p.ativo, t
    where 'lideres_raizes' = any (t.aprovadores) and f.grupo_id = public.grupo_raizes() and f.funcao in ('lider', 'colider')
      and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))
  select coalesce((select array_agg(id) from q), (select array_agg(id) from public.pessoas where ativo and papel = 'adm'), '{}')
$$;

-- Vê o Trilho da pessoa: ela mesma, quem aprova, a liderança do GC dela e o discipulador
create or replace function public.ve_trilho(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p = public.eu() or public.pode_aprovar_trilho()
      or coalesce(public.lidera_grupo(public.gc_da_pessoa(p)), false)
      or exists (select 1 from public.discipulados d where d.discipulo_id = p and d.fim is null and d.discipulador_id = public.eu())
$$;

-- Concluiu alguma etapa que libera isto? (se nenhuma etapa ativa libera, ninguém fica preso)
create or replace function public.trilho_libera(p uuid, o_que text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.trilho_etapas where ativo and o_que = any (libera))
      or exists (select 1 from public.trilho_aprovacoes a join public.trilho_etapas e on e.id = a.etapa_id
                 where a.pessoa_id = p and a.status = 'aprovada' and o_que = any (e.libera))
$$;

-- Confere se a pessoa ficou apta na etapa atual e, se sim, cria a pendência e avisa quem aprova
create or replace function public.avaliar_trilho(p uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e uuid; et public.trilho_etapas; v_nome text; ultima_recusa timestamptz; ultima_mudanca timestamptz; a uuid;
begin
  if p is null or not exists (select 1 from public.pessoas where id = p and ativo) then return; end if;
  e := public.etapa_atual_trilho(p);
  if e is null or not public.etapa_apta(p, e) then return; end if;
  if exists (select 1 from public.trilho_aprovacoes where pessoa_id = p and etapa_id = e and status = 'pendente') then return; end if;
  -- "Ainda não": só volta para a fila quando algo novo for confirmado
  select max(decidido_em) into ultima_recusa from public.trilho_aprovacoes where pessoa_id = p and etapa_id = e and status = 'recusada';
  if ultima_recusa is not null then
    select max(pr.confirmado_em) into ultima_mudanca from public.pessoa_requisitos pr
      join public.trilho_requisitos r on r.id = pr.requisito_id where pr.pessoa_id = p and r.etapa_id = e;
    if ultima_mudanca is null or ultima_mudanca <= ultima_recusa then return; end if;
  end if;
  select * into et from public.trilho_etapas where id = e;
  select nome into v_nome from public.pessoas where id = p;
  insert into public.trilho_aprovacoes (pessoa_id, etapa_id) values (p, e) returning id into a;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
  values ('Trilho: aprovação pendente', v_nome || ' concluiu os requisitos da etapa ' || et.ordem || ' (' || et.nome || '). Aprovar?',
          '#/trilho/aprovacoes', 'pessoas', array_remove(public.aprovadores_trilho(e), p), 'trilho_apto', a);
end $$;

-- Disparos: requisito informado/confirmado, discipulador novo, entrada em GC
create or replace function public.trilho_reavaliar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'pessoa_requisitos' then perform public.avaliar_trilho(new.pessoa_id);
  elsif tg_table_name = 'discipulados' then perform public.avaliar_trilho(new.discipulo_id);
  elsif tg_table_name = 'grupo_membros' then perform public.avaliar_trilho(new.pessoa_id);
  end if;
  return null;
end $$;
create trigger pessoa_requisitos_trilho after insert or update on public.pessoa_requisitos
  for each row execute function public.trilho_reavaliar();
create trigger discipulados_trilho after insert on public.discipulados
  for each row execute function public.trilho_reavaliar();
create trigger grupo_membros_trilho after insert or update of status on public.grupo_membros
  for each row execute function public.trilho_reavaliar();

-- Virou Membro (ou liderança) por fora do Trilho (Pessoas e papéis): a etapa que libera "membro" fica concluída
create or replace function public.trilho_papel_mudou()
returns trigger language plpgsql security definer set search_path = public as $$
declare e uuid;
begin
  if public.nivel_papel(new.papel) >= 2 and public.nivel_papel(old.papel) < 2 then
    for e in select id from public.trilho_etapas where ativo and 'membro' = any (libera) loop
      if not public.etapa_concluida(new.id, e) then
        update public.trilho_aprovacoes set status = 'aprovada', decidido_em = now(), decidido_por = public.eu(),
          comentario = coalesce(comentario, 'Marcado como Membro em Pessoas e papéis.')
        where pessoa_id = new.id and etapa_id = e and status = 'pendente';
        if not found then
          insert into public.trilho_aprovacoes (pessoa_id, etapa_id, status, decidido_em, decidido_por, comentario)
          values (new.id, e, 'aprovada', now(), public.eu(), 'Marcado como Membro em Pessoas e papéis.');
        end if;
      end if;
    end loop;
  end if;
  return null;
end $$;
create trigger pessoas_trilho_papel after update of papel on public.pessoas
  for each row execute function public.trilho_papel_mudou();

-- Servir e discipular passam a exigir o Trilho quando o ADM ligar
create or replace function public.pode_servir(p_pessoa uuid, p_funcao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when f.define = 'pastores'
             then exists (select 1 from public.pessoas p where p.id = p_pessoa and p.ativo and public.nivel_papel(p.papel) >= 2)
           else exists (select 1 from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id
                         where gm.grupo_id = f.grupo_id and gm.pessoa_id = p_pessoa and gm.status = 'ativo'
                           and gm.saiu_em is null and p.ativo and public.nivel_papel(p.papel) >= 2
                           and (f.atuacao is null or f.atuacao = any (gm.atuacoes))) end
      from public.escala_funcoes f where f.id = p_funcao), false)
    and (not coalesce((public.config_trilho() ->> 'exigir_servir')::boolean, false) or public.trilho_libera(p_pessoa, 'servir'))
$$;

create or replace function public.motivo_discipular(p uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from public.pessoas where id = p and ativo) then null
    when exists (select 1 from public.pessoas where id = p and public.nivel_papel(papel) >= 4) then 'pastor'
    when exists (select 1 from public.funcoes f join public.grupos g on g.id = f.grupo_id
                 where f.pessoa_id = p and f.funcao in ('lider', 'colider') and g.tipo = 'grupo_da_casa' and g.ativo
                   and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)) then 'lider_gc'
    when exists (select 1 from public.funcoes f where f.pessoa_id = p and f.funcao = 'discipulador'
                   and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))
         and exists (select 1 from public.pessoas where id = p and public.nivel_papel(papel) >= 2)
         and (not coalesce((public.config_trilho() ->> 'exigir_discipular')::boolean, false) or public.trilho_libera(p, 'discipular'))
      then 'indicado'
  end
$$;

-- ---------------------------------------------------------------------
-- Leitura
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
            'obrigatorio', r.obrigatorio, 'automatico', public.requisito_automatico(r.tipo),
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

-- Fila de quem aprova: avisos "Já fiz" para confirmar e etapas aptas para aprovar
create or replace function public.fila_trilho()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_p uuid;
begin
  if not public.pode_aprovar_trilho() then raise exception 'Só quem aprova o Trilho vê esta fila.' using errcode = '42501'; end if;
  -- O tempo de GC muda com o passar dos dias: reavalia quem está na etapa atual
  for v_p in select id from public.pessoas where ativo and not coalesce(crianca, false) loop
    perform public.avaliar_trilho(v_p);
  end loop;
  return jsonb_build_object(
    'pedidos', coalesce((
      select jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', p.nome, 'requisito_id', r.id, 'requisito', r.nome,
               'tipo', r.tipo, 'etapa', e.nome, 'ordem', e.ordem, 'data', pr.data, 'informado_em', pr.informado_em)
             order by pr.informado_em)
      from public.pessoa_requisitos pr join public.pessoas p on p.id = pr.pessoa_id and p.ativo
      join public.trilho_requisitos r on r.id = pr.requisito_id join public.trilho_etapas e on e.id = r.etapa_id
      where pr.status = 'pedido' and public.pode_aprovar_trilho(e.id) and p.id <> public.eu()), '[]'),
    'aptos', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'pessoa_id', p.id, 'nome', p.nome, 'papel', p.papel,
               'etapa', e.nome, 'ordem', e.ordem, 'libera', e.libera, 'criado_em', a.criado_em,
               'requisitos', (select jsonb_agg(jsonb_build_object('nome', r.nome, 'estado', public.estado_requisito(p.id, r.id),
                                'obrigatorio', r.obrigatorio) order by r.ordem)
                              from public.trilho_requisitos r where r.etapa_id = e.id and r.ativo))
             order by a.criado_em)
      from public.trilho_aprovacoes a join public.pessoas p on p.id = a.pessoa_id and p.ativo
      join public.trilho_etapas e on e.id = a.etapa_id
      where a.status = 'pendente' and public.pode_aprovar_trilho(e.id) and p.id <> public.eu()), '[]'),
    'decididas', coalesce((
      select jsonb_agg(x order by x ->> 'decidido_em' desc) from (
        select jsonb_build_object('pessoa_id', p.id, 'nome', p.nome, 'etapa', e.nome, 'ordem', e.ordem, 'status', a.status,
                 'decidido_em', a.decidido_em, 'por', (select nome from public.pessoas where id = a.decidido_por), 'comentario', a.comentario) x
        from public.trilho_aprovacoes a join public.pessoas p on p.id = a.pessoa_id
        join public.trilho_etapas e on e.id = a.etapa_id
        where a.status <> 'pendente' and a.decidido_por is not null and a.decidido_em > now() - interval '30 days'
          and public.pode_aprovar_trilho(e.id)
        order by a.decidido_em desc limit 20) s), '[]'));
end $$;

-- Quantas pendências (para o card do Início)
create or replace function public.pendencias_trilho()
returns int language sql stable security definer set search_path = public as $$
  select case when not public.pode_aprovar_trilho() then 0 else (
    (select count(*) from public.trilho_aprovacoes a where a.status = 'pendente' and a.pessoa_id <> public.eu() and public.pode_aprovar_trilho(a.etapa_id))
  + (select count(*) from public.pessoa_requisitos pr join public.trilho_requisitos r on r.id = pr.requisito_id
     where pr.status = 'pedido' and pr.pessoa_id <> public.eu() and public.pode_aprovar_trilho(r.etapa_id)))::int end
$$;

-- ---------------------------------------------------------------------
-- Ações
-- ---------------------------------------------------------------------
-- A pessoa avisa "Já fiz" (ou desfaz o aviso)
create or replace function public.informar_requisito(p_requisito uuid, p_sim boolean default true, p_data date default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); r public.trilho_requisitos; v_nome text; s text;
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  select * into r from public.trilho_requisitos where id = p_requisito and ativo;
  if r.id is null then raise exception 'Requisito não encontrado.'; end if;
  if public.requisito_automatico(r.tipo) then raise exception 'Este requisito o app confere sozinho.'; end if;
  select status into s from public.pessoa_requisitos where pessoa_id = v_eu and requisito_id = r.id;
  if s = 'confirmado' then raise exception 'Este requisito já foi confirmado.'; end if;
  if not p_sim then
    delete from public.pessoa_requisitos where pessoa_id = v_eu and requisito_id = r.id;
    return;
  end if;
  if p_data is not null and p_data > public.hoje_local() then raise exception 'A data não pode ser no futuro.'; end if;
  insert into public.pessoa_requisitos (pessoa_id, requisito_id, status, data, informado_em)
  values (v_eu, r.id, 'pedido', p_data, now())
  on conflict (pessoa_id, requisito_id) do update set data = excluded.data, informado_em = now();
  if s is null then
    select nome into v_nome from public.pessoas where id = v_eu;
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Trilho: confirmar', v_nome || ' avisou que já fez: ' || r.nome || '.', '#/trilho/aprovacoes', 'pessoas',
            array_remove(public.aprovadores_trilho(r.etapa_id), v_eu), 'trilho_pedido', r.id);
  end if;
end $$;

-- Quem aprova confirma (ou marca direto, ou desfaz) um requisito de alguém
create or replace function public.confirmar_requisito(p_pessoa uuid, p_requisito uuid, p_sim boolean default true, p_data date default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); r public.trilho_requisitos; s text;
begin
  select * into r from public.trilho_requisitos where id = p_requisito and ativo;
  if r.id is null then raise exception 'Requisito não encontrado.'; end if;
  if not public.pode_aprovar_trilho(r.etapa_id) then raise exception 'Você não aprova esta etapa do Trilho.' using errcode = '42501'; end if;
  if p_pessoa = v_eu then raise exception 'Os seus requisitos outra pessoa confirma.' using errcode = '42501'; end if;
  if public.requisito_automatico(r.tipo) then raise exception 'Este requisito o app confere sozinho.'; end if;
  select status into s from public.pessoa_requisitos where pessoa_id = p_pessoa and requisito_id = r.id;
  if not p_sim then
    delete from public.pessoa_requisitos where pessoa_id = p_pessoa and requisito_id = r.id;
    perform public.registrar_auditoria('trilho_requisito_desfeito', 'pessoa_requisitos', p_pessoa::text, jsonb_build_object('requisito', r.nome)::text);
    return;
  end if;
  if p_data is not null and p_data > public.hoje_local() then raise exception 'A data não pode ser no futuro.'; end if;
  insert into public.pessoa_requisitos (pessoa_id, requisito_id, status, data, confirmado_por, confirmado_em)
  values (p_pessoa, r.id, 'confirmado', p_data, v_eu, now())
  on conflict (pessoa_id, requisito_id) do update set status = 'confirmado', data = coalesce(excluded.data, pessoa_requisitos.data),
    confirmado_por = v_eu, confirmado_em = now();
  perform public.registrar_auditoria('trilho_requisito_confirmado', 'pessoa_requisitos', p_pessoa::text, jsonb_build_object('requisito', r.nome)::text);
  if s = 'pedido' or (s is null and r.tipo = 'batismo') then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Trilho', 'Confirmado: ' || r.nome || '.', '#/trilho', 'pessoas', array[p_pessoa], 'trilho', r.id);
  end if;
end $$;

-- Aprovar ou "ainda não" para uma etapa apta
create or replace function public.decidir_aprovacao_trilho(p_id uuid, p_aprovar boolean, p_comentario text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); a public.trilho_aprovacoes; e public.trilho_etapas; v_papel public.papel_global;
begin
  select * into a from public.trilho_aprovacoes where id = p_id;
  if a.id is null or a.status <> 'pendente' then raise exception 'Esta aprovação já foi decidida.'; end if;
  if not public.pode_aprovar_trilho(a.etapa_id) then raise exception 'Você não aprova esta etapa do Trilho.' using errcode = '42501'; end if;
  if a.pessoa_id = v_eu then raise exception 'A sua etapa outra pessoa aprova.' using errcode = '42501'; end if;
  if not p_aprovar and coalesce(trim(p_comentario), '') = '' then raise exception 'Conte para a pessoa o que ainda falta.'; end if;
  select * into e from public.trilho_etapas where id = a.etapa_id;
  update public.trilho_aprovacoes set status = case when p_aprovar then 'aprovada' else 'recusada' end,
    decidido_por = v_eu, decidido_em = now(), comentario = nullif(trim(p_comentario), '')
  where id = p_id;
  perform public.registrar_auditoria(case when p_aprovar then 'trilho_aprovado' else 'trilho_ainda_nao' end, 'trilho_aprovacoes', a.pessoa_id::text,
    jsonb_build_object('etapa', e.nome, 'comentario', p_comentario)::text);
  if p_aprovar and 'membro' = any (e.libera) then
    select papel into v_papel from public.pessoas where id = a.pessoa_id;
    if v_papel = 'visitante' then
      perform set_config('icb.sistema', '1', true);
      update public.pessoas set papel = 'membro' where id = a.pessoa_id;
      perform set_config('icb.sistema', '', true);
    end if;
  end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
  values (case when p_aprovar then 'Etapa concluída no Trilho! 🎉' else 'Trilho' end,
          case when p_aprovar then 'Você concluiu a etapa ' || e.ordem || ': ' || e.nome || '.'
                    || case when 'membro' = any (e.libera) and v_papel = 'visitante' then ' Agora você é Membro da nossa Família-Igreja!' else '' end
               else 'Sobre a etapa ' || e.nome || ': ' || trim(p_comentario) end,
          '#/trilho', 'pessoas', array[a.pessoa_id], 'trilho', a.id);
  if p_aprovar then perform public.avaliar_trilho(a.pessoa_id); end if;
end $$;

-- Marcar uma etapa como concluída direto (histórico de quem já fez antes do app), ou desfazer
create or replace function public.marcar_etapa_trilho(p_pessoa uuid, p_etapa uuid, p_concluida boolean, p_comentario text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); e public.trilho_etapas; v_papel public.papel_global;
begin
  select * into e from public.trilho_etapas where id = p_etapa;
  if e.id is null then raise exception 'Etapa não encontrada.'; end if;
  if not public.pode_aprovar_trilho(p_etapa) then raise exception 'Você não aprova esta etapa do Trilho.' using errcode = '42501'; end if;
  if p_pessoa = v_eu then raise exception 'A sua etapa outra pessoa aprova.' using errcode = '42501'; end if;
  if p_concluida then
    update public.trilho_aprovacoes set status = 'aprovada', decidido_por = v_eu, decidido_em = now(),
      comentario = coalesce(nullif(trim(p_comentario), ''), 'Marcada direto pela liderança.')
    where pessoa_id = p_pessoa and etapa_id = p_etapa and status = 'pendente';
    if not found and not public.etapa_concluida(p_pessoa, p_etapa) then
      insert into public.trilho_aprovacoes (pessoa_id, etapa_id, status, decidido_por, decidido_em, comentario)
      values (p_pessoa, p_etapa, 'aprovada', v_eu, now(), coalesce(nullif(trim(p_comentario), ''), 'Marcada direto pela liderança.'));
    end if;
    if 'membro' = any (e.libera) then
      select papel into v_papel from public.pessoas where id = p_pessoa;
      if v_papel = 'visitante' then
        perform set_config('icb.sistema', '1', true);
        update public.pessoas set papel = 'membro' where id = p_pessoa;
        perform set_config('icb.sistema', '', true);
      end if;
    end if;
    perform public.avaliar_trilho(p_pessoa);
  else
    delete from public.trilho_aprovacoes where pessoa_id = p_pessoa and etapa_id = p_etapa and status = 'aprovada';
  end if;
  perform public.registrar_auditoria(case when p_concluida then 'trilho_etapa_marcada' else 'trilho_etapa_desmarcada' end,
    'trilho_aprovacoes', p_pessoa::text, jsonb_build_object('etapa', e.nome)::text);
end $$;

-- ---------------------------------------------------------------------
-- Edição pelo ADM
-- ---------------------------------------------------------------------
create or replace function public.trilho_config()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('trilho', 'gerir') then raise exception 'Só o ADM edita o Trilho.' using errcode = '42501'; end if;
  return jsonb_build_object('config', public.config_trilho(), 'etapas', coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'ordem', e.ordem, 'nome', e.nome, 'descricao', e.descricao, 'cor', e.cor,
      'libera', e.libera, 'aprovadores', e.aprovadores,
      'requisitos', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.nome, 'descricao', r.descricao, 'tipo', r.tipo,
                     'parametro', r.parametro, 'obrigatorio', r.obrigatorio) order by r.ordem)
                    from public.trilho_requisitos r where r.etapa_id = e.id and r.ativo), '[]')) order by e.ordem)
    from public.trilho_etapas e where e.ativo), '[]'));
end $$;

-- Recebe a lista inteira; o que sumiu da lista é desativado (o histórico das pessoas fica guardado)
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
          obrigatorio = coalesce((rq ->> 'obrigatorio')::boolean, true), ativo = true
        where id = v_req;
      else
        insert into public.trilho_requisitos (etapa_id, ordem, nome, descricao, tipo, parametro, obrigatorio)
        values (v_id, j, trim(rq ->> 'nome'), nullif(trim(rq ->> 'descricao'), ''), coalesce(rq ->> 'tipo', 'outro'),
                nullif(rq ->> 'parametro', '')::int, coalesce((rq ->> 'obrigatorio')::boolean, true))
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
revoke all on public.trilho_etapas, public.trilho_requisitos, public.pessoa_requisitos, public.trilho_aprovacoes from anon, authenticated;
revoke execute on function
  public.config_trilho(), public.requisito_automatico(text), public.estado_requisito(uuid, uuid), public.etapa_concluida(uuid, uuid),
  public.etapa_atual_trilho(uuid), public.etapa_apta(uuid, uuid), public.pode_aprovar_trilho(uuid), public.aprovadores_trilho(uuid),
  public.ve_trilho(uuid), public.trilho_libera(uuid, text), public.avaliar_trilho(uuid),
  public.meu_trilho(uuid), public.fila_trilho(), public.pendencias_trilho(),
  public.informar_requisito(uuid, boolean, date), public.confirmar_requisito(uuid, uuid, boolean, date),
  public.decidir_aprovacao_trilho(uuid, boolean, text), public.marcar_etapa_trilho(uuid, uuid, boolean, text),
  public.trilho_config(), public.salvar_trilho(jsonb, jsonb)
  from public, anon;
revoke execute on function public.avaliar_trilho(uuid), public.trilho_reavaliar(), public.trilho_papel_mudou() from authenticated;
revoke execute on function public.trilho_reavaliar(), public.trilho_papel_mudou() from public, anon;
grant execute on function
  public.pode_aprovar_trilho(uuid), public.meu_trilho(uuid), public.fila_trilho(), public.pendencias_trilho(),
  public.informar_requisito(uuid, boolean, date), public.confirmar_requisito(uuid, uuid, boolean, date),
  public.decidir_aprovacao_trilho(uuid, boolean, text), public.marcar_etapa_trilho(uuid, uuid, boolean, text),
  public.trilho_config(), public.salvar_trilho(jsonb, jsonb)
  to authenticated;
