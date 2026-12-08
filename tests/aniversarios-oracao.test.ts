// Fase 1B, Etapa 2: aniversariantes (quem vê, notificação das 08:00) e pedidos de oração.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let rede = '';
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
const ids = (...nomes: string[]) => nomes.map((n) => p[n]).sort();
const HOJE = '2027-03-10';

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'sup', 'liderA', 'ana', 'bia', 'liderB', 'caio', 'visitante', 'novo'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n === 'ana' ? 'Ana Souza' : n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id <> all($1)`, [[p.visitante, p.novo]]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  rede = (await sistema(`select id from grupos where tipo = 'rede'`))[0].id;
  [gcA, gcB] = (await sistema(`select id from grupos where tipo = 'grupo_da_casa' order by nome limit 2`)).map((x) => x.id);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor'), ($3, $4, 'lider'), ($5, $6, 'lider')`,
    [p.sup, rede, p.liderA, gcA, p.liderB, gcB]);
  for (const [g, x] of [[gcA, 'ana'], [gcA, 'bia'], [gcB, 'caio']] as const) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [g, p[x]]);
  }
  // Ana faz aniversário "hoje"; Bia daqui a 3 dias (e escondeu o aniversário); Caio em junho; visitante sem GC hoje também
  await sistema(`update pessoas set nascimento = '1990-03-10' where id = $1`, [p.ana]);
  await sistema(`update pessoas set nascimento = '1985-03-13', privacidade = '{"aniversario": false}' where id = $1`, [p.bia]);
  await sistema(`update pessoas set nascimento = '1970-06-01' where id = $1`, [p.caio]);
  await sistema(`update pessoas set nascimento = '2000-03-10' where id = $1`, [p.visitante]);
}, 60_000);

describe('Aniversariantes', () => {
  const lista = async (quem: string, de = HOJE, dias = 7, grupos: string[] | null = null) =>
    (await como(quem, 'select pessoa_id from aniversariantes($1, $2, $3)', [de, dias, grupos])).rows.map((r) => r.pessoa_id).sort();

  it('membro vê quem mostra o aniversário; não vê quem escondeu nem visitante sem GC', async () => {
    expect(await lista('caio')).toEqual(ids('ana'));
  });
  it('a liderança e os pastores veem também quem escondeu', async () => {
    expect(await lista('liderA')).toEqual(ids('ana', 'bia'));
    expect(await lista('pastor')).toEqual(ids('ana', 'bia'));
  });
  it('visitante só vê o próprio (e não entra na lista sem GC)', async () => {
    expect(await lista('visitante')).toEqual([]);
  });
  it('filtra por grupo e pelo mês todo', async () => {
    expect(await lista('pastor', '2027-06-01', 29)).toEqual(ids('caio'));
    expect(await lista('pastor', '2027-03-01', 30, [gcB])).toEqual([]);
    expect(await lista('pastor', '2027-03-01', 30, [gcA])).toEqual(ids('ana', 'bia'));
  });
  it('29/02 vira 28/02 nos anos que não são bissextos', async () => {
    const r = await sistema(`select data_aniversario('2000-02-29', 2027) a, data_aniversario('2000-02-29', 2028) b`);
    expect(r[0].a.toISOString().slice(0, 10)).toBe('2027-02-28');
    expect(r[0].b.toISOString().slice(0, 10)).toBe('2028-02-29');
  });
  it('telefone aparece para a liderança, não para os outros membros', async () => {
    await sistema(`update pessoas set celular = '(49) 90000-0000' where id = $1`, [p.ana]);
    const ver = async (q: string) => (await como(q, 'select celular from aniversariantes($1, 0) where pessoa_id = $2', [HOJE, p.ana])).rows[0].celular;
    expect(await ver('liderA')).toBe('(49) 90000-0000');
    expect(await ver('caio')).toBeNull();
  });
});

describe('Notificação de aniversário (08:00)', () => {
  const geradas = async () => sistema(`select origem, origem_id, pessoas, titulo from notificacoes where origem in ('aniversario', 'parabens') order by origem`);

  it('padrão: parabéns para a Ana e aviso para o GC dela e a liderança', async () => {
    expect((await sistema(`select agendar_aniversarios($1) n`, [HOJE]))[0].n).toBe(2);
    const [aviso, parabens] = await geradas();
    expect(parabens).toMatchObject({ origem: 'parabens', origem_id: p.ana, titulo: 'Feliz aniversário, Ana! 🎉' });
    expect(parabens.pessoas).toEqual([p.ana]);
    expect(aviso.titulo).toBe('Hoje é aniversário de Ana Souza 🎂');
    expect([...aviso.pessoas].sort()).toEqual(ids('bia', 'liderA', 'sup', 'pastor'));
  });
  it('não repete no mesmo dia', async () => {
    expect((await sistema(`select agendar_aniversarios($1) n`, [HOJE]))[0].n).toBe(0);
  });
  it('só a liderança, quando configurado (só pastor/ADM configuram)', async () => {
    await expect(como('liderA', `select configurar_aniversarios('todos', true)`)).rejects.toThrow(/Sem permissão/);
    await como('pastor', `select configurar_aniversarios('lideranca', false)`);
    await sistema(`delete from notificacoes`);
    expect((await sistema(`select agendar_aniversarios($1) n`, [HOJE]))[0].n).toBe(1);
    const [aviso] = await geradas();
    expect([...aviso.pessoas].sort()).toEqual(ids('liderA', 'sup', 'pastor'));
  });
  it('igreja toda: uma notificação só, sem o aniversariante', async () => {
    await como('pastor', `select configurar_aniversarios('todos', true)`);
    await sistema(`delete from notificacoes`);
    await sistema(`select agendar_aniversarios($1)`, [HOJE]);
    const todos = (await geradas()).filter((n) => n.origem === 'aniversario');
    expect(todos).toHaveLength(1);
    expect(todos[0].pessoas).not.toContain(p.ana);
    expect(todos[0].pessoas).toContain(p.caio);
    await como('pastor', `select configurar_aniversarios('gc_lideranca', true)`);
  });
  it('quem desliga "aniversários" não recebe o aviso, mas recebe os próprios parabéns', async () => {
    expect((await sistema(`select categoria_notificacao('aniversario') a, categoria_notificacao('parabens') b`))[0])
      .toEqual({ a: 'aniversarios', b: 'outros' });
  });
});

