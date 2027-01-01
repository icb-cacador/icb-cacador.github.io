// Ponto de entrada do app ICB Caçador.
import { concluirMedicao, marcar } from './nucleos/base/diagnostico';
// Fontes só com acentos do português (subsets latin), para o app ficar leve
import '@fontsource/lora/latin-500.css';
import '@fontsource/lora/latin-600.css';
import '@fontsource/lora/latin-500-italic.css';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-600.css';
import './estilos/app.css';

import { telaAniversariantes } from './nucleos/comunicacao/aniversarios';
import { telaNovoPedidoOracao, telaOracao, telaPedidoOracao } from './nucleos/comunicacao/oracao';
import { telaAconselhamento, telaAgendaAconselhamento, telaHorariosAconselhamento, telaPedirAconselhamento } from './nucleos/aconselhamento/aconselhamento';
import { telaMural, telaMuralGrupo, telaNovoPost, telaPost } from './nucleos/comunicacao/mural';
import { telaConversa, telaConversas, telaNovaConversa } from './nucleos/comunicacao/chat';
import { telaAjustesPlanejamento, telaModeloPlanejamento, telaNovoPlanejamento, telaPlanejamento, telaPlanejamentos, telaTarefaPlanejamento } from './nucleos/planejamento/planejamento';
import { telaAgenda, telaCultosFixos, telaEvento, telaFormEvento } from './nucleos/agenda/agenda';
import { telaRelatorioCulto, telaRelatoriosCulto } from './nucleos/agenda/relatorio';
import { telaInscritos, telaPagamentos } from './nucleos/agenda/inscricoes';
import { telaEscalaMes, telaManualMinisterio, telaMinhasEscalas, telaRoteiro } from './nucleos/escalas/escalas';
import { cartaoDiscipuladoCrescer, telaArvoreDiscipulado, telaCuidadoDiscipulado, telaDiscipulado, telaDiscipuladoDetalhe, telaGuiaDiscipulado } from './nucleos/discipulado/discipulado';
import { registerSW } from 'virtual:pwa-register';
import app from './config/app.json';
import { ativarCaixasQueCrescem, avisar, h, icone, publico, trocar } from './nucleos/base/dom';
ativarCaixasQueCrescem();
import { aplicarPreferencias } from './nucleos/base/preferencias';
import { caminhoAtual, encontrarRota, type Rota } from './nucleos/base/roteador';
import { sincronizarPush } from './nucleos/base/push';
import { aoMudarSessao, estado, iniciarSessao, nomePapel, pode, precisaBoasVindas } from './nucleos/base/sessao';
import { avatar } from './nucleos/pessoas/telas';
import { supabaseConfigurado } from './nucleos/base/supabase';
import { telaAuditoria } from './nucleos/auditoria/telas';
import { telaEditarCultura, telaNossaCultura } from './nucleos/cultura/telas';
import { telaCardCultura } from './nucleos/cultura/card';
import { telaLembretesCultura } from './nucleos/cultura/lembretes';
import { telaGerirPessoas } from './nucleos/pessoas/telas';
import { telaPerfil, telaPerfilSecao } from './nucleos/pessoas/perfil';
import { telaFamilia, telaFilho } from './nucleos/pessoas/familia';
import { telaDiretorio, telaGestaoCadastro } from './nucleos/pessoas/diretorio';
import { telaBoasVindas } from './nucleos/pessoas/boas-vindas';
import { telaPainel, telaPainelGC } from './nucleos/painel/painel';
import {
  telaGrupo, telaMeuGC, telaMinisterios, telaMultiplicar, telaRede, telaSemGC, telaTodosGCs,
} from './nucleos/grupos/telas';
import { enviarFila, telaEstudos, telaHistoricoRelatorios, telaMaterial, telaRelatorio } from './nucleos/grupos/relatorio';
import { telaCulto, telaGestaoMinistracoes } from './nucleos/culto/telas';
import { telaAviso, telaAvisos, telaNovoAviso } from './nucleos/comunicacao/avisos';
import { gruposDoMenu, itemAtual, type GrupoMenu } from './telas/menu';
import { cartoesCrescer, telaAnotacoes, telaDevocional, telaGestaoDevocional, telaGestaoLeitura, telaLeitura } from './nucleos/devocional/devocional';
import { cartaoMetasCrescer, telaFormMeta, telaMeta, telaMetas, telaRevisaoMetas } from './nucleos/metas/metas';
import { cartaoCursosCrescer, telaCursos, telaTurma, telaVerificarCertificado } from './nucleos/cursos/cursos';
import { telaMontarQuestionarios, telaQuestionario, telaRespostasQuestionario } from './nucleos/cursos/questionarios';
import { telaEditarMusica, telaLouvor, telaMusica } from './nucleos/louvor/louvor';
import { telaEditarRepertorio, telaRepertorio } from './nucleos/louvor/repertorio';
import { telaConfigurarKids, telaKids, telaSalaKids } from './nucleos/kids/kids';
import { telaAulaKids, telaAulasKids, telaEditarAulaKids } from './nucleos/kids/aulas';
import { cartaoTrilhoCrescer, telaAprovacoesTrilho, telaEditarTrilho, telaTrilho } from './nucleos/trilho/trilho';
import { telaCartaoVisitante, telaQRVisitante, telaRaizes, telaVisitante } from './nucleos/raizes/telas';
import {
  telaConfiguracoes, telaInicio, telaInstalar, telaLogin, telaMais,
} from './telas/gerais';

