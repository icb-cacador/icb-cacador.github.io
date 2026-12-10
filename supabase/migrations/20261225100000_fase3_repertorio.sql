-- =====================================================================
-- Fase 3 · Louvor · Etapa 2: repertório do culto
-- Cada culto tem um repertório (músicas, tom do dia e observação), montado
-- pela liderança do Louvor e por quem está escalado como Ministro(a) de louvor.
-- Rascunho → publicar: a equipe escalada recebe o aviso. O momento "Louvor"
-- do roteiro passa a mostrar o repertório. Cultos antigos, montados só pelo
-- roteiro, continuam valendo (as músicas do roteiro contam como repertório).
-- Também: anotação da equipe em cada música e nota pessoal (só a pessoa vê).
-- =====================================================================

alter table public.escala_funcoes add column monta_repertorio boolean not null default false;
alter table public.musicas add column anotacao_equipe text not null default '' check (length(anotacao_equipe) <= 2000);

create table public.repertorios (
  evento_id      uuid primary key references public.eventos (id) on delete cascade,
  publicado      boolean not null default false,
  publicado_em   timestamptz,
  recado         text not null default '' check (length(recado) <= 1000),
  atualizado_por uuid references public.pessoas (id) on delete set null,
  atualizado_em  timestamptz not null default now()
);

create table public.repertorio_musicas (
  id         uuid primary key default gen_random_uuid(),
  evento_id  uuid not null references public.repertorios (evento_id) on delete cascade,
  musica_id  uuid not null references public.musicas (id) on delete restrict,
  ordem      smallint not null,
  tom        text not null default '' check (length(tom) <= 8),
  observacao text not null default '' check (length(observacao) <= 300),
  unique (evento_id, musica_id)
);
create index repertorio_musicas_musica_idx on public.repertorio_musicas (musica_id);

create table public.musica_notas (
  musica_id     uuid not null references public.musicas (id) on delete cascade,
  pessoa_id     uuid not null references public.pessoas (id) on delete cascade,
  texto         text not null check (length(trim(texto)) between 1 and 1000),
  atualizado_em timestamptz not null default now(),
  primary key (musica_id, pessoa_id)
);

alter table public.repertorios enable row level security;
alter table public.repertorio_musicas enable row level security;
alter table public.musica_notas enable row level security;
revoke all on public.repertorios, public.repertorio_musicas, public.musica_notas from anon, authenticated;

-- Nova função na escala do Louvor: quem ministra o louvor do culto monta o repertório
update public.grupos set atuacoes = array_append(atuacoes, 'Ministro(a)')
 where id = public.grupo_louvor() and not ('Ministro(a)' = any (atuacoes));
insert into public.escala_funcoes (grupo_id, nome, atuacao, quantidade, quando, dias, momentos, define, instrucoes, ordem, monta_repertorio)
select public.grupo_louvor(), 'Ministro(a) de louvor', 'Ministro(a)', 1, 'cultos', '{0,5}', '{louvor}', 'lider',
       'Monte o repertório do culto no app (Mais → Louvor → Próximos cultos) e publique com antecedência para a equipe ensaiar.', -1, true
 where public.grupo_louvor() is not null
on conflict (grupo_id, nome) do update set monta_repertorio = true;

-- ---------------------------------------------------------------------
-- Quem pode o quê
-- ---------------------------------------------------------------------
-- Está escalado (publicado, sem recusar) numa função que monta o repertório deste culto
create or replace function public.ministra_culto(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                  where s.evento_id = p_evento and s.pessoa_id = public.eu() and s.publicada and s.status <> 'recusou'
                    and f.monta_repertorio)
$$;

-- Serve no Louvor com a atuação de quem ministra (pode escrever a anotação da equipe)
create or replace function public.eh_ministro_louvor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.escala_funcoes f join public.grupo_membros gm on gm.grupo_id = f.grupo_id
                  where f.monta_repertorio and f.ativo and f.grupo_id = public.grupo_louvor()
                    and gm.pessoa_id = public.eu() and gm.status = 'ativo' and gm.saiu_em is null
                    and (f.atuacao is null or f.atuacao = any (gm.atuacoes)))
$$;

