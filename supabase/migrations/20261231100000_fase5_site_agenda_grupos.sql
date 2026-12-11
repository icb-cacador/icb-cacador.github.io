-- =====================================================================
-- Fase 5 · Etapa 2 — Agenda, inscrições e Grupos da Casa no site público
-- • Evento com "Mostrar no site" (só eventos abertos à igreja toda) aparece em icbcacador.com.br.
-- • Evento gratuito e sem perguntas extras: inscrição pelo próprio site (nome, celular e e-mail,
--   quantas pessoas vão). Conta nas vagas e aparece na lista de inscritos do app, marcada "pelo site".
--   Pago ou com perguntas: o site manda para o app.
-- • Os dados de quem se inscreveu pelo site são apagados 90 dias depois do evento.
-- • Grupos da Casa no site: bairro (posição aproximada do bairro, nunca o endereço), perfil, dia e
--   horário. Sem nome de líder nem endereço.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Eventos: mostrar no site
-- ---------------------------------------------------------------------
alter table public.eventos add column no_site boolean not null default false;

-- ---------------------------------------------------------------------
-- Inscrições pelo site: sem pessoa cadastrada, com os dados de contato
-- ---------------------------------------------------------------------
alter table public.inscricoes
  alter column responsavel_id drop not null,
  add column origem          text not null default 'app' check (origem in ('app', 'site')),
  add column contato_nome    text check (contato_nome is null or length(contato_nome) between 2 and 120),
  add column contato_celular text,
  add column contato_email   text,
  add constraint inscricoes_quem check (responsavel_id is not null or origem = 'site');
create unique index inscricoes_site_celular on public.inscricoes (evento_id, contato_celular)
  where status = 'ativa' and origem = 'site' and contato_celular is not null;

-- Cancelar: inscrição do site só quem gere ou confere (antes, responsável nulo passava na comparação)
create or replace function public.cancelar_inscricao(p_inscricao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.inscricoes;
begin
  select * into i from public.inscricoes where id = p_inscricao;
  if i.id is null or i.status <> 'ativa' then raise exception 'Inscrição não encontrada.'; end if;
  if not public.confere_pagamento(i.evento_id) then
    if i.responsavel_id is distinct from public.eu() then raise exception 'Sem permissão.' using errcode = '42501'; end if;
    if i.pagamento = 'pago' then
      raise exception 'O pagamento já foi confirmado. Fale com a tesouraria ou o responsável pelo evento para cancelar.';
    end if;
  end if;
  update public.inscricoes set status = 'cancelada', cancelada_em = now(), cancelada_por = public.eu() where id = i.id;
end $$;

-- Lista de inscritos: inclui as do site (nome, celular e e-mail de contato)
create or replace function public.inscritos_evento(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.confere_pagamento(p_evento) then null else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'responsavel', coalesce(p.nome, i.contato_nome, 'Inscrição pelo site'), 'responsavel_id', p.id,
      'celular', coalesce(p.celular, i.contato_celular), 'email', i.contato_email, 'origem', i.origem,
      'valor_total', i.valor_total, 'pagamento', i.pagamento, 'pago_em', i.pago_em,
      'pago_por', (select nome from public.pessoas where id = i.pago_por),
      'comprovante', i.comprovante, 'obs_pagamento', i.obs_pagamento, 'respostas', i.respostas, 'criado_em', i.criado_em,
      'pessoas', (select jsonb_agg(jsonb_build_object('nome', ip.nome, 'crianca', ip.crianca, 'valor', ip.valor,
                                                       'convidado', ip.pessoa_id is null) order by ip.crianca, ip.nome)
                    from public.inscricao_pessoas ip where ip.inscricao_id = i.id))
      order by i.criado_em)
      from public.inscricoes i left join public.pessoas p on p.id = i.responsavel_id
     where i.evento_id = p_evento and i.status = 'ativa'), '[]'::jsonb) end
$$;

-- Evento que aceita inscrição pelo site: gratuito e sem perguntas extras
create or replace function public.inscricao_pelo_site(e public.eventos)
returns boolean language sql stable as $$
  select e.inscricoes and e.valor_adulto = 0 and coalesce(e.valor_crianca, 0) = 0 and jsonb_array_length(e.perguntas) = 0
$$;

