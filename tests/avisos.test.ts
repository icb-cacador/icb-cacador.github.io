// Testes: família por busca, notificações push (fila e destinatários),
// estudo dos GCs só para a liderança e ministração do culto agendada.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gc = '';
let louvor = '';
let semana = '';
let domingo = ''; // próximo domingo

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
async function rpc(quem: string | null, fn: string, ...args: unknown[]) {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await como<{ r: any }>(quem, `select ${fn}(${ph}) as r`, args)).rows[0].r;
}
async function servico<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  await db.exec('set role service_role');
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}
const inscrever = (quem: string, n: number) =>
  rpc(quem, 'salvar_push', `https://push.exemplo.com/${quem}/${n}`, 'chave', 'segredo', 'Teste');

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['adm', 'pastor', 'sup', 'lider', 'colider', 'anfitriao', 'liderlouvor', 'ana', 'josé', 'maria'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, { josé: 'José Antônio Souza', maria: 'Maria Souza' }[n] ?? n[0].toUpperCase() + n.slice(1));
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  gc = (await sistema(`select id from grupos where tipo = 'grupo_da_casa' order by nome limit 1`))[0].id;
  louvor = (await sistema(`select id from grupos where nome = 'Louvor'`))[0].id;
  const rede = (await sistema(`select id from grupos where tipo = 'rede'`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values
      ($1, $2, 'supervisor'), ($3, $4, 'lider'), ($5, $4, 'colider'), ($6, $4, 'anfitriao'), ($7, $8, 'lider')`,
    [p.sup, rede, p.lider, gc, p.colider, p.anfitriao, p.liderlouvor, louvor]);
  const s = await sistema(`select date_trunc('week', current_date)::date::text a,
                                  (current_date + (7 - extract(isodow from current_date)::int))::text b`);
  semana = s[0].a;
  domingo = s[0].b;
  for (const n of nomes) await inscrever(n, 1);
  // Testes não dependem da hora em que rodam: ninguém em horário de silêncio
  await sistema(`insert into preferencias_notificacao (pessoa_id, silencio) select id, false from pessoas`);
}, 60_000);

describe('Família: achar quem já está no app', () => {
  it('busca sem acento e sem maiúsculas, com pelo menos 3 letras', async () => {
    await rpc('maria', 'criar_familia', 'Família Souza');
    const r = (await como('maria', `select nome, em_familia from buscar_para_familia('jose ANTO')`)).rows;
    expect(r).toEqual([{ nome: 'José Antônio Souza', em_familia: false }]);
    expect((await como('maria', `select * from buscar_para_familia('jo')`)).rows).toHaveLength(0);
  });
  it('não devolve a própria pessoa nem quem não entrou no app', async () => {
    await sistema(`insert into pessoas (nome) values ('Mariana Sem Login')`);
    const r = (await como('maria', `select nome from buscar_para_familia('mari')`)).rows;
    expect(r).toEqual([]);
  });
  it('acha pelo e-mail exato', async () => {
    const r = (await como('maria', `select nome from buscar_para_familia('josé@exemplo.com')`)).rows;
    expect(r.map((x) => x.nome)).toEqual(['José Antônio Souza']);
  });
  it('quem é anônimo não busca', async () => {
    await expect(como(null, `select * from buscar_para_familia('jose')`)).rejects.toThrow(/permission denied/);
  });
  it('convida pela busca e a pessoa recebe um push', async () => {
    const fam = (await como('maria', `select (minha_familia() -> 'familia' ->> 'id') id`)).rows[0].id;
    const nome = await rpc('maria', 'convidar_para_familia', fam, p['josé']);
    expect(nome).toBe('José Antônio Souza');
    const n = await sistema(`select titulo, publico, pessoas from notificacoes where origem = 'familia'`);
    expect(n).toEqual([{ titulo: 'Convite de família', publico: 'pessoas', pessoas: [p['josé']] }]);
    await rpc('josé', 'responder_convite_familia', fam, true);
    const r = (await como('maria', `select em_familia from buscar_para_familia('jose')`)).rows;
    expect(r[0].em_familia).toBe(true);
  });
  it('quem não é responsável não convida', async () => {
    const fam = (await como('maria', `select (minha_familia() -> 'familia' ->> 'id') id`)).rows[0].id;
    await expect(rpc('ana', 'convidar_para_familia', fam, p.sup)).rejects.toThrow(/responsável/);
  });
});

describe('Push: inscrições', () => {
  it('cada um vê só os seus aparelhos', async () => {
    expect((await como('ana', 'select * from push_inscricoes')).rows).toHaveLength(1);
    expect(await rpc('ana', 'meus_aparelhos_push')).toBe(1);
  });
  it('aparelho usado por outra pessoa passa a ser dela', async () => {
    await rpc('sup', 'salvar_push', 'https://push.exemplo.com/ana/1', 'k', 's', null);
    expect(await rpc('ana', 'meus_aparelhos_push')).toBe(0);
    await inscrever('ana', 1);
  });
  it('só aceita endereço https', async () => {
    await expect(rpc('ana', 'salvar_push', 'http://x', 'k', 's', null)).rejects.toThrow(/inválida/);
  });
  it('remover só o próprio', async () => {
    await rpc('sup', 'remover_push', 'https://push.exemplo.com/ana/1');
    expect(await rpc('ana', 'meus_aparelhos_push')).toBe(1);
  });
  it('a fila e as chaves ficam fora do alcance do app', async () => {
    await expect(como('pastor', 'select * from push_config')).rejects.toThrow(/permission denied/);
    await expect(rpc('pastor', 'push_reservar', 10)).rejects.toThrow(/permission denied/);
    await expect(como('ana', `select * from push_destinos(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
    expect((await como('ana', 'select * from notificacoes')).rows).toHaveLength(0);
  });
});