create or replace function public.edita_repertorio(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.edita_musicas() or public.ministra_culto(p_evento)
$$;

-- Vê o repertório: a equipe do Louvor (inclui a Projeção) e quem está escalado no Louvor deste culto
create or replace function public.ve_repertorio(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.edita_repertorio(p_evento) or public.ve_musicas()
      or exists (select 1 from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                  where s.evento_id = p_evento and s.pessoa_id = public.eu() and s.publicada and s.status <> 'recusou'
                    and f.grupo_id = public.grupo_louvor())
$$;

-- Momento do roteiro que é o louvor (ligado a uma função do Louvor ou com "louvor" no nome)
create or replace function public.item_louvor(p_funcao uuid, p_titulo text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select f.grupo_id = public.grupo_louvor() from public.escala_funcoes f where f.id = p_funcao), false)
      or coalesce(p_titulo, '') ilike '%louvor%'
$$;

-- Quem ministra o louvor também canta ou toca: essa função não conta como conflito no mesmo culto
create or replace function public.conflito_escala(p_pessoa uuid, p_funcao uuid, p_evento uuid, p_data date, p_ignorar uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare f public.escala_funcoes; v text;
begin
  select * into f from public.escala_funcoes where id = p_funcao;
  if p_evento is not null then
    select ef.nome into v from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
     where s.pessoa_id = p_pessoa and s.evento_id = p_evento and s.id is distinct from p_ignorar
       and s.status <> 'recusou' and s.funcao_id <> p_funcao and ef.momentos && f.momentos
       and not f.monta_repertorio and not ef.monta_repertorio limit 1;
    if v is not null then return 'já está em ' || v || ' no mesmo momento do culto'; end if;
    select e2.titulo into v from public.escalas s
      join public.eventos e2 on e2.id = s.evento_id
      join public.eventos e on e.id = p_evento
     where s.pessoa_id = p_pessoa and s.evento_id <> p_evento and s.id is distinct from p_ignorar and s.status <> 'recusou'
       and tstzrange(e.inicio, e.fim) && tstzrange(e2.inicio, e2.fim) limit 1;
    if v is not null then return 'já está escalado(a) em ' || v || ' no mesmo horário'; end if;
  else
    select ef.nome into v from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
     where s.pessoa_id = p_pessoa and s.data = p_data and s.evento_id is null and s.id is distinct from p_ignorar
       and s.status <> 'recusou' and s.funcao_id <> p_funcao limit 1;
    if v is not null then return 'já está em ' || v || ' neste dia'; end if;
  end if;
  return null;
end $$;

-- A escala do mês diz qual função monta o repertório (para a tela não acusar conflito)
create or replace function public.escala_mes(p_grupo uuid, p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_de date := date_trunc('month', p_mes)::date; v_ate date; v_gere boolean := public.gere_escala(p_grupo);
begin
  v_ate := (v_de + interval '1 month')::date - 1;
  if not (v_gere or public.participa_do_grupo(p_grupo) or public.tem_papel_minimo('pastor')) then
    raise exception 'A escala aparece para quem serve no ministério.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'gere', v_gere,
    'pastor', public.tem_papel_minimo('pastor'),
    'funcoes', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'atuacao', f.atuacao,
        'quantidade', f.quantidade, 'quando', f.quando, 'dias', f.dias, 'momentos', f.momentos, 'define', f.define,
        'instrucoes', f.instrucoes, 'posso', public.pode_escalar(f.id), 'monta_repertorio', f.monta_repertorio) order by f.ordem, f.nome)
      from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo), '[]'),
    'vagas', coalesce((select jsonb_agg(jsonb_build_object(
        'funcao_id', v.funcao_id, 'evento_id', v.evento_id, 'data', v.data, 'inicio', v.inicio, 'titulo', v.titulo,
        'pessoas', coalesce((select jsonb_agg(jsonb_build_object('escala_id', s.id, 'pessoa_id', s.pessoa_id, 'nome', p.nome,
              'foto_url', p.foto_url, 'status', s.status, 'motivo', case when v_gere then s.motivo end, 'publicada', s.publicada,
              'troca', (select t.status from public.trocas_escala t where t.escala_id = s.id and t.status in ('aberta', 'aceita'))) order by p.nome)
            from public.escalas s join public.pessoas p on p.id = s.pessoa_id
           where s.funcao_id = v.funcao_id and s.data = v.data and s.evento_id is not distinct from v.evento_id
             and (v_gere or s.publicada)), '[]')) order by v.inicio, (select ordem from public.escala_funcoes where id = v.funcao_id), v.funcao_id)
      from public.vagas_escala(p_grupo, v_de, v_ate) v), '[]'),
    'rascunho', (select count(*) from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                  where v_gere and f.grupo_id = p_grupo and not s.publicada and s.data between v_de and v_ate
                    and public.pode_escalar(f.id)),
    -- quem pode servir em cada função, com quantas vezes já foi escalado no mês e os dias em que não pode
    'pessoas', case when v_gere then coalesce((select jsonb_agg(x order by x ->> 'nome') from (
        select jsonb_build_object('id', p.id, 'nome', p.nome,
          'funcoes', array(select f.id from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo and public.pode_servir(p.id, f.id)),
          'vezes', (select count(*) from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                     where s.pessoa_id = p.id and f.grupo_id = p_grupo and s.data between v_de and v_ate and s.status <> 'recusou'),
          'indisponivel', coalesce((select jsonb_agg(jsonb_build_object('de', i.de, 'ate', i.ate, 'motivo', i.motivo))
              from public.indisponibilidades i where i.pessoa_id = p.id and i.ate >= v_de and i.de <= v_ate), '[]')) x
          from public.pessoas p
         where p.ativo and exists (select 1 from public.escala_funcoes f where f.grupo_id = p_grupo and f.ativo and public.pode_servir(p.id, f.id))
      ) t), '[]') end
  );
