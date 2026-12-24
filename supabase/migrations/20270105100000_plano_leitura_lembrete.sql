-- Plano de leitura: participar do plano e lembrete diário.
-- Só quem participa recebe, todo dia às 06:00, a leitura do dia. Quem já marcou "Li hoje" não
-- recebe. Dá para desligar em Configurações → Notificações → Plano de leitura, sem sair do plano.

create table public.plano_participantes (
  plano_id   uuid not null references public.planos_leitura (id) on delete cascade,
  pessoa_id  uuid not null references public.pessoas (id) on delete cascade,
  entrou_em  timestamptz not null default now(),
  primary key (plano_id, pessoa_id)
);
create index plano_participantes_pessoa_idx on public.plano_participantes (pessoa_id);
alter table public.plano_participantes enable row level security;
revoke all on public.plano_participantes from anon, authenticated;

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
    when 'leitura' then 'leitura'
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    when 'kids_chamar' then 'kids' when 'kids_saida' then 'kids'
    when 'kids_aprendeu' then 'kids_aulas'
    else 'outros' end
$$;

-- O silêncio padrão vai até as 07:00 e seguraria o lembrete das 06:00. Quem participa do plano pediu o aviso: para ele, o
-- silêncio padrão termina às 06:00. Quem escolheu outro horário para o fim do silêncio continua respeitado.
create or replace function public.em_silencio_para(p uuid, p_origem text, t timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select public.em_silencio(p, t) and not (
    coalesce(p_origem = 'leitura', false)
    and (t at time zone 'America/Sao_Paulo')::time >= '06:00' and (t at time zone 'America/Sao_Paulo')::time < '07:00'
    and coalesce((select silencio_fim from public.preferencias_notificacao where pessoa_id = p), '07:00') = '07:00')
$$;

create or replace function public.push_destinos(p_notificacao uuid)
returns table (inscricao_id uuid, pessoa_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select i.id, i.pessoa_id, i.endpoint, i.p256dh, i.auth
    from public.publico_da_notificacao(p_notificacao) alvo(id)
    join public.push_inscricoes i on i.pessoa_id = alvo.id
   where not public.em_silencio_para(alvo.id, (select origem from public.notificacoes where id = p_notificacao))
     and not exists (select 1 from public.notificacao_entregas e
                      where e.notificacao_id = p_notificacao and e.pessoa_id = alvo.id)
$$;

-- Entrar ou sair do plano ativo. Sair não apaga o que a pessoa já leu.
create or replace function public.participar_plano_leitura(p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_plano uuid;
begin
  if v_eu is null then raise exception 'Entre no app.'; end if;
  select id into v_plano from public.planos_leitura where ativo;
  if v_plano is null then raise exception 'A igreja não tem um plano de leitura ativo.'; end if;
  if p_sim then
    insert into public.plano_participantes (plano_id, pessoa_id) values (v_plano, v_eu) on conflict do nothing;
    -- Quem entra quer o lembrete: religa se estava desligado
    update public.preferencias_notificacao set categorias = categorias - 'leitura'
     where pessoa_id = v_eu and categorias ? 'leitura';
  else
    delete from public.plano_participantes where plano_id = v_plano and pessoa_id = v_eu;
    update public.notificacoes set pessoas = array_remove(pessoas, v_eu)
     where origem = 'leitura' and origem_id = v_plano and status = 'agendada';
  end if;
end $$;

-- Roda todo dia de manhã (pg_cron). Pode rodar de novo no mesmo dia sem duplicar.
create or replace function public.agendar_lembrete_leitura(p_dia date default public.hoje_local())
returns int language plpgsql security definer set search_path = public as $$
declare pl public.planos_leitura; v_n int; v_leitura text; v_pessoas uuid[]; v_quando timestamptz := public.instante_local(p_dia, '06:00');
begin
  select * into pl from public.planos_leitura where ativo;
  if pl.id is null or p_dia < pl.inicio then return 0; end if;
  v_n := p_dia - pl.inicio + 1;
  select leitura into v_leitura from public.plano_dias where plano_id = pl.id and dia = v_n;
  if v_leitura is null or public.dia_livre(v_leitura) then return 0; end if;
  if exists (select 1 from public.notificacoes where origem = 'leitura' and origem_id = pl.id and status <> 'cancelada'
               and (coalesce(criada_para, agendada_para) at time zone 'America/Sao_Paulo')::date = p_dia) then
    return 0;
  end if;
  v_pessoas := array(select x.pessoa_id from public.plano_participantes x
                      where x.plano_id = pl.id
                        and not exists (select 1 from public.leituras_feitas f
                                         where f.pessoa_id = x.pessoa_id and f.plano_id = pl.id and f.dia = v_n));
  if cardinality(v_pessoas) = 0 then return 0; end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para, criada_para, criado_por)
  values (case when v_n = 1 then 'Começa hoje o nosso plano de leitura' else 'Leitura de hoje · dia ' || v_n end,
          regexp_replace(v_leitura, '\s*;\s*', ' · ', 'g'), '#/leitura', 'pessoas', v_pessoas, 'leitura', pl.id,
          greatest(v_quando, now()), v_quando, null);
  return cardinality(v_pessoas);
end $$;

-- Plano encerrado ou trocado: o lembrete que ainda não saiu é cancelado
create or replace function public.cancelar_lembrete_leitura()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.notificacoes set status = 'cancelada' where origem = 'leitura' and origem_id = new.id and status = 'agendada';
  return new;
end $$;
create trigger planos_leitura_encerrado after update of ativo on public.planos_leitura
  for each row when (old.ativo and not new.ativo) execute function public.cancelar_lembrete_leitura();

create or replace function public.leitura_hoje()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); pl public.planos_leitura; v_dia int; v_total int; v_seq int := 0; v_d int; v_feitos int; v_leituras int;
begin
  if v_eu is null then return null; end if;
  select * into pl from public.planos_leitura where ativo;
  if pl.id is null then return null; end if;
  select max(dia), count(*) filter (where not public.dia_livre(leitura)) into v_total, v_leituras from public.plano_dias where plano_id = pl.id;
  v_dia := public.dia_do_plano(pl);
  select count(*) into v_feitos from public.leituras_feitas f join public.plano_dias pd on pd.plano_id = f.plano_id and pd.dia = f.dia
   where f.pessoa_id = v_eu and f.plano_id = pl.id and not public.dia_livre(pd.leitura);
  if v_dia is not null then
    -- Sequência: dias seguidos lidos até hoje (ou até ontem, se hoje ainda não leu); dias livres não quebram
    v_d := least(v_dia, v_total);
    if not public.dia_livre((select leitura from public.plano_dias where plano_id = pl.id and dia = v_d))
       and not exists (select 1 from public.leituras_feitas where pessoa_id = v_eu and plano_id = pl.id and dia = v_d) then
      v_d := v_d - 1;
    end if;
    while v_d >= 1 loop
      if not public.dia_livre((select leitura from public.plano_dias where plano_id = pl.id and dia = v_d)) then
        exit when not exists (select 1 from public.leituras_feitas where pessoa_id = v_eu and plano_id = pl.id and dia = v_d);
        v_seq := v_seq + 1;
      end if;
      v_d := v_d - 1;
    end loop;
  end if;
  return jsonb_build_object('plano', jsonb_build_object('id', pl.id, 'nome', pl.nome, 'descricao', pl.descricao, 'inicio', pl.inicio),
    'participa', exists (select 1 from public.plano_participantes where pessoa_id = v_eu and plano_id = pl.id),
    'participantes', (select count(*) from public.plano_participantes x join public.pessoas p on p.id = x.pessoa_id and p.ativo where x.plano_id = pl.id),
    'lembrete', coalesce((select (categorias ->> 'leitura')::boolean from public.preferencias_notificacao where pessoa_id = v_eu), true),
    'dia', v_dia, 'total', v_total, 'leituras', v_leituras, 'feitos', v_feitos, 'sequencia', v_seq,
    'leitura', (select leitura from public.plano_dias where plano_id = pl.id and dia = v_dia),
    'livre', public.dia_livre((select leitura from public.plano_dias where plano_id = pl.id and dia = v_dia)),
    'li', exists (select 1 from public.leituras_feitas where pessoa_id = v_eu and plano_id = pl.id and dia = v_dia),
    'atrasadas', case when v_dia is null then 0 else (select count(*) from public.plano_dias pd where pd.plano_id = pl.id and pd.dia < v_dia
       and not public.dia_livre(pd.leitura)
       and not exists (select 1 from public.leituras_feitas f where f.pessoa_id = v_eu and f.plano_id = pl.id and f.dia = pd.dia)) end);
end $$;

create or replace function public.marcar_leitura(p_dia int, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); pl public.planos_leitura;
begin
  if v_eu is null then raise exception 'Entre no app.'; end if;
  select * into pl from public.planos_leitura where ativo;
  if pl.id is null or not exists (select 1 from public.plano_dias where plano_id = pl.id and dia = p_dia) then
    raise exception 'Dia do plano não encontrado.';
  end if;
  if exists (select 1 from public.plano_dias where plano_id = pl.id and dia = p_dia and public.dia_livre(leitura)) then
    raise exception 'Dia livre: não precisa marcar.';
  end if;
  if public.dia_do_plano(pl) is null or p_dia > public.dia_do_plano(pl) then
    raise exception 'Este dia do plano ainda não chegou.';
  end if;
  if p_sim then
    insert into public.leituras_feitas (pessoa_id, plano_id, dia) values (v_eu, pl.id, p_dia) on conflict do nothing;
    -- Já leu hoje: sai do lembrete que ainda não foi enviado
    if p_dia = public.dia_do_plano(pl) then
      update public.notificacoes set pessoas = array_remove(pessoas, v_eu)
       where origem = 'leitura' and origem_id = pl.id and status = 'agendada';
    end if;
  else
    delete from public.leituras_feitas where pessoa_id = v_eu and plano_id = pl.id and dia = p_dia;
  end if;
end $$;

-- 05:05 em Caçador (08:05 UTC); o aviso sai às 06:00
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lembrete-leitura', '5 8 * * *', 'select public.agendar_lembrete_leitura()');
  end if;
end $$;

revoke execute on function public.participar_plano_leitura(boolean), public.agendar_lembrete_leitura(date),
  public.cancelar_lembrete_leitura(), public.em_silencio_para(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.participar_plano_leitura(boolean) to authenticated;
