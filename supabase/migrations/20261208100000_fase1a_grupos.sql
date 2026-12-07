-- =====================================================================
-- ICB Caçador — Fase 1A, Etapa 2: Grupos da Casa e Ministérios
-- Liderança por grupo, pedidos de entrada, um GC por pessoa,
-- multiplicação guiada, ministérios com atuações e pessoas sem GC.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Colunas novas
-- ---------------------------------------------------------------------
alter table public.grupos
  add column origem_id       uuid references public.grupos (id) on delete set null, -- GC que multiplicou
  add column multiplicado_em date,
  add column atuacoes        text[] not null default '{}'; -- ministérios: vocal, violão, som…

alter table public.grupo_membros
  add column atuacoes text[] not null default '{}'; -- o que a pessoa faz no ministério

-- O endereço do GC só aparece para participantes e liderança (pela RPC grupo_detalhe).
revoke select on public.grupos from anon, authenticated;
grant select (id, tipo, nome, pai_id, publico, ativo, criado_em, atualizado_em, perfil, dia_semana,
              horario, bairro_id, status, descricao, origem_id, multiplicado_em, atuacoes)
  on public.grupos to anon, authenticated;

-- ---------------------------------------------------------------------
-- Ajudantes
-- ---------------------------------------------------------------------
-- Supervisiono este grupo (sou supervisor do pai ou do avô)?
create or replace function public.supervisiona_grupo(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.funcoes f
    where f.pessoa_id = public.eu() and f.funcao = 'supervisor'
      and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)
      and f.grupo_id in (
        select pai_id from public.grupos where id = g
        union
        select gp.pai_id from public.grupos gp where gp.id = (select pai_id from public.grupos where id = g))
  )
$$;

