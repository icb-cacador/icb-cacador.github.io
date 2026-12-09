-- =====================================================================
-- Fase 2, Etapa 1 — Discipulado
--
-- Cada pessoa pode ter um discipulador ("quem cuida de quem"). Pastores veem a árvore toda;
-- cada discipulador vê a sua parte. Os encontros (data, tema, conversa, próximos passos) são
-- privados: só o discipulador e a supervisão pastoral leem. Quem pode discipular: indicado
-- por pastor/ADM; líderes e colíderes de Grupo da Casa e pastores já podem.
-- Alertas: membro sem discipulador, discipulador com gente demais, discipulado sem encontro,
-- faltas seguidas no GC. Guia de encontros sugerido, editável pelos pastores.
-- =====================================================================

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('discipulado', '{"limite": 5, "dias_sem_encontro": 21, "faltas_gc": 3}',
   'Discipulado: limite de discipulados por discipulador, dias sem encontro e faltas seguidas no GC para os alertas.', false)
on conflict (chave) do nothing;

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('discipulado', 'gerir', '{pastor,adm}', '{}',
   'Ver a árvore toda e o conteúdo dos encontros, definir discipuladores e editar o guia')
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
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.discipulados (
  id              uuid primary key default gen_random_uuid(),
  discipulador_id uuid not null references public.pessoas (id) on delete cascade,
  discipulo_id    uuid not null references public.pessoas (id) on delete cascade,
  inicio          date not null default public.hoje_local(),
  fim             date,
  criado_por      uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em       timestamptz not null default now(),
  check (discipulador_id <> discipulo_id),
  check (fim is null or fim >= inicio)
);
create unique index discipulados_vigente_idx on public.discipulados (discipulo_id) where fim is null;
create index discipulados_discipulador_idx on public.discipulados (discipulador_id) where fim is null;

create table public.discipulado_guia (
  id        uuid primary key default gen_random_uuid(),
  ordem     smallint not null default 0,
  titulo    text not null check (length(trim(titulo)) between 1 and 80),
  descricao text check (descricao is null or length(descricao) <= 1000),
  ativo     boolean not null default true
);

create table public.discipulado_encontros (
  id              uuid primary key default gen_random_uuid(),
  discipulado_id  uuid not null references public.discipulados (id) on delete cascade,
  data            date not null,
  guia_id         uuid references public.discipulado_guia (id) on delete set null,
  tema            text check (tema is null or length(tema) <= 120),
  conversa        text check (conversa is null or length(conversa) <= 4000),
  proximos_passos text check (proximos_passos is null or length(proximos_passos) <= 1000),
  criado_por      uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);
create index discipulado_encontros_idx on public.discipulado_encontros (discipulado_id, data desc);
create trigger discipulado_encontros_atualizado before update on public.discipulado_encontros
  for each row execute function public.tocar_atualizado_em();

alter table public.discipulados enable row level security;
alter table public.discipulado_guia enable row level security;
alter table public.discipulado_encontros enable row level security;

insert into public.discipulado_guia (ordem, titulo, descricao) values
  (1, 'Conhecer a história', 'Ouvir a história de vida e a caminhada com Deus. Combinar o ritmo dos encontros.'),
  (2, 'Certeza da salvação', 'Graça, arrependimento e a nova vida em Cristo (Ef 2.8-9; Jo 3.16).'),
  (3, 'Vida devocional', 'Oração e leitura da Bíblia todos os dias. Combinar um plano de leitura.'),
  (4, 'Batismo e Ceia', 'O que significam e por que fazemos. Próximo passo: o batismo, se ainda não foi batizado.'),
  (5, 'Vida em comunidade', 'Grupo da Casa, culto e família-igreja. Ninguém cresce sozinho.'),
  (6, 'Perdão', 'Receber e liberar perdão. Cura das feridas.'),
  (7, 'Generosidade', 'Dízimos, ofertas e uma vida generosa.'),
  (8, 'Servir', 'Dons e ministérios: onde Deus quer que eu sirva.'),
  (9, 'Compartilhar a fé', 'Contar o que Deus fez e convidar alguém para o GC.');

-- ---------------------------------------------------------------------
-- Funções auxiliares
-- ---------------------------------------------------------------------
create or replace function public.gere_discipulado()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.tem_permissao('discipulado', 'gerir'), false)
$$;

