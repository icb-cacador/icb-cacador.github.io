// Fase 2, Etapa 2: funil do Raízes (responsável, contatos, encaminhar ao GC, funil automático pela conta).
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
const visitante = async (nome: string, celular: string) => {
  await como(null, 'select registrar_visitante($1)', [JSON.stringify({ nome, celular, aceite: true })]);
  return (await sistema('select id from raizes_visitantes where nome = $1', [nome]))[0].id as string;
};
const notif = (origem: string, id: string) =>
  sistema(`select pessoas, status, agendada_para > now() + interval '1 hour' futura from notificacoes where origem = $1 and origem_id = $2 order by criado_em`, [origem, id]);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderRaizes', 'ana', 'beto', 'liderGC', 'membro', 'novo'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id <> $1`, [p.novo]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  raizes = (await sistema(`select id from grupos where nome = 'Raízes'`))[0].id;
  for (const n of ['liderRaizes', 'ana', 'beto']) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date)`, [raizes, p[n]]);
  }
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderRaizes, raizes]);
  const igreja = (await sistema(`select id from grupos where tipo = 'igreja' limit 1`))[0].id;
  gc = (await sistema(`insert into grupos (tipo, nome, pai_id) values ('grupo_da_casa', 'GC Centro', $1) returning id`, [igreja]))[0].id;
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date)`, [gc, p.liderGC]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderGC, gc]);
}, 60_000);