-- Posso gerir este grupo (aprovar pedidos, editar o encontro, ver pendentes)?
create or replace function public.gere_grupo(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.lidera_grupo(g) or public.tem_permissao('grupos', 'gerir')
$$;

-- Funções de liderança aceitas por tipo de grupo
create or replace function public.funcoes_do_tipo(t public.tipo_grupo)
returns text[] language sql immutable as $$
  select case t
    when 'grupo_da_casa' then array['lider', 'colider', 'anfitriao', 'lider_treinamento']
    when 'ministerio'    then array['lider', 'colider']
    when 'equipe'        then array['lider', 'colider']
    when 'rede'          then array['supervisor']
    when 'supervisao'    then array['supervisor']
    else array[]::text[]
  end
$$;

-- Encerra funções vigentes de uma pessoa num grupo (apaga as que começaram hoje)
create or replace function public.encerrar_funcoes(p_pessoa uuid, p_grupo uuid, p_funcoes text[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.funcoes
   where pessoa_id = p_pessoa and grupo_id = p_grupo and inicio >= current_date
     and (p_funcoes is null or funcao = any (p_funcoes));
  update public.funcoes set fim = current_date - 1
   where pessoa_id = p_pessoa and grupo_id = p_grupo and (fim is null or fim >= current_date)
     and (p_funcoes is null or funcao = any (p_funcoes));
end $$;

-- ---------------------------------------------------------------------
-- Regras de participação (gatilhos)
-- Cada pessoa participa de UM Grupo da Casa por vez; pode servir em
-- vários ministérios.
-- ---------------------------------------------------------------------
create or replace function public.regras_grupo_membros()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tipo public.tipo_grupo;
begin
  select tipo into v_tipo from public.grupos where id = new.grupo_id;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.pessoas where id = new.pessoa_id and crianca) then
      raise exception 'Crianças participam pelo cadastro da família, não de grupos de adultos.';
    end if;
    -- Um pedido de GC por vez: o novo substitui o anterior
    if v_tipo = 'grupo_da_casa' and new.status = 'pendente' then
      delete from public.grupo_membros gm using public.grupos g
       where g.id = gm.grupo_id and g.tipo = 'grupo_da_casa'
         and gm.pessoa_id = new.pessoa_id and gm.status = 'pendente' and gm.grupo_id <> new.grupo_id;
    end if;
  end if;
  if new.status = 'ativo' and new.saiu_em is null and new.entrou_em is null then
    new.entrou_em := current_date;
  end if;
  if new.status = 'pendente' then
    new.atuacoes := '{}';
  end if;
  return new;
end $$;
create trigger grupo_membros_regras before insert or update on public.grupo_membros
  for each row execute function public.regras_grupo_membros();

create or replace function public.depois_grupo_membros()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tipo public.tipo_grupo;
begin
  select tipo into v_tipo from public.grupos where id = new.grupo_id;
  -- Entrou num GC: sai do GC anterior (e de pedidos pendentes em outros)
  if v_tipo = 'grupo_da_casa' and new.status = 'ativo' and new.saiu_em is null
     and (tg_op = 'INSERT' or old.status <> 'ativo') then
    update public.grupo_membros gm set saiu_em = current_date
      from public.grupos g
     where g.id = gm.grupo_id and g.tipo = 'grupo_da_casa' and gm.pessoa_id = new.pessoa_id
       and gm.grupo_id <> new.grupo_id and gm.saiu_em is null and gm.status = 'ativo';
    delete from public.grupo_membros gm using public.grupos g
     where g.id = gm.grupo_id and g.tipo = 'grupo_da_casa' and gm.pessoa_id = new.pessoa_id
       and gm.grupo_id <> new.grupo_id and gm.status = 'pendente';
  end if;
  -- Saiu do grupo: encerra as funções que tinha nele
  if tg_op = 'UPDATE' and new.saiu_em is not null and old.saiu_em is null then
    perform public.encerrar_funcoes(new.pessoa_id, new.grupo_id);
  end if;
  return new;
end $$;
create trigger grupo_membros_depois after insert or update on public.grupo_membros
  for each row execute function public.depois_grupo_membros();

-- Quem participa do grupo vê o endereço; quem gere edita pelas RPCs.
-- A escrita direta em grupo_membros fica só para pedir/cancelar o próprio pedido.
drop policy grupo_membros_gerir on public.grupo_membros;
revoke update on public.grupo_membros from authenticated;

-- ---------------------------------------------------------------------
-- Ministérios iniciais (editáveis pelo app)
-- ---------------------------------------------------------------------
do $$
declare v_igreja uuid;
begin
  select id into v_igreja from public.grupos where tipo = 'igreja' order by criado_em limit 1;
  insert into public.grupos (tipo, nome, pai_id, publico, descricao, atuacoes) values
    ('ministerio', 'Raízes', v_igreja, true,
     'Acolhe os visitantes: contato depois do culto, acompanhamento e encaminhamento para um Grupo da Casa e o Discipulado.',
     array['Recepção', 'Contato com visitantes', 'Acompanhamento']),
    ('ministerio', 'Louvor', v_igreja, true,
     'Conduz a igreja na adoração durante os cultos.',
     array['Vocal', 'Violão', 'Teclado', 'Bateria', 'Som', 'Projeção']),
    ('ministerio', 'Kids', v_igreja, true,
     'Cuida e ensina as crianças durante os cultos.',
     array['Professor(a)', 'Auxiliar', 'Recepção Kids']);
end $$;

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('grupos', 'ver_sem_gc', '{pastor,adm}', '{supervisor}', 'Ver as pessoas que ainda não participam de um Grupo da Casa');

-- =====================================================================
-- RPCs — leitura
-- =====================================================================

-- Lista de grupos ativos (GCs e/ou ministérios) com liderança e o meu vínculo
create or replace function public.grupos_lista(p_tipo text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by x->>'ordem_tipo', x->>'nome')
    from (
      select jsonb_build_object(
        'id', g.id, 'tipo', g.tipo, 'nome', g.nome, 'perfil', g.perfil, 'status', g.status,
        'dia_semana', g.dia_semana, 'horario', to_char(g.horario, 'HH24:MI'), 'descricao', g.descricao,
        'bairro', b.nome, 'rede', pai.nome, 'pai_id', g.pai_id, 'atuacoes', g.atuacoes,
        'ordem_tipo', case g.tipo when 'grupo_da_casa' then '1' else '2' end,
        'lideres', coalesce((
          select jsonb_agg(jsonb_build_object('nome', p.nome, 'funcao', f.funcao) order by f.funcao <> 'lider', p.nome)
          from public.funcoes f join public.pessoas p on p.id = f.pessoa_id
          where f.grupo_id = g.id and f.funcao in ('lider', 'colider') and p.ativo
            and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)), '[]'::jsonb),
        'participantes', (select count(*) from public.grupo_membros gm
                           where gm.grupo_id = g.id and gm.status = 'ativo' and gm.saiu_em is null),
        'meu_status', (select gm.status from public.grupo_membros gm
                        where gm.grupo_id = g.id and gm.pessoa_id = v_eu and gm.saiu_em is null),
        'posso_gerir', public.gere_grupo(g.id),
        'pendentes', case when public.gere_grupo(g.id) then
          (select count(*) from public.grupo_membros gm where gm.grupo_id = g.id and gm.status = 'pendente') end
      ) x
      from public.grupos g
      left join public.bairros b on b.id = g.bairro_id
      left join public.grupos pai on pai.id = g.pai_id
      where g.ativo
        and g.tipo in ('grupo_da_casa', 'ministerio')
        and (p_tipo is null or g.tipo::text = p_tipo)
    ) s
  ), '[]'::jsonb);
