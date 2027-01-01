# Changelog

## [0.38.0] — 01/01/2027 — Planejamento de eventos

- **Tarefas dos eventos** (menu Servir): escolha um evento da agenda e um dos 15 modelos da igreja; o app monta as tarefas com os prazos contados a partir da data. Criam: pastores, ADM e líderes de ministério.
- **Um responsável por tarefa,** com ajudantes. A pessoa responde "Consigo" ou "Não consigo", com recado. Quem não tem conta entra só pelo nome; menores de 18 anos só ajudam.
- **Rascunho:** ninguém é avisado até "Avisar a equipe". Cada pessoa recebe um aviso só, com todas as suas tarefas.
- **Lembretes** às 8h: 2 dias antes, no dia e uma vez se atrasar. Na segunda-feira, um resumo para quem coordena.
- **Mudou a data do evento?** O app mostra os novos prazos e pergunta antes de alterar.
- **Lista** (comprar, já temos, emprestar, doação), **programação do dia** e **avaliação,** que aparece no próximo evento igual.
- **Áreas e modelos:** pastores definem quem cuida de cada área e ajustam os modelos.
- Entra no Início, na página do evento, em "Baixar meus dados" e na exclusão do cadastro.

## [0.37.2] — 31/12/2026 — Mensagem de qualquer culto

- **Nome, dia e horário vêm da agenda:** o aviso da mensagem dizia sempre "Domingo, às 09:30", mesmo no Culto da Virada. Agora a notificação, o Início e a página da mensagem mostram o culto certo.
- **Publicar mensagem:** a lista de cultos inclui os que não são no domingo; o horário da transmissão já vem preenchido.
- **Início:** no dia do culto a mensagem vem primeiro, em qualquer dia da semana; sem mensagem na semana, o cartão mostra o próximo culto da agenda.

## [0.37.1] — 31/12/2026 — Horários no site

- **Site:** a Reunião de Oração sai da lista de horários e da descrição para os buscadores (encontro encerrado).

## [0.37.0] — 31/12/2026 — Aconselhamento

- **Pedir um horário:** qualquer adulto com conta escolhe com quem conversar (um dos pastores ou os dois juntos), o dia e o horário livre. O assunto é opcional.
- **O pastor confirma ou não,** com um recado opcional. A pessoa recebe o aviso, pode alterar o pedido ou cancelar. Mudar o horário ou a pessoa pede nova confirmação.
- **Agenda de cada pastor:** horários da semana, dias fechados e horários extras. Conversas de 50 minutos, pedidas com 24 horas a 30 dias de antecedência.
- **Lembretes** na véspera, às 18h, e duas horas antes, para os dois lados. O pastor também é lembrado do pedido sem resposta.
- **Privacidade:** só a pessoa e quem atende veem o pedido no app; a notificação não mostra o assunto nem o recado; os textos são apagados depois de 30 dias. Entra em "Baixar meus dados" e na exclusão do cadastro.
- **Política de Privacidade** atualizada (item 2); o app pede o aceite da nova versão.

## [0.36.0] — 29/12/2026 — Cursos para os filhos

- **Curso para os filhos (menores de idade):** quem cria o curso marca a opção e a faixa de idade. Pensado para o Projeto Caminho, para adolescentes de 12 a 17 anos.
- **Os pais matriculam:** em Crescer → Cursos, o responsável escolhe o filho cadastrado em Minha família, autoriza a participação e matricula. O app guarda quem autorizou e quando. Vale a idade no começo da turma.
- **Acompanhamento:** os responsáveis veem as aulas, a frequência e o certificado, recebem os avisos e podem cancelar. A equipe vê a idade e o celular dos responsáveis e faz a chamada.
- **Proteção:** as aulas desses cursos não entram na Agenda, e o local só aparece para as famílias matriculadas e a equipe. Uma família não vê os filhos das outras.
- **Baixar meus dados** inclui os cursos dos filhos. Tirar o filho da família cancela a matrícula.
- **Política de Privacidade** atualizada (item 8); o app pede o aceite da nova versão.

## [0.35.0] — 26/12/2026 — Início e menus reorganizados

- **Início mais curto e em ordem fixa:** culto, devocional, "Para você", agenda, avisos, aniversariantes, mural e cultura da semana. A mensagem de domingo vem primeiro no sábado, no domingo e sempre que houver culto ao vivo; nos outros dias fica menor, depois do devocional.
- **"Para você":** escalas, pedidos, relatórios, pagamentos, discipulado, Trilho, conversas e convites em um cartão só, uma linha por assunto. Visitantes têm "Comece por aqui".
- **Avisos resumidos** (uma linha cada); valor da semana e característica da cultura em um cartão só. O "Acesso rápido" saiu, porque repetia as abas.
- **Menu único, em grupos,** na tela Mais e na barra lateral do computador: Comunidade, Servir, Minha conta e, na gestão, Cuidado, Publicar, Cultos e finanças e Ajustes. Na barra lateral os grupos abrem e fecham. As duas listas agora saem do mesmo lugar (`src/telas/menu.ts`).
- **Mensagens de domingo** também na aba Crescer.

## [0.34.0] — 26/12/2026 — Dados pessoais (LGPD) por completo

- **Baixar meus dados** traz também o que a pessoa escreveu e registrou: reflexões, anotações da mensagem, plano de leitura, pedidos de oração, mural, mensagens enviadas, cursos, Trilho, escalas, inscrições, presenças no Grupo da Casa, cartão do visitante e preferências.
- **Exclusão do cadastro** apaga também esses textos, as fotos do mural, as anotações do discipulado sobre a pessoa, os aparelhos com notificação, os avisos que citam o nome completo dela e as cópias guardadas na auditoria. Os filhos que saem junto têm a saúde e os responsáveis apagados.
- **O que fica:** registros sem identificação (presenças, notas), o valor e o comprovante das inscrições pagas e o histórico de consentimentos. As mensagens da pessoa viram "mensagem apagada" para o outro lado da conversa.
- Um teste percorre todas as tabelas do banco e confere que nada da pessoa sobrou; tabela nova ligada a pessoas precisa ser avaliada.

## [0.33.0] — 26/12/2026 — Metas: caminhar junto e rever o ano

- **Compartilhar uma meta com o discipulador:** só a meta que a pessoa escolher. Ele vê a meta, os passos e a porcentagem, e os dois conversam por ali. O diário e as outras metas continuam privados; se o discipulador mudar, o acesso acaba.
- **Revisões de junho e dezembro:** três perguntas (o que Deus fez, o que ajustar ou aprender, gratidão). O lembrete do dia 1º desses meses chama para a revisão. Só a pessoa lê.
- **Painel pastoral:** números gerais das metas pessoais, sem nomes nem conteúdo, a partir de 5 pessoas.

## [0.32.0] — 26/12/2026 — Minhas metas