describe('Pedidos de oração', () => {
  let igreja = '';
  let lideranca = '';
  const pedir = async (quem: string, texto: string, vis: string, anonimo = false) =>
    (await como(quem, `insert into pedidos_oracao (texto, visibilidade, anonimo) values ($1, $2, $3) returning id`, [texto, vis, anonimo])).rows[0].id as string;
  const vejo = async (quem: string) => (await como(quem, 'select id, autor from pedidos_oracao_lista()')).rows;

  it('pedido para a igreja: todos os membros veem; visitante não', async () => {
    igreja = await pedir('ana', 'Pela saúde da minha mãe', 'igreja', true);
    expect((await vejo('caio')).map((r) => r.id)).toContain(igreja);
    expect((await vejo('visitante')).map((r) => r.id)).not.toContain(igreja);
  });
  it('anônimo: membros e líderes não veem o nome; o autor e os pastores veem', async () => {
    const autor = async (q: string) => (await vejo(q)).find((r) => r.id === igreja)?.autor ?? null;
    expect(await autor('caio')).toBeNull();
    expect(await autor('liderA')).toBeNull();
    expect(await autor('ana')).toBe('Ana Souza');
    expect(await autor('pastor')).toBe('Ana Souza');
    // e ninguém além deles lê a tabela direto (onde está o autor)
    expect((await como('caio', 'select * from pedidos_oracao')).rows).toHaveLength(0);
  });
  it('pedido para a liderança: só quem cuida do autor vê e recebe push', async () => {
    lideranca = await pedir('bia', 'Pelo meu casamento', 'lideranca');
    expect((await vejo('liderA')).map((r) => r.id)).toContain(lideranca);
    expect((await vejo('sup')).map((r) => r.id)).toContain(lideranca);
    expect((await vejo('liderB')).map((r) => r.id)).not.toContain(lideranca);
    expect((await vejo('ana')).map((r) => r.id)).not.toContain(lideranca);
    const n = (await sistema(`select * from notificacoes where origem = 'oracao_pedido' and origem_id = $1`, [lideranca]))[0];
    expect([...n.pessoas].sort()).toEqual(ids('liderA', 'sup', 'pastor'));
    expect(n.corpo).toMatch(/^bia: “Pelo meu casamento”$/);
  });
  it('orei por você: uma vez por dia por pessoa, com resumo para o autor', async () => {
    expect((await como('caio', 'select orar($1) t', [igreja])).rows[0].t).toBe(1);
    expect((await como('caio', 'select orar($1) t', [igreja])).rows[0].t).toBe(1);
    expect((await como('bia', 'select orar($1) t', [igreja])).rows[0].t).toBe(2);
    const ns = await sistema(`select * from notificacoes where origem = 'oracao' and origem_id = $1`, [igreja]);
    expect(ns).toHaveLength(1);
    expect(ns[0]).toMatchObject({ titulo: 'Estão orando por você 🙏', status: 'agendada', pessoas: [p.ana] });
    expect(ns[0].corpo).toBe('2 pessoas oraram pelo seu pedido: “Pela saúde da minha mãe”');
    expect(new Date(ns[0].agendada_para).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
  });
  it('o autor orando pelo próprio pedido não gera push; quem não vê o pedido não ora', async () => {
    await como('ana', 'select orar($1)', [igreja]);
    expect(await sistema(`select count(*)::int n from notificacoes where origem = 'oracao' and origem_id = $1`, [igreja])).toEqual([{ n: 1 }]);
    await expect(como('ana', 'select orar($1)', [lideranca])).rejects.toThrow(/não encontrado/);
  });
  it('só pastor oculta; pedido oculto some para os membros', async () => {
    await expect(como('ana', 'update pedidos_oracao set oculto = true where id = $1', [igreja])).rejects.toThrow(/Só pastores/);
    await como('pastor', 'update pedidos_oracao set oculto = true where id = $1', [igreja]);
    expect((await vejo('caio')).map((r) => r.id)).not.toContain(igreja);
    expect((await vejo('ana')).map((r) => r.id)).toContain(igreja);
    // e o resumo que estava na fila é cancelado
    expect((await sistema(`select status from notificacoes where origem = 'oracao' and origem_id = $1`, [igreja]))[0].status).toBe('cancelada');
  });
  it('encerrado: não aceita mais orações; outra pessoa não edita nem apaga', async () => {
    await como('bia', 'update pedidos_oracao set encerrado_em = now() where id = $1', [lideranca]);
    await expect(como('liderA', 'select orar($1)', [lideranca])).rejects.toThrow(/encerrado/);
    const r = await como('caio', 'delete from pedidos_oracao where id = $1', [lideranca]);
    expect(r.affectedRows).toBe(0);
  });
  it('ninguém cria pedido em nome de outra pessoa', async () => {
    await expect(como('caio', `insert into pedidos_oracao (pessoa_id, texto) values ($1, 'Teste de pedido')`, [p.ana]))
      .rejects.toThrow(/row-level security/);
  });
});
