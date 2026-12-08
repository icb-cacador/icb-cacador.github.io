-- =====================================================================
-- Fase 1B, Etapa 3 — Mural (igreja toda e mural de cada grupo)
-- Membros publicam na hora; pastores/ADM (e a liderança do grupo, no mural do grupo) ocultam.
-- Visitantes leem e reagem. Até 4 fotos por post, no Storage privado "mural".
-- =====================================================================

create or replace function public.categoria_notificacao(p_origem text)
returns text language sql immutable set search_path = public as $$
  select case p_origem
    when 'aviso' then 'avisos' when 'ministracao' then 'culto'
    when 'gc_material' then 'estudo_gc' when 'familia' then 'familia'
    when 'aniversario' then 'aniversarios'
    when 'oracao' then 'oracao' when 'oracao_pedido' then 'oracao'
    when 'mural' then 'mural' when 'mural_grupo' then 'mural'
    else 'outros' end
$$;

-- ---------------------------------------------------------------------
-- Quem vê, publica e modera
-- ---------------------------------------------------------------------
-- Vejo o mural deste grupo? (nulo = igreja toda: todos os logados, inclusive visitantes)
create or replace function public.ve_mural(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null
     and (g is null or public.tem_papel_minimo('pastor') or public.pode_avisar(g)
          or public.eu() in (select public.pessoas_do_publico(g)))
$$;

-- Posso publicar neste mural? Membros; no mural do grupo, só quem participa dele (ou o lidera)
create or replace function public.pode_postar(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('membro')
     and (g is null or public.pode_avisar(g) or public.participa_do_grupo(g)
          or exists (select 1 from public.funcoes f
                      where f.pessoa_id = public.eu() and f.grupo_id = g
                        and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)))
$$;

-- Modero este mural? Pastores/ADM em todos; liderança do grupo no mural do grupo
create or replace function public.modera_mural(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_papel_minimo('pastor') or (g is not null and public.pode_avisar(g))
$$;

-- Grupos em que posso publicar (para escolher ao criar o post)
create or replace function public.grupos_do_mural()
returns table (id uuid, nome text, tipo public.tipo_grupo)
language sql stable security definer set search_path = public as $$
  select g.id, g.nome, g.tipo from public.grupos g
   where g.ativo and g.tipo <> 'igreja' and public.pode_postar(g.id)
     and (public.participa_do_grupo(g.id) or public.lidera_grupo(g.id)
          or exists (select 1 from public.funcoes f where f.pessoa_id = public.eu() and f.grupo_id = g.id
                       and f.inicio <= current_date and (f.fim is null or f.fim >= current_date)))
   order by case g.tipo when 'grupo_da_casa' then 0 when 'ministerio' then 1 else 2 end, g.nome
$$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table public.posts (
  id            uuid primary key default gen_random_uuid(),
  autor_id      uuid not null default public.eu() references public.pessoas (id) on delete cascade,
  grupo_id      uuid references public.grupos (id) on delete cascade,
  texto         text not null default '' check (length(texto) <= 2000),
  fotos         text[] not null default '{}' check (cardinality(fotos) <= 4),
  oculto        boolean not null default false,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (length(trim(texto)) > 0 or cardinality(fotos) > 0)
);
create index posts_criado_idx on public.posts (criado_em desc);
create index posts_grupo_idx on public.posts (grupo_id, criado_em desc);
create index posts_fotos_idx on public.posts using gin (fotos);
create trigger posts_atualizado before update on public.posts
  for each row execute function public.tocar_atualizado_em();

create table public.post_comentarios (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  autor_id   uuid not null default public.eu() references public.pessoas (id) on delete cascade,
  texto      text not null check (length(trim(texto)) between 1 and 1000),
  oculto     boolean not null default false,
  criado_em  timestamptz not null default now()
);
create index post_comentarios_post_idx on public.post_comentarios (post_id, criado_em);

create table public.post_reacoes (
  post_id    uuid not null references public.posts (id) on delete cascade,
  pessoa_id  uuid not null default public.eu() references public.pessoas (id) on delete cascade,
  tipo       text not null check (tipo in ('amor', 'oracao', 'gloria')),
  criado_em  timestamptz not null default now(),
  primary key (post_id, pessoa_id)
);

alter table public.posts enable row level security;
alter table public.post_comentarios enable row level security;
alter table public.post_reacoes enable row level security;

-- Vejo este post? (ocultos: só o autor e quem modera)
create or replace function public.ve_post(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts po
                  where po.id = p_post and public.ve_mural(po.grupo_id)
                    and (not po.oculto or po.autor_id = public.eu() or public.modera_mural(po.grupo_id)))
$$;

-- Vejo esta foto? (o próprio autor, ou quem vê o post em que ela está)
create or replace function public.ve_foto_mural(p_nome text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null
     and (split_part(p_nome, '/', 1) = public.eu()::text
          or exists (select 1 from public.posts po where po.fotos @> array[p_nome] and public.ve_post(po.id)))
$$;

-- (sem ve_post aqui: no "insert ... returning" a linha nova ainda não existe para a função)
create policy posts_ver on public.posts for select
  using (public.ve_mural(grupo_id) and (not oculto or autor_id = public.eu() or public.modera_mural(grupo_id)));
create policy posts_criar on public.posts for insert
  with check (autor_id = public.eu() and not oculto and public.pode_postar(grupo_id));
create policy posts_moderar on public.posts for update
  using (public.modera_mural(grupo_id)) with check (public.modera_mural(grupo_id));
create policy posts_apagar on public.posts for delete
  using (autor_id = public.eu() or public.tem_papel_minimo('pastor'));

create policy comentarios_ver on public.post_comentarios for select
  using (public.ve_post(post_id)
         and (not oculto or autor_id = public.eu()
              or public.modera_mural((select grupo_id from public.posts where id = post_id))));
create policy comentarios_criar on public.post_comentarios for insert
  with check (autor_id = public.eu() and not oculto and public.tem_papel_minimo('membro') and public.ve_post(post_id)
              and not (select oculto from public.posts where id = post_id));
create policy comentarios_moderar on public.post_comentarios for update
  using (public.modera_mural((select grupo_id from public.posts where id = post_id)))
  with check (public.modera_mural((select grupo_id from public.posts where id = post_id)));
create policy comentarios_apagar on public.post_comentarios for delete
  using (autor_id = public.eu() or public.tem_papel_minimo('pastor'));

create policy reacoes_ver on public.post_reacoes for select using (public.ve_post(post_id));
create policy reacoes_criar on public.post_reacoes for insert
  with check (pessoa_id = public.eu() and public.ve_post(post_id));
create policy reacoes_trocar on public.post_reacoes for update
  using (pessoa_id = public.eu()) with check (pessoa_id = public.eu());
create policy reacoes_tirar on public.post_reacoes for delete using (pessoa_id = public.eu());

-- Fotos: só da pasta do autor; na moderação só muda "oculto"
create or replace function public.proteger_post()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from unnest(new.fotos) f
                where f !~ ('^' || new.autor_id::text || '/[0-9a-f-]{36}\.jpg$')) then
      raise exception 'Foto inválida.';
    end if;
    if not public.modo_sistema() then
      new.oculto := false;
      new.criado_em := now();
    end if;
    return new;
  end if;
  if new.autor_id <> old.autor_id or new.grupo_id is distinct from old.grupo_id
     or new.texto <> old.texto or new.fotos <> old.fotos or new.criado_em <> old.criado_em then
    raise exception 'O post não pode ser alterado, só ocultado.';
  end if;
  return new;
end $$;
create trigger proteger_post before insert or update on public.posts
  for each row execute function public.proteger_post();

create or replace function public.proteger_comentario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.post_id <> old.post_id or new.autor_id <> old.autor_id or new.texto <> old.texto
     or new.criado_em <> old.criado_em then
    raise exception 'O comentário não pode ser alterado, só ocultado.';
  end if;
  return new;
end $$;
create trigger proteger_comentario before update on public.post_comentarios
  for each row execute function public.proteger_comentario();

-- ---------------------------------------------------------------------
-- Notificações
-- ---------------------------------------------------------------------
-- Post no mural de um grupo → push para quem participa (menos o autor).
-- Apagado/ocultado → cancela o que estava na fila.
create or replace function public.avisar_post()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_alvo uuid[]; v_grupo text; v_autor text; v_resumo text;
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and new.oculto) then
    update public.notificacoes set status = 'cancelada'
     where origem in ('mural', 'mural_grupo') and origem_id = coalesce(new.id, old.id) and status = 'agendada';
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' and new.grupo_id is not null then
    v_alvo := array(select x from public.pessoas_do_publico(new.grupo_id) x where x <> new.autor_id);
    select nome into v_grupo from public.grupos where id = new.grupo_id;
    select split_part(trim(nome), ' ', 1) into v_autor from public.pessoas where id = new.autor_id;
    v_resumo := case when length(trim(new.texto)) > 0 then left(regexp_replace(new.texto, '\s+', ' ', 'g'), 140)
                     when cardinality(new.fotos) = 1 then 'publicou uma foto'
                     else 'publicou ' || cardinality(new.fotos) || ' fotos' end;
    if cardinality(v_alvo) > 0 then
      insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id)
      values ('Novo no mural · ' || v_grupo, v_autor || ': ' || v_resumo,
              '#/mural/' || new.id, 'pessoas', v_alvo, 'mural_grupo', new.id);
    end if;
  end if;
  return new;