- **Minhas metas** (aba Crescer): metas pessoais do ano em quatro pilares (Vida com Deus, Família, Pessoal e Ministério), com o porquê, versículo, resultado esperado e prazo. Até 2 em andamento por pilar.
- **Passos e porcentagem:** a porcentagem vem dos passos concluídos, de uma quantidade (ex.: 40 cultos no lar) ou é informada pela pessoa.
- **Diário da meta:** comentários com data. Dá para pausar, retomar, concluir e editar.
- **Exemplos prontos** em cada pilar, para usar e adaptar.
- **Privadas:** só a própria pessoa vê. Entram em "baixar meus dados" e são apagadas com o cadastro.
- **Lembrete mensal** no dia 1º, às 8h (a partir de fevereiro), só para quem tem meta em andamento; desliga em Configurações → Notificações → Minhas metas.

## [0.31.0] — 24/12/2026 — Participar do plano de leitura

- **Participar do plano:** na página do plano, "Quero participar" inscreve a pessoa; dá para sair quando quiser, sem perder o que já leu.
- **Lembrete diário às 6h**, só para quem participa, com as leituras do dia. Chega às 6h mesmo com o silêncio padrão (até as 7h); quem escolheu outro horário de silêncio é respeitado. Quem já marcou "Li hoje" não recebe. Dia livre não tem lembrete. No primeiro dia: "Começa hoje o nosso plano de leitura".
- **Preferências:** nova opção "Plano de leitura" em Configurações → Notificações, para desligar o lembrete sem sair do plano. Se as notificações do aparelho estiverem desligadas, a página do plano oferece ativar.

## [0.30.0] — 24/12/2026 — Plano de Leitura Bíblica 2027

- **Plano da igreja cadastrado:** 365 dias a partir de 01/01/2027, três leituras por dia, a Bíblia inteira no ano. O ADM pode editar em Gestão → Plano de leitura.
- **Página do plano:** cada leitura do dia aparece numa linha, com o nome do livro por extenso, e abre na Bíblia (NVI ou NAA). "O plano inteiro" fica dividido por mês, com quantos dias já foram lidos, e qualquer dia passado pode ser marcado.
- **Antes de começar:** o Início mostra "Começa em 01/01/2027" e a página já traz as leituras do primeiro dia.
- **Correções nos links da Bíblia:** "Jó" abria João; no plano, siglas como Is, Ed, At, Ct, Ml e Et não viravam link sem versículo; trechos entre capítulos ("Jo 18:39-19:16") agora são reconhecidos e abrem no primeiro capítulo.

## [0.29.0] — 16/12/2026 — Roteiro: modelos, momento do louvor e atalho para a escala

- **Modelos de roteiro:** no editor do roteiro, "Salvar como modelo" guarda a sequência (o quê, minutos, responsável, observação e o momento do louvor) com um nome, como "Culto de Celebração" ou "Santa Ceia". Ao montar um roteiro novo, os modelos aparecem para escolher; também dá para aplicar um modelo num roteiro já montado. Salvar com o mesmo nome substitui; o × apaga. Só a liderança vê e mexe nos modelos.
- **Momento do louvor:** cada momento do roteiro tem a caixa "Momento do louvor (mostra o repertório e as cifras)". Ela já vem marcada quando o nome tem "louvor". Antes, qualquer momento ligado a uma função do Louvor (ex.: "Oração de abertura" com o Ministro(a) de louvor) mostrava as músicas. Roteiros já salvos foram ajustados: num culto que tem um momento "Louvor", só ele mostra o repertório.
- **Atalho para a escala:** na página do culto (Agenda) e no roteiro, quem lidera um ministério vê "Ajustar a escala" com um botão para a escala daquele ministério no mês do culto. Pastores veem todos os ministérios.

## [0.28.0] — 12/12/2026 — Culto ao vivo no YouTube

- **Mensagem de domingo com a live:** em Mais → Mensagem de domingo, pastores e ADM colam o **link da transmissão no YouTube** e conferem o **início** (padrão: domingo, 09:30).
- **Avisos:** com o link cadastrado, todos recebem "Daqui a 30 minutos estaremos ao vivo" e, na hora, "Estamos ao vivo!". Sem link, nenhum aviso sai. Mudar o horário reagenda; tirar o link ou apagar a mensagem cancela. Os avisos fazem parte de "Mensagem de domingo" nas preferências de notificação.
- **Vídeo no app:** a partir de 30 minutos antes, a página da mensagem abre com o vídeo embutido e o selo "Ao vivo"; depois do culto, o vídeo fica como gravação. O cartão do Início mostra "Ao vivo" e "Assistir no app".
- **Tela dividida:** o botão "Ver o esboço junto" mostra o vídeo e, ao lado, o esboço (PDF do Drive aberto dentro do app) ou as anotações pessoais. No celular em pé o vídeo fica em cima; deitado ou no computador, lado a lado. O app lembra a escolha.
- As mensagens anteriores ganham o atalho "Vídeo".

## [0.27.0] — 11/12/2026 — Fase 5, Etapa 3: painéis

- **Painel pastoral** (Mais → Painel pastoral; só pastores e ADM):
  - **Metas do ano** com barra de progresso: Grupos da Casa (50), líderes em treinamento (42, quem tem a função "líder em treinamento" num GC) e membros ativos (500). O ADM muda as metas pelo próprio painel.
  - **Membro ativo** = papel membro ou acima e participação nos últimos 60 dias: presença no GC, escala, aula ou curso, evento, encontro de discipulado, devocional ou plano de leitura, entrada de criança no Kids.
  - **Cuidado:** % dos membros em um GC e com discipulador, média de pessoas nos últimos cultos.
  - **Visitantes:** quantos em cada passo do Raízes e quantos viraram membros em 12 meses.
  - **Crescimento:** novos cadastros e novos membros mês a mês (12 meses) e decisões nos cultos.
  - **Mapa da igreja:** um círculo por bairro com quantos membros moram ali (mais escuro onde há mais gente sem GC) e os bairros com GC. Só totais, nunca endereço.
  - **Perfil dos membros:** idade, sexo e etapa do Trilho.
  - **Equilíbrio dos 5 propósitos:** eventos e turmas de cursos por propósito (3 ou 12 meses), cultos à parte.
  - **Lançamento do app:** quem entrou, cadastro completo, notificações ligadas, relatórios de GC da semana e leituras.
- **Painel do grupo** (na página do Grupo da Casa, para a liderança, a supervisão e os pastores): presença e visitantes semana a semana, relatórios pendentes, quem faltou 3 encontros seguidos, quem está sem discipulador e a multiplicação.
- Cada pessoa passa a ter a data em que virou membro (calculada pelo histórico para quem já era membro).

## [0.26.0] — não publicado — Fase 5, Etapa 2: agenda e Grupos da Casa no site

