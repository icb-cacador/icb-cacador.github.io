-- Minhas metas, segunda versão:
-- 1. compartilhar uma meta com o discipulador (só a que a pessoa escolher), com uma conversa entre os dois;
-- 2. revisões de junho e dezembro;
-- 3. números gerais para o painel pastoral (sem nomes nem conteúdo).
-- O diário continua sendo só da pessoa, mesmo na meta compartilhada.

-- Guarda PARA QUEM a pessoa compartilhou. Se o discipulador mudar ou o discipulado acabar, o acesso acaba junto:
-- o novo discipulador não herda nada.
alter table public.metas add column compartilhada_com uuid references public.pessoas (id) on delete set null;
create index metas_compartilhada_idx on public.metas (compartilhada_com) where compartilhada_com is not null;

create table public.meta_conversas (
  id         uuid primary key default gen_random_uuid(),
  meta_id    uuid not null references public.metas (id) on delete cascade,
  autor_id   uuid references public.pessoas (id) on delete set null,
  -- O discipulador desta conversa: um discipulador novo não lê o que foi dito ao anterior
  com_id     uuid references public.pessoas (id) on delete set null,
  texto      text not null check (length(trim(texto)) between 1 and 1000),
  criado_em  timestamptz not null default now()
);
create index meta_conversas_meta_idx on public.meta_conversas (meta_id, criado_em);

create table public.meta_revisoes (
  pessoa_id      uuid not null references public.pessoas (id) on delete cascade,
  ano            int not null,
  periodo        text not null check (periodo in ('junho', 'dezembro')),
  deus_fez       text check (length(deus_fez) <= 2000),
  ajustes        text check (length(ajustes) <= 2000),
  gratidao       text check (length(gratidao) <= 2000),
  atualizada_em  timestamptz not null default now(),
  primary key (pessoa_id, ano, periodo)
);
alter table public.meta_conversas enable row level security;
alter table public.meta_revisoes enable row level security;
revoke all on public.meta_conversas, public.meta_revisoes from anon, authenticated;

create or replace function public.discipulador_atual(p uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select discipulador_id from public.discipulados where discipulo_id = p and fim is null
$$;

create or replace function public.nome_do_discipulador(p uuid)
returns text language sql stable security definer set search_path = public as $$
  select nome from public.pessoas where id = public.discipulador_atual(p)
$$;

-- Com quem a meta está compartilhada agora (nulo quando o discipulado acabou ou mudou)
create or replace function public.meta_acompanha(m public.metas)
returns uuid language sql stable security definer set search_path = public as $$
  select m.compartilhada_com where m.compartilhada_com = public.discipulador_atual(m.pessoa_id)
$$;

create or replace function public.meta_json(m public.metas)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(m) - 'pessoa_id' - 'compartilhada_com' || jsonb_build_object(
    'percentual', public.meta_percentual(m),
    'compartilhada', public.meta_acompanha(m) is not null,
    'passos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'titulo', p.titulo, 'prazo', p.prazo, 'feito', p.feito_em is not null)
                                         order by p.ordem) from public.meta_passos p where p.meta_id = m.id), '[]'),
    'comentarios', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'texto', c.texto, 'criado_em', c.criado_em)
                                              order by c.criado_em desc, c.id) from public.meta_comentarios c where c.meta_id = m.id), '[]'),
    'conversa', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'texto', c.texto, 'criado_em', c.criado_em,
                                             'autor', a.nome, 'meu', c.autor_id = public.eu()) order by c.criado_em, c.id)
                            from public.meta_conversas c left join public.pessoas a on a.id = c.autor_id
                           where c.meta_id = m.id and public.eu() in (m.pessoa_id, c.com_id)), '[]'))
$$;