create or replace function public.config_discipulado()
returns jsonb language sql stable security definer set search_path = public as $$
  select '{"limite": 5, "dias_sem_encontro": 21, "faltas_gc": 3}'::jsonb
         || coalesce((select valor from public.configuracoes where chave = 'discipulado'), '{}'::jsonb)
$$;

-- Por que a pessoa pode discipular: 'pastor', 'lider_gc', 'indicado' (nulo = não pode)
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
         and exists (select 1 from public.pessoas where id = p and public.nivel_papel(papel) >= 2) then 'indicado'
  end
$$;

create or replace function public.pode_discipular(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.motivo_discipular(p) is not null
$$;

-- Todos abaixo de uma pessoa na árvore (discípulos, discípulos dos discípulos…)
create or replace function public.ramo_discipulado(p uuid)
returns table (pessoa_id uuid) language sql stable security definer set search_path = public as $$
  with recursive r(id) as (
    select discipulo_id from public.discipulados where discipulador_id = p and fim is null
    union
    select d.discipulo_id from public.discipulados d join r on d.discipulador_id = r.id where d.fim is null
  )
  select id from r
$$;

-- Quem lidera algum GC em que a pessoa participa pode definir o discipulador dela
create or replace function public.pode_definir_discipulador(p_discipulo uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.gere_discipulado() or exists (
    select 1 from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
    where gm.pessoa_id = p_discipulo and gm.status = 'ativo' and gm.saiu_em is null
      and g.tipo = 'grupo_da_casa' and public.lidera_grupo(g.id))
$$;

-- Encontros seguidos do GC (com encontro) em que a pessoa não esteve, desde que entrou
create or replace function public.faltas_seguidas_gc(p_pessoa uuid, p_grupo uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.gc_relatorios r
  where r.grupo_id = p_grupo and r.houve_encontro
    and r.data_encontro >= coalesce((select max(entrou_em) from public.grupo_membros
                                     where grupo_id = p_grupo and pessoa_id = p_pessoa and saiu_em is null), '-infinity'::date)
    and r.data_encontro > coalesce((select max(r2.data_encontro) from public.gc_relatorios r2
                                    join public.gc_presencas pr on pr.relatorio_id = r2.id and pr.pessoa_id = p_pessoa
                                    where r2.grupo_id = p_grupo), '-infinity'::date)
$$;

-- GC atual da pessoa (o primeiro, se houver mais de um)
create or replace function public.gc_da_pessoa(p uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select g.id from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
  where gm.pessoa_id = p and gm.status = 'ativo' and gm.saiu_em is null and g.tipo = 'grupo_da_casa' and g.ativo
  order by gm.entrou_em nulls last limit 1
$$;

create or replace function public.ultimo_encontro_discipulado(p_discipulado uuid)
returns date language sql stable security definer set search_path = public as $$
  select max(data) from public.discipulado_encontros where discipulado_id = p_discipulado
$$;

-- Lembrete para o discipulador quando o discipulado fica muito tempo sem encontro
create or replace function public.agendar_lembrete_discipulado(p_discipulado uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.discipulados;
  v_base date;
  v_dias int := (public.config_discipulado() ->> 'dias_sem_encontro')::int;
  v_nome text;
begin
  update public.notificacoes set status = 'cancelada'
   where origem = 'discipulado_lembrete' and origem_id = p_discipulado and status = 'agendada';
  select * into d from public.discipulados where id = p_discipulado;
  if d.id is null or d.fim is not null then return; end if;
  v_base := coalesce(public.ultimo_encontro_discipulado(d.id), d.inicio);
  select split_part(nome, ' ', 1) into v_nome from public.pessoas where id = d.discipulo_id;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
  values ('Discipulado: ' || v_nome,
          case when public.ultimo_encontro_discipulado(d.id) is null
               then 'Ainda não há encontro registrado com ' || v_nome || '. Que tal marcar um café esta semana?'
               else 'Faz ' || v_dias || ' dias do último encontro com ' || v_nome || '. Que tal marcar o próximo?' end,
          '#/discipulado/' || d.id, 'pessoas', array[d.discipulador_id], 'discipulado_lembrete', d.id,
          greatest(public.instante_local(v_base + v_dias, '09:00'), now() + interval '1 hour'));
end $$;

-- ---------------------------------------------------------------------
-- Gestão: quem pode discipular e quem cuida de quem
-- ---------------------------------------------------------------------
create or replace function public.marcar_discipulador(p_pessoa uuid, p_sim boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.gere_discipulado() then
    raise exception 'Só os pastores indicam quem pode discipular.' using errcode = '42501';
  end if;
  if p_sim then
    if not exists (select 1 from public.pessoas where id = p_pessoa and ativo and public.nivel_papel(papel) >= 2) then
      raise exception 'Só um Membro pode ser indicado para discipular.';
    end if;
    if not exists (select 1 from public.funcoes where pessoa_id = p_pessoa and funcao = 'discipulador' and grupo_id is null
                     and inicio <= current_date and (fim is null or fim >= current_date)) then
      insert into public.funcoes (pessoa_id, grupo_id, funcao) values (p_pessoa, null, 'discipulador');
    end if;
  else
    delete from public.funcoes
     where pessoa_id = p_pessoa and funcao = 'discipulador' and grupo_id is null and inicio >= current_date;
    update public.funcoes set fim = current_date - 1
     where pessoa_id = p_pessoa and funcao = 'discipulador' and grupo_id is null and (fim is null or fim >= current_date);
    if not public.pode_discipular(p_pessoa) then
      select count(*) into v_n from public.discipulados where discipulador_id = p_pessoa and fim is null;
      if v_n > 0 then
        raise exception 'Esta pessoa ainda cuida de % pessoa(s). Passe o discipulado delas para outra pessoa antes.', v_n;
      end if;
    end if;
  end if;
end $$;

-- Define (ou encerra, com discipulador nulo) quem cuida da pessoa
create or replace function public.definir_discipulador(p_discipulo uuid, p_discipulador uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_atual public.discipulados;
  v_id uuid;
  v_nome_discipulo text;
  v_nome_discipulador text;
begin
  if public.eu() is null or not public.pode_definir_discipulador(p_discipulo) then
    raise exception 'Só os pastores e a liderança do GC da pessoa definem o discipulador.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.pessoas where id = p_discipulo and ativo) then
    raise exception 'Pessoa não encontrada.';
  end if;
  if p_discipulo = public.eu() and not public.gere_discipulado() then
    raise exception 'Quem define o seu discipulador são os pastores.' using errcode = '42501';
  end if;
  select * into v_atual from public.discipulados where discipulo_id = p_discipulo and fim is null;
  if p_discipulador is not null and v_atual.discipulador_id = p_discipulador then
    return v_atual.id;
  end if;
  if p_discipulador is not null then
    if p_discipulador = p_discipulo then
      raise exception 'A pessoa não pode discipular a si mesma.';
    end if;
    if not public.pode_discipular(p_discipulador) then
      raise exception 'Esta pessoa ainda não foi indicada para discipular.';
    end if;
    if p_discipulador in (select pessoa_id from public.ramo_discipulado(p_discipulo)) then
      raise exception 'Não dá: quem discipularia já está debaixo do cuidado desta pessoa.';
    end if;
  end if;

  if v_atual.id is not null then
    update public.discipulados set fim = greatest(inicio, public.hoje_local()) where id = v_atual.id;
    update public.notificacoes set status = 'cancelada'
     where origem = 'discipulado_lembrete' and origem_id = v_atual.id and status = 'agendada';
  end if;
  if p_discipulador is null then return null; end if;

  insert into public.discipulados (discipulador_id, discipulo_id) values (p_discipulador, p_discipulo) returning id into v_id;
  select nome into v_nome_discipulo from public.pessoas where id = p_discipulo;
  select nome into v_nome_discipulador from public.pessoas where id = p_discipulador;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id) values
    ('Novo discipulado', 'Você vai acompanhar ' || v_nome_discipulo || ' no discipulado. Que tal marcar o primeiro encontro?',
     '#/discipulado/' || v_id, 'pessoas', array_remove(array[p_discipulador], public.eu()), 'discipulado', v_id),
    ('Discipulado', v_nome_discipulador || ' vai caminhar com você no discipulado.',
     '#/discipulado', 'pessoas', array_remove(array[p_discipulo], public.eu()), 'discipulado', v_id);
  perform public.agendar_lembrete_discipulado(v_id);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Encontros (só o discipulador atual registra; pastores leem)
-- ---------------------------------------------------------------------
create or replace function public.registrar_encontro_discipulado(p_id uuid, p_discipulado uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  d public.discipulados;
  v_id uuid := p_id;
  v_data date := nullif(p_dados ->> 'data', '')::date;
  v_guia uuid := nullif(p_dados ->> 'guia_id', '')::uuid;
begin
  if p_id is not null then
    select discipulado_id into p_discipulado from public.discipulado_encontros where id = p_id;
  end if;
  select * into d from public.discipulados where id = p_discipulado;
  if d.id is null or d.discipulador_id <> public.eu() or d.fim is not null then
    raise exception 'Só quem discipula a pessoa registra os encontros.' using errcode = '42501';
  end if;
  if v_data is null or v_data > public.hoje_local() then
    raise exception 'Informe a data do encontro (hoje ou antes).';
  end if;
  if v_guia is not null and not exists (select 1 from public.discipulado_guia where id = v_guia) then
    v_guia := null;
  end if;
  if p_id is null then
    insert into public.discipulado_encontros (discipulado_id, data, guia_id, tema, conversa, proximos_passos)
    values (d.id, v_data, v_guia, nullif(trim(p_dados ->> 'tema'), ''), nullif(trim(p_dados ->> 'conversa'), ''),
            nullif(trim(p_dados ->> 'proximos_passos'), ''))
    returning id into v_id;
  else
    update public.discipulado_encontros set data = v_data, guia_id = v_guia,
      tema = nullif(trim(p_dados ->> 'tema'), ''), conversa = nullif(trim(p_dados ->> 'conversa'), ''),
      proximos_passos = nullif(trim(p_dados ->> 'proximos_passos'), '')
    where id = p_id;
  end if;
  perform public.agendar_lembrete_discipulado(d.id);
  return v_id;
end $$;

create or replace function public.apagar_encontro_discipulado(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_disc uuid;
begin
  select e.discipulado_id into v_disc from public.discipulado_encontros e
    join public.discipulados d on d.id = e.discipulado_id
   where e.id = p_id and d.discipulador_id = public.eu() and d.fim is null;
  if v_disc is null then
    raise exception 'Só quem discipula a pessoa apaga os encontros.' using errcode = '42501';
  end if;
  delete from public.discipulado_encontros where id = p_id;
  perform public.agendar_lembrete_discipulado(v_disc);
end $$;

-- ---------------------------------------------------------------------
-- Telas
-- ---------------------------------------------------------------------
create or replace function public.guia_discipulado()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordem', ordem, 'titulo', titulo, 'descricao', descricao)
                            order by ordem, titulo), '[]'::jsonb)
  from public.discipulado_guia where ativo and public.eu() is not null
$$;

-- Resumo de um discipulado (para listas): sem o conteúdo dos encontros
create or replace function public.resumo_discipulado(p_discipulado uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', d.id, 'pessoa_id', p.id, 'nome', p.nome, 'foto_url', p.foto_url, 'celular', p.celular, 'desde', d.inicio,
    'ultimo_encontro', u.ultimo, 'encontros', (select count(*) from public.discipulado_encontros where discipulado_id = d.id),
    'dias_sem_encontro', public.hoje_local() - coalesce(u.ultimo, d.inicio),
    'gc', (select nome from public.grupos where id = gc.id),
    'faltas_gc', case when gc.id is null then 0 else public.faltas_seguidas_gc(p.id, gc.id) end,
    -- próximo assunto do guia: o primeiro ainda não conversado depois do último que foi
    'proximo_guia', (select titulo from public.discipulado_guia gu where gu.ativo
                       and not exists (select 1 from public.discipulado_encontros e where e.discipulado_id = d.id and e.guia_id = gu.id)
                     order by gu.ordem <= coalesce((select max(g2.ordem) from public.discipulado_encontros e
                                                     join public.discipulado_guia g2 on g2.id = e.guia_id
                                                     where e.discipulado_id = d.id), -1), gu.ordem limit 1))
  from public.discipulados d
  join public.pessoas p on p.id = d.discipulo_id
  cross join lateral (select public.ultimo_encontro_discipulado(d.id) ultimo) u
  cross join lateral (select public.gc_da_pessoa(p.id) id) gc
  where d.id = p_discipulado
$$;

create or replace function public.meu_discipulado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_eu uuid := public.eu();
  v_cfg jsonb := public.config_discipulado();
  v_lidero boolean;
begin
  if v_eu is null then raise exception 'Entre para ver o discipulado.' using errcode = '42501'; end if;
  v_lidero := exists (select 1 from public.grupos g where g.tipo = 'grupo_da_casa' and g.ativo and public.lidera_grupo(g.id));
  return jsonb_build_object(
    'gestor', public.gere_discipulado(),
    'posso_discipular', public.pode_discipular(v_eu),
    'limite', (v_cfg ->> 'limite')::int,
    'dias_sem_encontro', (v_cfg ->> 'dias_sem_encontro')::int,
    'faltas_gc', (v_cfg ->> 'faltas_gc')::int,
    'meu_discipulador', (select jsonb_build_object('nome', p.nome, 'foto_url', p.foto_url, 'celular', p.celular, 'desde', d.inicio,
                                                   'ultimo_encontro', public.ultimo_encontro_discipulado(d.id))
                         from public.discipulados d join public.pessoas p on p.id = d.discipulador_id
                         where d.discipulo_id = v_eu and d.fim is null),
    'discipulos', coalesce((select jsonb_agg(public.resumo_discipulado(d.id) order by p.nome)
                            from public.discipulados d join public.pessoas p on p.id = d.discipulo_id
                            where d.discipulador_id = v_eu and d.fim is null), '[]'::jsonb),
    'no_ramo', (select count(*) from public.ramo_discipulado(v_eu)),
    -- GCs que lidero: quem tem e quem não tem discipulador
    'meus_gcs', case when v_lidero then coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'pessoas', (
        select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel,
                 'discipulador_id', d.discipulador_id, 'discipulador', dp.nome) order by p.nome), '[]'::jsonb)
        from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id and p.ativo
        left join public.discipulados d on d.discipulo_id = p.id and d.fim is null
        left join public.pessoas dp on dp.id = d.discipulador_id
        where gm.grupo_id = g.id and gm.status = 'ativo' and gm.saiu_em is null)) order by g.nome)
      from public.grupos g where g.tipo = 'grupo_da_casa' and g.ativo and public.lidera_grupo(g.id)), '[]'::jsonb) else '[]'::jsonb end,
    -- quem pode discipular (para escolher), com quantos já acompanha
    'discipuladores', case when v_lidero or public.gere_discipulado() then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'motivo', public.motivo_discipular(p.id),
               'n', (select count(*) from public.discipulados d where d.discipulador_id = p.id and d.fim is null)) order by p.nome)
      from public.pessoas p where p.ativo and public.pode_discipular(p.id)), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

