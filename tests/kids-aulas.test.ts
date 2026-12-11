// Fase 3, Etapa 4: aulas do Kids, lembrete da equipe, "o que aprendeu" para os pais (aviso desligado por padrão).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let kids = '';
let lucas = '';
let hoje = '';
let ontem = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];
const j = (x: unknown) => JSON.stringify(x);
const aula = (data: string, extra: Record<string, unknown> = {}) =>
  ({ data, titulo: 'Davi e Golias', referencia: '1Sm 17', objetivo: 'Confiar em Deus diante do medo', roteiro: 'Abertura, história, atividade',
     pergunta: 'Qual é o seu gigante?', links: [{ titulo: 'Vídeo', url: 'https://youtube.com/watch?v=x' }], ...extra });

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['liderKids', 'prof', 'pai', 'outro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, `${n} Teste`);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  kids = (await sistema(`select id from grupos where tipo = 'ministerio' and nome = 'Kids'`))[0].id;
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', current_date, '{Professor(a)}')`, [kids, p.prof]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderKids, kids]);
  const fam = (await sistema(`insert into familias (nome) values ('Família Teste') returning id`))[0].id;
  lucas = (await sistema(`insert into pessoas (nome, nascimento, crianca, papel) values ('Lucas Teste', current_date - interval '7 years', true, 'visitante') returning id`))[0].id;
  for (const [pessoa, papel] of [[p.pai, 'responsavel'], [lucas, 'filho']]) {
    await sistema(`insert into familia_membros (familia_id, pessoa_id, papel, status) values ($1, $2, $3, 'ativo')`, [fam, pessoa, papel]);
  }
  hoje = (await sistema(`select hoje_local()::text d`))[0].d;
  ontem = (await sistema(`select (hoje_local() - 1)::text d`))[0].d;
  // Lucas esteve na sala num evento de hoje
  const ev = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Hoje', 'evento', 'adoracao', now(), now() + interval '1 hour') returning id`))[0].id;
  await sistema(`insert into kids_presencas (evento_id, crianca_id) values ($1, $2)`, [ev, lucas]);
}, 60_000);

