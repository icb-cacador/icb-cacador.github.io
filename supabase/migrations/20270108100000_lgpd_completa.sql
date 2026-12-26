-- =====================================================================
-- LGPD completa
--
-- "Baixar meus dados" passa a trazer tudo o que a pessoa escreveu ou registrou no app, e a
-- exclusão do cadastro passa a apagar também esses textos. Antes, só o cadastro, a saúde, a
-- família, os negócios e as metas eram tratados.
--
-- Na exclusão ficam só registros sem identificação (presenças, notas, valores de inscrições e
-- comprovantes, que são registro financeiro) e o histórico de consentimentos.
-- =====================================================================

-- Apaga ou limpa tudo o que é da pessoa. Só é chamada pelo gatilho da exclusão.
create or replace function public.apagar_dados_pessoa(p uuid, p_nome text)
returns void language plpgsql security definer set search_path = public as $$
declare v_visitas uuid[]; v_origens uuid[]; v_alvo uuid;
begin
  v_visitas := array(select id from public.raizes_visitantes where pessoa_id = p);
  -- Avisos que citam a pessoa ou o que ela escreveu
  v_origens := v_visitas
    || array(select id from public.pedidos_oracao where pessoa_id = p)
    || array(select id from public.posts where autor_id = p)
    || array(select distinct conversa_id from public.mensagens where autor_id = p)
    || array(select id from public.escalas where pessoa_id = p)
    || array(select id from public.trilho_aprovacoes where pessoa_id = p);
  delete from public.notificacoes
   where origem_id = any (v_origens) or pessoas = array[p]
      or (length(trim(p_nome)) >= 5 and strpos(trim(p_nome), ' ') > 0
          and strpos(titulo || ' ' || coalesce(corpo, ''), trim(p_nome)) > 0);
  update public.notificacoes set pessoas = array_remove(pessoas, p) where p = any (pessoas);
  delete from public.notificacao_entregas where pessoa_id = p;
  delete from public.push_inscricoes where pessoa_id = p;
  delete from public.preferencias_notificacao where pessoa_id = p;

  -- Vida devocional e metas
  delete from public.devocional_reflexoes where pessoa_id = p;
  delete from public.anotacoes_ministracao where pessoa_id = p;
  delete from public.leituras_feitas where pessoa_id = p;
  delete from public.plano_participantes where pessoa_id = p;
  delete from public.metas where pessoa_id = p;
  delete from public.meta_revisoes where pessoa_id = p;
  delete from public.meta_conversas where autor_id = p;
  update public.metas set compartilhada_com = null where compartilhada_com = p;

  -- Oração, mural e conversas (a mensagem vira "apagada", para a conversa do outro continuar)
  delete from public.pedidos_oracao where pessoa_id = p;
  delete from public.post_reacoes where pessoa_id = p;
  delete from public.post_comentarios where autor_id = p;
  delete from public.posts where autor_id = p;
  update public.mensagens set texto = '', apagada = true where autor_id = p and not apagada;
  delete from public.conversa_estado where pessoa_id = p;

  -- Discipulado: encerra e apaga o que foi anotado sobre a pessoa
  update public.discipulado_encontros e set tema = null, conversa = null, proximos_passos = null
    from public.discipulados d where d.id = e.discipulado_id and d.discipulo_id = p;
  update public.discipulados set fim = greatest(inicio, public.hoje_local())
   where fim is null and p in (discipulo_id, discipulador_id);

  -- Raízes: cartão do visitante e anotações dos contatos
  update public.raizes_contatos set anotacao = null where visitante_id = any (v_visitas);
  update public.raizes_visitantes set nome = 'Cadastro removido', celular = null, bairro_id = null,
    como_conheceu = null, pedido_oracao = null, observacoes = null,
    etapa = case when etapa = 'membro' then etapa else 'arquivado' end
   where id = any (v_visitas);

  -- Trilho e cursos: ficam a etapa e a nota, sem os textos
  update public.trilho_aprovacoes set comentario = null where pessoa_id = p;
  update public.tentativas t set respostas = '{}', correcoes = '{}'
    from public.matriculas m where m.id = t.matricula_id and m.pessoa_id = p;
  update public.matriculas set status = 'cancelada' where pessoa_id = p and status = 'ativa';

  -- Escalas: sai das próximas; as passadas ficam sem o motivo
  delete from public.escalas where pessoa_id = p and data >= public.hoje_local();
  update public.escalas set motivo = '' where pessoa_id = p and motivo <> '';
  update public.trocas_escala set motivo = '' where pedido_por = p and motivo <> '';
  delete from public.indisponibilidades where pessoa_id = p;
  delete from public.musica_notas where pessoa_id = p;

  -- Inscrições: ficam o valor e o comprovante (registro financeiro), sem nomes nem respostas
  update public.inscricao_pessoas set nome = 'Cadastro removido' where pessoa_id = p;
  update public.inscricao_pessoas ip set nome = 'Convidado'
    from public.inscricoes i where i.id = ip.inscricao_id and i.responsavel_id = p and ip.pessoa_id is null;
  update public.inscricoes set respostas = '{}', obs_pagamento = '',
    contato_nome = null, contato_celular = null, contato_email = null where responsavel_id = p;

  -- Saúde e Kids (quando quem sai é uma criança)
  delete from public.pessoa_saude where pessoa_id = p;
  delete from public.negocios where pessoa_id = p;
  delete from public.responsaveis_autorizados where crianca_id = p;
  update public.kids_presencas set retirado_por = null, saida_motivo = null where crianca_id = p;

  -- Cópias guardadas na auditoria: fica quem fez e quando, sem o conteúdo
  v_alvo := p;
  update public.auditoria set dados_antes = null, dados_depois = null
   where (dados_antes is not null or dados_depois is not null)
     and ((tabela = 'pessoas' and registro_id = v_alvo::text)
          or (tabela = 'raizes_visitantes' and registro_id = any (v_visitas::text[]))
          or v_alvo::text in (dados_antes ->> 'pessoa_id', dados_depois ->> 'pessoa_id',
                              dados_antes ->> 'crianca_id', dados_depois ->> 'crianca_id'));
  update public.auditoria set detalhe = null
   where registro_id = v_alvo::text and tabela in ('trilho_aprovacoes', 'familia_membros') and detalhe is not null;