-- Um discipulado com os encontros: o discipulador atual e a supervisão pastoral
create or replace function public.discipulado_detalhe(p_discipulado uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.discipulados;
  v_meu boolean;
begin
  select * into d from public.discipulados where id = p_discipulado;
  if d.id is null then raise exception 'Discipulado não encontrado.'; end if;
  v_meu := d.discipulador_id = public.eu();
  if not (v_meu or public.gere_discipulado()) then
    raise exception 'O que é conversado no discipulado fica entre o discipulador e os pastores.' using errcode = '42501';
  end if;
  if not v_meu then
    perform public.registrar_auditoria('ver', 'discipulado_encontros', d.id::text, 'Leu os encontros do discipulado');
  end if;
  return public.resumo_discipulado(d.id) || jsonb_build_object(
    'meu', v_meu and d.fim is null,
    'cfg', public.config_discipulado(),
    'ativo', d.fim is null,
    'fim', d.fim,
    'discipulador', (select nome from public.pessoas where id = d.discipulador_id),
    'encontros_lista', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'data', e.data, 'guia_id', e.guia_id, 'guia', gu.titulo, 'tema', e.tema,
        'conversa', e.conversa, 'proximos_passos', e.proximos_passos) order by e.data desc, e.criado_em desc)
      from public.discipulado_encontros e left join public.discipulado_guia gu on gu.id = e.guia_id
      where e.discipulado_id = d.id), '[]'::jsonb),
    'guia_feito', coalesce((select jsonb_agg(distinct e.guia_id) from public.discipulado_encontros e
                            where e.discipulado_id = d.id and e.guia_id is not null), '[]'::jsonb)
  );