end $$;

-- ---------------------------------------------------------------------
-- Músicas de cada culto: o repertório; sem repertório, as músicas do roteiro (como antes)
-- ---------------------------------------------------------------------
create or replace function public.musicas_do_culto(p_evento uuid)
returns table (musica_id uuid, ordem int, tom text, observacao text)
language sql stable security definer set search_path = public as $$
  select rm.musica_id, rm.ordem::int, rm.tom, rm.observacao from public.repertorio_musicas rm where rm.evento_id = p_evento
  union all
  select x.musica_id, (row_number() over (order by i.ordem, x.ordem))::int, x.tom, ''::text
    from public.roteiro_musicas x join public.roteiro_itens i on i.id = x.item_id
   where i.evento_id = p_evento and not exists (select 1 from public.repertorios r where r.evento_id = p_evento)
$$;

-- Tudo o que já foi (ou vai ser) tocado: repertórios publicados + roteiros sem repertório
create or replace function public.musicas_tocadas()
returns table (evento_id uuid, musica_id uuid, tom text)
language sql stable security definer set search_path = public as $$
  select rm.evento_id, rm.musica_id, rm.tom
    from public.repertorio_musicas rm join public.repertorios r on r.evento_id = rm.evento_id where r.publicado
  union all
  select i.evento_id, x.musica_id, x.tom
    from public.roteiro_musicas x join public.roteiro_itens i on i.id = x.item_id
   where not exists (select 1 from public.repertorios r where r.evento_id = i.evento_id)
$$;

-- ---------------------------------------------------------------------
-- Banco de músicas (agora conta os repertórios; anotação da equipe e nota pessoal)
-- ---------------------------------------------------------------------
create or replace function public.musicas_louvor(p_texto text default '', p_marcador text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_texto text := coalesce(trim(p_texto), ''); v_marc text := coalesce(trim(p_marcador), '');
begin
  if not public.ve_musicas() then
    raise exception 'O banco de músicas é da equipe do Louvor.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'posso_editar', public.edita_musicas(),
    'marcadores', coalesce((select jsonb_agg(x order by lower(x)) from (
        select distinct on (lower(t)) t as x from public.musicas, unnest(marcadores) t order by lower(t), t) s), '[]'),
    'musicas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'titulo', m.titulo, 'artista', m.artista, 'tom', m.tom, 'bpm', m.bpm, 'marcadores', m.marcadores,
        'tem_cifra', m.cifra <> '',
        'vezes', (select count(*) from public.musicas_tocadas() t where t.musica_id = m.id),
        'ultima', (select max(e.inicio) from public.musicas_tocadas() t join public.eventos e on e.id = t.evento_id
                    where t.musica_id = m.id and e.inicio <= now())
      ) order by lower(m.titulo))
      from public.musicas m
     where (v_texto = '' or m.titulo ilike '%' || v_texto || '%' or m.artista ilike '%' || v_texto || '%'
            or m.cifra ilike '%' || v_texto || '%')
       and (v_marc = '' or exists (select 1 from unnest(m.marcadores) t where lower(t) = lower(v_marc)))), '[]')
  );
