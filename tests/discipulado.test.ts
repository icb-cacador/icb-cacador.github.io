// Fase 2, Etapa 1: discipulado (quem cuida de quem, encontros privados, árvore, alertas, guia).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gc = '';
let gc2 = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'lider', 'ana', 'bia', 'caio', 'dora', 'visita', 'lider2'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'visitante' where id = $1`, [p.visita]);
  const igreja = (await sistema(`select id from grupos where tipo = 'igreja' limit 1`))[0].id;
  gc = (await sistema(`insert into grupos (tipo, nome, pai_id) values ('grupo_da_casa', 'GC Teste', $1) returning id`, [igreja]))[0].id;
  gc2 = (await sistema(`insert into grupos (tipo, nome, pai_id) values ('grupo_da_casa', 'GC Dois', $1) returning id`, [igreja]))[0].id;
  for (const n of ['lider', 'ana', 'bia', 'visita']) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date - 60)`, [gc, p[n]]);
  }
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date - 60)`, [gc2, p.caio]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider'), ($3, $4, 'lider')`, [p.lider, gc, p.lider2, gc2]);
}, 60_000);

describe('Discipulado', () => {
  it('vem com o guia de encontros e as tabelas não abrem direto', async () => {
    expect((await um('ana', 'select jsonb_array_length(guia_discipulado()) n')).n).toBe(9);
    for (const t of ['discipulados', 'discipulado_encontros', 'discipulado_guia']) {
      await expect(como('pastor', `select * from ${t}`)).rejects.toThrow(/permission denied/);
    }
  });

  it('pastores e líderes de GC já discipulam; os demais, se um pastor indicar', async () => {
    const pode = async (n: string) => (await sistema('select pode_discipular($1) ok', [p[n]]))[0].ok;
    expect(await pode('pastor')).toBe(true);
    expect(await pode('lider')).toBe(true);
    expect(await pode('ana')).toBe(false);
    await expect(como('lider', 'select marcar_discipulador($1, true)', [p.ana])).rejects.toThrow(/pastores/);
    await expect(como('pastor', 'select marcar_discipulador($1, true)', [p.visita])).rejects.toThrow(/Membro/);
    await como('pastor', 'select marcar_discipulador($1, true)', [p.ana]);
    expect(await pode('ana')).toBe(true);
  });

  it('a liderança do GC define o discipulador de quem é do GC; o aviso e o lembrete saem', async () => {
    await expect(como('ana', 'select definir_discipulador($1, $2)', [p.bia, p.ana])).rejects.toThrow(/pastores e a liderança/);
    await expect(como('lider', 'select definir_discipulador($1, $2)', [p.caio, p.lider])).rejects.toThrow(/pastores e a liderança/);
    await expect(como('lider', 'select definir_discipulador($1, $2)', [p.bia, p.dora])).rejects.toThrow(/indicada/);
    const id = (await um('lider', 'select definir_discipulador($1, $2) id', [p.ana, p.lider])).id;
    expect(id).toBeTruthy();
    await como('lider', 'select definir_discipulador($1, $2)', [p.bia, p.ana]);
    await como('pastor', 'select definir_discipulador($1, $2)', [p.caio, p.lider2]);
    const avisos = await sistema(`select pessoas from notificacoes where origem = 'discipulado' and origem_id = $1`, [id]);
    expect(avisos.map((a) => a.pessoas).flat()).toEqual([p.ana]); // o líder fez a ação: só a Ana recebe
    const lembrete = await sistema(`select pessoas, agendada_para > now() futuro from notificacoes
                                    where origem = 'discipulado_lembrete' and origem_id = $1 and status = 'agendada'`, [id]);
    expect(lembrete).toHaveLength(1);
    expect(lembrete[0].pessoas).toEqual([p.lider]);
    // a Ana vê quem cuida dela; não há ciclo
    const meu = await um('ana', 'select meu_discipulado() m');
    expect(meu.m.meu_discipulador.nome).toBe('lider');
    expect(meu.m.discipulos.map((d: any) => d.nome)).toEqual(['bia']);
    await expect(como('lider', 'select definir_discipulador($1, $2)', [p.lider, p.pastor])).rejects.toThrow(/pastores/);
    await como('pastor', 'select marcar_discipulador($1, true)', [p.bia]);
    await expect(como('pastor', 'select definir_discipulador($1, $2)', [p.lider, p.bia])).rejects.toThrow(/debaixo do cuidado/);
  });

  it('só o discipulador registra encontros; o conteúdo fica com ele e os pastores', async () => {
    const d = (await sistema(`select id from discipulados where discipulo_id = $1 and fim is null`, [p.ana]))[0].id;
    const dados = { data: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }), tema: 'Vida devocional', conversa: 'Conversamos sobre a família.', proximos_passos: 'Ler Marcos' };
    await expect(como('ana', 'select registrar_encontro_discipulado(null, $1, $2)', [d, dados])).rejects.toThrow(/Só quem discipula/);
    await expect(como('lider', 'select registrar_encontro_discipulado(null, $1, $2)', [d, { ...dados, data: '2099-01-01' }]))
      .rejects.toThrow(/hoje ou antes/);
    const e = (await um('lider', 'select registrar_encontro_discipulado(null, $1, $2) id', [d, dados])).id;
    const det = (await um('lider', 'select discipulado_detalhe($1) d', [d])).d;
    expect(det.encontros_lista[0].conversa).toBe('Conversamos sobre a família.');
    expect(det.meu).toBe(true);
    await expect(como('ana', 'select discipulado_detalhe($1)', [d])).rejects.toThrow(/discipulador e os pastores/);
    await expect(como('lider2', 'select discipulado_detalhe($1)', [d])).rejects.toThrow(/discipulador e os pastores/);
    expect((await um('pastor', 'select discipulado_detalhe($1) d', [d])).d.encontros_lista).toHaveLength(1);
    expect(await sistema(`select 1 from auditoria where tabela = 'discipulado_encontros' and registro_id = $1 and pessoa_id = $2`, [d, p.pastor]))
      .toHaveLength(1);
    // a Ana vê só a data do último encontro, sem o conteúdo
    const meu = (await um('ana', 'select meu_discipulado() m')).m;
    expect(meu.meu_discipulador.ultimo_encontro).toBe(dados.data);
    expect(JSON.stringify(meu)).not.toContain('família');
    await expect(como('pastor', 'select apagar_encontro_discipulado($1)', [e])).rejects.toThrow(/Só quem discipula/);
  });

  it('a árvore: pastores veem toda; cada um vê a própria parte', async () => {
    const nomes = (a: any) => a.nos.map((n: any) => n.nome).sort();
    expect(nomes((await um('pastor', 'select arvore_discipulado() a')).a)).toEqual(['ana', 'bia', 'caio']);
    expect(nomes((await um('lider', 'select arvore_discipulado() a')).a)).toEqual(['ana', 'bia']);
    expect(nomes((await um('ana', 'select arvore_discipulado() a')).a)).toEqual(['bia']);
    expect(nomes((await um('bia', 'select arvore_discipulado() a')).a)).toEqual([]);
  });

  it('alertas: sem discipulador, gente demais, sem encontro e faltas no GC', async () => {
    await expect(como('lider', 'select cuidado_discipulado()')).rejects.toThrow(/pastores/);
    await sistema(`update configuracoes set valor = '{"limite": 1, "dias_sem_encontro": 21, "faltas_gc": 3}' where chave = 'discipulado'`);
    await como('lider', 'select definir_discipulador($1, $2)', [p.visita, p.lider]);
    // a Bia começou há 30 dias e nunca teve encontro
    await sistema(`update discipulados set inicio = current_date - 30 where discipulo_id = $1`, [p.bia]);
    // 3 encontros do GC sem a Bia (a Ana foi a todos)
    for (const k of [3, 2, 1]) {
      const r = (await sistema(`insert into gc_relatorios (grupo_id, semana, houve_encontro, data_encontro)
                                values ($1, segunda_da_semana(current_date - 7 * $2), true, segunda_da_semana(current_date - 7 * $2) + 2) returning id`, [gc, k]))[0].id;
      await sistema(`insert into gc_presencas values ($1, $2), ($1, $3)`, [r, p.ana, p.lider]);
    }
    const c = (await um('pastor', 'select cuidado_discipulado() c')).c;
    expect(c.sem_discipulador.map((x: any) => x.nome).sort()).toEqual(['dora', 'lider', 'lider2']);
    expect(c.sobrecarregados.map((x: any) => x.nome)).toEqual(['lider']);
    expect(c.sem_encontro.map((x: any) => x.discipulo)).toEqual(['bia']);
    expect(c.faltando_gc.map((x: any) => [x.nome, x.faltas])).toEqual([['bia', 3], ['visita', 3]]);
    // a Ana (discipuladora da Bia) recebe o alerta no Início
    const a = (await um('ana', 'select alertas_discipulado() a')).a;
    expect(a.meus.map((x: any) => x.nome)).toEqual(['bia']);
    expect(a.sem_discipulador).toBeNull();
    expect((await um('pastor', 'select alertas_discipulado() a')).a.sem_discipulador).toBe(3);
  });

  it('quem ainda cuida de alguém não deixa de ser discipulador; trocar encerra o anterior', async () => {
    await expect(como('pastor', 'select marcar_discipulador($1, false)', [p.ana])).rejects.toThrow(/ainda cuida/);
    await como('pastor', 'select definir_discipulador($1, $2)', [p.bia, p.pastor]);
    expect(await sistema(`select discipulador_id from discipulados where discipulo_id = $1 order by fim nulls first`, [p.bia]))
      .toEqual([{ discipulador_id: p.pastor }, { discipulador_id: p.ana }]);
    await como('pastor', 'select marcar_discipulador($1, false)', [p.ana]);
    expect((await sistema('select pode_discipular($1) ok', [p.ana]))[0].ok).toBe(false);
    // encerrar (sem discipulador)
    await como('pastor', 'select definir_discipulador($1, null)', [p.visita]);
    expect(await sistema(`select 1 from discipulados where discipulo_id = $1 and fim is null`, [p.visita])).toHaveLength(0);
  });

  it('os pastores editam o guia; os itens tirados ficam inativos', async () => {
    await expect(como('lider', `select salvar_guia_discipulado('[]')`)).rejects.toThrow(/pastores/);
    const guia = (await um('pastor', 'select guia_discipulado() g')).g;
    await como('pastor', 'select salvar_guia_discipulado($1)', [JSON.stringify([guia[1], { titulo: 'Encontro novo' }, guia[0]])]);
    const novo = (await um('ana', 'select guia_discipulado() g')).g;
    expect(novo.map((x: any) => x.titulo)).toEqual([guia[1].titulo, 'Encontro novo', guia[0].titulo]);
    expect((await sistema(`select count(*)::int n from discipulado_guia where not ativo`))[0].n).toBe(7);
  });
});
