-- =====================================================================
-- Fase 5, Etapa 3 — Painéis
-- Painel pastoral (metas, cuidado, crescimento, perfil, lançamento do
-- app), mapa da igreja por bairro, equilíbrio dos 5 propósitos e painel
-- do Grupo da Casa. Tudo calculado na hora a partir dos dados que já
-- existem (nada é copiado). O painel pastoral é só de pastores e ADM.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Desde quando a pessoa é membro (para o crescimento mês a mês)
-- ---------------------------------------------------------------------
alter table public.pessoas add column membro_desde date;

update public.pessoas p
   set membro_desde = coalesce(
     (select min((a.criado_em at time zone 'America/Sao_Paulo')::date) from public.auditoria a
       where a.tabela = 'pessoas' and a.registro_id = p.id::text and a.acao = 'alterar'
         and a.dados_antes ->> 'papel' = 'visitante' and a.dados_depois ->> 'papel' <> 'visitante'),
     (p.criado_em at time zone 'America/Sao_Paulo')::date)
 where p.papel <> 'visitante';

-- Ninguém edita à mão: vale a data em que deixou de ser visitante
create or replace function public.marcar_membro_desde()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.membro_desde := case when new.papel <> 'visitante' then public.hoje_local() end;
  elsif old.papel = 'visitante' and new.papel <> 'visitante' then
    new.membro_desde := coalesce(old.membro_desde, public.hoje_local());
  else
    new.membro_desde := old.membro_desde;
  end if;
  return new;
end;
$$;
create trigger pessoas_membro_desde before insert or update on public.pessoas
  for each row execute function public.marcar_membro_desde();

-- ---------------------------------------------------------------------
-- Permissão e metas (editáveis pelo ADM)
-- ---------------------------------------------------------------------
insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('painel', 'ver', '{pastor,adm}', '{}', 'Ver o painel pastoral, o mapa da igreja e o equilíbrio dos propósitos')
on conflict (recurso, acao) do nothing;

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('metas', '{"ano": 2026, "gcs": 50, "lideres": 42, "membros_ativos": 500, "dias_ativo": 60}',
   'Metas do painel pastoral: Grupos da Casa, líderes em treinamento, membros ativos e quantos dias contam como "ativo".', false)
on conflict (chave) do nothing;

