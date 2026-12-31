-- Aconselhamento: cada pastor abre os próprios horários; a pessoa pede um deles e o pastor confirma ou não.
-- Só a pessoa e quem vai atender veem o pedido. Nada vai para a auditoria, e o texto sai depois de 30 dias.

create table public.aconselhamento_conselheiros (
  pessoa_id  uuid primary key references public.pessoas (id) on delete cascade,
  ativo      boolean not null default false,
  a_partir   date not null default public.hoje_local()
);
create table public.aconselhamento_semana (
  conselheiro_id uuid not null references public.aconselhamento_conselheiros (pessoa_id) on delete cascade,
  dia            smallint not null check (dia between 0 and 6),
  hora           time not null,
  primary key (conselheiro_id, dia, hora)
);
-- Horário extra (com hora) ou dias fechados (sem hora)
create table public.aconselhamento_datas (
  id             uuid primary key default gen_random_uuid(),
  conselheiro_id uuid not null references public.aconselhamento_conselheiros (pessoa_id) on delete cascade,
  de             date not null,
  ate            date not null,
  hora           time,
  check (ate >= de and (hora is null or de = ate))
);
create index aconselhamento_datas_idx on public.aconselhamento_datas (conselheiro_id, de);
create table public.aconselhamento_pedidos (
  id             uuid primary key default gen_random_uuid(),
  pessoa_id      uuid not null references public.pessoas (id) on delete cascade,
  conselheiros   uuid[] not null check (cardinality(conselheiros) between 1 and 2),
  inicio         timestamptz not null,
  fim            timestamptz not null,
  motivo         text check (length(motivo) <= 200),
  status         text not null default 'pedido' check (status in ('pedido', 'confirmado', 'recusado', 'cancelado', 'realizado', 'faltou')),
  resposta       text check (length(resposta) <= 300),
  respondido_por uuid references public.pessoas (id) on delete set null,
  cancelado_por  text check (cancelado_por in ('pessoa', 'conselheiro')),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index aconselhamento_pedidos_pessoa_idx on public.aconselhamento_pedidos (pessoa_id, inicio desc);
create index aconselhamento_pedidos_inicio_idx on public.aconselhamento_pedidos (inicio);
create trigger aconselhamento_pedidos_atualizado before update on public.aconselhamento_pedidos
  for each row execute function public.tocar_atualizado_em();

-- Sem acesso direto: tudo passa pelas funções abaixo
alter table public.aconselhamento_conselheiros enable row level security;
alter table public.aconselhamento_semana enable row level security;
alter table public.aconselhamento_datas enable row level security;
alter table public.aconselhamento_pedidos enable row level security;
revoke all on public.aconselhamento_conselheiros, public.aconselhamento_semana, public.aconselhamento_datas,
  public.aconselhamento_pedidos from anon, authenticated;

-- Os avisos citam quem pediu: ficam fora da lista de notificações da gestão, como os do chat
drop policy notificacoes_ver on public.notificacoes;
create policy notificacoes_ver on public.notificacoes for select
  using (public.tem_permissao('notificacoes', 'ver') and origem is distinct from 'chat'
         and coalesce(origem, '') not like 'aconselhamento%');

-- ---------------------------------------------------------------------
-- Auxiliares internas
-- ---------------------------------------------------------------------
create or replace function public.quando_aconselhamento(t timestamptz)
returns text language sql immutable set search_path = public as $$
  select (array['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'])[extract(dow from l)::int + 1]
    || ', ' || to_char(l, 'DD/MM') || ', às ' || replace(replace(to_char(l, 'FMHH24:MI'), ':00', 'h'), ':', 'h')
  from (select t at time zone 'America/Sao_Paulo' l) x
$$;

/* Quem atende hoje: abriu a agenda e continua pastor ou ADM */
create or replace function public.conselheiros_abertos()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.pessoa_id from public.aconselhamento_conselheiros c join public.pessoas p on p.id = c.pessoa_id
   where c.ativo and p.ativo and p.papel in ('pastor', 'adm')
$$;

create or replace function public.minha_agenda_aconselhamento_ou_erro()
returns uuid language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null or not public.tem_papel_minimo('pastor') then
    raise exception 'Você não tem agenda de aconselhamento. Ela é só dos pastores.' using errcode = '42501';
  end if;
  insert into public.aconselhamento_conselheiros (pessoa_id) values (v_eu) on conflict do nothing;
  return v_eu;
end $$;

-- Horários livres para todos os escolhidos, de 24 horas a 30 dias à frente (p_fora: o próprio pedido, ao editar)
create or replace function public.aconselhamento_livres(p_cons uuid[], p_fora uuid default null)
returns setof timestamptz language sql stable security definer set search_path = public as $$
  with vagas as (
    select s.conselheiro_id c, d::date dia, s.hora
      from public.aconselhamento_semana s
      join public.aconselhamento_conselheiros a on a.pessoa_id = s.conselheiro_id
      cross join generate_series(public.hoje_local()::timestamp, (public.hoje_local() + 30)::timestamp, interval '1 day') d
     where s.conselheiro_id = any (p_cons) and extract(dow from d) = s.dia and d::date >= a.a_partir
    union
    select x.conselheiro_id, x.de, x.hora from public.aconselhamento_datas x
     where x.conselheiro_id = any (p_cons) and x.hora is not null and x.de <= public.hoje_local() + 30)
  select t from (select v.c, public.instante_local(v.dia, v.hora) t, v.dia from vagas v) v
   where t >= now() + interval '24 hours'
     and v.c in (select public.conselheiros_abertos())
     and not exists (select 1 from public.aconselhamento_datas b
                      where b.conselheiro_id = v.c and b.hora is null and v.dia between b.de and b.ate)
     and not exists (select 1 from public.aconselhamento_pedidos p
                      where v.c = any (p.conselheiros) and p.status in ('pedido', 'confirmado') and p.id is distinct from p_fora
                        and p.inicio < t + interval '50 minutes' and p.fim > t)
   group by t having count(distinct v.c) = cardinality(p_cons)
   order by t
$$;

-- O texto do aviso nunca traz o motivo nem a observação
create or replace function public.avisar_aconselhamento(p_pessoas uuid[], p_titulo text, p_corpo text, p_url text, p_pedido uuid,
  p_origem text default 'aconselhamento', p_quando timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(cardinality(p_pessoas), 0) = 0 then return; end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para, criado_por)
  values (p_titulo, p_corpo, p_url, 'pessoas', p_pessoas, p_origem, p_pedido, p_quando, null);
end $$;

create or replace function public.cancelar_lembretes_aconselhamento(p_pedido uuid)
returns void language sql security definer set search_path = public as $$
  update public.notificacoes set status = 'cancelada'
   where origem_id = p_pedido and origem in ('aconselhamento', 'aconselhamento_lembrete', 'aconselhamento_pendente') and status = 'agendada'
$$;

create or replace function public.aconselhamento_json(p public.aconselhamento_pedidos)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'inicio', p.inicio, 'fim', p.fim, 'motivo', p.motivo, 'status', p.status,
    'resposta', p.resposta, 'cancelado_por', p.cancelado_por, 'passou', p.inicio <= now(),
    'conselheiros', (select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'foto_url', c.foto_url) order by array_position(p.conselheiros, c.id))
                       from public.pessoas c where c.id = any (p.conselheiros)))
