// Aconselhamento: horários dos pastores, pedido, confirmação, mudança, cancelamento e privacidade.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return (await db.query<T>(sql, params)).rows;
}
const livres = async (quem: string, cons: string[], pedido: string | null = null): Promise<string[]> =>
  (await como(quem, 'select to_jsonb(horarios_aconselhamento($1, $2)) h', [cons.map((c) => p[c]), pedido]))[0].h;
const pedir = async (quem: string, cons: string[], inicio: string, motivo = '', id: string | null = null): Promise<string> =>
  (await como(quem, 'select pedir_aconselhamento($1, $2) id', [id, JSON.stringify({ conselheiros: cons.map((c) => p[c]), inicio, motivo })]))[0].id;
const meu = async (quem: string) => (await como(quem, 'select aconselhamento() a'))[0].a;
const agenda = async (quem: string) => (await como(quem, 'select agenda_aconselhamento() a'))[0].a;
const responder = (quem: string, id: string, sim: boolean, inicio: string, obs: string | null = null) =>
  como(quem, 'select responder_aconselhamento($1, $2, $3, $4)', [id, sim, inicio, obs]);
const avisos = (id: string) => sistema(`select titulo, corpo, pessoas, origem, status, agendada_para from notificacoes where origem_id = $1 order by criado_em, agendada_para`, [id]);
const todosDias = (horas: string[]) => [0, 1, 2, 3, 4, 5, 6].flatMap((dia) => horas.map((hora) => ({ dia, hora })));
const abrir = (quem: string, semana: unknown[], extra = {}) =>
  como(quem, 'select salvar_agenda_aconselhamento($1)', [JSON.stringify({ ativo: true, semana, ...extra })]);

beforeAll(async () => {
  db = await criarBanco();
  for (const n of ['ana', 'beto', 'jovem', 'semdata', 'mateus', 'carol', 'outro', 'lider']) {
    u[n] = await criarUsuario(db, `${n}@exemplo.com`, `${n[0].toUpperCase()}${n.slice(1)} Teste`);
    p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  }
  await sistema(`update pessoas set nascimento = '1990-01-01' where id <> $1`, [p.semdata]);
  await sistema(`update pessoas set nascimento = hoje_local() - 16 * 365 where id = $1`, [p.jovem]);
  await sistema(`update pessoas set papel = 'adm' where id in ($1, $2)`, [p.mateus, p.outro]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.carol]);
  await sistema(`update pessoas set papel = 'lider' where id = $1`, [p.lider]);
}, 60_000);

describe('Horários', () => {
  it('só pastor e ADM abrem agenda; fechada, ninguém aparece', async () => {
    await expect(abrir('ana', [])).rejects.toThrow(/só dos pastores/);
    await expect(abrir('lider', [])).rejects.toThrow(/só dos pastores/);
    await expect(agenda('lider')).rejects.toThrow(/só dos pastores/);
    expect((await meu('ana')).conselheiros).toEqual([]);
    await abrir('mateus', todosDias(['19:30', '20:30']), { ativo: false });
    expect(await livres('ana', ['mateus'])).toEqual([]);
    await abrir('mateus', todosDias(['19:30', '20:30']));
    await abrir('carol', todosDias(['20:30']));
    expect((await meu('ana')).conselheiros.map((c: any) => c.nome)).toEqual(['Carol Teste', 'Mateus Teste']);
    // Quem atende não marca consigo mesmo
    expect((await meu('carol')).conselheiros.map((c: any) => c.nome)).toEqual(['Mateus Teste']);
  });
  it('entre 24 horas e 30 dias, no horário de Caçador; os dois juntos só quando ambos podem', async () => {
    const m = await livres('ana', ['mateus']);
    const r = (await sistema(`select min(t) >= now() + interval '24 hours' a, max((t at time zone 'America/Sao_Paulo')::date) <= hoje_local() + 30 b,
      array_agg(distinct to_char(t at time zone 'America/Sao_Paulo', 'HH24:MI')) c from unnest($1::timestamptz[]) t`, [m]))[0];
    expect(r).toEqual({ a: true, b: true, c: ['19:30', '20:30'] });
    const j = await livres('ana', ['mateus', 'carol']);
    expect(j).toEqual(await livres('ana', ['carol']));
    expect(j.length).toBeLessThan(m.length);
  });
  it('horários próximos demais, a partir de, dia fechado e horário extra', async () => {
    await expect(abrir('mateus', [{ dia: 1, hora: '19:30' }, { dia: 1, hora: '20:00' }])).rejects.toThrow(/50 minutos/);
    const dia = async (n: number) => (await sistema(`select (hoje_local() + $1::int)::text d`, [n]))[0].d as string;
    const total = (await livres('ana', ['mateus'])).length;
    await abrir('mateus', todosDias(['19:30', '20:30']), { a_partir: await dia(10) });
    expect((await livres('ana', ['mateus'])).length).toBe(42);
    await abrir('mateus', todosDias(['19:30', '20:30']), { a_partir: await dia(0) });
    expect((await livres('ana', ['mateus'])).length).toBe(total);
    await como('mateus', 'select salvar_data_aconselhamento($1, $2)', [await dia(5), await dia(6)]);
    expect((await livres('ana', ['mateus'])).length).toBe(total - 4);
    await expect(como('mateus', `select salvar_data_aconselhamento($1, null, '10:00')`, [await dia(5)])).rejects.toThrow(/fechado/);
    await expect(como('mateus', `select salvar_data_aconselhamento($1, null, '19:50')`, [await dia(8)])).rejects.toThrow(/próximo/);
    await como('mateus', `select salvar_data_aconselhamento($1, null, '10:00')`, [await dia(8)]);
    expect((await livres('ana', ['mateus'])).length).toBe(total - 3);
    for (const d of (await agenda('mateus')).datas) {
      await como('carol', 'select tirar_data_aconselhamento($1)', [d.id]); // não mexe na agenda do outro
      await como('mateus', 'select tirar_data_aconselhamento($1)', [d.id]);
    }
    expect((await livres('ana', ['mateus'])).length).toBe(total);
  });
});

