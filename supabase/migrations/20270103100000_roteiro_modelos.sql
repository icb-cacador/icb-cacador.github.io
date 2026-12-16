-- Roteiro do culto: modelos salvos, momento do louvor marcado à mão e atalho para a escala de cada ministério.
--
-- 1) roteiro_modelos: a liderança salva um roteiro como modelo ("Culto de Celebração", "Santa Ceia") e aplica depois.
-- 2) roteiro_itens.louvor: o momento que mostra o repertório passa a ser escolhido no roteiro. Antes valia qualquer
--    momento ligado a uma função do Louvor, então "Oração de abertura" com o Ministro(a) de louvor ganhava as músicas.
-- 3) escala_do_culto devolve o grupo_id e se eu gero a escala daquele ministério (para o atalho "Ajustar escala").

-- ---------------------------------------------------------------------
-- 2) Momento do louvor
-- ---------------------------------------------------------------------
alter table public.roteiro_itens add column louvor boolean not null default false;

-- Roteiros já salvos: "louvor" no nome; ligado ao Louvor só quando o culto não tem outro momento com "louvor" no nome
update public.roteiro_itens i
   set louvor = i.titulo ilike '%louvor%'
             or (exists (select 1 from public.escala_funcoes f where f.id = i.funcao_id and f.grupo_id = public.grupo_louvor())
                 and not exists (select 1 from public.roteiro_itens o where o.evento_id = i.evento_id and o.titulo ilike '%louvor%'));

-- ---------------------------------------------------------------------
-- 1) Modelos de roteiro
-- ---------------------------------------------------------------------
create table public.roteiro_modelos (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (length(trim(nome)) between 1 and 60),
  itens         jsonb not null default '[]' check (jsonb_typeof(itens) = 'array'),
  criado_por    uuid references public.pessoas (id) on delete set null,
  atualizado_em timestamptz not null default now()
);
create unique index roteiro_modelos_nome_idx on public.roteiro_modelos (lower(trim(nome)));
alter table public.roteiro_modelos enable row level security;
revoke all on public.roteiro_modelos from anon, authenticated;

-- Guarda só a estrutura (sem músicas): o quê, minutos, função ou nome de quem conduz, observação e se é o louvor
create or replace function public.salvar_roteiro_modelo(p_nome text, p_itens jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_itens jsonb;
begin
  if not public.edita_roteiro() then
    raise exception 'Só a liderança salva modelos de roteiro.' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_nome, ''))) not between 1 and 60 then raise exception 'Dê um nome ao modelo (até 60 letras).'; end if;
  if jsonb_typeof(coalesce(p_itens, '[]')) <> 'array' or jsonb_array_length(coalesce(p_itens, '[]')) = 0 then
    raise exception 'O modelo precisa ter pelo menos um momento.';
  end if;
  if jsonb_array_length(p_itens) > 60 then raise exception 'Modelo grande demais (até 60 momentos).'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'titulo', left(trim(it ->> 'titulo'), 120),
      'duracao_min', case when (it ->> 'duracao_min') ~ '^\d+$' and (it ->> 'duracao_min')::int between 1 and 240
                          then (it ->> 'duracao_min')::int end,
      'funcao_id', (select f.id from public.escala_funcoes f where f.id::text = it ->> 'funcao_id'),
      'responsavel_texto', left(coalesce(trim(it ->> 'responsavel_texto'), ''), 120),
      'observacao', left(coalesce(trim(it ->> 'observacao'), ''), 1000),
      'louvor', coalesce((it ->> 'louvor')::boolean, coalesce(it ->> 'titulo', '') ilike '%louvor%')) order by n), '[]')
    into v_itens
    from jsonb_array_elements(p_itens) with ordinality as x (it, n)
   where length(trim(coalesce(it ->> 'titulo', ''))) > 0;
  if jsonb_array_length(v_itens) = 0 then raise exception 'Dê um nome a cada momento do roteiro.'; end if;
  insert into public.roteiro_modelos (nome, itens, criado_por)
  values (trim(p_nome), v_itens, public.eu())
  on conflict (lower(trim(nome))) do update set itens = excluded.itens, nome = excluded.nome, atualizado_em = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.apagar_roteiro_modelo(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.edita_roteiro() then
    raise exception 'Só a liderança apaga modelos de roteiro.' using errcode = '42501';
  end if;
  delete from public.roteiro_modelos where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- 3) Escala do culto com o ministério e o atalho para ajustar
