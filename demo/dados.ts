// Dados FICTÍCIOS para o modo de demonstração (nunca vão para produção).
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, criarUsuario } from '../tests/banco.ts';

const PESSOAS: [nome: string, sexo: 'masculino' | 'feminino', papel: string, gc: string | null, nasc: string][] = [
  ['Helena Prado', 'feminino', 'pastor', null, '1979-04-12'],
  ['Rafael Lima', 'masculino', 'lider', 'Alex e Jadhe', '1986-09-03'],
  ['Camila Lima', 'feminino', 'membro', 'Alex e Jadhe', '1988-01-22'],
  ['Diego Costa', 'masculino', 'membro', 'Alex e Jadhe', '1991-06-30'],
  ['Bruna Costa', 'feminino', 'membro', null, '1993-02-14'],
  ['Marta Willer', 'feminino', 'lider', 'Glacilda e Shirley', '1955-11-08'],
  ['Irene Bastos', 'feminino', 'membro', 'Glacilda e Shirley', '1951-03-19'],
  ['Olga Ferraz', 'feminino', 'membro', 'Glacilda e Shirley', '1958-07-25'],
  ['Sérgio Moreira', 'masculino', 'lider', 'Altair e Luiz', '1974-12-01'],
  ['Luiz Andrade', 'masculino', 'membro', 'Altair e Luiz', '1980-05-17'],
  ['Pedro Antunes', 'masculino', 'membro', 'Altair e Luiz', '1983-08-09'],
  ['Tiago Rocha', 'masculino', 'membro', 'Altair e Luiz', '1990-10-28'],
  ['Gabriel Rech', 'masculino', 'lider', 'João e Gisele', '1998-04-04'],
  ['Larissa Melo', 'feminino', 'membro', 'João e Gisele', '2003-09-15'],
  ['Mateus Vieira', 'masculino', 'membro', 'João e Gisele', '2005-01-30'],
  ['Sofia Ramos', 'feminino', 'visitante', 'João e Gisele', '2006-06-06'],
  ['Eduarda Prudente', 'feminino', 'lider', 'Edina e Josi', '1969-02-27'],
  ['Josiane Kurtz', 'feminino', 'membro', 'Edina e Josi', '1977-10-10'],
  ['Patrícia Gioppo', 'feminino', 'membro', 'Edina e Josi', '1984-12-20'],
  ['Renata Berger', 'feminino', 'membro', 'Edina e Josi', '1992-03-03'],
  ['Otávio Ramos', 'masculino', 'membro', null, '1987-07-07'],
  ['Fernanda Sorgatto', 'feminino', 'membro', null, '1995-05-21'],
  ['Carlos Martello', 'masculino', 'visitante', null, '1982-09-12'],
];

const BAIRROS = ['Centro', 'Berger', 'Martello', 'Gioppo', 'Kurtz', 'Bom Jesus', 'DER', 'Sorgatto', 'Paraíso', 'Reunidas'];

