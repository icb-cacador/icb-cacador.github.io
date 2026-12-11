// Testes das regras de permissão (RLS) da Fase 0, papel por papel.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {}; // auth ids
const p: Record<string, string> = {}; // pessoa ids

async function pessoaId(authId: string) {
  await comoSistema(db);
  const r = await db.query<{ id: string }>('select id from pessoas where auth_user_id = $1', [authId]);
  return r.rows[0].id;
}
async function papelDe(pessoa: string) {
  await comoSistema(db);
  const r = await db.query<{ papel: string }>('select papel from pessoas where id = $1', [pessoa]);
  return r.rows[0].papel;
}
async function definirPapel(pessoa: string, papel: string) {
  await comoSistema(db);
  await db.query('update pessoas set papel = $2 where id = $1', [pessoa, papel]);
}

beforeAll(async () => {
  db = await criarBanco();
  u.adm = await criarUsuario(db, 'ADM.Inicial@ICBcacador.com.br', 'ADM Inicial'); // maiúsculas de propósito
  u.visitante = await criarUsuario(db, 'visitante@exemplo.com');
  u.membro = await criarUsuario(db, 'membro@exemplo.com');
  u.lider = await criarUsuario(db, 'lider@exemplo.com');
  u.pastor = await criarUsuario(db, 'pastor@exemplo.com');
  for (const k of Object.keys(u)) p[k] = await pessoaId(u[k]);
  await definirPapel(p.membro, 'membro');
  await definirPapel(p.lider, 'lider');
  await definirPapel(p.pastor, 'pastor');
}, 60_000);

describe('Primeiro login', () => {
  it('o e-mail configurado vira ADM automaticamente', async () => {
    expect(await papelDe(p.adm)).toBe('adm');
  });
  it('qualquer outro e-mail começa como Visitante', async () => {
    const novo = await criarUsuario(db, 'novo@exemplo.com');
    expect(await papelDe(await pessoaId(novo))).toBe('visitante');
  });
  it('usa o nome da conta Google', async () => {
    await comoSistema(db);
    const r = await db.query<{ nome: string }>('select nome from pessoas where id = $1', [p.adm]);
    expect(r.rows[0].nome).toBe('ADM Inicial');
  });
});

describe('Pessoas: quem vê quem', () => {
  it('visitante e membro veem apenas o próprio cadastro', async () => {
    for (const k of ['visitante', 'membro', 'lider']) {
      await comoUsuario(db, u[k]);
      const r = await db.query<{ id: string }>('select id from pessoas');
      expect(r.rows.map((x) => x.id)).toEqual([p[k]]);
    }
  });
  it('pastor e ADM veem todos', async () => {
    for (const k of ['pastor', 'adm']) {
      await comoUsuario(db, u[k]);
      const r = await db.query('select id from pessoas');
      expect(r.rows.length).toBeGreaterThanOrEqual(5);
    }
  });
  it('anônimo não vê ninguém', async () => {
    await comoUsuario(db, null);
    await expect(db.query('select id from pessoas')).rejects.toThrow();
  });
  it('pessoa edita o próprio nome', async () => {
    await comoUsuario(db, u.visitante);
    await db.query(`update pessoas set nome = 'Novo Nome' where id = $1`, [p.visitante]);
    await comoSistema(db);
    const r = await db.query<{ nome: string }>('select nome from pessoas where id = $1', [p.visitante]);
    expect(r.rows[0].nome).toBe('Novo Nome');
  });
  it('membro não consegue editar outra pessoa (nenhuma linha afetada)', async () => {
    await comoUsuario(db, u.membro);
    const r = await db.query(`update pessoas set nome = 'Hackeado' where id = $1`, [p.visitante]);
    expect(r.affectedRows).toBe(0);
  });
  it('pessoa não consegue se desativar', async () => {
    await comoUsuario(db, u.membro);
    await expect(db.query('update pessoas set ativo = false where id = $1', [p.membro])).rejects.toThrow(/permissão/);
  });
});

