// Nome completo: a pessoa e o ADM podem mudar; precisa ter nome e sobrenome, sem abreviar.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';
import { erroNomeCompleto, formatarNome } from '../src/nucleos/pessoas/nome';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query(sql, params);
}
const nome = async (quem: string) => (await sistema(`select nome from pessoas where id = $1`, [p[quem]]))[0].nome;

beforeAll(async () => {
  db = await criarBanco();
  u.adm = await criarUsuario(db, 'adm.inicial@icbcacador.com.br', 'Mateus Miotto');
  u.ana = await criarUsuario(db, 'ana@exemplo.com', 'ANA SOUZA');
  u.bruno = await criarUsuario(db, 'bruno@exemplo.com', 'Bruno');
  for (const k of Object.keys(u)) {
    p[k] = (await sistema(`select id from pessoas where auth_user_id = $1`, [u[k]]))[0].id;
  }
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  await sistema(`update pessoas set papel = 'membro' where id = any($1)`, [[p.ana, p.bruno]]);
}, 60_000);

describe('Nome completo', () => {
  it('o nome do Google entra como veio, sem bloquear', async () => {
    expect(await nome('ana')).toBe('ANA SOUZA');
    expect(await nome('bruno')).toBe('Bruno');
  });

  it('a pessoa precisa informar nome e sobrenome, sem abreviar', async () => {
    await expect(como('bruno', `update pessoas set nome = 'Bruninho' where id = $1`, [p.bruno])).rejects.toThrow(/nome completo/);
    await expect(como('bruno', `update pessoas set nome = 'Bruno R.' where id = $1`, [p.bruno])).rejects.toThrow(/nome completo/);
    await expect(como('bruno', `update pessoas set nome = 'Bruno R' where id = $1`, [p.bruno])).rejects.toThrow(/nome completo/);
    await expect(como('bruno', `update pessoas set nome = 'Bruno da' where id = $1`, [p.bruno])).rejects.toThrow(/nome completo/);
    await como('bruno', `update pessoas set nome = 'bruno da silva rech' where id = $1`, [p.bruno]);
    expect(await nome('bruno')).toBe('Bruno da Silva Rech');
  });

  it('mudar outros campos não exige corrigir o nome antigo', async () => {
    await sistema(`update pessoas set nome = 'Bruno' where id = $1`, [p.bruno]);
    await como('bruno', `update pessoas set celular = '(49) 99999-0000' where id = $1`, [p.bruno]);
    expect(await nome('bruno')).toBe('Bruno');
  });

  it('o ADM corrige o nome de qualquer pessoa; outro membro não', async () => {
    await como('adm', `update pessoas set nome = 'Bruno Rech' where id = $1`, [p.bruno]);
    expect(await nome('bruno')).toBe('Bruno Rech');
    await expect(como('adm', `update pessoas set nome = 'Bruno' where id = $1`, [p.bruno])).rejects.toThrow(/nome completo/);
    const r = await como('ana', `update pessoas set nome = 'Outro Nome' where id = $1`, [p.bruno]);
    expect(r.affectedRows ?? 0).toBe(0);
    expect(await nome('bruno')).toBe('Bruno Rech');
  });

  it('o app usa a mesma regra do banco', () => {
    expect(formatarNome('  MARIA  DOS SANTOS ')).toBe('Maria dos Santos');
    expect(formatarNome('McDonald Silva')).toBe('McDonald Silva');
    expect(erroNomeCompleto('Maria')).toMatch(/nome completo/);
    expect(erroNomeCompleto('Maria S.')).toMatch(/sem abreviar/);
    expect(erroNomeCompleto('Maria de')).toMatch(/nome completo/);
    expect(erroNomeCompleto('Maria e Silva')).toBeNull();
    expect(erroNomeCompleto('Maria dos Santos')).toBeNull();
  });
});