export async function semearDemo(db: PGlite) {
  const adm = await criarUsuario(db, 'mateusmiottob@gmail.com', 'Mateus Miotto Borges');
  const ids: Record<string, string> = {};
  for (const [nome] of PESSOAS) {
    const email = nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '.') + '@exemplo.com';
    ids[nome] = await criarUsuario(db, email, nome);
  }
  // Pessoa que acabou de chegar: vê o assistente de primeiro acesso
  await criarUsuario(db, 'julia.nova@exemplo.com', 'Júlia Nova');

  await comoSistema(db);
  const q = (sql: string, p: unknown[] = []) => db.query<any>(sql, p);
  const pessoa = async (authId: string) => (await q('select id from pessoas where auth_user_id = $1', [authId])).rows[0].id as string;
  const gc = Object.fromEntries((await q(`select nome, id from grupos where tipo = 'grupo_da_casa'`)).rows.map((r) => [r.nome, r.id]));
  const rede = (await q(`select id from grupos where tipo = 'rede'`)).rows[0].id;
  const bairro = async (nome: string) => (await q('select id from bairros where nome = $1', [nome])).rows[0].id;

  // ADM (supervisor da rede), cadastro parcialmente preenchido
  const eu = await pessoa(adm);
  await q(`update pessoas set celular = '(49) 99999-0000', nascimento = '1990-08-21', sexo = 'masculino',
    bairro_id = $2, como_conheceu = 'Amigo ou família', cadastro_concluido_em = now(), termos_versao = '2026-12-07',
    batizado = true where id = $1`, [eu, await bairro('Centro')]);
  await q(`insert into consentimentos (pessoa_id, tipo, aceito, versao, registrado_por) values
    ($1, 'termos', true, '2026-12-07', $1), ($1, 'privacidade', true, '2026-12-07', $1)`, [eu]);
  await q(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor')`, [eu, rede]);

  let i = 0;
  for (const [nome, sexo, papel, grupo, nasc] of PESSOAS) {
    const id = await pessoa(ids[nome]);
    ids[nome] = id;
    const tel = `(49) 9${String(8800 + i).padStart(4, '0')}-${String(1000 + i * 37).slice(-4)}`;
    await q(`update pessoas set papel = $2, sexo = $3, nascimento = $4, celular = $5, bairro_id = $6,
      como_conheceu = $7, cadastro_concluido_em = now(), termos_versao = '2026-12-07',
      privacidade = $8 where id = $1`,
      [id, papel, sexo, nasc, tel, await bairro(BAIRROS[i % BAIRROS.length]),
       ['Amigo ou família', 'Instagram', 'Passei em frente', 'Evento da igreja'][i % 4],
       JSON.stringify({ telefone: i % 3 !== 0, aniversario: i % 4 !== 0, bairro: i % 2 === 0 })]);
    await q(`insert into consentimentos (pessoa_id, tipo, aceito, versao, registrado_por) values
      ($1, 'termos', true, '2026-12-07', $1), ($1, 'privacidade', true, '2026-12-07', $1)`, [id]);
    if (grupo) {
      await q(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-03-01')`, [gc[grupo], id]);
      if (papel === 'lider') await q(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [id, gc[grupo]]);
    }
    i++;
  }
  // Pedidos pendentes de entrada
  await q(`insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2), ($3, $4)`,
    [gc['Edina e Josi'], ids['Fernanda Sorgatto'], gc['Altair e Luiz'], ids['Carlos Martello']]);

  // Encontros dos GCs (dia, horário, bairro e endereço — este só os participantes veem)
  const encontros: [string, number, string, string, string][] = [
    ['Alex e Jadhe', 5, '20:00', 'Martello', 'Rua Rui Barbosa, 410'],
    ['Glacilda e Shirley', 3, '15:00', 'Centro', 'Av. Barão do Rio Branco, 1200, ap. 302'],
    ['Altair e Luiz', 2, '19:30', 'Berger', 'Rua Conselheiro Mafra, 88'],
    ['João e Gisele', 6, '19:00', 'Gioppo', 'Rua Victor Baptista Adami, 55'],
    ['Edina e Josi', 4, '19:30', 'Kurtz', 'Rua Padre Anchieta, 230'],
  ];
  for (const [g, dia, hora, b, end] of encontros) {
    await q(`update grupos set dia_semana = $2, horario = $3, bairro_id = $4, endereco = $5 where id = $1`,
      [gc[g], dia, hora, await bairro(b), end]);
  }
  await q(`update grupos set status = 'multiplicando', descricao = 'Homens de todas as idades. Café, Palavra e oração.' where id = $1`, [gc['Altair e Luiz']]);
  await q(`update grupos set descricao = 'Casais com e sem filhos. As crianças brincam juntas na sala ao lado.' where id = $1`, [gc['Alex e Jadhe']]);
  // Colíder e anfitriã no GC de casais
  await q(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'colider'), ($3, $2, 'anfitriao')`,
    [ids['Camila Lima'], gc['Alex e Jadhe'], ids['Diego Costa']]);
  await q(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider_treinamento')`, [ids['Tiago Rocha'], gc['Altair e Luiz']]);

  // Ministérios: liderança, quem serve (com atuações) e um pedido
  const min = Object.fromEntries((await q(`select nome, id from grupos where tipo = 'ministerio'`)).rows.map((r) => [r.nome, r.id]));
  const servir = async (m: string, nome: string, atuacoes: string[] = [], lider = false) => {
    await q(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', '2025-05-01', $3)`,
      [min[m], ids[nome], atuacoes]);
    if (lider) await q(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [ids[nome], min[m]]);
  };
  await servir('Raízes', 'Helena Prado', ['Acompanhamento'], true);
  await servir('Raízes', 'Renata Berger', ['Recepção', 'Contato com visitantes']);
  await servir('Raízes', 'Irene Bastos', ['Contato com visitantes']);
  await servir('Louvor', 'Gabriel Rech', ['Violão', 'Vocal'], true);
  await servir('Louvor', 'Larissa Melo', ['Vocal']);
  await servir('Louvor', 'Mateus Vieira', ['Bateria']);
  await servir('Louvor', 'Pedro Antunes', ['Som', 'Projeção']);
  await servir('Kids', 'Camila Lima', ['Professor(a)'], true);
  await servir('Kids', 'Josiane Kurtz', ['Auxiliar']);
  await q(`insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2)`, [min['Louvor'], ids['Luiz Andrade']]);

  // Família Lima: casal + 2 filhos + avó autorizada
  const f = (await q(`insert into familias (nome, criado_por) values ('Família Lima', $1) returning id`, [ids['Rafael Lima']])).rows[0].id;
  await q(`insert into familia_membros (familia_id, pessoa_id, papel) values ($1, $2, 'responsavel'), ($1, $3, 'responsavel')`,
    [f, ids['Rafael Lima'], ids['Camila Lima']]);
  for (const [nome, nasc, sexo] of [['Davi Lima', '2016-02-11', 'masculino'], ['Alice Lima', '2020-08-30', 'feminino']]) {
    const c = (await q(`insert into pessoas (nome, nascimento, sexo, crianca, cadastro_concluido_em) values ($1, $2, $3, true, now()) returning id`,
      [nome, nasc, sexo])).rows[0].id;
    await q(`insert into familia_membros (familia_id, pessoa_id, papel) values ($1, $2, 'filho')`, [f, c]);
    await q(`insert into responsaveis_autorizados (crianca_id, nome, telefone, parentesco, criado_por) values ($1, 'Vera Lima', '(49) 98888-1111', 'Avó', $2)`,
      [c, ids['Camila Lima']]);
  }
  // Família Costa: Diego convidou a Bruna (convite pendente)
  const fc = (await q(`insert into familias (nome, criado_por) values ('Família Costa', $1) returning id`, [ids['Diego Costa']])).rows[0].id;
  await q(`insert into familia_membros (familia_id, pessoa_id, papel, status, convidado_por) values
    ($1, $2, 'responsavel', 'ativo', null), ($1, $3, 'responsavel', 'convidado', $2)`, [fc, ids['Diego Costa'], ids['Bruna Costa']]);

  // Empreendedora com negócio cadastrado
  await q(`update pessoas set profissao = 'Confeiteira', talentos = '{Cozinhar,Decoração}' where id = $1`, [ids['Patrícia Gioppo']]);
  await q(`insert into negocios (pessoa_id, nome, categoria, contato, instagram) values ($1, 'Doces da Pati', 'Alimentação', '(49) 98800-0001', '@docesdapati')`,
    [ids['Patrícia Gioppo']]);

  // Pedido de exclusão aguardando o ADM
  await q(`select set_config('icb.sistema', '1', false)`);
  await q(`update pessoas set exclusao_solicitada_em = now() - interval '2 days' where id = $1`, [ids['Otávio Ramos']]);
  await q(`select set_config('icb.sistema', '', false)`);
}
