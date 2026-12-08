// Fase 1B, Etapa 1: avisos oficiais por grupo e preferências de notificação (silêncio e categorias).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let rede = '';
let gcA = '';
let gcB = '';
let louvor = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
async function servico<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  await db.exec('set role service_role');
  try { return (await db.query<T>(sql, params)).rows; } finally { await db.exec('reset role'); }
}
const avisar = (quem: string, grupo: string | null, titulo: string, extra = '') =>
  como(quem, `insert into avisos (titulo, texto, grupo_id${extra ? ', ' + extra.split('=')[0] : ''})
              values ($1, 'Texto do aviso', $2${extra ? ', ' + extra.split('=')[1] : ''}) returning id`, [titulo, grupo]).then((r) => r.rows[0].id as string);
const notificacaoDo = async (aviso: string) => (await sistema(`select * from notificacoes where origem = 'aviso' and origem_id = $1`, [aviso]))[0];
const destinos = async (n: string) => (await servico(`select pessoa_id from push_destinos($1)`, [n])).map((d) => d.pessoa_id as string).sort();
const ids = (...nomes: string[]) => nomes.map((n) => p[n]).sort();

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'sup', 'liderA', 'ana', 'bia', 'liderB', 'caio', 'liderLouvor', 'davi', 'visitante'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n.toLowerCase()}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  rede = (await sistema(`select id from grupos where tipo = 'rede'`))[0].id;
  [gcA, gcB] = (await sistema(`select id from grupos where tipo = 'grupo_da_casa' order by nome limit 2`)).map((x) => x.id);
  louvor = (await sistema(`select id from grupos where nome = 'Louvor'`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor'), ($3, $4, 'lider'), ($5, $6, 'lider'), ($7, $8, 'lider')`,
    [p.sup, rede, p.liderA, gcA, p.liderB, gcB, p.liderLouvor, louvor]);
  for (const [g, x] of [[gcA, 'ana'], [gcA, 'bia'], [gcB, 'caio'], [louvor, 'davi']] as const) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [g, p[x]]);
  }
  // Todos com um aparelho e sem horário de silêncio (os testes não dependem da hora)
  for (const n of nomes) {
    await comoUsuario(db, u[n]);
    await db.query(`select salvar_push($1, 'k', 's', null)`, [`https://push.exemplo.com/${n}`]);
  }
  await sistema(`insert into preferencias_notificacao (pessoa_id, silencio) select id, false from pessoas`);
}, 60_000);

describe('Quem pode avisar quem', () => {
  it('líder avisa só o próprio GC; supervisor, a rede; pastor, todos', async () => {
    const meus = async (q: string) => (await como(q, 'select nome from grupos_que_posso_avisar()')).rows.map((r) => r.nome);
    expect(await meus('liderA')).toHaveLength(1);
    expect((await meus('sup')).length).toBeGreaterThanOrEqual(6); // rede + os 5 GCs
    expect((await meus('pastor')).length).toBeGreaterThan(8);      // inclui ministérios
    expect(await meus('ana')).toHaveLength(0);
  });
  it('membro não publica; líder não publica para outro GC nem para a igreja toda', async () => {
    await expect(avisar('ana', gcA, 'X')).rejects.toThrow(/row-level security/);
    await expect(avisar('liderA', gcB, 'X')).rejects.toThrow(/row-level security/);
    await expect(avisar('liderA', null, 'X')).rejects.toThrow(/row-level security/);
  });
});

describe('Aviso para um grupo', () => {
  let aviso = '';
  it('chega por push só aos participantes e à liderança do GC', async () => {
    aviso = await avisar('liderA', gcA, 'Encontro na quinta');
    const n = await notificacaoDo(aviso);
    expect(n).toMatchObject({ publico: 'grupo', grupo_id: gcA, titulo: 'Encontro na quinta', url: `#/avisos/${aviso}` });
    expect(n.corpo).toMatch(/ · Texto do aviso$/);
    expect(await destinos(n.id)).toEqual(ids('liderA', 'ana', 'bia', 'sup'));
  });
  it('só quem é do grupo (e quem pode avisá-lo) vê o aviso', async () => {
    for (const q of ['ana', 'liderA', 'sup', 'pastor']) expect((await como(q, 'select id from avisos_lista()')).rows.map((r) => r.id)).toContain(aviso);
    for (const q of ['caio', 'davi', 'visitante']) expect((await como(q, 'select id from avisos')).rows).toHaveLength(0);
  });
  it('aviso para a rede chega a todos os GCs dela, não ao Louvor', async () => {
    const r = await avisar('sup', rede, 'Reunião de líderes');
    const n = await notificacaoDo(r);
    expect(await destinos(n.id)).toEqual(ids('sup', 'liderA', 'ana', 'bia', 'liderB', 'caio'));
  });
  it('"só para a liderança": a rede avisa líderes e supervisor, não os participantes', async () => {
    const r = await avisar('sup', rede, 'Reunião de líderes', 'so_lideranca=true');
    const n = await notificacaoDo(r);
    expect(await destinos(n.id)).toEqual(ids('sup', 'liderA', 'liderB'));
    expect((await como('ana', 'select id from avisos where id = $1', [r])).rows).toHaveLength(0);
    expect((await como('liderB', 'select id from avisos where id = $1', [r])).rows).toHaveLength(1);
  });
  it('pastor avisa toda a liderança da igreja', async () => {
    const r = await avisar('pastor', null, 'Liderança geral', 'so_lideranca=true');
    expect(await destinos((await notificacaoDo(r)).id)).toEqual(ids('pastor', 'sup', 'liderA', 'liderB', 'liderLouvor'));
    expect((await como('davi', 'select id from avisos where id = $1', [r])).rows).toHaveLength(0);
  });
  it('aviso da igreja toda vai para todos', async () => {
    const r = await avisar('pastor', null, 'Culto especial');
    const n = await notificacaoDo(r);
    expect(n.publico).toBe('todos');
    expect((await destinos(n.id)).length).toBe(10);
    expect((await como('visitante', 'select titulo from avisos')).rows.map((x) => x.titulo)).toContain('Culto especial');
  });
});