end $$;

create or replace function public.musica(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.ve_musicas() then
    raise exception 'O banco de músicas é da equipe do Louvor.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', m.id, 'titulo', m.titulo, 'artista', m.artista, 'tom', m.tom, 'bpm', m.bpm, 'link', m.link,
    'link_cifra', m.link_cifra, 'marcadores', m.marcadores, 'cifra', m.cifra,
    'atualizado_em', m.atualizado_em, 'atualizado_por', (select nome from public.pessoas where id = m.atualizado_por),
    'posso_editar', public.edita_musicas(),
    'anotacao_equipe', m.anotacao_equipe,
    'posso_anotar', public.edita_musicas() or public.eh_ministro_louvor(),
    'minha_nota', coalesce((select n.texto from public.musica_notas n where n.musica_id = m.id and n.pessoa_id = public.eu()), ''),
    'vezes', (select count(*) from public.musicas_tocadas() t where t.musica_id = m.id),
    'historico', coalesce((select jsonb_agg(h order by h ->> 'inicio' desc) from (
        select jsonb_build_object('evento_id', e.id, 'titulo', e.titulo, 'inicio', e.inicio,
                                  'tom', coalesce(nullif(t.tom, ''), m.tom)) h
          from public.musicas_tocadas() t join public.eventos e on e.id = t.evento_id
         where t.musica_id = m.id order by e.inicio desc limit 6) x), '[]'))
  into r from public.musicas m where m.id = p_id;
  if r is null then raise exception 'Música não encontrada.'; end if;
  return r;
end $$;