describe('Papéis', () => {
  it('ninguém muda o próprio papel', async () => {
    await comoUsuario(db, u.visitante);
    await expect(db.query(`update pessoas set papel = 'adm' where id = $1`, [p.visitante])).rejects.toThrow(/permissão/);
    expect(await papelDe(p.visitante)).toBe('visitante');
  });
  it('pastor não muda papel de ninguém', async () => {
    await comoUsuario(db, u.pastor);
    await expect(db.query(`select alterar_papel($1, 'lider')`, [p.membro])).rejects.toThrow(/permissão/);
    expect(await papelDe(p.membro)).toBe('membro');
  });
  it('ADM muda o papel de outra pessoa e isso fica na auditoria', async () => {
    await comoUsuario(db, u.adm);
    await db.query(`select alterar_papel($1, 'membro')`, [p.visitante]);
    expect(await papelDe(p.visitante)).toBe('membro');
    await comoSistema(db);
    const a = await db.query<{ pessoa_id: string; dados_antes: any; dados_depois: any }>(
      `select pessoa_id, dados_antes, dados_depois from auditoria
       where tabela = 'pessoas' and registro_id = $1 and acao = 'alterar' order by id desc limit 1`, [p.visitante]);
    expect(a.rows[0].pessoa_id).toBe(p.adm);
    expect(a.rows[0].dados_antes.papel).toBe('visitante');
    expect(a.rows[0].dados_depois.papel).toBe('membro');
    await definirPapel(p.visitante, 'visitante');
  });
  it('ADM não muda o próprio papel', async () => {
    await comoUsuario(db, u.adm);
    await expect(db.query(`select alterar_papel($1, 'membro')`, [p.adm])).rejects.toThrow(/próprio papel/);
  });
  it('a igreja nunca fica sem ADM', async () => {
    await comoSistema(db);
    await expect(db.query(`update pessoas set papel = 'pastor' where id = $1`, [p.adm])).rejects.toThrow(/pelo menos um ADM/);
  });
});

describe('Nossa Cultura', () => {
  it('qualquer pessoa, mesmo sem login, lê a cultura', async () => {
    await comoUsuario(db, null);
    const r = await db.query<{ tipo: string; n: number }>(
      `select tipo, count(*)::int n from cultura_conteudos group by tipo`);
    const t = Object.fromEntries(r.rows.map((x) => [x.tipo, x.n]));
    expect(t.valor).toBe(13);
    expect(t.caracteristica).toBe(13);
    expect(t.proposito).toBe(5);
    expect(t.trilho_etapa).toBe(5);
  });
  it('o app nunca usa a palavra "células"', async () => {
    await comoUsuario(db, null);
    const r = await db.query(`select 1 from cultura_conteudos where titulo ilike '%célula%' or texto ilike '%célula%'`);
    expect(r.rows.length).toBe(0);
  });
  it('membro e líder não editam a cultura; pastor edita', async () => {
    for (const k of ['membro', 'lider']) {
      await comoUsuario(db, u[k]);
      const r = await db.query(`update cultura_conteudos set texto = 'x' where tipo = 'visao'`);
      expect(r.affectedRows).toBe(0);
    }
    await comoUsuario(db, u.pastor);
    const r = await db.query(`update cultura_conteudos set texto = texto || '' where tipo = 'visao'`);
    expect(r.affectedRows).toBe(1);
  });
  it('conteúdo desativado some para o público', async () => {
    await comoSistema(db);
    await db.exec(`update cultura_conteudos set ativo = false where tipo = 'prioridade' and ordem = 4`);
    await comoUsuario(db, u.membro);
    const r = await db.query(`select 1 from cultura_conteudos where tipo = 'prioridade'`);
    expect(r.rows.length).toBe(3);
    await comoSistema(db);
    await db.exec(`update cultura_conteudos set ativo = true where tipo = 'prioridade'`);
  });
});