describe('Funil do Raízes', () => {
  it('visitante novo avisa a equipe e agenda o alerta de 24h para a liderança', async () => {
    const id = await visitante('Paula Nova', '(49) 98888-1111');
    const [aviso] = await notif('raizes', id);
    expect(aviso.pessoas.sort()).toEqual([p.liderRaizes, p.ana, p.beto].sort());
    const [alerta] = await notif('raizes_sem_responsavel', id);
    expect(alerta).toMatchObject({ pessoas: [p.liderRaizes], status: 'agendada', futura: true });
  });

  it('quem pegar primeiro cuida; outro da equipe não toma; a liderança troca', async () => {
    const id = (await sistema(`select id from raizes_visitantes where nome = 'Paula Nova'`))[0].id;
    await expect(como('membro', 'select definir_responsavel_visitante($1, $2)', [id, p.membro])).rejects.toThrow(/Raízes/);
    await como('ana', 'select definir_responsavel_visitante($1, $2)', [id, p.ana]);
    expect((await notif('raizes_sem_responsavel', id))[0].status).toBe('cancelada');
    expect((await notif('raizes_lembrete', id))[0]).toMatchObject({ pessoas: [p.ana], status: 'agendada' });
    await expect(como('beto', 'select definir_responsavel_visitante($1, $2)', [id, p.beto])).rejects.toThrow(/já cuida/);
    await expect(como('beto', 'select definir_responsavel_visitante($1, $2)', [id, p.liderRaizes])).rejects.toThrow(/liderança/);
    await expect(como('liderRaizes', 'select definir_responsavel_visitante($1, $2)', [id, p.membro])).rejects.toThrow(/servir no Raízes/);
    await como('liderRaizes', 'select definir_responsavel_visitante($1, $2)', [id, p.beto]);
    const lembretes = await notif('raizes_lembrete', id);
    expect(lembretes.map((n) => [n.pessoas[0], n.status])).toEqual([[p.ana, 'cancelada'], [p.beto, 'agendada']]);
    expect((await notif('raizes', id)).at(-1).pessoas).toEqual([p.beto]);
  });

  it('registrar contato leva para "Contato feito" e fica no histórico', async () => {
    const id = (await sistema(`select id from raizes_visitantes where nome = 'Paula Nova'`))[0].id;
    await como('beto', `select registrar_contato_visitante($1, 'whatsapp', 'Respondeu, vem no domingo')`, [id]);
    const d = (await um('ana', 'select visitante_detalhe($1) d', [id])).d;
    expect(d.etapa).toBe('contato');
    expect(d.responsavel).toBe('beto');
    expect(d.contatos[0]).toMatchObject({ tipo: 'whatsapp', anotacao: 'Respondeu, vem no domingo', por: 'beto' });
    expect((await notif('raizes_lembrete', id)).every((n) => n.status === 'cancelada')).toBe(true);
    await expect(como('membro', 'select visitante_detalhe($1)', [id])).rejects.toThrow(/Raízes/);
  });

  it('encaminhar ao GC avisa a liderança do GC, que responde se a pessoa veio', async () => {
    const id = (await sistema(`select id from raizes_visitantes where nome = 'Paula Nova'`))[0].id;
    await como('beto', 'select encaminhar_visitante_gc($1, $2)', [id, gc]);
    const [aviso] = await notif('raizes_gc', id);
    expect(aviso.pessoas).toEqual([p.liderGC]);
    expect((await sistema(`select corpo from notificacoes where origem = 'raizes_gc' and origem_id = $1`, [id]))[0].corpo)
      .toContain('(49) 98888-1111');
    const lista = (await um('liderGC', 'select encaminhados_gc($1) l', [gc])).l;
    expect(lista.map((x: any) => x.nome)).toEqual(['Paula Nova']);
    expect((await um('membro', 'select encaminhados_gc($1) l', [gc])).l).toEqual([]);
    await expect(como('membro', 'select visita_gc_encaminhado($1, true)', [id])).rejects.toThrow(/liderança do GC/);
    await como('liderGC', 'select visita_gc_encaminhado($1, true)', [id]);
    expect((await sistema('select etapa from raizes_visitantes where id = $1', [id]))[0].etapa).toBe('visitou_gc');
    expect((await notif('raizes', id)).at(-1).pessoas).toEqual([p.beto]); // o responsável fica sabendo
  });

  it('o funil anda sozinho quando a pessoa cria a conta (pelo celular)', async () => {
    const id = await visitante('Rui Novo', '49 97777-2222');
    expect((await sistema('select pessoa_id from raizes_visitantes where id = $1', [id]))[0].pessoa_id).toBeNull();
    // cria a conta e preenche o celular (outro formato)
    await sistema(`update pessoas set celular = '(49) 97777-2222' where id = $1`, [p.novo]);
    expect((await sistema('select pessoa_id, etapa from raizes_visitantes where id = $1', [id]))[0]).toEqual({ pessoa_id: p.novo, etapa: 'novo' });
    // entrou num GC
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', current_date)`, [gc, p.novo]);
    expect((await sistema('select etapa from raizes_visitantes where id = $1', [id]))[0].etapa).toBe('visitou_gc');
    // ganhou discipulador
    await como('pastor', 'select definir_discipulador($1, $2)', [p.novo, p.liderGC]);
    expect((await sistema('select etapa from raizes_visitantes where id = $1', [id]))[0].etapa).toBe('discipulado');
    // virou Membro
    await sistema(`update pessoas set papel = 'membro' where id = $1`, [p.novo]);
    expect((await sistema('select etapa from raizes_visitantes where id = $1', [id]))[0].etapa).toBe('membro');
    const hist = (await um('ana', 'select visitante_detalhe($1) d', [id])).d.contatos.map((c: any) => c.anotacao);
    expect(hist).toEqual(['Etapa atualizada sozinha: Membro', 'Etapa atualizada sozinha: Encaminhado ao Discipulado',
      'Etapa atualizada sozinha: Visitou um GC']);
    // o alerta de 24h foi cancelado
    expect((await notif('raizes_sem_responsavel', id))[0].status).toBe('cancelada');
  });

  it('visitante com celular de quem já tem conta já entra ligado; nunca volta etapa', async () => {
    const id = await visitante('Rui de novo', '(49) 97777-2222');
    expect((await sistema('select pessoa_id, etapa from raizes_visitantes where id = $1', [id]))[0]).toEqual({ pessoa_id: p.novo, etapa: 'membro' });
    await como('ana', `select atualizar_visitante($1, 'contato')`, [id]);
    await sistema(`update pessoas set papel = 'membro' where id = $1`, [p.novo]); // nada muda (não é mudança de papel)
    expect((await sistema('select etapa from raizes_visitantes where id = $1', [id]))[0].etapa).toBe('contato');
    await como('ana', `select atualizar_visitante($1, 'arquivado')`, [id]);
    const lista = (await um('ana', 'select raizes_lista() l', [])).l;
    expect(lista.gere).toBe(false);
    expect(lista.equipe.map((x: any) => x.nome).sort()).toEqual(['ana', 'beto', 'liderRaizes']);
    expect(lista.gcs.map((x: any) => x.nome)).toContain('GC Centro');
    expect(lista.visitantes.find((x: any) => x.id === id)).toMatchObject({ etapa: 'arquivado', tem_conta: true });
  });

  it('a tabela de contatos não abre direto', async () => {
    await expect(como('pastor', 'select * from raizes_contatos')).rejects.toThrow(/permission denied/);
  });
});