-- Quem ministra também cadastra o básico de uma música nova pelo repertório
create or replace function public.salvar_musica(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_marc text[]; v_bpm smallint; v_titulo text := trim(coalesce(p_dados ->> 'titulo', ''));
begin
  if not (public.edita_musicas() or (p_id is null and (public.edita_roteiro() or public.eh_ministro_louvor()))) then
    raise exception 'Só a liderança do Louvor altera o banco de músicas.' using errcode = '42501';
  end if;
  if p_id is null and v_titulo = '' then raise exception 'Escreva o título da música.'; end if;
  if p_dados ? 'marcadores' then
    select coalesce(array_agg(t order by o), '{}') into v_marc from (
      select distinct on (lower(trim(t))) trim(t) t, o
        from jsonb_array_elements_text(p_dados -> 'marcadores') with ordinality as a(t, o)
       where trim(t) <> '' order by lower(trim(t)), o) s;
    if cardinality(v_marc) > 8 then raise exception 'Use até 8 marcadores.'; end if;
    if exists (select 1 from unnest(v_marc) t where length(t) > 30) then raise exception 'Marcador grande demais (até 30 letras).'; end if;
  end if;
  v_bpm := nullif(trim(coalesce(p_dados ->> 'bpm', '')), '')::smallint;

  if p_id is null then
    select id into v_id from public.musicas
     where lower(titulo) = lower(v_titulo) and lower(artista) = lower(coalesce(trim(p_dados ->> 'artista'), ''));
    if v_id is not null then
      if coalesce((p_dados ->> 'novo')::boolean, false) then
        raise exception 'Já existe uma música com esse título e artista.';
      end if;
      return v_id;
    end if;
    insert into public.musicas (titulo, artista, tom, link, link_cifra, bpm, marcadores, cifra, atualizado_por)
    values (v_titulo, coalesce(trim(p_dados ->> 'artista'), ''), coalesce(trim(p_dados ->> 'tom'), ''),
            coalesce(trim(p_dados ->> 'link'), ''),
            case when public.edita_musicas() then coalesce(trim(p_dados ->> 'link_cifra'), '') else '' end,
            case when public.edita_musicas() then v_bpm end,
            case when public.edita_musicas() then coalesce(v_marc, '{}') else '{}' end,
            case when public.edita_musicas() then coalesce(rtrim(p_dados ->> 'cifra'), '') else '' end,
            public.eu())
    returning id into v_id;
    return v_id;
  end if;

  if not exists (select 1 from public.musicas where id = p_id) then raise exception 'Música não encontrada.'; end if;
  begin
    update public.musicas set
      titulo = coalesce(nullif(v_titulo, ''), titulo),
      artista = coalesce(trim(p_dados ->> 'artista'), artista),
      tom = coalesce(trim(p_dados ->> 'tom'), tom),
      link = coalesce(trim(p_dados ->> 'link'), link),
      link_cifra = coalesce(trim(p_dados ->> 'link_cifra'), link_cifra),
      bpm = case when p_dados ? 'bpm' then v_bpm else bpm end,
      marcadores = coalesce(v_marc, marcadores),
      cifra = coalesce(rtrim(p_dados ->> 'cifra'), cifra),
      atualizado_por = public.eu(), atualizado_em = now()
     where id = p_id;
  exception when unique_violation then
    raise exception 'Já existe uma música com esse título e artista.';
  end;
  return p_id;
end $$;

create or replace function public.apagar_musica(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.edita_musicas() then
    raise exception 'Só a liderança do Louvor altera o banco de músicas.' using errcode = '42501';
  end if;
  if exists (select 1 from public.roteiro_musicas where musica_id = p_id)
     or exists (select 1 from public.repertorio_musicas where musica_id = p_id) then
    raise exception 'Esta música já entrou no repertório de algum culto e fica guardada no histórico.';
  end if;
  delete from public.musicas where id = p_id;
end $$;

create or replace function public.salvar_anotacao_equipe(p_musica uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.edita_musicas() or public.eh_ministro_louvor()) then
    raise exception 'A anotação da equipe é escrita pela liderança do Louvor e por quem ministra.' using errcode = '42501';
  end if;
  if length(coalesce(p_texto, '')) > 2000 then raise exception 'Anotação grande demais (até 2000 letras).'; end if;
  update public.musicas set anotacao_equipe = trim(coalesce(p_texto, '')) where id = p_musica;
  if not found then raise exception 'Música não encontrada.'; end if;
end $$;

create or replace function public.salvar_nota_pessoal(p_musica uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ve_musicas() then
    raise exception 'O banco de músicas é da equipe do Louvor.' using errcode = '42501';
  end if;
  if length(coalesce(p_texto, '')) > 1000 then raise exception 'Nota grande demais (até 1000 letras).'; end if;
  if trim(coalesce(p_texto, '')) = '' then
    delete from public.musica_notas where musica_id = p_musica and pessoa_id = public.eu();
    return;
  end if;
  if not exists (select 1 from public.musicas where id = p_musica) then raise exception 'Música não encontrada.'; end if;
  insert into public.musica_notas (musica_id, pessoa_id, texto) values (p_musica, public.eu(), trim(p_texto))
  on conflict (musica_id, pessoa_id) do update set texto = excluded.texto, atualizado_em = now();
end $$;

-- ---------------------------------------------------------------------
-- Repertório
-- ---------------------------------------------------------------------
-- Próximos cultos com louvor (para a tela do Louvor)
create or replace function public.cultos_louvor()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_musicas() then
    raise exception 'O repertório aparece para a equipe do Louvor.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(c order by c ->> 'inicio') from (
    select jsonb_build_object(
      'evento_id', e.id, 'titulo', e.titulo, 'inicio', e.inicio,
      'publicado', coalesce(r.publicado, exists (select 1 from public.musicas_do_culto(e.id))),
      'musicas', (select count(*) from public.musicas_do_culto(e.id)),
      'ministro', (select string_agg(p.nome, ', ' order by p.nome) from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                     join public.pessoas p on p.id = s.pessoa_id
                    where s.evento_id = e.id and s.publicada and s.status <> 'recusou' and f.monta_repertorio),
      'minhas_funcoes', (select coalesce(jsonb_agg(f.nome order by f.ordem), '[]') from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                    where s.evento_id = e.id and s.pessoa_id = public.eu() and s.publicada and s.status <> 'recusou'
                      and f.grupo_id = public.grupo_louvor()),
      'posso_editar', public.edita_repertorio(e.id)) c
      from public.eventos e left join public.repertorios r on r.evento_id = e.id
     where e.tipo = 'culto' and not e.cancelado
       and e.inicio >= now() - interval '6 hours' and e.inicio < now() + interval '35 days'
       and (r.evento_id is not null
            or exists (select 1 from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
                        where s.evento_id = e.id and f.grupo_id = public.grupo_louvor())
            or exists (select 1 from public.escala_funcoes f where f.grupo_id = public.grupo_louvor() and f.ativo and f.quando = 'cultos'
                        and extract(dow from e.inicio at time zone 'America/Sao_Paulo')::smallint = any (f.dias)))
     order by e.inicio limit 10) x), '[]');
