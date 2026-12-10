// Fase 3, Etapa 1: banco de músicas do Louvor (cifra, marcadores, quem vê e edita).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
const g: Record<string, string> = {};

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];
const j = (x: unknown) => JSON.stringify(x);

const CIFRA = `[Intro] G  D  Em  C

G           D
Grande é o Senhor
Em          C
E mui digno de louvor`;

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderLouvor', 'gabi', 'liderRaizes', 'membro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  for (const r of await sistema(`select id, nome from grupos where tipo = 'ministerio'`)) g[r.nome] = r.id;
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', current_date, '{Vocal}')`,
    [g['Louvor'], p.gabi]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider'), ($3, $4, 'lider')`,
    [p.liderLouvor, g['Louvor'], p.liderRaizes, g['Raízes']]);
}, 60_000);

describe('Banco de músicas do Louvor', () => {
  let musica = '';

  it('só a equipe do Louvor e a liderança veem', async () => {
    expect((await um('gabi', 'select ve_louvor() v')).v).toBe(true);
    expect((await um('pastor', 'select ve_louvor() v')).v).toBe(true);
    expect((await um('membro', 'select ve_louvor() v')).v).toBe(false);
    expect((await um('liderRaizes', 'select ve_louvor() v')).v).toBe(false);
    await expect(como('membro', `select musicas_louvor('', '')`)).rejects.toThrow(/equipe do Louvor/);
    await expect(como('membro', 'select * from musicas')).rejects.toThrow();
    expect((await um('gabi', `select musicas_louvor('', '') r`)).r.posso_editar).toBe(false);
    expect((await um('liderLouvor', `select musicas_louvor('', '') r`)).r.posso_editar).toBe(true);
  });

  it('a liderança do Louvor cadastra com cifra, BPM e marcadores', async () => {
    const dados = { titulo: 'Grande é o Senhor', artista: 'Adhemar de Campos', tom: 'G', bpm: '72', cifra: CIFRA,
      marcadores: ['Adoração', ' adoração ', 'Santa Ceia', ''], link_cifra: 'https://www.cifraclub.com.br/x/', novo: true };
    await expect(como('gabi', 'select salvar_musica(null, $1)', [j(dados)])).rejects.toThrow(/liderança do Louvor/);
    musica = (await um('liderLouvor', 'select salvar_musica(null, $1) id', [j(dados)])).id;
    const m = (await um('gabi', 'select musica($1) m', [musica])).m;
    expect(m).toMatchObject({ titulo: 'Grande é o Senhor', tom: 'G', bpm: 72, marcadores: ['Adoração', 'Santa Ceia'],
      link_cifra: 'https://www.cifraclub.com.br/x/', posso_editar: false, vezes: 0, atualizado_por: 'liderLouvor' });
    expect(m.cifra).toContain('mui digno');
    // Mesmo título e artista: pelo banco (novo) recusa; pelo roteiro devolve a que já existe
    await expect(como('liderLouvor', 'select salvar_musica(null, $1)', [j({ ...dados, titulo: 'grande é o senhor' })]))
      .rejects.toThrow(/Já existe/);
    expect((await um('liderLouvor', 'select salvar_musica(null, $1) id', [j({ titulo: 'GRANDE É O SENHOR', artista: 'adhemar de campos' })])).id)
      .toBe(musica);
    await expect(como('liderLouvor', 'select salvar_musica(null, $1)', [j({ titulo: 'X', marcadores: Array.from({ length: 9 }, (_, i) => `m${i}`) })]))
      .rejects.toThrow(/até 8 marcadores/);
  });

  it('busca por título, trecho da letra e marcador', async () => {
    await um('pastor', 'select salvar_musica(null, $1)', [j({ titulo: 'Te louvarei', artista: 'Toque no Altar', tom: 'D', marcadores: ['Celebração'] })]);
    const todas = (await um('gabi', `select musicas_louvor('', '') r`)).r;
    expect(todas.musicas.map((m: any) => m.titulo)).toEqual(['Grande é o Senhor', 'Te louvarei']);
    expect(todas.marcadores).toEqual(['Adoração', 'Celebração', 'Santa Ceia']);
    expect(todas.musicas[0].tem_cifra).toBe(true);
    expect((await um('gabi', `select musicas_louvor('mui digno', '') r`)).r.musicas.map((m: any) => m.titulo)).toEqual(['Grande é o Senhor']);
    expect((await um('gabi', `select musicas_louvor('', 'celebração') r`)).r.musicas.map((m: any) => m.titulo)).toEqual(['Te louvarei']);
  });

  it('quem monta roteiro de outro ministério só cadastra o básico, sem alterar', async () => {
    const id = (await um('liderRaizes', 'select salvar_musica(null, $1) id', [j({ titulo: 'Nova', tom: 'A', cifra: 'A  E', bpm: 90, marcadores: ['x'] })])).id;
    const m = (await um('pastor', 'select musica($1) m', [id])).m;
    expect(m).toMatchObject({ titulo: 'Nova', tom: 'A', cifra: '', bpm: null, marcadores: [] });
    await expect(como('liderRaizes', 'select salvar_musica($1, $2)', [id, j({ tom: 'B' })])).rejects.toThrow(/liderança do Louvor/);
    await expect(como('liderRaizes', 'select apagar_musica($1)', [id])).rejects.toThrow(/liderança do Louvor/);
    await um('liderLouvor', 'select apagar_musica($1)', [id]);
    expect(await sistema('select 1 from musicas where id = $1', [id])).toHaveLength(0);
  });

  it('altera a cifra e mostra o histórico dos cultos', async () => {
    await um('liderLouvor', 'select salvar_musica($1, $2)', [musica, j({ tom: 'A', bpm: '', cifra: 'A  E\nnova letra' })]);
    let m = (await um('gabi', 'select musica($1) m', [musica])).m;
    expect(m).toMatchObject({ tom: 'A', bpm: null, cifra: 'A  E\nnova letra', titulo: 'Grande é o Senhor' });
    const outra = (await um('liderLouvor', 'select salvar_musica(null, $1) id', [j({ titulo: 'Outra' })])).id;
    await expect(como('liderLouvor', 'select salvar_musica($1, $2)', [outra, j({ titulo: 'Grande é o Senhor', artista: 'Adhemar de Campos' })]))
      .rejects.toThrow(/Já existe/);
    // Entrou no roteiro de um culto: aparece no histórico e não pode mais ser apagada
    const ev = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Culto de Celebração', 'culto', 'adoracao', now() - interval '2 days', now() - interval '2 days' + interval '2 hours') returning id`))[0].id;
    await um('liderLouvor', 'select salvar_roteiro($1, $2)', [ev, j([{ titulo: 'Louvor', musicas: [{ musica_id: musica, tom: 'Bb' }] }])]);
    m = (await um('gabi', 'select musica($1) m', [musica])).m;
    expect(m.vezes).toBe(1);
    expect(m.historico[0]).toMatchObject({ evento_id: ev, tom: 'Bb' });
    expect((await um('gabi', `select musicas_louvor('Grande', '') r`)).r.musicas[0].ultima).toBeTruthy();
    await expect(como('liderLouvor', 'select apagar_musica($1)', [musica])).rejects.toThrow(/histórico/);
  });
});