aplicarPreferencias();

// ---------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------
const rotas: Rota[] = [
  { caminho: '/', titulo: 'Início', aba: 'inicio', render: telaInicio },
  { caminho: '/gc', titulo: 'Meu Grupo da Casa', aba: 'gc', render: telaMeuGC },
  { caminho: '/gc/grupos', titulo: 'Grupos da Casa', aba: 'gc', voltar: '/gc', render: telaTodosGCs },
  { caminho: '/gc/rede', titulo: 'Minha rede', aba: 'gc', voltar: '/gc', render: telaRede },
  { caminho: '/gc/sem-gc', titulo: 'Pessoas sem Grupo da Casa', aba: 'gc', voltar: '/gc/rede', render: telaSemGC },
  { caminho: '/gc/:id', titulo: 'Grupo da Casa', aba: 'gc', voltar: '/gc', render: telaGrupo },
  { caminho: '/gc/:id/painel', titulo: 'Painel do grupo', aba: 'gc', voltar: '/gc/:id', render: telaPainelGC },
  { caminho: '/gc/:id/relatorio', titulo: 'Relatório semanal', aba: 'gc', voltar: '/gc/:id', render: telaRelatorio },
  { caminho: '/gc/:id/relatorio/:semana', titulo: 'Relatório semanal', aba: 'gc', voltar: '/gc/:id/relatorios', render: telaRelatorio },
  { caminho: '/gc/:id/relatorios', titulo: 'Relatórios do GC', aba: 'gc', voltar: '/gc/:id', render: telaHistoricoRelatorios },
  { caminho: '/visitante', titulo: 'Cartão do visitante', aba: 'inicio', publica: true, render: telaCartaoVisitante },
  { caminho: '/cartao-visitante', titulo: 'QR do cartão do visitante', aba: 'mais', voltar: '/mais', render: telaQRVisitante },
  { caminho: '/raizes', titulo: 'Raízes · visitantes', aba: 'mais', voltar: '/mais', render: telaRaizes },
  { caminho: '/raizes/:id', titulo: 'Visitante', aba: 'mais', voltar: '/raizes', render: telaVisitante },
  { caminho: '/gestao/material', titulo: 'Material da semana', aba: 'mais', voltar: '/mais',
    permissao: ['materiais', 'editar'], render: telaMaterial },
  { caminho: '/estudos', titulo: 'Estudos dos Grupos da Casa', aba: 'gc', voltar: '/gc', render: telaEstudos },
  { caminho: '/avisos', titulo: 'Avisos', aba: 'inicio', voltar: '/', render: telaAvisos },
  { caminho: '/avisos/novo', titulo: 'Novo aviso', aba: 'inicio', voltar: '/avisos', render: telaNovoAviso },
  { caminho: '/avisos/:id', titulo: 'Aviso', aba: 'inicio', voltar: '/avisos', render: telaAviso },
  { caminho: '/avisos/:id/editar', titulo: 'Editar aviso', aba: 'inicio', voltar: '/avisos/:id', render: telaNovoAviso },
  { caminho: '/aniversariantes', titulo: 'Aniversariantes', aba: 'mais', voltar: '/mais', render: telaAniversariantes },
  { caminho: '/oracao', titulo: 'Pedidos de oração', aba: 'mais', voltar: '/mais', render: telaOracao },
  { caminho: '/oracao/novo', titulo: 'Pedir oração', aba: 'mais', voltar: '/oracao', render: telaNovoPedidoOracao },
  { caminho: '/oracao/:id', titulo: 'Pedido de oração', aba: 'mais', voltar: '/oracao', render: telaPedidoOracao },
  { caminho: '/aconselhamento', titulo: 'Aconselhamento', aba: 'mais', voltar: '/mais', render: telaAconselhamento },
  { caminho: '/aconselhamento/pedir', titulo: 'Pedir um horário', aba: 'mais', voltar: '/aconselhamento', render: telaPedirAconselhamento },
  { caminho: '/aconselhamento/alterar/:id', titulo: 'Alterar o pedido', aba: 'mais', voltar: '/aconselhamento', render: telaPedirAconselhamento },
  { caminho: '/aconselhamento/agenda', titulo: 'Agenda de aconselhamento', aba: 'mais', voltar: '/mais', render: telaAgendaAconselhamento },
  { caminho: '/aconselhamento/horarios', titulo: 'Meus horários', aba: 'mais', voltar: '/aconselhamento/agenda', render: telaHorariosAconselhamento },
  { caminho: '/mural', titulo: 'Mural', aba: 'inicio', voltar: '/', render: telaMural },
  { caminho: '/mural/novo', titulo: 'Publicar no mural', aba: 'inicio', voltar: '/mural', render: telaNovoPost },
  { caminho: '/mural/:id', titulo: 'Post do mural', aba: 'inicio', voltar: '/mural', render: telaPost },
  { caminho: '/gc/:id/mural', titulo: 'Mural do grupo', aba: 'gc', voltar: '/gc/:id', render: telaMuralGrupo },
  { caminho: '/conversas', titulo: 'Conversas', aba: 'mais', voltar: '/mais', render: telaConversas },
  { caminho: '/conversas/nova', titulo: 'Nova conversa', aba: 'mais', voltar: '/conversas', render: telaNovaConversa },
  { caminho: '/conversas/:id', titulo: 'Conversa', aba: 'mais', voltar: '/conversas', render: telaConversa },
  { caminho: '/culto', titulo: 'Mensagens de domingo', aba: 'inicio', voltar: '/', render: telaCulto },
  { caminho: '/gestao/ministracoes', titulo: 'Mensagem de domingo', aba: 'mais', voltar: '/mais',
    permissao: ['ministracoes', 'publicar'], render: telaGestaoMinistracoes },
  { caminho: '/gc/:id/multiplicar', titulo: 'Multiplicar grupo', aba: 'gc', voltar: '/gc/:id', render: telaMultiplicar },
  { caminho: '/ministerios', titulo: 'Ministérios', aba: 'mais', voltar: '/mais', render: telaMinisterios },
  { caminho: '/ministerios/:id', titulo: 'Ministério', aba: 'mais', voltar: '/ministerios', render: telaGrupo },
  { caminho: '/kids', titulo: 'Kids', aba: 'mais', voltar: '/mais', render: telaKids },
  { caminho: '/kids/configurar', titulo: 'Configurar o Kids', aba: 'mais', voltar: '/kids', render: telaConfigurarKids },
  { caminho: '/kids/aulas', titulo: 'Aulas do Kids', aba: 'mais', voltar: '/kids', render: telaAulasKids },
  { caminho: '/kids/aula/nova', titulo: 'Nova aula', aba: 'mais', voltar: '/kids/aulas', render: telaEditarAulaKids },
  { caminho: '/kids/aula/:id', titulo: 'Aula do Kids', aba: 'mais', voltar: '/kids', render: telaAulaKids },
  { caminho: '/kids/aula/:id/editar', titulo: 'Editar aula', aba: 'mais', voltar: '/kids/aula/:id', render: telaEditarAulaKids },
  { caminho: '/kids/culto/:id', titulo: 'Sala do Kids', aba: 'mais', voltar: '/kids', render: telaSalaKids },
  { caminho: '/louvor', titulo: 'Louvor', aba: 'mais', voltar: '/mais', render: telaLouvor },
  { caminho: '/louvor/culto/:id', titulo: 'Repertório', aba: 'mais', voltar: '/louvor', render: telaRepertorio },
  { caminho: '/louvor/culto/:id/editar', titulo: 'Montar repertório', aba: 'mais', voltar: '/louvor/culto/:id', render: telaEditarRepertorio },
  { caminho: '/louvor/nova', titulo: 'Nova música', aba: 'mais', voltar: '/louvor', render: telaEditarMusica },
  { caminho: '/louvor/:id', titulo: 'Música', aba: 'mais', voltar: '/louvor', render: telaMusica },
  { caminho: '/louvor/:id/editar', titulo: 'Editar música', aba: 'mais', voltar: '/louvor/:id', render: telaEditarMusica },
  { caminho: '/planejamento', titulo: 'Tarefas dos eventos', aba: 'mais', voltar: '/mais', render: telaPlanejamentos },
  { caminho: '/planejamento/novo', titulo: 'Planejar evento', aba: 'mais', voltar: '/planejamento', render: telaNovoPlanejamento },
  { caminho: '/planejamento/novo/:evento', titulo: 'Planejar evento', aba: 'mais', voltar: '/planejamento', render: telaNovoPlanejamento },
  { caminho: '/planejamento/ajustes', titulo: 'Áreas e modelos', aba: 'mais', voltar: '/planejamento', render: telaAjustesPlanejamento },
  { caminho: '/planejamento/modelo/:id', titulo: 'Modelo de tarefas', aba: 'mais', voltar: '/planejamento/ajustes', render: telaModeloPlanejamento },
  { caminho: '/planejamento/:id', titulo: 'Planejamento', aba: 'mais', voltar: '/planejamento', render: telaPlanejamento },
  { caminho: '/planejamento/:id/tarefa/:tarefa', titulo: 'Tarefa', aba: 'mais', voltar: '/planejamento/:id', render: telaTarefaPlanejamento },
  { caminho: '/agenda', titulo: 'Agenda', aba: 'agenda', render: telaAgenda },
  { caminho: '/agenda/novo', titulo: 'Novo evento', aba: 'agenda', voltar: '/agenda', render: telaFormEvento },
  { caminho: '/agenda/fixos', titulo: 'Cultos fixos', aba: 'agenda', voltar: '/agenda', render: telaCultosFixos },
  { caminho: '/agenda/:id', titulo: 'Evento', aba: 'agenda', voltar: '/agenda', render: telaEvento },
  { caminho: '/agenda/:id/editar', titulo: 'Editar evento', aba: 'agenda', voltar: '/agenda/:id', render: telaFormEvento },
  { caminho: '/agenda/:id/inscritos', titulo: 'Inscritos', aba: 'agenda', voltar: '/agenda/:id', render: telaInscritos },
  { caminho: '/financeiro/pagamentos', titulo: 'Pagamentos a conferir', aba: 'mais', voltar: '/mais', render: telaPagamentos },
  { caminho: '/agenda/:id/relatorio', titulo: 'Relatório do culto', aba: 'agenda', voltar: '/agenda/:id', render: telaRelatorioCulto },
  { caminho: '/agenda/:id/roteiro', titulo: 'Roteiro do culto', aba: 'agenda', voltar: '/agenda/:id', render: telaRoteiro },
  { caminho: '/escalas', titulo: 'Minhas escalas', aba: 'mais', voltar: '/mais', render: telaMinhasEscalas },
  { caminho: '/escalas/:id', titulo: 'Escala do mês', aba: 'mais', voltar: '/escalas', render: telaEscalaMes },
  { caminho: '/ministerios/:id/manual', titulo: 'Manual do ministério', aba: 'mais', voltar: '/ministerios/:id', render: telaManualMinisterio },
  { caminho: '/cultos/relatorios', titulo: 'Relatórios de culto', aba: 'mais', voltar: '/mais', render: telaRelatoriosCulto },
  { caminho: '/crescer', titulo: 'Crescer', aba: 'crescer', render: telaCrescer },
  { caminho: '/devocional', titulo: 'Devocional', aba: 'crescer', voltar: '/crescer', render: telaDevocional },
  { caminho: '/devocional/:data', titulo: 'Devocional', aba: 'crescer', voltar: '/devocional', render: telaDevocional },
  { caminho: '/leitura', titulo: 'Plano de leitura', aba: 'crescer', voltar: '/crescer', render: telaLeitura },
  { caminho: '/metas', titulo: 'Minhas metas', aba: 'crescer', voltar: '/crescer', render: telaMetas },
  { caminho: '/metas/nova/:pilar/:ano', titulo: 'Nova meta', aba: 'crescer', voltar: '/metas', render: telaFormMeta },
  { caminho: '/metas/revisao/:ano/:periodo', titulo: 'Revisão das metas', aba: 'crescer', voltar: '/metas', render: telaRevisaoMetas },
  { caminho: '/metas/:id', titulo: 'Meta', aba: 'crescer', voltar: '/metas', render: telaMeta },
  { caminho: '/metas/:id/editar', titulo: 'Editar meta', aba: 'crescer', voltar: '/metas/:id', render: telaFormMeta },
  { caminho: '/anotacoes', titulo: 'Minhas anotações', aba: 'crescer', voltar: '/crescer', render: telaAnotacoes },
  { caminho: '/gestao/devocional', titulo: 'Escrever devocionais', aba: 'mais', voltar: '/mais', permissao: ['devocional', 'publicar'], render: telaGestaoDevocional },
  { caminho: '/gestao/leitura', titulo: 'Plano de leitura da igreja', aba: 'mais', voltar: '/leitura', permissao: ['leitura', 'gerir'], render: telaGestaoLeitura },
  { caminho: '/cursos', titulo: 'Cursos', aba: 'crescer', voltar: '/crescer', render: telaCursos },
  { caminho: '/cursos/turma/:id', titulo: 'Turma', aba: 'crescer', voltar: '/cursos', render: telaTurma },
  { caminho: '/cursos/turma/:id/questionarios', titulo: 'Questionários', aba: 'crescer', voltar: '/cursos/turma/:id', render: telaMontarQuestionarios },
  { caminho: '/cursos/turma/:id/questionario/:q', titulo: 'Questionário', aba: 'crescer', voltar: '/cursos/turma/:id', render: telaQuestionario },
  { caminho: '/cursos/turma/:id/respostas/:q', titulo: 'Respostas', aba: 'crescer', voltar: '/cursos/turma/:id', render: telaRespostasQuestionario },
  { caminho: '/certificado', titulo: 'Verificar certificado', aba: 'inicio', publica: true, render: telaVerificarCertificado },
  { caminho: '/certificado/:codigo', titulo: 'Verificar certificado', aba: 'inicio', publica: true, render: telaVerificarCertificado },
  { caminho: '/trilho', titulo: 'Meu Trilho', aba: 'crescer', voltar: '/crescer', render: telaTrilho },
  { caminho: '/trilho/aprovacoes', titulo: 'Aprovações do Trilho', aba: 'mais', voltar: '/mais', render: telaAprovacoesTrilho },
  { caminho: '/trilho/editar', titulo: 'Editar o Trilho', aba: 'mais', voltar: '/trilho/aprovacoes', permissao: ['trilho', 'gerir'], render: telaEditarTrilho },
  { caminho: '/trilho/pessoa/:id', titulo: 'Trilho', aba: 'crescer', voltar: '/trilho/aprovacoes', render: telaTrilho },
  { caminho: '/discipulado', titulo: 'Discipulado', aba: 'crescer', voltar: '/crescer', render: telaDiscipulado },
  { caminho: '/discipulado/arvore', titulo: 'Árvore do discipulado', aba: 'crescer', voltar: '/discipulado', render: telaArvoreDiscipulado },
  { caminho: '/painel', titulo: 'Painel pastoral', aba: 'mais', voltar: '/mais', permissao: ['painel', 'ver'], render: telaPainel },
  { caminho: '/discipulado/cuidado', titulo: 'Cuidado pastoral', aba: 'crescer', voltar: '/discipulado', permissao: ['discipulado', 'gerir'], render: telaCuidadoDiscipulado },
  { caminho: '/discipulado/guia', titulo: 'Guia de encontros', aba: 'crescer', voltar: '/discipulado', permissao: ['discipulado', 'gerir'], render: telaGuiaDiscipulado },
  { caminho: '/discipulado/:id', titulo: 'Discipulado', aba: 'crescer', voltar: '/discipulado', render: telaDiscipuladoDetalhe },
  { caminho: '/mais', titulo: 'Mais', aba: 'mais', render: telaMais },
  { caminho: '/cultura', titulo: 'Nossa Cultura', aba: 'crescer', publica: true, voltar: '/crescer', render: telaNossaCultura },
  { caminho: '/cultura/card/:id', titulo: 'Compartilhar', aba: 'inicio', publica: true, voltar: '/', render: telaCardCultura },
  { caminho: '/gestao/lembretes-cultura', titulo: 'Lembretes de cultura', aba: 'mais', voltar: '/mais',
    permissao: ['cultura', 'lembretes'], render: telaLembretesCultura },
  { caminho: '/cultura/editar', titulo: 'Editar Nossa Cultura', aba: 'mais', voltar: '/cultura',
    permissao: ['cultura', 'editar'], render: telaEditarCultura },
  { caminho: '/perfil', titulo: 'Meu perfil', aba: 'mais', voltar: '/mais', render: telaPerfil },
  { caminho: '/perfil/familia', titulo: 'Minha família', aba: 'mais', voltar: '/perfil', render: telaFamilia },
  { caminho: '/perfil/filho/:id', titulo: 'Filho(a)', aba: 'mais', voltar: '/perfil/familia', render: telaFilho },
  { caminho: '/perfil/:secao', titulo: 'Meu perfil', aba: 'mais', voltar: '/perfil', render: telaPerfilSecao },
  { caminho: '/boas-vindas', titulo: 'Boas-vindas', aba: 'inicio', render: telaBoasVindas },
  { caminho: '/pessoas', titulo: 'Pessoas da igreja', aba: 'mais', voltar: '/mais', render: telaDiretorio },
  { caminho: '/gestao/cadastro', titulo: 'Cadastro e privacidade', aba: 'mais', voltar: '/mais',
    permissao: ['configuracoes', 'editar'], render: telaGestaoCadastro },
  { caminho: '/configuracoes', titulo: 'Configurações', aba: 'mais', voltar: '/mais', publica: true, render: telaConfiguracoes },
  { caminho: '/instalar', titulo: 'Instalar o app', aba: 'mais', voltar: '/mais', publica: true, render: telaInstalar },
  { caminho: '/gestao/pessoas', titulo: 'Pessoas e papéis', aba: 'mais', voltar: '/mais',
    permissao: ['pessoas', 'ver_todas'], render: telaGerirPessoas },
  { caminho: '/gestao/auditoria', titulo: 'Auditoria', aba: 'mais', voltar: '/mais',
    permissao: ['auditoria', 'ver'], render: telaAuditoria },
];