end $$;

create or replace function public.repertorio(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.repertorios; v_edita boolean; v_pub boolean;
begin
  if not exists (select 1 from public.eventos where id = p_evento) then raise exception 'Culto não encontrado.'; end if;
  if not public.ve_repertorio(p_evento) then
    raise exception 'O repertório aparece para a equipe do Louvor.' using errcode = '42501';
  end if;
  v_edita := public.edita_repertorio(p_evento);
  select * into r from public.repertorios where evento_id = p_evento;
  v_pub := coalesce(r.publicado, exists (select 1 from public.musicas_do_culto(p_evento)));
  return jsonb_build_object(
    'evento', (select jsonb_build_object('id', e.id, 'titulo', e.titulo, 'inicio', e.inicio, 'fim', e.fim, 'cancelado', e.cancelado)
                 from public.eventos e where e.id = p_evento),
    'publicado', v_pub, 'publicado_em', r.publicado_em, 'recado', coalesce(r.recado, ''),
    'atualizado_em', r.atualizado_em, 'atualizado_por', (select nome from public.pessoas where id = r.atualizado_por),
    'posso_editar', v_edita,
    'equipe', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'funcao', f.nome, 'status', s.status, 'eu', s.pessoa_id = public.eu())
                          order by f.ordem, p.nome)
        from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id join public.pessoas p on p.id = s.pessoa_id
       where s.evento_id = p_evento and s.publicada and s.status <> 'recusou' and f.grupo_id = public.grupo_louvor()), '[]'),
    'musicas', case when v_pub or v_edita then coalesce((select jsonb_agg(jsonb_build_object(
        'musica_id', m.id, 'titulo', m.titulo, 'artista', m.artista, 'tom_original', m.tom,
        'tom', coalesce(nullif(c.tom, ''), m.tom), 'observacao', c.observacao, 'bpm', m.bpm, 'link', m.link,
        'cifra', m.cifra, 'anotacao_equipe', m.anotacao_equipe,
        'minha_nota', coalesce((select n.texto from public.musica_notas n where n.musica_id = m.id and n.pessoa_id = public.eu()), '')
      ) order by c.ordem)
      from public.musicas_do_culto(p_evento) c join public.musicas m on m.id = c.musica_id), '[]') else '[]'::jsonb end
  );
end $$;