-- ---------------------------------------------------------------------
-- Agenda pública: próximos 60 dias, só o que está marcado para o site
-- ---------------------------------------------------------------------
create or replace function public.site_agenda()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'titulo', e.titulo, 'descricao', e.descricao, 'local', e.local,
      'inicio', e.inicio, 'fim', e.fim,
      'inscricoes', e.inscricoes,
      'inscricao_aberta', public.inscricao_aberta(e)
                          and (e.vagas is null or public.ocupadas(e.id) < e.vagas),
      'pelo_site', public.inscricao_pelo_site(e),
      'esgotado', e.inscricoes and e.vagas is not null and public.ocupadas(e.id) >= e.vagas,
      'vagas_restantes', case when e.vagas is not null then greatest(e.vagas - public.ocupadas(e.id), 0) end,
      'inscricao_ate', e.inscricao_ate)
    order by e.inicio), '[]'::jsonb)
    from public.eventos e
   where e.no_site and e.publico = 'todos' and not e.cancelado
     and e.fim >= now() and e.inicio < now() + interval '60 days'
$$;

-- ---------------------------------------------------------------------
-- Inscrição pelo site (sem login)
-- ---------------------------------------------------------------------
create or replace function public.inscrever_site(p_evento uuid, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  d jsonb := coalesce(p_dados, '{}');
  e public.eventos;
  v_nome text := left(regexp_replace(trim(coalesce(d->>'nome', '')), '\s+', ' ', 'g'), 120);
  v_cel text := regexp_replace(coalesce(d->>'celular', ''), '\D', '', 'g');
  v_email text := lower(trim(coalesce(d->>'email', '')));
  v_qtd int;
  v_id uuid;
  v_avisar uuid[];
begin
  -- Robôs preenchem o campo escondido: fingimos que deu certo
  if nullif(d->>'site', '') is not null then return; end if;
  if coalesce((d->>'aceite')::boolean, false) is not true then
    raise exception 'Para enviar, é preciso concordar com a Política de Privacidade.';
  end if;
  if length(v_nome) < 2 or v_nome !~ '\S+\s+\S+' then raise exception 'Informe o seu nome completo.'; end if;
  if length(v_cel) not between 10 and 11 then raise exception 'Informe um celular com DDD, por exemplo (49) 99999-9999.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 120 then raise exception 'Informe um e-mail válido.'; end if;
  begin
    v_qtd := coalesce(nullif(d->>'quantidade', '')::int, 1);
  exception when others then
    raise exception 'Informe quantas pessoas vão.';
  end;
  if v_qtd not between 1 and 10 then raise exception 'Pelo site, inscreva de 1 a 10 pessoas.'; end if;
  if (select count(*) from public.inscricoes where origem = 'site' and criado_em > now() - interval '1 hour') >= 200 then
    raise exception 'Muitas inscrições agora. Tente de novo em alguns minutos.';
  end if;
  v_cel := case when length(v_cel) = 11
                then format('(%s) %s-%s', substr(v_cel, 1, 2), substr(v_cel, 3, 5), substr(v_cel, 8))
                else format('(%s) %s-%s', substr(v_cel, 1, 2), substr(v_cel, 3, 4), substr(v_cel, 7)) end;

  -- trava o evento: duas inscrições ao mesmo tempo não passam do limite de vagas
  select * into e from public.eventos where id = p_evento for update;
  if e.id is null or not e.no_site or e.publico <> 'todos' or e.cancelado then
    raise exception 'Evento não encontrado.';
  end if;
  if not e.inscricoes then raise exception 'Este evento não tem inscrições.'; end if;
  if not public.inscricao_aberta(e) then raise exception 'As inscrições deste evento estão encerradas.'; end if;
  if not public.inscricao_pelo_site(e) then raise exception 'A inscrição deste evento é feita pelo app.'; end if;
  if exists (select 1 from public.inscricoes where evento_id = e.id and status = 'ativa' and origem = 'site' and contato_celular = v_cel) then
    raise exception 'Este celular já está inscrito neste evento.';
  end if;
  if e.vagas is not null and public.ocupadas(e.id) + v_qtd > e.vagas then
    raise exception 'Não há vagas suficientes (restam %).', greatest(e.vagas - public.ocupadas(e.id), 0);
  end if;

  insert into public.inscricoes (evento_id, responsavel_id, origem, contato_nome, contato_celular, contato_email, pagamento)
  values (e.id, null, 'site', v_nome, v_cel, v_email, 'gratis') returning id into v_id;
  insert into public.inscricao_pessoas (inscricao_id, nome)
  select v_id, case when n = 1 then v_nome else left('Acompanhante de ' || v_nome, 120) end
    from generate_series(1, v_qtd) n;

  -- Avisa quem cuida do evento
  v_avisar := array(select distinct x from unnest(array[e.responsavel_id, e.criado_por]) x where x is not null);
  if cardinality(v_avisar) > 0 then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Nova inscrição pelo site',
            v_nome || case when v_qtd > 1 then ' (+' || (v_qtd - 1) || ')' else '' end || ' em ' || e.titulo || '.',
            '#/agenda/' || e.id || '/inscritos', 'pessoas', v_avisar, 'inscricao', v_id);
  end if;
