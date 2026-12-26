// Minhas metas: privadas, por pilar, com passos, porcentagem, diário e lembrete mensal.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let ano = 0;

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return (await db.query<T>(sql, params)).rows;
}
const salvar = async (quem: string, dados: Record<string, unknown>, id: string | null = null) =>
  (await como(quem, 'select salvar_meta($1, $2) id', [id, JSON.stringify({ ano, pilar: 'deus', titulo: 'Ler a Bíblia inteira', passos: [{ titulo: 'Primeiro' }], ...dados })]))[0].id as string;
const ver = async (quem: string, id: string) => (await como(quem, 'select minha_meta($1) m', [id]))[0].m;

beforeAll(async () => {
  db = await criarBanco();
  for (const n of ['ana', 'beto', 'adm', 'caio']) {
    u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
    p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  }
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  ano = (await sistema('select extract(year from hoje_local())::int a'))[0].a;
}, 60_000);

describe('Minhas metas', () => {
  let id = '';
  it('a porcentagem vem dos passos; editar mantém o que já foi feito', async () => {
    id = await salvar('ana', { porque: 'Conhecer mais a Deus', prazo: `${ano}-12-31`, passos: ['a', 'b', 'c'].map((titulo) => ({ titulo })) });
    let m = await ver('ana', id);
    expect(m).toMatchObject({ percentual: 0, status: 'andamento', medida: 'passos', porque: 'Conhecer mais a Deus' });
    expect(m).not.toHaveProperty('pessoa_id');
    await como('ana', 'select marcar_passo_meta($1)', [m.passos[0].id]);
    expect((await ver('ana', id)).percentual).toBe(33);
    await salvar('ana', { passos: [{ titulo: 'novo' }, { id: m.passos[0].id, titulo: 'a revisto' }] }, id);
    m = await ver('ana', id);
    expect(m.passos.map((x: any) => [x.titulo, x.feito])).toEqual([['novo', false], ['a revisto', true]]);
    expect(m.percentual).toBe(50);
    await como('ana', 'select marcar_passo_meta($1, false)', [m.passos[1].id]);
    expect((await ver('ana', id)).percentual).toBe(0);
    await expect(como('ana', 'select registrar_progresso_meta($1, 40)', [id])).rejects.toThrow(/passos concluídos/);
  });

  it('quantidade e porcentagem informada', async () => {
    const q = await salvar('ana', { pilar: 'familia', medida: 'quantidade', alvo: 40, unidade: 'cultos no lar', passos: [] });
    await como('ana', 'select registrar_progresso_meta($1, 10)', [q]);
    expect((await ver('ana', q)).percentual).toBe(25);
    await como('ana', 'select registrar_progresso_meta($1, 50)', [q]);
    expect((await ver('ana', q)).percentual).toBe(100);
    await expect(salvar('ana', { pilar: 'familia', medida: 'quantidade' })).rejects.toThrow(/quantidade/);
    const c = await salvar('ana', { pilar: 'pessoal', medida: 'percentual', passos: [] });
    await como('ana', 'select registrar_progresso_meta($1, 35)', [c]);
    expect((await ver('ana', c)).percentual).toBe(35);
    await expect(como('ana', 'select registrar_progresso_meta($1, 101)', [c])).rejects.toThrow(/válido/);
    // Mudar a forma de medir recomeça a contagem
    await salvar('ana', { pilar: 'pessoal', medida: 'quantidade', alvo: 10, passos: [] }, c);
    expect((await ver('ana', c)).percentual).toBe(0);
  });

  it('ninguém mais vê nem muda: nem o ADM', async () => {
    const passo = (await ver('ana', id)).passos[0].id;
    await como('ana', 'select comentar_meta($1, $2)', [id, 'Comecei hoje']);
    const com = (await ver('ana', id)).comentarios[0];
    expect(com.texto).toBe('Comecei hoje');
    for (const quem of ['beto', 'adm']) {
      for (const [sql, arg] of [['minha_meta', id], ['apagar_meta', id], ['marcar_passo_meta', passo], ['apagar_comentario_meta', com.id]] as const) {
        await expect(como(quem, `select ${sql}($1)`, [arg])).rejects.toThrow(/não encontrada/);
      }
      await expect(salvar(quem, {}, id)).rejects.toThrow(/não encontrada/);
      await expect(como(quem, `select comentar_meta($1, 'oi')`, [id])).rejects.toThrow(/não encontrada/);
      expect((await como(quem, 'select minhas_metas($1) m', [ano]))[0].m.metas).toEqual([]);
      for (const t of ['metas', 'meta_passos', 'meta_comentarios']) await expect(como(quem, `select * from ${t}`)).rejects.toThrow(/permission denied/);
    }
    await expect(como(null, 'select minhas_metas()')).rejects.toThrow();
    await expect(como('ana', 'select meta_json(m) from metas m')).rejects.toThrow(/permission denied/);
    // Não dá para puxar o passo de outra pessoa para a própria meta
    await expect(salvar('beto', { passos: [{ id: passo, titulo: 'x' }] })).rejects.toThrow(/Passo não encontrado/);
    await como('ana', 'select apagar_comentario_meta($1)', [com.id]);
    expect((await ver('ana', id)).comentarios).toEqual([]);
  });

  it('até 2 em andamento por pilar; pausar ou concluir abre espaço', async () => {
    const b = await salvar('ana', { titulo: 'Orar todo dia' });
    await expect(salvar('ana', { titulo: 'Terceira' })).rejects.toThrow(/2 metas em andamento/);
    await como('ana', `select mudar_situacao_meta($1, 'pausada')`, [b]);
    const c = await salvar('ana', { titulo: 'Terceira' });
    await expect(como('ana', `select mudar_situacao_meta($1, 'andamento')`, [b])).rejects.toThrow(/2 metas em andamento/);
    await como('ana', `select mudar_situacao_meta($1, 'concluida')`, [c]);
    expect(await ver('ana', c)).toMatchObject({ percentual: 100, status: 'concluida' });
    await como('ana', `select mudar_situacao_meta($1, 'andamento')`, [b]);
    expect((await ver('ana', b)).concluida_em).toBeNull();
    // Mudar de pilar também respeita o limite
    const f = await salvar('ana', { pilar: 'ministerio', titulo: 'Servir' });
    await expect(salvar('ana', { pilar: 'deus' }, f)).rejects.toThrow(/2 metas em andamento/);
  });

  it('confere os dados', async () => {
    await expect(salvar('beto', { pilar: 'x' })).rejects.toThrow(/pilar/);
    await expect(salvar('beto', { titulo: ' ' })).rejects.toThrow(/frase curta/);
    await expect(salvar('beto', { passos: [] })).rejects.toThrow(/pelo menos um passo/);
    await expect(salvar('beto', { passos: [{ titulo: ' ' }] })).rejects.toThrow(/Cada passo/);
    await expect(salvar('beto', { ano: ano + 3 })).rejects.toThrow(/este ano ou para o próximo/);
    await expect(salvar('beto', { prazo: `${ano + 1}-01-10` })).rejects.toThrow(/dentro de/);
    expect(await salvar('beto', { ano: ano + 1 })).toBeTruthy();
  });

  it('lembrete mensal no dia 1º, só para quem tem meta em andamento naquele ano', async () => {
    const agendar = async (d: string) => (await sistema('select agendar_lembrete_metas($1) n', [d]))[0].n;
    expect(await agendar(`${ano}-01-01`)).toBe(0);
    expect(await agendar(`${ano}-03-02`)).toBe(0);
    expect(await agendar(`${ano}-03-01`)).toBe(1); // ana; beto só tem meta no ano que vem
    expect(await agendar(`${ano}-03-01`)).toBe(0);
    const [n] = await sistema(`select id, pessoas, url, corpo, to_char(criada_para at time zone 'America/Sao_Paulo', 'HH24:MI') h from notificacoes where origem = 'metas'`);
    expect(n).toMatchObject({ pessoas: [p.ana], url: '#/metas', h: '08:00' });
    await sistema(`insert into preferencias_notificacao (pessoa_id, categorias) values ($1, '{"metas": false}')`, [p.ana]);
    expect(await sistema('select publico_da_notificacao($1)', [n.id])).toHaveLength(0);
  });

  it('LGPD: saem em "meus dados" e somem na anonimização', async () => {
    await salvar('caio', { titulo: 'Caminhar' });
    const d = (await como('caio', 'select meus_dados() d'))[0].d;
    expect(d.metas.map((m: any) => m.titulo)).toEqual(['Caminhar']);
    expect(d.cadastro.id).toBe(p.caio);
    await como('adm', 'select anonimizar_pessoa($1)', [p.caio]);
    expect((await sistema('select count(*)::int n from metas where pessoa_id = $1', [p.caio]))[0].n).toBe(0);
    await como('ana', 'select apagar_meta($1)', [id]);
    expect((await sistema('select count(*)::int n from meta_passos where meta_id = $1', [id]))[0].n).toBe(0);
  });
});