end $$;

-- Árvore: pastores veem toda; os demais, a própria parte (eu e quem está abaixo de mim)
create or replace function public.arvore_discipulado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_eu uuid := public.eu();
  v_todos boolean := public.gere_discipulado();
  v_cfg jsonb := public.config_discipulado();
begin
  if v_eu is null then raise exception 'Entre para ver o discipulado.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'todos', v_todos,
    'raiz', case when v_todos then null else v_eu end,
    'limite', (v_cfg ->> 'limite')::int,
    'dias_sem_encontro', (v_cfg ->> 'dias_sem_encontro')::int,
    'nos', coalesce((
      with vis as (
        select d.* from public.discipulados d
        where d.fim is null and (v_todos or d.discipulo_id in (select pessoa_id from public.ramo_discipulado(v_eu)))
      )
      select jsonb_agg(jsonb_build_object(
        'discipulado_id', v.id, 'pessoa_id', v.discipulo_id, 'nome', p.nome, 'discipulador_id', v.discipulador_id,
        'ultimo_encontro', public.ultimo_encontro_discipulado(v.id),
        'dias_sem_encontro', public.hoje_local() - coalesce(public.ultimo_encontro_discipulado(v.id), v.inicio)) order by p.nome)
      from vis v join public.pessoas p on p.id = v.discipulo_id), '[]'::jsonb),
    -- quem está no topo (discipula alguém e não tem discipulador visível)
    'pessoas', coalesce((
      select jsonb_object_agg(p.id, p.nome) from public.pessoas p
      where p.id = v_eu or p.id in (select discipulador_id from public.discipulados where fim is null
                                     and (v_todos or discipulo_id in (select pessoa_id from public.ramo_discipulado(v_eu))))), '{}'::jsonb)
  );