describe('Estudo dos Grupos da Casa', () => {
  it('ao publicar, avisa só líder, colíder, supervisor, pastores e ADM', async () => {
    await como('pastor', `insert into gc_materiais (semana, tema, referencia, link) values ($1, 'A videira', 'Jo 15', 'https://drive.google.com/x')`, [semana]);
    const [n] = await sistema(`select id, publico, url, corpo from notificacoes where origem = 'gc_material'`);
    expect(n.publico).toBe('lideres_gc');
    expect(n.url).toBe('#/estudos');
    expect(n.corpo).toMatch(/^A videira · Jo 15 — semana de/);
    const destinos = await servico(`select endpoint from push_destinos($1)`, [n.id]);
    const quem = destinos.map((d) => d.endpoint.split('/')[3]).sort();
    expect(quem).toEqual(['adm', 'colider', 'lider', 'pastor', 'sup']);
  });
  it('anfitrião, líder de ministério e membros não veem o estudo', async () => {
    for (const q of ['anfitriao', 'liderlouvor', 'ana']) {
      expect((await como(q, 'select * from gc_materiais')).rows).toHaveLength(0);
      expect(await rpc(q, 'material_da_semana', null)).toBeNull();
    }
    expect((await rpc('colider', 'material_da_semana', null)).tema).toBe('A videira');
  });
  it('corrigir o texto não manda outro push', async () => {
    await como('pastor', `update gc_materiais set tema = 'A videira verdadeira' where semana = $1`, [semana]);
    const n = await sistema(`select corpo from notificacoes where origem = 'gc_material'`);
    expect(n).toHaveLength(1);
    expect(n[0].corpo).toMatch(/^A videira verdadeira/);
  });
  it('semana que já passou não gera push', async () => {
    await como('pastor', `insert into gc_materiais (semana, tema) values ($1::date - 14, 'Antigo')`, [semana]);
    expect(await sistema(`select 1 from notificacoes where origem = 'gc_material'`)).toHaveLength(1);
  });
});

