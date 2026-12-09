-- =====================================================================
-- Fase 2, Etapa 2 — Funil do Raízes
--
-- Novo visitante → Contato feito (meta 48h) → Visitou um GC → Encaminhado ao Discipulado
-- → Curso de Membresia → Membro. Cada visitante tem um responsável do Raízes: quem pegar
-- primeiro ("Eu cuido"); o líder do Raízes pode trocar. Histórico de contatos.
-- Encaminhar a um GC avisa a liderança do GC. O visitante é ligado à conta do app pelo
-- celular, e o funil anda sozinho (entrou num GC, ganhou discipulador, virou Membro).
-- =====================================================================

alter table public.raizes_visitantes
  add column responsavel_id     uuid references public.pessoas (id) on delete set null,
  add column responsavel_em     timestamptz,
  add column pessoa_id          uuid references public.pessoas (id) on delete set null,  -- conta no app
  add column gc_encaminhado_id  uuid references public.grupos (id) on delete set null,
  add column encaminhado_em     timestamptz,
  add column etapa_em           timestamptz;
update public.raizes_visitantes set etapa_em = coalesce(contato_em, criado_em);
alter table public.raizes_visitantes alter column etapa_em set default now();
create index raizes_visitantes_pessoa_idx on public.raizes_visitantes (pessoa_id);
create index raizes_visitantes_gc_idx on public.raizes_visitantes (gc_encaminhado_id);

create table public.raizes_contatos (
  id            uuid primary key default gen_random_uuid(),
  visitante_id  uuid not null references public.raizes_visitantes (id) on delete cascade,
  tipo          text not null check (tipo in ('whatsapp', 'ligacao', 'visita', 'conversa', 'gc', 'etapa', 'outro')),
  anotacao      text check (anotacao is null or length(anotacao) <= 1000),
  por           uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em     timestamptz not null default now()
);
create index raizes_contatos_idx on public.raizes_contatos (visitante_id, criado_em desc);
alter table public.raizes_contatos enable row level security;
revoke all on public.raizes_contatos from anon, authenticated;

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
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------------------
create or replace function public.ordem_etapa_raizes(e text)
returns int language sql immutable set search_path = public as $$
  select coalesce(array_position(array['novo', 'contato', 'visitou_gc', 'discipulado', 'curso_membresia', 'membro'], e), 0)
$$;

create or replace function public.nome_etapa_raizes(e text)
returns text language sql immutable set search_path = public as $$
  select case e when 'novo' then 'Novo' when 'contato' then 'Contato feito' when 'visitou_gc' then 'Visitou um GC'
    when 'discipulado' then 'Encaminhado ao Discipulado' when 'curso_membresia' then 'Curso de Membresia'
    when 'membro' then 'Membro' when 'arquivado' then 'Arquivado' else e end
$$;

-- Quem serve no Raízes (participantes ativos do ministério)
create or replace function public.equipe_raizes()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(gm.pessoa_id), '{}') from public.grupo_membros gm join public.pessoas p on p.id = gm.pessoa_id and p.ativo
  where gm.grupo_id = public.grupo_raizes() and gm.status = 'ativo' and gm.saiu_em is null
$$;

-- Liderança do Raízes (líder/colíder); sem liderança, os pastores
create or replace function public.lideres_raizes()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(
    (select array_agg(distinct f.pessoa_id) from public.funcoes f
      where f.grupo_id = public.grupo_raizes() and f.funcao in ('lider', 'colider')
        and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)),
    (select array_agg(id) from public.pessoas where ativo and papel = 'pastor'), '{}')
$$;

-- Lidera o Raízes ou é pastor: troca responsáveis
create or replace function public.gere_raizes()
returns boolean language sql stable security definer set search_path = public as $$
  select public.lidera_raizes() or public.tem_papel_minimo('pastor')
$$;

create or replace function public.digitos(t text)
returns text language sql immutable set search_path = public as $$
  select nullif(regexp_replace(coalesce(t, ''), '\D', '', 'g'), '')
$$;

