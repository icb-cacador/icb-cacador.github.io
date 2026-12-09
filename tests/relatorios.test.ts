// Testes da Fase 1A, Etapa 3: relatório semanal do GC, material da semana e Raízes.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gc: Record<string, string> = {};
let raizes = '';
let semana = ''; // segunda-feira da semana atual
let semanaPassada = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
async function rpc(quem: string | null, fn: string, ...args: unknown[]) {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await como<{ r: any }>(quem, `select ${fn}(${ph}) as r`, args)).rows[0].r;
}
const relatorio = (dados: Record<string, unknown>) => JSON.stringify(dados);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['adm', 'pastor', 'sup', 'lider', 'ana', 'bruno', 'carla', 'raiz', 'lider2'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n[0].toUpperCase() + n.slice(1));
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'membro' where id = any($1)`, [[p.ana, p.bruno, p.carla, p.raiz, p.lider, p.sup, p.lider2]]);
  gc = Object.fromEntries((await sistema(`select nome, id from grupos where tipo = 'grupo_da_casa'`)).map((x) => [x.nome, x.id]));
  raizes = (await sistema(`select id from grupos where nome = 'Raízes'`))[0].id;
  const rede = (await sistema(`select id from grupos where tipo = 'rede'`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor'), ($3, $4, 'lider'), ($5, $6, 'lider')`,
    [p.sup, rede, p.lider, gc['Alex e Jadhe'], p.lider2, gc['Edina e Josi']]);
  for (const x of ['lider', 'ana', 'bruno']) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [gc['Alex e Jadhe'], p[x]]);
  }
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [gc['Edina e Josi'], p.carla]);
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [raizes, p.raiz]);
  const s = await sistema(`select date_trunc('week', current_date)::date::text a, (date_trunc('week', current_date)::date - 7)::text b`);
  semana = s[0].a;
  semanaPassada = s[0].b;
}, 60_000);

describe('Material da semana', () => {
  it('pastor cadastra o tema; só a liderança dos GCs lê', async () => {
    await como('pastor', `insert into gc_materiais (semana, tema, referencia, link) values ($1, 'A videira e os ramos', 'Jo 15.1-8', 'https://drive.google.com/x')`, [semanaPassada]);
    await expect(como('ana', `insert into gc_materiais (semana, tema) values ($1, 'X')`, [semana])).rejects.toThrow(/row-level security/);
    expect((await como('ana', `select tema from gc_materiais`)).rows).toHaveLength(0);
    expect((await como('lider', `select tema from gc_materiais`)).rows[0].tema).toBe('A videira e os ramos');
    expect((await como('sup', `select tema from gc_materiais`)).rows[0].tema).toBe('A videira e os ramos');
  });
  it('a semana sempre começa na segunda-feira', async () => {
    await expect(como('pastor', `insert into gc_materiais (semana, tema) values ($1::date + 2, 'X')`, [semana])).rejects.toThrow(/check/);
  });
  it('o link precisa ser https', async () => {
    await expect(como('pastor', `insert into gc_materiais (semana, tema, link) values ($1, 'X', 'javascript:alert(1)')`, [semana])).rejects.toThrow(/check/);
  });
});

