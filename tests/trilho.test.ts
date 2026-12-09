// Fase 2, Etapa 3: Trilho com aprovações (requisitos, "Já fiz", fila de aprovação, vira Membro).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let raizes = '';
let gc = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];
const req = async (nome: string) => (await sistema('select id from trilho_requisitos where nome = $1 and ativo', [nome]))[0].id as string;
const etapa = async (ordem: number) => (await sistema('select id from trilho_etapas where ordem = $1 and ativo', [ordem]))[0].id as string;
const trilho = async (quem: string, de?: string) => (await um(quem, 'select meu_trilho($1) t', [de ?? null])).t;

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderRaizes', 'liderGC', 'membro', 'visita', 'outro', 'adm'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id in ($1, $2, $3)`, [p.liderRaizes, p.liderGC, p.membro]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  raizes = (await sistema(`select id from grupos where nome = 'Raízes'`))[0].id;
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date)`, [raizes, p.liderRaizes]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderRaizes, raizes]);
  const igreja = (await sistema(`select id from grupos where tipo = 'igreja' limit 1`))[0].id;
  gc = (await sistema(`insert into grupos (tipo, nome, pai_id) values ('grupo_da_casa', 'GC Centro', $1) returning id`, [igreja]))[0].id;
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date), ($1, $3, 'ativo', current_date)`, [gc, p.liderGC, p.visita]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderGC, gc]);
}, 60_000);

