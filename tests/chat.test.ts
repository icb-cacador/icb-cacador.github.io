// Fase 1B, Etapa 4: chat (conversa de grupo e direta; quem lê; push juntando mensagens; silenciar).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gcA = '';
let gcB = '';
let chatA = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const enviar = async (quem: string, conversa: string, texto: string) =>
  (await como(quem, 'insert into mensagens (conversa_id, texto) values ($1, $2) returning id', [conversa, texto])).rows[0].id as string;
const lista = async (quem: string) => (await como(quem, 'select * from conversas_lista()')).rows;
const pushes = (conversa: string) =>
  sistema(`select * from notificacoes where origem = 'chat' and origem_id = $1 order by criado_em`, [conversa]);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderA', 'ana', 'bia', 'caio', 'visitante', 'supervisor'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n === 'ana' ? 'Ana Souza' : n === 'bia' ? 'Bia Lima' : n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id <> $1`, [p.visitante]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  [gcA, gcB] = (await sistema(`select id from grupos where tipo = 'grupo_da_casa' order by nome limit 2`)).map((x) => x.id);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderA, gcA]);
  const pai = (await sistema(`select pai_id from grupos where id = $1`, [gcA]))[0].pai_id;
  if (pai) await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor')`, [p.supervisor, pai]);
  for (const [g, x] of [[gcA, 'ana'], [gcA, 'bia'], [gcA, 'visitante'], [gcB, 'caio']] as const) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [g, p[x]]);
  }
}, 60_000);

describe('Chat do grupo', () => {
  it('cada grupo já tem a sua conversa (e grupos novos também)', async () => {
    const r = await sistema(`select count(*)::int n from grupos g where tipo <> 'igreja'
                              and not exists (select 1 from conversas c where c.grupo_id = g.id)`);
    expect(r[0].n).toBe(0);
    chatA = (await como('ana', 'select abrir_conversa_grupo($1) id', [gcA])).rows[0].id;
    expect(chatA).toBeTruthy();
  });

  it('participantes e liderança do grupo estão no chat; pastor de fora, supervisão e visitante não', async () => {
    for (const q of ['ana', 'bia', 'liderA']) expect((await lista(q)).map((c) => c.id)).toContain(chatA);
    for (const q of ['pastor', 'caio', 'supervisor', 'visitante']) expect((await lista(q)).map((c) => c.id)).not.toContain(chatA);
    await expect(como('pastor', 'select abrir_conversa_grupo($1)', [gcA])).rejects.toThrow(/não participa/);
    await expect(como('visitante', 'select abrir_conversa_grupo($1)', [gcA])).rejects.toThrow(/não participa/);
  });

  it('só quem está no chat envia e lê', async () => {
    await enviar('ana', chatA, 'Oi, pessoal! Quinta tem GC?');
    await expect(enviar('caio', chatA, 'Intruso')).rejects.toThrow(/row-level security/);
    await expect(enviar('pastor', chatA, 'Intruso')).rejects.toThrow(/row-level security/);
    expect((await como('pastor', 'select * from mensagens where conversa_id = $1', [chatA])).rows).toHaveLength(0);
    expect((await como('pastor', 'select * from mensagens_lista($1)', [chatA])).rows).toHaveLength(0);
    expect((await como('bia', 'select texto from mensagens_lista($1)', [chatA])).rows.map((m) => m.texto))
      .toEqual(['Oi, pessoal! Quinta tem GC?']);
  });

  it('quem sai do grupo sai do chat; quem entra, entra', async () => {
    await sistema(`update grupo_membros set saiu_em = current_date, status = 'inativo' where grupo_id = $1 and pessoa_id = $2`, [gcA, p.bia])
      .catch(() => sistema(`update grupo_membros set saiu_em = current_date where grupo_id = $1 and pessoa_id = $2`, [gcA, p.bia]));
    expect((await como('bia', 'select * from mensagens_lista($1)', [chatA])).rows).toHaveLength(0);
    await sistema(`update grupo_membros set saiu_em = null, status = 'ativo' where grupo_id = $1 and pessoa_id = $2`, [gcA, p.bia]);
    expect((await como('bia', 'select * from mensagens_lista($1)', [chatA])).rows).toHaveLength(1);
  });

  it('não lidas, marcar como lida e mensagem apagada', async () => {
    const minha = (await lista('bia')).find((c) => c.id === chatA);
    expect(minha.nao_lidas).toBe(1);
    expect(minha.ultima_texto).toBe('Oi, pessoal! Quinta tem GC?');
    expect(minha.ultima_autor).toBe('Ana');
    await como('bia', 'select marcar_lida($1)', [chatA]);
    expect((await lista('bia')).find((c) => c.id === chatA).nao_lidas).toBe(0);

    const id = await enviar('bia', chatA, 'Mensagem errada');
    await expect(como('ana', 'select apagar_mensagem($1)', [id])).rejects.toThrow(/não encontrada/);
    await expect(como('bia', `update mensagens set texto = 'editada' where id = $1`, [id])).rejects.toThrow(/permission denied/);
    expect((await como('bia', 'select texto from mensagens where id = $1', [id])).rows[0].texto).toBe('Mensagem errada');
    await como('bia', 'select apagar_mensagem($1)', [id]);
    const m = (await como('ana', 'select texto, apagada from mensagens_lista($1) where id = $2', [chatA, id])).rows[0];
    expect(m).toEqual({ texto: '', apagada: true });
  });
});