create or replace function public.salvar_metas(p_metas jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not public.tem_permissao('configuracoes', 'editar') then
    raise exception 'Só o ADM pode mudar as metas.';
  end if;
  v := jsonb_build_object(
    'ano', (p_metas ->> 'ano')::int,
    'gcs', (p_metas ->> 'gcs')::int,
    'lideres', (p_metas ->> 'lideres')::int,
    'membros_ativos', (p_metas ->> 'membros_ativos')::int,
    'dias_ativo', coalesce((p_metas ->> 'dias_ativo')::int, 60));
  if (v ->> 'ano')::int not between 2020 and 2100
     or (v ->> 'gcs')::int not between 1 and 10000
     or (v ->> 'lideres')::int not between 1 and 10000
     or (v ->> 'membros_ativos')::int not between 1 and 100000
     or (v ->> 'dias_ativo')::int not between 7 and 365 then
    raise exception 'Confira os números das metas.';
  end if;
  update public.configuracoes set valor = v where chave = 'metas';
end;
$$;

-- ---------------------------------------------------------------------
-- Quem participou de alguma coisa desde uma data: Grupo da Casa, escala,
-- aula ou curso, evento, discipulado, devocional ou plano de leitura e
-- entrada de criança no Kids. (Presença individual no culto não existe.)
-- ---------------------------------------------------------------------
create or replace function public.pessoas_ativas(p_desde date)
returns setof uuid language sql stable security definer set search_path = public as $$
  select pr.pessoa_id from public.gc_presencas pr
    join public.gc_relatorios r on r.id = pr.relatorio_id
   where r.data_encontro >= p_desde
  union
  select e.pessoa_id from public.escalas e
   where e.data between p_desde and public.hoje_local() and e.status <> 'recusou' and e.publicada
  union
  select pa.pessoa_id from public.presencas pa
    join public.aulas a on a.id = pa.aula_id
   where pa.presente and pa.marcado_em >= p_desde
  union
  select m.pessoa_id from public.matriculas m
   where m.status in ('ativa', 'concluida') and (m.inscrito_em >= p_desde or m.concluida_em >= p_desde)
  union
  select ip.pessoa_id from public.inscricao_pessoas ip
    join public.inscricoes i on i.id = ip.inscricao_id and i.status = 'ativa'
    join public.eventos ev on ev.id = i.evento_id
   where ip.pessoa_id is not null and ev.inicio >= p_desde and ev.inicio <= now()
  union
  select unnest(array[d.discipulador_id, d.discipulo_id]) from public.discipulado_encontros de
    join public.discipulados d on d.id = de.discipulado_id
   where de.data >= p_desde
  union
  select dr.pessoa_id from public.devocional_reflexoes dr where dr.atualizado_em >= p_desde
  union
  select lf.pessoa_id from public.leituras_feitas lf where lf.feito_em >= p_desde
  union
  select kp.entrada_por from public.kids_presencas kp
   where kp.origem = 'responsavel' and kp.entrada_em >= p_desde and kp.entrada_por is not null
$$;
revoke all on function public.pessoas_ativas(date) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Painel pastoral
-- ---------------------------------------------------------------------
create or replace function public.painel_pastoral()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_metas jsonb := coalesce((select valor from public.configuracoes where chave = 'metas'),
                            '{"ano": 2026, "gcs": 50, "lideres": 42, "membros_ativos": 500, "dias_ativo": 60}');
  v_hoje date := public.hoje_local();
  v_semana date := public.segunda_da_semana(public.hoje_local()) - 7; -- semana passada (completa)
  r jsonb;
begin
  if not public.tem_permissao('painel', 'ver') then
    raise exception 'Só pastores e ADM veem o painel.';
  end if;

  with
  _membros as (
    select id, nascimento, sexo, bairro_id from public.pessoas
     where ativo and not crianca and public.nivel_papel(papel) >= public.nivel_papel('membro')
  ),
  gcs as (
    select id from public.grupos where tipo = 'grupo_da_casa' and ativo and status <> 'pausado'
  ),
  ativos as (
    select distinct a.id from public.pessoas_ativas(v_hoje - coalesce((v_metas ->> 'dias_ativo')::int, 60)) a(id)
      join _membros m on m.id = a.id
  ),
  em_gc as (
    select distinct gm.pessoa_id from public.grupo_membros gm
      join gcs on gcs.id = gm.grupo_id
     where gm.status = 'ativo' and gm.saiu_em is null
  ),
  meses as (
    select (date_trunc('month', v_hoje) - make_interval(months => n))::date mes
      from generate_series(11, 0, -1) n
  ),
  etapas as (
    select p.id, coalesce((
      select et.nome from public.trilho_aprovacoes ta
        join public.trilho_etapas et on et.id = ta.etapa_id
       where ta.pessoa_id = p.id and ta.status = 'aprovada'
       order by et.ordem desc limit 1), 'Ainda não começou') etapa,
      coalesce((
      select et.ordem from public.trilho_aprovacoes ta
        join public.trilho_etapas et on et.id = ta.etapa_id
       where ta.pessoa_id = p.id and ta.status = 'aprovada'
       order by et.ordem desc limit 1), 0) ordem
      from _membros p
  )
  select jsonb_build_object(
    'metas', v_metas,
    'gcs', (select count(*) from gcs),
    'lideres_treinamento', (select count(distinct f.pessoa_id) from public.funcoes f
                             join gcs on gcs.id = f.grupo_id
                            where f.funcao = 'lider_treinamento' and f.inicio <= v_hoje and (f.fim is null or f.fim >= v_hoje)),
    'membros', (select count(*) from _membros),
    'membros_ativos', (select count(*) from ativos),
    'membros_em_gc', (select count(*) from _membros m where m.id in (select pessoa_id from em_gc)),
    'membros_com_discipulador', (select count(*) from _membros m
                                   where exists (select 1 from public.discipulados d where d.discipulo_id = m.id and d.fim is null)),
    'visitantes', jsonb_build_object(
      'etapas', coalesce((select jsonb_object_agg(etapa, n) from (
                  select etapa, count(*) n from public.raizes_visitantes where etapa <> 'arquivado' group by etapa) x), '{}'),
      'ultimos_12_meses', (select count(*) from public.raizes_visitantes where criado_em >= v_hoje - 365),
      'viraram_membros', (select count(*) from public.raizes_visitantes where criado_em >= v_hoje - 365 and etapa = 'membro')),
    'crescimento', (select jsonb_agg(jsonb_build_object(
        'mes', to_char(mes, 'YYYY-MM'),
        'cadastros', (select count(*) from public.pessoas p where not p.crianca
                        and (p.criado_em at time zone 'America/Sao_Paulo')::date >= mes
                        and (p.criado_em at time zone 'America/Sao_Paulo')::date < (mes + interval '1 month')::date),
        'membros', (select count(*) from public.pessoas p where not p.crianca
                      and p.membro_desde >= mes and p.membro_desde < (mes + interval '1 month')::date)
      ) order by mes) from meses),
    'faixas', (select jsonb_agg(jsonb_build_object('faixa', faixa, 'n', n) order by ordem) from (
        select case when nascimento is null then 'Sem data'
                    when idade < 18 then 'Até 17' when idade < 30 then '18 a 29'
                    when idade < 45 then '30 a 44' when idade < 60 then '45 a 59' else '60 ou mais' end faixa,
               case when nascimento is null then 9 when idade < 18 then 1 when idade < 30 then 2
                    when idade < 45 then 3 when idade < 60 then 4 else 5 end ordem,
               count(*) n
          from (select nascimento, extract(year from age(v_hoje, nascimento))::int idade from _membros) x
         group by 1, 2) y),
    'sexo', jsonb_build_object(
        'feminino', (select count(*) from _membros where sexo = 'feminino'),
        'masculino', (select count(*) from _membros where sexo = 'masculino'),
        'sem', (select count(*) from _membros where sexo is null)),
    'bairros', coalesce((select jsonb_agg(jsonb_build_object('bairro', bairro, 'n', n) order by n desc, bairro) from (
        select coalesce(b.nome, 'Sem bairro') bairro, count(*) n
          from _membros m left join public.bairros b on b.id = m.bairro_id group by 1) x), '[]'),
    'trilho', coalesce((select jsonb_agg(jsonb_build_object('etapa', etapa, 'n', n) order by ordem) from (
        select etapa, ordem, count(*) n from etapas group by 1, 2) x), '[]'),
    'cultos', (select jsonb_build_object(
        'media_adultos', round(avg(adultos)), 'media_criancas', round(avg(criancas)), 'relatorios', count(*))
        from (select cr.adultos, cr.criancas from public.culto_relatorios cr
                join public.eventos e on e.id = cr.evento_id order by e.inicio desc limit 4) x),
    'decisoes', (select jsonb_build_object(
        'aceitaram_jesus', coalesce(sum(cr.aceitaram_jesus), 0), 'batismos', coalesce(sum(cr.batismos), 0),
        'reconciliacoes', coalesce(sum(cr.reconciliacoes), 0))
        from public.culto_relatorios cr join public.eventos e on e.id = cr.evento_id
       where e.inicio >= v_hoje - 365),
    'lancamento', jsonb_build_object(
        'adultos', (select count(*) from public.pessoas where ativo and not crianca),
        'entraram', (select count(*) from public.pessoas where ativo and not crianca and auth_user_id is not null),
        'cadastro_completo', (select count(*) from public.pessoas where ativo and not crianca and auth_user_id is not null
                                and celular is not null and nascimento is not null and sexo is not null and bairro_id is not null),
        'notificacoes', (select count(distinct pi.pessoa_id) from public.push_inscricoes pi
                           join public.pessoas p on p.id = pi.pessoa_id where p.ativo),
        'relatorios_gc', (select count(*) from public.gc_relatorios r join gcs on gcs.id = r.grupo_id where r.semana = v_semana),
        'leituras_semana', (select count(*) from public.leituras_feitas where feito_em >= v_hoje - 7)
                         + (select count(*) from public.devocional_reflexoes where atualizado_em >= v_hoje - 7))
  ) into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------------
-- Mapa da igreja: só totais por bairro (nunca endereço)
-- ---------------------------------------------------------------------
create or replace function public.painel_mapa()
returns table (bairro_id uuid, bairro text, lat numeric, lng numeric, membros int, sem_gc int, gcs int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tem_permissao('painel', 'ver') then
    raise exception 'Só pastores e ADM veem o painel.';
  end if;
  return query
  with m as (
    select p.id, p.bairro_id,
           exists (select 1 from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
                    where gm.pessoa_id = p.id and gm.status = 'ativo' and gm.saiu_em is null
                      and g.tipo = 'grupo_da_casa' and g.ativo) tem_gc
      from public.pessoas p
     where p.ativo and not p.crianca and public.nivel_papel(p.papel) >= public.nivel_papel('membro') and p.bairro_id is not null
  )
  select b.id, b.nome, b.lat, b.lng,
         (select count(*)::int from m where m.bairro_id = b.id),
         (select count(*)::int from m where m.bairro_id = b.id and not m.tem_gc),
         (select count(*)::int from public.grupos g where g.bairro_id = b.id and g.tipo = 'grupo_da_casa' and g.ativo and g.status <> 'pausado')
    from public.bairros b
   where exists (select 1 from m where m.bairro_id = b.id)
      or exists (select 1 from public.grupos g where g.bairro_id = b.id and g.tipo = 'grupo_da_casa' and g.ativo and g.status <> 'pausado')
   order by 5 desc, b.nome;
end;
$$;

-- ---------------------------------------------------------------------
-- Equilíbrio dos 5 propósitos (eventos, cultos e turmas de cursos)
-- ---------------------------------------------------------------------
create or replace function public.painel_propositos(p_meses int default 12)
returns table (proposito public.proposito, eventos int, cultos int, turmas int)
language plpgsql stable security definer set search_path = public as $$
declare
  v_desde timestamptz := now() - make_interval(months => greatest(1, least(coalesce(p_meses, 12), 36)));
begin
  if not public.tem_permissao('painel', 'ver') then
    raise exception 'Só pastores e ADM veem o painel.';
  end if;
  return query
  select pr.p,
         (select count(*)::int from public.eventos e where e.proposito = pr.p and e.tipo <> 'culto' and not e.cancelado
             and e.inicio >= v_desde and e.inicio <= now()),
         (select count(*)::int from public.eventos e where e.proposito = pr.p and e.tipo = 'culto' and not e.cancelado
             and e.inicio >= v_desde and e.inicio <= now()),
         (select count(*)::int from public.turmas t join public.cursos c on c.id = t.curso_id
           where c.proposito = pr.p and coalesce(t.inicio::timestamptz, t.criado_em) >= v_desde)
    from unnest(enum_range(null::public.proposito)) pr(p);
end;
$$;

-- ---------------------------------------------------------------------
-- Painel do Grupo da Casa (liderança, supervisão, pastores e ADM)
-- ---------------------------------------------------------------------
create or replace function public.painel_gc(p_grupo uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  g public.grupos;
  v_hoje date := public.hoje_local();
  v_atual date := public.segunda_da_semana(public.hoje_local());
  v_faltas int := coalesce((public.config_discipulado() ->> 'faltas_gc')::int, 3);
  r jsonb;
begin
  select * into g from public.grupos where id = p_grupo and tipo = 'grupo_da_casa';
  if g.id is null then raise exception 'Grupo da Casa não encontrado.'; end if;
  if not public.ve_relatorios(p_grupo) then
    raise exception 'Só a liderança do grupo, a supervisão e os pastores veem o painel do grupo.';
  end if;

  with
  participantes as (
    select gm.pessoa_id from public.grupo_membros gm
     where gm.grupo_id = p_grupo and gm.status = 'ativo' and gm.saiu_em is null
  ),
  semanas as (
    select v_atual - 7 * n semana from generate_series(7, 0, -1) n
     where v_atual - 7 * n >= least(public.segunda_da_semana((g.criado_em at time zone 'America/Sao_Paulo')::date),
                                    (select min(rel.semana) from public.gc_relatorios rel where rel.grupo_id = p_grupo))
  )
  select jsonb_build_object(
    'grupo', jsonb_build_object('id', g.id, 'nome', g.nome, 'status', g.status, 'perfil', g.perfil),
    'participantes', (select count(*) from participantes),
    'semanas', coalesce((select jsonb_agg(jsonb_build_object(
        'semana', s.semana,
        'situacao', case when rel.id is null then (case when s.semana = v_atual then 'atual' else 'pendente' end)
                         when rel.houve_encontro then 'enviado' else 'sem_encontro' end,
        'presentes', (select count(*) from public.gc_presencas pr where pr.relatorio_id = rel.id),
        'visitantes', (select count(*) from public.raizes_visitantes rv where rv.relatorio_id = rel.id)
      ) order by s.semana)
      from semanas s left join public.gc_relatorios rel on rel.grupo_id = p_grupo and rel.semana = s.semana), '[]'),
    'faltando', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'faltas', f.n) order by f.n desc, p.nome)
        from participantes pa
        join public.pessoas p on p.id = pa.pessoa_id
        cross join lateral (select public.faltas_seguidas_gc(pa.pessoa_id, p_grupo) n) f
       where f.n >= v_faltas), '[]'),
    'limite_faltas', v_faltas,
    'sem_discipulador', (select count(*) from participantes pa
        where not exists (select 1 from public.discipulados d where d.discipulo_id = pa.pessoa_id and d.fim is null)),
    'visitantes_8_semanas', (select count(*) from public.raizes_visitantes rv
        where rv.grupo_id = p_grupo and rv.criado_em >= v_atual - 49),
    'lideres_treinamento', coalesce((select jsonb_agg(p.nome order by p.nome) from public.funcoes f
        join public.pessoas p on p.id = f.pessoa_id
       where f.grupo_id = p_grupo and f.funcao = 'lider_treinamento' and f.inicio <= v_hoje and (f.fim is null or f.fim >= v_hoje)), '[]'),
    'multiplicou', (select count(*) from public.grupos fg where fg.origem_id = p_grupo)
  ) into r;
  return r;
end;
$$;

revoke all on function public.painel_pastoral() from public, anon;
revoke all on function public.painel_mapa() from public, anon;
revoke all on function public.painel_propositos(int) from public, anon;
revoke all on function public.painel_gc(uuid) from public, anon;
revoke all on function public.salvar_metas(jsonb) from public, anon;
grant execute on function public.painel_pastoral() to authenticated;
grant execute on function public.painel_mapa() to authenticated;
grant execute on function public.painel_propositos(int) to authenticated;
grant execute on function public.painel_gc(uuid) to authenticated;
grant execute on function public.salvar_metas(jsonb) to authenticated;