end $$;
create trigger avisar_post after insert or update of oculto or delete on public.posts
  for each row execute function public.avisar_post();

-- Reações e comentários → um resumo para o autor (no máximo um a cada 3 horas por post)
create or replace function public.resumir_mural(p_post uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_autor uuid; v_texto text; v_ultimo timestamptz; v_r int; v_c int; v_corpo text; v_id uuid; v_oculto boolean;
begin
  select autor_id, texto, oculto into v_autor, v_texto, v_oculto from public.posts where id = p_post;
  if v_autor is null or v_oculto then return; end if;
  select max(coalesce(enviada_em, agendada_para)) into v_ultimo
    from public.notificacoes where origem = 'mural' and origem_id = p_post and status = 'enviada';
  select count(*) into v_r from public.post_reacoes
   where post_id = p_post and pessoa_id <> v_autor and criado_em > coalesce(v_ultimo, '-infinity'::timestamptz);
  select count(distinct autor_id) into v_c from public.post_comentarios
   where post_id = p_post and autor_id <> v_autor and not oculto and criado_em > coalesce(v_ultimo, '-infinity'::timestamptz);
  if v_r + v_c = 0 then return; end if;
  v_corpo := concat_ws(' e ',
               case when v_r = 1 then '1 pessoa reagiu' when v_r > 1 then v_r || ' pessoas reagiram' end,
               case when v_c = 1 then '1 pessoa comentou' when v_c > 1 then v_c || ' pessoas comentaram' end)
             || ' no seu post'
             || case when length(trim(v_texto)) > 0 then ': “' || left(regexp_replace(v_texto, '\s+', ' ', 'g'), 80) || '”' else '' end;
  update public.notificacoes set corpo = v_corpo
   where origem = 'mural' and origem_id = p_post and status = 'agendada'
   returning id into v_id;
  if v_id is null then
    insert into public.notificacoes (titulo, corpo, url, publico, pessoas, origem, origem_id, agendada_para)
    values ('Movimento no seu post 💬', v_corpo, '#/mural/' || p_post, 'pessoas', array[v_autor], 'mural', p_post,
            greatest(now() + interval '15 minutes', coalesce(v_ultimo + interval '3 hours', now())));
  end if;
end $$;

create or replace function public.avisar_mural_interacao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.resumir_mural(new.post_id);
  return new;
end $$;
create trigger avisar_reacao after insert on public.post_reacoes
  for each row execute function public.avisar_mural_interacao();
create trigger avisar_comentario after insert on public.post_comentarios
  for each row execute function public.avisar_mural_interacao();

-- ---------------------------------------------------------------------
-- Leitura e ações
-- ---------------------------------------------------------------------
-- Feed: p_grupo nulo = igreja toda + meus grupos; p_grupo = só o mural daquele grupo; p_post = um post
create or replace function public.mural_lista(p_grupo uuid default null, p_antes timestamptz default null,
                                              p_limite int default 20, p_post uuid default null)
returns table (id uuid, autor_id uuid, autor text, autor_foto text, grupo_id uuid, grupo text, texto text, fotos text[],
               oculto boolean, criado_em timestamptz, meu boolean, posso_moderar boolean, posso_apagar boolean,
               posso_comentar boolean, reacoes jsonb, minha_reacao text, comentarios int)
language sql stable security definer set search_path = public as $$
  select po.id, po.autor_id, p.nome, p.foto_url, po.grupo_id, g.nome, po.texto, po.fotos, po.oculto, po.criado_em,
         po.autor_id = public.eu(), public.modera_mural(po.grupo_id),
         po.autor_id = public.eu() or public.tem_papel_minimo('pastor'),
         public.tem_papel_minimo('membro') and not po.oculto,
         coalesce((select jsonb_object_agg(r.tipo, r.n) from (select tipo, count(*) n from public.post_reacoes
                    where post_id = po.id group by tipo) r), '{}'::jsonb),
         (select tipo from public.post_reacoes where post_id = po.id and pessoa_id = public.eu()),
         (select count(*)::int from public.post_comentarios c
           where c.post_id = po.id and (not c.oculto or c.autor_id = public.eu() or public.modera_mural(po.grupo_id)))
    from public.posts po
    join public.pessoas p on p.id = po.autor_id
    left join public.grupos g on g.id = po.grupo_id
   where public.ve_post(po.id)
     and case when p_post is not null then po.id = p_post
              when p_grupo is not null then po.grupo_id = p_grupo
              else true end
     and (p_antes is null or po.criado_em < p_antes)
   order by po.criado_em desc
   limit least(greatest(coalesce(p_limite, 20), 1), 50)
$$;

create or replace function public.mural_comentarios(p_post uuid)
returns table (id uuid, autor text, autor_foto text, texto text, oculto boolean, criado_em timestamptz,
               meu boolean, posso_moderar boolean, posso_apagar boolean)
language sql stable security definer set search_path = public as $$
  select c.id, p.nome, p.foto_url, c.texto, c.oculto, c.criado_em, c.autor_id = public.eu(),
         public.modera_mural(po.grupo_id), c.autor_id = public.eu() or public.tem_papel_minimo('pastor')
    from public.post_comentarios c
    join public.posts po on po.id = c.post_id
    join public.pessoas p on p.id = c.autor_id
   where c.post_id = p_post and public.ve_post(p_post)
     and (not c.oculto or c.autor_id = public.eu() or public.modera_mural(po.grupo_id))
   order by c.criado_em
$$;

-- Reagir (mesma reação de novo = tirar; nulo = tirar). Devolve a reação que ficou.
create or replace function public.reagir(p_post uuid, p_tipo text)
returns text language plpgsql security definer set search_path = public as $$
declare v_atual text;
begin
  if not public.ve_post(p_post) then raise exception 'Post não encontrado.'; end if;
  if p_tipo is not null and p_tipo not in ('amor', 'oracao', 'gloria') then raise exception 'Reação inválida.'; end if;
  select tipo into v_atual from public.post_reacoes where post_id = p_post and pessoa_id = public.eu();
  if p_tipo is null or p_tipo = v_atual then
    delete from public.post_reacoes where post_id = p_post and pessoa_id = public.eu();
    return null;
  end if;
  if v_atual is null then
    insert into public.post_reacoes (post_id, pessoa_id, tipo) values (p_post, public.eu(), p_tipo);
  else
    update public.post_reacoes set tipo = p_tipo where post_id = p_post and pessoa_id = public.eu();
  end if;
  return p_tipo;
end $$;

-- ---------------------------------------------------------------------
-- Storage: bucket privado "mural" (pasta = id da pessoa que enviou)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('mural', 'mural', false, 3145728, array['image/jpeg'])
    on conflict (id) do nothing;
    execute $p$create policy mural_fotos_ver on storage.objects for select to authenticated
      using (bucket_id = 'mural' and public.ve_foto_mural(name))$p$;
    execute $p$create policy mural_fotos_enviar on storage.objects for insert to authenticated
      with check (bucket_id = 'mural' and split_part(name, '/', 1) = public.eu()::text
                  and public.tem_papel_minimo('membro'))$p$;
    execute $p$create policy mural_fotos_apagar on storage.objects for delete to authenticated
      using (bucket_id = 'mural' and (split_part(name, '/', 1) = public.eu()::text or public.tem_papel_minimo('pastor')))$p$;
  end if;
end $$;

-- =====================================================================
-- Permissões de execução
-- =====================================================================
revoke execute on function
  public.ve_mural(uuid), public.pode_postar(uuid), public.modera_mural(uuid), public.grupos_do_mural(),
  public.ve_post(uuid), public.ve_foto_mural(text), public.proteger_post(), public.proteger_comentario(),
  public.avisar_post(), public.resumir_mural(uuid), public.avisar_mural_interacao(),
  public.mural_lista(uuid, timestamptz, int, uuid), public.mural_comentarios(uuid), public.reagir(uuid, text)
  from public, anon;
grant execute on function
  public.ve_mural(uuid), public.pode_postar(uuid), public.modera_mural(uuid), public.grupos_do_mural(),
  public.ve_post(uuid), public.ve_foto_mural(text),
  public.mural_lista(uuid, timestamptz, int, uuid), public.mural_comentarios(uuid), public.reagir(uuid, text)
  to authenticated;
revoke execute on function public.proteger_post(), public.proteger_comentario(), public.avisar_post(),
  public.resumir_mural(uuid), public.avisar_mural_interacao() from authenticated;
grant select, insert, update, delete on public.posts, public.post_comentarios to authenticated;
grant select, insert, update, delete on public.post_reacoes to authenticated;
