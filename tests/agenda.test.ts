// Fase 1C, Etapa 1: agenda (cultos fixos, eventos, público, encontro dos grupos, notificações).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gcA = '';
let ministerio = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const agenda = async (quem: string, dias = 40) =>
  (await como(quem, `select * from agenda(hoje_local(), hoje_local() + $1::int)`, [dias])).rows;
const criar = async (quem: string, dados: Record<string, unknown>) => {
  const base = { titulo: 'Evento', proposito: 'comunhao', inicio: '2099-01-10T22:00:00Z', fim: '2099-01-10T23:00:00Z', ...dados };
  const cols = Object.keys(base);
  return (await como(quem, `insert into eventos (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(base))).rows[0].id as string;
};

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderMin', 'liderGC', 'ana', 'caio', 'visitante'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id <> $1`, [p.visitante]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  gcA = (await sistema(`select id from grupos where tipo = 'grupo_da_casa' order by nome limit 1`))[0].id;
  await sistema(`update grupos set dia_semana = 4, horario = '19:30' where id = $1`, [gcA]);
  ministerio = (await sistema(`insert into grupos (tipo, nome) values ('ministerio', 'Louvor Teste') returning id`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderMin, ministerio]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderGC, gcA]);
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [gcA, p.ana]);
}, 60_000);

describe('Cultos fixos', () => {
  it('geram as próximas 12 semanas, com Santa Ceia só no 1º domingo', async () => {
    const r = await sistema(`select titulo, data_fixa, extract(dow from data_fixa)::int dow, extract(day from data_fixa)::int dia,
                                    to_char(inicio at time zone 'America/Sao_Paulo', 'HH24:MI') hora
                               from eventos where fixo_id is not null order by data_fixa`);
    const domingos = r.filter((x) => x.dow === 0);
    expect(domingos.length).toBeGreaterThanOrEqual(12);
    for (const d of domingos) {
      expect(d.titulo).toBe(d.dia <= 7 ? 'Culto de Santa Ceia' : 'Culto de Celebração');
      expect(d.hora).toBe('09:30');
    }
    expect(new Set(domingos.map((d) => String(d.data_fixa))).size).toBe(domingos.length); // um culto por domingo
    expect(r.filter((x) => x.dow === 4).every((x) => x.titulo === 'Reunião de Oração' && x.hora === '15:30')).toBe(true);
    expect(r.filter((x) => x.dow === 5).every((x) => x.titulo === 'Oração e Louvor' && x.hora === '19:30')).toBe(true);
  });

  it('rodar de novo não duplica', async () => {
    const antes = (await sistema(`select count(*)::int n from eventos`))[0].n;
    await sistema(`select gerar_ocorrencias()`);
    expect((await sistema(`select count(*)::int n from eventos`))[0].n).toBe(antes);
  });

  it('só pastor/ADM mexe nos fixos; mudar o horário atualiza as datas futuras, menos as editadas à mão', async () => {
    const fixo = (await sistema(`select id from eventos_fixos where titulo = 'Oração e Louvor'`))[0].id;
    await como('liderMin', `update eventos_fixos set horario = '20:00' where id = $1`, [fixo]);
    expect((await sistema(`select horario::text h from eventos_fixos where id = $1`, [fixo]))[0].h).toBe('19:30:00');

    const [primeira, segunda] = (await sistema(`select id from eventos where fixo_id = $1 order by data_fixa limit 2`, [fixo])).map((x) => x.id);
    await como('pastor', `update eventos set local = 'Chácara da igreja' where id = $1`, [segunda]);
    expect((await sistema(`select editado from eventos where id = $1`, [segunda]))[0].editado).toBe(true);

    await como('pastor', `update eventos_fixos set horario = '20:00' where id = $1`, [fixo]);
    const hora = async (id: string) => (await sistema(
      `select to_char(inicio at time zone 'America/Sao_Paulo', 'HH24:MI') h from eventos where id = $1`, [id]))[0].h;
    expect(await hora(primeira)).toBe('20:00');
    expect(await hora(segunda)).toBe('19:30');
  });

  it('cancelar uma data (feriado) avisa todo mundo; membro comum não cancela', async () => {
    const id = (await sistema(`select id from eventos where titulo = 'Reunião de Oração' and inicio > now() order by data_fixa limit 1`))[0].id;
    await como('ana', `update eventos set cancelado = true where id = $1`, [id]);
    expect((await sistema(`select cancelado from eventos where id = $1`, [id]))[0].cancelado).toBe(false);
    await como('pastor', `update eventos set cancelado = true where id = $1`, [id]);
    const n = await sistema(`select titulo, publico, corpo from notificacoes where origem = 'evento_cancelado' and origem_id = $1`, [id]);
    expect(n).toHaveLength(1);
    expect(n[0].titulo).toBe('Cancelado: Reunião de Oração');
    expect(n[0].publico).toBe('todos');
    expect(n[0].corpo).toMatch(/^Não vai acontecer qui\. \d\d\/\d\d às 15h30\.$/);
    // continua aparecendo, marcado como cancelado
    expect((await agenda('ana')).find((e) => e.id === id).cancelado).toBe(true);
  });
});