end $$;

-- Painel de cuidado para os pastores
create or replace function public.cuidado_discipulado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_cfg jsonb := public.config_discipulado();
  v_limite int := (v_cfg ->> 'limite')::int;
  v_dias int := (v_cfg ->> 'dias_sem_encontro')::int;
  v_faltas int := (v_cfg ->> 'faltas_gc')::int;
begin
  if not public.gere_discipulado() then
    raise exception 'O painel de cuidado é para os pastores.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'limite', v_limite, 'dias_sem_encontro', v_dias, 'faltas_gc', v_faltas,
    'sem_discipulador', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel,
               'gc', (select nome from public.grupos where id = public.gc_da_pessoa(p.id))) order by p.nome)
      from public.pessoas p
      where p.ativo and p.auth_user_id is not null and p.papel in ('membro', 'lider')
        and not exists (select 1 from public.discipulados d where d.discipulo_id = p.id and d.fim is null)), '[]'::jsonb),
    'sobrecarregados', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'n', x.n) order by x.n desc, x.nome)
      from (select p.id, p.nome, count(*) n from public.discipulados d join public.pessoas p on p.id = d.discipulador_id
            where d.fim is null group by p.id, p.nome having count(*) > v_limite) x), '[]'::jsonb),
    'sem_encontro', coalesce((
      select jsonb_agg(jsonb_build_object('discipulado_id', x.id, 'discipulo', x.discipulo, 'discipulador', x.discipulador,
               'dias', x.dias, 'nunca', x.nunca) order by x.dias desc)
      from (select d.id, a.nome discipulo, b.nome discipulador,
                   public.hoje_local() - coalesce(public.ultimo_encontro_discipulado(d.id), d.inicio) dias,
                   public.ultimo_encontro_discipulado(d.id) is null nunca
            from public.discipulados d join public.pessoas a on a.id = d.discipulo_id join public.pessoas b on b.id = d.discipulador_id
            where d.fim is null) x where x.dias > v_dias), '[]'::jsonb),
    'faltando_gc', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'gc', x.gc, 'faltas', x.faltas, 'discipulador', x.discipulador)
                       order by x.faltas desc, x.nome)
      from (select p.id, p.nome, g.nome gc, public.faltas_seguidas_gc(p.id, g.id) faltas,
                   (select b.nome from public.discipulados d join public.pessoas b on b.id = d.discipulador_id
                     where d.discipulo_id = p.id and d.fim is null) discipulador
            from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id and g.tipo = 'grupo_da_casa' and g.ativo
            join public.pessoas p on p.id = gm.pessoa_id and p.ativo
            where gm.status = 'ativo' and gm.saiu_em is null) x where x.faltas >= v_faltas), '[]'::jsonb),
    'membros', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel,
               'motivo', public.motivo_discipular(p.id)) order by p.nome)
      from public.pessoas p where p.ativo and p.auth_user_id is not null and public.nivel_papel(p.papel) >= 2), '[]'::jsonb)
  );
