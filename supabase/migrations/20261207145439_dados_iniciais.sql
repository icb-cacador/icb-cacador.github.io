-- =====================================================================
-- ICB Caçador — Fase 0: carga inicial (configurações, permissões, cultura)
-- Tudo aqui pode ser alterado depois pelo app (ADM/Pastor).
-- Fonte dos textos da cultura: ICB-001 "A Cultura da ICB Caçador" (rev. 0, 08/09/2025).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Configurações
-- ---------------------------------------------------------------------
insert into public.configuracoes (chave, valor, descricao, publico) values
  ('adm_inicial_email', '"adm.inicial@icbcacador.com.br"',
   'E-mail que vira ADM automaticamente no primeiro login com Google.', false),
  ('igreja_nome', '"ICB Caçador"', 'Nome da igreja.', true),
  ('igreja_cidade', '"Caçador"', 'Cidade da igreja.', true),
  ('metas_2026', '{"gcs_saudaveis": 50, "novos_lideres": 42, "membros_ativos": 500}',
   'Metas usadas nos painéis.', true),
  ('valor_semana_inicio', '"2026-01-04"',
   'Domingo de referência para o rodízio do "Valor da semana".', true);

-- ---------------------------------------------------------------------
-- Permissões (editáveis pelo ADM)
-- ---------------------------------------------------------------------
insert into public.permissoes (recurso, acao, papeis, funcoes_permitidas, descricao) values
  ('pessoas', 'ver_todas',     '{pastor,adm}', '{}', 'Ver o cadastro de todas as pessoas'),
  ('pessoas', 'editar_todas',  '{adm}',        '{}', 'Editar o cadastro de qualquer pessoa'),
  ('pessoas', 'alterar_papel', '{adm}',        '{}', 'Mudar o papel global (Visitante, Membro, Líder, Pastor, ADM)'),
  ('grupos',  'gerir',         '{pastor,adm}', '{}', 'Criar e editar grupos, redes e ministérios'),
  ('funcoes', 'gerir',         '{pastor,adm}', '{}', 'Atribuir funções (líder de GC, discipulador, tesoureiro…)'),
  ('configuracoes', 'editar',  '{adm}',        '{}', 'Alterar configurações gerais'),
  ('cultura', 'editar',        '{pastor,adm}', '{}', 'Editar os textos de Nossa Cultura'),
  ('auditoria', 'ver',         '{adm}',        '{}', 'Ver o registro de auditoria');

-- ---------------------------------------------------------------------
-- Uma "igreja" raiz para a hierarquia de grupos
-- ---------------------------------------------------------------------
insert into public.grupos (tipo, nome, publico) values ('igreja', 'ICB Caçador', true);

-- ---------------------------------------------------------------------
-- Nossa Cultura
-- ---------------------------------------------------------------------
insert into public.cultura_conteudos (tipo, ordem, titulo, texto, referencia) values
  ('visao', 1, 'Visão', 'Alcançar todas as pessoas para Jesus.', null),
  ('missao', 1, 'Missão', 'Transformar pessoas comuns em incríveis discípulos de Jesus.', null),
  ('declaracao', 1, 'Declaração de propósitos',
   'Alcançar pessoas não cristãs para Cristo, conectá-las com a Sua Família, para crescer espiritualmente, serem equipadas para seu ministério na igreja e missão pessoal no mundo, para honrar a Deus com suas vidas.',
   null),
  ('texto', 1, 'Cultura dos Céus',
   'A nossa cidadania, porém, está nos céus, de onde esperamos ansiosamente um Salvador, o Senhor Jesus Cristo.',
   'Fp 3.20'),
  ('texto', 2, 'Cultura igual para toda a igreja local',
   'Completem a minha alegria, tendo o mesmo modo de pensar, o mesmo amor, um só espírito e uma só atitude.',
   'Fp 2.2');