-- Avança o funil de quem tem conta, conforme o que já aconteceu (nunca volta)
create or replace function public.atualizar_funil_pessoa(p uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v record;
  v_nova text;
begin
  if p is null then return; end if;
  v_nova := case
    when exists (select 1 from public.pessoas where id = p and public.nivel_papel(papel) >= 2) then 'membro'
    when exists (select 1 from public.discipulados where discipulo_id = p and fim is null) then 'discipulado'
    when public.gc_da_pessoa(p) is not null then 'visitou_gc'
  end;
  if v_nova is null then return; end if;
  for v in select id, etapa from public.raizes_visitantes where pessoa_id = p and etapa <> 'arquivado' loop
    if public.ordem_etapa_raizes(v_nova) > public.ordem_etapa_raizes(v.etapa) then
      update public.raizes_visitantes set etapa = v_nova, etapa_em = now(),
        contato_em = coalesce(contato_em, now())
       where id = v.id;
      insert into public.raizes_contatos (visitante_id, tipo, anotacao, por)
      values (v.id, 'etapa', 'Etapa atualizada sozinha: ' || public.nome_etapa_raizes(v_nova), null);
      update public.notificacoes set status = 'cancelada'
       where origem in ('raizes_lembrete', 'raizes_sem_responsavel') and origem_id = v.id and status = 'agendada';
    end if;
  end loop;
end $$;

-- Liga os visitantes à conta da pessoa pelo celular
create or replace function public.ligar_visitantes(p uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_cel text := (select public.digitos(celular) from public.pessoas where id = p and ativo);
begin
  if v_cel is null or length(v_cel) < 10 then return; end if;
  update public.raizes_visitantes set pessoa_id = p
   where pessoa_id is null and public.digitos(celular) = v_cel and etapa <> 'arquivado';
  perform public.atualizar_funil_pessoa(p);
end $$;

-- ---------------------------------------------------------------------
-- Gatilhos: ligar pela conta e andar o funil sozinho
-- ---------------------------------------------------------------------
create or replace function public.funil_pessoa_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.celular is distinct from old.celular then
    perform public.ligar_visitantes(new.id);
  elsif new.papel is distinct from old.papel then
    perform public.atualizar_funil_pessoa(new.id);
  end if;
  return null;
end $$;
create trigger pessoas_funil_raizes after insert or update of celular, papel on public.pessoas
  for each row execute function public.funil_pessoa_trg();

create or replace function public.funil_grupo_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ativo' and new.saiu_em is null then perform public.atualizar_funil_pessoa(new.pessoa_id); end if;
  return null;
end $$;
create trigger grupo_membros_funil_raizes after insert or update of status on public.grupo_membros
  for each row execute function public.funil_grupo_trg();

create or replace function public.funil_discipulado_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.atualizar_funil_pessoa(new.discipulo_id);
  return null;
end $$;
create trigger discipulados_funil_raizes after insert on public.discipulados
  for each row execute function public.funil_discipulado_trg();

-- Visitante novo: liga à conta (se já existir), avisa a equipe e agenda o alerta de "sem responsável"
create or replace function public.visitante_novo_antes_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.pessoa_id is null and length(coalesce(public.digitos(new.celular), '')) >= 10 then
    new.pessoa_id := (select id from public.pessoas where ativo and public.digitos(celular) = public.digitos(new.celular)
                       order by criado_em limit 1);
  end if;
  new.etapa_em := coalesce(new.etapa_em, now());
  return new;
end $$;
create trigger raizes_visitantes_ligar before insert on public.raizes_visitantes
  for each row execute function public.visitante_novo_antes_trg();

create or replace function public.visitante_novo_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_onde text := case new.origem when 'cartao' then 'Preencheu o cartão do visitante'
                   when 'gc' then 'Visitou o GC ' || coalesce((select nome from public.grupos where id = new.grupo_id), '')
                   else 'Visitou o culto' end;
  v_equipe uuid[] := array_remove(public.equipe_raizes(), new.registrado_por);
begin
  if cardinality(v_equipe) > 0 then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, criado_por)
    values ('Novo visitante: ' || new.nome, v_onde || '. Toque em "Eu cuido" para fazer o contato.',
            '#/raizes/' || new.id, 'pessoas', v_equipe, 'raizes', new.id, null);
  end if;
  if cardinality(public.lideres_raizes()) > 0 then
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para, criado_por)
  values ('Visitante sem responsável', new.nome || ' chegou há 24 horas e ninguém do Raízes pegou o contato ainda.',
          '#/raizes/' || new.id, 'pessoas', public.lideres_raizes(), 'raizes_sem_responsavel', new.id,
          now() + interval '24 hours', null);
  end if;
  perform public.atualizar_funil_pessoa(new.pessoa_id);
  return null;
