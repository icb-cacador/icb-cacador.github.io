-- =====================================================================
-- Fase 3 · Louvor · Etapa 1: banco de músicas com cifra
-- A tabela musicas já existia (roteiro do culto, Fase 1C). Aqui ela ganha
-- cifra (letra com acordes), BPM, marcadores e link da cifra, e o banco
-- passa a ser da equipe do Louvor: a equipe vê, a liderança edita.
-- =====================================================================

alter table public.musicas
  add column bpm           smallint check (bpm between 30 and 300),
  add column cifra         text not null default '' check (length(cifra) <= 20000),
  add column link_cifra    text not null default '' check (link_cifra = '' or (link_cifra ~ '^https?://' and length(link_cifra) <= 500)),
  add column marcadores    text[] not null default '{}' check (cardinality(marcadores) <= 8),
  add column atualizado_por uuid references public.pessoas (id) on delete set null,
  add column atualizado_em timestamptz not null default now();

-- ---------------------------------------------------------------------
-- Quem pode o quê
-- ---------------------------------------------------------------------
-- O ministério de Louvor (grupo do tipo ministério com esse nome)
create or replace function public.grupo_louvor()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.grupos where tipo = 'ministerio' and lower(nome) = 'louvor' order by criado_em limit 1
$$;

-- Edita o banco de músicas: liderança do Louvor, pastores e ADM
create or replace function public.edita_musicas()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or coalesce(public.lidera_grupo(public.grupo_louvor()), false)
$$;

-- Vê músicas e cifras: a equipe do Louvor e quem edita
create or replace function public.ve_musicas()
returns boolean language sql stable security definer set search_path = public as $$
  select public.edita_musicas() or coalesce(public.participa_do_grupo(public.grupo_louvor()), false)
$$;

-- ---------------------------------------------------------------------
-- Banco de músicas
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
        'vezes', (select count(*) from public.roteiro_musicas rm where rm.musica_id = m.id),
        'ultima', (select max(e.inicio) from public.roteiro_musicas rm join public.roteiro_itens i on i.id = rm.item_id
                     join public.eventos e on e.id = i.evento_id where rm.musica_id = m.id and e.inicio <= now())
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
    'vezes', (select count(*) from public.roteiro_musicas rm where rm.musica_id = m.id),
    'historico', coalesce((select jsonb_agg(h order by h ->> 'inicio' desc) from (
        select jsonb_build_object('evento_id', e.id, 'titulo', e.titulo, 'inicio', e.inicio,
                                  'tom', coalesce(nullif(rm.tom, ''), m.tom)) h
          from public.roteiro_musicas rm join public.roteiro_itens i on i.id = rm.item_id
          join public.eventos e on e.id = i.evento_id
         where rm.musica_id = m.id order by e.inicio desc limit 6) x), '[]'))
  into r from public.musicas m where m.id = p_id;
  if r is null then raise exception 'Música não encontrada.'; end if;
  return r;
end $$;

-- Cria ou altera. Pelo roteiro do culto, quem monta o roteiro também cadastra
-- (só título, artista, tom e link); a cifra e as alterações são da liderança do Louvor.
-- p_dados.novo = true: recusa se já existir música com o mesmo título e artista.
create or replace function public.salvar_musica(p_id uuid, p_dados jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_marc text[]; v_bpm smallint; v_titulo text := trim(coalesce(p_dados ->> 'titulo', ''));
begin
  if not (public.edita_musicas() or (p_id is null and public.edita_roteiro())) then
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
  if exists (select 1 from public.roteiro_musicas where musica_id = p_id) then
    raise exception 'Esta música já entrou no roteiro de algum culto e fica guardada no histórico.';
  end if;
  delete from public.musicas where id = p_id;
end $$;

-- Para o menu: a pessoa vê o banco de músicas?
create or replace function public.ve_louvor()
returns boolean language sql stable security definer set search_path = public as $$
  select public.ve_musicas()
$$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.grupo_louvor(), public.edita_musicas(), public.ve_musicas(), public.ve_louvor(),
  public.musicas_louvor(text, text), public.musica(uuid), public.salvar_musica(uuid, jsonb), public.apagar_musica(uuid)
from public, anon;
revoke execute on function public.grupo_louvor(), public.edita_musicas(), public.ve_musicas() from authenticated;
grant execute on function
  public.ve_louvor(), public.musicas_louvor(text, text), public.musica(uuid), public.salvar_musica(uuid, jsonb), public.apagar_musica(uuid)
to authenticated;