$$;

/* Por que esta pessoa não pode pedir (nulo = pode) */
create or replace function public.motivo_sem_aconselhamento(p uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when nascimento is null then 'Você precisa completar a data de nascimento no seu perfil antes de pedir um horário.'
              when crianca or nascimento > (public.hoje_local() - interval '18 years')::date
                then 'Você precisa ter 18 anos para pedir um horário. Peça para o seu pai, a sua mãe ou o seu responsável marcar.' end
    from public.pessoas where id = p
$$;

-- ---------------------------------------------------------------------
-- Quem pede
-- ---------------------------------------------------------------------
create or replace function public.aconselhamento()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_cons uuid[];
begin
  if v_eu is null then raise exception 'Você precisa entrar no app.' using errcode = '42501'; end if;
  v_cons := array(select x from public.conselheiros_abertos() x where x <> v_eu);
  return jsonb_build_object(
    'conselheiros', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'foto_url', foto_url) order by nome)
                                from public.pessoas where id = any (v_cons)), '[]'),
    'atendo', public.tem_papel_minimo('pastor'),
    'impedimento', public.motivo_sem_aconselhamento(v_eu),
    'atual', (select public.aconselhamento_json(p) from public.aconselhamento_pedidos p
               where p.pessoa_id = v_eu and p.status in ('pedido', 'confirmado') and p.inicio > now() order by p.inicio limit 1),
    'anteriores', coalesce((select jsonb_agg(public.aconselhamento_json(p) order by p.atualizado_em desc) from
        (select * from public.aconselhamento_pedidos where pessoa_id = v_eu and not (status in ('pedido', 'confirmado') and inicio > now())
          order by atualizado_em desc limit 10) p), '[]'));
end $$;

create or replace function public.horarios_aconselhamento(p_conselheiros uuid[], p_pedido uuid default null)
returns timestamptz[] language plpgsql stable security definer set search_path = public as $$
begin
  if public.eu() is null then raise exception 'Você precisa entrar no app.' using errcode = '42501'; end if;
  return array(select public.aconselhamento_livres(p_conselheiros,
    (select id from public.aconselhamento_pedidos where id = p_pedido and pessoa_id = public.eu())));
end $$;