-- Grava o repertório. p_dados: { recado, musicas: [{musica_id, tom, observacao}], publicar }
-- Publicar avisa quem está escalado no Louvor; mudar depois de publicado avisa de novo (um aviso só, 10 min depois da última mudança).
create or replace function public.salvar_repertorio(p_evento uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_pub boolean; v_antes text; v_depois text; m jsonb; v_ordem int := 0; v_ids uuid[]; v_quando text; v_lista text;
  v_publicar boolean := coalesce((p_dados ->> 'publicar')::boolean, false); v_tom text;
begin
  if not public.edita_repertorio(p_evento) then
    raise exception 'Só a liderança do Louvor e quem ministra neste culto montam o repertório.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.eventos where id = p_evento and tipo = 'culto') then raise exception 'Culto não encontrado.'; end if;
  if jsonb_array_length(coalesce(p_dados -> 'musicas', '[]')) > 20 then raise exception 'Repertório grande demais (até 20 músicas).'; end if;
  if length(coalesce(p_dados ->> 'recado', '')) > 1000 then raise exception 'Recado grande demais (até 1000 letras).'; end if;

  select string_agg(c.musica_id || ':' || c.tom || ':' || c.observacao, ',' order by c.ordem) into v_antes from public.musicas_do_culto(p_evento) c;
  insert into public.repertorios (evento_id, recado, atualizado_por) values (p_evento, trim(coalesce(p_dados ->> 'recado', '')), public.eu())
  on conflict (evento_id) do update set recado = excluded.recado, atualizado_por = excluded.atualizado_por, atualizado_em = now();
  select publicado into v_pub from public.repertorios where evento_id = p_evento;

  delete from public.repertorio_musicas where evento_id = p_evento;
  for m in select * from jsonb_array_elements(coalesce(p_dados -> 'musicas', '[]')) loop
    v_ordem := v_ordem + 1;
    if not exists (select 1 from public.musicas where id = (m ->> 'musica_id')::uuid) then raise exception 'Música não encontrada.'; end if;
    v_tom := trim(coalesce(m ->> 'tom', ''));
    if length(v_tom) > 8 then raise exception 'Tom grande demais.'; end if;
    if length(coalesce(m ->> 'observacao', '')) > 300 then raise exception 'Observação grande demais (até 300 letras).'; end if;
    begin
      insert into public.repertorio_musicas (evento_id, musica_id, ordem, tom, observacao)
      values (p_evento, (m ->> 'musica_id')::uuid, v_ordem, v_tom, trim(coalesce(m ->> 'observacao', '')));
    exception when unique_violation then
      raise exception 'A música "%" está repetida no repertório.', (select titulo from public.musicas where id = (m ->> 'musica_id')::uuid);
    end;
  end loop;
  select string_agg(c.musica_id || ':' || c.tom || ':' || c.observacao, ',' order by c.ordem) into v_depois from public.musicas_do_culto(p_evento) c;

  if v_publicar and not v_pub then
    if v_ordem = 0 then raise exception 'Coloque pelo menos uma música antes de publicar.'; end if;
    update public.repertorios set publicado = true, publicado_em = now() where evento_id = p_evento;
  end if;

  -- Avisos para quem está escalado no Louvor (menos quem salvou)
  if (v_publicar and not v_pub) or (v_pub and v_antes is distinct from v_depois) then
    select array_agg(distinct s.pessoa_id) into v_ids
      from public.escalas s join public.escala_funcoes f on f.id = s.funcao_id
     where s.evento_id = p_evento and s.publicada and s.status <> 'recusou' and f.grupo_id = public.grupo_louvor()
       and s.pessoa_id <> public.eu();
    select public.quando_escala(e.id, (e.inicio at time zone 'America/Sao_Paulo')::date) into v_quando from public.eventos e where e.id = p_evento;
    select string_agg(m2.titulo || coalesce(' (' || nullif(coalesce(nullif(rm.tom, ''), m2.tom), '') || ')', ''), E'\n' order by rm.ordem)
      into v_lista from public.repertorio_musicas rm join public.musicas m2 on m2.id = rm.musica_id where rm.evento_id = p_evento;
    if cardinality(v_ids) > 0 then
      if v_publicar and not v_pub then
        -- Se havia um aviso de mudança na fila, ele sai
        update public.notificacoes set status = 'cancelada' where origem = 'repertorio' and origem_id = p_evento and status = 'agendada';
        insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
        values ('Repertório publicado', v_quando || E'\n' || coalesce(v_lista, ''), '#/louvor/culto/' || p_evento, 'pessoas', v_ids,
                'repertorio', p_evento);
      else
        update public.notificacoes set corpo = v_quando || E'\n' || coalesce(v_lista, ''), pessoas = v_ids,
               agendada_para = now() + interval '10 minutes'
         where origem = 'repertorio' and origem_id = p_evento and status = 'agendada' and titulo = 'Repertório alterado';
        if not found then
          insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
          values ('Repertório alterado', v_quando || E'\n' || coalesce(v_lista, ''), '#/louvor/culto/' || p_evento, 'pessoas', v_ids,
                  'repertorio', p_evento, now() + interval '10 minutes');
        end if;
      end if;
    end if;
  end if;
  return jsonb_build_object('publicado', v_pub or v_publicar);
end $$;

-- ---------------------------------------------------------------------
-- Roteiro: o momento do louvor mostra o repertório
-- ---------------------------------------------------------------------
create or replace function public.roteiro(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_rep boolean; v_mostra boolean;
begin
  if not public.ve_roteiro(p_evento) then
    raise exception 'O roteiro aparece para quem está escalado no culto e para a liderança.' using errcode = '42501';
  end if;
  select true, publicado or public.edita_repertorio(p_evento) into v_rep, v_mostra from public.repertorios where evento_id = p_evento;
  v_rep := coalesce(v_rep, false);
  return jsonb_build_object(
    'posso_editar', public.edita_roteiro(),
    'escala', public.escala_do_culto(p_evento),
    've_repertorio', public.ve_repertorio(p_evento),
    'repertorio', jsonb_build_object('existe', v_rep, 'publicado', coalesce((select publicado from public.repertorios where evento_id = p_evento), false)),
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'titulo', i.titulo, 'duracao_min', i.duracao_min, 'observacao', i.observacao,
        'funcao_id', i.funcao_id, 'funcao', f.nome, 'responsavel_texto', i.responsavel_texto,
        'louvor', public.item_louvor(i.funcao_id, i.titulo),
        'responsaveis', coalesce((select jsonb_agg(p.nome order by p.nome) from public.escalas s join public.pessoas p on p.id = s.pessoa_id
            where s.funcao_id = i.funcao_id and s.evento_id = p_evento and s.publicada and s.status <> 'recusou'), '[]'),
        'musicas', case
          when v_rep and public.item_louvor(i.funcao_id, i.titulo) then
            case when v_mostra then coalesce((select jsonb_agg(jsonb_build_object('musica_id', m.id, 'titulo', m.titulo, 'artista', m.artista,
                  'tom', coalesce(nullif(rm.tom, ''), m.tom), 'link', m.link) order by rm.ordem)
                from public.repertorio_musicas rm join public.musicas m on m.id = rm.musica_id where rm.evento_id = p_evento), '[]')
            else '[]'::jsonb end
          else coalesce((select jsonb_agg(jsonb_build_object('musica_id', m.id, 'titulo', m.titulo, 'artista', m.artista,
              'tom', coalesce(nullif(rm.tom, ''), m.tom), 'link', m.link) order by rm.ordem)
            from public.roteiro_musicas rm join public.musicas m on m.id = rm.musica_id where rm.item_id = i.id), '[]') end
      ) order by i.ordem)
      from public.roteiro_itens i left join public.escala_funcoes f on f.id = i.funcao_id where i.evento_id = p_evento), '[]'),
    'funcoes', case when public.edita_roteiro() then coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'grupo', g.nome) order by g.nome, f.ordem)
      from public.escala_funcoes f join public.grupos g on g.id = f.grupo_id where f.ativo and f.quando = 'cultos'), '[]') end,
    'anterior', case when public.edita_roteiro() then (
      select jsonb_build_object('evento_id', e2.id, 'titulo', e2.titulo, 'inicio', e2.inicio)
        from public.eventos e join public.eventos e2 on e2.id <> e.id and e2.inicio < e.inicio and e2.tipo = 'culto'
             and (e2.fixo_id = e.fixo_id or e2.titulo = e.titulo
                  or extract(dow from e2.inicio at time zone 'America/Sao_Paulo') = extract(dow from e.inicio at time zone 'America/Sao_Paulo'))
       where e.id = p_evento and exists (select 1 from public.roteiro_itens i where i.evento_id = e2.id)
       order by (e2.fixo_id is not distinct from e.fixo_id) desc, e2.inicio desc limit 1) end
  );
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.ministra_culto(uuid), public.eh_ministro_louvor(), public.edita_repertorio(uuid), public.ve_repertorio(uuid),
  public.item_louvor(uuid, text), public.musicas_do_culto(uuid), public.musicas_tocadas(),
  public.salvar_anotacao_equipe(uuid, text), public.salvar_nota_pessoal(uuid, text),
  public.cultos_louvor(), public.repertorio(uuid), public.salvar_repertorio(uuid, jsonb)
from public, anon;
revoke execute on function
  public.ministra_culto(uuid), public.eh_ministro_louvor(), public.edita_repertorio(uuid), public.ve_repertorio(uuid),
  public.item_louvor(uuid, text), public.musicas_do_culto(uuid), public.musicas_tocadas()
from authenticated;
grant execute on function
  public.salvar_anotacao_equipe(uuid, text), public.salvar_nota_pessoal(uuid, text),
  public.cultos_louvor(), public.repertorio(uuid), public.salvar_repertorio(uuid, jsonb)
to authenticated;