describe('Relatório semanal', () => {
  it('o líder abre o formulário com participantes e o tema do material', async () => {
    const r = await rpc('lider', 'relatorio_gc', gc['Alex e Jadhe'], semanaPassada);
    expect(r.semana).toBe(semanaPassada);
    expect(r.material.tema).toBe('A videira e os ramos');
    expect(r.participantes.map((x: any) => x.nome).sort()).toEqual(['Ana', 'Bruno', 'Lider']);
    expect(r.relatorio).toBeNull();
    expect(r.pode_editar).toBe(true);
  });
  it('membro e líder de outro GC não veem nem enviam', async () => {
    await expect(rpc('ana', 'relatorio_gc', gc['Alex e Jadhe'], semanaPassada)).rejects.toThrow(/liderança/);
    await expect(rpc('lider2', 'salvar_relatorio_gc', gc['Alex e Jadhe'], semanaPassada, relatorio({ houve_encontro: false, justificativa: 'X' })))
      .rejects.toThrow(/liderança/);
  });
  it('envia com presença, visitantes, testemunhos e cuidado', async () => {
    const data = (await sistema(`select ($1::date + 3)::text d`, [semanaPassada]))[0].d;
    await rpc('lider', 'salvar_relatorio_gc', gc['Alex e Jadhe'], semanaPassada, relatorio({
      houve_encontro: true, data_encontro: data, tema: 'A videira e os ramos',
      presentes: [p.lider, p.ana, p.carla], // Carla não é do grupo: ignorada
      visitantes: [{ nome: 'Joana Visitante', celular: '(49) 98888-7777' }, { nome: '  ' }],
      testemunhos: 'Ana pediu oração pela mãe.', cuidado: 'Bruno faltou de novo; ligar.',
    }));
    const r = await rpc('lider', 'relatorio_gc', gc['Alex e Jadhe'], semanaPassada);
    expect(r.relatorio.presentes.sort()).toEqual([p.lider, p.ana].sort());
    expect(r.relatorio.visitantes).toEqual([{ nome: 'Joana Visitante', celular: '(49) 98888-7777' }]);
    expect(r.relatorio.cuidado).toBe('Bruno faltou de novo; ligar.');
  });
  it('reenviar (ex.: fila sem internet) corrige sem duplicar visitantes', async () => {
    const data = (await sistema(`select ($1::date + 3)::text d`, [semanaPassada]))[0].d;
    await rpc('lider', 'salvar_relatorio_gc', gc['Alex e Jadhe'], semanaPassada, relatorio({
      houve_encontro: true, data_encontro: data, presentes: [p.lider, p.ana, p.bruno],
      visitantes: [{ nome: 'joana visitante' }],
    }));
    const r = await rpc('lider', 'relatorio_gc', gc['Alex e Jadhe'], semanaPassada);
    expect(r.relatorio.presentes).toHaveLength(3);
    expect((await sistema(`select count(*)::int n from raizes_visitantes where origem = 'gc'`))[0].n).toBe(1);
    expect((await sistema(`select count(*)::int n from gc_relatorios`))[0].n).toBe(1);
  });
  it('sem encontro exige justificativa e não registra presença', async () => {
    await expect(rpc('lider2', 'salvar_relatorio_gc', gc['Edina e Josi'], semanaPassada, relatorio({ houve_encontro: false })))
      .rejects.toThrow(/motivo/);
    await rpc('lider2', 'salvar_relatorio_gc', gc['Edina e Josi'], semanaPassada,
      relatorio({ houve_encontro: false, justificativa: 'Feriado', presentes: [p.carla] }));
    const r = await rpc('lider2', 'relatorio_gc', gc['Edina e Josi'], semanaPassada);
    expect(r.relatorio).toMatchObject({ houve_encontro: false, justificativa: 'Feriado', presentes: [] });
  });
  it('valida a data do encontro', async () => {
    await expect(rpc('lider', 'salvar_relatorio_gc', gc['Alex e Jadhe'], semanaPassada,
      relatorio({ houve_encontro: true, data_encontro: semana }))).rejects.toThrow(/dentro da semana/);
    await expect(rpc('lider', 'salvar_relatorio_gc', gc['Alex e Jadhe'], semana,
      relatorio({ houve_encontro: true }))).rejects.toThrow(/data do encontro/);
    const futura = (await sistema(`select ($1::date + 7)::text d`, [semana]))[0].d;
    await expect(rpc('lider', 'salvar_relatorio_gc', gc['Alex e Jadhe'], futura,
      relatorio({ houve_encontro: false, justificativa: 'X' }))).rejects.toThrow(/ainda não começou/);
  });
  it('o supervisor vê os relatórios e a situação da rede; o pastor também', async () => {
    const h = await rpc('sup', 'relatorios_gc', gc['Alex e Jadhe'], 12);
    expect(h[0]).toMatchObject({ semana: semanaPassada, presentes: 3, visitantes: 1 });
    const s = await como('sup', `select g.nome, s.situacao from situacao_relatorios() s join grupos g on g.id = s.grupo_id`);
    expect(s.rows.length).toBe(5);
    const h2 = await rpc('pastor', 'relatorios_gc', gc['Edina e Josi'], 12);
    expect(h2[0].justificativa).toBe('Feriado');
  });
  it('o líder vê a situação só do seu GC; membro não vê relatórios na tabela', async () => {
    const s = await como('lider', `select grupo_id from situacao_relatorios()`);
    expect(s.rows.map((x: any) => x.grupo_id)).toEqual([gc['Alex e Jadhe']]);
    expect((await como('ana', `select * from gc_relatorios`)).rows).toHaveLength(0);
    // a própria presença a pessoa vê
    expect((await como('ana', `select * from gc_presencas`)).rows).toHaveLength(1);
  });
  it('ninguém escreve direto nas tabelas do relatório', async () => {
    await expect(como('lider', `insert into gc_relatorios (grupo_id, semana, houve_encontro, justificativa) values ($1, $2, false, 'x')`,
      [gc['Alex e Jadhe'], semana])).rejects.toThrow(/permission denied/);
  });
});