-- Os cinco propósitos
insert into public.cultura_conteudos (tipo, ordem, titulo, subtitulo, texto, referencia, proposito, cor) values
  ('proposito', 1, 'Missões', 'Proclamar a PALAVRA de Deus',
   'Evangelizar nosso campo missionário. Público: a Comunidade. Compromisso: nenhum. "Ide e fazei discípulos".',
   'Mt 28.19', 'missoes', '#E07A1F'),
  ('proposito', 2, 'Adoração', 'Celebrar a PRESENÇA de Deus',
   'Exaltar nosso Mestre. Público: a Multidão, que vem aos cultos. Compromisso: cultos de domingo. "Amarás ao Senhor teu Deus de todo o teu coração".',
   'Mc 12.30', 'adoracao', '#8E44AD'),
  ('proposito', 3, 'Comunhão', 'Integrar a FAMÍLIA de Deus',
   'Encorajar nossos membros. Público: a Congregação. Compromisso: membresia. "Batizando-os".',
   'Mt 28.19', 'comunhao', '#1E5BD6'),
  ('proposito', 4, 'Discipulado', 'Educar o POVO de Deus',
   'Educar para a maturidade. Público: os Comprometidos. Compromisso: maturidade. "Ensinando-os a observar".',
   'Mt 28.20', 'discipulado', '#1F9D55'),
  ('proposito', 5, 'Serviço', 'Demonstrar o AMOR de Deus',
   'Equipar para o ministério. Público: o Núcleo. Compromisso: ministérios. "Amarás ao teu próximo como a ti mesmo".',
   'Mc 12.31', 'servico', '#C0392B');

-- Valores inegociáveis — ALICERCE FORTE
insert into public.cultura_conteudos (tipo, ordem, titulo, subtitulo, texto) values
  ('valor', 1, 'Acolhimento', 'A',
   'O acolhimento é um ato de aproximação. É entender que todos nós somos diferentes, mas que mesmo assim todos somos importantes e feitos para Deus. Cada um foi criado conforme a vontade dele.'),
  ('valor', 2, 'Louvor e Diversão', 'L',
   'O Louvor e Diversão fazem parte dos nossos valores. Louvar a Deus quebra a tristeza e gera um ambiente de alegria e paz. A diversão sempre deve estar presente em nossos encontros, com Jesus a alegria é garantida.'),
  ('valor', 3, 'Intimidade', 'I',
   'A intimidade é passar tempo juntos e conhecer as qualidades e defeitos de uma pessoa. Para nós é muito importante estarmos juntos e entender que podemos contar uns com os outros! Amar, conhecer e viver junto com nossa família em Cristo.'),
  ('valor', 4, 'Crescimento', 'C',
   'Buscamos sempre aumentar o número de pessoas no nosso ministério. Quando há crescimento, significa que nós estamos preocupados com as pessoas e levamos Deus para elas. Uma igreja saudável cresce em número e qualidade ao mesmo tempo.'),
  ('valor', 5, 'Encorajamento', 'E',
   'O encorajamento é um valor importantíssimo. Quando um de nossos amigos está frio, como uma pedra de gelo, querendo desistir, é nossa missão encorajar e buscar por ele! Em nossa família, temos o dever de encorajar uns aos outros, levantando os que estão caídos, fortalecendo os que estão fracos.'),
  ('valor', 6, 'Relacionamento', 'R',
   'O relacionamento é o ato de compartilhar sua vida com outras pessoas: você não nasceu para ficar sozinho como um lobo solitário. Nosso desejo é que todos da família estejam à vontade para relacionar-se uns com os outros. Devemos sempre buscar conhecer nossa família em Cristo e incluir pessoas novas, não deixando ninguém de fora. Já marcou um café essa semana com alguém da sua família em Cristo?'),
  ('valor', 7, 'Compreensão', 'C',
   'Deus nos fez com uma boca e dois ouvidos. Em nosso ministério, estamos sempre dispostos a ouvir e compreender. Não existe pergunta, medo ou dúvida sem valor.'),
  ('valor', 8, 'Evangelização', 'E',
   'Olhe para a cidade: muitas pessoas precisam saber como é maravilhoso estar com Deus. Muitos sofrem e choram. Você e todos da família são resultado de alguém que se importou com você. Nossa igreja não nasceu para olhar somente para si mesma, mas para ir até as pessoas que precisam de Jesus!'),
  ('valor', 9, 'Fidelidade', 'F',
   'A fidelidade é importante em relacionamentos. Prezamos pela verdade, transparência, sinceridade e amamos ser constantes nos compromissos que firmamos. Nossa fidelidade está ligada a Deus, à sua palavra e à nossa família em Cristo. Isso gera segurança para todos nós. Fofocas, falar mal, denegrir e excluir são atitudes que não são aceitas em nossa família; nosso objetivo é cultivar conversas edificantes e não destrutivas.'),
  ('valor', 10, 'Orientação', 'O',
   'Nosso ministério tem como valor orientar pessoas para que venham se aproximar de Deus, das bênçãos e de tudo aquilo que o Senhor tem para todos nós. Estamos aqui não somente para dar esmolas, mas para ajudar pessoas a mudarem o rumo de sua vida, ajudando-as em suas áreas de necessidade física, emocional e espiritual.'),
  ('valor', 11, 'Receptividade', 'R',
   'Ser bem recebido deixa uma marca em nosso coração. Por isso, a receptividade é muito importante para nós. Deixe o amor de Jesus encontrar as pessoas todas as vezes que você recepcionar alguém. Devemos ser agradáveis como Jesus é.'),
  ('valor', 12, 'Testemunho', 'T',
   'A maneira como agimos e nos comportamos deixa uma marca por onde passamos. Em nosso ministério, desejamos deixar a marca de Jesus. Ele é bem educado, amoroso e respeita a todos. O nosso testemunho mostra o que Deus fez em nossas vidas. Tudo que for fazer, faça bem feito e com amor, para que o testemunho seja valoroso.'),
  ('valor', 13, 'Espiritualidade', 'E',
   'A vida com Deus é onde encontramos força, sabedoria, proteção e crescimento. Todos que desejam viver uma vida completa e com sentido precisam ter um relacionamento com o Espírito Santo. Sem o Espírito Santo, nenhum dos valores acima pode ser vivido. O Espírito Santo é nosso amigo, consolador e guia, e é através dele que podemos ministrar a palavra com autoridade. Cultive todos os dias seu relacionamento com ele.');

