-- =====================================================================
-- Fase 2, Etapa 5 — Devocional, plano de leitura e anotações
--
-- Devocional diário: pastores/ADM e as pessoas que eles autorizarem escrevem e agendam;
-- sai no dia (push às 06:00, categoria 'devocional'). A pessoa escreve a sua reflexão
-- (privada) e pode mandar uma cópia para o mural do seu Grupo da Casa.
-- Plano de leitura da igreja (o ADM cadastra): cada um marca "li hoje" e vê a sequência.
-- Anotações pessoais (privadas) na mensagem de domingo.
-- Bíblia: só o trecho citado pelo autor; as referências abrem no bible.com (NVI/NAA).
-- =====================================================================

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
    when 'trilho' then 'trilho' when 'trilho_pedido' then 'trilho' when 'trilho_apto' then 'trilho'
    when 'curso' then 'cursos'
    when 'devocional' then 'devocional' when 'devocional_autor' then 'devocional'
    else 'outros' end
$$;
-- ---------------------------------------------------------------------
-- Bíblia: leitor externo (bible.com). NVI e NAA têm direitos autorais: o app só
-- guarda o trecho curto citado pelo autor e abre a passagem no leitor.
-- ---------------------------------------------------------------------
insert into public.configuracoes (chave, valor, descricao, publico) values
  ('biblia', '{"url": "https://www.bible.com/bible", "versoes": {"NVI": 129, "NAA": 1840}, "padrao": "NVI"}',
   'Leitor da Bíblia: endereço e IDs das versões no bible.com (NVI e NAA)', true)
on conflict (chave) do nothing;

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('devocional', 'publicar',  '{pastor,adm}', '{autor_devocional}', 'Escrever e agendar o devocional diário'),
  ('devocional', 'autorizar', '{pastor,adm}', '{}', 'Autorizar quem escreve o devocional'),
  ('leitura',    'gerir',     '{adm}',        '{}', 'Cadastrar o plano de leitura bíblica da igreja')
on conflict (recurso, acao) do nothing;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.devocionais (
  id              uuid primary key default gen_random_uuid(),
  data            date not null unique,
  titulo          text not null check (length(trim(titulo)) between 1 and 120),
  versiculo_ref   text check (versiculo_ref is null or length(versiculo_ref) <= 60),
  versiculo_texto text check (versiculo_texto is null or length(versiculo_texto) <= 600),
  versao          text not null default 'NVI' check (versao in ('NVI', 'NAA')),
  texto           text not null check (length(trim(texto)) between 1 and 6000),
  pergunta        text check (pergunta is null or length(pergunta) <= 300),
  oracao          text check (oracao is null or length(oracao) <= 1500),
  autor_id        uuid references public.pessoas (id) on delete set null default public.eu(),
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);
create trigger devocionais_atualizado before update on public.devocionais
  for each row execute function public.tocar_atualizado_em();
create trigger auditar_devocionais after insert or update or delete on public.devocionais
  for each row execute function public.auditar_alteracao();

-- Reflexão pessoal (privada; pode virar um post no mural do GC)
create table public.devocional_reflexoes (
  pessoa_id      uuid not null references public.pessoas (id) on delete cascade,
  devocional_id  uuid not null references public.devocionais (id) on delete cascade,
  texto          text not null check (length(trim(texto)) between 1 and 4000),
  post_id        uuid references public.posts (id) on delete set null,
  atualizado_em  timestamptz not null default now(),
  primary key (pessoa_id, devocional_id)
);

-- Plano de leitura da igreja (um ativo por vez)
create table public.planos_leitura (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null check (length(trim(nome)) between 1 and 80),
  descricao  text check (descricao is null or length(descricao) <= 500),
  inicio     date not null,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);
create unique index planos_leitura_um_ativo on public.planos_leitura (ativo) where ativo;

create table public.plano_dias (
  plano_id  uuid not null references public.planos_leitura (id) on delete cascade,
  dia       int not null check (dia between 1 and 1000),
  leitura   text not null check (length(trim(leitura)) between 1 and 200),
  primary key (plano_id, dia)
);

