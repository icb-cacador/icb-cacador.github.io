-- Culto ao vivo no YouTube: link da transmissão na mensagem de domingo,
-- aviso 30 minutos antes e aviso "estamos ao vivo" na hora (só com link cadastrado).

alter table public.ministracoes
  add column live_url text
    check (live_url is null or live_url ~ '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/'),
  add column live_inicio timestamptz;

-- Padrão do início da transmissão: o próprio domingo, 09:30 (horário de Caçador)
create or replace function public.live_padrao_ministracao(p_data date)
returns timestamptz language sql immutable set search_path = public as $$
  select (p_data + time '09:30') at time zone 'America/Sao_Paulo'
$$;

create or replace function public.preparar_ministracao()
returns trigger language plpgsql set search_path = public as $$
begin
  new.publicar_em := coalesce(new.publicar_em, public.publicacao_padrao_ministracao(new.data_culto));
  -- Mudou o domingo sem mexer no horário: o horário acompanha o novo domingo
  if tg_op = 'UPDATE' and new.data_culto is distinct from old.data_culto
     and new.live_inicio is not distinct from old.live_inicio then
    new.live_inicio := null;
  end if;
  new.live_inicio := coalesce(new.live_inicio, public.live_padrao_ministracao(new.data_culto));
  return new;
end $$;
drop trigger preparar_ministracao on public.ministracoes;
create trigger preparar_ministracao before insert or update on public.ministracoes
  for each row execute function public.preparar_ministracao();

update public.ministracoes set live_inicio = public.live_padrao_ministracao(data_culto) where live_inicio is null;
alter table public.ministracoes alter column live_inicio set not null;

-- Um aviso da live: atualiza o agendado, cria se ainda não existe, cancela se não vale mais.
create or replace function public.agendar_aviso_live(p_id uuid, p_origem text, p_quando timestamptz,
                                                     p_titulo text, p_corpo text, p_vale boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not p_vale or p_quando <= now() then
    update public.notificacoes set status = 'cancelada'
     where origem = p_origem and origem_id = p_id and status = 'agendada';
    return;
  end if;
  update public.notificacoes set titulo = p_titulo, corpo = p_corpo, agendada_para = p_quando
   where origem = p_origem and origem_id = p_id and status = 'agendada';
  if not found then
    insert into public.notificacoes (titulo, corpo, url, publico, agendada_para, origem, origem_id)
    values (p_titulo, p_corpo, '#/culto', 'todos', p_quando, p_origem, p_id);
  end if;
end $$;

create or replace function public.avisar_ministracao_live()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_hora text;
begin
  if tg_op = 'DELETE' then
    update public.notificacoes set status = 'cancelada'
     where origem in ('culto_live_30', 'culto_live') and origem_id = old.id and status = 'agendada';
    return old;
  end if;
  v_hora := to_char(new.live_inicio at time zone 'America/Sao_Paulo', 'HH24:MI');
  perform public.agendar_aviso_live(new.id, 'culto_live_30', new.live_inicio - interval '30 minutes',
    'Daqui a 30 minutos estaremos ao vivo',
    new.titulo || ' · a transmissão começa às ' || v_hora || '. Abra o app para assistir com o esboço.',
    new.live_url is not null);
  perform public.agendar_aviso_live(new.id, 'culto_live', new.live_inicio,
    'Estamos ao vivo!',
    new.titulo || ' · toque para assistir no app.',
    new.live_url is not null);
  return new;
end $$;
create trigger avisar_ministracao_live after insert or update of live_url, live_inicio, titulo or delete on public.ministracoes
  for each row execute function public.avisar_ministracao_live();

-- Os avisos da live entram na categoria "Mensagem de domingo"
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
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    when 'kids_aprendeu' then 'kids_aulas'
    else 'outros' end
$$;

-- Gestão: devolve também o link e o horário da live, e a situação dos avisos
drop function public.ministracoes_gestao();
create function public.ministracoes_gestao()
returns table (id uuid, data_culto date, titulo text, texto_base text, serie text, capa_url text, esboco_url text,
               publicar_em timestamptz, push_status text, push_enviados int,
               live_url text, live_inicio timestamptz, live_avisos int)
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
               and l.status in ('agendada', 'enviando', 'enviada'))
      from public.ministracoes m
      left join lateral (select status, enviados from public.notificacoes
                          where origem = 'ministracao' and origem_id = m.id
                          order by criado_em desc limit 1) n on true
     order by m.data_culto desc
     limit 30;
end $$;

revoke execute on function
  public.live_padrao_ministracao(date), public.agendar_aviso_live(uuid, text, timestamptz, text, text, boolean),
  public.avisar_ministracao_live(), public.preparar_ministracao(), public.ministracoes_gestao()
  from public, anon;
grant execute on function public.live_padrao_ministracao(date), public.ministracoes_gestao() to authenticated;