describe('Eventos', () => {
  it('pastor e líder de ministério criam; líder de GC e membro não', async () => {
    await criar('pastor', { titulo: 'Retiro de casais' });
    await criar('liderMin', { titulo: 'Ensaio geral', publico: 'grupos', grupos: [ministerio] });
    await expect(criar('liderGC', { titulo: 'X' })).rejects.toThrow(/row-level security/);
    await expect(criar('ana', { titulo: 'X' })).rejects.toThrow(/row-level security/);
    await expect(criar('pastor', { titulo: 'Sem propósito', proposito: null })).rejects.toThrow(/null value/);
  });

  it('o público decide quem vê', async () => {
    const dias = 365 * 80; // os eventos de teste são em 2099: confere direto na tabela
    void dias;
    const todos = await criar('liderMin', { titulo: 'Bazar beneficente', publico: 'todos' });
    const soMin = await criar('liderMin', { titulo: 'Reunião do Louvor', publico: 'grupos', grupos: [ministerio] });
    const soGC = await criar('pastor', { titulo: 'Confraternização do GC', publico: 'grupos', grupos: [gcA] });
    const lid = await criar('pastor', { titulo: 'Encontro de líderes', publico: 'lideranca' });
    const ve = async (quem: string) => (await como(quem, 'select id from eventos where id = any ($1)', [[todos, soMin, soGC, lid]])).rows.map((x) => x.id);
    expect(new Set(await ve('visitante'))).toEqual(new Set([todos]));
    expect(new Set(await ve('ana'))).toEqual(new Set([todos, soGC]));
    expect(new Set(await ve('caio'))).toEqual(new Set([todos]));
    expect(new Set(await ve('liderGC'))).toEqual(new Set([todos, soGC, lid]));
    expect(new Set(await ve('liderMin'))).toEqual(new Set([todos, soMin, lid]));
    expect(new Set(await ve('pastor'))).toEqual(new Set([todos, soMin, soGC, lid]));
    expect((await como('caio', 'select * from evento_detalhe($1)', [soGC])).rows).toHaveLength(0);
  });

  it('notifica o público ao criar (grupos: só as pessoas do grupo)', async () => {
    const id = await criar('pastor', { titulo: 'Noite de louvor do GC', publico: 'grupos', grupos: [gcA], local: 'Casa da Ana' });
    const n = (await sistema(`select * from notificacoes where origem = 'evento' and origem_id = $1`, [id]))[0];
    expect(n.titulo).toBe('Novo na agenda: Noite de louvor do GC');
    expect(n.corpo).toMatch(/· Casa da Ana$/);
    expect(n.publico).toBe('pessoas');
    expect(n.pessoas).toEqual(expect.arrayContaining([p.ana, p.liderGC]));
    expect(n.pessoas).not.toContain(p.caio);
    const lid = await criar('pastor', { titulo: 'Só líderes', publico: 'lideranca' });
    expect((await sistema(`select so_lideranca from notificacoes where origem_id = $1`, [lid]))[0].so_lideranca).toBe(true);
    const quieto = await criar('pastor', { titulo: 'Sem aviso', avisar: false });
    expect(await sistema(`select 1 from notificacoes where origem_id = $1`, [quieto])).toHaveLength(0);
    expect((await sistema(`select categoria_notificacao('evento') c`))[0].c).toBe('agenda');
  });

  it('quem criou (ou é responsável) edita e apaga; os outros não', async () => {
    const id = await criar('liderMin', { titulo: 'Ensaio' });
    await como('ana', `update eventos set titulo = 'Hackeado' where id = $1`, [id]);
    await como('ana', `delete from eventos where id = $1`, [id]);
    expect((await sistema(`select titulo from eventos where id = $1`, [id]))[0].titulo).toBe('Ensaio');
    await como('liderMin', `update eventos set responsavel_id = $2 where id = $1`, [id, p.caio]);
    await como('caio', `update eventos set titulo = 'Ensaio aberto' where id = $1`, [id]);
    expect((await sistema(`select titulo from eventos where id = $1`, [id]))[0].titulo).toBe('Ensaio aberto');
    await como('liderMin', `delete from eventos where id = $1`, [id]);
    expect(await sistema(`select 1 from eventos where id = $1`, [id])).toHaveLength(0);
    // culto fixo não se apaga (só se cancela)
    const fixo = (await sistema(`select id from eventos where fixo_id is not null limit 1`))[0].id;
    await como('pastor', `delete from eventos where id = $1`, [fixo]);
    expect(await sistema(`select 1 from eventos where id = $1`, [fixo])).toHaveLength(1);
  });
});

describe('Agenda', () => {
  it('mostra os cultos e o encontro do meu GC; quem não é do GC não vê o encontro', async () => {
    const ana = await agenda('ana', 14);
    expect(ana.some((e) => e.origem === 'evento' && e.tipo === 'culto')).toBe(true);
    const gc = ana.filter((e) => e.origem === 'grupo');
    expect([2, 3]).toContain(gc.length); // 14 dias pegam 2 ou 3 encontros semanais, conforme o dia em que o teste roda
    expect(gc[0].grupo_id).toBe(gcA);
    expect(gc[0].tipo).toBe('reuniao');
    expect(gc.every((e) => new Date(e.inicio).getUTCHours() === 22)).toBe(true); // 19h30 em Caçador
    expect((await agenda('liderGC', 14)).filter((e) => e.origem === 'grupo')).toHaveLength(gc.length);
    expect((await agenda('caio', 14)).filter((e) => e.origem === 'grupo')).toHaveLength(0);
  });
  it('está em ordem e vem com quem pode editar', async () => {
    const a = await agenda('pastor', 30);
    const ts = a.map((e) => new Date(e.inicio).getTime());
    expect([...ts].sort((x, y) => x - y)).toEqual(ts);
    expect(a.filter((e) => e.origem === 'evento').every((e) => e.posso_editar)).toBe(true);
    expect((await agenda('ana', 30)).filter((e) => e.origem === 'evento').some((e) => e.posso_editar)).toBe(false);
  });
});
