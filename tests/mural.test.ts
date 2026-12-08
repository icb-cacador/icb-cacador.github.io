// Fase 1B, Etapa 3: mural da igreja e dos grupos (quem vê, publica, modera; fotos; reações; comentários; push).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gcA = '';
let gcB = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const foto = (quem: string, n = 1) => `${p[quem]}/00000000-0000-4000-8000-00000000000${n}.jpg`;
const postar = async (quem: string, texto: string, grupo: string | null = null, fotos: string[] = []) =>
  (await como(quem, 'insert into posts (texto, grupo_id, fotos) values ($1, $2, $3) returning id', [texto, grupo, fotos])).rows[0].id as string;
const feed = async (quem: string, grupo: string | null = null) =>
  (await como(quem, 'select id from mural_lista($1)', [grupo])).rows.map((r) => r.id);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderA', 'ana', 'bia', 'caio', 'visitante'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n === 'ana' ? 'Ana Souza' : n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id <> $1`, [p.visitante]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  [gcA, gcB] = (await sistema(`select id from grupos where tipo = 'grupo_da_casa' order by nome limit 2`)).map((x) => x.id);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderA, gcA]);
  for (const [g, x] of [[gcA, 'ana'], [gcA, 'bia'], [gcA, 'visitante'], [gcB, 'caio']] as const) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [g, p[x]]);
  }
}, 60_000);

describe('Mural: publicar e ver', () => {
  let daIgreja = '';
  let doGc = '';

  it('membro publica na igreja toda; todos os logados veem, inclusive visitantes', async () => {
    daIgreja = await postar('ana', 'Que culto abençoado hoje!');
    for (const q of ['caio', 'visitante', 'pastor']) expect(await feed(q)).toContain(daIgreja);
  });
  it('visitante não publica', async () => {
    await expect(postar('visitante', 'Oi')).rejects.toThrow(/row-level security/);
  });
  it('mural do grupo: só quem participa vê e publica', async () => {
    doGc = await postar('bia', 'Encontro de quinta foi lindo', gcA);
    expect(await feed('ana', gcA)).toEqual([doGc]);
    expect(await feed('caio')).not.toContain(doGc);
    expect(await feed('pastor')).toContain(doGc);
    await expect(postar('caio', 'Posso postar aqui?', gcA)).rejects.toThrow(/row-level security/);
    // o feed geral junta igreja toda + meus grupos
    expect(await feed('ana')).toEqual(expect.arrayContaining([daIgreja, doGc]));
  });
  it('grupos_do_mural lista só os grupos em que participo', async () => {
    const r = (await como('ana', 'select id from grupos_do_mural()')).rows.map((x) => x.id);
    expect(r).toEqual([gcA]);
  });
  it('post no grupo avisa quem participa (menos o autor)', async () => {
    const n = (await sistema(`select * from notificacoes where origem = 'mural_grupo' and origem_id = $1`, [doGc]))[0];
    expect(n.titulo).toMatch(/^Novo no mural · /);
    expect(n.corpo).toBe('bia: Encontro de quinta foi lindo');
    expect([...n.pessoas].sort()).toEqual([p.ana, p.liderA, p.visitante].sort());
    expect((await sistema(`select categoria_notificacao('mural_grupo') c`))[0].c).toBe('mural');
  });
  it('post vazio ou com mais de 4 fotos é recusado; fotos só da própria pasta', async () => {
    await expect(postar('ana', '   ')).rejects.toThrow(/check/);
    await expect(postar('ana', 'Fotos', null, [1, 2, 3, 4, 5].map((n) => foto('ana', n)))).rejects.toThrow(/check/);
    await expect(postar('ana', 'Foto dos outros', null, [foto('bia')])).rejects.toThrow(/Foto inválida/);
    const id = await postar('ana', '', null, [foto('ana', 1), foto('ana', 2)]);
    expect((await como('caio', 'select fotos from mural_lista(null, null, 20, $1)', [id])).rows[0].fotos).toHaveLength(2);
  });
  it('fotos: quem vê o post vê a foto; quem não vê, não', async () => {
    const f = foto('bia', 3);
    await postar('bia', 'Foto do GC', gcA, [f]);
    const ve = async (q: string) => (await como(q, 'select ve_foto_mural($1) v', [f])).rows[0].v;
    expect(await ve('ana')).toBe(true);
    expect(await ve('bia')).toBe(true);
    expect(await ve('caio')).toBe(false);
  });
  it('ninguém publica em nome de outra pessoa nem edita o post', async () => {
    await expect(como('caio', `insert into posts (autor_id, texto) values ($1, 'Teste')`, [p.ana])).rejects.toThrow(/row-level security/);
    const r = await como('ana', `update posts set texto = 'Editado' where id = $1`, [daIgreja]);
    expect(r.affectedRows).toBe(0);
  });
});