create table public.leituras_feitas (
  pessoa_id  uuid not null references public.pessoas (id) on delete cascade,
  plano_id   uuid not null references public.planos_leitura (id) on delete cascade,
  dia        int not null,
  feito_em   timestamptz not null default now(),
  primary key (pessoa_id, plano_id, dia)
);

-- Anotações pessoais na mensagem de domingo (privadas)
create table public.anotacoes_ministracao (
  pessoa_id       uuid not null references public.pessoas (id) on delete cascade,
  ministracao_id  uuid not null references public.ministracoes (id) on delete cascade,
  texto           text not null check (length(trim(texto)) between 1 and 10000),
  atualizado_em   timestamptz not null default now(),
  primary key (pessoa_id, ministracao_id)
);

alter table public.devocionais enable row level security;
alter table public.devocional_reflexoes enable row level security;
alter table public.planos_leitura enable row level security;
alter table public.plano_dias enable row level security;
alter table public.leituras_feitas enable row level security;
alter table public.anotacoes_ministracao enable row level security;

-- ---------------------------------------------------------------------
-- Notificação do devocional: às 06:00 do dia, para quem quiser (categoria 'devocional')
-- ---------------------------------------------------------------------
create or replace function public.avisar_devocional()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_quando timestamptz; v_corpo text;
begin
  if tg_op = 'DELETE' then
    update public.notificacoes set status = 'cancelada'
     where origem = 'devocional' and origem_id = old.id and status = 'agendada';
    return old;
  end if;
  v_quando := public.instante_local(new.data, time '06:00');
  v_corpo := coalesce(new.versiculo_ref || ' · ', '') || 'O devocional de hoje já está no app.';
  update public.notificacoes set titulo = 'Devocional: ' || new.titulo, corpo = v_corpo, agendada_para = v_quando
   where origem = 'devocional' and origem_id = new.id and status = 'agendada';
  if not found and not exists (select 1 from public.notificacoes where origem = 'devocional' and origem_id = new.id)
     and new.data >= public.hoje_local() then
    insert into public.notificacoes (titulo, corpo, url, publico, agendada_para, origem, origem_id)
    values ('Devocional: ' || new.titulo, v_corpo, '#/devocional', 'todos', greatest(v_quando, now()), 'devocional', new.id);
  end if;
  return new;
end $$;
create trigger avisar_devocional after insert or update or delete on public.devocionais
  for each row execute function public.avisar_devocional();

-- ---------------------------------------------------------------------
-- Devocional
-- ---------------------------------------------------------------------
create or replace function public.devocional_json(d public.devocionais)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', d.id, 'data', d.data, 'titulo', d.titulo, 'versiculo_ref', d.versiculo_ref,
    'versiculo_texto', d.versiculo_texto, 'versao', d.versao, 'texto', d.texto, 'pergunta', d.pergunta, 'oracao', d.oracao,
    'autor', (select nome from public.pessoas where id = d.autor_id))
$$;

-- O devocional de um dia (padrão: hoje). Dias futuros só para quem escreve.
create or replace function public.devocional_do_dia(p_data date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_eu uuid := public.eu(); v_hoje date := public.hoje_local(); v_data date := coalesce(p_data, public.hoje_local());
  d public.devocionais; v_gc uuid; r public.devocional_reflexoes;
begin
  if v_eu is null then raise exception 'Entre no app para ver o devocional.'; end if;
  select * into d from public.devocionais
   where data = v_data and (data <= v_hoje or public.tem_permissao('devocional', 'publicar'));
  if d.id is not null then
    select * into r from public.devocional_reflexoes where pessoa_id = v_eu and devocional_id = d.id;
  end if;
  v_gc := public.gc_da_pessoa(v_eu);
  return jsonb_build_object(
    'data', v_data,
    'devocional', case when d.id is null then null else public.devocional_json(d) end,
    'reflexao', case when r.devocional_id is null then null
                     else jsonb_build_object('texto', r.texto, 'compartilhada', r.post_id is not null, 'post_id', r.post_id) end,
    'pode_compartilhar', v_gc is not null and public.pode_postar(v_gc),
    'anterior', (select max(data) from public.devocionais where data < v_data),
    'proximo', (select min(data) from public.devocionais where data > v_data
                  and (data <= v_hoje or public.tem_permissao('devocional', 'publicar'))),
    'escreve', public.tem_permissao('devocional', 'publicar'));
end $$;

-- Os devocionais publicados (mais recentes primeiro)
create or replace function public.devocionais_lista()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'data', d.data, 'titulo', d.titulo, 'versiculo_ref', d.versiculo_ref,
           'refleti', exists (select 1 from public.devocional_reflexoes r where r.devocional_id = d.id and r.pessoa_id = public.eu()))
         order by d.data desc), '[]')
  from (select * from public.devocionais where data <= public.hoje_local() and public.eu() is not null
        order by data desc limit 60) d
