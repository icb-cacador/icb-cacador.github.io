// O menu do app em um lugar só: a tela "Mais" (celular) e a barra lateral (computador)
// desenham estes mesmos grupos. Item novo entra aqui e aparece nos dois.
import { publico } from '../nucleos/base/dom';
import { estado, nivelPapel, pode } from '../nucleos/base/sessao';

export interface ItemMenu { href: string; icone: string; titulo: string; descricao?: string }
export interface GrupoMenu { id: string; titulo: string; gestao: boolean; itens: ItemMenu[] }

export function gruposDoMenu(): GrupoMenu[] {
  const membro = nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('membro');
  const pastor = nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('pastor');
  const supervisiona = estado.minhasFuncoes.includes('supervisor') || pode('grupos', 'gerir');
  const item = (mostrar: boolean, href: string, icone: string, titulo: string, descricao?: string): ItemMenu | false =>
    mostrar && { href, icone, titulo, descricao };
  const grupo = (id: string, titulo: string, gestao: boolean, itens: (ItemMenu | false)[]): GrupoMenu =>
    ({ id, titulo, gestao, itens: itens.filter(Boolean) as ItemMenu[] });

  return [
    grupo('comunidade', 'Comunidade', false, [
      item(true, '#/avisos', 'sino', 'Avisos'),
      item(membro, '#/conversas', 'mensagem', 'Conversas'),
      item(true, '#/mural', 'foto', 'Mural', 'Fotos, testemunhos e recados'),
      item(true, '#/oracao', 'conversa', 'Pedidos de oração'),
      item(true, '#/aconselhamento', 'coracao', 'Aconselhamento', 'Peça um horário para conversar com os pastores'),
      item(true, '#/aniversariantes', 'bolo', 'Aniversariantes'),
      item(true, '#/pessoas', 'pessoas', 'Pessoas da igreja'),
    ]),
    grupo('servir', 'Servir', false, [
      item(membro, '#/escalas', 'agenda', 'Minhas escalas', 'Quando você serve, trocas e dias em que não pode'),
      item(membro, '#/planejamento', 'ficha', 'Tarefas dos eventos', 'O que preparar, até quando e com quem'),
      item(true, '#/ministerios', 'estrela', 'Ministérios', 'Onde servir e as suas equipes'),
      item(estado.veLouvor, '#/louvor', 'musica', 'Louvor', 'Músicas, cifras e modo palco'),
      item(estado.veKids, '#/kids', 'kids', 'Kids', 'Sala do dia, entrada e saída'),
      item(estado.veEstudoGC, '#/estudos', 'livro', 'Estudos', 'Material dos Grupos da Casa'),
    ]),
    grupo('conta', 'Minha conta', false, [
      item(true, '#/perfil/familia', 'casa', 'Minha família', 'Cônjuge, filhos e quem pode buscá-los'),
      item(true, '#/configuracoes', 'config', 'Configurações', 'Notificações, tema, tamanho da letra'),
      item(true, '#/instalar', 'instalar', 'Instalar o app'),
      item(true, publico('privacidade.html'), 'escudo', 'Privacidade e termos'),
    ]),
    grupo('cuidado', 'Cuidado', true, [
      item(pastor, '#/aconselhamento/agenda', 'agenda', 'Agenda de aconselhamento', 'Pedidos, horários e dias fechados'),
      item(pode('painel', 'ver'), '#/painel', 'grafico', 'Painel pastoral', 'Metas, cuidado, crescimento e mapa'),
      item(estado.atendeRaizes, '#/raizes', 'coracao', 'Raízes · visitantes', 'Acompanhar quem visitou a igreja'),
      item(estado.atendeRaizes, '#/cartao-visitante', 'ficha', 'QR do cartão do visitante', 'Para o telão e a recepção'),
      item(estado.aprovaTrilho, '#/trilho/aprovacoes', 'crescer', 'Aprovações do Trilho', 'Confirmar passos e aprovar etapas'),
      item(supervisiona, '#/gc/rede', 'gc', 'Minha rede de GCs', 'Relatórios e pessoas sem Grupo da Casa'),
      item(pode('pessoas', 'alterar_papel') || pode('pessoas', 'ver_todas'), '#/gestao/pessoas', 'pessoas', 'Pessoas e papéis', 'Visitante, Membro, Líder, Pastor ou ADM'),
    ]),
    grupo('publicar', 'Publicar', true, [
      item(pode('ministracoes', 'publicar'), '#/gestao/ministracoes', 'sino', 'Mensagem de domingo', 'Esboço, ao vivo e notificação'),
      item(pode('devocional', 'publicar'), '#/gestao/devocional', 'biblia', 'Devocional', 'Escrever e agendar'),
      item(pode('materiais', 'editar'), '#/gestao/material', 'livro', 'Material da semana', 'Estudo dos Grupos da Casa'),
      item(pode('cultura', 'lembretes'), '#/gestao/lembretes-cultura', 'relogio', 'Lembretes de cultura', 'Valor da semana, frases, visão e missão'),
    ]),
    grupo('cultos', 'Cultos e finanças', true, [
      item(estado.veRelatoriosCulto, '#/cultos/relatorios', 'ficha', 'Relatórios de culto', 'Pessoas, visitantes e decisões'),
      item(pode('financeiro', 'conferir'), '#/financeiro/pagamentos', 'dinheiro', 'Pagamentos a conferir', 'Inscrições pagas por Pix'),
    ]),
    grupo('ajustes', 'Ajustes do app', true, [
      item(pode('trilho', 'gerir'), '#/trilho/editar', 'lapis', 'Editar o Trilho', 'Etapas, passos e quem aprova'),
      item(pode('cultura', 'editar'), '#/cultura/editar', 'lapis', 'Editar Nossa Cultura', 'Visão, valores e frases'),
      item(pode('configuracoes', 'editar'), '#/gestao/cadastro', 'ficha', 'Cadastro e privacidade', 'O que cada um vê, bairros, site'),
      item(pode('auditoria', 'ver'), '#/gestao/auditoria', 'escudo', 'Auditoria', 'Quem alterou ou viu o quê'),
    ]),
  ].filter((g) => g.itens.length > 0);
}

/** O item do menu que corresponde à tela aberta (o endereço mais específico vence). */
export function itemAtual(grupos: GrupoMenu[], caminho: string): string | null {
  if (caminho === '/gc/sem-gc') caminho = '/gc/rede';
  return grupos.flatMap((g) => g.itens.map((i) => i.href)).filter((href) => href.startsWith('#/')
    && (caminho === href.slice(1) || caminho.startsWith(href.slice(1) + '/')))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}