describe('Mural: reações, comentários e resumo para o autor', () => {
  let post = '';
  it('reagir troca e tira a reação; visitante também reage', async () => {
    post = await postar('ana', 'Pedindo oração pela viagem');
    expect((await como('caio', `select reagir($1, 'amor') r`, [post])).rows[0].r).toBe('amor');
    expect((await como('caio', `select reagir($1, 'oracao') r`, [post])).rows[0].r).toBe('oracao');
    expect((await como('visitante', `select reagir($1, 'oracao') r`, [post])).rows[0].r).toBe('oracao');
    expect((await como('bia', `select reagir($1, 'gloria') r`, [post])).rows[0].r).toBe('gloria');
    expect((await como('bia', `select reagir($1, 'gloria') r`, [post])).rows[0].r).toBeNull();
    const [l] = (await como('ana', 'select reacoes, minha_reacao from mural_lista(null, null, 20, $1)', [post])).rows;
    expect(l.reacoes).toEqual({ oracao: 2 });
  });
  it('membro comenta; visitante não', async () => {
    await como('bia', `insert into post_comentarios (post_id, texto) values ($1, 'Estou orando!')`, [post]);
    await expect(como('visitante', `insert into post_comentarios (post_id, texto) values ($1, 'Oi')`, [post]))
      .rejects.toThrow(/row-level security/);
    const c = (await como('caio', 'select autor, texto from mural_comentarios($1)', [post])).rows;
    expect(c).toEqual([{ autor: 'bia', texto: 'Estou orando!' }]);
  });
  it('um resumo só para o autor, agendado', async () => {
    const ns = await sistema(`select * from notificacoes where origem = 'mural' and origem_id = $1`, [post]);
    expect(ns).toHaveLength(1);
    expect(ns[0].pessoas).toEqual([p.ana]);
    expect(ns[0].corpo).toBe('2 pessoas reagiram e 1 pessoa comentou no seu post: “Pedindo oração pela viagem”');
    expect(new Date(ns[0].agendada_para).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
  });
  it('o autor reagindo ou comentando no próprio post não conta', async () => {
    await como('ana', `select reagir($1, 'amor')`, [post]);
    await como('ana', `insert into post_comentarios (post_id, texto) values ($1, 'Obrigada!')`, [post]);
    expect((await sistema(`select corpo from notificacoes where origem = 'mural' and origem_id = $1`, [post]))[0].corpo)
      .toMatch(/^2 pessoas reagiram e 1 pessoa comentou/);
  });
});

describe('Mural: moderação', () => {
  it('líder do grupo oculta post do grupo; não oculta da igreja toda', async () => {
    const doGc = await postar('ana', 'Post do grupo para moderar', gcA);
    const daIgreja = await postar('ana', 'Post da igreja');
    await como('liderA', 'update posts set oculto = true where id = $1', [doGc]);
    expect(await feed('bia', gcA)).not.toContain(doGc);
    expect(await feed('ana', gcA)).toContain(doGc); // o autor ainda vê (marcado como oculto)
    expect(await feed('liderA', gcA)).toContain(doGc);
    const r = await como('liderA', 'update posts set oculto = true where id = $1', [daIgreja]);
    expect(r.affectedRows).toBe(0);
    expect((await sistema(`select status from notificacoes where origem = 'mural_grupo' and origem_id = $1`, [doGc]))[0].status)
      .toBe('cancelada');
  });
  it('pastor oculta comentário e apaga post; membro não apaga post dos outros', async () => {
    const post = await postar('bia', 'Mais um post');
    const c = (await como('caio', `insert into post_comentarios (post_id, texto) values ($1, 'Comentário ruim') returning id`, [post])).rows[0].id;
    await como('pastor', 'update post_comentarios set oculto = true where id = $1', [c]);
    expect((await como('bia', 'select id from mural_comentarios($1)', [post])).rows).toHaveLength(0);
    expect((await como('caio', 'select oculto from mural_comentarios($1)', [post])).rows).toEqual([{ oculto: true }]);
    expect((await como('caio', 'delete from posts where id = $1', [post])).affectedRows).toBe(0);
    expect((await como('pastor', 'delete from posts where id = $1', [post])).affectedRows).toBe(1);
  });
  it('post oculto não aceita comentário', async () => {
    const post = await postar('bia', 'Vai ser ocultado');
    await como('pastor', 'update posts set oculto = true where id = $1', [post]);
    await expect(como('bia', `insert into post_comentarios (post_id, texto) values ($1, 'Oi')`, [post]))
      .rejects.toThrow(/row-level security/);
  });
});