describe('Conversa direta', () => {
  let direta = '';
  it('qualquer membro conversa com qualquer membro; visitante não', async () => {
    direta = (await como('caio', 'select abrir_conversa_direta($1) id', [p.ana])).rows[0].id;
    expect((await como('ana', 'select abrir_conversa_direta($1) id', [p.caio])).rows[0].id).toBe(direta);
    await expect(como('caio', 'select abrir_conversa_direta($1)', [p.visitante])).rejects.toThrow(/membros/);
    await expect(como('visitante', 'select abrir_conversa_direta($1)', [p.ana])).rejects.toThrow(/membros/);
    await expect(como('caio', 'select abrir_conversa_direta($1)', [p.caio])).rejects.toThrow(/outra pessoa/);
  });
  it('só aparece na lista depois da primeira mensagem', async () => {
    expect((await lista('ana')).map((c) => c.id)).not.toContain(direta);
    await enviar('caio', direta, 'Ana, pode me passar o endereço do GC?');
    const c = (await lista('ana')).find((x) => x.id === direta);
    expect(c.titulo).toBe('caio');
    expect(c.outro_id).toBe(p.caio);
  });
  it('ninguém mais lê, nem pastor', async () => {
    for (const q of ['pastor', 'bia']) {
      expect((await como(q, 'select * from mensagens where conversa_id = $1', [direta])).rows).toHaveLength(0);
      expect((await como(q, 'select * from conversa_info($1)', [direta])).rows).toHaveLength(0);
      await expect(enviar(q, direta, 'oi')).rejects.toThrow(/row-level security/);
    }
    // nem pela lista de notificações da gestão
    expect((await como('pastor', `select * from notificacoes where origem = 'chat'`)).rows).toHaveLength(0);
  });
  it('pessoas_para_conversar: só membros, sem acento', async () => {
    const r = (await como('caio', 'select nome from pessoas_para_conversar($1)', ['ána'])).rows.map((x) => x.nome);
    expect(r).toEqual(['Ana Souza']);
    const todos = (await como('caio', 'select id from pessoas_para_conversar(null)')).rows.map((x) => x.id);
    expect(todos).not.toContain(p.visitante);
    expect(todos).not.toContain(p.caio);
    expect((await como('visitante', 'select * from pessoas_para_conversar(null)')).rows).toHaveLength(0);
  });
});

describe('Push do chat', () => {
  let conv = '';
  beforeAll(async () => {
    conv = (await como('ana', 'select abrir_conversa_grupo($1) id', [gcA])).rows[0].id;
    await sistema(`delete from notificacoes where origem = 'chat'`);
  });

  it('junta as mensagens da conversa numa notificação só, sem o autor', async () => {
    await enviar('ana', conv, 'Primeira');
    await enviar('ana', conv, 'Segunda');
    await enviar('liderA', conv, 'Terceira mensagem');
    const n = await pushes(conv);
    expect(n).toHaveLength(1);
    expect(n[0].titulo).toBe((await sistema('select nome from grupos where id = $1', [gcA]))[0].nome);
    expect(n[0].corpo).toBe('3 mensagens novas · liderA: Terceira mensagem');
    expect(n[0].url).toBe('#/conversas/' + conv);
    expect(new Set(n[0].pessoas)).toEqual(new Set([p.ana, p.bia]));
    expect(new Date(n[0].agendada_para).getTime()).toBeGreaterThan(Date.now() + 30_000);
  });

  it('quem abre a conversa sai do push; sem ninguém, é cancelado', async () => {
    await como('bia', 'select marcar_lida($1)', [conv]);
    expect((await pushes(conv))[0].pessoas).toEqual([p.ana]);
    await como('ana', 'select marcar_lida($1)', [conv]);
    expect((await pushes(conv))[0].status).toBe('cancelada');
  });

  it('conversa silenciada não gera push', async () => {
    await como('bia', 'select silenciar_conversa($1, true)', [conv]);
    expect((await lista('bia')).find((c) => c.id === conv).silenciada).toBe(true);
    await enviar('ana', conv, 'Alguém leva o lanche?');
    const ag = (await pushes(conv)).filter((x) => x.status === 'agendada');
    expect(ag).toHaveLength(1);
    expect(ag[0].pessoas).toEqual([p.liderA]);
    expect(ag[0].corpo).toBe('Ana: Alguém leva o lanche?');
  });

  it('depois de enviado, o próximo espera pelo menos 5 minutos', async () => {
    await sistema(`update notificacoes set status = 'enviada', enviada_em = now() where origem = 'chat' and status = 'agendada'`);
    await enviar('liderA', conv, 'Eu levo!');
    const ag = (await pushes(conv)).filter((x) => x.status === 'agendada');
    expect(ag).toHaveLength(1);
    expect(new Date(ag[0].agendada_para).getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);
  });

  it('a conversa direta usa o nome de quem mandou como título e vai para a categoria chat', async () => {
    const d = (await como('bia', 'select abrir_conversa_direta($1) id', [p.caio])).rows[0].id;
    await enviar('bia', d, 'Oi Caio!');
    const n = await pushes(d);
    expect(n[0].titulo).toBe('Bia Lima');
    expect(n[0].corpo).toBe('Oi Caio!');
    expect(n[0].pessoas).toEqual([p.caio]);
    expect((await sistema(`select categoria_notificacao('chat') c`))[0].c).toBe('chat');
    expect((await como('caio', 'select conversas_nao_lidas() n')).rows[0].n).toBeGreaterThanOrEqual(1);
  });
});