end $$;
create trigger raizes_visitantes_novo after insert on public.raizes_visitantes
  for each row execute function public.visitante_novo_trg();

-- Liga os visitantes que já existem
select public.ligar_visitantes(id) from public.pessoas where celular is not null;

-- ---------------------------------------------------------------------
-- Responsável
-- ---------------------------------------------------------------------
create or replace function public.definir_responsavel_visitante(p_id uuid, p_pessoa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.raizes_visitantes;
  v_eu uuid := public.eu();
begin
  if not public.atende_raizes() then
    raise exception 'Só quem serve no Ministério Raízes acompanha visitantes.' using errcode = '42501';
  end if;
  select * into v from public.raizes_visitantes where id = p_id for update;
  if v.id is null then raise exception 'Visitante não encontrado.'; end if;
  if p_pessoa is not distinct from v.responsavel_id then return; end if;
  if p_pessoa = v_eu then
    if v.responsavel_id is not null and not public.gere_raizes() then
      raise exception '% já cuida deste visitante.', (select split_part(nome, ' ', 1) from public.pessoas where id = v.responsavel_id);
    end if;
  elsif p_pessoa is null then
    if v.responsavel_id <> v_eu and not public.gere_raizes() then
      raise exception 'Só o responsável ou a liderança do Raízes tira o responsável.' using errcode = '42501';
    end if;
  else
    if not public.gere_raizes() then
      raise exception 'Só a liderança do Raízes escolhe outra pessoa como responsável.' using errcode = '42501';
    end if;
    if not (p_pessoa = any (public.equipe_raizes())
            or exists (select 1 from public.pessoas where id = p_pessoa and ativo and public.nivel_papel(papel) >= 4)) then
      raise exception 'O responsável precisa servir no Raízes.';
    end if;
  end if;

  update public.raizes_visitantes set responsavel_id = p_pessoa, responsavel_em = case when p_pessoa is null then null else now() end
   where id = v.id;
  update public.notificacoes set status = 'cancelada'
   where origem in ('raizes_lembrete', 'raizes_sem_responsavel') and origem_id = v.id and status = 'agendada';
  if p_pessoa is null then return; end if;
  if p_pessoa <> v_eu then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Visitante para você', 'A liderança do Raízes pediu para você cuidar de ' || v.nome || '.',
            '#/raizes/' || v.id, 'pessoas', array[p_pessoa], 'raizes', v.id);
  end if;
  -- lembrete da meta de 48 horas para o primeiro contato
  if v.etapa = 'novo' then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
    values ('Contato com ' || split_part(v.nome, ' ', 1), 'A meta é falar com quem visitou em até 48 horas. Já conseguiu?',
            '#/raizes/' || v.id, 'pessoas', array[p_pessoa], 'raizes_lembrete', v.id,
            greatest(v.criado_em + interval '36 hours', now() + interval '2 hours'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Contatos, etapas e encaminhamento
-- ---------------------------------------------------------------------
create or replace function public.registrar_contato_visitante(p_id uuid, p_tipo text, p_anotacao text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.raizes_visitantes;
begin
  if not public.atende_raizes() then
    raise exception 'Só quem serve no Ministério Raízes acompanha visitantes.' using errcode = '42501';
  end if;
  if p_tipo not in ('whatsapp', 'ligacao', 'visita', 'conversa', 'outro') then raise exception 'Tipo de contato inválido.'; end if;
  select * into v from public.raizes_visitantes where id = p_id for update;
  if v.id is null then raise exception 'Visitante não encontrado.'; end if;
  insert into public.raizes_contatos (visitante_id, tipo, anotacao) values (v.id, p_tipo, nullif(trim(p_anotacao), ''));
  update public.raizes_visitantes set
    etapa = case when etapa = 'novo' then 'contato' else etapa end,
    etapa_em = case when etapa = 'novo' then now() else etapa_em end,
    contato_em = coalesce(contato_em, now()), contato_por = coalesce(contato_por, public.eu()),
    responsavel_id = coalesce(responsavel_id, public.eu()), responsavel_em = coalesce(responsavel_em, now())
   where id = v.id;
  update public.notificacoes set status = 'cancelada'
   where origem in ('raizes_lembrete', 'raizes_sem_responsavel') and origem_id = v.id and status = 'agendada';
end $$;

-- Mudar a etapa à mão (e as anotações), com registro no histórico
create or replace function public.atualizar_visitante(p_id uuid, p_etapa text default null, p_observacoes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v public.raizes_visitantes;
begin
  if not public.atende_raizes() then
    raise exception 'Só quem serve no Ministério Raízes pode atualizar visitantes.' using errcode = '42501';
  end if;
  if p_etapa is not null and p_etapa not in ('novo', 'contato', 'visitou_gc', 'discipulado', 'curso_membresia', 'membro', 'arquivado') then
    raise exception 'Etapa inválida.';
  end if;
  select * into v from public.raizes_visitantes where id = p_id for update;
  if v.id is null then raise exception 'Visitante não encontrado.'; end if;
  update public.raizes_visitantes set
    etapa = coalesce(p_etapa, etapa),
    etapa_em = case when p_etapa is not null and p_etapa <> v.etapa then now() else etapa_em end,
    observacoes = case when p_observacoes is null then observacoes else nullif(trim(p_observacoes), '') end,
    contato_em = case when p_etapa is not null and p_etapa <> 'novo' and contato_em is null then now()
                      when p_etapa = 'novo' then null else contato_em end,
    contato_por = case when p_etapa is not null and p_etapa <> 'novo' and contato_em is null then public.eu()
                       when p_etapa = 'novo' then null else contato_por end
  where id = p_id;
  if p_etapa is not null and p_etapa <> v.etapa then
    insert into public.raizes_contatos (visitante_id, tipo, anotacao) values (v.id, 'etapa', public.nome_etapa_raizes(p_etapa));
    if p_etapa <> 'novo' then
      update public.notificacoes set status = 'cancelada'
       where origem in ('raizes_lembrete', 'raizes_sem_responsavel') and origem_id = v.id and status = 'agendada';
    end if;
  end if;
end $$;

create or replace function public.encaminhar_visitante_gc(p_id uuid, p_grupo uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.raizes_visitantes;
  g public.grupos;
  v_lideres uuid[];
begin
  if not public.atende_raizes() then
    raise exception 'Só quem serve no Ministério Raízes encaminha visitantes.' using errcode = '42501';
  end if;
  select * into v from public.raizes_visitantes where id = p_id for update;
  if v.id is null then raise exception 'Visitante não encontrado.'; end if;
  select * into g from public.grupos where id = p_grupo and tipo = 'grupo_da_casa' and ativo;
  if g.id is null then raise exception 'Escolha um Grupo da Casa ativo.'; end if;
  if v.gc_encaminhado_id = g.id then return; end if;
  update public.raizes_visitantes set gc_encaminhado_id = g.id, encaminhado_em = now(),
    responsavel_id = coalesce(responsavel_id, public.eu()), responsavel_em = coalesce(responsavel_em, now())
   where id = v.id;
  insert into public.raizes_contatos (visitante_id, tipo, anotacao) values (v.id, 'gc', 'Encaminhado ao GC ' || g.nome);
  select array_agg(distinct f.pessoa_id) into v_lideres from public.funcoes f
   where f.grupo_id = g.id and f.funcao in ('lider', 'colider')
     and f.inicio <= current_date and (f.fim is null or f.fim >= current_date) and f.pessoa_id <> public.eu();
  if cardinality(v_lideres) > 0 then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values ('Visitante para o seu GC', v.nome
              || coalesce(' · ' || v.celular, '')
              || coalesce(' · ' || (select nome from public.bairros where id = v.bairro_id), '')
              || '. O Raízes pediu para você convidar para o GC.',
            '#/gc/' || g.id, 'pessoas', v_lideres, 'raizes_gc', v.id);
  end if;
end $$;

-- A liderança do GC conta se a pessoa encaminhada veio
create or replace function public.visita_gc_encaminhado(p_id uuid, p_veio boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v public.raizes_visitantes;
begin
  select * into v from public.raizes_visitantes where id = p_id for update;
  if v.id is null or v.gc_encaminhado_id is null
     or not (coalesce(public.lidera_grupo(v.gc_encaminhado_id), false) or public.atende_raizes()) then
    raise exception 'Só a liderança do GC para onde a pessoa foi encaminhada responde.' using errcode = '42501';
  end if;
  insert into public.raizes_contatos (visitante_id, tipo, anotacao)
  values (v.id, 'gc', case when p_veio then 'Veio ao GC ' else 'Ainda não veio ao GC ' end
                        || (select nome from public.grupos where id = v.gc_encaminhado_id));
  if p_veio and public.ordem_etapa_raizes(v.etapa) < public.ordem_etapa_raizes('visitou_gc') and v.etapa <> 'arquivado' then
    update public.raizes_visitantes set etapa = 'visitou_gc', etapa_em = now(), contato_em = coalesce(contato_em, now())
     where id = v.id;
    update public.notificacoes set status = 'cancelada'
     where origem in ('raizes_lembrete', 'raizes_sem_responsavel') and origem_id = v.id and status = 'agendada';
  end if;
  if v.responsavel_id is not null and v.responsavel_id <> public.eu() then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
    values (case when p_veio then v.nome || ' foi ao GC' else v.nome || ' ainda não foi ao GC' end,
            'Resposta da liderança do GC ' || (select nome from public.grupos where id = v.gc_encaminhado_id) || '.',
            '#/raizes/' || v.id, 'pessoas', array[v.responsavel_id], 'raizes', v.id);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Telas
-- ---------------------------------------------------------------------
create or replace function public.resumo_visitante(v public.raizes_visitantes)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', v.id, 'nome', v.nome, 'celular', v.celular, 'bairro_id', v.bairro_id, 'bairro', (select nome from public.bairros where id = v.bairro_id),
    'como_conheceu', v.como_conheceu, 'primeira_vez', v.primeira_vez, 'quer_gc', v.quer_gc, 'pedido_oracao', v.pedido_oracao,
    'origem', v.origem, 'gc', (select nome from public.grupos where id = v.grupo_id),
    'culto', (select e.titulo || ' · ' || to_char(e.inicio at time zone 'America/Sao_Paulo', 'DD/MM') from public.eventos e where e.id = v.evento_id),
    'decisao', v.decisao, 'etapa', v.etapa, 'etapa_em', v.etapa_em, 'observacoes', v.observacoes,
    'criado_em', v.criado_em, 'contato_em', v.contato_em,
    'contato_por', (select nome from public.pessoas where id = v.contato_por),
    'registrado_por', (select nome from public.pessoas where id = v.registrado_por),
    'responsavel_id', v.responsavel_id, 'responsavel', (select nome from public.pessoas where id = v.responsavel_id),
    'gc_encaminhado_id', v.gc_encaminhado_id, 'gc_encaminhado', (select nome from public.grupos where id = v.gc_encaminhado_id),
    'encaminhado_em', v.encaminhado_em, 'tem_conta', v.pessoa_id is not null,
    'ultimo_contato', (select max(criado_em) from public.raizes_contatos c where c.visitante_id = v.id and c.tipo not in ('etapa')))
$$;

create or replace function public.raizes_lista()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.atende_raizes() then
    raise exception 'Esta lista é para quem serve no Ministério Raízes.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'eu', public.eu(),
    'gere', public.gere_raizes(),
    'visitantes', coalesce((select jsonb_agg(public.resumo_visitante(v)
                     order by v.etapa = 'arquivado', v.etapa <> 'novo', v.criado_em desc)
                   from public.raizes_visitantes v), '[]'::jsonb),
    'equipe', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.nome)
                from public.pessoas p where p.id = any (public.equipe_raizes())), '[]'::jsonb),
    'gcs', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'bairro_id', g.bairro_id,
                       'bairro', (select nome from public.bairros where id = g.bairro_id), 'dia_semana', g.dia_semana, 'horario', g.horario)
                     order by g.nome)
                from public.grupos g where g.tipo = 'grupo_da_casa' and g.ativo), '[]'::jsonb));