describe('Cartão do visitante e Raízes', () => {
  it('funciona sem login e formata o celular', async () => {
    await como(null, `select registrar_visitante($1)`, [JSON.stringify({
      nome: 'Marcos Novo', celular: '49999887766', aceite: true, quer_gc: true, primeira_vez: true,
      pedido_oracao: 'Pelo meu emprego', como_conheceu: 'Instagram' })]);
    const r = await sistema(`select celular, origem, etapa, quer_gc, consentiu_em is not null c from raizes_visitantes where nome = 'Marcos Novo'`);
    expect(r[0]).toMatchObject({ celular: '(49) 99988-7766', origem: 'cartao', etapa: 'novo', quer_gc: true, c: true });
  });
  it('exige aceite, nome e celular válidos', async () => {
    await expect(como(null, `select registrar_visitante($1)`, [JSON.stringify({ nome: 'X Y', celular: '49999887766' })])).rejects.toThrow(/Privacidade/);
    await expect(como(null, `select registrar_visitante($1)`, [JSON.stringify({ nome: 'X Y', celular: '123', aceite: true })])).rejects.toThrow(/celular/);
  });
  it('mesmo celular no mesmo dia não duplica', async () => {
    await como(null, `select registrar_visitante($1)`, [JSON.stringify({ nome: 'Marcos Novo Silva', celular: '(49) 99988-7766', aceite: true })]);
    const r = await sistema(`select nome, pedido_oracao from raizes_visitantes where celular = '(49) 99988-7766'`);
    expect(r).toEqual([{ nome: 'Marcos Novo Silva', pedido_oracao: 'Pelo meu emprego' }]);
  });
  it('robô (campo escondido preenchido) é ignorado', async () => {
    await como(null, `select registrar_visitante($1)`, [JSON.stringify({ nome: 'Spam', celular: '49911112222', aceite: true, site: 'http://x' })]);
    expect(await sistema(`select 1 from raizes_visitantes where nome = 'Spam'`)).toHaveLength(0);
  });
  it('anônimo não lê a lista', async () => {
    await expect(como(null, `select * from raizes_visitantes`)).rejects.toThrow(/permission denied/);
  });
  it('quem serve no Raízes vê a lista e marca o contato; membro comum não', async () => {
    const l = (await rpc('raiz', 'raizes_lista')).visitantes;
    expect(l.map((x: any) => x.nome)).toEqual(expect.arrayContaining(['Marcos Novo Silva', 'Joana Visitante']));
    expect(l.find((x: any) => x.nome === 'Joana Visitante').gc).toBe('Alex e Jadhe');
    await expect(rpc('ana', 'raizes_lista')).rejects.toThrow(/Raízes/);
    const id = l.find((x: any) => x.nome === 'Marcos Novo Silva').id;
    await como('raiz', `select atualizar_visitante($1, 'contato', 'Liguei, vem domingo')`, [id]);
    const r = await sistema(`select etapa, contato_por, observacoes from raizes_visitantes where id = $1`, [id]);
    expect(r[0]).toEqual({ etapa: 'contato', contato_por: p.raiz, observacoes: 'Liguei, vem domingo' });
    await expect(como('ana', `select atualizar_visitante($1, 'membro')`, [id])).rejects.toThrow(/Raízes/);
  });
  it('o líder do GC vê os visitantes que ele registrou; pastor vê tudo', async () => {
    const r = await como('lider', `select nome from raizes_visitantes`);
    expect(r.rows.map((x: any) => x.nome)).toEqual(['Joana Visitante']);
    expect((await rpc('pastor', 'raizes_lista')).visitantes.length).toBe(2);
  });
});