-- p_dados: {conselheiros: [uuid], inicio, motivo}. Com p_id, altera o pedido; trocar o horário ou a pessoa pede nova confirmação.
create or replace function public.pedir_aconselhamento(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_eu uuid := public.eu(); a public.aconselhamento_pedidos; v_id uuid; v_nome text; v_imp text; v_saiu uuid[];
  v_cons uuid[] := array(select distinct x::uuid from jsonb_array_elements_text(coalesce(p_dados -> 'conselheiros', '[]')) x order by 1);
  v_inicio timestamptz := nullif(p_dados ->> 'inicio', '')::timestamptz;
  v_motivo text := nullif(trim(coalesce(p_dados ->> 'motivo', '')), '');
begin
  if v_eu is null then raise exception 'Você precisa entrar no app.' using errcode = '42501'; end if;
  v_imp := public.motivo_sem_aconselhamento(v_eu);
  if v_imp is not null then raise exception '%', v_imp; end if;
  if cardinality(v_cons) not between 1 and 2 or v_eu = any (v_cons) then raise exception 'Escolha com quem você quer conversar: opção inválida.'; end if;
  if v_inicio is null then raise exception 'Escolha um dos horários disponíveis.'; end if;
  if length(v_motivo) > 200 then raise exception 'O assunto é só uma frase curta (até 200 letras).'; end if;
  -- Um pedido de cada vez: ninguém pega o mesmo horário
  perform pg_advisory_xact_lock(hashtext('aconselhamento'));
  select nome into v_nome from public.pessoas where id = v_eu;

  if p_id is not null then
    select * into a from public.aconselhamento_pedidos where id = p_id and pessoa_id = v_eu for update;
    if a.id is null then raise exception 'Pedido não encontrado.'; end if;
    if a.status not in ('pedido', 'confirmado') or a.inicio <= now() then raise exception 'Este pedido já foi encerrado. Faça um novo.'; end if;
    if a.inicio = v_inicio and a.conselheiros @> v_cons and v_cons @> a.conselheiros then
      update public.aconselhamento_pedidos set motivo = v_motivo where id = a.id;
      return a.id;
    end if;
  else
    if exists (select 1 from public.aconselhamento_pedidos where pessoa_id = v_eu and status in ('pedido', 'confirmado') and inicio > now()) then
      raise exception 'Você já tem um horário pedido. Altere ou cancele esse antes de pedir outro.';
    end if;
    if (select count(*) from public.aconselhamento_pedidos where pessoa_id = v_eu and criado_em > now() - interval '1 day') >= 5 then
      raise exception 'Você já fez muitos pedidos hoje. Tente de novo amanhã.';
    end if;
  end if;
  if not exists (select 1 from public.aconselhamento_livres(v_cons, p_id) t where t = v_inicio) then
    raise exception 'Este horário não está mais disponível. Escolha outro.';
  end if;

  if p_id is null then
    insert into public.aconselhamento_pedidos (pessoa_id, conselheiros, inicio, fim, motivo)
    values (v_eu, v_cons, v_inicio, v_inicio + interval '50 minutes', v_motivo) returning id into v_id;
  else
    v_id := a.id;
    perform public.cancelar_lembretes_aconselhamento(v_id);
    update public.aconselhamento_pedidos set conselheiros = v_cons, inicio = v_inicio, fim = v_inicio + interval '50 minutes',
      motivo = v_motivo, status = 'pedido', resposta = null, respondido_por = null where id = v_id;
    v_saiu := array(select x from unnest(a.conselheiros) x where x <> all (v_cons));
    perform public.avisar_aconselhamento(v_saiu, 'Um horário ficou livre', v_nome || ' mudou o pedido de ' || public.quando_aconselhamento(a.inicio) || '.',
      '#/aconselhamento/agenda', v_id);
  end if;
  perform public.avisar_aconselhamento(v_cons, case when p_id is null then 'Novo pedido de aconselhamento' else 'Pedido de aconselhamento alterado' end,
    v_nome || ' pediu ' || public.quando_aconselhamento(v_inicio) || '. Abra para responder.', '#/aconselhamento/agenda', v_id);
  -- Se ninguém responder em um dia (ou até 6 horas antes), lembra
  perform public.avisar_aconselhamento(v_cons, 'Há um pedido esperando a sua resposta',
    v_nome || ' pediu ' || public.quando_aconselhamento(v_inicio) || '.', '#/aconselhamento/agenda', v_id, 'aconselhamento_pendente',
    least(now() + interval '24 hours', v_inicio - interval '6 hours'));
  return v_id;
end $$;

-- A pessoa cancela o próprio pedido; quem atende cancela o que já tinha confirmado
create or replace function public.cancelar_aconselhamento(p_id uuid, p_observacao text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); a public.aconselhamento_pedidos; v_obs text := nullif(trim(coalesce(p_observacao, '')), ''); v_nome text;
begin
  select * into a from public.aconselhamento_pedidos where id = p_id and (pessoa_id = v_eu or v_eu = any (conselheiros)) for update;
  if a.id is null then raise exception 'Pedido não encontrado.'; end if;
  if a.status not in ('pedido', 'confirmado') or a.inicio <= now() then raise exception 'Este pedido já foi encerrado.'; end if;
  if length(v_obs) > 300 then raise exception 'A observação pode ter até 300 letras.'; end if;
  perform public.cancelar_lembretes_aconselhamento(a.id);
  select nome into v_nome from public.pessoas where id = v_eu;
  if a.pessoa_id = v_eu then
    update public.aconselhamento_pedidos set status = 'cancelado', cancelado_por = 'pessoa' where id = a.id;
    perform public.avisar_aconselhamento(a.conselheiros, 'Um horário ficou livre',
      v_nome || ' cancelou ' || public.quando_aconselhamento(a.inicio) || '.', '#/aconselhamento/agenda', a.id);
  else
    if a.status = 'pedido' then raise exception 'Responda ao pedido: confirme ou não confirme o horário.'; end if;
    update public.aconselhamento_pedidos set status = 'cancelado', cancelado_por = 'conselheiro', resposta = v_obs, respondido_por = v_eu where id = a.id;
    perform public.avisar_aconselhamento(array[a.pessoa_id], 'Seu horário foi cancelado',
      'Era ' || public.quando_aconselhamento(a.inicio) || '. Abra o app para ver e escolher outro.', '#/aconselhamento', a.id);
    perform public.avisar_aconselhamento(array_remove(a.conselheiros, v_eu), 'Horário cancelado',
      v_nome || ' cancelou ' || public.quando_aconselhamento(a.inicio) || '.', '#/aconselhamento/agenda', a.id);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Quem atende
-- ---------------------------------------------------------------------
create or replace function public.agenda_aconselhamento()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null or not public.tem_papel_minimo('pastor') then
    raise exception 'Você não tem agenda de aconselhamento. Ela é só dos pastores.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'ativo', coalesce((select ativo from public.aconselhamento_conselheiros where pessoa_id = v_eu), false),
    'a_partir', (select a_partir from public.aconselhamento_conselheiros where pessoa_id = v_eu),
    'semana', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'hora', to_char(hora, 'HH24:MI')) order by dia, hora)
                          from public.aconselhamento_semana where conselheiro_id = v_eu), '[]'),
    'datas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'de', de, 'ate', ate, 'hora', to_char(hora, 'HH24:MI')) order by de, hora)
                         from public.aconselhamento_datas where conselheiro_id = v_eu and ate >= public.hoje_local()), '[]'),
    'livres', (select count(*) from public.aconselhamento_livres(array[v_eu])),
    'pedidos', coalesce((select jsonb_agg(public.aconselhamento_json(p) || jsonb_build_object(
                            'pessoa', jsonb_build_object('nome', q.nome, 'foto_url', q.foto_url, 'celular', q.celular),
                            'com', (select o.nome from public.pessoas o where o.id = any (array_remove(p.conselheiros, v_eu)) limit 1))
                          order by p.inicio)
                           from public.aconselhamento_pedidos p join public.pessoas q on q.id = p.pessoa_id
                          where v_eu = any (p.conselheiros)
                            and (p.inicio > now() - interval '60 days') and p.status <> 'cancelado' and p.status <> 'recusado'), '[]'));