create or replace function public.revisao_aberta(p_ano int, p_periodo text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.hoje_local() >= make_date(p_ano, case p_periodo when 'junho' then 6 else 12 end, 1)
$$;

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
    'discipulador', public.nome_do_discipulador(v_eu),
    'revisoes', jsonb_build_object('junho', public.revisao_aberta(v_ano, 'junho'), 'dezembro', public.revisao_aberta(v_ano, 'dezembro'),
      'feitas', coalesce((select jsonb_agg(r.periodo) from public.meta_revisoes r where r.pessoa_id = v_eu and r.ano = v_ano), '[]')),
    'metas', coalesce((select jsonb_agg(public.meta_json(m) order by (m.status = 'concluida'), (m.status = 'pausada'), m.criada_em)
                         from public.metas m where m.pessoa_id = v_eu and m.ano = v_ano), '[]'));
end $$;

-- A dona vê tudo; o discipulador com quem ela compartilhou vê sem o diário
create or replace function public.minha_meta(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); m public.metas;
begin
  select * into m from public.metas where id = p_id;
  if v_eu is not null and m.pessoa_id = v_eu then
    return public.meta_json(m) || jsonb_build_object('minha', true, 'discipulador', public.nome_do_discipulador(v_eu));
  elsif v_eu is not null and public.meta_acompanha(m) = v_eu then
    return public.meta_json(m) - 'comentarios' || jsonb_build_object('minha', false, 'comentarios', '[]'::jsonb,
      'pessoa', (select nome from public.pessoas where id = m.pessoa_id),
      'discipulado_id', (select id from public.discipulados where discipulo_id = m.pessoa_id and fim is null));
  end if;
  raise exception 'Meta não encontrada.';
end $$;

-- Aviso curto, sem dizer qual é a meta nem o que foi escrito
create or replace function public.avisar_metas_partilha(p_meta uuid, p_para uuid, p_titulo text, p_corpo text)
returns void language sql security definer set search_path = public as $$
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
  values (p_titulo, p_corpo, '#/metas/' || p_meta, 'pessoas', array[p_para], 'metas_partilha', p_meta)
$$;

create or replace function public.compartilhar_meta(p_meta uuid, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare m public.metas; v_quem uuid;
begin
  m := public.minha_meta_ou_erro(p_meta);
  if not p_sim then
    update public.metas set compartilhada_com = null where id = m.id;
    update public.notificacoes set status = 'cancelada' where origem = 'metas_partilha' and origem_id = m.id and status = 'agendada';
    return;
  end if;
  v_quem := public.discipulador_atual(m.pessoa_id);
  if v_quem is null then raise exception 'Você ainda não tem um discipulador para compartilhar a meta.'; end if;
  if m.compartilhada_com is not distinct from v_quem then return; end if;
  update public.metas set compartilhada_com = v_quem where id = m.id;
  perform public.avisar_metas_partilha(m.id, v_quem, 'Uma meta para acompanhar',
    (select nome from public.pessoas where id = m.pessoa_id) || ' compartilhou uma meta com você.');
end $$;

create or replace function public.conversar_meta(p_meta uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); m public.metas; v_quem uuid;
begin
  select * into m from public.metas where id = p_meta for update;
  v_quem := public.meta_acompanha(m);
  if v_eu is null or m.id is null or (m.pessoa_id <> v_eu and v_quem is distinct from v_eu) then raise exception 'Meta não encontrada.'; end if;
  if v_quem is null then raise exception 'Compartilhe a meta com o seu discipulador para conversar por aqui.'; end if;
  if length(trim(coalesce(p_texto, ''))) not between 1 and 1000 then raise exception 'Escreva a mensagem (até 1000 letras).'; end if;
  insert into public.meta_conversas (meta_id, autor_id, com_id, texto) values (m.id, v_eu, v_quem, trim(p_texto));
  perform public.avisar_metas_partilha(m.id, case when v_eu = v_quem then m.pessoa_id else v_quem end, 'Conversa sobre uma meta',
    (select nome from public.pessoas where id = v_eu) || ' escreveu para você.');
end $$;

create or replace function public.apagar_conversa_meta(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.meta_conversas where id = p_id and autor_id = public.eu();
  if not found then raise exception 'Mensagem não encontrada.'; end if;
end $$;

-- Metas que uma pessoa que eu discipulo compartilhou comigo
create or replace function public.metas_do_discipulado(p_discipulado uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.meta_json(m) - 'comentarios' - 'conversa' order by m.ano desc, (m.status = 'concluida'), m.criada_em), '[]')
    from public.discipulados d join public.metas m on m.pessoa_id = d.discipulo_id
   where d.id = p_discipulado and d.fim is null and d.discipulador_id = public.eu() and public.meta_acompanha(m) = public.eu()
$$;

-- Revisões -------------------------------------------------------------
create or replace function public.minha_revisao_metas(p_ano int, p_periodo text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  return jsonb_build_object('aberta', public.revisao_aberta(p_ano, p_periodo),
    'revisao', (select to_jsonb(r) - 'pessoa_id' from public.meta_revisoes r where r.pessoa_id = v_eu and r.ano = p_ano and r.periodo = p_periodo),
    'metas', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'titulo', m.titulo, 'pilar', m.pilar, 'status', m.status,
                                          'percentual', public.meta_percentual(m)) order by m.criada_em)
                         from public.metas m where m.pessoa_id = v_eu and m.ano = p_ano), '[]'));