end $$;

create or replace function public.visitante_detalhe(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.raizes_visitantes;
begin
  if not public.atende_raizes() then
    raise exception 'Esta página é para quem serve no Ministério Raízes.' using errcode = '42501';
  end if;
  select * into v from public.raizes_visitantes where id = p_id;
  if v.id is null then raise exception 'Visitante não encontrado.'; end if;
  return public.resumo_visitante(v) || jsonb_build_object(
    'contatos', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'anotacao', c.anotacao, 'criado_em', c.criado_em,
                            'por', (select nome from public.pessoas where id = c.por)) order by c.criado_em desc)
                          from public.raizes_contatos c where c.visitante_id = v.id), '[]'::jsonb),
    'conta', (select jsonb_build_object('nome', p.nome, 'papel', p.papel,
                'gc', (select nome from public.grupos where id = public.gc_da_pessoa(p.id)),
                'discipulador', (select b.nome from public.discipulados d join public.pessoas b on b.id = d.discipulador_id
                                  where d.discipulo_id = p.id and d.fim is null))
              from public.pessoas p where p.id = v.pessoa_id));
end $$;

-- Visitantes que o Raízes encaminhou para este GC (para a liderança do GC)
create or replace function public.encaminhados_gc(p_grupo uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.lidera_grupo(p_grupo), false) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', v.id, 'nome', v.nome, 'celular', v.celular, 'bairro', (select nome from public.bairros where id = v.bairro_id),
      'encaminhado_em', v.encaminhado_em, 'etapa', v.etapa,
      'responsavel', (select nome from public.pessoas where id = v.responsavel_id),
      'resposta', (select c.anotacao from public.raizes_contatos c where c.visitante_id = v.id and c.tipo = 'gc'
                     and c.anotacao not like 'Encaminhado%' order by c.criado_em desc limit 1))
    order by v.encaminhado_em desc)
    from public.raizes_visitantes v
    where v.gc_encaminhado_id = p_grupo and v.etapa not in ('arquivado', 'membro')
      and v.encaminhado_em > now() - interval '90 days'), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.ordem_etapa_raizes(text), public.nome_etapa_raizes(text), public.equipe_raizes(), public.lideres_raizes(),
  public.gere_raizes(), public.digitos(text), public.atualizar_funil_pessoa(uuid), public.ligar_visitantes(uuid),
  public.funil_pessoa_trg(), public.funil_grupo_trg(), public.funil_discipulado_trg(),
  public.visitante_novo_antes_trg(), public.visitante_novo_trg(),
  public.definir_responsavel_visitante(uuid, uuid), public.registrar_contato_visitante(uuid, text, text),
  public.encaminhar_visitante_gc(uuid, uuid), public.visita_gc_encaminhado(uuid, boolean),
  public.resumo_visitante(public.raizes_visitantes), public.visitante_detalhe(uuid), public.encaminhados_gc(uuid)
  from public, anon;
grant execute on function
  public.definir_responsavel_visitante(uuid, uuid), public.registrar_contato_visitante(uuid, text, text),
  public.encaminhar_visitante_gc(uuid, uuid), public.visita_gc_encaminhado(uuid, boolean),
  public.visitante_detalhe(uuid), public.encaminhados_gc(uuid)
  to authenticated;