end $$;

create or replace function public.salvar_agenda_aconselhamento(p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.minha_agenda_aconselhamento_ou_erro(); v_semana jsonb := coalesce(p_dados -> 'semana', '[]');
begin
  if jsonb_typeof(v_semana) <> 'array' or jsonb_array_length(v_semana) > 40 then raise exception 'Use no máximo 40 horários por semana.'; end if;
  if exists (select 1 from jsonb_array_elements(v_semana) x join jsonb_array_elements(v_semana) y
               on x ->> 'dia' = y ->> 'dia' and (x ->> 'hora')::time < (y ->> 'hora')::time
              where (y ->> 'hora')::time - (x ->> 'hora')::time < interval '50 minutes') then
    raise exception 'Deixe pelo menos 50 minutos entre um horário e outro. Há horários muito próximos.';
  end if;
  update public.aconselhamento_conselheiros set ativo = coalesce((p_dados ->> 'ativo')::boolean, ativo),
    a_partir = coalesce(nullif(p_dados ->> 'a_partir', '')::date, a_partir) where pessoa_id = v_eu;
  delete from public.aconselhamento_semana where conselheiro_id = v_eu;
  insert into public.aconselhamento_semana (conselheiro_id, dia, hora)
    select distinct v_eu, (x ->> 'dia')::smallint, (x ->> 'hora')::time from jsonb_array_elements(v_semana) x;
end $$;

-- Sem hora: fecha os dias. Com hora: abre um horário extra. Devolve quantos já marcados caem nos dias fechados.
create or replace function public.salvar_data_aconselhamento(p_de date, p_ate date, p_hora time default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.minha_agenda_aconselhamento_ou_erro(); v_ate date := case when p_hora is null then coalesce(p_ate, p_de) else p_de end;
begin
  if p_de is null or p_de < public.hoje_local() or v_ate < p_de then raise exception 'Escolha uma data válida, de hoje em diante.'; end if;
  if p_hora is not null then
    if exists (select 1 from public.aconselhamento_datas where conselheiro_id = v_eu and hora is null and p_de between de and ate) then
      raise exception 'Este dia está fechado na sua agenda. Abra o dia antes de incluir o horário.';
    end if;
    if exists (select 1 from (select hora from public.aconselhamento_datas where conselheiro_id = v_eu and de = p_de and hora is not null
                              union all select hora from public.aconselhamento_semana where conselheiro_id = v_eu and dia = extract(dow from p_de)) x
                where abs(extract(epoch from x.hora - p_hora)) < 3000) then
      raise exception 'Já existe um horário muito próximo neste dia.';
    end if;
  end if;
  insert into public.aconselhamento_datas (conselheiro_id, de, ate, hora) values (v_eu, p_de, v_ate, p_hora);
  if p_hora is not null then return 0; end if;
  return (select count(*) from public.aconselhamento_pedidos where v_eu = any (conselheiros) and status in ('pedido', 'confirmado')
            and inicio > now() and (inicio at time zone 'America/Sao_Paulo')::date between p_de and v_ate);
end $$;

create or replace function public.tirar_data_aconselhamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.aconselhamento_datas where id = p_id and conselheiro_id = public.minha_agenda_aconselhamento_ou_erro();
end $$;

-- p_inicio: o horário que quem responde está vendo (a pessoa pode ter mudado o pedido nesse meio-tempo)
create or replace function public.responder_aconselhamento(p_id uuid, p_sim boolean, p_inicio timestamptz, p_observacao text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); a public.aconselhamento_pedidos; v_obs text := nullif(trim(coalesce(p_observacao, '')), '');
  v_quando text; v_vespera timestamptz; v_nome text; v_meu text;
begin
  select * into a from public.aconselhamento_pedidos where id = p_id and v_eu = any (conselheiros) for update;
  if a.id is null then raise exception 'Pedido não encontrado.'; end if;
  if a.status <> 'pedido' then raise exception 'Este pedido já foi respondido ou cancelado.'; end if;
  if a.inicio is distinct from p_inicio then raise exception 'A pessoa mudou o horário. Veja o pedido de novo antes de responder.'; end if;
  if a.inicio <= now() then raise exception 'O horário deste pedido já passou.'; end if;
  if length(v_obs) > 300 then raise exception 'A observação pode ter até 300 letras.'; end if;
  v_quando := public.quando_aconselhamento(a.inicio);
  select nome into v_nome from public.pessoas where id = a.pessoa_id;
  select nome into v_meu from public.pessoas where id = v_eu;
  perform public.cancelar_lembretes_aconselhamento(a.id);
  update public.aconselhamento_pedidos set status = case when p_sim then 'confirmado' else 'recusado' end,
    resposta = v_obs, respondido_por = v_eu where id = a.id;
  if not p_sim then
    perform public.avisar_aconselhamento(array[a.pessoa_id], 'Seu horário não foi confirmado',
      'Era ' || v_quando || '. Abra o app para ver e escolher outro.', '#/aconselhamento', a.id);
  else
    perform public.avisar_aconselhamento(array[a.pessoa_id], 'Seu horário foi confirmado',
      upper(left(v_quando, 1)) || substr(v_quando, 2) || '. Abra o app para ver.', '#/aconselhamento', a.id);
    v_vespera := public.instante_local((a.inicio at time zone 'America/Sao_Paulo')::date - 1, '18:00');
    if v_vespera > now() then
      perform public.avisar_aconselhamento(array[a.pessoa_id], 'Lembrete: amanhã', 'Seu horário é ' || v_quando || '.', '#/aconselhamento', a.id, 'aconselhamento_lembrete', v_vespera);
      perform public.avisar_aconselhamento(a.conselheiros, 'Aconselhamento amanhã', v_nome || ', ' || v_quando || '.', '#/aconselhamento/agenda', a.id, 'aconselhamento_lembrete', v_vespera);
    end if;
    if a.inicio - interval '2 hours' > now() then
      perform public.avisar_aconselhamento(array[a.pessoa_id], 'Lembrete: é hoje', 'Seu horário é ' || v_quando || '.', '#/aconselhamento', a.id, 'aconselhamento_lembrete', a.inicio - interval '2 hours');
      perform public.avisar_aconselhamento(a.conselheiros, 'Aconselhamento hoje', v_nome || ', ' || v_quando || '.', '#/aconselhamento/agenda', a.id, 'aconselhamento_lembrete', a.inicio - interval '2 hours');
    end if;
  end if;
  -- Nos dois juntos, um responde pelos dois e o outro fica sabendo
  perform public.avisar_aconselhamento(array_remove(a.conselheiros, v_eu), case when p_sim then 'Aconselhamento confirmado' else 'Pedido não confirmado' end,
    v_meu || ' respondeu por vocês dois: ' || v_nome || ', ' || v_quando || '.', '#/aconselhamento/agenda', a.id);
end $$;

create or replace function public.encerrar_aconselhamento(p_id uuid, p_veio boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.aconselhamento_pedidos set status = case when p_veio then 'realizado' else 'faltou' end
   where id = p_id and public.eu() = any (conselheiros) and status in ('confirmado', 'realizado', 'faltou') and inicio <= now();
  if not found then raise exception 'Só dá para marcar depois do horário confirmado.'; end if;
end $$;

-- Quantos pedidos esperam a minha resposta (linha no Início)
create or replace function public.aconselhamento_pendentes()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.aconselhamento_pedidos where public.eu() = any (conselheiros) and status = 'pedido' and inicio > now()
$$;

-- Todo dia: depois de 30 dias saem o assunto, a observação e os avisos que citam a pessoa
create or replace function public.limpar_aconselhamento()
returns int language plpgsql security definer set search_path = public as $$
declare v_ids uuid[]; n int;
begin
  v_ids := array(select id from public.aconselhamento_pedidos
    where inicio < now() - interval '30 days' or (status in ('recusado', 'cancelado') and atualizado_em < now() - interval '30 days'));
  delete from public.notificacoes where origem like 'aconselhamento%' and origem_id = any (v_ids);
  update public.aconselhamento_pedidos set motivo = null, resposta = null
   where id = any (v_ids) and (motivo is not null or resposta is not null);
  get diagnostics n = row_count;
  return n;
end $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('limpar-aconselhamento', '20 6 * * *', 'select public.limpar_aconselhamento()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Funções redefinidas (cópias das últimas versões, com o aconselhamento)
-- ---------------------------------------------------------------------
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
    when 'aconselhamento' then 'aconselhamento' when 'aconselhamento_lembrete' then 'aconselhamento'
    when 'aconselhamento_pendente' then 'aconselhamento'
    else 'outros' end
$$;

create or replace function public.apagar_dados_pessoa(p uuid, p_nome text)
returns void language plpgsql security definer set search_path = public as $$
declare v_visitas uuid[]; v_origens uuid[]; v_alvo uuid;
begin
  v_visitas := array(select id from public.raizes_visitantes where pessoa_id = p);
  -- Avisos que citam a pessoa ou o que ela escreveu
  v_origens := v_visitas
    || array(select id from public.pedidos_oracao where pessoa_id = p)
    || array(select id from public.posts where autor_id = p)
    || array(select distinct conversa_id from public.mensagens where autor_id = p)
    || array(select id from public.escalas where pessoa_id = p)
    || array(select id from public.trilho_aprovacoes where pessoa_id = p)
    || array(select id from public.aconselhamento_pedidos where pessoa_id = p);
  delete from public.notificacoes
   where origem_id = any (v_origens) or pessoas = array[p]
      or (length(trim(p_nome)) >= 5 and strpos(trim(p_nome), ' ') > 0
          and strpos(titulo || ' ' || coalesce(corpo, ''), trim(p_nome)) > 0);
  update public.notificacoes set pessoas = array_remove(pessoas, p) where p = any (pessoas);
  delete from public.notificacao_entregas where pessoa_id = p;
  delete from public.push_inscricoes where pessoa_id = p;
  delete from public.preferencias_notificacao where pessoa_id = p;

  -- Vida devocional e metas
  delete from public.devocional_reflexoes where pessoa_id = p;
  delete from public.anotacoes_ministracao where pessoa_id = p;
  delete from public.leituras_feitas where pessoa_id = p;
  delete from public.plano_participantes where pessoa_id = p;
  delete from public.metas where pessoa_id = p;
  delete from public.meta_revisoes where pessoa_id = p;
  delete from public.meta_conversas where autor_id = p;
  update public.metas set compartilhada_com = null where compartilhada_com = p;

  -- Aconselhamento: os pedidos da pessoa e, se ela atendia, a agenda
  delete from public.aconselhamento_pedidos where pessoa_id = p;
  delete from public.aconselhamento_conselheiros where pessoa_id = p;

  -- Oração, mural e conversas (a mensagem vira "apagada", para a conversa do outro continuar)
  delete from public.pedidos_oracao where pessoa_id = p;
  delete from public.post_reacoes where pessoa_id = p;
  delete from public.post_comentarios where autor_id = p;
  delete from public.posts where autor_id = p;
  update public.mensagens set texto = '', apagada = true where autor_id = p and not apagada;
  delete from public.conversa_estado where pessoa_id = p;

  -- Discipulado: encerra e apaga o que foi anotado sobre a pessoa
  update public.discipulado_encontros e set tema = null, conversa = null, proximos_passos = null
    from public.discipulados d where d.id = e.discipulado_id and d.discipulo_id = p;
  update public.discipulados set fim = greatest(inicio, public.hoje_local())
   where fim is null and p in (discipulo_id, discipulador_id);

  -- Raízes: cartão do visitante e anotações dos contatos
  update public.raizes_contatos set anotacao = null where visitante_id = any (v_visitas);
  update public.raizes_visitantes set nome = 'Cadastro removido', celular = null, bairro_id = null,
    como_conheceu = null, pedido_oracao = null, observacoes = null,
    etapa = case when etapa = 'membro' then etapa else 'arquivado' end
   where id = any (v_visitas);

  -- Trilho e cursos: ficam a etapa e a nota, sem os textos
  update public.trilho_aprovacoes set comentario = null where pessoa_id = p;
  update public.tentativas t set respostas = '{}', correcoes = '{}'
    from public.matriculas m where m.id = t.matricula_id and m.pessoa_id = p;
  update public.matriculas set status = 'cancelada' where pessoa_id = p and status = 'ativa';

  -- Escalas: sai das próximas; as passadas ficam sem o motivo
  delete from public.escalas where pessoa_id = p and data >= public.hoje_local();
  update public.escalas set motivo = '' where pessoa_id = p and motivo <> '';
  update public.trocas_escala set motivo = '' where pedido_por = p and motivo <> '';
  delete from public.indisponibilidades where pessoa_id = p;
  delete from public.musica_notas where pessoa_id = p;

  -- Inscrições: ficam o valor e o comprovante (registro financeiro), sem nomes nem respostas
  update public.inscricao_pessoas set nome = 'Cadastro removido' where pessoa_id = p;
  update public.inscricao_pessoas ip set nome = 'Convidado'
    from public.inscricoes i where i.id = ip.inscricao_id and i.responsavel_id = p and ip.pessoa_id is null;
  update public.inscricoes set respostas = '{}', obs_pagamento = '',
    contato_nome = null, contato_celular = null, contato_email = null where responsavel_id = p;

  -- Saúde e Kids (quando quem sai é uma criança)
  delete from public.pessoa_saude where pessoa_id = p;
  delete from public.negocios where pessoa_id = p;
  delete from public.responsaveis_autorizados where crianca_id = p;
  update public.kids_presencas set retirado_por = null, saida_motivo = null where crianca_id = p;

  -- Cópias guardadas na auditoria: fica quem fez e quando, sem o conteúdo
  v_alvo := p;
  update public.auditoria set dados_antes = null, dados_depois = null
   where (dados_antes is not null or dados_depois is not null)
     and ((tabela = 'pessoas' and registro_id = v_alvo::text)
          or (tabela = 'raizes_visitantes' and registro_id = any (v_visitas::text[]))
          or v_alvo::text in (dados_antes ->> 'pessoa_id', dados_depois ->> 'pessoa_id',
                              dados_antes ->> 'crianca_id', dados_depois ->> 'crianca_id'));
  update public.auditoria set detalhe = null
   where registro_id = v_alvo::text and tabela in ('trilho_aprovacoes', 'familia_membros') and detalhe is not null;
end $$;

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
  ) || jsonb_build_object(
    'devocional_reflexoes', coalesce((select jsonb_agg(jsonb_build_object('data', d.data, 'devocional', d.titulo,
                                        'texto', r.texto, 'no_mural', r.post_id is not null) order by d.data)
                                      from public.devocional_reflexoes r join public.devocionais d on d.id = r.devocional_id
                                      where r.pessoa_id = v_eu), '[]'),
    'anotacoes_mensagem', coalesce((select jsonb_agg(jsonb_build_object('data', m.data_culto, 'mensagem', m.titulo,
                                      'texto', a.texto) order by m.data_culto)
                                    from public.anotacoes_ministracao a join public.ministracoes m on m.id = a.ministracao_id
                                    where a.pessoa_id = v_eu), '[]'),
    'planos_leitura', coalesce((select jsonb_agg(jsonb_build_object('plano', pl.nome,
                                  'participa_desde', (select pp.entrou_em from public.plano_participantes pp
                                                       where pp.plano_id = pl.id and pp.pessoa_id = v_eu),
                                  'dias_lidos', coalesce((select jsonb_agg(jsonb_build_object('dia', l.dia, 'feito_em', l.feito_em) order by l.dia)
                                                            from public.leituras_feitas l
                                                           where l.plano_id = pl.id and l.pessoa_id = v_eu), '[]')) order by pl.inicio)
                                from public.planos_leitura pl
                                where exists (select 1 from public.plano_participantes x where x.plano_id = pl.id and x.pessoa_id = v_eu)
                                   or exists (select 1 from public.leituras_feitas x where x.plano_id = pl.id and x.pessoa_id = v_eu)), '[]'),
    'aconselhamento', coalesce((select jsonb_agg(jsonb_build_object('inicio', ac.inicio, 'assunto', ac.motivo, 'status', ac.status,
                                  'observacao', ac.resposta, 'pedido_em', ac.criado_em) order by ac.inicio)
                                from public.aconselhamento_pedidos ac where ac.pessoa_id = v_eu), '[]'),
    'pedidos_oracao', coalesce((select jsonb_agg(to_jsonb(o) - 'pessoa_id' order by o.criado_em)
                                from public.pedidos_oracao o where o.pessoa_id = v_eu), '[]'),
    'mural', coalesce((select jsonb_agg(jsonb_build_object('texto', po.texto, 'grupo', g.nome,
                         'fotos', cardinality(po.fotos), 'criado_em', po.criado_em) order by po.criado_em)
                       from public.posts po left join public.grupos g on g.id = po.grupo_id
                       where po.autor_id = v_eu), '[]'),
    'mural_comentarios', coalesce((select jsonb_agg(jsonb_build_object('texto', c.texto, 'criado_em', c.criado_em) order by c.criado_em)
                                   from public.post_comentarios c where c.autor_id = v_eu), '[]'),
    'mensagens_enviadas', coalesce((select jsonb_agg(jsonb_build_object('para', coalesce(g.nome, o.nome),
                                      'texto', ms.texto, 'criado_em', ms.criado_em) order by ms.criado_em)
                                    from public.mensagens ms join public.conversas cv on cv.id = ms.conversa_id
                                    left join public.grupos g on g.id = cv.grupo_id
                                    left join public.pessoas o on o.id = case when cv.pessoa_a = v_eu then cv.pessoa_b else cv.pessoa_a end
                                    where ms.autor_id = v_eu and not ms.apagada), '[]')
  ) || jsonb_build_object(
    -- O conteúdo dos encontros é da liderança (a pessoa também não o vê no app); saem as datas
    'discipulado', coalesce((select jsonb_agg(jsonb_build_object('discipulador', dr.nome, 'inicio', d.inicio, 'fim', d.fim,
                               'encontros', coalesce((select jsonb_agg(e.data order by e.data) from public.discipulado_encontros e
                                                       where e.discipulado_id = d.id), '[]')) order by d.inicio)
                             from public.discipulados d join public.pessoas dr on dr.id = d.discipulador_id
                             where d.discipulo_id = v_eu), '[]'),
    'trilho', coalesce((select jsonb_agg(jsonb_build_object('etapa', et.nome, 'requisito', rq.nome, 'status', pr.status, 'data', pr.data)
                                         order by et.ordem, rq.ordem)
                        from public.pessoa_requisitos pr join public.trilho_requisitos rq on rq.id = pr.requisito_id
                        join public.trilho_etapas et on et.id = rq.etapa_id where pr.pessoa_id = v_eu), '[]'),
    'cursos', coalesce((select jsonb_agg(jsonb_build_object('curso', c.nome, 'turma', t.nome, 'status', m.status,
                          'inscrito_em', m.inscrito_em, 'concluida_em', m.concluida_em, 'frequencia', m.frequencia,
                          'nota', m.nota, 'certificado', m.certificado,
                          'presencas', coalesce((select jsonb_agg(jsonb_build_object('aula', a.titulo, 'data', a.inicio, 'presente', pq.presente) order by a.inicio)
                                                   from public.presencas pq join public.aulas a on a.id = pq.aula_id
                                                  where a.turma_id = t.id and pq.pessoa_id = v_eu), '[]'),
                          'questionarios', coalesce((select jsonb_agg(jsonb_build_object('questionario', q.titulo, 'numero', te.numero,
                                                       'nota', te.nota, 'respostas', te.respostas, 'enviada_em', te.enviada_em) order by te.enviada_em)
                                                       from public.tentativas te join public.questionarios q on q.id = te.questionario_id
                                                      where te.matricula_id = m.id), '[]')) order by m.inscrito_em)
                        from public.matriculas m join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
                        where m.pessoa_id = v_eu), '[]'),
    'cursos_dos_filhos', coalesce((select jsonb_agg(jsonb_build_object('filho', p.nome, 'curso', c.nome, 'turma', t.nome, 'status', m.status,
                          'inscrito_em', m.inscrito_em, 'autorizado_em', m.autorizado_em, 'concluida_em', m.concluida_em, 'certificado', m.certificado,
                          'presencas', coalesce((select jsonb_agg(jsonb_build_object('aula', a.titulo, 'data', a.inicio, 'presente', pq.presente) order by a.inicio)
                                                   from public.presencas pq join public.aulas a on a.id = pq.aula_id
                                                  where a.turma_id = t.id and pq.pessoa_id = p.id), '[]')) order by p.nome, m.inscrito_em)
                        from public.matriculas m join public.pessoas p on p.id = m.pessoa_id
                        join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
                        where public.e_meu_filho(p.id)), '[]'),
    'presencas_grupo', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.nome, 'semana', gr.semana) order by gr.semana)
                                 from public.gc_presencas gp join public.gc_relatorios gr on gr.id = gp.relatorio_id
                                 join public.grupos g on g.id = gr.grupo_id where gp.pessoa_id = v_eu), '[]'),
    'escalas', coalesce((select jsonb_agg(jsonb_build_object('data', s.data, 'funcao', ef.nome, 'ministerio', g.nome,
                           'status', s.status, 'motivo', s.motivo) order by s.data)
                         from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
                         join public.grupos g on g.id = ef.grupo_id
                         where s.pessoa_id = v_eu and s.publicada), '[]'),
    'indisponibilidades', coalesce((select jsonb_agg(jsonb_build_object('de', i.de, 'ate', i.ate, 'motivo', i.motivo) order by i.de)
                                    from public.indisponibilidades i where i.pessoa_id = v_eu), '[]'),
    'anotacoes_musicas', coalesce((select jsonb_agg(jsonb_build_object('musica', mu.titulo, 'texto', n.texto) order by mu.titulo)
                                   from public.musica_notas n join public.musicas mu on mu.id = n.musica_id
                                   where n.pessoa_id = v_eu), '[]'),
    'inscricoes', coalesce((select jsonb_agg(jsonb_build_object('evento', ev.titulo, 'data', ev.inicio, 'status', i.status,
                              'valor_total', i.valor_total, 'pagamento', i.pagamento, 'respostas', i.respostas,
                              'pessoas', (select jsonb_agg(ip.nome order by ip.nome) from public.inscricao_pessoas ip where ip.inscricao_id = i.id))
                              order by i.criado_em)
                            from public.inscricoes i join public.eventos ev on ev.id = i.evento_id
                            where i.responsavel_id = v_eu), '[]'),
    'cartao_visitante', coalesce((select jsonb_agg(jsonb_build_object('nome', v.nome, 'celular', v.celular, 'primeira_vez', v.primeira_vez,
                                    'como_conheceu', v.como_conheceu, 'quer_gc', v.quer_gc, 'pedido_oracao', v.pedido_oracao,
                                    'consentiu_em', v.consentiu_em, 'criado_em', v.criado_em) order by v.criado_em)
                                  from public.raizes_visitantes v where v.pessoa_id = v_eu), '[]'),
    'notificacoes', jsonb_build_object(
      'preferencias', (select to_jsonb(pn) - 'pessoa_id' from public.preferencias_notificacao pn where pn.pessoa_id = v_eu),
      'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('aparelho', pi.aparelho, 'criado_em', pi.criado_em) order by pi.criado_em)
                             from public.push_inscricoes pi where pi.pessoa_id = v_eu), '[]'))
  );