end $$;

create or replace function public.salvar_revisao_metas(p_ano int, p_periodo text, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_deus text := nullif(trim(p_dados ->> 'deus_fez'), '');
        v_ajustes text := nullif(trim(p_dados ->> 'ajustes'), ''); v_gratidao text := nullif(trim(p_dados ->> 'gratidao'), '');
begin
  if v_eu is null then raise exception 'Entre no app.' using errcode = '42501'; end if;
  if p_periodo is null or p_periodo not in ('junho', 'dezembro') then raise exception 'Revisão não encontrada.'; end if;
  if not exists (select 1 from public.metas where pessoa_id = v_eu and ano = p_ano) then raise exception 'Você não tem metas neste ano.'; end if;
  if not public.revisao_aberta(p_ano, p_periodo) then raise exception 'Esta revisão ainda não chegou.'; end if;
  if coalesce(v_deus, v_ajustes, v_gratidao) is null then raise exception 'Responda pelo menos uma pergunta.'; end if;
  if greatest(length(v_deus), length(v_ajustes), length(v_gratidao)) > 2000 then raise exception 'Cada resposta pode ter até 2000 letras.'; end if;
  insert into public.meta_revisoes (pessoa_id, ano, periodo, deus_fez, ajustes, gratidao) values (v_eu, p_ano, p_periodo, v_deus, v_ajustes, v_gratidao)
  on conflict (pessoa_id, ano, periodo) do update
    set deus_fez = excluded.deus_fez, ajustes = excluded.ajustes, gratidao = excluded.gratidao, atualizada_em = now();
end $$;

-- Painel pastoral: só totais, e só a partir de 5 pessoas (com menos, daria para adivinhar de quem são)
create or replace function public.painel_metas()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_este int := extract(year from public.hoje_local())::int;
begin
  if not public.tem_permissao('painel', 'ver') then
    raise exception 'Só pastores e ADM veem o painel.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(case when x.pessoas < 5 then jsonb_build_object('ano', x.ano, 'poucos', true) else
      jsonb_build_object('ano', x.ano, 'poucos', false, 'pessoas', x.pessoas, 'metas', x.metas, 'concluidas', x.concluidas, 'media', x.media,
        'pilares', jsonb_build_object('deus', x.deus, 'familia', x.familia, 'pessoal', x.pessoal, 'ministerio', x.ministerio)) end order by x.ano)
    from (select m.ano, count(distinct m.pessoa_id) pessoas, count(*) metas, count(*) filter (where m.status = 'concluida') concluidas,
                 floor(avg(public.meta_percentual(m)) filter (where m.status <> 'pausada'))::int media,
                 count(*) filter (where pilar = 'deus') deus, count(*) filter (where pilar = 'familia') familia,
                 count(*) filter (where pilar = 'pessoal') pessoal, count(*) filter (where pilar = 'ministerio') ministerio
            from public.metas m join public.pessoas p on p.id = m.pessoa_id and p.ativo
           where m.ano in (v_este, v_este + 1) group by m.ano) x), '[]');