describe('Aulas do Kids', () => {
  it('a Recepção Kids entra na escala desligada e o aviso aos pais começa desligado', async () => {
    const f = await sistema(`select ativo, atuacao from escala_funcoes where nome = 'Recepção Kids'`);
    expect(f).toEqual([{ ativo: false, atuacao: 'Recepção Kids' }]);
    expect((await sistema(`select valor from configuracoes where chave = 'kids'`))[0].valor).toEqual({ checkin: false, aviso_pais: false });
  });

  it('a liderança liga a Recepção Kids na escala', async () => {
    expect(await um('prof', 'select kids_recepcao_escala() r')).toEqual({ r: null });
    const r = (await um('liderKids', 'select kids_recepcao_escala() r')).r;
    expect(r.ativo).toBe(false);
    await como('liderKids', `select salvar_funcao_escala($1, null, '{"ativo": true}')`, [r.id]);
    expect((await um('liderKids', 'select kids_recepcao_escala() r')).r.ativo).toBe(true);
  });

  it('só a liderança cadastra; links precisam de https; uma aula por data', async () => {
    await expect(como('prof', 'select salvar_kids_aula(null, $1)', [j(aula(hoje))])).rejects.toThrow(/liderança do Kids/);
    await expect(como('liderKids', 'select salvar_kids_aula(null, $1)', [j(aula(hoje, { links: [{ titulo: 'X', url: 'http://a' }] }))])).rejects.toThrow(/https/);
    const id = (await um('liderKids', 'select salvar_kids_aula(null, $1) id', [j(aula(hoje))])).id;
    await expect(como('liderKids', 'select salvar_kids_aula(null, $1)', [j(aula(hoje, { titulo: 'Outra' }))])).rejects.toThrow(/Já existe/);
    await como('liderKids', 'select salvar_kids_aula($1, $2)', [id, j(aula(hoje, { titulo: 'Davi e o gigante' }))]);
    const l = (await um('prof', 'select kids_aulas() l')).l;
    expect(l.proximas.map((a: any) => a.titulo)).toEqual(['Davi e o gigante']);
    expect(l.posso_editar).toBe(false);
    expect((await um('prof', 'select kids_aula_semana() a')).a.titulo).toBe('Davi e o gigante');
    await expect(como('outro', 'select kids_aulas()')).rejects.toThrow(/equipe do Kids/);
  });

  it('os pais veem o resumo só da aula em que o filho esteve na sala', async () => {
    const id = (await sistema(`select id from kids_aulas where data = $1`, [hoje]))[0].id;
    const r = (await um('pai', 'select kids_aula($1) a', [id])).a;
    expect(r).toMatchObject({ titulo: 'Davi e o gigante', pergunta: 'Qual é o seu gigante?', filhos: ['Lucas'], equipe: false });
    expect(r).not.toHaveProperty('roteiro');
    expect((await um('pai', 'select kids_aprendeu() a')).a.map((x: any) => x.titulo)).toEqual(['Davi e o gigante']);
    await expect(como('outro', 'select kids_aula($1)', [id])).rejects.toThrow(/equipe do Kids/);
    // aula de ontem: o filho não esteve
    const idOntem = (await um('liderKids', 'select salvar_kids_aula(null, $1) id', [j(aula(ontem, { titulo: 'Noé' }))])).id;
    await expect(como('pai', 'select kids_aula($1)', [idOntem])).rejects.toThrow(/equipe do Kids/);
  });

  it('lembrete da véspera para a equipe escalada; aviso aos pais só quando ligado', async () => {
    // véspera: escala o professor para hoje e agenda "a partir de ontem"
    const fun = (await sistema(`select id from escala_funcoes where grupo_id = $1 and nome = 'Professor(a)'`, [kids]))[0].id;
    await sistema(`insert into escalas (funcao_id, data, pessoa_id, publicada, status) values ($1, $2, $3, true, 'confirmado')`, [fun, hoje, p.prof]);
    await sistema(`select agendar_avisos_kids($1::date)`, [ontem]);
    const n = await sistema(`select titulo, pessoas from notificacoes where origem = 'kids_aula'`);
    expect(n).toEqual([{ titulo: 'Aula do Kids amanhã', pessoas: [p.prof] }]);
    await sistema(`select agendar_avisos_kids($1::date)`, [ontem]);
    expect(await sistema(`select 1 from notificacoes where origem = 'kids_aula'`)).toHaveLength(1);
    // pais: desligado → nada; a liderança liga → sai uma vez
    await sistema(`select agendar_avisos_kids($1::date)`, [hoje]);
    expect(await sistema(`select 1 from notificacoes where origem = 'kids_aprendeu'`)).toHaveLength(0);
    await expect(como('prof', 'select kids_configurar_aviso_pais(true)')).rejects.toThrow(/liderança do Kids/);
    await como('liderKids', 'select kids_configurar_aviso_pais(true)');
    await sistema(`select agendar_avisos_kids($1::date)`, [hoje]);
    await sistema(`select agendar_avisos_kids($1::date)`, [hoje]);
    const pais = await sistema(`select corpo, pessoas from notificacoes where origem = 'kids_aprendeu'`);
    expect(pais).toEqual([{ corpo: 'Davi e o gigante. Para conversar em casa: Qual é o seu gigante?', pessoas: [p.pai] }]);
    expect((await sistema(`select categoria_notificacao('kids_aprendeu') c`))[0].c).toBe('kids_aulas');
  });

  it('só a liderança apaga, e recebe o caminho do PDF para tirar do armazenamento', async () => {
    const id = (await sistema(`select id from kids_aulas where data = $1`, [ontem]))[0].id;
    await sistema(`update kids_aulas set arquivo = 'aulas/x.pdf' where id = $1`, [id]);
    await expect(como('prof', 'select apagar_kids_aula($1)', [id])).rejects.toThrow(/liderança do Kids/);
    expect((await um('liderKids', 'select apagar_kids_aula($1) a', [id])).a).toBe('aulas/x.pdf');
  });
});
