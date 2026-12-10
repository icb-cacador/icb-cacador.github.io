-- =====================================================================
-- Fase 2 · Etapa 6 — Lembretes de cultura
-- Valor da semana (segunda, 07:00) e Frase da nossa cultura (quinta, 07:00),
-- com o mesmo rodízio do Início. Visão e missão no aniversário da igreja e
-- em datas cadastradas pelo ADM (08:00). A pessoa não desliga; o ADM pode
-- pausar o envio para todos ou escolher o público.
-- =====================================================================

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('lembretes_cultura', '{"ativo": true, "publico": "todos", "aniversario_igreja": null, "datas": []}',
   'Lembretes de cultura: envio ligado, público (todos, membros, lideranca), aniversário da igreja e datas especiais', false)
on conflict (chave) do nothing;

insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('cultura', 'lembretes', '{adm}', '{}', 'Configurar os lembretes de cultura (envio, público e datas)')
on conflict (recurso, acao) do nothing;

-- Categoria própria. Fica fora das preferências: a pessoa não desliga.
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
    when 'cultura_valor' then 'cultura' when 'cultura_frase' then 'cultura' when 'cultura_visao' then 'cultura'
    else 'outros' end
$$;

-- Mesmo público de antes; a categoria 'cultura' ignora a preferência da pessoa.
create or replace function public.publico_da_notificacao(p_notificacao uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id
    from public.notificacoes n
    join public.pessoas p on p.ativo and p.exclusao_solicitada_em is null
    left join public.preferencias_notificacao pr on pr.pessoa_id = p.id
   where n.id = p_notificacao
     and (public.categoria_notificacao(n.origem) = 'cultura'
          or coalesce((pr.categorias ->> public.categoria_notificacao(n.origem))::boolean, true))
     and case n.publico
           when 'todos' then not n.so_lideranca or p.id in (select public.lideranca_do_publico(null))
           when 'lideres_gc' then p.papel in ('pastor', 'adm') or public.lidera_algum_gc(p.id)
           when 'pessoas' then p.id = any (coalesce(n.pessoas, '{}'))
           when 'grupo' then case when n.so_lideranca then p.id in (select public.lideranca_do_publico(n.grupo_id))
                                  else p.id in (select public.pessoas_do_publico(n.grupo_id)) end
         end
$$;

-- ---------------------------------------------------------------------
-- Rodízio semanal (igual ao Início): a semana começa no domingo; semana 0
-- é a de 04/01/2026; os itens ativos giram pela ordem.
-- ---------------------------------------------------------------------
create or replace function public.cultura_da_semana(p_tipo text, p_dia date default public.hoje_local())
returns uuid language sql stable security definer set search_path = public as $$
  with itens as (
    select id, row_number() over (order by ordem, id) - 1 as i, count(*) over () as n
      from public.cultura_conteudos where tipo = p_tipo and ativo)
  select id from itens
   where i = ((((p_dia - extract(dow from p_dia)::int) - date '2026-01-04') / 7) % n + n) % n
$$;

create or replace function public.config_lembretes_cultura()
returns jsonb language sql stable security definer set search_path = public as $$
  select '{"ativo": true, "publico": "todos", "aniversario_igreja": null, "datas": []}'::jsonb
         || coalesce((select valor from public.configuracoes where chave = 'lembretes_cultura'), '{}')
$$;

-- Primeira frase de um texto, para o corpo da notificação
create or replace function public.primeira_frase(t text, limite int default 140)
returns text language sql immutable set search_path = public as $$
  select case when t is null or trim(t) = '' then null
              when length(split_part(trim(t), '. ', 1)) < length(trim(t))
                then left(split_part(trim(t), '. ', 1), limite - 1) || '.'
              else left(trim(t), limite) end
$$;

-- Insere um lembrete para o público configurado (uma vez por origem e dia)
create or replace function public.lembrete_cultura(p_origem text, p_conteudo uuid, p_dia date, p_hora time,
                                                   p_titulo text, p_corpo text)
returns int language plpgsql security definer set search_path = public as $$
declare v_cfg jsonb := public.config_lembretes_cultura(); v_publico text; v_pessoas uuid[];
begin
  if p_conteudo is null or exists (
       select 1 from public.notificacoes
        where origem = p_origem and status <> 'cancelada'
          and (coalesce(criada_para, agendada_para) at time zone 'America/Sao_Paulo')::date = p_dia) then
    return 0;
  end if;
  v_publico := v_cfg ->> 'publico';
  if v_publico = 'membros' then
    v_pessoas := array(select id from public.pessoas
                        where ativo and exclusao_solicitada_em is null and public.nivel_papel(papel) >= 2);
  end if;
  insert into public.notificacoes (titulo, corpo, url, publico, pessoas, so_lideranca, origem, origem_id,
                                   agendada_para, criada_para, criado_por)
  values (left(p_titulo, 120), p_corpo, '#/cultura/card/' || p_conteudo,
          case when v_publico = 'membros' then 'pessoas' else 'todos' end,
          v_pessoas, v_publico = 'lideranca', p_origem, p_conteudo,
          greatest(public.instante_local(p_dia, p_hora), now()), public.instante_local(p_dia, p_hora), null);
  return 1;
end $$;

-- Roda todo dia de manhã (pg_cron). Pode rodar de novo no mesmo dia sem duplicar.
create or replace function public.agendar_lembretes_cultura(p_dia date default public.hoje_local())
returns int language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb := public.config_lembretes_cultura(); v_total int := 0; v_id uuid; c record;
  v_visao uuid; v_texto_visao text; v_fundacao date; v_anos int; d jsonb;
begin
  if not coalesce((v_cfg ->> 'ativo')::boolean, true) then return 0; end if;

  -- Segunda: Valor da semana
  if extract(isodow from p_dia) = 1 then
    v_id := public.cultura_da_semana('valor', p_dia);
    select * into c from public.cultura_conteudos where id = v_id;
    if found then
      v_total := v_total + public.lembrete_cultura('cultura_valor', v_id, p_dia, '07:00',
        'Valor da semana: ' || c.titulo, public.primeira_frase(c.texto));
    end if;
  end if;

  -- Quinta: Frase da nossa cultura
  if extract(isodow from p_dia) = 4 then
    v_id := public.cultura_da_semana('caracteristica', p_dia);
    select * into c from public.cultura_conteudos where id = v_id;
    if found then
      v_total := v_total + public.lembrete_cultura('cultura_frase', v_id, p_dia, '07:00',
        'Uma característica da nossa cultura', '“' || c.titulo || '”');
    end if;
  end if;

  -- Visão e missão: aniversário da igreja e datas especiais
  select id, texto into v_visao, v_texto_visao from public.cultura_conteudos
   where tipo = 'visao' and ativo order by ordem limit 1;
  if v_visao is not null then
    v_fundacao := nullif(v_cfg ->> 'aniversario_igreja', '')::date;
    if v_fundacao is not null then
      v_anos := extract(year from p_dia)::int - extract(year from v_fundacao)::int;
      if v_anos > 0 and public.data_aniversario(v_fundacao, extract(year from p_dia)::int) = p_dia then
        v_total := v_total + public.lembrete_cultura('cultura_visao', v_visao, p_dia, '08:00',
          'A ICB Caçador faz ' || v_anos || case when v_anos = 1 then ' ano' else ' anos' end || ' hoje! 🎉',
          'Nossa visão: ' || coalesce(v_texto_visao, ''));
      end if;
    end if;
    for d in select * from jsonb_array_elements(coalesce(v_cfg -> 'datas', '[]')) loop
      if (d ->> 'data')::date = p_dia then
        v_total := v_total + public.lembrete_cultura('cultura_visao', v_visao, p_dia, '08:00',
          d ->> 'titulo', 'Nossa visão: ' || coalesce(v_texto_visao, ''));
      end if;
    end loop;
  end if;
  return v_total;
end $$;

-- ---------------------------------------------------------------------
-- Tela do ADM
-- ---------------------------------------------------------------------
create or replace function public.lembretes_cultura()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := public.hoje_local(); v_seg date; v_qui date;
begin
  if not public.tem_permissao('cultura', 'lembretes') then
    raise exception 'Você não tem permissão para configurar os lembretes de cultura.' using errcode = '42501';
  end if;
  v_seg := v_hoje + ((8 - extract(isodow from v_hoje)::int) % 7);
  v_qui := v_hoje + ((11 - extract(isodow from v_hoje)::int) % 7);
  return jsonb_build_object(
    'config', public.config_lembretes_cultura(),
    'proximo_valor', (select jsonb_build_object('data', v_seg, 'id', c.id, 'titulo', c.titulo)
                        from public.cultura_conteudos c where c.id = public.cultura_da_semana('valor', v_seg)),
    'proxima_frase', (select jsonb_build_object('data', v_qui, 'id', c.id, 'titulo', c.titulo)
                        from public.cultura_conteudos c where c.id = public.cultura_da_semana('caracteristica', v_qui)),
    'enviados', coalesce((select jsonb_agg(jsonb_build_object('titulo', n.titulo, 'quando', n.criada_para,
                                                              'status', n.status, 'enviados', n.enviados)
                                           order by n.criada_para desc)
                            from (select * from public.notificacoes
                                   where origem in ('cultura_valor', 'cultura_frase', 'cultura_visao')
                                   order by criada_para desc limit 8) n), '[]'));
end $$;

create or replace function public.salvar_lembretes_cultura(p_config jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_novo jsonb; v_datas jsonb := '[]'; d jsonb; v_data date; v_titulo text; v_fundacao date;
begin
  if not public.tem_permissao('cultura', 'lembretes') then
    raise exception 'Você não tem permissão para configurar os lembretes de cultura.' using errcode = '42501';
  end if;
  if coalesce(p_config ->> 'publico', 'todos') not in ('todos', 'membros', 'lideranca') then
    raise exception 'Escolha para quem enviar: igreja toda, membros ou liderança.';
  end if;
  v_fundacao := nullif(p_config ->> 'aniversario_igreja', '')::date;
  if v_fundacao > public.hoje_local() then
    raise exception 'A data de fundação não pode ser no futuro.';
  end if;
  if jsonb_array_length(coalesce(p_config -> 'datas', '[]')) > 30 then
    raise exception 'Cadastre no máximo 30 datas especiais.';
  end if;
  for d in select * from jsonb_array_elements(coalesce(p_config -> 'datas', '[]')) loop
    v_data := nullif(d ->> 'data', '')::date;
    v_titulo := trim(coalesce(d ->> 'titulo', ''));
    if v_data is null then raise exception 'Informe a data de cada lembrete especial.'; end if;
    if length(v_titulo) not between 1 and 80 then
      raise exception 'Cada data especial precisa de um título (até 80 letras).';
    end if;
    v_datas := v_datas || jsonb_build_object('data', v_data, 'titulo', v_titulo);
  end loop;
  select coalesce(jsonb_agg(x order by x ->> 'data'), '[]') into v_datas from jsonb_array_elements(v_datas) x;

  v_novo := jsonb_build_object(
    'ativo', coalesce((p_config ->> 'ativo')::boolean, true),
    'publico', coalesce(p_config ->> 'publico', 'todos'),
    'aniversario_igreja', v_fundacao,
    'datas', v_datas);
  insert into public.configuracoes (chave, valor, publico) values ('lembretes_cultura', v_novo, false)
  on conflict (chave) do update set valor = excluded.valor;

  -- O que ainda não saiu é refeito com a configuração nova
  update public.notificacoes set status = 'cancelada'
   where origem in ('cultura_valor', 'cultura_frase', 'cultura_visao') and status = 'agendada';
  perform public.agendar_lembretes_cultura();
  return v_novo;
end $$;

-- ---------------------------------------------------------------------
-- Agendamento diário: 06:00 em Caçador (09:00 UTC)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lembretes-cultura', '0 9 * * *', 'select public.agendar_lembretes_cultura()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on function
  public.cultura_da_semana(text, date), public.config_lembretes_cultura(), public.primeira_frase(text, int),
  public.lembrete_cultura(text, uuid, date, time, text, text), public.agendar_lembretes_cultura(date),
  public.lembretes_cultura(), public.salvar_lembretes_cultura(jsonb)
from public, anon;
revoke execute on function
  public.config_lembretes_cultura(), public.lembrete_cultura(text, uuid, date, time, text, text),
  public.agendar_lembretes_cultura(date)
from authenticated;
grant execute on function
  public.cultura_da_semana(text, date), public.lembretes_cultura(), public.salvar_lembretes_cultura(jsonb)
to authenticated;