- **Agenda no site** (icbcacador.com.br/agenda): cultos da semana e os próximos eventos marcados com **"Mostrar no site"** (nova opção no formulário do evento, só para eventos da igreja toda). Os três próximos também aparecem na página inicial.
- **Inscrição pelo site** em eventos gratuitos e sem perguntas: nome completo, celular, e-mail (todos obrigatórios), quantas pessoas vão e aceite da Política de Privacidade. Proteção contra robôs, uma inscrição por celular em cada evento, conta nas vagas e avisa quem cuida do evento. Evento pago ou com perguntas: "Inscrever-se pelo app".
- Na lista de inscritos do app, quem veio do site aparece **"pelo site"**, com celular e e-mail (também na planilha). Os dados são apagados 90 dias depois do evento.
- **Grupos da Casa no site** (icbcacador.com.br/grupos-da-casa): mapa de Caçador com um círculo por bairro (nunca o endereço), lista com perfil, dia e horário, sem nome de líder. "Quero participar" pede nome, celular e bairro e cai no Raízes como "Quer um GC".
- **Sair da conta** também em Configurações (continua no fim da tela Mais).
- O e-mail pessoal do primeiro ADM saiu do código (trocado por um endereço de exemplo) e a configuração `adm_inicial_email` foi apagada do banco: o ADM continua ADM pelo papel.
- Corrigido: uma inscrição sem responsável cadastrado não podia ser cancelada por qualquer pessoa (só quem gere o evento).

## [0.25.1] — publicado em 2026-12-11 — Ajustes no site público

- **Capa no computador**: em telas largas o texto ficava espremido numa coluna estreita; agora ocupa a largura normal, e a foto mostra o abraço.
- **Horários** numa lista só, cada encontro em uma linha (dia e hora à esquerda, culto à direita).
- **Início**: o cartão "Quem somos" fala da igreja (antes mostrava a visão); a chamada do app ficou compacta e sem o logo repetido perto do rodapé.
- **Quem somos**: visão e missão lado a lado, a declaração de propósitos logo abaixo em destaque, os cinco propósitos numa linha (no celular, em lista) e os valores com a letra de cada um.
- **Contato**: mapa do Google dentro do cartão do endereço; horários e contatos ao lado.
- **Facebook** (/icbcacador) nos contatos do site; o ADM edita em Cadastro e privacidade › Site público.

## [0.25.0] — publicado em 2026-12-11 — Fase 5, Etapa 1: site público