end $$;

-- Detalhe de um grupo. Participantes só para quem participa, lidera ou supervisiona.
create or replace function public.grupo_detalhe(p_grupo uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_eu uuid := public.eu();
  g public.grupos;
  v_gere boolean;
  v_participa boolean;
  v_ve_membros boolean;
  v_def_lider boolean;
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  select * into g from public.grupos where id = p_grupo;
  if g.id is null then raise exception 'Grupo não encontrado.'; end if;
  v_gere := public.gere_grupo(g.id);
  v_participa := public.participa_do_grupo(g.id);
  v_ve_membros := v_gere or v_participa or public.tem_permissao('grupos', 'ver_membros');
  v_def_lider := public.tem_permissao('grupos', 'gerir') or public.tem_permissao('funcoes', 'gerir')
                 or (g.tipo = 'grupo_da_casa' and public.supervisiona_grupo(g.id));
  return jsonb_build_object(
    'grupo', jsonb_build_object(
      'id', g.id, 'tipo', g.tipo, 'nome', g.nome, 'perfil', g.perfil, 'status', g.status, 'ativo', g.ativo,
      'dia_semana', g.dia_semana, 'horario', to_char(g.horario, 'HH24:MI'), 'descricao', g.descricao,
      'bairro_id', g.bairro_id, 'bairro', (select nome from public.bairros where id = g.bairro_id),
      'endereco', case when v_ve_membros then g.endereco end,
      'pai_id', g.pai_id, 'rede', (select nome from public.grupos where id = g.pai_id),
      'publico', g.publico, 'atuacoes', g.atuacoes, 'multiplicado_em', g.multiplicado_em,
      'origem', (select nome from public.grupos where id = g.origem_id),
      'filhos', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'em', m.multiplicado_em) order by m.multiplicado_em)
                          from public.grupos m where m.origem_id = g.id), '[]'::jsonb)
    ),
    'meu_status', (select status from public.grupo_membros where grupo_id = g.id and pessoa_id = v_eu and saiu_em is null),
    'posso_gerir', v_gere,
    'posso_definir_lideres', v_def_lider,
    'posso_definir_auxiliares', v_def_lider or public.tem_funcao('lider', g.id) or public.tem_funcao('colider', g.id),
    'posso_multiplicar', g.tipo = 'grupo_da_casa' and (public.tem_permissao('grupos', 'gerir') or public.supervisiona_grupo(g.id)),
    'posso_editar_tudo', public.tem_permissao('grupos', 'gerir'),
    'lideranca', coalesce((
      select jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', p.nome, 'foto_url', p.foto_url, 'funcao', f.funcao)
                       order by array_position(array['supervisor','lider','colider','lider_treinamento','anfitriao'], f.funcao), p.nome)
      from public.funcoes f join public.pessoas p on p.id = f.pessoa_id
      where f.grupo_id = g.id and p.ativo
        and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)), '[]'::jsonb),
    'participantes', case when v_ve_membros then coalesce((
      select jsonb_agg(jsonb_build_object(
          'pessoa_id', p.id, 'nome', p.nome, 'foto_url', p.foto_url, 'papel', p.papel,
          'entrou_em', gm.entrou_em, 'atuacoes', gm.atuacoes,
          'telefone', case when v_gere or coalesce((p.privacidade->>'telefone')::boolean, false) or p.id = v_eu then p.celular end,
          'aniversario', case when (v_gere or coalesce((p.privacidade->>'aniversario')::boolean, true)) and p.nascimento is not null
                              then to_char(p.nascimento, 'DD/MM') end,
          'funcoes', coalesce((select jsonb_agg(f.funcao) from public.funcoes f
                               where f.pessoa_id = p.id and f.grupo_id = g.id
                                 and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)), '[]'::jsonb)
        ) order by p.nome)
      from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id
      where gm.grupo_id = g.id and gm.status = 'ativo' and gm.saiu_em is null and p.ativo), '[]'::jsonb) end,
    'pendentes', case when v_gere then coalesce((
      select jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', p.nome, 'foto_url', p.foto_url, 'papel', p.papel,
                                          'telefone', p.celular, 'pedido_em', gm.criado_em,
                                          'gc_atual', (select g2.nome from public.grupo_membros m2 join public.grupos g2 on g2.id = m2.grupo_id
                                                        where m2.pessoa_id = p.id and m2.status = 'ativo' and m2.saiu_em is null
                                                          and g2.tipo = 'grupo_da_casa' and g2.id <> g.id limit 1))
                       order by gm.criado_em)
      from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id
      where gm.grupo_id = g.id and gm.status = 'pendente' and p.ativo), '[]'::jsonb) end
  );
