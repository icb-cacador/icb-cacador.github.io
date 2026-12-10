// Fase 3, Etapa 2: repertório do culto (quem monta, publicar e avisar, roteiro, anotações).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
const f: Record<string, string> = {};
let louvor = '';
let culto = '';
let outro = '';
const mus: Record<string, string> = {};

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
const escalar = (funcao: string, evento: string, pessoa: string) =>
  sistema(`insert into escalas (funcao_id, evento_id, data, pessoa_id, publicada, status)
           select $1, id, (inicio at time zone 'America/Sao_Paulo')::date, $3, true, 'confirmado' from eventos where id = $2`, [funcao, evento, pessoa]);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderLouvor', 'ministra', 'vocal', 'projecao', 'kids', 'membro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  louvor = (await sistema(`select id from grupos where tipo = 'ministerio' and nome = 'Louvor'`))[0].id;
  const kids = (await sistema(`select id from grupos where tipo = 'ministerio' and nome = 'Kids'`))[0].id;
  for (const [n, at] of [['ministra', '{Ministro(a),Vocal}'], ['vocal', '{Vocal}'], ['projecao', '{Projeção}']] as const) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', current_date, $3)`, [louvor, p[n], at]);
  }
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', current_date, '{Professor(a)}')`, [kids, p.kids]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderLouvor, louvor]);
  for (const r of await sistema(`select id, nome from escala_funcoes`)) f[r.nome] = r.id;
  culto = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Culto de Celebração', 'culto', 'adoracao', now() + interval '3 days', now() + interval '3 days 2 hours') returning id`))[0].id;
  outro = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Culto de Sexta', 'culto', 'adoracao', now() + interval '5 days', now() + interval '5 days 2 hours') returning id`))[0].id;
  await escalar(f['Ministro(a) de louvor'], culto, p.ministra);
  await escalar(f['Vocal'], culto, p.vocal);
  await escalar(f['Projeção'], culto, p.projecao);
  await escalar(f['Professor(a)'], culto, p.kids);
  await escalar(f['Vocal'], outro, p.vocal);
  for (const t of ['Manhã de Graça', 'Casa de Festa', 'Firme']) {
    mus[t] = (await um('liderLouvor', 'select salvar_musica(null, $1) id', [j({ titulo: t, tom: 'G', cifra: 'G  D\nletra' })])).id;
  }
}, 60_000);

