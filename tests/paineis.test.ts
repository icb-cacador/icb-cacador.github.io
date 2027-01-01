// Fase 5, Etapa 3: painel pastoral, mapa, equilíbrio dos propósitos e painel do Grupo da Casa.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
let adm: string;
let lider: string;
let membro: string;
let gc: string;
let pLider: string;
let pMembro: string;
let pFaltoso: string;

const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
const painel = async () => (await db.query<{ p: any }>('select painel_pastoral() p')).rows[0].p;

beforeAll(async () => {
  db = await criarBanco();
  adm = await criarUsuario(db, 'adm.inicial@icbcacador.com.br', 'ADM Inicial');
  lider = await criarUsuario(db, 'lider@exemplo.com', 'Lucas Lima');
  membro = await criarUsuario(db, 'membro@exemplo.com', 'Marta Melo');
  await criarUsuario(db, 'faltoso@exemplo.com', 'Fabio Faria');
  await comoSistema(db);
  const pessoa = async (email: string) => id('select id from pessoas where email = $1', [email]);
  pLider = await pessoa('lider@exemplo.com');
  pMembro = await pessoa('membro@exemplo.com');
  pFaltoso = await pessoa('faltoso@exemplo.com');
  const centro = await id(`select id from bairros where nome = 'Centro'`);
  await db.query(`update pessoas set papel = 'membro', bairro_id = $2, nascimento = '1990-05-01', sexo = 'feminino'
                   where id in ($1, $3)`, [pMembro, centro, pFaltoso]);
  await db.query(`update pessoas set papel = 'lider', endereco = 'Rua Secreta, 10', bairro_id = $2 where id = $1`, [pLider, centro]);
  gc = await id(`insert into grupos (tipo, nome, perfil, bairro_id, dia_semana, criado_em)
                 values ('grupo_da_casa', 'GC Teste', 'casais', $1, 3, now() - interval '60 days') returning id`, [centro]);
  for (const p of [pLider, pMembro, pFaltoso]) {
    await db.query(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date - 60)`, [gc, p]);
  }
  await db.query(`insert into funcoes (pessoa_id, grupo_id, funcao, inicio) values ($1, $2, 'lider', current_date - 60), ($3, $2, 'lider_treinamento', current_date - 60)`, [pLider, gc, pMembro]);
  // Três encontros: Marta e Lucas vieram; Fabio faltou nos três
  for (const semanas of [3, 2, 1]) {
    const rel = await id(`insert into gc_relatorios (grupo_id, semana, houve_encontro, data_encontro)
      values ($1, date_trunc('week', current_date)::date - 7 * $2, true, date_trunc('week', current_date)::date - 7 * $2 + 2) returning id`, [gc, semanas]);
    await db.query(`insert into gc_presencas (relatorio_id, pessoa_id) values ($1, $2), ($1, $3)`, [rel, pLider, pMembro]);
  }
  // Os cultos fixos de hoje já passaram ou não conforme a hora do teste: ficam fora da contagem
  await db.query('delete from eventos where fixo_id is not null');
  await db.query(`insert into eventos (titulo, proposito, tipo, inicio, fim) values
    ('Ação social', 'missoes', 'evento', now() - interval '10 days', now() - interval '10 days' + interval '2 hours'),
    ('Culto', 'adoracao', 'culto', now() - interval '3 days', now() - interval '3 days' + interval '2 hours'),
    ('Futuro', 'missoes', 'evento', now() + interval '10 days', now() + interval '10 days 2 hours')`);
}, 60_000);

describe('Membro desde', () => {
  it('marca a data quando deixa de ser visitante e ninguém muda à mão', async () => {
    await comoSistema(db);
    const d = (await db.query<{ d: string | null }>(`select membro_desde::text d from pessoas where id = $1`, [pMembro])).rows[0].d;
    expect(d).not.toBeNull();
    await comoUsuario(db, membro);
    await db.query(`update pessoas set membro_desde = '2000-01-01' where id = $1`, [pMembro]);
    await comoSistema(db);
    expect((await db.query<{ d: string }>(`select membro_desde::text d from pessoas where id = $1`, [pMembro])).rows[0].d).toBe(d);
  });
});

describe('Painel pastoral', () => {
  it('só pastores e ADM', async () => {
    await comoUsuario(db, membro);
    await expect(painel()).rejects.toThrow(/pastores e ADM/);
    await comoUsuario(db, lider);
    await expect(painel()).rejects.toThrow(/pastores e ADM/);
  });

  it('conta metas, cuidado, perfil e lançamento', async () => {
    await comoUsuario(db, adm);
    const p = await painel();
    expect(p.metas).toMatchObject({ gcs: 50, lideres: 42, membros_ativos: 500 });
    expect(p.gcs).toBe(6); // os 5 Grupos da Casa iniciais e o de teste
    expect(p.lideres_treinamento).toBe(1);
    expect(p.membros).toBe(4); // ADM, líder, Marta e Fabio
    expect(p.membros_ativos).toBe(2); // quem esteve no GC
    expect(p.membros_em_gc).toBe(3);
    expect(p.membros_com_discipulador).toBe(0);
    expect(p.crescimento).toHaveLength(12);
    expect(p.crescimento[11].membros).toBe(4);
    expect(p.faixas.find((f: any) => f.faixa === '30 a 44').n).toBe(2);
    expect(p.sexo.feminino).toBe(2);
    expect(p.bairros[0]).toEqual({ bairro: 'Centro', n: 3 });
    expect(p.trilho.reduce((s: number, t: any) => s + t.n, 0)).toBe(4);
    expect(p.lancamento).toMatchObject({ entraram: 4, adultos: 4, cadastro_completo: 0, relatorios_gc: 1 });
  });

  it('o ADM muda as metas; os outros não', async () => {
    await comoUsuario(db, lider);
    await expect(db.query(`select salvar_metas('{"ano": 2027, "gcs": 60, "lideres": 50, "membros_ativos": 600}')`)).rejects.toThrow(/ADM/);
    await comoUsuario(db, adm);
    await expect(db.query(`select salvar_metas('{"ano": 2027, "gcs": 0, "lideres": 50, "membros_ativos": 600}')`)).rejects.toThrow(/Confira/);
    await db.query(`select salvar_metas('{"ano": 2027, "gcs": 60, "lideres": 50, "membros_ativos": 600}')`);
    expect((await painel()).metas).toMatchObject({ ano: 2027, gcs: 60, dias_ativo: 60 });
  });
});

describe('Mapa e propósitos', () => {
  it('mapa só com totais por bairro', async () => {
    await comoUsuario(db, adm);
    const m = (await db.query<any>('select * from painel_mapa()')).rows;
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ bairro: 'Centro', membros: 3, sem_gc: 0, gcs: 1 });
    expect(JSON.stringify(m)).not.toMatch(/Secreta/);
    await comoUsuario(db, membro);
    await expect(db.query('select * from painel_mapa()')).rejects.toThrow(/pastores e ADM/);
  });

  it('conta eventos passados por propósito, cultos à parte', async () => {
    await comoUsuario(db, adm);
    const r = (await db.query<any>('select * from painel_propositos(3)')).rows;
    expect(r).toHaveLength(5);
    expect(r.find((x: any) => x.proposito === 'missoes')).toMatchObject({ eventos: 1, cultos: 0 });
    expect(r.find((x: any) => x.proposito === 'adoracao')).toMatchObject({ eventos: 0, cultos: 1 });
  });
});

describe('Painel do Grupo da Casa', () => {
  it('a liderança vê presença, quem está faltando e líderes em treinamento', async () => {
    await comoUsuario(db, lider);
    const p = (await db.query<{ p: any }>('select painel_gc($1) p', [gc])).rows[0].p;
    expect(p.participantes).toBe(3);
    expect(p.semanas.length).toBeGreaterThanOrEqual(8);
    expect(p.semanas.filter((s: any) => s.situacao === 'enviado').map((s: any) => s.presentes)).toEqual([2, 2, 2]);
    expect(p.faltando).toEqual([{ id: pFaltoso, nome: 'Fabio Faria', faltas: 3 }]);
    expect(p.lideres_treinamento).toEqual(['Marta Melo']);
    expect(p.sem_discipulador).toBe(3);
  });

  it('participante comum não vê', async () => {
    await comoUsuario(db, membro);
    await expect(db.query('select painel_gc($1)', [gc])).rejects.toThrow(/liderança do grupo/);
  });
});