end $$;

-- 90 dias depois do evento, apaga os dados de contato de quem se inscreveu pelo site
create or replace function public.limpar_inscricoes_site()
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  with alvo as (
    select i.id from public.inscricoes i join public.eventos e on e.id = i.evento_id
     where i.origem = 'site' and i.contato_celular is not null and e.fim < now() - interval '90 days')
  , pessoas as (
    update public.inscricao_pessoas ip set nome = 'Inscrição pelo site'
      from alvo where ip.inscricao_id = alvo.id returning 1)
  update public.inscricoes i set contato_nome = 'Inscrição pelo site', contato_celular = null, contato_email = null
    from alvo where i.id = alvo.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 3h em Caçador
    perform cron.schedule('limpar-inscricoes-site', '0 6 * * *', 'select public.limpar_inscricoes_site()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Grupos da Casa no site
-- ---------------------------------------------------------------------
alter table public.bairros
  add column lat numeric(8, 5) check (lat is null or lat between -90 and 90),
  add column lng numeric(8, 5) check (lng is null or lng between -180 and 180);

-- Centro aproximado de cada bairro (OpenStreetMap). Usado só para desenhar um círculo no mapa.
update public.bairros b set lat = v.lat, lng = v.lng
  from (values
    ('Aeroporto', -26.78104, -50.96069), ('Alto Bonito', -26.78678, -50.99945), ('Bello', -26.77971, -50.99757),
    ('Berger', -26.78667, -51.00935), ('Bom Jesus', -26.77927, -51.02728), ('Bom Sucesso', -26.80247, -51.00432),
    ('Castelhano', -26.80478, -50.93175), ('Centro', -26.77540, -51.01070), ('Champagnat', -26.77874, -51.04623),
    ('DER', -26.76907, -51.02006), ('Figueroa', -26.78943, -51.02456), ('Gioppo', -26.77132, -51.00000),
    ('Industrial', -26.78423, -50.96201), ('Kurtz', -26.76905, -51.00780), ('Martello', -26.79144, -50.98938),
    ('Morada do Sol', -26.79240, -50.99506), ('Municípios', -26.77247, -51.03181),
    ('Nossa Senhora Salete', -26.76262, -51.00508), ('Paraíso', -26.78411, -51.01799),
    ('Rancho Fundo', -26.77779, -50.98344), ('Reunidas', -26.77212, -51.02292), ('Santa Catarina', -26.75957, -51.01880),
    ('São Cristóvão', -26.78265, -50.97790), ('Sorgatto', -26.78396, -51.02919), ('Taquara Verde', -26.75551, -51.22418)
  ) as v(nome, lat, lng)
 where b.nome = v.nome;

create or replace function public.site_grupos()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'perfil', g.perfil, 'dia_semana', g.dia_semana, 'horario', to_char(g.horario, 'HH24:MI'),
      'status', g.status, 'bairro_id', b.id, 'bairro', b.nome, 'lat', b.lat, 'lng', b.lng)
    order by b.nome nulls last, g.dia_semana nulls last, g.horario), '[]'::jsonb)
    from public.grupos g left join public.bairros b on b.id = g.bairro_id
   where g.tipo = 'grupo_da_casa' and g.ativo and g.publico and g.status <> 'pausado'
$$;

-- Bairros para o formulário "Quero participar" do site
create or replace function public.site_bairros()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome) order by ordem, nome), '[]'::jsonb)
    from public.bairros where ativo
$$;

revoke execute on function public.site_bairros() from public;
grant execute on function public.site_bairros() to anon, authenticated;
revoke execute on function public.site_agenda(), public.inscrever_site(uuid, jsonb), public.site_grupos(),
  public.limpar_inscricoes_site(), public.inscricao_pelo_site(public.eventos) from public;
grant execute on function public.site_agenda(), public.inscrever_site(uuid, jsonb), public.site_grupos() to anon, authenticated;
grant execute on function public.inscricao_pelo_site(public.eventos) to authenticated;
