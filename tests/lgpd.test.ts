// LGPD: "baixar meus dados" traz tudo o que é da pessoa e a exclusão não deixa textos para trás.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
const ids: Record<string, string> = {};
const FOTO = '11111111-1111-4111-8111-111111111111.jpg';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return (await db.query<T>(sql, params)).rows;
}
const novo = async (sql: string, params: unknown[] = []) => (await sistema<{ id: string }>(`${sql} returning id`, params))[0].id;

/** Toda linha do banco que ainda contém o texto, em qualquer coluna de qualquer tabela. */
async function ondeAparece(texto: string) {
  const tabelas = await sistema<{ t: string }>(`select tablename t from pg_tables where schemaname = 'public'`);
  const achou: string[] = [];
  for (const { t } of tabelas) {
    const [{ n }] = await sistema(`select count(*)::int n from public."${t}" x where to_jsonb(x)::text ilike $1`, [`%${texto}%`]);
    if (n) achou.push(t);
  }
  return achou.sort();
}

beforeAll(async () => {
  db = await criarBanco();
  const nomes: Record<string, string> = { ana: 'Ana Segredo', beto: 'Beto Amigo', adm: 'Adm Geral', pastor: 'Pastor Silas', duda: 'Duda Discípula' };
  for (const [k, nome] of Object.entries(nomes)) {
    u[k] = await criarUsuario(db, `${k}@exemplo.com`, nome);
    p[k] = (await sistema('select id from pessoas where auth_user_id = $1', [u[k]]))[0].id;
  }
  await sistema(`update pessoas set papel = 'membro' where id = any($1)`, [[p.ana, p.beto, p.duda]]);
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);

  // A Ana usa o app inteiro; todo texto dela tem a palavra SIGILO
  const ana = p.ana;
  await sistema(`insert into pessoa_saude (pessoa_id, alergias) values ($1, 'SIGILO alergia')`, [ana]);
  const dev = await novo(`insert into devocionais (data, titulo, texto) values (hoje_local(), 'Devocional', 'Texto')`);
  await sistema(`insert into devocional_reflexoes (pessoa_id, devocional_id, texto) values ($1, $2, 'SIGILO reflexão')`, [ana, dev]);
  const min = await novo(`insert into ministracoes (data_culto, titulo) values (hoje_local() - extract(dow from hoje_local())::int, 'Mensagem')`);
  await sistema(`insert into anotacoes_ministracao (pessoa_id, ministracao_id, texto) values ($1, $2, 'SIGILO anotação')`, [ana, min]);
  const plano = (await sistema(`select id from planos_leitura where ativo limit 1`))[0].id;
  await sistema(`insert into plano_participantes (plano_id, pessoa_id) values ($1, $2)`, [plano, ana]);
  await sistema(`insert into leituras_feitas (pessoa_id, plano_id, dia) values ($1, $2, 1)`, [ana, plano]);
  await como('ana', `select salvar_meta(null, jsonb_build_object('ano', extract(year from hoje_local())::int, 'pilar', 'deus', 'titulo', 'SIGILO meta', 'passos', '[{"titulo":"SIGILO passo"}]'::jsonb))`);

  ids.pedido = await novo(`insert into pedidos_oracao (pessoa_id, texto, visibilidade) values ($1, 'SIGILO oração', 'lideranca')`, [ana]);
  ids.pedidoBeto = await novo(`insert into pedidos_oracao (pessoa_id, texto, visibilidade) values ($1, 'Pedido do Beto', 'igreja')`, [p.beto]);
  await sistema(`insert into oracoes (pedido_id, pessoa_id) values ($1, $2)`, [ids.pedidoBeto, ana]);
  ids.post = await novo(`insert into posts (autor_id, texto, fotos) values ($1, 'SIGILO post', array[$2])`, [ana, `${ana}/${FOTO}`]);
  ids.postBeto = await novo(`insert into posts (autor_id, texto) values ($1, 'Post do Beto')`, [p.beto]);
  await sistema(`insert into post_comentarios (post_id, autor_id, texto) values ($1, $2, 'SIGILO comentário')`, [ids.postBeto, ana]);
  ids.conversa = await novo(`insert into conversas (pessoa_a, pessoa_b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))`, [ana, p.beto]);
  await sistema(`insert into mensagens (conversa_id, autor_id, texto) values ($1, $2, 'SIGILO mensagem'), ($1, $3, 'Oi do Beto')`, [ids.conversa, ana, p.beto]);

  const disc = await novo(`insert into discipulados (discipulador_id, discipulo_id) values ($1, $2)`, [p.beto, ana]);
  await sistema(`insert into discipulado_encontros (discipulado_id, data, tema, conversa, proximos_passos) values ($1, hoje_local(), 'SIGILO tema', 'SIGILO conversa', 'SIGILO passos')`, [disc]);
  ids.discDuda = await novo(`insert into discipulados (discipulador_id, discipulo_id) values ($1, $2)`, [ana, p.duda]);
  await sistema(`insert into discipulado_encontros (discipulado_id, data, conversa) values ($1, hoje_local(), 'Encontro da Duda')`, [ids.discDuda]);
  ids.visita = await novo(`insert into raizes_visitantes (nome, celular, pedido_oracao, observacoes, origem, pessoa_id) values ('Ana Segredo', '49988887777', 'SIGILO pedido', 'SIGILO observação', 'cartao', $1)`, [ana]);
  await sistema(`insert into raizes_contatos (visitante_id, tipo, anotacao) values ($1, 'ligacao', 'SIGILO contato')`, [ids.visita]);

  const curso = await novo(`insert into cursos (nome, proposito) values ('Raízes', (enum_range(null::proposito))[1])`);
  const turma = await novo(`insert into turmas (curso_id, nome) values ($1, 'Turma 1')`, [curso]);
  ids.matricula = await novo(`insert into matriculas (turma_id, pessoa_id) values ($1, $2)`, [turma, ana]);
  const quest = await novo(`insert into questionarios (curso_id, titulo) values ($1, 'Prova')`, [curso]);
  await sistema(`insert into tentativas (questionario_id, matricula_id, numero, respostas, nota, status) values ($1, $2, 1, '{"a":"SIGILO resposta"}', 80, 'corrigida')`, [quest, ids.matricula]);

  const ministerio = (await sistema(`select id from grupos where tipo = 'ministerio' limit 1`))[0].id;
  const funcao = await novo(`insert into escala_funcoes (grupo_id, nome) values ($1, 'Apoio')`, [ministerio]);
  await sistema(`insert into escalas (funcao_id, data, pessoa_id, status, motivo, publicada) values
    ($1, hoje_local() + 7, $2, 'pendente', '', true), ($1, hoje_local() - 7, $2, 'recusou', 'SIGILO motivo', true)`, [funcao, ana]);
  await sistema(`insert into indisponibilidades (pessoa_id, de, ate, motivo) values ($1, hoje_local(), hoje_local(), 'SIGILO viagem')`, [ana]);
  const musica = await novo(`insert into musicas (titulo) values ('Hino')`);
  await sistema(`insert into musica_notas (musica_id, pessoa_id, texto) values ($1, $2, 'SIGILO nota')`, [musica, ana]);

  const evento = await novo(`insert into eventos (titulo, tipo, proposito, inicio, fim, publico) values ('Retiro', 'evento', 'comunhao', now() + interval '10 days', now() + interval '11 days', 'todos')`);
  ids.inscricao = await novo(`insert into inscricoes (evento_id, responsavel_id, valor_total, pagamento, comprovante, respostas) values ($1, $2, 150, 'pago', 'x/recibo.jpg', '{"camiseta":"SIGILO tamanho"}')`, [evento, ana]);
  await sistema(`insert into inscricao_pessoas (inscricao_id, pessoa_id, nome) values ($1, $2, 'Ana Segredo'), ($1, null, 'Primo SIGILO')`, [ids.inscricao, ana]);
  await sistema(`insert into push_inscricoes (pessoa_id, endpoint, p256dh, auth, aparelho) values ($1, 'https://push.exemplo/1', 'k', 'a', 'Celular SIGILO')`, [ana]);
  await sistema(`insert into notificacoes (titulo, corpo, publico, pessoas) values ('Trilho', 'Ana Segredo avisou que já fez', 'pessoas', $1)`, [[p.pastor]]);
  ids.avisoDois = await novo(`insert into notificacoes (titulo, publico, pessoas) values ('Ensaio', 'pessoas', $1)`, [[ana, p.beto]]);
}, 60_000);