-- Características da nossa cultura (13 frases)
-- Obs.: no app usamos sempre "Grupos da Casa" (nunca "células").
insert into public.cultura_conteudos (tipo, ordem, titulo) values
  ('caracteristica', 1,  'A excelência honra os céus e abençoa as pessoas!'),
  ('caracteristica', 2,  'Todos estamos em recuperação: um dia de cada vez.'),
  ('caracteristica', 3,  'Os Grupos da Casa devem cuidar, crescer, capacitar e comissionar.'),
  ('caracteristica', 4,  'Somos uma família para fazer parte e crescer.'),
  ('caracteristica', 5,  'Os pastores líderes são os pais espirituais de toda a família.'),
  ('caracteristica', 6,  'Somos uma igreja com propósitos.'),
  ('caracteristica', 7,  'Somos uma igreja em constante mudança e transformação.'),
  ('caracteristica', 8,  'Juntos somos melhores: ninguém faz nada grande sozinho.'),
  ('caracteristica', 9,  'A igreja não é o ponto de chegada, é o ponto de partida.'),
  ('caracteristica', 10, 'Não se apegue à função, se apegue a Jesus e à igreja.'),
  ('caracteristica', 11, 'Esteja aberto a conversas difíceis e necessárias.'),
  ('caracteristica', 12, 'O melhor está por vir! Viva com expectativa divina!'),
  ('caracteristica', 13, 'Devemos transformar pessoas comuns em incríveis discípulos de Jesus!');

-- Trilho (apresentação). As regras do Trilho (requisitos, aprovações)
-- ficam nas tabelas trilho_* da Fase 2; isto é só o texto da tela.
insert into public.cultura_conteudos (tipo, ordem, titulo, subtitulo, texto, proposito, cor) values
  ('trilho_etapa', 1, 'Conhecendo Cristo', 'Comprometidos com a Membresia',
   'Curso de Membresia · Encontro com o Amor de Deus · Aliança de Membresia', 'comunhao', '#1E5BD6'),
  ('trilho_etapa', 2, 'Crescendo em Cristo', 'Comprometidos com a Maturidade',
   'Curso de Crescimento Espiritual (CCE) · Encontro de Princípios · Aliança de Maturidade', 'discipulado', '#1F9D55'),
  ('trilho_etapa', 3, 'Servindo Cristo', 'Comprometidos com o Ministério',
   'Curso de Treinamento de Discípulos (CTD) · Reencontro com o Amor de Deus · Aliança de Ministério', 'servico', '#C0392B'),
  ('trilho_etapa', 4, 'Compartilhando Cristo', 'Comprometidos com Missões',
   'Curso de Liderança · Encontro de Santidade · Aliança de Missões', 'missoes', '#E07A1F'),
  ('trilho_etapa', 5, 'Adorar a Deus', 'Comprometidos com a Adoração',
   'No centro de tudo: celebrar a presença de Deus.', 'adoracao', '#8E44AD');

-- Prioridades
insert into public.cultura_conteudos (tipo, ordem, titulo, texto) values
  ('prioridade', 1, 'Propósitos de Deus', 'Sobre tudo e todos.'),
  ('prioridade', 2, 'Pessoas', 'Mais importantes do que coisas.'),
  ('prioridade', 3, 'Programas', 'Dirigidos por propósitos.'),
  ('prioridade', 4, 'Propriedades', 'Patrimônio com propósitos definidos.');