- **icbcacador.com.br** passa a ser o site da igreja: Início (horários e endereço), Quem somos (visão, missão, propósitos, valores, história e projetos sociais), Contribua (Pix com QR Code e "copia e cola") e Contato.
- Os horários vêm dos cultos fixos da Agenda; visão, missão, propósitos e valores, de Nossa Cultura (só o que está marcado como público). Nada pessoal aparece no site.
- **ADM edita o site no app**: Pessoas › Cadastro e privacidade › Site público (endereço, mapa, e-mail, WhatsApp, Instagram, YouTube, história e projetos sociais). As mudanças aparecem no site na hora.
- Aparece bem no Google e no WhatsApp (título, descrição e foto de compartilhamento). Links antigos do app no endereço principal (icbcacador.com.br/#/…) levam para o app.
- "Quero conhecer" e "Quero participar de um grupo" abrem o cartão do visitante, que cai no Raízes.
- Conteúdo inicial: WhatsApp (49) 99196-2700, Instagram @icb.cacador, história da Igreja Casa da Bênção (do Manual da Visão) e o projeto social Mesa da Fartura.

## [0.24.1] — publicado em 2026-12-11 — Endereço próprio

- O app passa a abrir em **app.icbcacador.com.br**. O endereço antigo (icb-cacador.github.io) leva sozinho para o novo.
- **icbcacador.com.br** (e www) leva para o app até o site público ficar pronto.
- Quem já usa o app precisa **entrar de novo**, **reinstalar** o app no celular e **reativar as notificações**, porque o navegador trata o endereço novo como outro site. — publicado em 2026-12-10 — Fase 3, Etapa 4: aulas do Kids

- **Aulas do Kids** (Kids → Aula da semana → Cadastrar e ver as aulas): a liderança cadastra a aula de cada domingo com título, texto bíblico (vira link para a Bíblia), objetivo, roteiro e atividades, pergunta para conversar em casa, até 5 links e um PDF de até 10 MB.
- A equipe vê a **aula da semana** na tela do Kids e na sala do dia, e o **histórico** das aulas anteriores para não repetir tema. Quem está escalado recebe na véspera, às 18h, "Aula do Kids amanhã".
- **O que aprenderam no Kids**: os pais veem o resumo (título, texto bíblico, objetivo e a pergunta para casa) das aulas em que o filho esteve na sala. O roteiro fica só para a equipe.
- **Aviso aos pais desligado.** A liderança liga em Aulas do Kids → Aviso aos pais; ligado, os pais recebem o resumo às 17h do dia da aula e cada um pode desligar nas próprias configurações.
- **Recepção Kids** entrou como função da escala, desligada. A liderança liga em Kids → Configurar quando o check-in com código estiver em uso.

## [0.23.0] — publicado em 2026-12-10 — Fase 3, Etapa 3: Kids

- **Mais → Kids**, para a equipe do Kids, a liderança e os pais. Hoje há **uma sala, de 1 a 12 anos**; a liderança cadastra outras salas e faixas de idade quando precisar, e cada criança vai sozinha para a sala da idade.
- **Sala do dia** (equipe do Kids): no dia do culto de domingo, a equipe marca quem está na sala, procurando pelo nome. **Alergias, medicações e contato de emergência** aparecem em destaque para quem está escalado no culto e para a liderança do Kids — só das crianças presentes e só se os pais autorizaram os dados de saúde. Cada consulta fica registrada.
- **Chamar o responsável**: um toque avisa os pais no celular ("Venha até a sala do Kids") e mostra os telefones de quem pode buscar. Esse aviso a pessoa não desliga.
- **Criança visitante**: a equipe cadastra na hora (nome, nascimento, responsável com celular, alergias). Quando o responsável criar a conta, a liderança liga a criança à família dele.
- **Check-in com código — desligado por enquanto.** A liderança liga em Kids → Configurar. Ligado: os pais fazem a entrada pelo app a partir de 1 hora antes do culto e recebem um código de 4 letras; a equipe também faz a entrada na sala. A criança só sai com o código conferido e com alguém da lista de responsáveis e autorizados; os pais recebem "Lucas saiu às 11h12 com Vó Maria". Sem o código, só a liderança libera, escrevendo o motivo (fica na auditoria).
- **Aniversariantes do Kids** do mês e **crianças por culto** (para a liderança). A liderança também pode abrir o Kids em outro evento da semana.

## [0.22.1] — 2026-12-10 — Nome completo no cadastro

- **Nome completo obrigatório**: no primeiro acesso, o campo "Nome completo" vem com o nome do Google, mas agora só passa com **nome e sobrenome, sem abreviar** ("Maria S." ou só "Maria" não passam). Nome escrito todo em maiúsculas ou minúsculas é arrumado sozinho ("MARIA DOS SANTOS" → "Maria dos Santos").
- **Corrigir depois**: a própria pessoa troca em Perfil → Dados pessoais, com a mesma regra. O **ADM** corrige o nome de qualquer pessoa em Mais → Pessoas da igreja, no lápis ao lado do nome. Os pais seguem a mesma regra no nome dos filhos.
- Quem já está cadastrado não precisa fazer nada: a regra vale quando o nome é alterado. Entrar de novo com o Google não muda o nome corrigido.

## [0.22.0] — 2026-12-10 — Fase 3, Etapa 2: Louvor — repertório do culto

- **Repertório de cada culto**: em Mais → Louvor aparecem os próximos cultos. Cada um tem o repertório com as músicas em ordem, o **tom do dia** de cada uma, uma observação curta ("começa só voz e violão") e um recado para a equipe. Quem está escalado no Louvor também chega por **Minhas escalas → Repertório**.
- **Quem monta**: a liderança do Louvor, os pastores e quem está escalado como **Ministro(a) de louvor** naquele culto. A função nova entra na escala do Louvor; a liderança marca a atuação "Ministro(a)" em quem pode ministrar. Quem ministra também pode cantar ou tocar no mesmo culto (não conta como conflito na escala) e pode cadastrar uma música nova só com título, artista e tom.
- **Rascunho e publicar**: a equipe só vê depois de publicado. Ao publicar, quem está escalado no Louvor (inclui a Projeção) recebe uma notificação com a lista. Se mudar depois, sai um aviso "Repertório alterado" — um só, 10 minutos depois da última mudança.
- **Modo palco do repertório**: passa por todas as músicas em sequência, já no tom do dia, com Anterior/Próxima e "Próxima: …" no fim de cada música. Mostra a observação do dia, a anotação da equipe e a sua nota em cima da cifra.
- **Sem internet**: ao abrir um repertório publicado, uma cópia fica salva no aparelho. Sem sinal no culto, a tela e o palco abrem com essa cópia.
- **Anotações na música**: anotação da equipe (escrita pela liderança e por quem ministra; todos do Louvor veem) e **nota pessoal** (só você vê, ex.: "capo 2").
- **Roteiro do culto**: o momento do louvor mostra as músicas do repertório, com atalho para as cifras. Cultos antigos montados só pelo roteiro continuam valendo e contando no histórico.

## [0.21.1] — 2026-12-10 — Louvor: cifra copiada do celular e 2 colunas

- **Cifra copiada no celular**: o texto colado vinha com um caractere invisível no começo de cada linha (espaço de largura zero), e o app não reconhecia nenhum acorde. Agora esses caracteres são ignorados — inclusive nas cifras já salvas, sem precisar colar de novo — e são limpos ao salvar. Acorde sozinho na linha (ex.: "A" em cima da letra) também passa a ser reconhecido.
- **2 colunas**: opção na música e no modo palco para ver a música inteira de uma vez. A música segue em sequência, preenchendo as duas colunas por igual; a linha de acordes nunca se separa da letra de baixo, e a letra diminui só o necessário para a linha mais comprida caber, sem quebrar o alinhamento dos acordes. Fica melhor com o celular deitado ou no tablet. A escolha fica guardada no aparelho.

## [0.21.0] — 2026-12-10 — Fase 3, Etapa 1: Louvor — banco de músicas

- **Mais → Louvor** (equipe do Louvor, pastores e ADM): banco de músicas com busca por título, artista ou trecho da letra, e filtro por marcador (Adoração, Celebração, Santa Ceia…). Cada música mostra o tom, o BPM e em quantos cultos já entrou.
- **Cifra**: a liderança do Louvor cola a cifra do jeito que vem do Cifra Club (acordes na linha de cima da letra); o app reconhece sozinho acordes, seções ([Refrão], [Intro]) e tablaturas. Botão para procurar a cifra na internet e campo para guardar o link da página.
- **Mudar o tom**: botões −½ e +½ trocam todos os acordes mantendo cada um sobre a mesma sílaba, com a grafia do tom (Bb e não A#). O tom escolhido fica guardado no aparelho de cada um.
- **Modo palco**: tela cheia escura com letra grande, a tela não apaga, rolagem automática com velocidade ajustável (tocar na letra pausa) e opção "Só letra" para quem canta.
- **Histórico**: os últimos cultos em que a música entrou no roteiro, com o tom usado. Música que já entrou em roteiro não pode ser apagada.
- Quem monta o roteiro do culto continua cadastrando música nova por lá (só título, artista, tom e link); a cifra e as alterações ficam com a liderança do Louvor.
- **Botão "Atualizar"** da faixa de nova versão: agora mostra "Atualizando…" e, se a troca demorar (internet fraca), recarrega sozinho em 5 segundos.

## [0.20.0] — 2026-12-10 — Fase 2, Etapa 7: Questionários e boletim dos Cursos

- **Questionários do curso**: quem ensina ou cuida do curso monta uma vez e vale para todas as turmas. Perguntas de múltipla escolha, verdadeiro ou falso (corrigidas na hora) e abertas (o professor corrige). Cada questionário pode abrir desde o início ou depois da aula N.
- **Responder**: até 3 tentativas, vale a maior nota. Depois de enviar, a pessoa vê o que acertou; as respostas certas aparecem com nota máxima, depois da 3ª tentativa ou com a turma encerrada. Com pergunta aberta esperando correção, não dá para refazer até o professor corrigir.
- **Correção**: o professor recebe aviso quando alguém responde pergunta aberta, dá os pontos de cada uma, e o aluno é avisado com a nota.
- **Boletim**: o aluno vê frequência e nota na turma; quem ensina vê o boletim da turma toda. A nota é a média da melhor tentativa de cada questionário já liberado (liberado e não respondido conta zero).
- **Nota mínima opcional** por curso (quem cuida do curso define): com ela, o certificado exige frequência **e** nota. A turma só encerra depois de corrigidas as respostas abertas. O certificado mostra a nota.
- Teste da Agenda ajustado: a janela de 14 dias pega 2 ou 3 encontros do GC conforme o dia em que roda.

## [0.19.0] — 2026-12-09 — Fase 2, Etapa 6: Lembretes de cultura

- **Valor da semana** toda segunda às 7h e **uma característica da nossa cultura** toda quinta às 7h, por notificação, no mesmo rodízio do Início.
- **Visão e missão** às 8h no aniversário da igreja ("A ICB Caçador faz N anos hoje!") e em datas especiais cadastradas pelo ADM.
- **Card para compartilhar** (imagem vertical para Status do WhatsApp e Stories), com logo e identidade Água viva: no Início (valor e frase), em Nossa Cultura (visão e missão) e no toque da notificação. No celular, o botão Compartilhar abre o WhatsApp/Instagram; no computador, baixa a imagem.
- **Mais → Lembretes de cultura** (ADM): pausar o envio para todos, escolher o público (igreja toda, membros e liderança, só liderança), data de fundação, datas especiais, próximos lembretes e os últimos enviados.
- A pessoa não desliga esses lembretes nas Configurações (respeita só o horário de silêncio).

## [0.18.2] — 2026-12-09 — Datas no fuso de Caçador e documentação

- As datas de "hoje" usadas pela sessão (funções de liderança vigentes), pelos limites dos campos de data (nascimento, batismo, conversão, filhos) e pelo nome do arquivo "Baixar meus dados" passam a usar o fuso de Caçador. Antes, entre 21h e meia-noite, valia a data do dia seguinte (UTC).
- README atualizado (estado atual, pastas, modo demo, publicação da função de push) e mapa do código em `docs/CODEBASE_MAP.md`.

## [0.18.1] — 2026-12-09 — Ajustes

- **Perfil**: quem lidera ou supervisiona Grupos da Casa não aparece mais com "Grupo da Casa" pendente; a Vida espiritual mostra a função (ex.: Supervisor(a) · rede Grupos da Casa).
- **Início**: a saudação diz "ICB Caçador, uma família para fazer parte." e a frase da cultura ganhou um card próprio: "Uma característica da nossa cultura para lembrar".
- **Ícone de Configurações** redesenhado (estava achatado).

## [0.18.0] — 2026-12-09 — Fase 2, Etapa 5: Devocional, plano de leitura e anotações

- **Devocional diário** (Início, Crescer): título, versículo com o trecho citado, texto, pergunta para refletir e oração. Navega pelos dias anteriores. Notificação às 6h (nova opção: Devocional).
- **Minha reflexão**: privada, salva sozinha. Um botão manda uma cópia para o mural do seu Grupo da Casa (uma vez, se a pessoa quiser).
- **Quem escreve**: pastores e ADM, e as pessoas que os pastores autorizarem (Mais → Devocional). Escreve e agenda com antecedência; cada autor mexe nos seus, pastores em todos.
- **Plano de leitura da igreja** (o ADM cadastra): leitura do dia no Início com "Li hoje", sequência de dias, porcentagem e o que ficou para colocar em dia. Modelos prontos: Novo Testamento em 1 ano (5 dias por semana, com 2 dias livres), Bíblia em 1 ano, Evangelhos em 90 dias, Salmos e Provérbios.
- **Anotações na mensagem de domingo**: privadas, salvam sozinhas, durante o culto. **Minhas anotações** (Crescer) junta anotações e reflexões, com busca.
- **Bíblia**: toda referência ("Jo 3.16", "1 Coríntios 13:4-7", "Sl 23") vira link para o bible.com na NVI ou NAA (cada um escolhe). O app não guarda o texto da Bíblia, só o trecho citado pelo autor.
- 15 testes novos (313 no total).

## [0.17.0] — 2026-12-09 — Fase 2, Etapa 4: Cursos

- **Cursos** (aba Crescer): catálogo com as turmas abertas e "Minhas turmas" (frequência, próxima aula, certificado). A pessoa se inscreve sozinha, visitantes também; o professor ou pastor pode matricular alguém.
- **Quem cria**: pastores e ADM para a igreja toda; líderes de ministério para o seu ministério. Os 4 cursos do Trilho já entram cadastrados.
- **Turmas**: começo, local, vagas, inscrições abertas e professores (cada professor recebe um aviso).
- **Aulas**: com data, a aula entra na Agenda e os inscritos recebem um aviso. Só com vídeo do YouTube, é uma aula online: o aluno assiste no app e marca "Assisti".
- **Chamada**: o professor marca presente/faltou por aula e vê a frequência de cada aluno.
- **Encerrar turma**: quem atingiu a frequência mínima (75% por padrão) conclui sozinho; o professor pode concluir ou desfazer um caso à parte.
- **Certificado em PDF** (A4 deitado) com código de verificação, e a página pública **Verificar certificado**, sem login.
- **Trilho**: concluir o curso ligado ao passo marca o passo sozinho. No editor do Trilho, cada passo do tipo curso escolhe o curso do app. Visitante do Raízes que conclui o Curso de Membresia avança no funil.
- Nova opção de notificação: Cursos. 9 testes novos (298 no total).

## [0.16.0] — 2026-12-09 — Fase 2, Etapa 3: Trilho com aprovações

- **Meu Trilho** (aba Crescer e perfil): as 4 etapas e o centro "Adorar a Deus", com o que já foi feito, a etapa atual e as próximas. Cada etapa mostra os passos e o que ela libera.
- **"Já fiz"**: a pessoa avisa que fez um passo (curso, encontro, aliança, batismo, entrevista) e a liderança confirma. Quem marcou "batizado" no perfil já aparece como aviso. Tempo em GC e ter discipulador o app confere sozinho.
- **O Trilho sugere, uma pessoa aprova**: com todos os passos obrigatórios confirmados, nasce uma pendência para os pastores e a liderança do Raízes (com aviso). "Aprovar" conclui a etapa; "Ainda não" manda um recado para a pessoa. Aprovar a etapa 1 torna a pessoa Membro sozinho (e o funil do Raízes vai para Membro).
- **Aprovações do Trilho** (Mais e card no Início): etapas para aprovar, avisos "Já fiz" para confirmar e as decisões dos últimos 30 dias. Quem aprova também abre o Trilho de qualquer pessoa, confirma passos e marca etapas feitas antes do app. Ninguém aprova a própria etapa.
- A liderança do GC e o discipulador também veem o Trilho da pessoa (link no discipulado).
- **Editar o Trilho** (ADM): etapas (nome, descrição, cor, ordem), passos (tipo, obrigatório, meses de GC), o que cada etapa libera e quem aprova. O que sai da lista fica guardado no histórico.
- **Exigir o Trilho** (desligado): o ADM pode passar a exigir a etapa que libera "Servir" para as escalas e a que libera "Ser discipulador" para indicar discipuladores.
- Quem já é Membro ou liderança entra com a etapa 1 concluída; quem virar Membro em "Pessoas e papéis" também.
- Nova opção de notificação: Trilho. 9 testes novos (289 no total).

## [0.15.1] — 2026-12-09 — Ajustes

- **PDF dos aniversariantes**: folha própria para imprimir (logo, mês em destaque, dias em duas colunas com o Grupo da Casa de cada um). No celular saía a página do app; agora sai a folha.
- **Caixas de texto crescem com o conteúdo** (guia de encontros e o resto do app): nenhum texto fica escondido depois de 2 linhas.

## [0.15.0] — 2026-12-09 — Fase 2, Etapa 2: Funil do Raízes

- **Painel do Raízes por etapa**: Novos → Contato feito → Visitou um GC → Encaminhado ao Discipulado → Curso de Membresia → Membro (e Arquivados), com a contagem de cada etapa e o filtro "Só os meus".
- **Responsável**: quem serve no Raízes toca em "Eu cuido". A liderança do Raízes (e os pastores) pode passar para outra pessoa, que recebe um aviso. Quem cuida pode devolver ("Não consigo cuidar").
- **Meta de 48 horas**: cada visitante novo mostra quanto tempo falta ou há quanto passou da meta. Quem cuida recebe um lembrete; visitante sem responsável há 24 horas avisa a liderança do Raízes. Visitante novo avisa a equipe do Raízes.
- **Página do visitante**: dados, pedido de oração, WhatsApp com mensagem pronta, registrar contato (WhatsApp, ligação, visita, conversa no culto) e o **histórico** de tudo o que aconteceu.
- **Encaminhar para um GC** (os do bairro da pessoa aparecem primeiro): a liderança do GC recebe nome, celular e bairro e vê os encaminhados na página do GC, onde conta se a pessoa veio ("Veio" leva para "Visitou um GC" e avisa quem cuida).
- **O funil anda sozinho**: o visitante é ligado à conta do app pelo celular. Entrou num GC → Visitou um GC; ganhou discipulador → Encaminhado ao Discipulado; virou Membro → Membro. Nunca volta etapa sozinho; dá para mudar à mão.
- Nova opção de notificação: Raízes (para quem serve no Raízes e a liderança dos GCs).
- 7 testes novos (280 no total).

## [0.14.0] — 2026-12-09 — Fase 2, Etapa 1: Discipulado

- **Discipulado** (na aba Crescer): cada pessoa vê quem caminha com ela no discipulado (nome, desde quando, data do último encontro e WhatsApp); quem discipula vê a lista de quem acompanha, com o último encontro, o próximo assunto do guia e alertas.
- **Encontros**: quem discipula registra a data, o assunto do guia, o tema, a conversa e os próximos passos. O conteúdo é **privado**: só quem discipula e os pastores leem (quando um pastor lê, fica registrado na auditoria). A pessoa discipulada vê só a data do último encontro.
- **Quem pode discipular**: pastores e líderes/colíderes de Grupo da Casa já podem; os demais membros, quando um pastor indica.
- **Quem define o discipulador**: os pastores (de qualquer pessoa) e a liderança do GC (de quem participa do GC). Ninguém escolhe o próprio discipulador. A pessoa e o discipulador recebem um aviso.
- **Árvore do discipulado**: pastores veem toda a igreja; cada discipulador vê a própria parte (quem está abaixo dele).
- **Cuidado pastoral** (pastores): discipulados sem encontro há mais de 21 dias, quem faltou 3 ou mais encontros seguidos do GC, membros sem discipulador (com o discipulador escolhido ali mesmo), discipuladores com mais de 5 pessoas e a lista de quem pode discipular (indicar e retirar).
- **Lembrete**: quando um discipulado fica 21 dias sem encontro, quem discipula recebe uma notificação. Card "Cuidado no discipulado" no Início.
- **Guia de encontros**: 9 assuntos sugeridos (conhecer a história, certeza da salvação, vida devocional, batismo e Ceia, comunidade, perdão, generosidade, servir, compartilhar a fé), editáveis pelos pastores.
- Nova opção de notificação: Discipulado. Limite (5), dias sem encontro (21) e faltas no GC (3) ficam nas configurações.
- 8 testes novos (273 no total).

## [0.13.0] — 2026-12-08 — Fase 1C, Etapa 3: Escalas e roteiro do culto

- **Escalas por ministério**: cada ministério cadastra as suas funções (quantas pessoas, em que dias, em que momentos do culto, instruções). Já vêm prontas: Boas-vindas (Raízes), Som, Dízimos e ofertas e Ministrar a Palavra (novo ministério **Adoração**), Vocal, Violão, Teclado, Bateria e Projeção (Louvor), Professor(a) e Auxiliar (Kids) e a escala de **Limpeza** aos sábados (novo ministério, 3 pessoas). A liderança ajusta tudo.
- **Escala do mês**: a liderança preenche as vagas automaticamente (rodízio justo, respeita os dias em que a pessoa não pode, não coloca ninguém em duas funções no mesmo momento do culto: dá para cantar no louvor e depois ir para o Kids), ajusta à mão e publica. Cada pessoa recebe um aviso com as suas datas e um **lembrete na véspera** às 19h, com as instruções da função.
- **Ministrar a Palavra**: só os pastores escalam.
- **Minhas escalas** (Mais e card no Início): confirmar, "não posso" (a liderança é avisada), **pedir troca** (um colega da mesma função aceita e a liderança aprova; se ninguém estiver livre, a liderança é avisada) e **dias em que não posso servir**.
- **Roteiro do culto**: sequência com horário de cada momento, responsáveis (ligados à escala: o nome de quem está escalado aparece sozinho) e as **músicas** (título, artista, tom e link), reaproveitadas de um culto para outro. Começa com um modelo ou copiando o último culto igual. Veem os escalados do culto e a liderança; editam pastores, ADM e líderes de ministério.
- **Escala e roteiro** na página de cada culto.
- **Manual do ministério**: texto da liderança e as instruções de cada função, para quem serve.
- **Relatório de culto**: agora preenche quem está escalado no Boas-vindas daquele culto (além de pastores, ADM e liderança do Raízes).
- Só entra na escala quem é membro e participa do ministério com a função marcada (até existir o Trilho).
- Nova opção de notificação: Escalas.
- 9 testes novos (265 no total).

## [0.12.0] — 2026-12-08 — Fase 1C, Etapa 2: Inscrições e Pix

- **Inscrições em eventos**: ao criar ou editar um evento, "Este evento tem inscrição" com vagas (opcional), valor por adulto e por criança (até uma idade; em branco = igual ao adulto, 0 = grátis), data para encerrar e perguntas próprias (obrigatórias ou não). Vagas esgotadas encerram as inscrições.
- Na página do evento, "Quero me inscrever": qualquer pessoa com login (também Visitante) inscreve a si, o cônjuge e os filhos da família cadastrada, e convidados só pelo nome. O total é calculado na hora; dá para cancelar enquanto o pagamento não foi confirmado.
- **Pix**: inscrição paga mostra o QR Code com o valor e o "Pix copia e cola" (padrão BR Code do Banco Central, gerado no app, sem taxas), e a chave para copiar. Pix da igreja editável pela ADM em Cadastro e privacidade.
- **Conferência manual**: a tesouraria (nova marcação "Tesouraria" em Pessoas e papéis), pastores, ADM e quem gere o evento confirmam o pagamento, com comprovante (foto ou PDF, guardado em área privada) e observação; a pessoa recebe "Pagamento confirmado ✓". Fica registrado quem confirmou e quando (auditoria).
- Mais → **Pagamentos a conferir** (todos os eventos) e card no Início da tesouraria.
- **Inscritos** do evento: totais (pessoas, crianças, confirmado, a conferir), filtros, respostas, cancelar, exportar planilha (CSV) e **alertas de saúde e alimentação** dos inscritos para quem gere o evento (só de quem autorizou; a consulta fica na auditoria).
- 10 testes novos (256 no total).

## [0.11.0] — 2026-12-08 — Fase 1C, Etapa 1: Agenda

- Aba **Agenda** (antes "em breve"): lista dos próximos 60 dias e visão do mês, com filtros (Tudo, Cultos, Meu GC, Ministérios, Eventos) e cor por propósito.
- Cultos fixos que aparecem sozinhos pelas próximas 12 semanas: domingo 9h30 Culto de Celebração (no 1º domingo do mês, Culto de Santa Ceia), quinta 15h30 Reunião de Oração e sexta 19h30 Oração e Louvor. Pastores e ADM mudam os fixos em "Cultos fixos" e podem mudar ou cancelar uma data só (feriado); quem é do público recebe o aviso do cancelamento.
- O encontro do seu Grupo da Casa (e dos ministérios com dia e horário) entra na agenda de quem participa.
- Eventos criados por pastores, ADM e líderes de ministério, para a igreja toda, para grupos/ministérios escolhidos ou só para a liderança. Cada evento tem propósito (obrigatório), data e horário (pode terminar em outro dia), local, responsável e descrição; o público recebe uma notificação.
- Página do evento com "Abrir no mapa", "Google Agenda" e arquivo .ics para outros calendários.
- Card "Próximos na agenda" no Início e a categoria "Agenda" nas preferências de notificação.
- **Relatório do culto** (na página de cada culto, a partir do dia): adultos e crianças (com total), tema, quem ministrou, decisões (aceitaram Jesus, batismo, reconciliação), observações e visitantes que não preencheram o cartão. Preenchem a liderança (pastores, ADM e liderança do Raízes) e o Boas-vindas — por enquanto, quem serve no Raízes; com as escalas (Etapa 3), quem estiver escalado naquele culto.
- Visitantes do relatório (com celular, primeira vez, quer GC e decisão) entram no acompanhamento do Raízes, com o culto e a decisão em destaque. Quem tem nome já entra na contagem das decisões.
- Mais → **Relatórios de culto**: totais de 30 dias, 3 meses ou 12 meses (média aos domingos, visitantes, decisões) e a lista dos cultos, com os domingos pendentes marcados. Card no Início de quem é do Raízes quando falta o relatório do último domingo.
- 15 testes novos (246 no total).

## [0.10.0] — 2026-12-08 — Fase 1B, Etapa 4: Chat

- Conversas (Mais → Conversas, card no Início quando há mensagens não lidas e menu lateral no computador). Só texto nesta etapa.
- Cada Grupo da Casa, ministério e equipe já tem a sua conversa (atalho "Conversa do grupo" na página do grupo). Só participam as pessoas do grupo e quem tem função nele; quem entra ou sai do grupo entra ou sai da conversa sozinho. Pastores e supervisão não leem os grupos de que não fazem parte.
- Conversa direta entre membros ("Nova conversa" ou o botão de mensagem em Pessoas da igreja). Só as duas pessoas leem; nem a gestão vê o conteúdo nas notificações.
- Visitantes não têm chat.
- Mensagens chegam na hora (tempo real); quem envia pode apagar a própria mensagem ("Mensagem apagada").
- Push juntando as mensagens de cada conversa (ex.: "3 mensagens novas · Eduarda: …"), 1 minuto depois e no máximo a cada 5 minutos; quem abre a conversa não recebe. Cada conversa pode ser silenciada, e há a categoria "Conversas" nas preferências de notificação.
- 14 testes novos (231 no total).

## [0.9.0] — 2026-12-08 — Fase 1B, Etapa 3: Mural

- Mural da igreja toda (Mais → Mural e card no Início com o post mais recente): membros publicam na hora; visitantes veem e reagem.
- Mural de cada grupo (link "Mural do grupo" na página do GC ou ministério): só quem participa e a liderança veem; ao publicar, o grupo recebe uma notificação.
- Até 4 fotos por post, reduzidas no celular antes de enviar (até 1600 px). Ficam num armazenamento privado: só quem pode ver o post vê as fotos.
- Reações ❤️ 🙏 🙌 e comentários (comentar é para membros). O autor recebe um resumo ("3 pessoas reagiram e 1 comentou…"), no máximo a cada 3 horas.
- Moderação: pastores e ADM ocultam posts e comentários em qualquer mural; a liderança do grupo, no mural do grupo. O autor apaga o próprio post.
- Nova categoria "Mural" nas preferências de notificação.
- 15 testes novos (217 no total).

## [0.8.0] — 2026-12-08 — Fase 1B, Etapa 2: Aniversariantes e pedidos de oração

### Aniversariantes
- Card no Início com os aniversariantes de hoje e dos próximos 7 dias; botão "Mandar parabéns" (WhatsApp) para quem pode ver o telefone.
- Página do mês (Mais → Aniversariantes) com navegação entre meses, filtro por rede, supervisão, GC ou ministério e "Gerar PDF" (impressão / Salvar como PDF).
- Respeita a privacidade "mostrar meu aniversário"; a liderança e os pastores veem todos de quem cuidam.
- Notificação às 08:00: por padrão para o Grupo da Casa e a liderança do aniversariante; pastores e ADM escolhem (GC + liderança, só liderança, igreja toda ou ninguém). O aniversariante recebe uma mensagem de parabéns.

### Pedidos de oração
- Pedir oração para a igreja toda (membros) ou só para a liderança (líder do GC, supervisão e pastores); opção de não mostrar o nome (pastores e ADM sempre veem).
- "Orei por você" uma vez por dia por pessoa; o autor recebe um resumo ("3 pessoas oraram…"), no máximo a cada 3 horas.
- Pedido para a liderança avisa por push quem cuida da pessoa.
- O autor encerra ou apaga o pedido; pastores e ADM podem ocultar.

### Notificações e app
- Novas categorias em Configurações: Aniversários e Pedidos de oração.
- Notificações com prioridade alta (chegam na hora com o celular bloqueado), um só logo e toque abrindo a tela certa.
- Símbolo da igreja com a proporção original em todas as telas; diagnóstico de abertura em Configurações.

## [0.7.0] — 2026-12-08 — Fase 1B, Etapa 1: Avisos oficiais e preferências de notificação

- Avisos oficiais: pastores e ADM publicam para a igreja toda ou qualquer grupo; líderes, para o próprio GC ou ministério; supervisores, para a rede (chega a todos os GCs dela). Opção "só para a liderança".
- O aviso chega por push a quem é do público escolhido, pode ser agendado, fixado no Início e editado ou apagado (o push pendente é cancelado).
- Página "Avisos" e os avisos recentes e fixados no Início.
- Preferências de notificação (Configurações): escolher o que receber (avisos, mensagem de domingo, estudo dos GCs, família) e horário de silêncio (padrão 22:00 às 07:00). Quem está no silêncio recebe quando ele acabar, uma vez só.
- 15 testes novos (183 no total).

## [0.6.0] — 2026-12-08 — Notificações, mensagem de domingo e família por busca

- Notificações push: cada pessoa ativa no próprio aparelho (convite no Início e em Configurações). No iPhone, com o app instalado na tela de início.
- Mensagem de domingo: pastores e ADM publicam o título, o texto-base, a capa 16:9 e o esboço (PDF) e escolhem quando sai (padrão: sábado, 18:00). No horário, a mensagem aparece no Início e todos que ativaram as notificações recebem um aviso. Página com as mensagens anteriores.
- Estudo dos Grupos da Casa: agora só líderes, colíderes, supervisores, pastores e ADM veem o material; eles recebem uma notificação quando o estudo é publicado. Nova página "Estudos dos Grupos da Casa".
- Minha família: o cônjuge é encontrado pela busca de nome (sem precisar de acento) ou e-mail, e recebe uma notificação com o convite.
- Política de privacidade: inclui as notificações. 26 testes novos (168 no total).

## [0.5.0] — 2026-12-07 — Fase 1A, Etapa 3: Relatório do GC e cartão do visitante

- Relatório semanal do Grupo da Casa em menos de 1 minuto: teve encontro? (sim/não com motivo), data, presença com toques, visitantes, tema (já vem do material da semana), testemunhos e pedidos de oração, e observações de cuidado privadas (só liderança, supervisão e pastores). Dá para corrigir depois.
- Sem internet: o relatório fica guardado no celular e é enviado sozinho quando a conexão volta.
- Histórico de relatórios do GC com gráfico de presença; "Minha rede" mostra a situação do relatório de cada GC; aviso no Início para o líder quando o relatório está pendente.
- Material da semana (pastores): tema, texto bíblico e link do estudo; aparece para os participantes na página do GC.
- Cartão do visitante sem login (para o QR Code no culto) e página do QR Code para imprimir ou mostrar no telão.
- Raízes · visitantes: lista dos visitantes do cartão e dos GCs, com WhatsApp, etapa, anotações e alerta de "sem contato há mais de 48 h".
- Política de privacidade: inclui o cartão do visitante e a consulta de CEP (ViaCEP). 19 testes novos (142 no total).

## [0.4.0] — 2026-12-07 — Fase 1A, Etapa 2: Grupos da Casa e Ministérios

- Aba "Meu GC": quem participa vê o seu Grupo da Casa (dia, horário, endereço, liderança e participantes com WhatsApp); quem ainda não participa encontra um GC (filtro por perfil) e pede para entrar.
- Liderança do GC: aceitar ou recusar pedidos de entrada, adicionar e tirar participantes, editar dia/horário/bairro/endereço/situação, definir anfitrião e líder em treinamento. Aviso no Início quando há pedidos esperando.
- Supervisor da rede: "Minha rede" (números, pedidos, todos os GCs), definir líderes e colíderes, criar GC, "Pessoas sem Grupo da Casa" (com atalho para colocar no GC) e multiplicação guiada (novo GC com parte dos participantes, histórico guardado).
- Ministérios: Raízes, Louvor e Kids (editáveis), "Quero servir", liderança e atuações de cada pessoa (ex.: Vocal, Violão, Som). A gestão cria novos ministérios.
- Regras: cada pessoa participa de um GC por vez (entrar em outro encerra o anterior, com histórico); o endereço do GC só aparece para quem participa; quem sai do grupo perde as funções que tinha nele. 34 testes novos (123 no total).

## [0.3.0] — 2026-12-07 — Fase 1A, Etapa 1: Pessoas

- Primeiro acesso em 3 passos: aceite dos termos (e, opcional, uso de imagem e e-mail), dados básicos e Grupo da Casa. Se os termos mudarem, todos aceitam de novo.
- Meu perfil com barra "X% completo" e seções: dados pessoais (CEP preenche a rua), vida espiritual, talentos e trabalho (com negócio), saúde e alimentação (com autorização separada), privacidade e Meus dados (baixar, histórico de consentimentos, pedir exclusão).
- Minha família: convite ao cônjuge pelo e-mail, filhos sem login, uso de imagem e saúde dos filhos, e quem pode buscá-los.
- Pessoas da igreja: lista com busca, filtro por GC e aniversariantes do mês; cada pessoa escolhe se mostra celular, aniversário e bairro.
- Gestão: "Cadastro e privacidade" (quem vê o quê, bairros e opções de "como conheceu") e pedidos de exclusão (LGPD) em "Pessoas e papéis".
- Banco: rede "Grupos da Casa" com os 5 GCs, lista de bairros, família, consentimentos, saúde (tabela separada, consulta registrada), negócios, pedidos de entrada em GC. 89 testes de regras de acesso.
- `npm run demo`: modo de demonstração local com dados fictícios e as mesmas regras do banco, para preview antes de publicar.

## [0.2.0] — 2026-12-07 — Identidade visual "Água viva"

- Novo visual: sálvia e petróleo, fontes Lora (títulos) e DM Sans (texto), fundo com degradê, círculos de luz e granulação leve; barra do topo clara; modo escuro em tons de petróleo.
- Tela de entrada com a foto de um abraço (transparente sobre o petróleo); no computador em tela dividida, no celular com o login numa folha branca.
- Início: data, saudação, valor da semana, próximo culto (domingo, 09:30h) e acesso rápido em lista.
- Ícones, tela de abertura e páginas de privacidade e termos no novo visual.

## [0.1.1] — 2026-12-07 — Ajustes após o primeiro teste

- No computador: menu lateral (com os itens de gestão e o seu perfil), telas mais largas, letra um pouco maior e Início em duas colunas. No celular, as abas continuam embaixo.
- Textos dos 13 valores ALICERCE FORTE revisados: mais curtos e acolhedores.
- Login com o botão oficial do Google (mostra o endereço do app, não o do banco). Precisa da variável `VITE_GOOGLE_CLIENT_ID` no GitHub; sem ela, ou no iPhone com o app instalado, usa o login por redirecionamento.

## [0.1.0] — 2026-12-07 — Fase 0: Fundação

### Entregue
- Projeto Vite + TypeScript organizado por núcleos (`src/nucleos/...`), código comentado em português.
- PWA: manifest, service worker (Workbox) com cache offline do app e das leituras da API, aviso de nova versão.
- Ícones 192/512/maskable, favicon, apple-touch-icon e 8 telas de abertura do iPhone geradas do logo; versão branca do logo e do símbolo.
- Identidade configurável em `src/config/app.json` (nome, slogan, cores). Fontes Oswald (títulos) e Inter (texto) embutidas.
- Banco (Supabase): `pessoas`, `grupos` (base), `funcoes` (escopo com início/fim), `permissoes` (editável), `configuracoes`, `cultura_conteudos`, `auditoria`. RLS em todas as tabelas.
- Login só com Google; novo usuário vira Visitante; e-mail configurado vira ADM no primeiro login.
- Regras: ninguém muda o próprio papel, nunca fica sem ADM, só ADM altera papéis/configurações/permissões; toda alteração vai para a auditoria (com "antes" e "depois"); função `registrar_auditoria` para registrar "quem viu" dados sensíveis.
- Layout mobile-first com 5 abas (Início, Meu GC, Agenda, Crescer, Mais); gestão só aparece para quem tem permissão.
- Início: saudação, **Valor da semana** (rodízio dos 13 valores ALICERCE FORTE) e **Frase da nossa cultura**.
- **Nossa Cultura** (pública, funciona offline): visão, missão, declaração de propósitos, 5 propósitos, Trilho (4 etapas + centro), valores ALICERCE FORTE, 13 características, textos bíblicos e prioridades — carga inicial do manual ICB-001.
- Editor de Nossa Cultura (Pastor/ADM) com salvamento automático.
- Gestão de pessoas e papéis (ADM) com busca e filtro; tela de Auditoria (ADM).
- Configurações do aparelho: tamanho da letra (5 níveis) e tema claro/escuro/automático. Tela "Instalar o app" com passos para Android e iPhone.
- Testes: 27 testes de permissão (RLS) por papel + 8 de unidade.
- GitHub Actions: testar → aplicar migrações → publicar no Pages; backup semanal criptografado.
- Páginas estáticas de Política de Privacidade (LGPD) e Termos de Uso, ligadas na tela de entrada e no menu Mais.
- Migração de segurança: funções de gatilho fora da API e `search_path` fixo (avisos do verificador do Supabase).
- Banco publicado no projeto Supabase "APP - ICB Caçador" (região São Paulo).

### Pendente / próximas fases
- Fase 1A: cadastro completo (assistente de primeiro acesso, família, privacidade, consentimentos LGPD, termos de uso), visão "básica" de outros membros, Grupos da Casa, relatório semanal, cartão do visitante.
- Tela de edição da tabela de permissões pela interface (hoje: via banco).
- Notificações (push/e-mail) chegam na Fase 1B.