function telaCrescer(alvo: HTMLElement) {
  const trilho = h('div');
  trocar(alvo, 
    h('a', { class: 'cartao cartao-link', href: '#/cultura' },
      icone('cultura', 28),
      h('div', null, h('strong', null, 'Nossa Cultura'), h('p', { class: 'pequeno' }, 'Visão, missão, propósitos, valores e o Trilho.')),
      icone('seta', 20),
    ),
    trilho,
    cartaoMetasCrescer(),
    ...cartoesCrescer(),
    cartaoCursosCrescer(),
    cartaoDiscipuladoCrescer(),
  );
  cartaoTrilhoCrescer().then((c) => (c ? trilho.replaceWith(c) : trilho.remove())).catch(() => trilho.remove());
}

const TITULOS_SECAO: Record<string, string> = {
  dados: 'Dados pessoais', espiritual: 'Vida espiritual', talentos: 'Talentos e trabalho',
  saude: 'Saúde e alimentação', privacidade: 'Privacidade', 'meus-dados': 'Meus dados',
};

const ABAS: { id: NonNullable<Rota['aba']>; rotulo: string; href: string }[] = [
  { id: 'inicio', rotulo: 'Início', href: '#/' },
  { id: 'gc', rotulo: 'Meu GC', href: '#/gc' },
  { id: 'agenda', rotulo: 'Agenda', href: '#/agenda' },
  { id: 'crescer', rotulo: 'Crescer', href: '#/crescer' },
  { id: 'mais', rotulo: 'Mais', href: '#/mais' },
];