describe('Ministração do culto', () => {
  it('padrão: publica no sábado anterior às 18:00 (Brasília) e agenda o push para todos', async () => {
    await como('pastor', `insert into ministracoes (data_culto, titulo, texto_base, esboco_url) values ($1, 'Geração cheia do Espírito', 'Atos 2', 'https://drive.google.com/e')`, [domingo]);
    const [m] = await sistema(`select id, to_char(publicar_em at time zone 'America/Sao_Paulo', 'ID HH24:MI') q from ministracoes`);
    expect(m.q).toBe('6 18:00');
    const [n] = await sistema(`select titulo, corpo, publico, url, status, agendada_para = (select publicar_em from ministracoes) mesma from notificacoes where origem = 'ministracao'`);
    expect(n.publico).toBe('todos');
    expect(n.url).toBe('#/culto');
    expect(n.titulo).toMatch(/^Culto de (Santa Ceia|Celebração): Geração cheia do Espírito$/);
    expect(n.corpo).toMatch(/^Atos 2 · Domingo, \d\d\/\d\d, às 9h30\. O esboço/);
    expect(n.mesma).toBe(true);
  });
  it('mudar o horário reagenda o push; membro só vê depois da hora', async () => {
    const amanha = await sistema(`select (now() + interval '1 day') t`);
    await como('pastor', `update ministracoes set publicar_em = $1 where data_culto = $2`, [amanha[0].t, domingo]);
    expect((await sistema(`select count(*)::int c from notificacoes where origem = 'ministracao' and agendada_para = $1`, [amanha[0].t]))[0].c).toBe(1);
    expect((await como('ana', 'select * from ministracoes')).rows).toHaveLength(0);
    await como('pastor', `update ministracoes set publicar_em = now() - interval '1 minute' where data_culto = $1`, [domingo]);
    expect((await como('ana', 'select titulo from ministracoes')).rows).toHaveLength(1);
  });
  it('só pastor e ADM publicam', async () => {
    await expect(como('lider', `insert into ministracoes (data_culto, titulo) values ($1::date + 7, 'X')`, [domingo])).rejects.toThrow(/row-level security/);
    await expect(rpc('lider', 'ministracoes_gestao')).rejects.toThrow(/pastores/);
  });
  it('culto fora do domingo: nome, dia e hora vêm da agenda', async () => {
    await sistema(`insert into eventos (titulo, tipo, proposito, publico, inicio, fim) values
      ('Culto da Virada', 'culto', 'missoes', 'todos', ($1::date + 4 + time '22:00') at time zone 'America/Sao_Paulo', ($1::date + 4 + time '23:59') at time zone 'America/Sao_Paulo')`, [domingo]);
    await como('pastor', `insert into ministracoes (data_culto, titulo, texto_base) values ($1::date + 4, 'A lista', 'Mateus 13')`, [domingo]);
    const [m] = await sistema(`select m.culto, to_char(m.live_inicio at time zone 'America/Sao_Paulo', 'HH24:MI') h, n.titulo, n.corpo
      from ministracoes m join notificacoes n on n.origem_id = m.id and n.origem = 'ministracao' where m.titulo = 'A lista'`);
    expect(m).toMatchObject({ culto: 'Culto da Virada', h: '22:00', titulo: 'Culto da Virada: A lista' });
    expect(m.corpo).toMatch(/^Mateus 13 · Quinta-feira, \d\d\/\d\d, às 22h\. Te esperamos!$/);
    // Mudou para um dia sem culto na agenda: volta ao padrão
    await como('pastor', `update ministracoes set data_culto = data_culto - 2 where titulo = 'A lista'`);
    const [d] = await sistema(`select culto, to_char(live_inicio at time zone 'America/Sao_Paulo', 'HH24:MI') h from ministracoes where titulo = 'A lista'`);
    expect(d).toEqual({ culto: 'Culto de Celebração', h: '09:30' });
    await como('pastor', `delete from ministracoes where titulo = 'A lista'`);
    await sistema(`delete from eventos where titulo = 'Culto da Virada'`);
  });
  it('apagar cancela o push que ainda não saiu', async () => {
    await como('pastor', `insert into ministracoes (data_culto, titulo) values ($1::date + 7, 'Próxima')`, [domingo]);
    await como('pastor', `delete from ministracoes where titulo = 'Próxima'`);
    const [n] = await sistema(`select n.status from notificacoes n where n.origem = 'ministracao' and n.titulo like '%Próxima'`);
    expect(n.status).toBe('cancelada');
  });
});