describe('Pedido', () => {
  let id = ''; let h: string[] = [];
  it('menor de idade e quem não informou a data de nascimento não pedem', async () => {
    h = await livres('ana', ['mateus']);
    await expect(pedir('jovem', ['mateus'], h[0])).rejects.toThrow(/18 anos/);
    await expect(pedir('semdata', ['mateus'], h[0])).rejects.toThrow(/data de nascimento/);
  });
  it('fica aguardando, segura o horário e avisa sem contar o assunto', async () => {
    id = await pedir('ana', ['mateus'], h[4], 'Conversar sobre SEGREDO');
    expect((await meu('ana')).atual).toMatchObject({ status: 'pedido', motivo: 'Conversar sobre SEGREDO' });
    expect(await livres('beto', ['mateus'])).not.toContain(h[4]);
    await expect(pedir('beto', ['mateus'], h[4])).rejects.toThrow(/não está mais disponível/);
    await expect(pedir('beto', ['mateus'], '2027-01-01T03:33:00Z')).rejects.toThrow(/não está mais disponível/);
    await expect(pedir('ana', ['mateus'], h[6])).rejects.toThrow(/já tem um horário/);
    const a = await avisos(id);
    expect(a.map((x: any) => [x.origem, x.pessoas])).toEqual([['aconselhamento', [p.mateus]], ['aconselhamento_pendente', [p.mateus]]]);
    expect(JSON.stringify(a)).not.toContain('SEGREDO');
    expect((await como('mateus', 'select aconselhamento_pendentes() n'))[0].n).toBe(1);
    expect((await como('carol', 'select aconselhamento_pendentes() n'))[0].n).toBe(0);
  });
  it('só a pessoa e quem atende veem: nem outro ADM, nem a lista de notificações, nem a auditoria', async () => {
    expect((await agenda('mateus')).pedidos[0]).toMatchObject({ motivo: 'Conversar sobre SEGREDO', pessoa: { nome: 'Ana Teste' } });
    expect((await agenda('carol')).pedidos).toEqual([]);
    expect((await agenda('outro')).pedidos).toEqual([]);
    await expect(responder('outro', id, true, h[4])).rejects.toThrow(/não encontrado/);
    await expect(como('beto', 'select cancelar_aconselhamento($1)', [id])).rejects.toThrow(/não encontrado/);
    await expect(como('outro', 'select * from aconselhamento_pedidos')).rejects.toThrow(/permission denied/);
    await expect(como('ana', 'select aconselhamento_livres($1)', [[p.mateus]])).rejects.toThrow(/permission denied/);
    await expect(como(null, 'select aconselhamento()')).rejects.toThrow();
    expect(await como('outro', 'select 1 from notificacoes where origem_id = $1', [id])).toEqual([]);
    expect(await sistema(`select 1 from auditoria where tabela like 'aconselhamento%'`)).toEqual([]);
  });
  it('confirmar avisa a pessoa e agenda os lembretes dos dois lados', async () => {
    await expect(responder('mateus', id, true, h[5])).rejects.toThrow(/mudou o horário/);
    await responder('mateus', id, true, h[4], 'Venha pela porta lateral');
    expect((await meu('ana')).atual).toMatchObject({ status: 'confirmado', resposta: 'Venha pela porta lateral' });
    await expect(responder('mateus', id, false, h[4])).rejects.toThrow(/já foi respondido/);
    const a = await avisos(id);
    const l = a.filter((x: any) => x.origem === 'aconselhamento_lembrete' && x.status === 'agendada');
    expect(l.map((x: any) => x.pessoas[0]).sort()).toEqual([p.ana, p.ana, p.mateus, p.mateus].sort());
    expect(a.find((x: any) => x.origem === 'aconselhamento_pendente').status).toBe('cancelada');
    expect(JSON.stringify(a)).not.toContain('porta lateral');
  });
  it('mudar só o assunto mantém a confirmação; mudar o horário pede outra', async () => {
    await pedir('ana', ['mateus'], h[4], 'Outro assunto', id);
    expect((await meu('ana')).atual).toMatchObject({ status: 'confirmado', motivo: 'Outro assunto' });
    expect(await livres('ana', ['mateus'], id)).toContain(h[4]);
    await expect(pedir('beto', ['mateus'], h[6], '', id)).rejects.toThrow(/não encontrado/);
    await pedir('ana', ['mateus'], h[6], 'Outro assunto', id);
    expect((await meu('ana')).atual).toMatchObject({ status: 'pedido', resposta: null });
    expect((await avisos(id)).filter((x: any) => x.origem === 'aconselhamento_lembrete').every((x: any) => x.status === 'cancelada')).toBe(true);
    expect(await livres('beto', ['mateus'])).toContain(h[4]);
  });
  it('não confirmar envia a observação e libera o horário', async () => {
    await responder('mateus', id, false, h[6], 'Vou viajar nesse dia. Pode ser na outra semana?');
    const m = await meu('ana');
    expect(m.atual).toBeNull();
    expect(m.anteriores[0]).toMatchObject({ status: 'recusado', resposta: 'Vou viajar nesse dia. Pode ser na outra semana?' });
    expect(await livres('beto', ['mateus'])).toContain(h[6]);
    expect((await avisos(id)).at(-1)).toMatchObject({ titulo: 'Seu horário não foi confirmado', pessoas: [p.ana] });
    await expect(pedir('ana', ['mateus'], h[8], '', id)).rejects.toThrow(/encerrado/);
  });
  it('os dois juntos: um responde pelos dois; trocar para um só avisa quem saiu', async () => {
    const j = (await livres('ana', ['mateus', 'carol']))[2];
    const dois = await pedir('ana', ['mateus', 'carol'], j);
    expect(await livres('beto', ['carol'])).not.toContain(j);
    expect((await agenda('carol')).pedidos[0]).toMatchObject({ com: 'Mateus Teste' });
    await responder('carol', dois, true, j);
    expect((await avisos(dois)).some((x: any) => x.titulo === 'Aconselhamento confirmado' && x.pessoas[0] === p.mateus)).toBe(true);
    await pedir('ana', ['carol'], j, '', dois);
    expect((await agenda('mateus')).pedidos).toEqual([]);
    expect((await avisos(dois)).some((x: any) => x.titulo === 'Um horário ficou livre' && x.pessoas[0] === p.mateus)).toBe(true);
    await como('ana', 'select cancelar_aconselhamento($1)', [dois]);
    expect((await meu('ana')).anteriores[0]).toMatchObject({ status: 'cancelado', cancelado_por: 'pessoa' });
    expect(await livres('beto', ['carol'])).toContain(j);
  });
  it('quem atende cancela o confirmado, com observação', async () => {
    const t = (await livres('beto', ['carol']))[3];
    const b = await pedir('beto', ['carol'], t);
    await expect(como('carol', 'select cancelar_aconselhamento($1)', [b])).rejects.toThrow(/confirme ou não confirme/);
    await responder('carol', b, true, t);
    await como('carol', 'select cancelar_aconselhamento($1, $2)', [b, 'Tive um imprevisto']);
    expect((await meu('beto')).anteriores[0]).toMatchObject({ status: 'cancelado', cancelado_por: 'conselheiro', resposta: 'Tive um imprevisto' });
    expect((await avisos(b)).filter((x: any) => x.origem === 'aconselhamento_lembrete' && x.status === 'agendada')).toEqual([]);
  });
  it('depois do horário marca se veio; em 30 dias o texto e os avisos saem', async () => {
    const t = (await livres('beto', ['carol']))[3];
    const b = await pedir('beto', ['carol'], t, 'Assunto do Beto');
    await responder('carol', b, true, t, 'Até lá');
    await expect(como('carol', 'select encerrar_aconselhamento($1, true)', [b])).rejects.toThrow(/depois do horário/);
    await sistema(`update aconselhamento_pedidos set inicio = now() - interval '2 hours', fim = now() - interval '1 hour' where id = $1`, [b]);
    await como('carol', 'select encerrar_aconselhamento($1, true)', [b]);
    await sistema('select limpar_aconselhamento()');
    expect((await sistema('select motivo, status from aconselhamento_pedidos where id = $1', [b]))[0]).toEqual({ motivo: 'Assunto do Beto', status: 'realizado' });
    await sistema(`update aconselhamento_pedidos set inicio = now() - interval '31 days', fim = now() - interval '31 days' where id = $1`, [b]);
    await sistema('select limpar_aconselhamento()');
    expect((await sistema('select motivo, resposta, status from aconselhamento_pedidos where id = $1', [b]))[0]).toEqual({ motivo: null, resposta: null, status: 'realizado' });
    expect(await avisos(b)).toEqual([]);
  });
  it('entra em "baixar meus dados" e some na exclusão do cadastro', async () => {
    expect((await como('ana', 'select meus_dados() d'))[0].d.aconselhamento.length).toBe(2);
    await como('mateus', 'select anonimizar_pessoa($1)', [p.ana]);
    expect(await sistema('select 1 from aconselhamento_pedidos where pessoa_id = $1', [p.ana])).toEqual([]);
    expect(await avisos(id)).toEqual([]);
  });
});