// ---------------------------------------------------------------------
// Desenho da tela
// ---------------------------------------------------------------------
const raiz = document.getElementById('app')!;

// Quais grupos da barra lateral estão abertos (neste aparelho)
const CHAVE_GRUPOS = 'icb.menu.grupos';
function lerGruposAbertos(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(CHAVE_GRUPOS) ?? '{}') ?? {}; } catch { return {}; }
}
function guardarGrupoAberto(id: string, aberto: boolean) {
  try { localStorage.setItem(CHAVE_GRUPOS, JSON.stringify({ ...lerGruposAbertos(), [id]: aberto })); } catch { /* sem armazenamento: vale só nesta tela */ }
}

async function desenhar() {
  const caminho = caminhoAtual();
  const achado = encontrarRota(rotas, caminho);
  const logado = Boolean(estado.pessoa);

  if (!achado) {
    location.hash = '#/';
    return;
  }
  const { rota, params } = achado;

  // Sem login: só telas públicas; o resto leva ao login
  if (!logado && !rota.publica) {
    telaLogin(raiz);
    document.title = app.nome;
    if (!supabaseConfigurado) raiz.prepend(h('div', { class: 'faixa-alerta' }, 'Modo de demonstração: banco de dados ainda não configurado.'));
    return;
  }

  // Primeiro acesso (ou termos novos): o assistente vem antes de tudo
  if (logado && precisaBoasVindas() && !rota.publica && rota.caminho !== '/boas-vindas') {
    location.hash = '#/boas-vindas';
    return;
  }
  if (logado && rota.caminho === '/boas-vindas' && !precisaBoasVindas()) {
    location.hash = '#/';
    return;
  }

  // Rota protegida por permissão
  if (rota.permissao && !pode(...rota.permissao)) {
    location.hash = '#/';
    return;
  }

  const conteudo = h('main', { class: 'conteudo', id: 'conteudo', tabindex: '-1' });
  // Sem login, o "voltar" leva para a tela de entrada
  const voltar = logado ? rota.voltar?.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(params[k] ?? '')) ?? null : '/';
  const cabecalho = h('header', { class: 'topo' },
    voltar
      ? h('a', { class: 'topo-voltar', href: '#' + voltar, 'aria-label': 'Voltar' }, icone('voltar', 26))
      : h('img', { class: 'topo-logo', src: publico('simbolo.png'), alt: '', width: 32, height: 26 }),
    h('h1', { class: 'topo-titulo' }, rota.aba === 'inicio' && !rota.voltar ? app.nome : (TITULOS_SECAO[params.secao] ?? rota.titulo)),
    !logado && h('a', { class: 'topo-entrar', href: '#/' }, 'Entrar'),
  );

  // Navegação: no celular, abas embaixo; no computador (CSS), menu lateral com a gestão
  const linkNav = (href: string, nomeIcone: string, rotulo: string, atual: boolean, classe = 'aba') =>
    h('a', { class: classe, href, 'aria-current': atual ? 'page' : undefined }, icone(nomeIcone, 24), h('span', null, rotulo));
  const grupos = logado ? gruposDoMenu() : [];
  const atual = itemAtual(grupos, caminho);
  // Grupos que abrem e fecham: vale o que a pessoa escolheu; o da tela aberta sempre aparece
  // (sem escolha: Comunidade aberta para quem não tem gestão; com gestão, tudo fechado cabe na tela)
  const abertos = lerGruposAbertos();
  const temGestao = grupos.some((g) => g.gestao);
  const grupoLateral = (g: GrupoMenu) => {
    const d = h('details', { class: 'lateral-grupo so-lateral', open: g.itens.some((i) => i.href === atual) || (abertos[g.id] ?? (g.id === 'comunidade' && !temGestao)) },
      h('summary', null, h('span', null, g.titulo), icone('seta', 16)),
      g.itens.map((i) => linkNav(i.href, i.icone, i.titulo, i.href === atual, 'aba so-lateral')));
    d.querySelector('summary')!.addEventListener('click', () => guardarGrupoAberto(g.id, !(d as HTMLDetailsElement).open));
    return d;
  };
  const eu = estado.pessoa;
  const nav = logado && eu && rota.caminho !== '/boas-vindas' &&
    h('nav', { class: 'abas', 'aria-label': 'Navegação principal' },
      h('a', { class: 'lateral-marca so-lateral', href: '#/' },
        h('img', { src: publico('simbolo.png'), alt: '', width: 40, height: 33 }),
        h('span', null, app.nome),
      ),
      ABAS.map((a) => linkNav(a.href, a.id, a.rotulo, rota.aba === a.id, a.id === 'mais' ? 'aba so-celular' : 'aba')),
      grupos.filter((g) => !g.gestao).map(grupoLateral),
      temGestao && h('p', { class: 'lateral-titulo so-lateral' }, 'Gestão'),
      grupos.filter((g) => g.gestao).map(grupoLateral),
      h('a', { class: 'lateral-perfil so-lateral', href: '#/perfil' },
        avatar(eu, 36),
        h('span', null, h('strong', null, eu.nome || 'Meu perfil'), h('small', null, nomePapel(eu.papel))),
      ),
    );

  const rolagem = raiz.querySelector('nav.abas')?.scrollTop ?? 0;
  trocar(raiz, 
    h('a', { class: 'pular', href: '#conteudo', onclick: (e: Event) => { e.preventDefault(); conteudo.focus(); } }, 'Pular para o conteúdo'),
    cabecalho,
    conteudo,
    nav || null,
  );
  raiz.classList.toggle('com-abas', Boolean(nav));
  if (nav) nav.scrollTop = rolagem; // a barra lateral não volta ao topo a cada tela
  document.title = `${rota.titulo} · ${app.nome}`;
  window.scrollTo(0, 0);
  await rota.render(conteudo, params);
}