describe('Repertório do culto', () => {
  it('a migração cria a função Ministro(a) de louvor, que monta o repertório', async () => {
    const r = (await sistema(`select f.atuacao, f.monta_repertorio, g.atuacoes from escala_funcoes f join grupos g on g.id = f.grupo_id where f.nome = 'Ministro(a) de louvor'`))[0];
    expect(r.monta_repertorio).toBe(true);
    expect(r.atuacao).toBe('Ministro(a)');
    expect(r.atuacoes).toContain('Ministro(a)');
    // Quem ministra também canta: não conta como conflito; as outras funções do louvor continuam se cruzando
    const conflito = async (pessoa: string, funcao: string) =>
      (await sistema(`select conflito_escala($1, $2, $3, (select (inicio at time zone 'America/Sao_Paulo')::date from eventos where id = $3)) c`, [pessoa, funcao, culto]))[0].c;
    expect(await conflito(p.ministra, f['Vocal'])).toBeNull();
    expect(await conflito(p.vocal, f['Ministro(a) de louvor'])).toBeNull();
    expect(await conflito(p.vocal, f['Projeção'])).toMatch(/Vocal/);
  });

  it('quem ministra no culto e a liderança montam; os outros não', async () => {
    const dados = { recado: 'Ensaio sábado 16h', musicas: [{ musica_id: mus['Manhã de Graça'], tom: 'A', observacao: 'começa só voz e violão' }, { musica_id: mus['Casa de Festa'] }] };
    await expect(como('vocal', 'select salvar_repertorio($1, $2)', [culto, j(dados)])).rejects.toThrow(/quem ministra/);
    await expect(como('kids', 'select salvar_repertorio($1, $2)', [culto, j(dados)])).rejects.toThrow(/quem ministra/);
    // Ministra só no culto em que está escalada
    await expect(como('ministra', 'select salvar_repertorio($1, $2)', [outro, j(dados)])).rejects.toThrow(/quem ministra/);
    expect((await um('ministra', 'select salvar_repertorio($1, $2) r', [culto, j(dados)])).r).toEqual({ publicado: false });
    await expect(como('ministra', 'select salvar_repertorio($1, $2)', [culto, j({ musicas: [{ musica_id: mus['Firme'] }, { musica_id: mus['Firme'] }] })]))
      .rejects.toThrow(/repetida/);
    // A liderança também
    expect((await um('liderLouvor', `select repertorio($1) r`, [outro])).r.posso_editar).toBe(true);
  });

  it('rascunho: só quem monta vê as músicas', async () => {
    const rasc = (await um('vocal', 'select repertorio($1) r', [culto])).r;
    expect(rasc.publicado).toBe(false);
    expect(rasc.musicas).toEqual([]);
    expect(rasc.equipe.map((x: any) => x.funcao)).toEqual(['Ministro(a) de louvor', 'Vocal', 'Projeção']);
    const meu = (await um('ministra', 'select repertorio($1) r', [culto])).r;
    expect(meu.posso_editar).toBe(true);
    expect(meu.musicas.map((m: any) => [m.titulo, m.tom, m.tom_original, m.observacao])).toEqual([
      ['Manhã de Graça', 'A', 'G', 'começa só voz e violão'], ['Casa de Festa', 'G', 'G', ''],
    ]);
    expect(meu.musicas[0].cifra).toContain('letra');
    await expect(como('kids', 'select repertorio($1)', [culto])).rejects.toThrow(/equipe do Louvor/);
    await expect(como('membro', 'select repertorio($1)', [culto])).rejects.toThrow(/equipe do Louvor/);
  });

  it('publicar avisa a equipe escalada no Louvor; mudança depois avisa uma vez só', async () => {
    const dados = { recado: 'Ensaio sábado 16h', musicas: [{ musica_id: mus['Manhã de Graça'], tom: 'A' }, { musica_id: mus['Casa de Festa'] }], publicar: true };
    await expect(como('ministra', 'select salvar_repertorio($1, $2)', [culto, j({ musicas: [], publicar: true })])).rejects.toThrow(/pelo menos uma/);
    expect((await um('ministra', 'select salvar_repertorio($1, $2) r', [culto, j(dados)])).r).toEqual({ publicado: true });
    let avisos = await sistema(`select titulo, corpo, url, pessoas, status from notificacoes where origem = 'repertorio' and origem_id = $1`, [culto]);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].titulo).toBe('Repertório publicado');
    expect(avisos[0].url).toBe(`#/louvor/culto/${culto}`);
    expect(avisos[0].corpo).toContain('Manhã de Graça (A)');
    expect([...avisos[0].pessoas].sort()).toEqual([p.vocal, p.projecao].sort());
    expect((await um('vocal', 'select repertorio($1) r', [culto])).r.musicas).toHaveLength(2);

    // Salvar igual não avisa; mudar avisa; mudar de novo só atualiza o mesmo aviso
    await um('ministra', 'select salvar_repertorio($1, $2)', [culto, j({ ...dados, publicar: false })]);
    expect(await sistema(`select 1 from notificacoes where origem = 'repertorio' and titulo = 'Repertório alterado'`)).toHaveLength(0);
    await um('ministra', 'select salvar_repertorio($1, $2)', [culto, j({ musicas: [...dados.musicas, { musica_id: mus['Firme'] }] })]);
    await um('liderLouvor', 'select salvar_repertorio($1, $2)', [culto, j({ musicas: [{ musica_id: mus['Firme'], tom: 'E' }, ...dados.musicas] })]);
    avisos = await sistema(`select corpo, pessoas from notificacoes where origem = 'repertorio' and titulo = 'Repertório alterado'`);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].corpo.split('\n')[1]).toBe('Firme (E)');
    expect(avisos[0].pessoas).toContain(p.ministra);
  });

  it('o momento Louvor do roteiro mostra o repertório e a lista de próximos cultos', async () => {
    await um('pastor', 'select salvar_roteiro($1, $2)', [culto, j([
      { titulo: 'Abertura' }, { titulo: 'Louvor', funcao_id: f['Vocal'] }, { titulo: 'Palavra' }])]);
    const r = (await um('kids', 'select roteiro($1) r', [culto])).r;
    expect(r.ve_repertorio).toBe(false);
    expect(r.itens[1].louvor).toBe(true);
    expect(r.itens[1].musicas.map((m: any) => m.titulo)).toEqual(['Firme', 'Manhã de Graça', 'Casa de Festa']);
    expect(r.itens[0].musicas).toEqual([]);
    expect((await um('vocal', 'select roteiro($1) r', [culto])).r.ve_repertorio).toBe(true);

    const cultos = (await um('vocal', 'select cultos_louvor() c')).c;
    const c = cultos.find((x: any) => x.evento_id === culto);
    expect(c).toMatchObject({ publicado: true, musicas: 3, ministro: 'ministra', minhas_funcoes: ['Vocal'], posso_editar: false });
    expect(cultos.find((x: any) => x.evento_id === outro)).toMatchObject({ publicado: false, musicas: 0, ministro: null });
    await expect(como('kids', 'select cultos_louvor()')).rejects.toThrow(/equipe do Louvor/);
  });

  it('culto antigo montado só pelo roteiro continua contando', async () => {
    const antigo = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Culto antigo', 'culto', 'adoracao', now() - interval '7 days', now() - interval '7 days' + interval '2 hours') returning id`))[0].id;
    await um('pastor', 'select salvar_roteiro($1, $2)', [antigo, j([{ titulo: 'Louvor', musicas: [{ musica_id: mus['Casa de Festa'], tom: 'D' }] }])]);
    const r = (await um('vocal', 'select repertorio($1) r', [antigo])).r;
    expect(r.publicado).toBe(true);
    expect(r.musicas.map((m: any) => [m.titulo, m.tom])).toEqual([['Casa de Festa', 'D']]);
    const m = (await um('vocal', 'select musica($1) m', [mus['Casa de Festa']])).m;
    expect(m.vezes).toBe(2);
    expect(m.historico.map((x: any) => x.tom)).toEqual(['G', 'D']);
    await expect(como('liderLouvor', 'select apagar_musica($1)', [mus['Firme']])).rejects.toThrow(/histórico/);
  });

  it('anotação da equipe (liderança e quem ministra) e nota pessoal (só a pessoa vê)', async () => {
    await expect(como('vocal', 'select salvar_anotacao_equipe($1, $2)', [mus['Firme'], 'x'])).rejects.toThrow(/quem ministra/);
    await um('ministra', 'select salvar_anotacao_equipe($1, $2)', [mus['Firme'], '  A ponte é 2x  ']);
    expect((await um('vocal', 'select musica($1) m', [mus['Firme']])).m).toMatchObject({ anotacao_equipe: 'A ponte é 2x', posso_anotar: false });
    expect((await um('ministra', 'select musica($1) m', [mus['Firme']])).m.posso_anotar).toBe(true);

    await um('vocal', 'select salvar_nota_pessoal($1, $2)', [mus['Firme'], 'Faço a 2ª voz']);
    expect((await um('vocal', 'select musica($1) m', [mus['Firme']])).m.minha_nota).toBe('Faço a 2ª voz');
    expect((await um('ministra', 'select musica($1) m', [mus['Firme']])).m.minha_nota).toBe('');
    expect((await um('vocal', 'select repertorio($1) r', [culto])).r.musicas[0].minha_nota).toBe('Faço a 2ª voz');
    await um('vocal', 'select salvar_nota_pessoal($1, $2)', [mus['Firme'], '  ']);
    expect(await sistema('select 1 from musica_notas')).toHaveLength(0);
    await expect(como('kids', 'select salvar_nota_pessoal($1, $2)', [mus['Firme'], 'x'])).rejects.toThrow(/equipe do Louvor/);
    await expect(como('membro', 'select * from musica_notas')).rejects.toThrow();
    await expect(como('membro', 'select * from repertorios')).rejects.toThrow();
  });

  it('quem ministra cadastra uma música nova só com o básico', async () => {
    const id = (await um('ministra', 'select salvar_musica(null, $1) id', [j({ titulo: 'Nova da Ministra', tom: 'C', cifra: 'C' })])).id;
    expect((await um('pastor', 'select musica($1) m', [id])).m).toMatchObject({ tom: 'C', cifra: '' });
    await expect(como('ministra', 'select salvar_musica($1, $2)', [id, j({ tom: 'D' })])).rejects.toThrow(/liderança do Louvor/);
    await expect(como('vocal', 'select salvar_musica(null, $1)', [j({ titulo: 'X' })])).rejects.toThrow(/liderança do Louvor/);
  });
});
