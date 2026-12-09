// Fase 1C, Etapa 2: inscrições em eventos e conferência manual do Pix.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let filho = '';
let bebe = '';
let retiro = '';
let gratis = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const inscrever = (quem: string, ev: string, pessoas: string[], convidados: unknown[] = [], respostas = {}) =>
  como(quem, 'select inscrever($1, $2, $3, $4) id', [ev, pessoas, JSON.stringify(convidados), JSON.stringify(respostas)])
    .then((r) => r.rows[0].id as string);
const info = async (quem: string, ev: string) => (await como(quem, 'select inscricao_info($1) i', [ev])).rows[0].i;

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'organizador', 'tesoureiro', 'ana', 'caio', 'bia', 'visitante'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id <> $1`, [p.visitante]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`insert into funcoes (pessoa_id, funcao) values ($1, 'tesoureiro')`, [p.tesoureiro]);
  // família: Ana e Caio (casal), um filho de 10 anos e uma bebê
  const fam = (await sistema(`insert into familias (nome) values ('Família Teste') returning id`))[0].id;
  filho = (await sistema(`insert into pessoas (nome, nascimento, crianca, papel) values ('Theo', current_date - interval '10 years', true, 'visitante') returning id`))[0].id;
  bebe = (await sistema(`insert into pessoas (nome, nascimento, crianca, papel) values ('Lara', current_date - interval '2 years', true, 'visitante') returning id`))[0].id;
  for (const [pid, papel] of [[p.ana, 'responsavel'], [p.caio, 'responsavel'], [filho, 'filho'], [bebe, 'filho']]) {
    await sistema(`insert into familia_membros (familia_id, pessoa_id, papel) values ($1, $2, $3)`, [fam, pid, papel]);
  }
  retiro = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim, criado_por, avisar, inscricoes, vagas,
                             valor_adulto, valor_crianca, idade_crianca, perguntas)
     values ('Retiro', 'evento', 'comunhao', now() + interval '20 days', now() + interval '22 days', $1, false, true, 6,
             150, 60, 3, '[{"id":"camiseta","texto":"Tamanho da camiseta","obrigatoria":true},{"id":"obs","texto":"Observação"}]')
     returning id`, [p.organizador]))[0].id;
  gratis = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim, avisar, inscricoes)
     values ('Café', 'evento', 'comunhao', now() + interval '5 days', now() + interval '5 days 2 hours', false, true) returning id`))[0].id;
}, 60_000);

describe('Inscrições', () => {
  it('mostra a família com quem é criança na data do evento', async () => {
    const i = await info('ana', retiro);
    expect(i.aberta).toBe(true);
    expect(i.restantes).toBe(6);
    expect(i.familia.map((x: any) => [x.nome, x.eu, x.crianca])).toEqual([
      ['ana', true, false], ['caio', false, false], ['Lara', false, true], ['Theo', false, false],
    ]);
    expect(i.gere).toBe(false);
  });

  it('calcula adulto + criança (até a idade definida) e convidados', async () => {
    await expect(inscrever('ana', retiro, [p.ana])).rejects.toThrow(/Tamanho da camiseta/);
    await expect(inscrever('ana', retiro, [p.bia], [], { camiseta: 'M' })).rejects.toThrow(/sua família/);
    const id = await inscrever('ana', retiro, [p.ana, p.caio, filho, bebe], [{ nome: 'Vó Maria' }, { nome: 'Pedrinho', crianca: true }],
      { camiseta: 'M', inventada: 'x' });
    const r = (await como('ana', 'select valor_total, pagamento, respostas from inscricoes where id = $1', [id])).rows[0];
    // 150 × 4 adultos (Ana, Caio, Theo com 10 anos, Vó Maria) + 60 × 2 crianças (Lara, Pedrinho)
    expect(Number(r.valor_total)).toBe(720);
    expect(r.pagamento).toBe('pendente');
    expect(r.respostas).toEqual({ camiseta: 'M' });
    await expect(inscrever('ana', retiro, [p.ana], [], { camiseta: 'M' })).rejects.toThrow(/já tem uma inscrição/);
    await expect(inscrever('caio', retiro, [p.caio], [], { camiseta: 'G' })).rejects.toThrow(/já está inscrito/);
  });

  it('vagas esgotadas encerram', async () => {
    expect((await info('bia', retiro)).restantes).toBe(0);
    await expect(inscrever('bia', retiro, [p.bia], [], { camiseta: 'P' })).rejects.toThrow(/vagas/);
  });

  it('gratuito, visitante pode, e prazo encerrado bloqueia', async () => {
    const id = await inscrever('visitante', gratis, [p.visitante]);
    expect((await como('visitante', 'select pagamento from inscricoes where id = $1', [id])).rows[0].pagamento).toBe('gratis');
    await sistema(`update eventos set inscricao_ate = now() - interval '1 minute' where id = $1`, [gratis]);
    expect((await info('bia', gratis)).aberta).toBe(false);
    await expect(inscrever('bia', gratis, [p.bia])).rejects.toThrow(/encerradas/);
  });

  it('confere pagamento: tesouraria, pastor e quem gere; membro não', async () => {
    const [{ id }] = await sistema(`select id from inscricoes where evento_id = $1`, [retiro]);
    await expect(como('bia', 'select marcar_pagamento($1, true)', [id])).rejects.toThrow(/tesouraria/);
    await expect(como('ana', 'select marcar_pagamento($1, true)', [id])).rejects.toThrow(/tesouraria/);
    expect((await como('organizador', 'select inscritos_evento($1) l', [retiro])).rows[0].l).toHaveLength(1);
    expect((await como('bia', 'select inscritos_evento($1) l', [retiro])).rows[0].l).toBeNull();
    expect((await como('tesoureiro', 'select * from pagamentos_a_conferir()')).rows.map((x) => x.inscricao_id)).toEqual([id]);
    await como('tesoureiro', 'select marcar_pagamento($1, true, $2, $3)', [id, `${id}/comprovante.jpg`, 'Pix de Caio']);
    await expect(como('tesoureiro', 'select marcar_pagamento($1, true, $2)', [id, 'outra/coisa.jpg'])).rejects.toThrow(/Comprovante/);
    const r = (await sistema(`select pagamento, pago_por, comprovante, obs_pagamento from inscricoes where id = $1`, [id]))[0];
    expect(r).toEqual({ pagamento: 'pago', pago_por: p.tesoureiro, comprovante: `${id}/comprovante.jpg`, obs_pagamento: 'Pix de Caio' });
    const n = await sistema(`select titulo, pessoas, origem from notificacoes where origem = 'inscricao'`);
    expect(n).toEqual([{ titulo: 'Pagamento confirmado ✓', pessoas: [p.ana], origem: 'inscricao' }]);
    expect((await sistema(`select categoria_notificacao('inscricao') c`))[0].c).toBe('agenda');
    expect((await info('ana', retiro)).minha.pagamento).toBe('pago');
  });

  it('cancelar: quem se inscreveu (se não pago) ou quem gere', async () => {
    const [{ id }] = await sistema(`select id from inscricoes where evento_id = $1`, [retiro]);
    await expect(como('ana', 'select cancelar_inscricao($1)', [id])).rejects.toThrow(/tesouraria/);
    await como('organizador', 'select cancelar_inscricao($1)', [id]);
    expect((await info('bia', retiro)).restantes).toBe(6);
    const novo = await inscrever('bia', retiro, [p.bia], [], { camiseta: 'P' });
    await como('bia', 'select cancelar_inscricao($1)', [novo]);
    expect((await sistema(`select status from inscricoes where id = $1`, [novo]))[0].status).toBe('cancelada');
  });

  it('alertas de saúde: só quem gere o evento, com consentimento, e fica na auditoria', async () => {
    await inscrever('ana', retiro, [p.ana, filho], [], { camiseta: 'M' });
    await sistema(`insert into consentimentos (pessoa_id, tipo, aceito) values ($1, 'saude', true)`, [filho]);
    await sistema(`insert into pessoa_saude (pessoa_id, alergias) values ($1, 'Amendoim')`, [filho]);
    await sistema(`insert into pessoa_saude (pessoa_id, alergias) values ($1, 'Camarão')`, [p.ana]); // sem consentimento
    await expect(como('ana', 'select * from alertas_saude_evento($1)', [retiro])).rejects.toThrow(/gere o evento/);
    const a = (await como('organizador', 'select * from alertas_saude_evento($1)', [retiro])).rows;
    expect(a.map((x) => [x.nome, x.alergias])).toEqual([['Theo', 'Amendoim']]);
    expect((await sistema(`select count(*)::int n from auditoria where tabela = 'pessoa_saude' and registro_id = $1`, [retiro]))[0].n).toBe(1);
  });

  it('ninguém escreve direto nas tabelas', async () => {
    await expect(como('ana', `update inscricoes set pagamento = 'pago'`)).rejects.toThrow(/permission denied/);
    await expect(como('ana', `insert into inscricao_pessoas (inscricao_id, nome) values (gen_random_uuid(), 'X')`)).rejects.toThrow(/permission denied/);
  });
});
