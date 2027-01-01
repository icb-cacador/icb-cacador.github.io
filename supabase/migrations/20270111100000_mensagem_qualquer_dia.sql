-- Mensagem de qualquer culto (não só de domingo): o nome do culto, o dia e o
-- horário vêm da agenda. Antes, o aviso dizia sempre "Domingo, às 09:30".

-- A trava já foi retirada em produção em 31/12/2026 (Culto da Virada, numa quinta)
alter table public.ministracoes drop constraint if exists ministracoes_data_culto_check;
alter table public.ministracoes add column culto text;

-- O culto aberto a todos naquele dia. Se houver mais de um, vale o especial (que não é o fixo).
create or replace function public.culto_do_dia(p_data date)
returns table (titulo text, inicio timestamptz)
language sql stable security definer set search_path = public as $$
  select e.titulo, e.inicio from public.eventos e
   where e.tipo = 'culto' and e.publico = 'todos' and not e.cancelado
     and (e.inicio at time zone 'America/Sao_Paulo')::date = p_data
   order by (e.fixo_id is not null), e.inicio
   limit 1
$$;

-- Sem culto na agenda, vale a regra de sempre: 9h30 e, no primeiro domingo, Santa Ceia
create or replace function public.live_padrao_ministracao(p_data date)
returns timestamptz language sql stable set search_path = public as $$
  select coalesce((select c.inicio from public.culto_do_dia(p_data) c),
                  (p_data + time '09:30') at time zone 'America/Sao_Paulo')
$$;

create or replace function public.nome_culto(p_data date)
returns text language sql stable set search_path = public as $$
  select coalesce((select c.titulo from public.culto_do_dia(p_data) c),
                  case when extract(isodow from p_data) = 7 and extract(day from p_data) <= 7
                       then 'Culto de Santa Ceia' else 'Culto de Celebração' end)
$$;

create or replace function public.preparar_ministracao()
returns trigger language plpgsql set search_path = public as $$
begin
  new.publicar_em := coalesce(new.publicar_em, public.publicacao_padrao_ministracao(new.data_culto));
  -- Mudou o dia do culto: o nome e o horário acompanham (se não foram trocados junto)
  if tg_op = 'UPDATE' and new.data_culto is distinct from old.data_culto then
    if new.live_inicio is not distinct from old.live_inicio then new.live_inicio := null; end if;
    if new.culto is not distinct from old.culto then new.culto := null; end if;
  end if;
  new.live_inicio := coalesce(new.live_inicio, public.live_padrao_ministracao(new.data_culto));
  new.culto := coalesce(nullif(trim(new.culto), ''), public.nome_culto(new.data_culto));
  return new;
end $$;

create or replace function public.avisar_ministracao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_titulo text; v_corpo text; v_inicio timestamp;
begin
  if tg_op = 'DELETE' then
    update public.notificacoes set status = 'cancelada'
     where origem = 'ministracao' and origem_id = old.id and status = 'agendada';
    return old;
  end if;
  v_inicio := coalesce((select c.inicio from public.culto_do_dia(new.data_culto) c), new.live_inicio) at time zone 'America/Sao_Paulo';
  v_titulo := new.culto || ': ' || new.titulo;
  v_corpo := coalesce(new.texto_base || ' · ', '')
             || (array['Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado','Domingo'])[extract(isodow from new.data_culto)::int]
             || ', ' || to_char(new.data_culto, 'DD/MM') || ', às ' || to_char(v_inicio, 'FMHH24') || 'h'
             || case when to_char(v_inicio, 'MI') = '00' then '' else to_char(v_inicio, 'MI') end || '. '
             || case when new.esboco_url is not null then 'O esboço da mensagem já está no app.' else 'Te esperamos!' end;
  update public.notificacoes set titulo = v_titulo, corpo = v_corpo, agendada_para = new.publicar_em
   where origem = 'ministracao' and origem_id = new.id and status = 'agendada';
  if not found and not exists (select 1 from public.notificacoes where origem = 'ministracao' and origem_id = new.id)
     and new.data_culto >= public.hoje_local() then
    insert into public.notificacoes (titulo, corpo, url, publico, agendada_para, origem, origem_id)
    values (v_titulo, v_corpo, '#/culto', 'todos', new.publicar_em, 'ministracao', new.id);
  end if;
  return new;
end $$;

-- Mensagens já publicadas ganham o nome do culto (sem gerar aviso)
alter table public.ministracoes disable trigger avisar_ministracao;
update public.ministracoes set culto = public.nome_culto(data_culto);
alter table public.ministracoes enable trigger avisar_ministracao;
alter table public.ministracoes alter column culto set not null;

drop function public.ministracoes_gestao();
create function public.ministracoes_gestao()
returns table (id uuid, data_culto date, titulo text, texto_base text, serie text, capa_url text, esboco_url text,
               publicar_em timestamptz, push_status text, push_enviados int,
               live_url text, live_inicio timestamptz, live_avisos int, culto text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tem_permissao('ministracoes', 'publicar') then
    raise exception 'Só pastores e ADM publicam a ministração.' using errcode = '42501';
  end if;
  return query
    select m.id, m.data_culto, m.titulo, m.texto_base, m.serie, m.capa_url, m.esboco_url, m.publicar_em,
           n.status, n.enviados, m.live_url, m.live_inicio,
           (select count(*)::int from public.notificacoes l
             where l.origem in ('culto_live_30', 'culto_live') and l.origem_id = m.id
               and l.status in ('agendada', 'enviando', 'enviada')), m.culto
      from public.ministracoes m
      left join lateral (select status, enviados from public.notificacoes
                          where origem = 'ministracao' and origem_id = m.id
                          order by criado_em desc limit 1) n on true
     order by m.data_culto desc
     limit 30;
end $$;

revoke execute on function public.culto_do_dia(date), public.nome_culto(date), public.ministracoes_gestao() from public, anon;
grant execute on function public.culto_do_dia(date), public.nome_culto(date), public.ministracoes_gestao() to authenticated;