end $$;

-- Pendências de cuidado para o card do Início (discipulador e pastores)
create or replace function public.alertas_discipulado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_eu uuid := public.eu();
  v_cfg jsonb := public.config_discipulado();
  v_dias int := (v_cfg ->> 'dias_sem_encontro')::int;
  v_faltas int := (v_cfg ->> 'faltas_gc')::int;
  v_lista jsonb;
begin
  if v_eu is null then return null; end if;
  select coalesce(jsonb_agg(r order by (r ->> 'dias_sem_encontro')::int desc), '[]'::jsonb) into v_lista
  from (select public.resumo_discipulado(d.id) r from public.discipulados d
        where d.discipulador_id = v_eu and d.fim is null) x
  where (r ->> 'dias_sem_encontro')::int > v_dias or (r ->> 'faltas_gc')::int >= v_faltas;
  return jsonb_build_object(
    'meus', v_lista,
    'cfg', v_cfg,
    'tenho_discipulos', exists (select 1 from public.discipulados where discipulador_id = v_eu and fim is null),
    'sem_discipulador', case when public.gere_discipulado() then (
      select count(*) from public.pessoas p where p.ativo and p.auth_user_id is not null and p.papel in ('membro', 'lider')
        and not exists (select 1 from public.discipulados d where d.discipulo_id = p.id and d.fim is null)) end
  );