describe('Trilho', () => {
  it('tem as 4 etapas iniciais; quem já era Membro conta como etapa 1 concluída (pela mudança de papel)', async () => {
    expect((await sistema('select nome from trilho_etapas where ativo order by ordem')).map((x) => x.nome))
      .toEqual(['Conhecendo Cristo', 'Crescendo em Cristo', 'Servindo Cristo', 'Compartilhando Cristo']);
    const t = await trilho('membro');
    expect(t.etapas.map((e: any) => e.status)).toEqual(['concluida', 'atual', 'proxima', 'proxima']);
    const v = await trilho('visita');
    expect(v.etapas[0].status).toBe('atual');
    expect(v.etapas[0].requisitos.map((r: any) => r.estado)).toEqual(['falta', 'falta', 'falta', 'falta', 'falta']);
  });

  it('quem vê o Trilho de alguém: a própria pessoa, quem aprova e a liderança do GC; outros não', async () => {
    expect((await trilho('liderGC', p.visita)).pessoa.nome).toBe('visita');
    expect((await trilho('liderRaizes', p.visita)).pode_aprovar).toBe(true);
    await expect(como('outro', 'select meu_trilho($1)', [p.visita])).rejects.toThrow(/não pode ver/);
    await expect(como('liderGC', 'select fila_trilho()')).rejects.toThrow(/Só quem aprova/);
  });

  it('"Já fiz" vira aviso para quem aprova; requisitos automáticos não aceitam aviso', async () => {
    await como('visita', 'select informar_requisito($1)', [await req('Curso de Membresia')]);
    const [n] = await sistema(`select pessoas from notificacoes where origem = 'trilho_pedido'`);
    expect(n.pessoas.sort()).toEqual([p.pastor, p.liderRaizes].sort());
    await expect(como('visita', 'select informar_requisito($1)', [await req('Ter um discipulador')])).rejects.toThrow(/sozinho/);
    const fila = (await um('pastor', 'select fila_trilho() f')).f;
    expect(fila.pedidos).toHaveLength(1);
    expect(fila.pedidos[0]).toMatchObject({ nome: 'visita', requisito: 'Curso de Membresia' });
    await expect(como('visita', 'select confirmar_requisito($1, $2)', [p.visita, await req('Batismo')])).rejects.toThrow(/não aprova|outra pessoa/);
    await expect(como('liderGC', 'select confirmar_requisito($1, $2)', [p.visita, await req('Batismo')])).rejects.toThrow(/não aprova/);
  });

  it('confirmando os obrigatórios, nasce a pendência; aprovar a etapa 1 vira Membro', async () => {
    await como('liderRaizes', 'select confirmar_requisito($1, $2)', [p.visita, await req('Curso de Membresia')]);
    await como('liderRaizes', 'select confirmar_requisito($1, $2)', [p.visita, await req('Batismo')]);
    expect((await um('pastor', 'select fila_trilho() f')).f.aptos).toHaveLength(0);
    await como('pastor', 'select confirmar_requisito($1, $2)', [p.visita, await req('Entrevista com o pastor')]);
    const fila = (await um('pastor', 'select fila_trilho() f')).f;
    expect(fila.aptos).toHaveLength(1);
    expect(fila.aptos[0]).toMatchObject({ nome: 'visita', etapa: 'Conhecendo Cristo', ordem: 1 });
    expect((await trilho('visita')).etapas[0].status).toBe('aguardando');
    expect((await sistema(`select pessoas from notificacoes where origem = 'trilho_apto'`))[0].pessoas.sort()).toEqual([p.pastor, p.liderRaizes].sort());
    await expect(como('pastor', 'select decidir_aprovacao_trilho($1, false, null)', [fila.aptos[0].id])).rejects.toThrow(/o que ainda falta/);
    await como('liderRaizes', 'select decidir_aprovacao_trilho($1, true, $2)', [fila.aptos[0].id, 'Bem-vindo à família!']);
    expect((await sistema('select papel from pessoas where id = $1', [p.visita]))[0].papel).toBe('membro');
    const t = await trilho('visita');
    expect(t.etapas[0]).toMatchObject({ status: 'concluida', aprovado_por: 'liderRaizes', comentario: 'Bem-vindo à família!' });
    expect(t.etapas[1].status).toBe('atual');
    const [aviso] = await sistema(`select corpo, pessoas from notificacoes where origem = 'trilho' and pessoas = array[$1::uuid] order by criado_em desc limit 1`, [p.visita]);
    expect(aviso.corpo).toMatch(/Agora você é Membro/);
  });

  it('"Ainda não" volta para a pessoa com o comentário e só retorna à fila com algo novo', async () => {
    for (const r of ['Curso CCE', 'Encontro de Princípios', 'Aliança de Maturidade']) {
      await como('pastor', 'select confirmar_requisito($1, $2)', [p.visita, await req(r)]);
    }
    expect((await um('pastor', 'select fila_trilho() f')).f.aptos).toHaveLength(0); // falta o discipulador (automático)
    await sistema(`insert into discipulados (discipulador_id, discipulo_id) values ($1, $2)`, [p.liderGC, p.visita]);
    let fila = (await um('pastor', 'select fila_trilho() f')).f;
    expect(fila.aptos.map((a: any) => a.etapa)).toEqual(['Crescendo em Cristo']);
    await como('pastor', 'select decidir_aprovacao_trilho($1, false, $2)', [fila.aptos[0].id, 'Vamos conversar antes.']);
    expect((await trilho('visita')).etapas[1]).toMatchObject({ status: 'atual', comentario: 'Vamos conversar antes.' });
    expect((await um('pastor', 'select fila_trilho() f')).f.aptos).toHaveLength(0);
    await como('pastor', 'select confirmar_requisito($1, $2, true, $3)', [p.visita, await req('Curso CCE'), '2026-11-01']);
    fila = (await um('pastor', 'select fila_trilho() f')).f;
    expect(fila.aptos).toHaveLength(1);
  });

  it('ninguém aprova a própria etapa; a liderança pode marcar uma etapa direto', async () => {
    await sistema(`update pessoas set papel = 'visitante' where id = $1`, [p.outro]);
    await expect(como('liderRaizes', 'select marcar_etapa_trilho($1, $2, true)', [p.liderRaizes, await etapa(2)])).rejects.toThrow(/outra pessoa/);
    await como('pastor', 'select marcar_etapa_trilho($1, $2, true, $3)', [p.outro, await etapa(1), 'Batizado e membro há anos.']);
    expect((await sistema('select papel from pessoas where id = $1', [p.outro]))[0].papel).toBe('membro');
  });

  it('exigir o Trilho para servir só vale quando o ADM liga', async () => {
    const louvor = (await sistema(`select id from grupos where nome = 'Louvor'`))[0]?.id;
    const funcao = (await sistema(`insert into escala_funcoes (grupo_id, nome) values ($1, 'Teste') returning id`, [louvor]))[0].id;
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date)`, [louvor, p.membro]);
    expect((await sistema('select pode_servir($1, $2) x', [p.membro, funcao]))[0].x).toBe(true);
    await expect(como('pastor', 'select salvar_trilho($1, $2)', ['[]', '{}'])).rejects.toThrow(/Só o ADM/);
    const cfg = (await um('adm', 'select trilho_config() c')).c;
    await como('adm', 'select salvar_trilho($1, $2)', [JSON.stringify(cfg.etapas), JSON.stringify({ exigir_servir: true })]);
    expect((await sistema('select pode_servir($1, $2) x', [p.membro, funcao]))[0].x).toBe(false);
    await como('pastor', 'select marcar_etapa_trilho($1, $2, true)', [p.membro, await etapa(2)]);
    await como('pastor', 'select marcar_etapa_trilho($1, $2, true)', [p.membro, await etapa(3)]);
    expect((await sistema('select pode_servir($1, $2) x', [p.membro, funcao]))[0].x).toBe(true);
  });

  it('o ADM edita: requisito novo, requisito tirado (desativado), etapa renomeada', async () => {
    const cfg = (await um('adm', 'select trilho_config() c')).c;
    cfg.etapas[0].nome = 'Conhecendo a Cristo';
    cfg.etapas[0].requisitos = cfg.etapas[0].requisitos.filter((r: any) => r.nome !== 'Aliança de Membresia');
    cfg.etapas[0].requisitos.push({ nome: 'Idade mínima de 12 anos', tipo: 'outro', obrigatorio: false });
    await como('adm', 'select salvar_trilho($1)', [JSON.stringify(cfg.etapas)]);
    const novo = (await um('adm', 'select trilho_config() c')).c;
    expect(novo.etapas[0].nome).toBe('Conhecendo a Cristo');
    expect(novo.etapas[0].requisitos.map((r: any) => r.nome)).toContain('Idade mínima de 12 anos');
    expect(novo.etapas[0].requisitos.map((r: any) => r.nome)).not.toContain('Aliança de Membresia');
    expect((await sistema(`select ativo from trilho_requisitos where nome = 'Aliança de Membresia'`))[0].ativo).toBe(false);
    expect(novo.config.exigir_servir).toBe(true); // sem p_config, a configuração fica como estava
  });

  it('anônimo não chama nada do Trilho', async () => {
    await expect(como(null, 'select meu_trilho()')).rejects.toThrow(/permission denied/);
    await expect(como(null, 'select fila_trilho()')).rejects.toThrow(/permission denied/);
  });
});