-- ---------------------------------------------------------------------
create or replace function public.escala_do_culto(p_evento uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.ve_roteiro(p_evento) then coalesce((
    select jsonb_agg(jsonb_build_object('grupo', g.nome, 'grupo_id', g.id, 'gere', public.gere_escala(g.id),
        'funcao', f.nome, 'funcao_id', f.id, 'momentos', f.momentos,
        'pessoas', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'status', s.status, 'eu', s.pessoa_id = public.eu()) order by p.nome)
            from public.escalas s join public.pessoas p on p.id = s.pessoa_id
           where s.funcao_id = f.id and s.evento_id = p_evento and s.publicada and s.status <> 'recusou'), '[]'))
      order by g.nome, f.ordem, f.nome)
      from public.escala_funcoes f join public.grupos g on g.id = f.grupo_id
     where f.quando = 'cultos' and (
       exists (select 1 from public.escalas s where s.funcao_id = f.id and s.evento_id = p_evento and s.publicada)
       or (f.ativo and exists (select 1 from public.eventos e where e.id = p_evento and e.tipo = 'culto'
                                 and extract(dow from e.inicio at time zone 'America/Sao_Paulo')::smallint = any (f.dias))))), '[]') end
$$;

-- ---------------------------------------------------------------------
-- Roteiro: louvor vem do item; modelos para quem edita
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
        'louvor', i.louvor,
        'responsaveis', coalesce((select jsonb_agg(p.nome order by p.nome) from public.escalas s join public.pessoas p on p.id = s.pessoa_id
            where s.funcao_id = i.funcao_id and s.evento_id = p_evento and s.publicada and s.status <> 'recusou'), '[]'),
        'musicas', case
          when v_rep and i.louvor then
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
    'modelos', case when public.edita_roteiro() then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'itens', m.itens)
        order by lower(m.nome)) from public.roteiro_modelos m), '[]') end,
    'anterior', case when public.edita_roteiro() then (
      select jsonb_build_object('evento_id', e2.id, 'titulo', e2.titulo, 'inicio', e2.inicio)
        from public.eventos e join public.eventos e2 on e2.id <> e.id and e2.inicio < e.inicio and e2.tipo = 'culto'
             and (e2.fixo_id = e.fixo_id or e2.titulo = e.titulo
                  or extract(dow from e2.inicio at time zone 'America/Sao_Paulo') = extract(dow from e.inicio at time zone 'America/Sao_Paulo'))
       where e.id = p_evento and exists (select 1 from public.roteiro_itens i where i.evento_id = e2.id)
       order by (e2.fixo_id is not distinct from e.fixo_id) desc, e2.inicio desc limit 1) end
  );
end $$;

-- Grava o roteiro inteiro; "louvor" vem do item (sem ele, vale "louvor" no nome)
create or replace function public.salvar_roteiro(p_evento uuid, p_itens jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare it jsonb; v_item uuid; v_ordem int := 0; v_m int; m jsonb;
begin
  if not public.edita_roteiro() or not public.ve_roteiro(p_evento) then
    raise exception 'Só a liderança edita o roteiro do culto.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.eventos where id = p_evento) then raise exception 'Culto não encontrado.'; end if;
  if jsonb_array_length(coalesce(p_itens, '[]')) > 60 then raise exception 'Roteiro grande demais (até 60 momentos).'; end if;
  delete from public.roteiro_itens where evento_id = p_evento;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_ordem := v_ordem + 1;
    insert into public.roteiro_itens (evento_id, ordem, titulo, duracao_min, funcao_id, responsavel_texto, observacao, louvor)
    values (p_evento, v_ordem, trim(it ->> 'titulo'), nullif(it ->> 'duracao_min', '')::smallint,
            (select id from public.escala_funcoes where id = nullif(it ->> 'funcao_id', '')::uuid),
            coalesce(trim(it ->> 'responsavel_texto'), ''), coalesce(trim(it ->> 'observacao'), ''),
            coalesce((it ->> 'louvor')::boolean, coalesce(it ->> 'titulo', '') ilike '%louvor%'))
    returning id into v_item;
    v_m := 0;
    for m in select * from jsonb_array_elements(coalesce(it -> 'musicas', '[]')) loop
      v_m := v_m + 1;
      insert into public.roteiro_musicas (item_id, musica_id, ordem, tom)
      values (v_item, (m ->> 'musica_id')::uuid, v_m, coalesce(trim(m ->> 'tom'), ''));
    end loop;
  end loop;
end $$;

revoke execute on function public.salvar_roteiro_modelo(text, jsonb), public.apagar_roteiro_modelo(uuid) from public, anon;
grant execute on function public.salvar_roteiro_modelo(text, jsonb), public.apagar_roteiro_modelo(uuid) to authenticated;