end $$;

revoke execute on function public.quando_aconselhamento(timestamptz), public.conselheiros_abertos(), public.minha_agenda_aconselhamento_ou_erro(),
  public.aconselhamento_livres(uuid[], uuid), public.avisar_aconselhamento(uuid[], text, text, text, uuid, text, timestamptz),
  public.cancelar_lembretes_aconselhamento(uuid), public.aconselhamento_json(public.aconselhamento_pedidos), public.motivo_sem_aconselhamento(uuid),
  public.limpar_aconselhamento(), public.aconselhamento(), public.horarios_aconselhamento(uuid[], uuid), public.pedir_aconselhamento(uuid, jsonb),
  public.cancelar_aconselhamento(uuid, text), public.agenda_aconselhamento(), public.salvar_agenda_aconselhamento(jsonb),
  public.salvar_data_aconselhamento(date, date, time), public.tirar_data_aconselhamento(uuid),
  public.responder_aconselhamento(uuid, boolean, timestamptz, text), public.encerrar_aconselhamento(uuid, boolean),
  public.aconselhamento_pendentes() from public, anon, authenticated;
grant execute on function public.aconselhamento(), public.horarios_aconselhamento(uuid[], uuid), public.pedir_aconselhamento(uuid, jsonb),
  public.cancelar_aconselhamento(uuid, text), public.agenda_aconselhamento(), public.salvar_agenda_aconselhamento(jsonb),
  public.salvar_data_aconselhamento(date, date, time), public.tirar_data_aconselhamento(uuid),
  public.responder_aconselhamento(uuid, boolean, timestamptz, text), public.encerrar_aconselhamento(uuid, boolean),
  public.aconselhamento_pendentes() to authenticated;

-- A Política de Privacidade ganhou o aconselhamento: o app pede o aceite da nova versão na próxima entrada
update public.configuracoes set valor = '"2026-12-31"' where chave = 'versao_termos';