end $$;

create or replace function public.salvar_guia_discipulado(p_itens jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  it jsonb;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_ordem int := 0;
begin
  if not public.gere_discipulado() then
    raise exception 'Só os pastores editam o guia de discipulado.' using errcode = '42501';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) loop
    if nullif(trim(it ->> 'titulo'), '') is null then continue; end if;
    v_ordem := v_ordem + 1;
    v_id := nullif(it ->> 'id', '')::uuid;
    if v_id is not null and exists (select 1 from public.discipulado_guia where id = v_id) then
      update public.discipulado_guia set titulo = trim(it ->> 'titulo'), descricao = nullif(trim(it ->> 'descricao'), ''),
        ordem = v_ordem, ativo = true where id = v_id;
    else
      insert into public.discipulado_guia (ordem, titulo, descricao)
      values (v_ordem, trim(it ->> 'titulo'), nullif(trim(it ->> 'descricao'), '')) returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  -- os que saíram ficam inativos (os encontros antigos continuam apontando para eles)
  update public.discipulado_guia set ativo = false where not (id = any (v_ids));
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke all on public.discipulados, public.discipulado_guia, public.discipulado_encontros from anon, authenticated;
revoke execute on function
  public.gere_discipulado(), public.config_discipulado(), public.motivo_discipular(uuid), public.pode_discipular(uuid),
  public.ramo_discipulado(uuid), public.pode_definir_discipulador(uuid), public.faltas_seguidas_gc(uuid, uuid),
  public.gc_da_pessoa(uuid), public.ultimo_encontro_discipulado(uuid), public.agendar_lembrete_discipulado(uuid),
  public.marcar_discipulador(uuid, boolean), public.definir_discipulador(uuid, uuid),
  public.registrar_encontro_discipulado(uuid, uuid, jsonb), public.apagar_encontro_discipulado(uuid),
  public.guia_discipulado(), public.resumo_discipulado(uuid), public.meu_discipulado(), public.discipulado_detalhe(uuid),
  public.arvore_discipulado(), public.cuidado_discipulado(), public.alertas_discipulado(), public.salvar_guia_discipulado(jsonb)
  from public, anon;
grant execute on function
  public.marcar_discipulador(uuid, boolean), public.definir_discipulador(uuid, uuid),
  public.registrar_encontro_discipulado(uuid, uuid, jsonb), public.apagar_encontro_discipulado(uuid),
  public.guia_discipulado(), public.meu_discipulado(), public.discipulado_detalhe(uuid),
  public.arvore_discipulado(), public.cuidado_discipulado(), public.alertas_discipulado(), public.salvar_guia_discipulado(jsonb)
  to authenticated;