describe('Culto ao vivo', () => {
  const avisos = () => sistema(`select origem, status, titulo, corpo,
      to_char(agendada_para at time zone 'America/Sao_Paulo', 'HH24:MI') h
    from notificacoes where origem in ('culto_live_30', 'culto_live') order by agendada_para, criado_em`);
  it('sem link: horário padrão 09:30 e nenhum aviso de live', async () => {
    await como('pastor', `insert into ministracoes (data_culto, titulo) values ($1::date + 21, 'Ao vivo')`, [domingo]);
    const [m] = await sistema(`select to_char(live_inicio at time zone 'America/Sao_Paulo', 'HH24:MI') h,
      live_inicio::date = $1::date + 21 mesmo_dia from ministracoes where titulo = 'Ao vivo'`, [domingo]);
    expect(m).toEqual({ h: '09:30', mesmo_dia: true });
    expect(await avisos()).toHaveLength(0);
  });
  it('com link: aviso 30 min antes e "estamos ao vivo" na hora, para todos, abrindo a mensagem', async () => {
    await como('pastor', `update ministracoes set live_url = 'https://www.youtube.com/live/abcdefghijk' where titulo = 'Ao vivo'`);
    const a = await avisos();
    expect(a.map((x) => [x.origem, x.status, x.h])).toEqual([['culto_live_30', 'agendada', '09:00'], ['culto_live', 'agendada', '09:30']]);
    expect(a[0].titulo).toBe('Daqui a 30 minutos estaremos ao vivo');
    expect(a[1].titulo).toBe('Estamos ao vivo!');
    const [n] = await sistema(`select publico, url, categoria_notificacao(origem) c from notificacoes where origem = 'culto_live'`);
    expect(n).toEqual({ publico: 'todos', url: '#/culto', c: 'culto' });
  });
  it('mudar o horário reagenda sem duplicar; tirar o link cancela', async () => {
    await como('pastor', `update ministracoes set live_inicio = (data_culto + time '10:00') at time zone 'America/Sao_Paulo' where titulo = 'Ao vivo'`);
    expect((await avisos()).map((x) => [x.status, x.h])).toEqual([['agendada', '09:30'], ['agendada', '10:00']]);
    expect((await avisos())[0].corpo).toMatch(/começa às 10:00/);
    await como('pastor', `update ministracoes set live_url = null where titulo = 'Ao vivo'`);
    expect((await avisos()).map((x) => x.status)).toEqual(['cancelada', 'cancelada']);
  });
  it('trocar o domingo leva o horário junto; apagar cancela', async () => {
    await como('pastor', `update ministracoes set live_url = 'https://youtu.be/abcdefghijk', data_culto = data_culto + 7 where titulo = 'Ao vivo'`);
    const [m] = await sistema(`select to_char(live_inicio at time zone 'America/Sao_Paulo', 'HH24:MI') h,
      live_inicio::date = $1::date + 28 mesmo_dia from ministracoes where titulo = 'Ao vivo'`, [domingo]);
    expect(m).toEqual({ h: '09:30', mesmo_dia: true });
    expect((await avisos()).filter((x) => x.status === 'agendada')).toHaveLength(2);
    await como('pastor', `delete from ministracoes where titulo = 'Ao vivo'`);
    expect((await avisos()).filter((x) => x.status === 'agendada')).toHaveLength(0);
  });
  it('horário que já passou não gera aviso; link precisa ser do YouTube', async () => {
    await como('pastor', `insert into ministracoes (data_culto, titulo, live_url, live_inicio) values ($1::date + 35, 'Passado',
      'https://www.youtube.com/watch?v=abcdefghijk', now() - interval '1 minute')`, [domingo]);
    expect((await avisos()).filter((x) => x.status === 'agendada')).toHaveLength(0);
    await expect(como('pastor', `update ministracoes set live_url = 'https://vimeo.com/1' where titulo = 'Passado'`)).rejects.toThrow(/check/);
    await como('pastor', `delete from ministracoes where titulo = 'Passado'`);
  });
  it('a gestão mostra o link e quantos avisos estão agendados', async () => {
    await como('pastor', `insert into ministracoes (data_culto, titulo, live_url) values ($1::date + 42, 'Gestão', 'https://youtu.be/abcdefghijk')`, [domingo]);
    const r = (await como('pastor', 'select titulo, live_url, live_avisos from ministracoes_gestao()')).rows;
    expect(r.find((x) => x.titulo === 'Gestão')).toMatchObject({ live_url: 'https://youtu.be/abcdefghijk', live_avisos: 2 });
    await como('pastor', `delete from ministracoes where titulo = 'Gestão'`);
  });
});

describe('Envio (sistema)', () => {
  it('reserva só o que venceu, uma vez; conclui e remove aparelhos inválidos', async () => {
    const r1 = await servico(`select id, titulo from push_reservar(50)`);
    const titulos = r1.map((x) => x.titulo);
    expect(titulos).toContain('Novo estudo dos Grupos da Casa');
    expect(titulos.some((t) => t.startsWith('Culto de'))).toBe(true);
    expect(await servico(`select * from push_reservar(50)`)).toHaveLength(0);
    const culto = r1.find((x) => x.titulo.startsWith('Culto de'))!;
    const destinos = await servico(`select inscricao_id, pessoa_id from push_destinos($1)`, [culto.id]);
    expect(destinos.length).toBeGreaterThanOrEqual(10);
    await servico(`select push_concluir($1, 9, 1, $2, $3)`, [culto.id, [destinos[0].inscricao_id], destinos.map((d) => d.pessoa_id)]);
    const [n] = await sistema(`select status, enviados, falhas from notificacoes where id = $1`, [culto.id]);
    expect(n).toEqual({ status: 'enviada', enviados: 9, falhas: 1 });
    expect(await sistema(`select 1 from push_inscricoes where id = $1`, [destinos[0].inscricao_id])).toHaveLength(0);
  });
  it('editar a ministração depois do envio não manda de novo', async () => {
    await como('pastor', `update ministracoes set titulo = 'Novo título' where data_culto = $1`, [domingo]);
    expect(await sistema(`select 1 from notificacoes where origem = 'ministracao' and status = 'agendada'`)).toHaveLength(0);
  });
  it('pastor vê a situação do envio', async () => {
    const r = (await como('pastor', 'select titulo, push_status, push_enviados from ministracoes_gestao()')).rows;
    expect(r.find((x) => x.titulo === 'Novo título')).toMatchObject({ push_status: 'enviada', push_enviados: 9 });
  });
});