$$;

create or replace function public.salvar_reflexao(p_devocional uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app.'; end if;
  if not exists (select 1 from public.devocionais where id = p_devocional and data <= public.hoje_local()) then
    raise exception 'Devocional não encontrado.';
  end if;
  if length(trim(coalesce(p_texto, ''))) = 0 then
    delete from public.devocional_reflexoes where pessoa_id = v_eu and devocional_id = p_devocional;
    return;
  end if;
  insert into public.devocional_reflexoes (pessoa_id, devocional_id, texto) values (v_eu, p_devocional, trim(p_texto))
  on conflict (pessoa_id, devocional_id) do update set texto = excluded.texto, atualizado_em = now();
end $$;

-- Manda uma cópia da reflexão para o mural do GC da pessoa
create or replace function public.compartilhar_reflexao(p_devocional uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu(); v_gc uuid; r public.devocional_reflexoes; d public.devocionais; v_post uuid;
begin
  select * into r from public.devocional_reflexoes where pessoa_id = v_eu and devocional_id = p_devocional;
  if r.devocional_id is null then raise exception 'Escreva a sua reflexão antes de compartilhar.'; end if;
  if r.post_id is not null and exists (select 1 from public.posts where id = r.post_id) then
    raise exception 'Esta reflexão já foi compartilhada no GC.';
  end if;
  v_gc := public.gc_da_pessoa(v_eu);
  if v_gc is null or not public.pode_postar(v_gc) then
    raise exception 'Você precisa fazer parte de um Grupo da Casa para compartilhar.';
  end if;
  select * into d from public.devocionais where id = p_devocional;
  insert into public.posts (grupo_id, texto)
  values (v_gc, left('📖 Devocional de ' || to_char(d.data, 'DD/MM') || ': ' || d.titulo
                     || coalesce(' (' || d.versiculo_ref || ')', '') || E'\n\n' || r.texto, 2000))
  returning id into v_post;
  update public.devocional_reflexoes set post_id = v_post where pessoa_id = v_eu and devocional_id = p_devocional;
  return v_post;
end $$;

-- ---------------------------------------------------------------------
-- Gestão do devocional (pastores, ADM e autores autorizados)
-- ---------------------------------------------------------------------
create or replace function public.devocional_gestao()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tem_permissao('devocional', 'publicar') then raise exception 'Só quem escreve o devocional.'; end if;
  return jsonb_build_object(
    'devocionais', coalesce((select jsonb_agg(public.devocional_json(d) || jsonb_build_object(
        'meu', d.autor_id = public.eu(),
        'reflexoes', (select count(*) from public.devocional_reflexoes r where r.devocional_id = d.id)) order by d.data desc)
      from public.devocionais d where d.data >= public.hoje_local() - 30), '[]'),
    'pastor', public.tem_permissao('devocional', 'autorizar'),
    'autores', case when public.tem_permissao('devocional', 'autorizar') then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.nome)
        from public.pessoas p where exists (select 1 from public.funcoes f where f.pessoa_id = p.id and f.funcao = 'autor_devocional'
          and f.grupo_id is null and f.inicio <= current_date and (f.fim is null or f.fim >= current_date))), '[]') end,
    'candidatos', case when public.tem_permissao('devocional', 'autorizar') then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.nome)
        from public.pessoas p where p.ativo and p.auth_user_id is not null and p.papel in ('membro', 'lider')), '[]') end,
    'gere_plano', public.tem_permissao('leitura', 'gerir'));
end $$;