end $$;

-- Avisos ---------------------------------------------------------------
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
    when 'leitura' then 'leitura' when 'metas' then 'metas' when 'metas_partilha' then 'metas'
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    when 'kids_aprendeu' then 'kids_aulas'
    else 'outros' end
$$;

-- Dia 1º às 08:00, menos em janeiro. Em junho e dezembro o convite é para a revisão (inclui quem já concluiu).
create or replace function public.agendar_lembrete_metas(p_dia date default public.hoje_local())
returns int language plpgsql security definer set search_path = public as $$
declare v_pessoas uuid[]; v_quando timestamptz := public.instante_local(p_dia, '08:00'); v_mes int := extract(month from p_dia)::int;
        v_ano int := extract(year from p_dia)::int; v_revisao boolean := v_mes in (6, 12);
begin
  if extract(day from p_dia) <> 1 or v_mes = 1 then return 0; end if;
  if exists (select 1 from public.notificacoes where origem = 'metas' and status <> 'cancelada'
               and (coalesce(criada_para, agendada_para) at time zone 'America/Sao_Paulo')::date = p_dia) then return 0; end if;
  v_pessoas := array(select distinct pessoa_id from public.metas where ano = v_ano and (status = 'andamento' or (v_revisao and status = 'concluida')));
  if cardinality(v_pessoas) = 0 then return 0; end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, agendada_para, criada_para, criado_por)
  values (
    case v_mes when 6 then 'Metade do ano: hora de rever suas metas' when 12 then 'O que Deus fez no seu ano?' else 'Como estão suas metas?' end,
    case v_mes when 6 then 'Pare um pouco, agradeça e ajuste o que for preciso para o segundo semestre.'
               when 12 then 'Reveja suas metas, agradeça e comece a sonhar com o próximo ano.'
               else 'Um mês novo começou. Reserve 5 minutos para marcar o que avançou e escolher o próximo passo.' end,
    case when v_revisao then '#/metas/revisao/' || v_ano || '/' || case v_mes when 6 then 'junho' else 'dezembro' end else '#/metas' end,
    'pessoas', v_pessoas, 'metas', greatest(v_quando, now()), v_quando, null);
  return cardinality(v_pessoas);
end $$;

-- LGPD -----------------------------------------------------------------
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
  );
end $$;

create or replace function public.apagar_metas_anonimizado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.metas where pessoa_id = new.id;
  delete from public.meta_revisoes where pessoa_id = new.id;
  delete from public.meta_conversas where autor_id = new.id;
  return new;
end $$;

revoke execute on function public.discipulador_atual(uuid), public.nome_do_discipulador(uuid), public.meta_acompanha(public.metas),
  public.revisao_aberta(int, text), public.avisar_metas_partilha(uuid, uuid, text, text), public.compartilhar_meta(uuid, boolean),
  public.conversar_meta(uuid, text), public.apagar_conversa_meta(uuid), public.metas_do_discipulado(uuid),
  public.minha_revisao_metas(int, text), public.salvar_revisao_metas(int, text, jsonb), public.painel_metas() from public, anon, authenticated;
grant execute on function public.compartilhar_meta(uuid, boolean), public.conversar_meta(uuid, text), public.apagar_conversa_meta(uuid),
  public.metas_do_discipulado(uuid), public.minha_revisao_metas(int, text), public.salvar_revisao_metas(int, text, jsonb),
  public.painel_metas() to authenticated;