end $$;

-- Pessoas (adultas, ativas) que não participam de nenhum Grupo da Casa
create or replace function public.pessoas_sem_gc()
returns table (id uuid, nome text, foto_url text, papel public.papel_global, telefone text,
               bairro text, cadastro date, pedido text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.tem_permissao('grupos', 'ver_sem_gc') or public.tem_permissao('grupos', 'gerir')) then
    raise exception 'Você não tem permissão para ver esta lista.' using errcode = '42501';
  end if;
  return query
    select p.id, p.nome, p.foto_url, p.papel, p.celular, b.nome, p.criado_em::date,
           (select g.nome from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
             where gm.pessoa_id = p.id and gm.status = 'pendente' and g.tipo = 'grupo_da_casa' limit 1)
      from public.pessoas p
      left join public.bairros b on b.id = p.bairro_id
     where p.ativo and not p.crianca and p.exclusao_solicitada_em is null
       and not exists (select 1 from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
                        where gm.pessoa_id = p.id and gm.status = 'ativo' and gm.saiu_em is null
                          and g.tipo = 'grupo_da_casa')
     order by p.criado_em desc;
end $$;

-- Busca de pessoas para adicionar a um grupo ou definir liderança
create or replace function public.buscar_pessoas(p_termo text)
returns table (id uuid, nome text, foto_url text, papel public.papel_global, gc text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.tem_permissao('grupos', 'gerir') or public.tem_permissao('pessoas', 'ver_todas')
          or exists (select 1 from public.funcoes f where f.pessoa_id = public.eu()
                       and f.funcao in ('lider', 'colider', 'supervisor')
                       and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))) then
    raise exception 'Você não tem permissão para buscar pessoas.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_termo, ''))) < 2 then return; end if;
  return query
    select p.id, p.nome, p.foto_url, p.papel,
           (select g.nome from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
             where gm.pessoa_id = p.id and gm.status = 'ativo' and gm.saiu_em is null and g.tipo = 'grupo_da_casa' limit 1)
      from public.pessoas p
     where p.ativo and not p.crianca and p.exclusao_solicitada_em is null
       and p.nome ilike '%' || trim(p_termo) || '%'
     order by p.nome limit 20;
