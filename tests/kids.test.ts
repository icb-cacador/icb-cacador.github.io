// Fase 3, Etapa 3: Kids (salas, presença, check-in com código, saída conferida, saúde, chamar responsável).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let kids = '';
let culto = '';
let lucas = '';
let bia = '';
let outraCrianca = '';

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
const notificacoes = (origem: string) =>
  sistema(`select titulo, corpo, pessoas from notificacoes where origem = $1 order by criado_em`, [origem]);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderKids', 'prof', 'aux', 'pai', 'mae', 'outro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, `${n} Teste`);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  kids = (await sistema(`select id from grupos where tipo = 'ministerio' and nome = 'Kids'`))[0].id;
  for (const [n, at] of [['prof', '{Professor(a)}'], ['aux', '{Auxiliar}']] as const) {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', current_date, $3)`, [kids, p[n], at]);
  }
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderKids, kids]);
  // Família: pai e mãe com Lucas (7 anos) e Bia (3 anos); Lucas tem alergia, com consentimento
  const fam = (await sistema(`insert into familias (nome) values ('Família Teste') returning id`))[0].id;
  lucas = (await sistema(`insert into pessoas (nome, nascimento, crianca, papel) values ('Lucas Teste', current_date - interval '7 years 2 months', true, 'visitante') returning id`))[0].id;
  bia = (await sistema(`insert into pessoas (nome, nascimento, crianca, papel) values ('Bia Teste', current_date - interval '3 years', true, 'visitante') returning id`))[0].id;
  outraCrianca = (await sistema(`insert into pessoas (nome, nascimento, crianca, papel) values ('Caio Outro', current_date - interval '5 years', true, 'visitante') returning id`))[0].id;
  for (const [pessoa, papel] of [[p.pai, 'responsavel'], [p.mae, 'responsavel'], [lucas, 'filho'], [bia, 'filho']]) {
    await sistema(`insert into familia_membros (familia_id, pessoa_id, papel, status) values ($1, $2, $3, 'ativo')`, [fam, pessoa, papel]);
  }
  await sistema(`insert into responsaveis_autorizados (crianca_id, nome, telefone, parentesco) values ($1, 'Maria Avó', '(49) 99999-1111', 'Avó')`, [lucas]);
  await sistema(`insert into consentimentos (pessoa_id, tipo, aceito, meio) values ($1, 'saude', true, 'responsavel')`, [lucas]);
  await sistema(`insert into pessoa_saude (pessoa_id, alergias, medicacoes) values ($1, 'Amendoim', 'Antialérgico se precisar')`, [lucas]);
  // Evento de hoje (começa agora); a liderança abre o Kids nele
  culto = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Encontro de hoje', 'evento', 'adoracao', now(), now() + interval '2 hours') returning id`))[0].id;
  const fun = (await sistema(`select id from escala_funcoes where grupo_id = $1 and nome = 'Professor(a)'`, [kids]))[0].id;
  await sistema(`insert into escalas (funcao_id, evento_id, data, pessoa_id, publicada, status)
                 values ($1, $2, public.hoje_local(), $3, true, 'confirmado')`, [fun, culto, p.prof]);
}, 60_000);