end $$;

-- Vale para a pessoa e para os filhos que saem junto com ela. Só no modo sistema (dentro de
-- anonimizar_pessoa): ninguém apaga nada trocando o nome.
create or replace function public.pessoa_anonimizada_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.modo_sistema() then return null; end if;
  perform public.apagar_dados_pessoa(new.id, old.nome);
  return null;
end $$;

drop trigger pessoas_metas_anonimizado on public.pessoas;
drop function public.apagar_metas_anonimizado();
create trigger pessoas_dados_anonimizado after update of nome on public.pessoas
  for each row when (new.nome = 'Cadastro removido' and old.nome is distinct from new.nome)
  execute function public.pessoa_anonimizada_trg();

-- Fotos do mural: o app apaga os arquivos antes de excluir o cadastro (o banco não apaga arquivos)
create or replace function public.fotos_da_pessoa(p_pessoa uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tem_permissao('pessoas', 'anonimizar') then
    raise exception 'Você não tem permissão para excluir cadastros.' using errcode = '42501';
  end if;
  return coalesce((select array_agg(f) from public.posts po, unnest(po.fotos) f where po.autor_id = p_pessoa), '{}');
end $$;

-- Para apagar, o armazenamento exige poder ver: libera só as fotos de quem pediu a exclusão
create or replace function public.ve_foto_mural(p_nome text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eu() is not null
     and (split_part(p_nome, '/', 1) = public.eu()::text
          or exists (select 1 from public.posts po where po.fotos @> array[p_nome] and public.ve_post(po.id))
          or (public.tem_permissao('pessoas', 'anonimizar')
              and exists (select 1 from public.pessoas x where x.id::text = split_part(p_nome, '/', 1)
                            and x.exclusao_solicitada_em is not null)))
$$;

-- ---------------------------------------------------------------------
-- Baixar meus dados
-- ---------------------------------------------------------------------
create or replace function public.meus_dados()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eu uuid := public.eu();
begin
  if v_eu is null then raise exception 'Entre no app primeiro.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'gerado_em', now(),
    'cadastro', (select to_jsonb(p) - 'auth_user_id' from public.pessoas p where p.id = v_eu),
    'saude', (select to_jsonb(s) from public.pessoa_saude s where s.pessoa_id = v_eu),
    'consentimentos', coalesce((select jsonb_agg(to_jsonb(c) - 'registrado_por' order by c.criado_em)
                                from public.consentimentos c where c.pessoa_id = v_eu), '[]'),
    'familia', coalesce((select jsonb_agg(jsonb_build_object(
                           'familia', f.nome, 'pessoa', p.nome, 'papel', fm.papel, 'status', fm.status,
                           'nascimento', case when p.crianca then p.nascimento end))
                         from public.familia_membros meu
                         join public.familias f on f.id = meu.familia_id
                         join public.familia_membros fm on fm.familia_id = f.id
                         join public.pessoas p on p.id = fm.pessoa_id
                         where meu.pessoa_id = v_eu), '[]'),
    'grupos', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.nome, 'status', gm.status,
                           'entrou_em', gm.entrou_em, 'saiu_em', gm.saiu_em))
                        from public.grupo_membros gm join public.grupos g on g.id = gm.grupo_id
                        where gm.pessoa_id = v_eu), '[]'),
    'funcoes', coalesce((select jsonb_agg(jsonb_build_object('funcao', fu.funcao, 'grupo', g.nome,
                           'inicio', fu.inicio, 'fim', fu.fim))
                         from public.funcoes fu left join public.grupos g on g.id = fu.grupo_id
                         where fu.pessoa_id = v_eu), '[]'),
    'negocios', coalesce((select jsonb_agg(to_jsonb(n) - 'pessoa_id') from public.negocios n where n.pessoa_id = v_eu), '[]'),
    'metas', coalesce((select jsonb_agg(public.meta_json(m) order by m.ano, m.criada_em) from public.metas m where m.pessoa_id = v_eu), '[]'),
    'metas_revisoes', coalesce((select jsonb_agg(to_jsonb(r) - 'pessoa_id' order by r.ano, r.periodo desc)
                                from public.meta_revisoes r where r.pessoa_id = v_eu), '[]')
  ) || jsonb_build_object(
    'devocional_reflexoes', coalesce((select jsonb_agg(jsonb_build_object('data', d.data, 'devocional', d.titulo,
                                        'texto', r.texto, 'no_mural', r.post_id is not null) order by d.data)
                                      from public.devocional_reflexoes r join public.devocionais d on d.id = r.devocional_id
                                      where r.pessoa_id = v_eu), '[]'),
    'anotacoes_mensagem', coalesce((select jsonb_agg(jsonb_build_object('data', m.data_culto, 'mensagem', m.titulo,
                                      'texto', a.texto) order by m.data_culto)
                                    from public.anotacoes_ministracao a join public.ministracoes m on m.id = a.ministracao_id
                                    where a.pessoa_id = v_eu), '[]'),
    'planos_leitura', coalesce((select jsonb_agg(jsonb_build_object('plano', pl.nome,
                                  'participa_desde', (select pp.entrou_em from public.plano_participantes pp
                                                       where pp.plano_id = pl.id and pp.pessoa_id = v_eu),
                                  'dias_lidos', coalesce((select jsonb_agg(jsonb_build_object('dia', l.dia, 'feito_em', l.feito_em) order by l.dia)
                                                            from public.leituras_feitas l
                                                           where l.plano_id = pl.id and l.pessoa_id = v_eu), '[]')) order by pl.inicio)
                                from public.planos_leitura pl
                                where exists (select 1 from public.plano_participantes x where x.plano_id = pl.id and x.pessoa_id = v_eu)
                                   or exists (select 1 from public.leituras_feitas x where x.plano_id = pl.id and x.pessoa_id = v_eu)), '[]'),
    'pedidos_oracao', coalesce((select jsonb_agg(to_jsonb(o) - 'pessoa_id' order by o.criado_em)
                                from public.pedidos_oracao o where o.pessoa_id = v_eu), '[]'),
    'mural', coalesce((select jsonb_agg(jsonb_build_object('texto', po.texto, 'grupo', g.nome,
                         'fotos', cardinality(po.fotos), 'criado_em', po.criado_em) order by po.criado_em)
                       from public.posts po left join public.grupos g on g.id = po.grupo_id
                       where po.autor_id = v_eu), '[]'),
    'mural_comentarios', coalesce((select jsonb_agg(jsonb_build_object('texto', c.texto, 'criado_em', c.criado_em) order by c.criado_em)
                                   from public.post_comentarios c where c.autor_id = v_eu), '[]'),
    'mensagens_enviadas', coalesce((select jsonb_agg(jsonb_build_object('para', coalesce(g.nome, o.nome),
                                      'texto', ms.texto, 'criado_em', ms.criado_em) order by ms.criado_em)
                                    from public.mensagens ms join public.conversas cv on cv.id = ms.conversa_id
                                    left join public.grupos g on g.id = cv.grupo_id
                                    left join public.pessoas o on o.id = case when cv.pessoa_a = v_eu then cv.pessoa_b else cv.pessoa_a end
                                    where ms.autor_id = v_eu and not ms.apagada), '[]')
  ) || jsonb_build_object(
    -- O conteúdo dos encontros é da liderança (a pessoa também não o vê no app); saem as datas
    'discipulado', coalesce((select jsonb_agg(jsonb_build_object('discipulador', dr.nome, 'inicio', d.inicio, 'fim', d.fim,
                               'encontros', coalesce((select jsonb_agg(e.data order by e.data) from public.discipulado_encontros e
                                                       where e.discipulado_id = d.id), '[]')) order by d.inicio)
                             from public.discipulados d join public.pessoas dr on dr.id = d.discipulador_id
                             where d.discipulo_id = v_eu), '[]'),
    'trilho', coalesce((select jsonb_agg(jsonb_build_object('etapa', et.nome, 'requisito', rq.nome, 'status', pr.status, 'data', pr.data)
                                         order by et.ordem, rq.ordem)
                        from public.pessoa_requisitos pr join public.trilho_requisitos rq on rq.id = pr.requisito_id
                        join public.trilho_etapas et on et.id = rq.etapa_id where pr.pessoa_id = v_eu), '[]'),
    'cursos', coalesce((select jsonb_agg(jsonb_build_object('curso', c.nome, 'turma', t.nome, 'status', m.status,
                          'inscrito_em', m.inscrito_em, 'concluida_em', m.concluida_em, 'frequencia', m.frequencia,
                          'nota', m.nota, 'certificado', m.certificado,
                          'presencas', coalesce((select jsonb_agg(jsonb_build_object('aula', a.titulo, 'data', a.inicio, 'presente', pq.presente) order by a.inicio)
                                                   from public.presencas pq join public.aulas a on a.id = pq.aula_id
                                                  where a.turma_id = t.id and pq.pessoa_id = v_eu), '[]'),
                          'questionarios', coalesce((select jsonb_agg(jsonb_build_object('questionario', q.titulo, 'numero', te.numero,
                                                       'nota', te.nota, 'respostas', te.respostas, 'enviada_em', te.enviada_em) order by te.enviada_em)
                                                       from public.tentativas te join public.questionarios q on q.id = te.questionario_id
                                                      where te.matricula_id = m.id), '[]')) order by m.inscrito_em)
                        from public.matriculas m join public.turmas t on t.id = m.turma_id join public.cursos c on c.id = t.curso_id
                        where m.pessoa_id = v_eu), '[]'),
    'presencas_grupo', coalesce((select jsonb_agg(jsonb_build_object('grupo', g.nome, 'semana', gr.semana) order by gr.semana)
                                 from public.gc_presencas gp join public.gc_relatorios gr on gr.id = gp.relatorio_id
                                 join public.grupos g on g.id = gr.grupo_id where gp.pessoa_id = v_eu), '[]'),
    'escalas', coalesce((select jsonb_agg(jsonb_build_object('data', s.data, 'funcao', ef.nome, 'ministerio', g.nome,
                           'status', s.status, 'motivo', s.motivo) order by s.data)
                         from public.escalas s join public.escala_funcoes ef on ef.id = s.funcao_id
                         join public.grupos g on g.id = ef.grupo_id
                         where s.pessoa_id = v_eu and s.publicada), '[]'),
    'indisponibilidades', coalesce((select jsonb_agg(jsonb_build_object('de', i.de, 'ate', i.ate, 'motivo', i.motivo) order by i.de)
                                    from public.indisponibilidades i where i.pessoa_id = v_eu), '[]'),
    'anotacoes_musicas', coalesce((select jsonb_agg(jsonb_build_object('musica', mu.titulo, 'texto', n.texto) order by mu.titulo)
                                   from public.musica_notas n join public.musicas mu on mu.id = n.musica_id
                                   where n.pessoa_id = v_eu), '[]'),
    'inscricoes', coalesce((select jsonb_agg(jsonb_build_object('evento', ev.titulo, 'data', ev.inicio, 'status', i.status,
                              'valor_total', i.valor_total, 'pagamento', i.pagamento, 'respostas', i.respostas,
                              'pessoas', (select jsonb_agg(ip.nome order by ip.nome) from public.inscricao_pessoas ip where ip.inscricao_id = i.id))
                              order by i.criado_em)
                            from public.inscricoes i join public.eventos ev on ev.id = i.evento_id
                            where i.responsavel_id = v_eu), '[]'),
    'cartao_visitante', coalesce((select jsonb_agg(jsonb_build_object('nome', v.nome, 'celular', v.celular, 'primeira_vez', v.primeira_vez,
                                    'como_conheceu', v.como_conheceu, 'quer_gc', v.quer_gc, 'pedido_oracao', v.pedido_oracao,
                                    'consentiu_em', v.consentiu_em, 'criado_em', v.criado_em) order by v.criado_em)
                                  from public.raizes_visitantes v where v.pessoa_id = v_eu), '[]'),
    'notificacoes', jsonb_build_object(
      'preferencias', (select to_jsonb(pn) - 'pessoa_id' from public.preferencias_notificacao pn where pn.pessoa_id = v_eu),
      'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('aparelho', pi.aparelho, 'criado_em', pi.criado_em) order by pi.criado_em)
                             from public.push_inscricoes pi where pi.pessoa_id = v_eu), '[]'))
  );
end $$;

revoke execute on function public.apagar_dados_pessoa(uuid, text), public.pessoa_anonimizada_trg(),
  public.fotos_da_pessoa(uuid) from public, anon, authenticated;
grant execute on function public.fotos_da_pessoa(uuid) to authenticated;