describe('Agendar, editar e apagar', () => {
  it('aviso agendado só aparece na hora; editar reagenda o push', async () => {
    const r = await avisar('liderA', gcA, 'Agendado', "publicar_em=now() + interval '2 days'");
    expect((await como('ana', 'select id from avisos where id = $1', [r])).rows).toHaveLength(0);
    expect((await como('liderA', 'select id from avisos_lista() where id = $1', [r])).rows).toHaveLength(1);
    await como('liderA', `update avisos set publicar_em = now() + interval '3 days', titulo = 'Agendado (novo)' where id = $1`, [r]);
    const n = await notificacaoDo(r);
    expect(n.titulo).toBe('Agendado (novo)');
    expect(new Date(n.agendada_para).getTime()).toBeGreaterThan(Date.now() + 2.5 * 86400_000);
  });
  it('sem push: nada na fila', async () => {
    const r = await avisar('liderA', gcA, 'Só no app', 'enviar_push=false');
    expect(await notificacaoDo(r)).toBeUndefined();
  });
  it('apagar cancela o push pendente; outro líder não apaga', async () => {
    const r = await avisar('liderA', gcA, 'Vou apagar', "publicar_em=now() + interval '1 day'");
    await como('liderB', 'delete from avisos where id = $1', [r]);
    expect((await sistema('select 1 from avisos where id = $1', [r]))).toHaveLength(1);
    await como('liderA', 'delete from avisos where id = $1', [r]);
    expect((await notificacaoDo(r)).status).toBe('cancelada');
  });
});

describe('Preferências', () => {
  it('quem desliga "avisos" não recebe avisos, mas recebe o culto', async () => {
    await como('bia', `update preferencias_notificacao set categorias = '{"avisos": false}' where pessoa_id = eu()`);
    const r = await avisar('liderA', gcA, 'Depois das preferências');
    expect(await destinos((await notificacaoDo(r)).id)).toEqual(ids('liderA', 'ana', 'sup'));
    await sistema(`insert into ministracoes (data_culto, titulo, publicar_em) values (current_date + (7 - extract(isodow from current_date)::int) + 7, 'Culto', now())`);
    const [c] = await sistema(`select id from notificacoes where origem = 'ministracao'`);
    expect(await destinos(c.id)).toContain(p.bia);
  });
  it('cada um só mexe nas próprias preferências', async () => {
    await como('ana', `update preferencias_notificacao set silencio = true where pessoa_id = $1`, [p.bia]);
    expect((await sistema('select silencio from preferencias_notificacao where pessoa_id = $1', [p.bia]))[0].silencio).toBe(false);
    expect((await como('ana', 'select * from preferencias_notificacao')).rows).toHaveLength(1);
  });
  it('no horário de silêncio a pessoa fica para depois e recebe uma vez só', async () => {
    // Ana em silêncio agora (janela de 2 h em volta da hora atual de Brasília)
    await sistema(`update preferencias_notificacao set silencio = true,
        silencio_inicio = ((now() at time zone 'America/Sao_Paulo')::time - interval '1 hour'),
        silencio_fim = ((now() at time zone 'America/Sao_Paulo')::time + interval '1 hour') where pessoa_id = $1`, [p.ana]);
    const r = await avisar('liderA', gcA, 'De noite');
    const n = await notificacaoDo(r);
    const agora = await destinos(n.id);
    expect(agora).not.toContain(p.ana);
    await servico(`select push_reservar(50)`);
    await servico(`select push_concluir($1, $2, 0, '{}', $3)`, [n.id, agora.length, agora]);
    let depois = await notificacaoDo(r);
    expect(depois.status).toBe('agendada'); // volta para a fila por causa da Ana
    expect(new Date(depois.agendada_para).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
    // Acabou o silêncio: só a Ana recebe; depois disso, concluída
    await sistema(`update preferencias_notificacao set silencio = false where pessoa_id = $1`, [p.ana]);
    expect(await destinos(n.id)).toEqual([p.ana]);
    await servico(`select push_concluir($1, 1, 0, '{}', $2)`, [n.id, [p.ana]]);
    depois = await notificacaoDo(r);
    expect(depois).toMatchObject({ status: 'enviada', enviados: agora.length + 1 });
  });
  it('janela que atravessa a meia-noite (22:00 às 07:00)', async () => {
    await sistema(`update preferencias_notificacao set silencio = true, silencio_inicio = '22:00', silencio_fim = '07:00' where pessoa_id = $1`, [p.caio]);
    const t = (h: string) => sistema(`select em_silencio($1, ('2026-12-08 ${h}'::timestamp at time zone 'America/Sao_Paulo')) s`, [p.caio]).then((r) => r[0].s);
    expect(await t('23:30')).toBe(true);
    expect(await t('03:00')).toBe(true);
    expect(await t('07:00')).toBe(false);
    expect(await t('12:00')).toBe(false);
    // Sem preferência salva: padrão 22:00 às 07:00
    await sistema('delete from preferencias_notificacao where pessoa_id = $1', [p.caio]);
    expect(await t('23:30')).toBe(true);
  });
});