describe('Configurações', () => {
  it('anônimo lê só as configurações públicas (não vê o e-mail do ADM)', async () => {
    await comoUsuario(db, null);
    const r = await db.query<{ chave: string }>('select chave from configuracoes');
    const chaves = r.rows.map((x) => x.chave);
    expect(chaves).toContain('igreja_nome');
    expect(chaves).not.toContain('adm_inicial_email');
  });
  it('só o ADM altera configurações', async () => {
    await comoUsuario(db, u.pastor);
    const r = await db.query(`update configuracoes set valor = '"X"' where chave = 'igreja_nome'`);
    expect(r.affectedRows).toBe(0);
    await comoUsuario(db, u.adm);
    const r2 = await db.query(`update configuracoes set valor = '"ICB Caçador"' where chave = 'igreja_nome'`);
    expect(r2.affectedRows).toBe(1);
  });
});

describe('Permissões editáveis e funções por escopo', () => {
  it('visitante não se dá uma função', async () => {
    await comoUsuario(db, u.visitante);
    await expect(
      db.query(`insert into funcoes (pessoa_id, funcao) values ($1, 'tesoureiro')`, [p.visitante]),
    ).rejects.toThrow();
  });
  it('ADM libera "editar cultura" para quem tem a função X, e a regra passa a valer', async () => {
    await comoUsuario(db, u.adm);
    await db.query(`update permissoes set funcoes_permitidas = '{lider_raizes_teste}'
                    where recurso = 'cultura' and acao = 'editar'`);
    await comoUsuario(db, u.pastor); // pastor gere funções
    await db.query(`insert into funcoes (pessoa_id, funcao) values ($1, 'lider_raizes_teste')`, [p.lider]);
    await comoUsuario(db, u.lider);
    const r = await db.query(`update cultura_conteudos set texto = texto where tipo = 'missao'`);
    expect(r.affectedRows).toBe(1);
  });
  it('função encerrada deixa de valer', async () => {
    await comoSistema(db);
    await db.query(`update funcoes set inicio = current_date - 10, fim = current_date - 1 where pessoa_id = $1`, [p.lider]);
    await comoUsuario(db, u.lider);
    const r = await db.query(`update cultura_conteudos set texto = texto where tipo = 'missao'`);
    expect(r.affectedRows).toBe(0);
  });
  it('só o ADM edita a tabela de permissões', async () => {
    await comoUsuario(db, u.pastor);
    const r = await db.query(`update permissoes set papeis = '{visitante}' where recurso = 'auditoria'`);
    expect(r.affectedRows).toBe(0);
  });
});

describe('Auditoria', () => {
  it('só ADM lê a auditoria', async () => {
    for (const k of ['visitante', 'membro', 'lider', 'pastor']) {
      await comoUsuario(db, u[k]);
      const r = await db.query('select id from auditoria');
      expect(r.rows.length).toBe(0);
    }
    await comoUsuario(db, u.adm);
    const r = await db.query('select id from auditoria');
    expect(r.rows.length).toBeGreaterThan(0);
  });
  it('ninguém escreve ou apaga a auditoria diretamente', async () => {
    await comoUsuario(db, u.adm);
    await expect(db.query(`insert into auditoria (acao) values ('forjado')`)).rejects.toThrow();
    await expect(db.query(`delete from auditoria`)).rejects.toThrow();
  });
  it('registrar_auditoria guarda "quem viu" com a pessoa logada', async () => {
    await comoUsuario(db, u.pastor);
    await db.query(`select registrar_auditoria('ver', 'pessoa_saude', $1, 'teste')`, [p.membro]);
    await comoSistema(db);
    const r = await db.query<{ pessoa_id: string }>(
      `select pessoa_id from auditoria where acao = 'ver' order by id desc limit 1`);
    expect(r.rows[0].pessoa_id).toBe(p.pastor);
  });
});