describe('Baixar meus dados', () => {
  it('traz o que a pessoa escreveu e registrou em cada parte do app', async () => {
    const d = (await como('ana', 'select meus_dados() d'))[0].d;
    const texto = JSON.stringify(d);
    for (const t of ['alergia', 'reflexão', 'anotação', 'meta', 'passo', 'oração', 'post', 'comentário', 'mensagem',
      'pedido', 'resposta', 'motivo', 'viagem', 'nota', 'tamanho']) expect(texto).toContain(`SIGILO ${t}`);
    expect(d.planos_leitura[0].dias_lidos).toHaveLength(1);
    expect(d.planos_leitura[0].participa_desde).toBeTruthy();
    expect(d.mensagens_enviadas).toEqual([expect.objectContaining({ para: 'Beto Amigo', texto: 'SIGILO mensagem' })]);
    expect(d.cursos[0]).toMatchObject({ curso: 'Raízes', status: 'ativa' });
    expect(d.escalas).toHaveLength(2);
    expect(d.inscricoes[0]).toMatchObject({ evento: 'Retiro', pagamento: 'pago' });
    expect(d.notificacoes.aparelhos).toHaveLength(1);
  });
  it('não traz o que é de outra pessoa nem as anotações da liderança', async () => {
    const texto = JSON.stringify((await como('ana', 'select meus_dados() d'))[0].d);
    for (const t of ['Oi do Beto', 'Post do Beto', 'Pedido do Beto', 'Encontro da Duda', 'SIGILO conversa', 'SIGILO observação', 'SIGILO contato', 'push.exemplo'])
      expect(texto).not.toContain(t);
    const beto = JSON.stringify((await como('beto', 'select meus_dados() d'))[0].d);
    expect(beto).not.toContain('SIGILO');
    await expect(como(null, 'select meus_dados()')).rejects.toThrow();
  });
});

