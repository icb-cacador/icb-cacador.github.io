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

describe('Metas: compartilhar, revisar e painel', () => {
  let id = '';
  let disc = '';
  const definir = async (discipulo: string, discipulador: string | null) => (await como('adm', 'select definir_discipulador($1, $2) id', [p[discipulo], discipulador && p[discipulador]]))[0].id;
  beforeAll(async () => {
    for (const n of ['davi', 'eva', 'gil']) {
      u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
      p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
    }
    await sistema(`select set_config('icb.sistema', '1', false)`);
    await sistema(`update pessoas set papel = 'membro' where id in ($1, $2, $3)`, [p.davi, p.eva, p.gil]);
    await sistema(`select set_config('icb.sistema', '', false)`);
    for (const n of ['eva', 'gil']) await como('adm', 'select marcar_discipulador($1, true)', [p[n]]);
    id = await salvar('davi', { titulo: 'Orar com a família' });
    await como('davi', 'select comentar_meta($1, $2)', [id, 'Só para mim']);
  });

  it('compartilha só a meta escolhida, sem o diário; ninguém além do discipulador vê', async () => {
    await expect(como('davi', 'select compartilhar_meta($1)', [id])).rejects.toThrow(/ainda não tem um discipulador/);
    disc = await definir('davi', 'eva');
    const outra = await salvar('davi', { pilar: 'pessoal', titulo: 'Particular' });
    await expect(ver('eva', id)).rejects.toThrow(/não encontrada/);
    await expect(como('davi', `select conversar_meta($1, 'oi')`, [id])).rejects.toThrow(/Compartilhe a meta/);
    await como('davi', 'select compartilhar_meta($1)', [id]);
    const m = await ver('eva', id);
    expect(m).toMatchObject({ minha: false, pessoa: 'davi', comentarios: [], compartilhada: true });
    expect(JSON.stringify(m)).not.toContain('Só para mim');
    expect(m).not.toHaveProperty('compartilhada_com');
    expect((await ver('davi', id)).comentarios).toHaveLength(1);
    await expect(ver('eva', outra)).rejects.toThrow(/não encontrada/);
    const lista = (await como('eva', 'select metas_do_discipulado($1) m', [disc]))[0].m;
    expect(lista.map((x: any) => x.titulo)).toEqual(['Orar com a família']);
    expect(JSON.stringify(lista)).not.toContain('Só para mim');
    for (const quem of ['adm', 'gil']) {
      await expect(ver(quem, id)).rejects.toThrow(/não encontrada/);
      await expect(como(quem, `select conversar_meta($1, 'oi')`, [id])).rejects.toThrow(/não encontrada/);
      expect((await como(quem, 'select metas_do_discipulado($1) m', [disc]))[0].m).toEqual([]);
      for (const t of ['meta_conversas', 'meta_revisoes']) await expect(como(quem, `select * from ${t}`)).rejects.toThrow(/permission denied/);
    }
  });

  it('o discipulador conversa, mas não muda a meta; os avisos não contam o conteúdo', async () => {
    await como('eva', 'select conversar_meta($1, $2)', [id, 'Estou orando por vocês']);
    await como('davi', 'select conversar_meta($1, $2)', [id, 'Obrigado!']);
    const c = (await ver('davi', id)).conversa;
    expect(c.map((x: any) => [x.autor, x.meu, x.texto])).toEqual([['eva', false, 'Estou orando por vocês'], ['davi', true, 'Obrigado!']]);
    const passo = (await ver('eva', id)).passos[0].id;
    await expect(como('eva', 'select marcar_passo_meta($1)', [passo])).rejects.toThrow(/não encontrada/);
    await expect(como('eva', 'select apagar_meta($1)', [id])).rejects.toThrow(/não encontrada/);
    await expect(como('eva', 'select compartilhar_meta($1, false)', [id])).rejects.toThrow(/não encontrada/);
    await expect(como('davi', 'select apagar_conversa_meta($1)', [c[0].id])).rejects.toThrow(/não encontrada/);
    await como('davi', 'select apagar_conversa_meta($1)', [c[1].id]);
    const avisos = await sistema(`select titulo, corpo, pessoas, categoria_notificacao(origem) cat from notificacoes where origem = 'metas_partilha' order by criado_em, titulo`);
    expect(avisos).toHaveLength(3);
    expect(avisos.every((a: any) => a.cat === 'metas' && a.pessoas.length === 1)).toBe(true);
    expect(JSON.stringify(avisos)).not.toMatch(/Orar com a família|orando por vocês|Obrigado/);
  });

  it('trocar o discipulador ou parar de compartilhar corta o acesso; o novo não herda nada', async () => {
    const novo = await definir('davi', 'gil');
    await expect(ver('eva', id)).rejects.toThrow(/não encontrada/);
    await expect(ver('gil', id)).rejects.toThrow(/não encontrada/);
    expect((await como('eva', 'select metas_do_discipulado($1) m', [disc]))[0].m).toEqual([]);
    expect(await ver('davi', id)).toMatchObject({ compartilhada: false, discipulador: 'gil' });
    await como('davi', 'select compartilhar_meta($1)', [id]);
    expect((await ver('gil', id)).conversa).toEqual([]);
    expect((await como('gil', 'select metas_do_discipulado($1) m', [novo]))[0].m).toHaveLength(1);
    await como('davi', 'select compartilhar_meta($1, false)', [id]);
    await expect(ver('gil', id)).rejects.toThrow(/não encontrada/);
    // Parou de compartilhar, trocou de discipulador e compartilhou de novo: conversa antiga também não passa
    await como('davi', 'select compartilhar_meta($1)', [id]);
    await como('davi', `select conversar_meta($1, 'para o gil')`, [id]);
    await como('davi', 'select compartilhar_meta($1, false)', [id]);
    await definir('davi', 'eva');
    await como('davi', 'select compartilhar_meta($1)', [id]);
    const textos = async (quem: string) => (await ver(quem, id)).conversa.map((x: any) => x.texto);
    expect(await textos('eva')).toEqual(['Estou orando por vocês']); // só a conversa dela
    expect(await textos('davi')).toEqual(['Estou orando por vocês', 'para o gil']);
  });

  it('revisões: abrem em junho e dezembro, são privadas e exigem metas no ano', async () => {
    const aberta = async (a: number, per: string) => (await sistema('select revisao_aberta($1, $2) x', [a, per]))[0].x;
    expect(await aberta(2020, 'junho')).toBe(true);
    expect(await aberta(ano + 1, 'junho')).toBe(false);
    await salvar('davi', { ano: ano + 1 });
    const dados = JSON.stringify({ deus_fez: 'Muito', ajustes: '', gratidao: 'Família' });
    await expect(como('davi', `select salvar_revisao_metas($1, 'junho', $2)`, [ano + 1, dados])).rejects.toThrow(/ainda não chegou/);
    await expect(como('gil', `select salvar_revisao_metas($1, 'junho', $2)`, [ano, dados])).rejects.toThrow(/não tem metas/);
    // Leva uma meta para um ano passado, em que a revisão já está aberta em qualquer dia
    await sistema('alter table metas drop constraint metas_ano_check');
    await sistema('insert into metas (pessoa_id, ano, pilar, titulo) values ($1, 2020, $2, $3)', [p.davi, 'deus', 'Antiga']);
    await expect(como('davi', `select salvar_revisao_metas(2020, 'junho', '{}')`)).rejects.toThrow(/pelo menos uma/);
    await expect(como('davi', `select salvar_revisao_metas(2020, 'junho', $1)`, [JSON.stringify({ deus_fez: 'x'.repeat(2001) })])).rejects.toThrow(/2000 letras/);
    await como('davi', `select salvar_revisao_metas(2020, 'junho', $1)`, [dados]);
    await como('davi', `select salvar_revisao_metas(2020, 'junho', $1)`, [dados]);
    const r = (await como('davi', `select minha_revisao_metas(2020, 'junho') r`))[0].r;
    expect(r).toMatchObject({ aberta: true, revisao: { deus_fez: 'Muito', ajustes: null, gratidao: 'Família' }, metas: [{ titulo: 'Antiga' }] });
    expect((await como('davi', 'select minhas_metas(2020) m'))[0].m.revisoes).toMatchObject({ junho: true, dezembro: true, feitas: ['junho'] });
    expect((await como('eva', `select minha_revisao_metas(2020, 'junho') r`))[0].r.revisao).toBeNull();
    expect((await como('davi', 'select meus_dados() d'))[0].d.metas_revisoes).toHaveLength(1);
  });

  it('em junho e dezembro o lembrete chama para a revisão e inclui quem já concluiu', async () => {
    const m = await salvar('gil', { titulo: 'Já terminei' });
    await como('gil', `select mudar_situacao_meta($1, 'concluida')`, [m]);
    for (const [mes, per, tem] of [['05', '', false], ['06', 'junho', true], ['12', 'dezembro', true]] as const) {
      await sistema('select agendar_lembrete_metas($1)', [`${ano}-${mes}-01`]);
      const [n] = await sistema(`select url, pessoas from notificacoes where origem = 'metas' and to_char(criada_para at time zone 'America/Sao_Paulo', 'MM') = $1`, [mes]);
      expect(n.url).toBe(per ? `#/metas/revisao/${ano}/${per}` : '#/metas');
      expect(n.pessoas.includes(p.gil)).toBe(tem);
    }
  });

  it('painel: só totais, só para a liderança e a partir de 5 pessoas', async () => {
    await expect(como('davi', 'select painel_metas()')).rejects.toThrow(/Só pastores/);
    const painel = async () => (await como('adm', 'select painel_metas() x'))[0].x;
    expect((await painel()).find((x: any) => x.ano === ano + 1)).toEqual({ ano: ano + 1, poucos: true });
    for (const n of ['ana', 'eva', 'gil', 'adm', 'beto']) await salvar(n, { ano: ano + 1, pilar: 'ministerio', titulo: 'Segredo' });
    const x = (await painel()).find((y: any) => y.ano === ano + 1);
    expect(x).toMatchObject({ poucos: false, pessoas: 6, metas: 7, concluidas: 0, media: 0, pilares: { deus: 2, familia: 0, pessoal: 0, ministerio: 5 } });
    expect(JSON.stringify(x)).not.toMatch(/Segredo|ana|eva/);
  });

  it('LGPD: a anonimização apaga revisões e conversas', async () => {
    await como('eva', `select conversar_meta($1, 'Mensagem da eva')`, [id]);
    await como('adm', 'select anonimizar_pessoa($1)', [p.eva]);
    expect((await sistema('select texto from meta_conversas where meta_id = $1', [id])).map((x) => x.texto)).toEqual(['para o gil']);
    await como('adm', 'select anonimizar_pessoa($1)', [p.davi]);
    expect((await sistema('select count(*)::int n from meta_revisoes where pessoa_id = $1', [p.davi]))[0].n).toBe(0);
  });
});