end $$;

-- =====================================================================
-- RPCs — participação
-- =====================================================================

create or replace function public.pedir_entrada_grupo(p_grupo uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_status text;
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  if not exists (select 1 from public.grupos where id = p_grupo and ativo and tipo in ('grupo_da_casa', 'ministerio')) then
    raise exception 'Grupo não encontrado.';
  end if;
  select status into v_status from public.grupo_membros where grupo_id = p_grupo and pessoa_id = v_eu and saiu_em is null;
  if v_status = 'ativo' then raise exception 'Você já participa deste grupo.'; end if;
  if v_status = 'pendente' then return; end if;
  insert into public.grupo_membros (grupo_id, pessoa_id, status) values (p_grupo, v_eu, 'pendente');
end $$;

create or replace function public.sair_do_grupo(p_grupo uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  delete from public.grupo_membros where grupo_id = p_grupo and pessoa_id = v_eu and status = 'pendente';
  update public.grupo_membros set saiu_em = current_date
   where grupo_id = p_grupo and pessoa_id = v_eu and status = 'ativo' and saiu_em is null;
end $$;

create or replace function public.responder_pedido_grupo(p_grupo uuid, p_pessoa uuid, p_aceitar boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gere_grupo(p_grupo) then
    raise exception 'Só a liderança do grupo pode responder pedidos.' using errcode = '42501';
  end if;
  if p_aceitar then
    update public.grupo_membros set status = 'ativo', entrou_em = current_date
     where grupo_id = p_grupo and pessoa_id = p_pessoa and status = 'pendente';
  else
    delete from public.grupo_membros where grupo_id = p_grupo and pessoa_id = p_pessoa and status = 'pendente';
  end if;
  if not found then raise exception 'Pedido não encontrado (talvez já tenha sido respondido).'; end if;
end $$;

create or replace function public.adicionar_ao_grupo(p_grupo uuid, p_pessoa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if not public.gere_grupo(p_grupo) then
    raise exception 'Só a liderança do grupo pode adicionar participantes.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.pessoas where id = p_pessoa and ativo) then
    raise exception 'Pessoa não encontrada.';
  end if;
  select status into v_status from public.grupo_membros where grupo_id = p_grupo and pessoa_id = p_pessoa and saiu_em is null;
  if v_status = 'ativo' then return; end if;
  if v_status = 'pendente' then
    update public.grupo_membros set status = 'ativo', entrou_em = current_date
     where grupo_id = p_grupo and pessoa_id = p_pessoa and saiu_em is null;
  else
    insert into public.grupo_membros (grupo_id, pessoa_id, status, entrou_em) values (p_grupo, p_pessoa, 'ativo', current_date);
  end if;
end $$;

create or replace function public.remover_do_grupo(p_grupo uuid, p_pessoa uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gere_grupo(p_grupo) then
    raise exception 'Só a liderança do grupo pode remover participantes.' using errcode = '42501';
  end if;
  update public.grupo_membros set saiu_em = current_date
   where grupo_id = p_grupo and pessoa_id = p_pessoa and status = 'ativo' and saiu_em is null;
  if not found then raise exception 'Essa pessoa não participa do grupo.'; end if;
end $$;

-- O que a pessoa faz no ministério (só valores da lista do ministério)
create or replace function public.definir_atuacoes(p_grupo uuid, p_pessoa uuid, p_atuacoes text[])
returns void language plpgsql security definer set search_path = public as $$
declare v_lista text[];
begin
  if not public.gere_grupo(p_grupo) then
    raise exception 'Só a liderança do ministério pode definir as atuações.' using errcode = '42501';
  end if;
  select atuacoes into v_lista from public.grupos where id = p_grupo;
  if exists (select 1 from unnest(coalesce(p_atuacoes, '{}')) a where a <> all (v_lista)) then
    raise exception 'Atuação fora da lista deste ministério.';
  end if;
  update public.grupo_membros set atuacoes = coalesce(p_atuacoes, '{}')
   where grupo_id = p_grupo and pessoa_id = p_pessoa and status = 'ativo' and saiu_em is null;
  if not found then raise exception 'Essa pessoa não participa do ministério.'; end if;
end $$;

-- =====================================================================
-- RPCs — liderança e estrutura
-- =====================================================================

-- Dá ou tira uma função de liderança.
-- Líder/colíder/supervisor: quem gere grupos ou o supervisor da rede.
-- Anfitrião/líder em treinamento: também o líder e o colíder do próprio GC.
create or replace function public.definir_funcao_grupo(p_grupo uuid, p_pessoa uuid, p_funcao text, p_ativa boolean)
returns void language plpgsql security definer set search_path = public as $$
declare g public.grupos; v_ok boolean;
begin
  select * into g from public.grupos where id = p_grupo and ativo;
  if g.id is null then raise exception 'Grupo não encontrado.'; end if;
  if not (p_funcao = any (public.funcoes_do_tipo(g.tipo))) then
    raise exception 'Função inválida para este tipo de grupo.';
  end if;
  v_ok := public.tem_permissao('grupos', 'gerir') or public.tem_permissao('funcoes', 'gerir')
          or (g.tipo = 'grupo_da_casa' and public.supervisiona_grupo(g.id))
          or (p_funcao in ('anfitriao', 'lider_treinamento')
              and (public.tem_funcao('lider', g.id) or public.tem_funcao('colider', g.id)));
  if not v_ok then raise exception 'Você não tem permissão para mudar a liderança deste grupo.' using errcode = '42501'; end if;
  if p_ativa then
    if not exists (select 1 from public.pessoas where id = p_pessoa and ativo and not crianca) then
      raise exception 'Pessoa não encontrada.';
    end if;
    if not exists (select 1 from public.funcoes where pessoa_id = p_pessoa and grupo_id = g.id and funcao = p_funcao
                   and inicio <= current_date and (fim is null or fim >= current_date)) then
      insert into public.funcoes (pessoa_id, grupo_id, funcao) values (p_pessoa, g.id, p_funcao);
    end if;
    -- Quem lidera um GC ou ministério também participa dele
    if g.tipo in ('grupo_da_casa', 'ministerio', 'equipe') then
      if exists (select 1 from public.grupo_membros where grupo_id = g.id and pessoa_id = p_pessoa and saiu_em is null) then
        update public.grupo_membros set status = 'ativo' where grupo_id = g.id and pessoa_id = p_pessoa and saiu_em is null;
      else
        insert into public.grupo_membros (grupo_id, pessoa_id, status) values (g.id, p_pessoa, 'ativo');
      end if;
    end if;
  else
    perform public.encerrar_funcoes(p_pessoa, g.id, array[p_funcao]);
  end if;
end $$;

-- Cria um grupo. Ministérios e redes: quem gere grupos.
-- Grupo da Casa: também o supervisor, dentro da sua rede.
create or replace function public.criar_grupo(p_tipo text, p_nome text, p_pai uuid default null, p_perfil text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_pai uuid := p_pai; v_igreja uuid;
begin
  if p_tipo not in ('grupo_da_casa', 'ministerio', 'rede') then raise exception 'Tipo de grupo inválido.'; end if;
  if nullif(trim(p_nome), '') is null then raise exception 'Informe o nome.'; end if;
  select id into v_igreja from public.grupos where tipo = 'igreja' order by criado_em limit 1;
  if p_tipo = 'grupo_da_casa' then
    if v_pai is null or not exists (select 1 from public.grupos where id = v_pai and tipo in ('rede', 'supervisao')) then
      raise exception 'Escolha a rede do Grupo da Casa.';
    end if;
    if not (public.tem_permissao('grupos', 'gerir') or public.tem_funcao('supervisor', v_pai)
            or exists (select 1 from public.grupos s where s.id = v_pai and public.tem_funcao('supervisor', s.pai_id))) then
      raise exception 'Você não tem permissão para criar Grupos da Casa nesta rede.' using errcode = '42501';
    end if;
  else
    if not public.tem_permissao('grupos', 'gerir') then
      raise exception 'Você não tem permissão para criar grupos.' using errcode = '42501';
    end if;
    v_pai := v_igreja;
  end if;
  insert into public.grupos (tipo, nome, pai_id, perfil, publico)
    values (p_tipo::public.tipo_grupo, trim(p_nome), v_pai, case when p_tipo = 'grupo_da_casa' then coalesce(p_perfil, 'misto') end, true)
    returning id into v_id;
  return v_id;
end $$;

-- Edita um grupo. A liderança edita o encontro; quem gere grupos edita tudo.
create or replace function public.editar_grupo(p_grupo uuid, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_tudo boolean := public.tem_permissao('grupos', 'gerir'); d jsonb := coalesce(p_dados, '{}');
begin
  if not public.gere_grupo(p_grupo) then
    raise exception 'Você não tem permissão para editar este grupo.' using errcode = '42501';
  end if;
  if not v_tudo and (d ?| array['nome', 'perfil', 'publico', 'ativo', 'pai_id', 'atuacoes']) then
    -- o supervisor também pode renomear e trocar o perfil dos GCs da sua rede
    if (d ?| array['publico', 'ativo', 'pai_id', 'atuacoes']) or not public.supervisiona_grupo(p_grupo) then
      raise exception 'Só a gestão da igreja pode mudar esses dados do grupo.' using errcode = '42501';
    end if;
  end if;
  if d ? 'nome' and nullif(trim(d->>'nome'), '') is null then raise exception 'Informe o nome.'; end if;
  update public.grupos set
    nome        = case when d ? 'nome' then trim(d->>'nome') else nome end,
    perfil      = case when d ? 'perfil' then nullif(d->>'perfil', '') else perfil end,
    dia_semana  = case when d ? 'dia_semana' then nullif(d->>'dia_semana', '')::smallint else dia_semana end,
    horario     = case when d ? 'horario' then nullif(d->>'horario', '')::time else horario end,
    bairro_id   = case when d ? 'bairro_id' then nullif(d->>'bairro_id', '')::uuid else bairro_id end,
    endereco    = case when d ? 'endereco' then nullif(trim(d->>'endereco'), '') else endereco end,
    descricao   = case when d ? 'descricao' then nullif(trim(d->>'descricao'), '') else descricao end,
    status      = case when d ? 'status' then d->>'status' else status end,
    publico     = case when d ? 'publico' then (d->>'publico')::boolean else publico end,
    ativo       = case when d ? 'ativo' then (d->>'ativo')::boolean else ativo end,
    atuacoes    = case when d ? 'atuacoes' then array(select distinct trim(a) from jsonb_array_elements_text(d->'atuacoes') a where trim(a) <> '') else atuacoes end
  where id = p_grupo;
end $$;

-- Multiplicação guiada: cria o novo GC, leva os participantes escolhidos
-- (o histórico fica: as participações antigas recebem data de saída).
create or replace function public.multiplicar_grupo(p_grupo uuid, p_nome text, p_pessoas uuid[], p_lider uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare g public.grupos; v_novo uuid; v_p uuid;
begin
  select * into g from public.grupos where id = p_grupo and ativo and tipo = 'grupo_da_casa';
  if g.id is null then raise exception 'Grupo da Casa não encontrado.'; end if;
  if not (public.tem_permissao('grupos', 'gerir') or public.supervisiona_grupo(g.id)) then
    raise exception 'Só o supervisor da rede ou a gestão podem multiplicar um Grupo da Casa.' using errcode = '42501';
  end if;
  if nullif(trim(p_nome), '') is null then raise exception 'Informe o nome do novo grupo.'; end if;
  if coalesce(array_length(p_pessoas, 1), 0) = 0 then raise exception 'Escolha quem vai para o novo grupo.'; end if;
  if p_lider is null or not (p_lider = any (p_pessoas)) then
    raise exception 'Escolha o líder do novo grupo entre as pessoas que vão.';
  end if;
  if exists (select 1 from unnest(p_pessoas) x(pid)
             where not exists (select 1 from public.grupo_membros gm where gm.grupo_id = g.id and gm.pessoa_id = x.pid
                                 and gm.status = 'ativo' and gm.saiu_em is null)) then
    raise exception 'Só participantes do grupo atual podem ir para o novo grupo.';
  end if;
  if (select count(*) from public.grupo_membros where grupo_id = g.id and status = 'ativo' and saiu_em is null)
     <= array_length(p_pessoas, 1) then
    raise exception 'Alguém precisa continuar no grupo atual.';
  end if;

  insert into public.grupos (tipo, nome, pai_id, perfil, publico, dia_semana, horario, bairro_id, origem_id, multiplicado_em)
    values ('grupo_da_casa', trim(p_nome), g.pai_id, g.perfil, g.publico, g.dia_semana, g.horario, g.bairro_id, g.id, current_date)
    returning id into v_novo;
  -- entrar no novo GC encerra a participação no antigo (gatilho) e as funções que tinham lá
  foreach v_p in array p_pessoas loop
    insert into public.grupo_membros (grupo_id, pessoa_id, status, entrou_em) values (v_novo, v_p, 'ativo', current_date);
  end loop;
  insert into public.funcoes (pessoa_id, grupo_id, funcao) values (p_lider, v_novo, 'lider');
  update public.grupos set status = 'aberto' where id = g.id and status = 'multiplicando';
  return v_novo;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.supervisiona_grupo(uuid), public.gere_grupo(uuid), public.funcoes_do_tipo(public.tipo_grupo),
  public.encerrar_funcoes(uuid, uuid, text[]), public.regras_grupo_membros(), public.depois_grupo_membros(),
  public.grupos_lista(text), public.grupo_detalhe(uuid), public.pessoas_sem_gc(), public.buscar_pessoas(text),
  public.pedir_entrada_grupo(uuid), public.sair_do_grupo(uuid), public.responder_pedido_grupo(uuid, uuid, boolean),
  public.adicionar_ao_grupo(uuid, uuid), public.remover_do_grupo(uuid, uuid), public.definir_atuacoes(uuid, uuid, text[]),
  public.definir_funcao_grupo(uuid, uuid, text, boolean), public.criar_grupo(text, text, uuid, text),
  public.editar_grupo(uuid, jsonb), public.multiplicar_grupo(uuid, text, uuid[], uuid)
  from public, anon;
revoke execute on function public.encerrar_funcoes(uuid, uuid, text[]), public.regras_grupo_membros(),
  public.depois_grupo_membros() from authenticated;
grant execute on function
  public.supervisiona_grupo(uuid), public.gere_grupo(uuid), public.funcoes_do_tipo(public.tipo_grupo),
  public.grupos_lista(text), public.grupo_detalhe(uuid), public.pessoas_sem_gc(), public.buscar_pessoas(text),
  public.pedir_entrada_grupo(uuid), public.sair_do_grupo(uuid), public.responder_pedido_grupo(uuid, uuid, boolean),
  public.adicionar_ao_grupo(uuid, uuid), public.remover_do_grupo(uuid, uuid), public.definir_atuacoes(uuid, uuid, text[]),
  public.definir_funcao_grupo(uuid, uuid, text, boolean), public.criar_grupo(text, text, uuid, text),
  public.editar_grupo(uuid, jsonb), public.multiplicar_grupo(uuid, text, uuid[], uuid)
  to authenticated;