describe('Excluir o cadastro', () => {
  it('trocar o próprio nome não apaga nada', async () => {
    await como('beto', `update pessoas set nome = 'Cadastro removido' where id = $1`, [p.beto]).catch(() => undefined);
    expect(await sistema('select 1 from posts where id = $1', [ids.postBeto])).toHaveLength(1);
    await sistema(`update pessoas set nome = 'Beto Amigo' where id = $1`, [p.beto]);
  });
  it('só o ADM lista e enxerga as fotos, e só depois do pedido de exclusão', async () => {
    const foto = `${p.ana}/${FOTO}`;
    await expect(como('beto', 'select fotos_da_pessoa($1)', [p.ana])).rejects.toThrow(/permissão/);
    await expect(como('pastor', 'select fotos_da_pessoa($1)', [p.ana])).rejects.toThrow(/permissão/);
    expect((await como('adm', 'select fotos_da_pessoa($1) f', [p.ana]))[0].f).toEqual([foto]);
    const avulsa = `${p.ana}/22222222-2222-4222-8222-222222222222.jpg`;
    expect((await como('adm', 'select ve_foto_mural($1) v', [avulsa]))[0].v).toBe(false);
    await como('ana', 'select pedir_exclusao()');
    expect((await como('adm', 'select ve_foto_mural($1) v', [avulsa]))[0].v).toBe(true);
    expect((await como('beto', 'select ve_foto_mural($1) v', [avulsa]))[0].v).toBe(false);
  });
  it('as funções internas não ficam abertas para o app', async () => {
    await expect(como('adm', `select apagar_dados_pessoa($1, 'x')`, [p.ana])).rejects.toThrow(/permission denied/);
    await expect(como(null, 'select fotos_da_pessoa($1)', [p.ana])).rejects.toThrow(/permission denied/);
  });
  it('não sobra nenhum texto nem o nome da pessoa em nenhuma tabela', async () => {
    expect((await ondeAparece('SIGILO')).length).toBeGreaterThan(15);
    await como('adm', 'select anonimizar_pessoa($1)', [p.ana]);
    expect(await ondeAparece('SIGILO')).toEqual([]);
    expect(await ondeAparece('Ana Segredo')).toEqual([]);
    expect(await ondeAparece('49988887777')).toEqual([]);
    expect(await ondeAparece('ana@exemplo.com')).toEqual([]);
  });
  it('o que é dos outros continua', async () => {
    expect(await sistema('select 1 from posts where id = $1', [ids.postBeto])).toHaveLength(1);
    const m = await sistema('select texto, apagada from mensagens where conversa_id = $1 order by texto', [ids.conversa]);
    expect(m).toEqual([{ texto: '', apagada: true }, { texto: 'Oi do Beto', apagada: false }]);
    expect((await sistema('select conversa from discipulado_encontros where discipulado_id = $1', [ids.discDuda]))[0].conversa).toBe('Encontro da Duda');
    expect((await sistema('select pessoas from notificacoes where id = $1', [ids.avisoDois]))[0].pessoas).toEqual([p.beto]);
  });
  it('ficam só registros sem identificação', async () => {
    expect((await sistema('select valor_total::int v, pagamento, comprovante from inscricoes where id = $1', [ids.inscricao]))[0])
      .toEqual({ v: 150, pagamento: 'pago', comprovante: 'x/recibo.jpg' });
    expect((await sistema('select nome from inscricao_pessoas where inscricao_id = $1 order by nome', [ids.inscricao])).map((x) => x.nome))
      .toEqual(['Cadastro removido', 'Convidado']);
    expect((await sistema('select nota from tentativas where matricula_id = $1', [ids.matricula]))[0].nota).toBe(80);
    expect((await sistema('select count(*)::int n from discipulados where fim is null'))[0].n).toBe(0);
    expect((await sistema('select count(*)::int n from escalas where pessoa_id = $1 and data >= hoje_local()', [p.ana]))[0].n).toBe(0);
    expect((await sistema('select etapa from raizes_visitantes where id = $1', [ids.visita]))[0].etapa).toMatch(/arquivado|membro/);
    expect((await sistema(`select detalhe from auditoria where acao = 'anonimizar'`))[0].detalhe).toMatch(/LGPD/);
  });
  it('os filhos que saem junto também têm a saúde e os responsáveis apagados', async () => {
    await sistema(`select set_config('icb.sistema', '1', false)`);
    const filho = await novo(`insert into pessoas (nome, crianca, nascimento) values ('Filho Pequeno', true, '2020-01-01')`);
    const fam = await novo(`insert into familias (nome) values ('Discípula')`);
    await sistema(`insert into familia_membros (familia_id, pessoa_id, papel, status) values ($1, $2, 'responsavel', 'ativo'), ($1, $3, 'filho', 'ativo')`, [fam, p.duda, filho]);
    await sistema(`insert into pessoa_saude (pessoa_id, alergias) values ($1, 'RESERVADO amendoim')`, [filho]);
    await sistema(`insert into responsaveis_autorizados (crianca_id, nome, telefone) values ($1, 'RESERVADO Avô', '49911112222')`, [filho]);
    await sistema(`select set_config('icb.sistema', '', false)`);
    await como('adm', 'select anonimizar_pessoa($1)', [p.duda]);
    expect(await ondeAparece('RESERVADO')).toEqual([]);
    expect(await ondeAparece('Filho Pequeno')).toEqual([]);
  });
});

