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
  const adm = await criarUsuario(db, 'adm.inicial@icbcacador.com.br', 'Mateus Miotto Borges');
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
    bairro_id = $2, como_conheceu = 'Amigo ou família', cadastro_concluido_em = now(), termos_versao = '2026-12-31',
    batizado = true where id = $1`, [eu, await bairro('Centro')]);
  await q(`insert into consentimentos (pessoa_id, tipo, aceito, versao, registrado_por) values
    ($1, 'termos', true, '2026-12-31', $1), ($1, 'privacidade', true, '2026-12-31', $1)`, [eu]);
  await q(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor')`, [eu, rede]);

  let i = 0;
  for (const [nome, sexo, papel, grupo, nasc] of PESSOAS) {
    const id = await pessoa(ids[nome]);
    ids[nome] = id;
    const tel = `(49) 9${String(8800 + i).padStart(4, '0')}-${String(1000 + i * 37).slice(-4)}`;
    await q(`update pessoas set papel = $2, sexo = $3, nascimento = $4, celular = $5, bairro_id = $6,
      como_conheceu = $7, cadastro_concluido_em = now(), termos_versao = '2026-12-31',
      privacidade = $8 where id = $1`,
      [id, papel, sexo, nasc, tel, await bairro(BAIRROS[i % BAIRROS.length]),
       ['Amigo ou família', 'Instagram', 'Passei em frente', 'Evento da igreja'][i % 4],
       JSON.stringify({ telefone: i % 3 !== 0, aniversario: i % 4 !== 0, bairro: i % 2 === 0 })]);
    await q(`insert into consentimentos (pessoa_id, tipo, aceito, versao, registrado_por) values
      ($1, 'termos', true, '2026-12-31', $1), ($1, 'privacidade', true, '2026-12-31', $1)`, [id]);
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
  await servir('Raízes', 'Irene Bastos', ['Recepção', 'Contato com visitantes']);
  await servir('Louvor', 'Gabriel Rech', ['Ministro(a)', 'Violão', 'Vocal'], true);
  await servir('Louvor', 'Larissa Melo', ['Ministro(a)', 'Vocal', 'Teclado']);
  await servir('Louvor', 'Eduarda Prudente', ['Vocal']);
  await servir('Louvor', 'Josiane Kurtz', ['Vocal']);
  await servir('Louvor', 'Sofia Ramos', ['Vocal']); // Visitante: ainda não entra na escala
  await servir('Louvor', 'Tiago Rocha', ['Vocal']);
  await servir('Louvor', 'Mateus Vieira', ['Bateria']);
  await servir('Louvor', 'Pedro Antunes', ['Projeção']);
  await servir('Kids', 'Camila Lima', ['Professor(a)'], true);
  await servir('Kids', 'Josiane Kurtz', ['Auxiliar']);
  await servir('Adoração', 'Sérgio Moreira', ['Dízimos e ofertas'], true);
  await servir('Adoração', 'Rafael Lima', ['Dízimos e ofertas']);
  await servir('Adoração', 'Pedro Antunes', ['Som']);
  await servir('Adoração', 'Diego Costa', ['Som']);
  await servir('Limpeza', 'Olga Ferraz', [], true);
  for (const n of ['Patrícia Gioppo', 'Otávio Ramos', 'Marta Willer', 'Irene Bastos']) await servir('Limpeza', n);
  await q(`insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2)`, [min['Louvor'], ids['Luiz Andrade']]);

  // Material da semana (atual e anteriores)
  const temas: [number, string, string][] = [
    [0, 'Raízes profundas', 'Cl 2.6-7'], [-7, 'A videira e os ramos', 'Jo 15.1-8'],
    [-14, 'Uma família para fazer parte', 'Ef 2.19-22'], [-21, 'Servir com alegria', 'Gl 5.13-14'],
  ];
  for (const [d, tema, ref] of temas) {
    await q(`insert into gc_materiais (semana, tema, referencia, link, criado_por)
      values (date_trunc('week', current_date)::date + $1::int, $2, $3, 'https://drive.google.com/', $4)`, [d, tema, ref, ids['Helena Prado']]);
  }
  // Mensagens de domingo: a desta semana já publicada, as anteriores e a próxima agendada
  const domingo = `(current_date + ((7 - extract(isodow from current_date)::int) % 7))`;
  const mensagens: [number, string, string, string | null, string][] = [
    [-14, 'Você foi feito de propósito', 'Isaías 51:1–16', null, `now() - interval '15 days'`],
    [-7, 'Sabedoria em meio às provações', 'Tiago 1:2–8', null, `now() - interval '8 days'`],
    [0, 'Geração cheia do Espírito', 'Atos 2:1–21', 'https://icb-cacador.github.io/logo.png', `now() - interval '1 hour'`],
    [7, 'A videira e os ramos', 'João 15:1–8', null, `now() + interval '6 days'`],
  ];
  for (const [d, titulo, texto, capa, quando] of mensagens) {
    await q(`insert into ministracoes (data_culto, titulo, texto_base, capa_url, esboco_url, publicar_em, criado_por)
      values (${domingo} + $1::int, $2, $3, $4, 'https://drive.google.com/file/d/demo/view', ${quando}, $5)`, [d, titulo, texto, capa, ids['Helena Prado']]);
  }
  // Avisos oficiais: igreja toda (um fixado), da rede e de um GC; um agendado
  const avisosDemo: [string, string, string | null, string, string, string | null, boolean?][] = [
    ['Mutirão de limpeza no sábado', `Sábado, às 8h, vamos cuidar juntos da nossa casa. Traga luvas e disposição!

Teremos café da manhã para todos.`, null, 'Helena Prado', `now() - interval '5 hours'`, `current_date + 6`],
    ['Ceia no próximo domingo', 'No primeiro domingo do mês celebramos a Santa Ceia. Prepare o coração.', null, 'Helena Prado', `now() - interval '2 days'`, null],
    ['Reunião de líderes da rede', 'Quinta-feira, 20h, no salão. Vamos alinhar a multiplicação dos GCs.', rede, 'Mateus Miotto Borges', `now() - interval '1 day'`, null, true],
    ['Encontro especial nesta semana', 'Nesta semana o encontro será na casa da Josi. Levem um prato para a mesa da fartura!', gc['Edina e Josi'], 'Eduarda Prudente', `now() - interval '3 hours'`, null],
    ['Batismo em janeiro', 'Inscrições abertas para o batismo de janeiro. Fale com o seu líder de GC.', null, 'Helena Prado', `now() + interval '2 days'`, null],
  ];
  for (const [titulo, texto, grupo, autor, quando, fixar, lideranca] of avisosDemo) {
    await q(`insert into avisos (titulo, texto, grupo_id, criado_por, publicar_em, fixado_ate, so_lideranca)
      values ($1, $2, $3, $4, ${quando}, ${fixar ?? 'null'}, $5)`, [titulo, texto, grupo, ids[autor], lideranca ?? false]);
  }
  // Os avisos antigos já "saíram" (no demo nada é enviado de verdade)
  await q(`update notificacoes set status = 'enviada', enviada_em = now(), enviados = 12 where agendada_para <= now()`);
  // Relatórios das semanas anteriores (com presença variada); o da Edina e Josi fica pendente
  const membrosDe = async (g: string) => (await q(`select pessoa_id from grupo_membros where grupo_id = $1 and status = 'ativo' and saiu_em is null order by pessoa_id`, [gc[g]])).rows.map((r) => r.pessoa_id as string);
  for (const [g, lider] of [['Alex e Jadhe', 'Rafael Lima'], ['Glacilda e Shirley', 'Marta Willer'], ['João e Gisele', 'Gabriel Rech'], ['Edina e Josi', 'Eduarda Prudente']] as const) {
    const ms = await membrosDe(g);
    const dia = (await q(`select dia_semana from grupos where id = $1`, [gc[g]])).rows[0].dia_semana as number;
    for (let s = 1; s <= 6; s++) {
      const semana = `date_trunc('week', current_date)::date - ${7 * s}`;
      if (g === 'Edina e Josi' && s === 1) continue; // relatório pendente (aparece no Início da Eduarda)
      if (g === 'João e Gisele' && s === 2) {
        await q(`insert into gc_relatorios (grupo_id, semana, houve_encontro, justificativa, enviado_por)
          values ($1, ${semana}, false, 'Evento da igreja — Culto de jovens', $2)`, [gc[g], ids[lider]]);
        continue;
      }
      const r = (await q(`insert into gc_relatorios (grupo_id, semana, houve_encontro, data_encontro, tema, testemunhos, cuidado, enviado_por)
        values ($1, ${semana}, true, ${semana} + (($2::int + 6) % 7), (select tema from gc_materiais where semana = ${semana}), $3, $4, $5) returning id`,
        [gc[g], dia, s === 1 ? 'Oramos pela cirurgia da mãe de uma participante. Deus é fiel!' : null,
         s === 1 && g === 'Alex e Jadhe' ? 'Diego e Bruna passando por um momento difícil; vale uma visita do supervisor.' : null, ids[lider]])).rows[0].id;
      const faltam = (s + ms.length) % 3;
      for (const [i, m] of ms.entries()) if (i >= faltam || m === ids[lider]) await q(`insert into gc_presencas (relatorio_id, pessoa_id) values ($1, $2)`, [r, m]);
      if (g === 'Alex e Jadhe' && s === 1) {
        await q(`insert into raizes_visitantes (nome, celular, origem, grupo_id, relatorio_id, registrado_por, primeira_vez, criado_em)
          values ('Simone Vieira', '(49) 98877-1234', 'gc', $1, $2, $3, true, now() - interval '4 days')`, [gc[g], r, ids[lider]]);
      }
    }
  }
  // Visitantes do cartão (QR)
  const cartoes: [string, string, string, boolean, boolean, string | null, string, string | null][] = [
    ['Roberta Antunes', '(49) 99123-4567', 'Bom Jesus', true, true, 'Pela saúde do meu pai.', '1 hour', null],
    ['Felipe Martins', '(49) 99234-5678', 'Centro', true, false, null, '3 days', null],
    ['Ana Clara Souza', '(49) 99345-6789', 'Paraíso', false, true, null, '6 days', 'contato'],
    ['Jorge e Lúcia Prates', '(49) 99456-7890', 'DER', true, true, 'Pelo nosso casamento.', '20 days', 'visitou_gc'],
  ];
  for (const [nome, cel, b, primeira, querGC, pedido, ha, etapa] of cartoes) {
    await q(`insert into raizes_visitantes (nome, celular, bairro_id, como_conheceu, primeira_vez, quer_gc, pedido_oracao, origem,
      consentiu_em, termos_versao, criado_em, etapa, contato_em, contato_por)
      values ($1, $2, $3, 'Amigo ou família', $4, $5, $6, 'cartao', now(), '2026-12-31', now() - $7::interval,
              coalesce($8, 'novo'), case when $8 is not null then now() - interval '1 day' end, case when $8 is not null then $9::uuid end)`,
      [nome, cel, await bairro(b), primeira, querGC, pedido, ha, etapa, ids['Renata Berger']]);
  }

  // Família Lima: casal + 2 filhos + avó autorizada
  const f = (await q(`insert into familias (nome, criado_por) values ('Família Lima', $1) returning id`, [ids['Rafael Lima']])).rows[0].id;
  await q(`insert into familia_membros (familia_id, pessoa_id, papel) values ($1, $2, 'responsavel'), ($1, $3, 'responsavel')`,
    [f, ids['Rafael Lima'], ids['Camila Lima']]);
  for (const [nome, nasc, sexo] of [['Lucas Lima', '2013-03-02', 'masculino'], ['Davi Lima', '2016-02-11', 'masculino'], ['Alice Lima', '2020-08-30', 'feminino']]) {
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

  // Aniversariantes: Josiane hoje, Gabriel daqui a 2 dias, Larissa (escondeu o aniversário) daqui a 5
  for (const [nome, dias, ano] of [['Josiane Kurtz', 0, 1988], ['Gabriel Rech', 2, 1979], ['Larissa Melo', 5, 1995]] as const) {
    await q(`update pessoas set nascimento = make_date($2, extract(month from current_date + $3::int)::int, extract(day from current_date + $3::int)::int)
             where id = $1`, [ids[nome], ano, dias]);
  }
  await q(`update pessoas set privacidade = privacidade || '{"aniversario": false}' where id = $1`, [ids['Larissa Melo']]);

  // Pedidos de oração
  const pedidosDemo: [string, string, 'igreja' | 'lideranca', boolean, string][] = [
    ['Josiane Kurtz', 'Pela recuperação da cirurgia da minha mãe, que é na sexta-feira. Que Deus guie as mãos dos médicos.', 'igreja', false, '3 hours'],
    ['Pedro Antunes', 'Estou procurando emprego há dois meses. Orem para que Deus abra uma porta.', 'igreja', true, '1 day'],
    ['Fernanda Sorgatto', 'Pelo meu casamento. Estamos passando por um momento difícil.', 'lideranca', false, '2 days'],
    ['Renata Berger', 'Gratidão: meu filho passou no vestibular! Orem pela adaptação dele na faculdade.', 'igreja', false, '4 days'],
  ];
  const pedidoIds: string[] = [];
  for (const [nome, texto, vis, anon, ha] of pedidosDemo) {
    pedidoIds.push((await q(`insert into pedidos_oracao (pessoa_id, texto, visibilidade, anonimo, criado_em) values ($1, $2, $3, $4, now() - $5::interval) returning id`,
      [ids[nome], texto, vis, anon, ha])).rows[0].id);
  }
  for (const [i, quem] of [[0, 'Eduarda Prudente'], [0, 'Bruna Costa'], [0, 'Helena Prado'], [1, 'Marta Willer'], [3, 'Camila Lima']] as const) {
    await q(`insert into oracoes (pedido_id, pessoa_id, dia, criado_em) values ($1, $2, current_date - 1, now() - interval '20 hours')`, [pedidoIds[i], ids[quem]]);
  }
  // Mural (as fotos são geradas pelo servidor do demo, pelo nome do arquivo)
  await q(`select set_config('icb.sistema', '1', false)`);
  const fotoDemo = (quem: string, n: number) => `${ids[quem]}/00000000-0000-4000-8000-00000000000${n}.jpg`;
  const postsDemo: [string, string | null, string, string[], string][] = [
    ['Helena Prado', null, 'Que culto abençoado ontem! Obrigada a cada voluntário do louvor, da recepção e do Kids. Vocês fazem a diferença. 💚',
      [fotoDemo('Helena Prado', 1), fotoDemo('Helena Prado', 2), fotoDemo('Helena Prado', 3)], '20 hours'],
    ['Eduarda Prudente', gc['Edina e Josi'], 'Encontro de ontem foi lindo! Obrigada, Josi, pelo bolo. Quinta que vem é na casa da Renata.',
      [fotoDemo('Eduarda Prudente', 1)], '1 day'],
    ['Pedro Antunes', null, 'Testemunho: depois de dois meses procurando, comecei num emprego novo hoje! Obrigado a todos que oraram. Deus é fiel!',
      [], '2 days'],
    ['Camila Lima', gc['Alex e Jadhe'], 'Alguém do GC consegue carona para o culto de domingo? Nosso carro está na oficina.', [], '3 days'],
    ['Renata Berger', null, 'Fotos do batismo no domingo 🙌', [fotoDemo('Renata Berger', 1), fotoDemo('Renata Berger', 2)], '5 days'],
  ];
  const postIds: string[] = [];
  for (const [autor, grupo, texto, fotos, ha] of postsDemo) {
    postIds.push((await q(`insert into posts (autor_id, grupo_id, texto, fotos, criado_em) values ($1, $2, $3, $4, now() - $5::interval) returning id`,
      [ids[autor], grupo, texto, fotos, ha])).rows[0].id);
  }
  const reacoesDemo: [number, string, string][] = [
    [0, 'Rafael Lima', 'amor'], [0, 'Josiane Kurtz', 'amor'], [0, 'Marta Willer', 'gloria'], [0, 'Sofia Ramos', 'amor'], [0, 'Tiago Rocha', 'gloria'],
    [1, 'Josiane Kurtz', 'amor'], [1, 'Renata Berger', 'amor'],
    [2, 'Helena Prado', 'gloria'], [2, 'Sérgio Moreira', 'gloria'], [2, 'Luiz Andrade', 'oracao'], [2, 'Camila Lima', 'gloria'], [2, 'Josiane Kurtz', 'gloria'],
    [3, 'Rafael Lima', 'oracao'],
    [4, 'Helena Prado', 'gloria'], [4, 'Gabriel Rech', 'amor'],
  ];
  for (const [i, quem, tipo] of reacoesDemo) {
    await q(`insert into post_reacoes (post_id, pessoa_id, tipo, criado_em) values ($1, $2, $3, now() - interval '10 hours')`, [postIds[i], ids[quem], tipo]);
  }
  const comentariosDemo: [number, string, string][] = [
    [0, 'Rafael Lima', 'Foi demais! A presença de Deus estava muito forte.'],
    [2, 'Sérgio Moreira', 'Glória a Deus, Pedro! Estávamos orando no GC.'],
    [2, 'Helena Prado', 'Que alegria! Deus é fiel. 🙌'],
    [3, 'Diego Costa', 'Passo aí às 9h, Camila.'],
  ];
  for (const [i, quem, texto] of comentariosDemo) {
    await q(`insert into post_comentarios (post_id, autor_id, texto, criado_em) values ($1, $2, $3, now() - interval '8 hours')`, [postIds[i], ids[quem], texto]);
  }
  // Conversas: a do GC Edina e Josi, a do GC Alex e Jadhe e duas diretas
  const conversaDoGrupo = async (g: string) => (await q('select id from conversas where grupo_id = $1', [g])).rows[0].id as string;
  const conversaDireta = async (a: string, b: string) => (await q(
    `insert into conversas (pessoa_a, pessoa_b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid)) returning id`, [a, b])).rows[0].id as string;
  const chatEdina = await conversaDoGrupo(gc['Edina e Josi']);
  const chatAlex = await conversaDoGrupo(gc['Alex e Jadhe']);
  const chatHelena = await conversaDireta(ids['Josiane Kurtz'], ids['Helena Prado']);
  const chatPatricia = await conversaDireta(ids['Josiane Kurtz'], ids['Patrícia Gioppo']);
  const mensagensDemo: [string, string, string, string][] = [
    [chatEdina, 'Eduarda Prudente', 'Boa noite, pessoal! Lembrando que quinta o GC é na casa da Josi, 19h30.', '26 hours'],
    [chatEdina, 'Renata Berger', 'Combinado! Eu levo um suco.', '25 hours'],
    [chatEdina, 'Josiane Kurtz', 'Vai ser uma alegria receber vocês! 💚', '25 hours'],
    [chatEdina, 'Patrícia Gioppo', 'Posso levar minha vizinha? Ela foi no culto domingo e gostou muito.', '24 hours'],
    [chatEdina, 'Eduarda Prudente', 'Claro, Patrícia! Visitante é sempre bem-vindo.', '23 hours'],
    [chatEdina, 'Renata Berger', 'Gente, vamos orar pela mãe da Fernanda? Ela vai fazer a cirurgia amanhã cedo.', '40 minutes'],
    [chatEdina, 'Eduarda Prudente', 'Orando! 🙏 Fernanda, conte com a gente.', '25 minutes'],
    [chatAlex, 'Rafael Lima', 'Domingo depois do culto tem almoço do GC, cada um leva um prato.', '2 days'],
    [chatAlex, 'Camila Lima', 'Eu levo a sobremesa!', '2 days'],
    [chatHelena, 'Helena Prado', 'Oi, Josi! Tudo bem? Você ainda tem aquele contato da costureira?', '3 hours'],
    [chatHelena, 'Helena Prado', 'Preciso ajustar o vestido para o casamento da minha sobrinha.', '3 hours'],
    [chatPatricia, 'Josiane Kurtz', 'Patrícia, obrigada pela carona ontem!', '2 days'],
    [chatPatricia, 'Patrícia Gioppo', 'Imagina, sempre que precisar! 😊', '2 days'],
  ];
  for (const [c, quem, texto, ha] of mensagensDemo) {
    await q(`insert into mensagens (conversa_id, autor_id, texto, criado_em) values ($1, $2, $3, now() - $4::interval)`, [c, ids[quem], texto, ha]);
  }
  // A Josiane já tinha lido até ontem no GC e tudo da Patrícia
  await q(`update conversa_estado set lida_ate = now() - interval '22 hours' where conversa_id = $1 and pessoa_id = $2`, [chatEdina, ids['Josiane Kurtz']]);
  await q(`insert into conversa_estado (conversa_id, pessoa_id, lida_ate) values ($1, $2, now())
           on conflict (conversa_id, pessoa_id) do update set lida_ate = now()`, [chatPatricia, ids['Josiane Kurtz']]);
  // Agenda: eventos avulsos (os cultos fixos já vêm da migração) e um feriado cancelado
  const eventosDemo: [string, string, string, number, string, string, number, string, string, string[], string][] = [
    // título, tipo, propósito, daqui a N dias, início, fim, dias de duração, local, público, grupos, criado por
    ['Ensaio do Louvor', 'reuniao', 'adoracao', 2, '19:30', '21:30', 0, 'ICB Caçador · Rua Coronel Vidal Ramos, 386', 'grupos', [min['Louvor']], 'Gabriel Rech'],
    ['Encontro de líderes', 'reuniao', 'discipulado', 3, '20:00', '21:30', 0, 'ICB Caçador · Rua Coronel Vidal Ramos, 386', 'lideranca', [], 'Helena Prado'],
    ['Bazar beneficente', 'evento', 'servico', 4, '09:00', '16:00', 0, 'Salão da igreja', 'todos', [], 'Helena Prado'],
    ['Cantata de Natal', 'evento', 'missoes', 13, '19:30', '21:00', 0, 'Praça Coronel Lara', 'todos', [], 'Gabriel Rech'],
    ['Retiro de casais', 'evento', 'comunhao', 26, '18:00', '12:00', 2, 'Chácara Recanto da Paz', 'todos', [], 'Helena Prado'],
    ['Treinamento de professores do Kids', 'reuniao', 'discipulado', 9, '14:00', '16:00', 0, 'Sala do Kids', 'grupos', [min['Kids']], 'Camila Lima'],
  ];
  for (const [titulo, tipo, prop, dias, ini, fim, duracao, local, pub, grupos, por] of eventosDemo) {
    await q(`insert into eventos (titulo, tipo, proposito, inicio, fim, local, publico, grupos, responsavel_id, criado_por, avisar, descricao)
             values ($1, $2, $3, instante_local(hoje_local() + $4::int, $5::time), instante_local(hoje_local() + $4::int + $6::int, $7::time),
                     $8, $9, $10, $11, $11, false, $12)`,
      [titulo, tipo, prop, dias, ini, duracao, fim, local, pub, grupos, ids[por],
       titulo === 'Retiro de casais' ? 'Três dias para cuidar do casamento, com ministrações, momentos a dois e muita comunhão.' : '']);
  }
  await q(`update eventos set cancelado = true where fixo_id is not null and data_fixa = '2026-12-25'`);
  // Inscrições: retiro pago (Pix) e treinamento gratuito com vagas; Marta é da tesouraria
  await q(`insert into funcoes (pessoa_id, funcao) values ($1, 'tesoureiro')`, [ids['Marta Willer']]);
  await q(`update eventos set inscricoes = true, vagas = 30, valor_adulto = 350, valor_crianca = 0, idade_crianca = 5,
             perguntas = '[{"id":"camiseta","texto":"Tamanho da camiseta de cada um","obrigatoria":true},{"id":"alimentacao","texto":"Alguma restrição alimentar?"}]'
           where titulo = 'Retiro de casais'`);
  await q(`update eventos set inscricoes = true, vagas = 15 where titulo = 'Treinamento de professores do Kids'`);
  // Site público: bazar e cantata com inscrição gratuita pelo site; retiro (pago) manda para o app
  await q(`update eventos set no_site = true where titulo in ('Bazar beneficente', 'Cantata de Natal', 'Retiro de casais')`);
  await q(`update eventos set inscricoes = true, vagas = 120,
             descricao = 'Uma noite de músicas de Natal com o coral e a banda da igreja, ao ar livre. Traga a família e uma cadeira de praia!'
           where titulo = 'Cantata de Natal'`);
  await q(`update eventos set descricao = 'Roupas, brinquedos e comidinhas. Toda a renda vai para a Mesa da Fartura.' where titulo = 'Bazar beneficente'`);
  const evId = async (t: string) => (await q(`select id from eventos where titulo = $1`, [t])).rows[0].id as string;
  const retiroId = await evId('Retiro de casais');
  const inscricoesDemo: [string, string[], string[], string, string, string | null][] = [
    // responsável, pessoas da família, convidados, camiseta, pagamento, quem confirmou
    ['Rafael Lima', ['Rafael Lima', 'Camila Lima'], [], 'M e P', 'pago', 'Marta Willer'],
    ['Eduarda Prudente', ['Eduarda Prudente'], ['Marcos Prudente'], 'P e G', 'pendente', null],
    ['Sérgio Moreira', ['Sérgio Moreira'], ['Ana Moreira'], 'GG e M', 'pendente', null],
  ];
  for (const [resp, pessoasF, conv, camiseta, pag, quem] of inscricoesDemo) {
    const total = (pessoasF.length + conv.length) * 350;
    const i = (await q(`insert into inscricoes (evento_id, responsavel_id, valor_total, pagamento, pago_em, pago_por, respostas, criado_em)
                        values ($1, $2, $3, $4, case when $4 = 'pago' then now() - interval '1 day' end, $5, $6, now() - interval '3 days') returning id`,
      [retiroId, ids[resp], total, pag, quem ? ids[quem] : null, JSON.stringify({ camiseta })])).rows[0].id;
    for (const n of pessoasF) await q(`insert into inscricao_pessoas (inscricao_id, pessoa_id, nome, valor) values ($1, $2, $3, 350)`, [i, ids[n], n]);
    for (const n of conv) await q(`insert into inscricao_pessoas (inscricao_id, nome, valor) values ($1, $2, 350)`, [i, n]);
  }
  // Alerta de saúde de quem vai ao retiro (com consentimento)
  await q(`insert into consentimentos (pessoa_id, tipo, aceito, registrado_por) values ($1, 'saude', true, $1)`, [ids['Camila Lima']]);
  await q(`insert into pessoa_saude (pessoa_id, restricoes_alimentares, alergias) values ($1, 'Intolerância à lactose', 'Dipirona')`, [ids['Camila Lima']]);
  const kids = await evId('Treinamento de professores do Kids');
  const ik = (await q(`insert into inscricoes (evento_id, responsavel_id, pagamento) values ($1, $2, 'gratis') returning id`, [kids, ids['Camila Lima']])).rows[0].id;
  await q(`insert into inscricao_pessoas (inscricao_id, pessoa_id, nome) values ($1, $2, 'Camila Lima')`, [ik, ids['Camila Lima']]);
  // Cultos das últimas 3 semanas (no app real eles vão ficando no histórico) e um relatório preenchido
  await q(`insert into eventos (fixo_id, data_fixa, titulo, descricao, tipo, proposito, inicio, fim, local, publico, grupos, avisar)
           select f.id, d, f.titulo, f.descricao, f.tipo, f.proposito, instante_local(d, f.horario),
                  instante_local(d, f.horario) + make_interval(mins => f.duracao_min), f.local, f.publico, f.grupos, false
             from eventos_fixos f
             cross join lateral (select g::date d from generate_series(hoje_local() - 21, hoje_local() - 1, interval '1 day') g) x
            where f.ativo and extract(dow from d) = f.dia_semana
              and case f.regra when 'primeira_do_mes' then extract(day from d) <= 7
                               when 'exceto_primeira' then extract(day from d) > 7 else true end
           on conflict do nothing`);
  const domingos = (await q(`select id from eventos where tipo = 'culto' and extract(dow from data_fixa) = 0
                               and data_fixa < hoje_local() order by data_fixa desc`)).rows.map((r) => r.id as string);
  // o domingo mais recente fica pendente (aparece no Início da liderança do Raízes); os anteriores têm relatório
  const relatorios: [number, number, number, string, string, number, number, number][] = [
    [1, 118, 27, 'Raízes profundas', 'Pr.ª Helena Prado', 2, 1, 1],
    [2, 104, 22, 'A videira e os ramos', 'Pr. Mateus', 0, 2, 0],
  ];
  for (const [i, ad, cr, tema, quem, aj, bat, rec] of relatorios) {
    if (!domingos[i]) continue;
    const r = (await q(`insert into culto_relatorios (evento_id, adultos, criancas, tema, ministrou, aceitaram_jesus, batismos, reconciliacoes, preenchido_por)
                        values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`, [domingos[i], ad, cr, tema, quem, aj, bat, rec, ids['Helena Prado']])).rows[0].id;
    if (i !== 1) continue;
    for (const [nome, cel, primeira, querGC, decisao] of [
      ['Marcos Vieira', '(49) 99912-4400', true, true, 'aceitou_jesus'],
      ['Sabrina Kunz', '(49) 98845-1290', true, false, 'aceitou_jesus'],
      ['Jorge Antunes', null, false, false, 'reconciliacao'],
      ['Lúcia Ferraz', '(49) 99130-7781', true, true, null],
    ] as [string, string | null, boolean, boolean, string | null][]) {
      await q(`insert into raizes_visitantes (nome, celular, origem, evento_id, culto_relatorio_id, registrado_por, primeira_vez, quer_gc, decisao, criado_em)
               select $1, $2, 'culto', evento_id, id, preenchido_por, $3, $4, $5, (select fim from eventos where id = evento_id) from culto_relatorios where id = $6`,
        [nome, cel, primeira, querGC, decisao, r]);
    }
  }
  await q(`select set_config('icb.sistema', '', false)`);

  // Escalas: cada liderança gera e publica o mês atual e o próximo; pastores escalam a Palavra
  const como = async (nome: string, sql: string, p: unknown[] = []) => {
    const auth = (await q('select auth_user_id from pessoas where id = $1', [ids[nome] ?? eu])).rows[0].auth_user_id;
    await q(`select set_config('request.jwt.claim.sub', $1, false)`, [auth]);
    try { return await q(sql, p); } finally { await q(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  await q(`insert into indisponibilidades (pessoa_id, de, ate, motivo) values ($1, hoje_local() + 10, hoje_local() + 16, 'Viagem')`, [ids['Mateus Vieira']]);
  const meses = (await q(`select to_char(date_trunc('month', hoje_local()) + n * interval '1 month', 'YYYY-MM-DD') m from generate_series(0, 1) n`)).rows.map((r) => r.m as string);
  const palavra = (await q(`select id from escala_funcoes where nome = 'Ministrar a Palavra'`)).rows[0].id;
  const vagasPalavra = (await q(`select v.evento_id, v.data from vagas_escala((select grupo_id from escala_funcoes where id = $1), hoje_local(), hoje_local() + 60) v
                                  where v.funcao_id = $1 order by v.inicio`, [palavra])).rows;
  for (const [k, v] of vagasPalavra.entries()) {
    await como('Helena Prado', 'select escalar($1, $2, $3, $4)', [palavra, v.evento_id, v.data, k % 2 ? ids['Helena Prado'] : eu]);
  }
  for (const [ministerio, lider] of [['Louvor', 'Gabriel Rech'], ['Raízes', 'Helena Prado'], ['Adoração', 'Sérgio Moreira'], ['Kids', 'Camila Lima'], ['Limpeza', 'Olga Ferraz']]) {
    for (const m of meses) {
      await como(lider, 'select gerar_escala($1, $2)', [min[ministerio], m]);
      // o mês que vem do Louvor fica como rascunho, para ver o "Publicar"
      if (!(ministerio === 'Louvor' && m === meses[1])) await como(lider, 'select publicar_escala($1, $2)', [min[ministerio], m]);
      if (ministerio === 'Adoração') await como('Helena Prado', 'select publicar_escala($1, $2)', [min[ministerio], m]); // a Palavra
    }
  }
  // Metade já confirmou; a Larissa não pode num domingo; a Eduarda pediu troca
  await q(`update escalas set status = 'confirmado' where publicada and (pessoa_id = $1 or abs(hashtext(id::text)) % 2 = 0)`, [ids['Gabriel Rech']]);
  const lari = (await q(`select s.id from escalas s join escala_funcoes f on f.id = s.funcao_id where s.pessoa_id = $1 and s.publicada and f.nome = 'Vocal' order by s.data desc limit 1`, [ids['Larissa Melo']])).rows[0];
  if (lari) await como('Larissa Melo', `select responder_escala($1, false, 'Formatura da minha irmã')`, [lari.id]);
  // (num culto em que a Josiane está livre: ela aceitou e falta o Gabriel aprovar)
  const edu = (await q(`select id from escalas where pessoa_id = $1 and publicada and data >= hoje_local()
                          order by ($2 = any (colegas_para_troca(id))) desc, data limit 1`, [ids['Eduarda Prudente'], ids['Josiane Kurtz']])).rows[0];
  if (edu) {
    const t = (await como('Eduarda Prudente', `select pedir_troca($1, 'Vou estar de plantão') id`, [edu.id])).rows[0].id;
    if ((await q(`select $1 = any (colegas_para_troca($2)) ok`, [ids['Josiane Kurtz'], edu.id])).rows[0].ok) await como('Josiane Kurtz', 'select aceitar_troca($1)', [t]);
  }
  // Roteiro do próximo domingo, com as músicas
  const proximo = (await q(`select id from eventos where tipo = 'culto' and not cancelado and inicio > now()
                              and extract(dow from inicio at time zone 'America/Sao_Paulo') = 0 order by inicio limit 1`)).rows[0]?.id;
  if (proximo) {
    const musica = async (titulo: string, artista: string, tom: string) => (await como('Gabriel Rech', 'select salvar_musica(null, $1) id',
      [JSON.stringify({ titulo, artista, tom, link: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${titulo} ${artista}`)}` })])).rows[0].id;
    const louvor = [await musica('Grande é o Senhor', 'Adhemar de Campos', 'G'), await musica('Bondade de Deus', 'Isaías Saad', 'A'),
      await musica('Lugar Secreto', 'Gabriela Rocha', 'D')];
    const ceia = await musica('Ao único', 'Aline Barros', 'E');
    const fid = Object.fromEntries((await q(`select nome, id from escala_funcoes`)).rows.map((r) => [r.nome, r.id]));
    await como('Gabriel Rech', 'select salvar_roteiro($1, $2)', [proximo, JSON.stringify([
      { titulo: 'Boas-vindas e oração', duracao_min: 5, funcao_id: fid['Boas-vindas'], observacao: 'Pedir para cumprimentarem quem está ao lado.' },
      { titulo: 'Louvor', duracao_min: 25, funcao_id: fid['Vocal'], musicas: louvor.map((m, i) => ({ musica_id: m, tom: i === 1 ? 'G' : '' })) },
      { titulo: 'Avisos', duracao_min: 5, responsavel_texto: 'Pr.ª Helena Prado', observacao: 'Retiro de casais e Cantata de Natal.' },
      { titulo: 'Dízimos e ofertas', duracao_min: 5, funcao_id: fid['Dízimos e ofertas'], musicas: [{ musica_id: ceia }] },
      { titulo: 'Palavra', duracao_min: 40, funcao_id: fid['Ministrar a Palavra'], observacao: 'Kids sai para a sala antes da Palavra.' },
      { titulo: 'Oração e encerramento', duracao_min: 10, responsavel_texto: 'Pastores' },
    ])]);
  }
  // Banco de músicas do Louvor: marcadores e BPM; cifras de exemplo (letras escritas para a demonstração)
  for (const [titulo, artista, bpm, marcadores] of [
    ['Grande é o Senhor', 'Adhemar de Campos', 76, ['Celebração']], ['Bondade de Deus', 'Isaías Saad', 68, ['Adoração']],
    ['Lugar Secreto', 'Gabriela Rocha', 64, ['Adoração']], ['Ao único', 'Aline Barros', 70, ['Adoração', 'Ofertório']],
  ] as [string, string, number, string[]][]) {
    const id = (await q(`select id from musicas where titulo = $1 and artista = $2`, [titulo, artista])).rows[0]?.id;
    if (id) await como('Gabriel Rech', 'select salvar_musica($1, $2)', [id, JSON.stringify({ bpm, marcadores })]);
  }
  await como('Gabriel Rech', 'select salvar_musica(null, $1)', [JSON.stringify({
    titulo: 'Manhã de Graça', artista: 'Exemplo da demonstração', tom: 'G', bpm: 72, marcadores: ['Adoração', 'Santa Ceia'], novo: true,
    cifra: `[Intro] G  D/F#  Em  C

G              D/F#
Quando o dia amanhece
Em             C
Tua graça me alcança
G              D/F#
Cada passo que eu dou
Em        C        D
É sustentado em Ti

[Refrão]
C          G
Tu és fiel, Senhor
D              Em
Teu amor não muda
C          G        D/F#  Em
Em Ti eu vou descansar
C      D       G
Hoje e sempre, amém

[Final] C  D  G` })]);
  await como('Gabriel Rech', 'select salvar_musica(null, $1)', [JSON.stringify({
    titulo: 'Casa de Festa', artista: 'Exemplo da demonstração', tom: 'D', bpm: 120, marcadores: ['Celebração'], novo: true,
    cifra: `[Intro] D  A  Bm  G  (2x)

D                A
Abre a porta e entra
Bm               G
Tem lugar pra você
D                A
Nesta casa tem festa
Bm         G        A
Porque Deus está aqui

[Refrão]
G        D
Pula, canta
A             Bm
Celebra o Senhor
G          D         A
A alegria é nossa força` })]);
  // Repertório do próximo domingo (publicado pela liderança), anotação da equipe e nota pessoal
  if (proximo) {
    const mid = async (t: string) => (await q(`select id from musicas where titulo = $1`, [t])).rows[0].id as string;
    await como('Gabriel Rech', 'select salvar_repertorio($1, $2)', [proximo, JSON.stringify({
      recado: 'Ensaio na quinta, 19h30. Chegar 8h no domingo para passar o som.', publicar: true,
      musicas: [
        { musica_id: await mid('Casa de Festa'), tom: 'E', observacao: 'Abertura animada, bateria entra no refrão.' },
        { musica_id: await mid('Grande é o Senhor') },
        { musica_id: await mid('Manhã de Graça'), tom: 'A', observacao: 'Começa só voz e violão.' },
        { musica_id: await mid('Bondade de Deus'), tom: 'G' },
      ] })]);
    await como('Gabriel Rech', 'select salvar_anotacao_equipe($1, $2)', [await mid('Manhã de Graça'), 'A ponte é 2x. No final, só teclado e voz.']);
    await como('Gabriel Rech', 'select salvar_nota_pessoal($1, $2)', [await mid('Manhã de Graça'), 'Capo 2 no violão.']);
  }
  await como('Gabriel Rech', 'select salvar_manual_ministerio($1, $2)', [min['Louvor'],
    '# Antes do culto\n- Ensaio na quinta, 19h30, com o repertório do roteiro\n- Chegar 1 hora antes no domingo para passar o som\n- Oração com a equipe 15 minutos antes\n\n# Durante\nConduzimos a igreja a adorar, não a assistir. Olhos na igreja, não no celular.\n\n# Depois\n- Desligar e guardar os instrumentos\n- Avisar a liderança se algo precisar de conserto']);

  // Discipulado: quem cuida de quem, com encontros (o conteúdo é fictício)
  await como('Helena Prado', 'select marcar_discipulador($1, true)', [ids['Tiago Rocha']]);
  const arvore: [string, string, number, [number, string, string, string][]][] = [
    // [discípulo, discipulador, começou há N dias, encontros: [há N dias, assunto do guia (nº), conversa, próximos passos]]
    ['Rafael Lima', 'Helena Prado', 200, [[6, '', 'Conversamos sobre o crescimento do GC e a multiplicação no ano que vem.', 'Orar por um líder em treinamento']]],
    ['Marta Willer', 'Helena Prado', 300, [[12, '', 'Marta está cansada com a tesouraria; combinamos dividir tarefas.', 'Conversar com a Josiane sobre ajudar']]],
    ['Sérgio Moreira', 'Helena Prado', 150, [[9, '', 'Planejamos o ano do ministério Adoração.', 'Montar a equipe de som']]],
    ['Eduarda Prudente', 'Helena Prado', 120, [[15, '', 'Muitas demandas no trabalho. Oramos juntas.', 'Tirar um dia de descanso']]],
    ['Gabriel Rech', 'Mateus Miotto Borges', 90, [[4, '8', 'Gabriel quer crescer como líder de louvor e de GC.', 'Ler "O líder servo"']]],
    ['Camila Lima', 'Rafael Lima', 60, [[40, '1', 'Contou a história dela e como chegou à igreja.', 'Começar a ler o evangelho de Marcos'], [26, '2', 'Muitas perguntas sobre a salvação. Muito aberta.', 'Ler Efésios 2'], [5, '3', 'Já está lendo todo dia de manhã.', 'Escolher um plano de leitura']]],
    ['Diego Costa', 'Rafael Lima', 80, [[35, '1', 'Momento difícil no casamento; oramos.', 'Convidar a Bruna para o próximo encontro']]],
    ['Irene Bastos', 'Marta Willer', 180, [[10, '5', 'Irene quer ajudar no Raízes, recebendo quem chega.', 'Falar com a liderança do Raízes']]],
    ['Olga Ferraz', 'Marta Willer', 100, [[20, '6', 'Conversamos sobre perdoar a irmã.', 'Ligar para a irmã nesta semana']]],
    ['Tiago Rocha', 'Sérgio Moreira', 140, [[8, '8', 'Tiago está pronto para liderar um GC.', 'Assumir o encontro de quinta']]],
    ['Luiz Andrade', 'Tiago Rocha', 45, [[18, '1', 'Primeiro encontro: café na padaria. Muito receptivo.', 'Vir ao culto de domingo com a família']]],
    ['Pedro Antunes', 'Sérgio Moreira', 70, []],
    ['Larissa Melo', 'Gabriel Rech', 75, [[30, '3', 'Larissa está firme; quer ser batizada.', 'Inscrever-se no batismo'], [11, '4', 'Conversamos sobre o batismo e a Ceia.', 'Fazer o Curso das Águas']]],
    ['Mateus Vieira', 'Gabriel Rech', 30, []],
    ['Josiane Kurtz', 'Eduarda Prudente', 160, [[14, '7', 'Josiane quer aprender a contribuir com fidelidade.', 'Montar um orçamento da família']]],
    ['Patrícia Gioppo', 'Eduarda Prudente', 110, [[40, '2', 'Muitas dúvidas; precisa de acompanhamento mais próximo.', 'Marcar um café na próxima semana']]],
  ];
  const guiaN = Object.fromEntries((await q(`select ordem::text, id from discipulado_guia`)).rows.map((r) => [r.ordem, r.id]));
  for (const [discipulo, discipulador, inicio, encontros] of arvore) {
    const d = (await como('Helena Prado', 'select definir_discipulador($1, $2) id', [ids[discipulo], ids[discipulador] ?? eu])).rows[0].id;
    await q(`update discipulados set inicio = hoje_local() - $2::int where id = $1`, [d, inicio]);
    for (const [ha, guia, conversa, passos] of encontros) {
      await como(discipulador, `select registrar_encontro_discipulado(null, $1, jsonb_build_object('data', hoje_local() - $2::int, 'guia_id', $3::text, 'conversa', $4::text, 'proximos_passos', $5::text))`,
        [d, ha, guiaN[guia] ?? null, conversa, passos]);
    }
    await q('select agendar_lembrete_discipulado($1)', [d]);
  }

  // Funil do Raízes: responsáveis, contatos, encaminhamentos e visitantes ligados à conta
  const vis = async (nome: string) => (await q('select id from raizes_visitantes where nome = $1 order by criado_em desc limit 1', [nome])).rows[0]?.id as string;
  const atras = (id: string, horas: number) => q(`update raizes_contatos set criado_em = now() - make_interval(hours => $2) where visitante_id = $1 and criado_em > now() - interval '1 minute'`, [id, horas]);
  const celDe = async (nome: string) => (await q('select celular from pessoas where id = $1', [ids[nome]])).rows[0].celular as string;
  // Carlos (Visitante com conta) e Sofia (Visitante que já está num GC) preencheram o cartão: entram ligados à conta
  for (const [nome, ha] of [['Carlos Martello', '2 days'], ['Sofia Ramos', '30 days']] as const) {
    await q(`insert into raizes_visitantes (nome, celular, origem, primeira_vez, quer_gc, consentiu_em, termos_versao, criado_em, etapa_em)
      values ($1, $2, 'cartao', true, true, now(), '2026-12-31', now() - $3::interval, now() - $3::interval)`, [nome, await celDe(nome), ha]);
  }
  const ana = await vis('Ana Clara Souza');
  await como('Renata Berger', 'select definir_responsavel_visitante($1, $2)', [ana, ids['Renata Berger']]);
  await como('Renata Berger', `select registrar_contato_visitante($1, 'whatsapp', 'Respondeu animada. Mora no Paraíso e quer um GC perto de casa.')`, [ana]);
  await atras(ana, 30);
  await como('Renata Berger', 'select encaminhar_visitante_gc($1, $2)', [ana, gc['João e Gisele']]);
  await atras(ana, 20);
  await q(`update raizes_visitantes set encaminhado_em = now() - interval '20 hours' where id = $1`, [ana]);
  const jorge = await vis('Jorge e Lúcia Prates');
  await como('Irene Bastos', 'select definir_responsavel_visitante($1, $2)', [jorge, ids['Irene Bastos']]);
  await como('Irene Bastos', `select registrar_contato_visitante($1, 'ligacao', 'Casal de Joinville, chegaram há pouco na cidade.')`, [jorge]);
  await atras(jorge, 400);
  await como('Irene Bastos', 'select encaminhar_visitante_gc($1, $2)', [jorge, gc['Glacilda e Shirley']]);
  await atras(jorge, 380);
  await q(`update raizes_visitantes set encaminhado_em = now() - interval '380 hours' where id = $1`, [jorge]);
  await como('Marta Willer', 'select visita_gc_encaminhado($1, true)', [jorge]);
  await atras(jorge, 300);
  const carlos = await vis('Carlos Martello');
  await como('Irene Bastos', 'select definir_responsavel_visitante($1, $2)', [carlos, ids['Irene Bastos']]);
  const sofia = await vis('Sofia Ramos');
  await como('Renata Berger', 'select definir_responsavel_visitante($1, $2)', [sofia, ids['Renata Berger']]);

  // Trilho: avisos "Já fiz", uma etapa esperando aprovação e alguns passos já confirmados
  const reqT = async (nome: string) => (await q('select id from trilho_requisitos where nome = $1 and ativo', [nome])).rows[0].id as string;
  const etapaT = async (ordem: number) => (await q('select id from trilho_etapas where ordem = $1 and ativo', [ordem])).rows[0].id as string;
  await como('Carlos Martello', 'select informar_requisito($1)', [await reqT('Curso de Membresia')]);
  await como('Carlos Martello', 'select informar_requisito($1)', [await reqT('Encontro com Deus')]);
  for (const r of ['Curso de Membresia', 'Batismo', 'Entrevista com o pastor']) {
    await como('Helena Prado', 'select confirmar_requisito($1, $2, true, hoje_local() - 12)', [ids['Sofia Ramos'], await reqT(r)]);
  }
  for (const r of ['Curso CCE', 'Encontro de Princípios']) {
    await como('Helena Prado', 'select confirmar_requisito($1, $2, true, hoje_local() - 90)', [eu, await reqT(r)]);
  }
  await como('Mateus Miotto Borges', 'select informar_requisito($1)', [await reqT('Aliança de Maturidade')]);
  for (const nome of ['Gabriel Rech', 'Marta Willer', 'Renata Berger']) {
    for (const o of [2, 3]) await como('Helena Prado', `select marcar_etapa_trilho($1, $2, true, 'Já tinha feito antes do app.')`, [ids[nome], await etapaT(o)]);
  }
  await q(`update trilho_aprovacoes set criado_em = now() - interval '2 days' where status = 'pendente'`);

  // Cursos: turma de Membresia em andamento (presencial + online), uma turma encerrada com certificado e um curso do Louvor
  const cursoId = async (nome: string) => (await q('select id from cursos where nome = $1', [nome])).rows[0].id as string;
  const membresia = await cursoId('Curso de Membresia');
  const tAtual = (await como('Helena Prado', 'select salvar_turma(null, $1, $2) id', [membresia, JSON.stringify({ nome: 'Turma de dezembro', local: 'Salão da igreja', inicio: null, professores: [ids['Helena Prado'], ids['Renata Berger']] })])).rows[0].id;
  const aulasDemo: string[] = [];
  for (const [titulo, dias] of [['Quem somos: nossa Família-Igreja', -8], ['Salvação e batismo', -1], ['Os 5 propósitos', 6], ['Aliança de Membresia', 13]] as const) {
    aulasDemo.push((await como('Helena Prado', `select salvar_aula(null, $1, jsonb_build_object('titulo', $2::text, 'inicio', (hoje_local() + $3::int + time '19:30') at time zone 'America/Sao_Paulo')) id`, [tAtual, titulo, dias])).rows[0].id);
  }
  aulasDemo.push((await como('Helena Prado', 'select salvar_aula(null, $1, $2) id', [tAtual, JSON.stringify({ titulo: 'Nossa história (vídeo)', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', descricao: 'Assista antes do próximo encontro.' })])).rows[0].id);
  for (const nome of ['Carlos Martello', 'Larissa Melo', 'Otávio Ramos']) {
    if (!ids[nome]) continue;
    await como(nome, 'select inscrever_turma($1)', [tAtual]);
  }
  await como('Carlos Martello', 'select assisti_aula($1)', [aulasDemo[4]]);
  for (const a of aulasDemo.slice(0, 2)) await como('Helena Prado', 'select marcar_presenca($1, $2, true)', [a, ids['Carlos Martello']]);
  // Questionários do Curso de Membresia (valem para todas as turmas) e algumas respostas
  await q('update cursos set nota_minima = 70 where id = $1', [membresia]);
  const qRevisao = (await como('Helena Prado', 'select salvar_questionario(null, $1, $2) id', [membresia, JSON.stringify({
    titulo: 'Revisão: quem somos', instrucoes: 'Responda com base na 1ª aula. Você tem 3 tentativas.', apos_aula: 1,
    questoes: [
      { tipo: 'escolha', enunciado: 'Como a ICB Caçador se define?', opcoes: ['Uma empresa de eventos', 'Uma família para fazer parte', 'Um clube de amigos'], correta: 1, pontos: 2 },
      { tipo: 'escolha', enunciado: 'Os Grupos da Casa são o lugar da comunhão no dia a dia.', opcoes: ['Verdadeiro', 'Falso'], correta: 0 },
      { tipo: 'escolha', enunciado: 'Quantos são os propósitos da igreja?', opcoes: ['Três', 'Cinco', 'Sete'], correta: 1 },
    ] })])).rows[0].id;
  const qFinal = (await como('Helena Prado', 'select salvar_questionario(null, $1, $2) id', [membresia, JSON.stringify({
    titulo: 'Salvação e batismo', apos_aula: 2,
    questoes: [
      { tipo: 'escolha', enunciado: 'O batismo é o que nos salva.', opcoes: ['Verdadeiro', 'Falso'], correta: 1, pontos: 2 },
      { tipo: 'aberta', enunciado: 'Com suas palavras: por que você quer ser batizado(a) ou o que o seu batismo significou?', pontos: 3 },
    ] })])).rows[0].id;
  await como('Helena Prado', 'select salvar_questionario(null, $1, $2)', [membresia, JSON.stringify({
    titulo: 'Aliança de Membresia', apos_aula: 4,
    questoes: [{ tipo: 'aberta', enunciado: 'Qual compromisso da Aliança mais fala com você hoje? Por quê?', pontos: 2 }] })]);
  const perguntas = async (qid: string) => (await q('select id from questoes where questionario_id = $1 order by ordem', [qid])).rows.map((r) => r.id as string);
  const [r1, r2, r3] = await perguntas(qRevisao);
  await como('Carlos Martello', 'select enviar_respostas($1, $2, $3)', [qRevisao, tAtual, JSON.stringify({ [r1]: 1, [r2]: 0, [r3]: 0 })]);
  if (ids['Larissa Melo']) {
    await como('Larissa Melo', 'select enviar_respostas($1, $2, $3)', [qRevisao, tAtual, JSON.stringify({ [r1]: 1, [r2]: 0, [r3]: 1 })]);
    const [f1, f2] = await perguntas(qFinal);
    await como('Larissa Melo', 'select enviar_respostas($1, $2, $3)', [qFinal, tAtual, JSON.stringify({ [f1]: 1, [f2]: 'Quero declarar publicamente que entreguei minha vida a Jesus e agora caminho com Ele e com esta família.' })]);
  }
  const tVelha = (await como('Helena Prado', 'select salvar_turma(null, $1, $2) id', [membresia, JSON.stringify({ nome: 'Turma de outubro', local: 'Salão da igreja', professores: [ids['Helena Prado']] })])).rows[0].id;
  const aulaVelha = (await como('Helena Prado', `select salvar_aula(null, $1, jsonb_build_object('titulo', 'Encontro único', 'inicio', now() - interval '50 days')) id`, [tVelha])).rows[0].id;
  await como('Helena Prado', 'select matricular($1, $2)', [tVelha, ids['Sofia Ramos']]);
  await como('Helena Prado', 'select marcar_presenca($1, $2, true)', [aulaVelha, ids['Sofia Ramos']]);
  await como('Helena Prado', 'select encerrar_turma($1)', [tVelha]);
  await q(`update turmas set encerrada_em = now() - interval '45 days' where id = $1`, [tVelha]);
  await q(`update matriculas set concluida_em = now() - interval '45 days', certificado = 'ICBCA-DEMO1' where turma_id = $1`, [tVelha]);
  const teoria = (await como('Gabriel Rech', `select salvar_curso(null, jsonb_build_object('nome', 'Teoria musical para o louvor', 'descricao', 'Escalas, acordes e ritmo para quem serve no Louvor.', 'proposito', 'adoracao', 'ministerio_id', (select id from grupos where nome = 'Louvor'))) id`)).rows[0].id;
  await como('Gabriel Rech', 'select salvar_turma(null, $1, $2)', [teoria, JSON.stringify({ nome: 'Turma 1', local: 'Sala do Louvor', vagas: 12, professores: [ids['Gabriel Rech']] })]);

  // Projeto Caminho: curso para os filhos (12 a 17), que os pais matriculam pelo app
  const caminho = (await como('eu', 'select salvar_curso(null, $1) id', [JSON.stringify({ nome: 'Projeto Caminho', proposito: 'discipulado', para_filhos: true, idade_minima: 12, idade_maxima: 17,
    descricao: 'Mude a rota. Mude a história. Um tempo para adolescentes de 12 a 17 anos conversarem sobre a vida e caminharem juntos, aos sábados, das 17h30 às 19h.' })])).rows[0].id;
  const tCaminho = (await como('eu', 'select salvar_turma(null, $1, $2) id', [caminho, JSON.stringify({ nome: 'Turma 2027', inicio: '2027-04-24', local: 'Combinado com as famílias', vagas: 15, professores: [ids['Gabriel Rech']] })])).rows[0].id;
  for (const [i, titulo] of ['Quem sou eu?', 'Minhas escolhas', 'Amizades que ajudam'].entries()) {
    await como('Gabriel Rech', `select salvar_aula(null, $1, jsonb_build_object('titulo', $2::text, 'inicio', ('2027-04-24'::date + $3::int + time '17:30') at time zone 'America/Sao_Paulo'))`, [tCaminho, titulo, i * 14]);
  }

  // Devocional: a Renata escreve junto com a Helena; devocionais de 4 dias atrás até depois de amanhã
  await como('Helena Prado', 'select autorizar_autor_devocional($1)', [ids['Renata Berger']]);
  const devocionaisDemo: [number, string, string, string, string, string, string, string | null][] = [
    [-3, 'Helena Prado', 'Deus não desiste de você', 'Fp 1.6', 'Estou convencido de que aquele que começou boa obra em vocês, vai completá-la até o dia de Cristo Jesus.',
      'Às vezes olhamos para nós mesmos e só vemos o que falta. Mas Deus olha e vê o que Ele já começou.\n\nEle é fiel para terminar a obra. Leia também Rm 8.28.', 'O que Deus já começou em você e você esqueceu de agradecer?', null],
    [-1, 'Renata Berger', 'Descanso de verdade', 'Mt 11.28', 'Venham a mim, todos os que estão cansados e sobrecarregados, e eu darei descanso a vocês.',
      'Jesus não oferece uma fórmula, oferece a si mesmo. O descanso que Ele dá não é fuga, é companhia.\n\nHoje, antes de correr, pare cinco minutos e entregue a Ele o que pesa.', 'O que você precisa entregar a Jesus hoje?', 'Senhor, eu te entrego o que me cansa. Ensina-me a descansar em ti.'],
    [0, 'Helena Prado', 'O Senhor é o meu pastor', 'Sl 23.1-3', 'O Senhor é o meu pastor; de nada terei falta. Em verdes pastagens me faz repousar e conduz-me a águas tranquilas; restaura-me o vigor.',
      'Ovelha não vive de esforço, vive de confiança. Ela segue a voz do pastor e encontra o que precisa no caminho.\n\nDavi escreveu este salmo depois de muitas lutas. Ele sabia que a falta não estava nas circunstâncias, mas em quem o conduzia. Leia o salmo inteiro em Sl 23 e veja como o pastor cuida até no vale (v. 4).\n\nHoje, em vez de perguntar "o que me falta?", pergunte "quem me conduz?".', 'Em que área da sua vida você ainda está tentando ser o próprio pastor?', 'Senhor, tu és o meu pastor. Conduz os meus passos hoje e me ensina a confiar na tua voz. Amém.'],
    [1, 'Renata Berger', 'Luz para o caminho', 'Sl 119.105', 'A tua palavra é lâmpada que ilumina os meus passos e luz que clareia o meu caminho.', 'Deus raramente mostra o caminho inteiro. Ele ilumina o próximo passo.', 'Qual é o próximo passo que Deus já te mostrou?', null],
    [2, 'Helena Prado', 'Fé que age', 'Tg 2.17', 'Assim também a fé, por si só, se não for acompanhada de obras, está morta.', 'Fé verdadeira tem endereço, tem nome e tem gesto.', 'A quem você pode servir esta semana?', null],
  ];
  const devIds: string[] = [];
  for (const [d, autor, titulo, ref, verso, texto, pergunta, oracao] of devocionaisDemo) {
    devIds.push((await como(autor, `select salvar_devocional(null, jsonb_build_object('data', (hoje_local() + $1::int)::text, 'titulo', $2::text, 'versiculo_ref', $3::text,
      'versiculo_texto', $4::text, 'texto', $5::text, 'pergunta', $6::text, 'oracao', $7::text)) id`, [d, titulo, ref, verso, texto, pergunta, oracao])).rows[0].id);
  }
  await como('eu', 'select salvar_reflexao($1, $2)', [devIds[1], 'Tenho corrido demais. Quero começar o dia com Ele antes do celular.']);
  await como('Larissa Melo', 'select salvar_reflexao($1, $2)', [devIds[0], 'Deus começou algo em mim no Raízes e eu sei que vai terminar.']);
  // Plano de leitura da igreja: as leituras do plano 2027 (vêm da migração), como se tivesse começado há 17 dias
  const diasPlano = (await q(`select d.leitura from plano_dias d join planos_leitura p on p.id = d.plano_id where p.ativo order by d.dia`)).rows.map((r) => (r as { leitura: string }).leitura);
  const descPlano = (await q('select descricao from planos_leitura where ativo')).rows[0].descricao;
  await como('eu', 'select salvar_plano_leitura($1)', [JSON.stringify({ nome: 'Plano de Leitura Bíblica 2027', descricao: descPlano,
    inicio: (await q(`select (hoje_local() - 17)::text d`)).rows[0].d, dias: diasPlano })]);
  for (const n of ['Carlos Martello', 'Larissa Melo', 'Camila Lima']) await como(n, 'select participar_plano_leitura()');
  const leitura = (d: number) => !diasPlano[d - 1].startsWith('Dia livre');
  for (let d = 1; d <= 17; d++) if (leitura(d) && d !== 10) await como('eu', 'select marcar_leitura($1)', [d]);
  for (const d of [15, 16, 17, 18]) if (leitura(d)) await como('Carlos Martello', 'select marcar_leitura($1)', [d]);
  // Anotação na mensagem de domingo
  await como('eu', `select salvar_anotacao_ministracao((select id from ministracoes where data_culto = ${domingo} - 7), $1)`,
    ['Provações produzem perseverança (Tg 1.3).\nPedir sabedoria sem duvidar.\n\nDecisão: orar pela minha família toda manhã.']);

  // Lembretes de cultura: datas fictícias e os lembretes das duas últimas semanas
  await como('eu', `select salvar_lembretes_cultura($1::jsonb)`, [JSON.stringify({
    ativo: true, publico: 'todos', aniversario_igreja: '2010-03-14',
    datas: [{ data: (await q(`select (hoje_local() + 40)::text d`)).rows[0].d, titulo: 'Começa a campanha Alcançar' }],
  })]);
  await q(`select agendar_lembretes_cultura(hoje_local() - k) from generate_series(1, 14) k`);
  await q(`update notificacoes set enviados = 18 where origem like 'cultura_%' and criada_para < now()`);

  // Kids: mais crianças, alergia da Alice, um culto aberto agora com a sala montada e a frequência dos últimos domingos
  const heitor = (await q(`insert into pessoas (nome, nascimento, sexo, crianca, cadastro_concluido_em)
    values ('Heitor Costa', make_date(2019, extract(month from current_date)::int, 18), 'masculino', true, now()) returning id`)).rows[0].id;
  await q(`insert into familia_membros (familia_id, pessoa_id, papel) values ($1, $2, 'filho')`, [fc, heitor]);
  const alice = (await q(`select id from pessoas where nome = 'Alice Lima'`)).rows[0].id;
  const davi = (await q(`select id from pessoas where nome = 'Davi Lima'`)).rows[0].id;
  await q(`insert into consentimentos (pessoa_id, tipo, aceito, meio, registrado_por) values ($1, 'saude', true, 'responsavel', $2)`, [alice, ids['Camila Lima']]);
  await q(`insert into pessoa_saude (pessoa_id, alergias, medicacoes, emergencia_nome, emergencia_telefone)
    values ($1, 'Amendoim e castanhas', 'Antialérgico na bolsa (só com a mãe)', 'Camila Lima', '(49) 98802-1074')`, [alice]);
  const cultoKids = (await q(`insert into eventos (titulo, tipo, proposito, inicio, fim, criado_por)
    values ('Culto especial (demonstração do Kids)', 'culto', 'adoracao', now() - interval '20 minutes', now() + interval '100 minutes', $1) returning id`,
    [ids['Helena Prado']])).rows[0].id;
  await q(`insert into kids_eventos_abertos (evento_id, aberto_por) values ($1, $2)`, [cultoKids, ids['Camila Lima']]);
  for (const [funcao, nome] of [['Professor(a)', 'Camila Lima'], ['Auxiliar', 'Josiane Kurtz']]) {
    await q(`insert into escalas (funcao_id, evento_id, data, pessoa_id, publicada, status)
      select f.id, $2, hoje_local(), $3, true, 'confirmado' from escala_funcoes f where f.grupo_id = $4 and f.nome = $1`,
      [funcao, cultoKids, ids[nome], min['Kids']]);
  }
  await q(`insert into kids_presencas (evento_id, crianca_id, sala_id, origem, entrada_em, entrada_por)
    select $1, c, (select id from kids_salas limit 1), 'equipe', now() - interval '15 minutes', $2 from unnest($3::uuid[]) c`,
    [cultoKids, ids['Josiane Kurtz'], [alice, heitor]]);
  const domingosKids = (await q(`select id from eventos where tipo = 'culto' and extract(dow from inicio at time zone 'America/Sao_Paulo') = 0
    and inicio < now() and id <> $1 order by inicio desc limit 3`, [cultoKids])).rows.map((r: { id: string }) => r.id);
  for (const [i, ev] of domingosKids.entries()) {
    await q(`insert into kids_presencas (evento_id, crianca_id, sala_id, origem, entrada_em)
      select $1, c, (select id from kids_salas limit 1), 'equipe', (select inicio from eventos where id = $1) from unnest($2::uuid[]) c`,
      [ev, i === 1 ? [alice, davi] : [alice, davi, heitor]]);
  }

  // Aulas do Kids: a de hoje (culto de demonstração), a do último domingo e a do próximo
  await q(`insert into kids_aulas (data, titulo, referencia, objetivo, roteiro, pergunta, links, criado_por) values
    (hoje_local(), 'Davi e Golias', '1Sm 17.45', 'Entender que Deus é maior do que qualquer medo.',
     $1, 'Qual é o "gigante" que te dá medo? Vamos orar juntos por isso?',
     '[{"titulo": "Vídeo da história", "url": "https://www.youtube.com/watch?v=exemplo"}]', $2),
    ((select (inicio at time zone 'America/Sao_Paulo')::date from eventos where id = $3), 'A arca de Noé', 'Gn 6.13-22',
     'Obedecer a Deus mesmo quando ninguém entende.', 'História com fantoches e montagem da arca de papel.',
     'O que Noé fez quando Deus pediu algo difícil?', '[]', $2),
    (hoje_local() + 1 + (6 - extract(dow from hoje_local())::int) % 7, 'Jesus acalma a tempestade', 'Mc 4.35-41',
     'Confiar em Jesus nas horas difíceis.', '', 'Quando você sentiu medo e lembrou de Jesus?', '[]', $2)`,
    ['Abertura: música "Meu Deus é tão grande".\n\nHistória: contar com as pedrinhas na mão (1Sm 17.40-50).\n\nAtividade: cada criança desenha o seu "gigante" e escreve "Deus é maior".\n\nOração em duplas.',
     ids['Camila Lima'], domingosKids[0]]);

  // Minhas metas (de quem entra no demo)
  const anoMetas = (await como('eu', 'select minhas_metas() m')).rows[0].m.ano;
  const metasDemo: [Record<string, unknown>, number, number, string[]][] = [
    [{ pilar: 'deus', titulo: 'Ler a Bíblia inteira com a igreja', porque: 'Quero conhecer a Deus pela Palavra, todos os dias.', versiculo: 'Sl 119:105', resultado: 'Terminar o plano de leitura em dezembro',
      medida: 'passos', prazo: `${anoMetas}-12-31`, passos: ['Participar do plano de leitura no app', 'Escolher um horário fixo', 'Fechar março em dia', 'Fechar junho em dia', 'Fechar setembro em dia', 'Terminar o plano'] },
      2, 0, ['Escolhi ler logo cedo, antes do café.', 'Primeira semana completa!']],
    [{ pilar: 'familia', titulo: 'Fazer culto no lar toda semana', porque: 'Quero que a nossa casa sirva ao Senhor.', versiculo: 'Js 24:15', resultado: '40 cultos no lar durante o ano',
      medida: 'quantidade', alvo: 40, unidade: 'cultos', prazo: `${anoMetas}-12-31`, passos: ['Combinar o dia com a família', 'Preparar os 4 primeiros', 'Avaliar juntos em junho'] }, 1, 3, []],
  ];
  for (const [dados, feitos, progresso, comentarios] of metasDemo) {
    const id = (await como('eu', 'select salvar_meta(null, $1) id', [JSON.stringify({ ano: anoMetas, ...dados, passos: (dados.passos as string[]).map((titulo) => ({ titulo })) })])).rows[0].id;
    const passos = (await como('eu', 'select minha_meta($1) m', [id])).rows[0].m.passos as { id: string }[];
    for (const x of passos.slice(0, feitos)) await como('eu', 'select marcar_passo_meta($1)', [x.id]);
    if (progresso) await como('eu', 'select registrar_progresso_meta($1, $2)', [id, progresso]);
    for (const c of comentarios) await como('eu', 'select comentar_meta($1, $2)', [id, c]);
  }
  // Compartilhar: com a discipuladora de quem entra e, do outro lado, uma meta que o Gabriel compartilhou
  const criarMeta = async (n: string, dados: Record<string, unknown>) => (await como(n, 'select salvar_meta(null, $1) id',
    [JSON.stringify({ ano: anoMetas, medida: 'percentual', passos: [], ...dados })])).rows[0].id as string;
  await como('Helena Prado', 'select definir_discipulador($1, $2)', [eu, ids['Helena Prado']]);
  const daFamilia = (await como('eu', 'select minhas_metas($1) m', [anoMetas])).rows[0].m.metas.find((x: { pilar: string }) => x.pilar === 'familia').id;
  await como('eu', 'select compartilhar_meta($1)', [daFamilia]);
  await como('Helena Prado', 'select conversar_meta($1, $2)', [daFamilia, 'Que alegria! Estou orando pela sua casa. Qual dia vocês escolheram?']);
  const doGabriel = await criarMeta('Gabriel Rech', { pilar: 'ministerio', titulo: 'Formar dois novos músicos', porque: 'Quero multiplicar o que recebi.', versiculo: '2Tm 2:2',
    resultado: 'Dois músicos servindo no louvor', medida: 'passos', prazo: `${anoMetas}-11-30`, passos: [{ titulo: 'Convidar os dois' }, { titulo: 'Ensaiar juntos por 3 meses' }, { titulo: 'Tocar em um culto' }] });
  await como('Gabriel Rech', 'select compartilhar_meta($1)', [doGabriel]);
  await como('Gabriel Rech', 'select conversar_meta($1, $2)', [doGabriel, 'Já pensei em dois nomes. Me ajuda a orar?']);
  for (const [n, pilar, titulo, pct] of [['Camila Lima', 'pessoal', 'Concluir um curso', 20], ['Rafael Lima', 'familia', 'Um tempo só nosso todo mês', 10], ['Larissa Melo', 'deus', 'Orar todos os dias', 30],
    ['Olga Ferraz', 'pessoal', 'Caminhar 3 vezes por semana', 0]] as const) {
    const id = await criarMeta(n, { pilar, titulo });
    if (pct) await como(n, 'select registrar_progresso_meta($1, $2)', [id, pct]);
  }
  // Metas deste ano, para a revisão de dezembro aparecer (só no demo)
  const anoHoje = (await q(`select extract(year from hoje_local())::int a`)).rows[0].a;
  if (anoHoje !== anoMetas) {
    const antiga = await criarMeta('eu', { ano: anoHoje, pilar: 'pessoal', titulo: 'Caminhar 3 vezes por semana' });
    await como('eu', 'select registrar_progresso_meta($1, 80)', [antiga]);
  }

  // Aconselhamento: a agenda de dois pastores e pedidos em cada situação
  const segundas = [{ dia: 1, hora: '19:30' }, { dia: 1, hora: '20:30' }];
  await como('eu', 'select salvar_agenda_aconselhamento($1)', [JSON.stringify({ ativo: true, semana: segundas })]);
  await como('Helena Prado', 'select salvar_agenda_aconselhamento($1)', [JSON.stringify({ ativo: true, semana: [...segundas, { dia: 3, hora: '15:00' }] })]);
  const helena = ids['Helena Prado'];
  const pedirConversa = async (quem: string, com: string[], n: number, motivo: string) => {
    const vagas = (await como(quem, 'select to_jsonb(horarios_aconselhamento($1)) h', [com])).rows[0].h as string[];
    const id = (await como(quem, 'select pedir_aconselhamento(null, $1) id', [JSON.stringify({ conselheiros: com, inicio: vagas[n], motivo })])).rows[0].id as string;
    return { id, inicio: vagas[n] };
  };
  await pedirConversa('Diego Costa', [eu], 1, 'Decisões no trabalho');
  await pedirConversa('Camila Lima', [eu, helena], 2, 'Conversa de casal');
  const daBruna = await pedirConversa('Bruna Costa', [eu], 0, 'Vida com Deus');
  await como('eu', 'select responder_aconselhamento($1, true, $2, $3)', [daBruna.id, daBruna.inicio, 'Combinado! Pode entrar pela porta lateral.']);
  const daLarissa = await pedirConversa('Larissa Melo', [helena], 0, 'Família');
  await como('Helena Prado', 'select responder_aconselhamento($1, false, $2, $3)', [daLarissa.id, daLarissa.inicio, 'Nesse dia vou estar viajando. Pode ser na semana seguinte?']);

  // Planejamento de eventos: um encerrado (com avaliação), um em andamento, um com a data mudada e um rascunho
  const areasDemo: Record<string, string> = { Pastores: 'Helena Prado', Louvor: 'Gabriel Rech', Mídia: 'Pedro Antunes', Recepção: 'Renata Berger', Raízes: 'Irene Bastos', Kids: 'Camila Lima', Tesouraria: 'Marta Willer' };
  const ajustes = (await como('eu', 'select ajustes_planejamento() a')).rows[0].a;
  await como('eu', 'select salvar_areas_planejamento($1)', [JSON.stringify(ajustes.areas.map((a: { nome: string }) => ({ nome: a.nome, pessoa_id: areasDemo[a.nome] ? ids[areasDemo[a.nome]] : null,
    pessoa_nome: a.nome === 'Estrutura' ? 'Seu Antônio' : null })))]);
  const planejar = async (titulo: string, modelo: string, dias: number, hora: string, fim: string, quem: string, tipo = 'evento') => {
    const ev = (await q(`insert into eventos (titulo, tipo, proposito, inicio, fim, local, responsavel_id, criado_por, avisar)
      values ($1, $2, 'comunhao', instante_local(hoje_local() + $3::int, $4::time), instante_local(hoje_local() + $3::int, $5::time), 'ICB Caçador · Rua Coronel Vidal Ramos, 386', $6, $6, false) returning id`,
      [titulo, tipo, Math.max(dias, 1), hora, fim, quem === 'eu' ? eu : ids[quem]])).rows[0].id as string;
    const m = ajustes.modelos.find((x: { nome: string }) => x.nome === modelo).id;
    const pr = (await como(quem, 'select preparar_planejamento($1, $2) r', [ev, m])).rows[0].r.tarefas as { passou: boolean; area: string; responsavel: { id: string } | null; responsavel_nome: string | null }[];
    const dono = quem === 'eu' ? eu : ids[quem];
    const plano = (await como(quem, 'select criar_planejamento($1, $2, $3, $4) id', [ev, m, dono, JSON.stringify(pr.filter((t) => dias < 2 || !t.passou)
      .map((t) => ({ ...t, responsavel_id: t.area === 'Responsável do evento' ? dono : t.responsavel?.id })))])).rows[0].id as string;
    return { ev, plano };
  };
  const passado = await planejar('Culto da Amizade de outubro', 'Culto da Amizade', 1, '09:30', '11:30', 'eu', 'culto');
  await q(`update planejamento_tarefas set feita_em = now() - interval '60 days', feita_por = coalesce(responsavel_id, $2), prazo = prazo - 70 where planejamento_id = $1`, [passado.plano, eu]);
  await q(`update eventos set inicio = inicio - interval '70 days', fim = fim - interval '70 days' where id = $1`, [passado.ev]);
  await q(`update planejamentos set data_base = data_base - 70, avisado_em = now() - interval '100 days' where id = $1`, [passado.plano]);
  await como('eu', 'select encerrar_planejamento($1, true, $2, $3)', [passado.plano, 'O café antes do culto: todos ficaram para conversar.', 'Testar o som na véspera e imprimir mais cartões.']);

  const amizade = await planejar('Culto da Amizade', 'Culto da Amizade', 22, '09:30', '11:30', 'eu', 'culto');
  await como('eu', 'select avisar_equipe_planejamento($1)', [amizade.plano]);
  const tarefaDemo = async (plano: string, titulo: string) => (await q('select id from planejamento_tarefas where planejamento_id = $1 and titulo = $2', [plano, titulo])).rows[0].id as string;
  await como('eu', 'select salvar_tarefa_planejamento($1, null, $2)', [amizade.plano, JSON.stringify({ titulo: 'Enviar o convite para os Grupos da Casa', area: 'Grupos da Casa', prazo: (await q(`select (hoje_local() - 1)::text d`)).rows[0].d, responsavel_id: eu, detalhe: 'O texto e a arte estão no Drive.' })]);
  await como('eu', 'select salvar_tarefa_planejamento($1, null, $2)', [amizade.plano, JSON.stringify({ titulo: 'Fazer a arte e o convite', area: 'Mídia', prazo: (await q(`select (hoje_local() + 2)::text d`)).rows[0].d, responsavel_id: ids['Pedro Antunes'] })]);
  await como('Pedro Antunes', 'select concluir_tarefa_planejamento($1, true)', [await tarefaDemo(amizade.plano, 'Fazer a arte e o convite')]);
  await como('Renata Berger', 'select responder_tarefa_planejamento($1, true)', [await tarefaDemo(amizade.plano, 'Definir a recepção e a lista de compras')]);
  await como('Renata Berger', 'select responder_tarefa_planejamento($1, false, $2)', [await tarefaDemo(amizade.plano, 'Fazer as compras'), 'Trabalho nesse dia. A Irene pode?']);
  await como('eu', 'select salvar_programa_planejamento($1, $2)', [amizade.plano, JSON.stringify([{ hora: '08:00', titulo: 'Montar a mesa e ligar o som', quem: 'Seu Antônio' }, { hora: '08:45', titulo: 'Oração da equipe', quem: 'Helena' },
    { hora: '09:00', titulo: 'Receber e entregar o cartão', quem: 'Renata e Irene' }, { hora: '09:30', titulo: 'Culto' }, { hora: '11:15', titulo: 'Café com os visitantes', quem: 'Todos' }])]);
  await q(`update planejamento_itens set quantidade = '2 pacotes', pronto = nome = 'Chá', quem = case when nome = 'Chá' then 'Renata' end where planejamento_id = $1 and nome in ('Café', 'Chá')`, [amizade.plano]);

  const cafe = await planejar('Café dos visitantes', 'Café dos visitantes', 16, '19:30', '21:00', 'Helena Prado');
  await q(`update planejamento_tarefas set responsavel_id = $2, responsavel_nome = null where planejamento_id = $1 and area = 'Recepção'`, [cafe.plano, eu]);
  await como('Helena Prado', 'select avisar_equipe_planejamento($1)', [cafe.plano]);
  const mutirao = await planejar('Mutirão de limpeza e reformas', 'Mutirão', 35, '08:00', '14:00', 'eu');
  await como('eu', 'select avisar_equipe_planejamento($1)', [mutirao.plano]);
  await q(`update eventos set inicio = inicio + interval '7 days', fim = fim + interval '7 days' where id = $1`, [mutirao.ev]);
  await planejar('Encontro de mulheres', 'Encontro de mulheres ou de homens', 75, '17:00', '20:00', 'eu');
  await q(`insert into eventos (titulo, proposito, inicio, fim, local, criado_por, avisar) values ('Batismo', 'discipulado', instante_local(hoje_local() + 40, '17:00'), instante_local(hoje_local() + 40, '18:30'), 'A definir', $1, false)`, [eu]);

  // No demo nada é enviado de verdade
  await q(`update notificacoes set status = 'enviada', enviada_em = now() where origem like 'cultura_%' and criada_para < now()`);
  await q(`update notificacoes set status = 'enviada', enviada_em = now() where origem in ('oracao', 'oracao_pedido', 'mural', 'mural_grupo', 'chat', 'evento', 'evento_cancelado', 'escala', 'escala_troca', 'discipulado', 'raizes', 'raizes_gc', 'trilho', 'trilho_pedido', 'trilho_apto', 'curso', 'devocional_autor', 'metas_partilha', 'aconselhamento', 'aconselhamento_pendente', 'planejamento')`);

  // Pedido de exclusão aguardando o ADM (com textos em várias partes do app, para conferir a exclusão)
  await q(`insert into pedidos_oracao (pessoa_id, texto, visibilidade) values ($1, 'Pelo meu novo emprego.', 'igreja')`, [ids['Otávio Ramos']]);
  await q(`insert into posts (autor_id, texto) values ($1, 'Que culto abençoado hoje!')`, [ids['Otávio Ramos']]);
  await q(`insert into devocional_reflexoes (pessoa_id, devocional_id, texto) select $1, id, 'Quero confiar mais em Deus.' from devocionais order by data limit 1`, [ids['Otávio Ramos']]);
  await q(`select set_config('icb.sistema', '1', false)`);
  await q(`update pessoas set exclusao_solicitada_em = now() - interval '2 days' where id = $1`, [ids['Otávio Ramos']]);
  await q(`select set_config('icb.sistema', '', false)`);

  // Painéis: espalha os cadastros e as entradas como membro pelos últimos 12 meses
  // (no demo todo mundo nasceu agora). O gatilho não deixa mudar membro_desde à mão.
  await q(`alter table pessoas disable trigger pessoas_membro_desde`);
  await q(`select set_config('icb.sistema', '1', false)`);
  await q(`with x as (select id, row_number() over (order by nome) n from pessoas where not crianca)
    update pessoas p set criado_em = now() - make_interval(days => (x.n * 37 % 360)::int),
      membro_desde = case when p.papel <> 'visitante' then (now() - make_interval(days => (x.n * 37 % 360)::int))::date + (x.n % 50)::int end
    from x where x.id = p.id`);
  await q(`update pessoas set membro_desde = hoje_local() where membro_desde > hoje_local()`);
  await q(`select set_config('icb.sistema', '', false)`);
  await q(`alter table pessoas enable trigger pessoas_membro_desde`);
}