describe('Kids', () => {
  it('começa com uma sala de 1 a 12 anos e o check-in desligado', async () => {
    const salas = await sistema(`select nome, idade_min, idade_max from kids_salas where ativo`);
    expect(salas).toEqual([{ nome: 'Sala Kids', idade_min: 1, idade_max: 12 }]);
    expect((await sistema(`select kids_checkin_ligado() c`))[0].c).toBe(false);
  });

  it('o menu aparece para a equipe e para os pais; não para os outros', async () => {
    for (const n of ['liderKids', 'prof', 'aux', 'pai', 'pastor']) expect((await um(n, 'select ve_kids() v')).v, n).toBe(true);
    expect((await um('outro', 'select ve_kids() v')).v).toBe(false);
    await expect(como('outro', 'select kids_inicio()')).rejects.toThrow(/equipe do Kids e para os pais/);
  });

  it('só a liderança abre o Kids num evento e configura', async () => {
    await expect(como('prof', 'select kids_abrir_evento($1, true)', [culto])).rejects.toThrow(/liderança do Kids/);
    await expect(como('prof', 'select kids_configurar(true)')).rejects.toThrow(/liderança do Kids/);
    await como('liderKids', 'select kids_abrir_evento($1, true)', [culto]);
    const i = (await um('pai', 'select kids_inicio() i')).i;
    expect(i.cultos_hoje.map((c: any) => c.evento_id)).toEqual([culto]);
    expect(i.meus_filhos.map((c: any) => c.nome)).toEqual(['Bia Teste', 'Lucas Teste']);
    expect(i.meus_filhos[0].sala).toBe('Sala Kids');
  });

  it('check-in desligado: os pais não fazem entrada; a equipe marca a presença, sem código', async () => {
    await expect(como('pai', 'select kids_entrada($1, $2)', [culto, [lucas]])).rejects.toThrow(/desligada/);
    await expect(como('outro', 'select kids_entrada($1, $2)', [culto, [lucas]])).rejects.toThrow(/desligada/);
    const r = (await um('aux', 'select kids_entrada($1, $2) r', [culto, [lucas]])).r;
    expect(r.codigo).toBeNull();
    await expect(como('aux', 'select kids_entrada($1, $2)', [culto, [lucas]])).rejects.toThrow(/já está na sala/);
    const sala = (await um('aux', 'select kids_sala($1) s', [culto])).s;
    expect(sala.presentes.map((x: any) => x.nome)).toEqual(['Lucas Teste']);
    expect(sala.presentes[0].com_codigo).toBe(false);
    // desmarcar uma presença marcada por engano
    await como('aux', 'select kids_desmarcar($1)', [sala.presentes[0].presenca_id]);
    expect((await um('aux', 'select kids_sala($1) s', [culto])).s.presentes).toEqual([]);
  });

  it('alergias: escalado e liderança veem; quem não está escalado não', async () => {
    await como('aux', 'select kids_entrada($1, $2)', [culto, [lucas, bia]]);
    const saude = async (quem: string) =>
      (await um(quem, 'select kids_sala($1) s', [culto])).s.presentes.find((x: any) => x.nome === 'Lucas Teste').saude;
    expect(await saude('prof')).toEqual({ alergias: 'Amendoim', medicacoes: 'Antialérgico se precisar' });
    expect(await saude('liderKids')).toEqual({ alergias: 'Amendoim', medicacoes: 'Antialérgico se precisar' });
    expect(await saude('aux')).toBeNull();
    await expect(como('pai', 'select kids_sala($1)', [culto])).rejects.toThrow(/equipe do Kids/);
    const aud = await sistema(`select count(*)::int n from auditoria where tabela = 'pessoa_saude' and registro_id = $1`, [culto]);
    expect(aud[0].n).toBeGreaterThan(0);
    // limpa para o próximo teste
    await sistema(`delete from kids_presencas`);
  });

  it('check-in ligado: os pais fazem a entrada e recebem um código; a saída exige o código', async () => {
    await como('liderKids', 'select kids_configurar(true)');
    const { codigo } = (await um('pai', 'select kids_entrada($1, $2) r', [culto, [lucas, bia]])).r;
    expect(codigo).toMatch(/^[A-Z0-9]{4}$/);
    await expect(como('pai', 'select kids_entrada($1, $2)', [culto, [outraCrianca]])).rejects.toThrow(/não é responsável/);
    const i = (await um('mae', 'select kids_inicio() i')).i;
    expect(i.meus_filhos.find((c: any) => c.nome === 'Lucas Teste').presenca.codigo).toBe(codigo);
    const sala = (await um('prof', 'select kids_sala($1) s', [culto])).s;
    const pl = sala.presentes.find((x: any) => x.nome === 'Lucas Teste');
    expect(pl.com_codigo).toBe(true);
    expect(pl).not.toHaveProperty('codigo');
    expect(pl.quem_retira.map((q: any) => q.nome).sort()).toEqual(['Maria Avó', 'mae Teste', 'pai Teste'].sort());
    // código errado não libera; quem retira precisa estar na lista
    await expect(como('prof', 'select kids_saida($1, $2, $3)', [pl.presenca_id, 'ZZZZ', 'Maria Avó'])).rejects.toThrow(/não confere/);
    await expect(como('prof', 'select kids_saida($1, $2, $3)', [pl.presenca_id, codigo, 'Fulano'])).rejects.toThrow(/responsáveis e autorizados/);
    await expect(como('pai', 'select kids_saida($1, $2, $3)', [pl.presenca_id, codigo, 'Maria Avó'])).rejects.toThrow(/equipe do Kids/);
    await como('prof', 'select kids_saida($1, $2, $3)', [pl.presenca_id, codigo.toLowerCase(), 'Maria Avó']);
    const n = await notificacoes('kids_saida');
    expect(n).toHaveLength(1);
    expect(n[0].corpo).toMatch(/^Lucas saiu da sala às \d\dh\d\d com Maria Avó\.$/);
    expect(new Set(n[0].pessoas)).toEqual(new Set([p.pai, p.mae]));
    await expect(como('prof', 'select kids_saida($1, $2, $3)', [pl.presenca_id, codigo, 'Maria Avó'])).rejects.toThrow(/não está na sala/);
  });

  it('sem o código, só a liderança libera, com motivo, e fica na auditoria', async () => {
    const sala = (await um('prof', 'select kids_sala($1) s', [culto])).s;
    const pb = sala.presentes.find((x: any) => x.nome === 'Bia Teste');
    await expect(como('prof', 'select kids_saida($1, $2, $3, $4)', [pb.presenca_id, '', 'mae Teste', 'Mãe perdeu o celular'])).rejects.toThrow(/só a liderança/);
    await expect(como('liderKids', 'select kids_saida($1, $2, $3, $4)', [pb.presenca_id, '', 'mae Teste', 'ok'])).rejects.toThrow(/motivo/);
    await como('liderKids', 'select kids_saida($1, $2, $3, $4)', [pb.presenca_id, '', 'mae Teste', 'Mãe perdeu o celular']);
    const aud = await sistema(`select detalhe from auditoria where acao = 'kids_saida_sem_codigo'`);
    expect(aud).toEqual([{ detalhe: 'Mãe perdeu o celular' }]);
  });

  it('chamar o responsável avisa os pais com app e devolve os telefones', async () => {
    await sistema(`delete from kids_presencas`);
    await como('pai', 'select kids_entrada($1, $2)', [culto, [lucas]]);
    const pl = (await um('aux', 'select kids_sala($1) s', [culto])).s.presentes[0];
    const r = (await um('aux', 'select kids_chamar($1) r', [pl.presenca_id])).r;
    expect(r.avisados).toBe(2);
    expect(r.telefones).toEqual([{ nome: 'Maria Avó', telefone: '(49) 99999-1111' }]);
    const n = await notificacoes('kids_chamar');
    expect(n[0].titulo).toBe('Venha até a sala do Kids');
    await expect(como('aux', 'select kids_chamar($1)', [pl.presenca_id])).rejects.toThrow(/acabaram de ser chamados/);
    // os pais não desligam esse aviso
    await sistema(`insert into preferencias_notificacao (pessoa_id, categorias) values ($1, '{"kids": false, "outros": false}')
                   on conflict (pessoa_id) do update set categorias = excluded.categorias`, [p.pai]);
    const nid = (await sistema(`select id from notificacoes where origem = 'kids_chamar'`))[0].id;
    expect((await sistema(`select publico_da_notificacao($1) id`, [nid])).map((x) => x.id)).toContain(p.pai);
  });

  it('a equipe cadastra a criança visitante na hora, já com a entrada e o código', async () => {
    const d = { nome: 'ana clara visita', nascimento: '2020-03-10', responsavel_nome: 'Joana Visita', responsavel_celular: '49988887777', parentesco: 'Mãe', alergias: 'Lactose' };
    await expect(como('aux', 'select kids_cadastrar_visitante($1, $2)', [culto, j({ ...d, responsavel_nome: 'Joana' })])).rejects.toThrow(/nome completo do responsável/);
    await expect(como('aux', 'select kids_cadastrar_visitante($1, $2)', [culto, j({ ...d, nome: 'Ana' })])).rejects.toThrow(/nome completo/);
    const r = (await um('aux', 'select kids_cadastrar_visitante($1, $2) r', [culto, j(d)])).r;
    expect(r.codigo).toMatch(/^[A-Z0-9]{4}$/);
    const sala = (await um('liderKids', 'select kids_sala($1) s', [culto])).s;
    const a = sala.presentes.find((x: any) => x.crianca_id === r.crianca_id);
    expect(a.nome).toBe('Ana Clara Visita');
    expect(a.visitante).toBe(true);
    expect(a.saude).toEqual({ alergias: 'Lactose', emergencia: 'Joana Visita · 49988887777' });
    expect(a.quem_retira).toEqual([{ nome: 'Joana Visita', telefone: '49988887777', parentesco: 'Mãe' }]);
    // a liderança liga a criança à família de quem tem conta
    await expect(como('aux', 'select kids_vincular_familia($1, $2)', [r.crianca_id, p.outro])).rejects.toThrow(/liderança do Kids/);
    expect((await como('liderKids', `select * from kids_adultos('outro')`)).rows.map((x) => x.id)).toEqual([p.outro]);
    await como('liderKids', 'select kids_vincular_familia($1, $2)', [r.crianca_id, p.outro]);
    expect((await um('outro', 'select ve_kids() v')).v).toBe(true);
    await expect(como('liderKids', 'select kids_vincular_familia($1, $2)', [r.crianca_id, p.pai])).rejects.toThrow(/já está numa família/);
  });

  it('salas: a liderança cadastra as faixas; a criança vai para a sala da idade', async () => {
    const atual = (await sistema(`select id from kids_salas where ativo`))[0].id;
    await expect(como('prof', 'select kids_salvar_salas($1)', [j([])])).rejects.toThrow(/liderança do Kids/);
    await expect(como('liderKids', 'select kids_salvar_salas($1)', [j([{ nome: 'X', idade_min: 5, idade_max: 3 }])])).rejects.toThrow(/menor que a inicial/);
    await como('liderKids', 'select kids_salvar_salas($1)', [j([
      { id: atual, nome: 'Pequenos', idade_min: 1, idade_max: 5 }, { nome: 'Grandes', idade_min: 6, idade_max: 12 }])]);
    const sala = async (c: string) => (await sistema(`select s.nome from kids_salas s where s.id = sala_da_crianca($1, current_date)`, [c]))[0].nome;
    expect(await sala(bia)).toBe('Pequenos');
    expect(await sala(lucas)).toBe('Grandes');
    const i = (await um('liderKids', 'select kids_inicio() i')).i;
    expect(i.salas.map((s: any) => s.nome)).toEqual(['Pequenos', 'Grandes']);
    expect(i.frequencia[0].total).toBeGreaterThan(0);
  });

  it('a entrada pelos pais só vale no dia do culto com Kids', async () => {
    const amanha = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim) values ('Amanhã', 'culto', 'adoracao', now() + interval '2 days', now() + interval '2 days 2 hours') returning id`))[0].id;
    await expect(como('pai', 'select kids_entrada($1, $2)', [amanha, [bia]])).rejects.toThrow(/só no dia do culto/);
  });
});