describe('Tabelas novas', () => {
  // Criou uma tabela com dado de pessoa? Trate em apagar_dados_pessoa() e meus_dados() e inclua aqui.
  it('toda tabela ligada a pessoas já foi avaliada', async () => {
    const r = await sistema<{ t: string }>(`select distinct conrelid::regclass::text t from pg_constraint
      where contype = 'f' and confrelid = 'pessoas'::regclass and confdeltype = 'c' order by 1`);
    expect(r.map((x) => x.t)).toEqual([
      'aconselhamento_conselheiros', 'aconselhamento_pedidos', 'anotacoes_ministracao', 'consentimentos', 'conversa_estado', 'conversas', 'devocional_reflexoes', 'discipulados',
      'escalas', 'familia_membros', 'funcoes', 'gc_presencas', 'grupo_membros', 'indisponibilidades', 'inscricoes',
      'kids_presencas', 'leituras_feitas', 'matriculas', 'mensagens', 'meta_revisoes', 'metas', 'musica_notas', 'negocios',
      'notificacao_entregas', 'oracoes', 'pedidos_oracao', 'pessoa_requisitos', 'pessoa_saude', 'plano_participantes',
      'post_comentarios', 'post_reacoes', 'posts', 'preferencias_notificacao', 'presencas', 'push_inscricoes',
      'responsaveis_autorizados', 'trilho_aprovacoes', 'trocas_escala', 'turma_professores',
    ]);
  });
});
