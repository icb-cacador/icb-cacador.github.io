// Fase 5, Etapa 1: o site público lê uma única função, sem login, e nada pessoal.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco } from './banco';

let db: PGlite;

beforeAll(async () => {
  db = await criarBanco();
}, 60_000);

describe('Site público', () => {
  it('quem não entrou lê textos, cultura pública, cultos abertos e Pix', async () => {
    await comoSistema(db);
    await db.query(`update cultura_conteudos set publico = false where tipo = 'valor' and ordem = (select min(ordem) from cultura_conteudos where tipo = 'valor')`);
    await db.query(`update eventos_fixos set publico = 'lideranca' where titulo = 'Oração e Louvor'`);
    await comoUsuario(db, null);
    const s = (await db.query<{ s: any }>('select site_publico() s')).rows[0].s;
    expect(s.igreja.email).toBe('contato.icbcacador@gmail.com');
    expect(s.pix).toMatchObject({ chave: 'contato.icbcacador@gmail.com' });
    expect(s.cultos.map((c: any) => c.titulo)).toEqual(['Culto de Celebração', 'Culto de Santa Ceia', 'Reunião de Oração']);
    expect(s.cultos[0]).toMatchObject({ dia_semana: 0, horario: '09:30', regra: 'exceto_primeira' });
    const tipos = new Set(s.cultura.map((c: any) => c.tipo));
    expect([...tipos].every((t) => ['visao', 'missao', 'declaracao', 'proposito', 'valor'].includes(t as string))).toBe(true);
    await comoSistema(db);
    const valores = (await db.query<{ n: number }>(`select count(*)::int n from cultura_conteudos where tipo = 'valor' and ativo and publico`)).rows[0].n;
    expect(s.cultura.filter((c: any) => c.tipo === 'valor')).toHaveLength(valores);
  });

  it('a configuração do site é pública e só o ADM edita', async () => {
    await comoUsuario(db, null);
    const r = await db.query<{ publico: boolean }>(`select publico from configuracoes where chave = 'site'`);
    expect(r.rows).toEqual([{ publico: true }]);
    await expect(db.query(`update configuracoes set valor = '{}' where chave = 'site'`)).rejects.toThrow();
  });
});