window.addEventListener('hashchange', desenhar);
// Toque numa notificação com o app já aberto: o service worker pede para abrir a tela certa
navigator.serviceWorker?.addEventListener('message', (e) => {
  const url = e.data?.tipo === 'abrir' && typeof e.data.url === 'string' ? new URL(e.data.url) : null;
  if (url && url.origin === location.origin) location.hash = url.hash || '#/';
});
aoMudarSessao(desenhar);

// ---------------------------------------------------------------------
// Atualização do app (service worker)
// ---------------------------------------------------------------------
const atualizarSW = registerSW({
  onNeedRefresh() {
    const faixa = h('div', { class: 'faixa-atualizar', role: 'alert' },
      h('span', null, 'Há uma nova versão do app.'),
      h('button', { class: 'botao botao-claro', type: 'button', onclick: (e: Event) => {
        // Mostra que está trabalhando; se a troca demorar (internet fraca), recarrega mesmo assim
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        b.textContent = 'Atualizando…';
        void atualizarSW(true);
        window.setTimeout(() => window.location.reload(), 5000);
      } }, 'Atualizar'),
    );
    document.body.appendChild(faixa);
  },
  onOfflineReady() {
    avisar('Pronto! O app também abre sem internet (para leitura).');
  },
});

window.addEventListener('offline', () => avisar('Você está sem internet. Algumas telas mostram a última versão salva.', 'erro'));

// ---------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------
(async () => {
  marcar('início do código');
  try {
    await iniciarSessao();
  } catch (e) {
    console.error(e);
  }
  marcar('dados da pessoa carregados');
  await desenhar();
  marcar('primeira tela pronta');
  concluirMedicao();
  void enviarFila(); // relatórios guardados no celular sem internet
  void sincronizarPush();
  aoMudarSessao(() => void sincronizarPush());
})();