create or replace function public.salvar_devocional(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_atual public.devocionais; v_data date;
  t text := nullif(trim(p_dados ->> 'titulo'), '');
begin
  if not public.tem_permissao('devocional', 'publicar') then raise exception 'Só quem escreve o devocional.'; end if;
  if p_id is not null then
    select * into v_atual from public.devocionais where id = p_id;
    if v_atual.id is null then raise exception 'Devocional não encontrado.'; end if;
    if v_atual.autor_id is distinct from public.eu() and not public.tem_permissao('devocional', 'autorizar') then
      raise exception 'Só quem escreveu (ou um pastor) pode mudar este devocional.';
    end if;
  end if;
  v_data := nullif(p_dados ->> 'data', '')::date;
  if v_data is null then raise exception 'Escolha o dia do devocional.'; end if;
  if t is null then raise exception 'Dê um título ao devocional.'; end if;
  if length(trim(coalesce(p_dados ->> 'texto', ''))) = 0 then raise exception 'Escreva o texto do devocional.'; end if;
  if exists (select 1 from public.devocionais where data = v_data and id is distinct from p_id) then
    raise exception 'Já existe um devocional para %.', to_char(v_data, 'DD/MM/YYYY');
  end if;
  if p_id is null then
    insert into public.devocionais (data, titulo, versiculo_ref, versiculo_texto, versao, texto, pergunta, oracao)
    values (v_data, t, nullif(trim(p_dados ->> 'versiculo_ref'), ''), nullif(trim(p_dados ->> 'versiculo_texto'), ''),
            coalesce(nullif(p_dados ->> 'versao', ''), 'NVI'), trim(p_dados ->> 'texto'),
            nullif(trim(p_dados ->> 'pergunta'), ''), nullif(trim(p_dados ->> 'oracao'), ''))
    returning id into v_id;
  else
    update public.devocionais set data = v_data, titulo = t,
      versiculo_ref = nullif(trim(p_dados ->> 'versiculo_ref'), ''), versiculo_texto = nullif(trim(p_dados ->> 'versiculo_texto'), ''),
      versao = coalesce(nullif(p_dados ->> 'versao', ''), 'NVI'), texto = trim(p_dados ->> 'texto'),
      pergunta = nullif(trim(p_dados ->> 'pergunta'), ''), oracao = nullif(trim(p_dados ->> 'oracao'), '')
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.apagar_devocional(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.devocionais;
begin
  select * into v from public.devocionais where id = p_id;
  if v.id is null then raise exception 'Devocional não encontrado.'; end if;
  if not (public.tem_permissao('devocional', 'autorizar')
          or (public.tem_permissao('devocional', 'publicar') and v.autor_id = public.eu())) then
    raise exception 'Só quem escreveu (ou um pastor) pode apagar este devocional.';
  end if;
  delete from public.devocionais where id = p_id;
end $$;

-- Pastores autorizam (ou tiram) quem escreve o devocional
create or replace function public.autorizar_autor_devocional(p_pessoa uuid, p_sim boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('devocional', 'autorizar') then raise exception 'Só pastores autorizam quem escreve o devocional.'; end if;
  if p_sim then
    if not exists (select 1 from public.pessoas where id = p_pessoa and ativo and auth_user_id is not null) then
      raise exception 'Pessoa não encontrada.';
    end if;
    if not exists (select 1 from public.funcoes where pessoa_id = p_pessoa and funcao = 'autor_devocional' and grupo_id is null
                     and (fim is null or fim >= current_date)) then
      insert into public.funcoes (pessoa_id, funcao) values (p_pessoa, 'autor_devocional');
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
      values ('Você pode escrever o devocional', 'Agora você escreve e agenda devocionais em Mais → Devocional.',
              '#/gestao/devocional', 'pessoas', array[p_pessoa], 'devocional_autor', p_pessoa);
    end if;
  else
    delete from public.funcoes where pessoa_id = p_pessoa and funcao = 'autor_devocional' and grupo_id is null;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Plano de leitura
-- ---------------------------------------------------------------------
create or replace function public.dia_do_plano(pl public.planos_leitura)
returns int language sql stable set search_path = public as $$
  select case when public.hoje_local() < pl.inicio then null
              else least(public.hoje_local() - pl.inicio + 1, (select max(dia) from public.plano_dias where plano_id = pl.id) + 1) end
$$;

-- "Dia livre" (planos com menos capítulos que dias): não precisa marcar e não quebra a sequência
create or replace function public.dia_livre(p_leitura text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p_leitura ilike 'dia livre%', false)
$$;

-- Hoje no plano: a leitura, se já leu, a sequência de dias e o que ficou para trás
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
    'dia', v_dia, 'total', v_total, 'leituras', v_leituras, 'feitos', v_feitos, 'sequencia', v_seq,
    'leitura', (select leitura from public.plano_dias where plano_id = pl.id and dia = v_dia),
    'livre', public.dia_livre((select leitura from public.plano_dias where plano_id = pl.id and dia = v_dia)),
    'li', exists (select 1 from public.leituras_feitas where pessoa_id = v_eu and plano_id = pl.id and dia = v_dia),
    'atrasadas', case when v_dia is null then 0 else (select count(*) from public.plano_dias pd where pd.plano_id = pl.id and pd.dia < v_dia
       and not public.dia_livre(pd.leitura)
       and not exists (select 1 from public.leituras_feitas f where f.pessoa_id = v_eu and f.plano_id = pl.id and f.dia = pd.dia)) end);
end $$;

-- O plano inteiro, com o que a pessoa já leu
create or replace function public.plano_leitura()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu(); pl public.planos_leitura;
begin
  if v_eu is null then raise exception 'Entre no app.'; end if;
  select * into pl from public.planos_leitura where ativo;
  if pl.id is null then return null; end if;
  return jsonb_build_object('plano', jsonb_build_object('id', pl.id, 'nome', pl.nome, 'descricao', pl.descricao, 'inicio', pl.inicio),
    'dia', public.dia_do_plano(pl),
    'dias', coalesce((select jsonb_agg(jsonb_build_object('dia', pd.dia, 'leitura', pd.leitura, 'livre', public.dia_livre(pd.leitura),
        'li', exists (select 1 from public.leituras_feitas f where f.pessoa_id = v_eu and f.plano_id = pl.id and f.dia = pd.dia))
      order by pd.dia) from public.plano_dias pd where pd.plano_id = pl.id), '[]'));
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
  else
    delete from public.leituras_feitas where pessoa_id = v_eu and plano_id = pl.id and dia = p_dia;
  end if;
end $$;

-- ADM: cria ou troca o plano da igreja. dias = lista de leituras (uma por dia).
create or replace function public.salvar_plano_leitura(p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_dias jsonb := coalesce(p_dados -> 'dias', '[]'); v_inicio date; v_nome text := nullif(trim(p_dados ->> 'nome'), '');
begin
  if not public.tem_permissao('leitura', 'gerir') then raise exception 'Só o ADM cadastra o plano de leitura.'; end if;
  v_inicio := nullif(p_dados ->> 'inicio', '')::date;
  if v_nome is null then raise exception 'Dê um nome ao plano.'; end if;
  if v_inicio is null then raise exception 'Escolha o dia em que o plano começa.'; end if;
  if jsonb_typeof(v_dias) <> 'array' or jsonb_array_length(v_dias) = 0 then raise exception 'O plano precisa de pelo menos um dia de leitura.'; end if;
  if jsonb_array_length(v_dias) > 1000 then raise exception 'O plano pode ter no máximo 1000 dias.'; end if;
  if exists (select 1 from jsonb_array_elements_text(v_dias) x where length(trim(x)) = 0 or length(x) > 200) then
    raise exception 'Cada dia precisa de uma leitura (até 200 letras).';
  end if;
  select id into v_id from public.planos_leitura where ativo and id = nullif(p_dados ->> 'id', '')::uuid;
  if v_id is null then
    update public.planos_leitura set ativo = false where ativo;
    insert into public.planos_leitura (nome, descricao, inicio) values (v_nome, nullif(trim(p_dados ->> 'descricao'), ''), v_inicio)
    returning id into v_id;
  else
    update public.planos_leitura set nome = v_nome, descricao = nullif(trim(p_dados ->> 'descricao'), ''), inicio = v_inicio where id = v_id;
    delete from public.plano_dias where plano_id = v_id;
  end if;
  insert into public.plano_dias (plano_id, dia, leitura)
  select v_id, x.n, trim(x.t) from jsonb_array_elements_text(v_dias) with ordinality as x(t, n);
  delete from public.leituras_feitas where plano_id = v_id and dia > jsonb_array_length(v_dias);
  perform public.registrar_auditoria('salvar_plano_leitura'::text, 'planos_leitura'::text, v_id::text, v_nome::text);
  return v_id;
end $$;

create or replace function public.encerrar_plano_leitura()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('leitura', 'gerir') then raise exception 'Só o ADM cadastra o plano de leitura.'; end if;
  update public.planos_leitura set ativo = false where ativo;
end $$;

-- ---------------------------------------------------------------------
-- Anotações da mensagem e "Minhas anotações"
-- ---------------------------------------------------------------------
create or replace function public.anotacao_ministracao(p_ministracao uuid)
returns text language sql stable security definer set search_path = public as $$
  select texto from public.anotacoes_ministracao where pessoa_id = public.eu() and ministracao_id = p_ministracao
$$;

create or replace function public.salvar_anotacao_ministracao(p_ministracao uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app.'; end if;
  if not exists (select 1 from public.ministracoes where id = p_ministracao and publicar_em <= now()) then
    raise exception 'Mensagem não encontrada.';
  end if;
  if length(trim(coalesce(p_texto, ''))) = 0 then
    delete from public.anotacoes_ministracao where pessoa_id = v_eu and ministracao_id = p_ministracao;
    return;
  end if;
  insert into public.anotacoes_ministracao (pessoa_id, ministracao_id, texto) values (v_eu, p_ministracao, p_texto)
  on conflict (pessoa_id, ministracao_id) do update set texto = excluded.texto, atualizado_em = now();
end $$;

create or replace function public.minhas_anotacoes()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'data', m.data_culto, 'titulo', m.titulo, 'texto_base', m.texto_base,
        'texto', a.texto, 'atualizado_em', a.atualizado_em) order by m.data_culto desc)
      from public.anotacoes_ministracao a join public.ministracoes m on m.id = a.ministracao_id where a.pessoa_id = public.eu()), '[]'),
    'reflexoes', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'data', d.data, 'titulo', d.titulo, 'versiculo_ref', d.versiculo_ref,
        'texto', r.texto, 'compartilhada', r.post_id is not null) order by d.data desc)
      from public.devocional_reflexoes r join public.devocionais d on d.id = r.devocional_id where r.pessoa_id = public.eu()), '[]'))
$$;

-- ---------------------------------------------------------------------
-- Permissões das funções
-- ---------------------------------------------------------------------
revoke execute on function public.avisar_devocional(), public.devocional_json(public.devocionais),
  public.dia_do_plano(public.planos_leitura) from public, anon, authenticated;
revoke execute on function public.devocional_do_dia(date), public.devocionais_lista(), public.salvar_reflexao(uuid, text),
  public.compartilhar_reflexao(uuid), public.devocional_gestao(), public.salvar_devocional(uuid, jsonb), public.apagar_devocional(uuid),
  public.autorizar_autor_devocional(uuid, boolean), public.leitura_hoje(), public.plano_leitura(), public.marcar_leitura(int, boolean),
  public.salvar_plano_leitura(jsonb), public.encerrar_plano_leitura(), public.anotacao_ministracao(uuid),
  public.salvar_anotacao_ministracao(uuid, text), public.minhas_anotacoes() from public, anon;
grant execute on function public.devocional_do_dia(date), public.devocionais_lista(), public.salvar_reflexao(uuid, text),
  public.compartilhar_reflexao(uuid), public.devocional_gestao(), public.salvar_devocional(uuid, jsonb), public.apagar_devocional(uuid),
  public.autorizar_autor_devocional(uuid, boolean), public.leitura_hoje(), public.plano_leitura(), public.marcar_leitura(int, boolean),
  public.salvar_plano_leitura(jsonb), public.encerrar_plano_leitura(), public.anotacao_ministracao(uuid),
  public.salvar_anotacao_ministracao(uuid, text), public.minhas_anotacoes() to authenticated;
