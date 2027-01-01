// Planejamento de eventos: tarefas com responsável e prazo, lista de materiais, programação do dia e modelos.
// Criam: pastores, ADM e líderes de ministério. A equipe do evento vê tudo. As regras ficam no banco.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { ir } from '../base/roteador';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { diaLocal, hojeLocal, quandoEvento } from '../agenda/agenda';
import { avatar } from '../pessoas/telas';
import { diasEntre, GRUPOS, grupoDaTarefa, modeloSugerido, textoDias } from './regras';

interface Pessoa { id: string; nome: string; foto_url: string | null }
interface Tarefa {
  id: string; titulo: string; detalhe: string | null; area: string | null; prazo: string; aceite: 'pendente' | 'aceita' | 'recusada'; recusa: string | null;
  feita: boolean; feita_em: string | null; feita_por: string | null; responsavel: Pessoa | null; responsavel_nome: string | null; ajudantes: Pessoa[]; minha: boolean; ajudo: boolean;
}
interface MinhaTarefa extends Tarefa { plano: string; evento: string; inicio: string }
interface Resumo {
  id: string; evento: string; inicio: string; cancelado: boolean; rascunho: boolean; encerrado: boolean; gere: boolean; coordenador: string | null;
  total: number; feitas: number; atrasadas: number; sem_pessoa: number; proxima: string | null;
}
type Origem = 'temos' | 'comprar' | 'emprestar' | 'doacao';
interface Item { id: string; nome: string; quantidade: string | null; origem: Origem; quem: string | null; pronto: boolean }
interface Momento { hora: string; titulo: string; quem?: string | null }
interface Avaliacao { evento: string; inicio: string; funcionou: string | null; melhorar: string | null }
interface Plano {
  id: string; modelo: string | null; gere: boolean; rascunho: boolean; encerrado: boolean; funcionou: string | null; melhorar: string | null; programa: Momento[];
  data_base: string; data_evento: string; evento: { id: string; titulo: string; inicio: string; fim: string; local: string; cancelado: boolean; tipo: string };
  coordenador: Pessoa | null; ultima: Avaliacao | null; tarefas: Tarefa[]; itens: Item[];
}
interface TarefaModelo { titulo: string; area: string | null; dias: number; detalhe?: string | null }
interface TarefaPreparada extends TarefaModelo { prazo: string; passou: boolean; responsavel: Pessoa | null; responsavel_nome: string | null }
interface Modelo { id: string; nome: string; tarefas: TarefaModelo[]; itens: unknown[]; programa: unknown[] }
interface Area { nome: string; pessoa: Pessoa | null; pessoa_nome: string | null }

const COORDENA = 'Responsável do evento';
const ORIGENS: Record<Origem, string> = { comprar: 'Comprar', temos: 'Já temos', emprestar: 'Emprestar', doacao: 'Doação' };

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const falhou = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('p', null, mensagemDeErro(e)), h('a', { href: '#/planejamento' }, 'Ver os planejamentos')));
const primeiroNome = (n: string) => n.split(' ')[0];
const dataCurta = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).replace('.', '');
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const barra = (feitas: number, total: number) => {
  const pct = total ? Math.round((feitas / total) * 100) : 0;
  return h('div', { class: 'progresso', role: 'progressbar', 'aria-label': 'Tarefas concluídas', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
    h('span', { style: `width:${pct}%` }));
};
const faltam = (inicio: string) => {
  const n = diasEntre(hojeLocal(), diaLocal(inicio));
  return n === 0 ? 'É hoje' : n === 1 ? 'É amanhã' : n > 0 ? `Faltam ${n} dias` : n === -1 ? 'Foi ontem' : `Foi há ${-n} dias`;
};

/** Faz a ação, avisa e redesenha; em erro, devolve o botão */
async function executar(botao: HTMLButtonElement | HTMLInputElement | null, acao: () => Promise<unknown>, ok: string, depois: () => unknown) {
  if (botao) botao.disabled = true;
  try {
    await acao();
    if (ok) avisar(ok);
    await depois();
  } catch (e) {
    if (botao) botao.disabled = false;
    avisar(mensagemDeErro(e), 'erro');
  }
}

interface Escolha { pessoa: Pessoa | null; nome: string | null }
/** Busca de pessoas; com "soNome", aceita alguém sem conta no app */
function seletorPessoa(rotulo: string, inicial: Escolha, soNome: boolean, mudou: (e: Escolha) => void = () => {}) {
  let atual = inicial;
  const mostra = h('div', { class: 'plan-escolhido' });
  const busca = h('input', { type: 'search', 'aria-label': rotulo, placeholder: soNome ? 'Buscar ou escrever um nome' : 'Buscar pelo nome', autocomplete: 'off' });
  const lista = h('ul', { class: 'plan-busca' });
  const escolher = (e: Escolha) => { atual = e; busca.value = ''; trocar(lista); desenhar(); mudou(e); };
  const desenhar = () => {
    const nome = atual.pessoa?.nome ?? atual.nome;
    trocar(mostra, nome ? [atual.pessoa && avatar(atual.pessoa, 32), h('span', null, h('strong', null, nome), !atual.pessoa && h('small', null, 'Sem conta: não recebe avisos')),
      h('button', { type: 'button', class: 'chip-x', 'aria-label': `Tirar ${nome}`, onclick: () => escolher({ pessoa: null, nome: null }) }, '×')]
      : h('span', { class: 'pequeno' }, 'Ninguém ainda'));
  };
  let espera = 0;
  busca.addEventListener('input', () => {
    window.clearTimeout(espera);
    espera = window.setTimeout(async () => {
      const termo = busca.value.trim();
      if (termo.length < 2) return trocar(lista);
      const achados = await rpc<Pessoa[]>('pessoas_para_tarefa', { p_termo: termo }).catch(() => [] as Pessoa[]);
      if (busca.value.trim() !== termo) return;
      trocar(lista, achados.map((p) => h('li', null, h('button', { type: 'button', onclick: () => escolher({ pessoa: p, nome: null }) }, avatar(p, 28), p.nome))),
        soNome && h('li', null, h('button', { type: 'button', onclick: () => escolher({ pessoa: null, nome: termo }) }, icone('lapis', 20), `Usar só o nome “${termo}”`)),
        !soNome && !achados.length && h('li', { class: 'pequeno' }, 'Ninguém com esse nome.'));
    }, 250);
  });
  desenhar();
  return { el: h('div', { class: 'campo' }, h('span', null, rotulo), mostra, busca, lista), valor: () => atual, definir: (e: Escolha) => { atual = e; desenhar(); } };
}

// =====================================================================
// Lista: as minhas tarefas e os eventos
// =====================================================================
export async function telaPlanejamentos(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: { pode_criar: boolean; pode_ajustar: boolean; minhas: MinhaTarefa[]; lista: Resumo[] };
  try { d = await rpc('planejamentos'); } catch (e) { return void falhou(alvo, e); }
  const recarregar = () => telaPlanejamentos(alvo);
  const abertos = d.lista.filter((p) => !p.encerrado && !p.cancelado);
  // O que espera resposta ou vence em duas semanas fica à vista; o resto, recolhido
  const urgente = (t: MinhaTarefa) => diasEntre(hojeLocal(), t.prazo) <= 14 || (t.minha && t.aceite === 'pendente');
  const perto = d.minhas.filter(urgente);
  const longe = d.minhas.filter((t) => !urgente(t));
  const minhas = (ts: MinhaTarefa[]) => h('ul', { class: 'plan-tarefas' }, ts.map((t) => linhaTarefa(t, { gere: false, plano: t.plano, evento: t.evento, recarregar })));
  const antigos = d.lista.filter((p) => p.encerrado || p.cancelado).reverse();
  trocar(alvo,
    d.pode_criar && h('div', { class: 'linha agenda-acoes' },
      d.pode_ajustar ? h('a', { class: 'botao botao-secundario', href: '#/planejamento/ajustes' }, 'Áreas e modelos') : h('span'),
      h('a', { class: 'botao botao-primario', href: '#/planejamento/novo' }, icone('lapis', 18), 'Planejar evento')),
    d.minhas.length > 0 && h('section', { class: 'cartao' }, h('h2', null, 'Minhas tarefas'),
      perto.length ? minhas(perto) : h('p', { class: 'pequeno' }, 'Nada para as próximas duas semanas.'),
      longe.length > 0 && h('details', { class: 'plan-longe' }, h('summary', null, `Mais adiante (${longe.length})`), minhas(longe))),
    !d.minhas.length && !abertos.length && h('section', { class: 'cartao' }, h('h2', null, 'Nenhuma tarefa por aqui'),
      h('p', null, d.pode_criar ? 'Escolha um evento da agenda e o app monta as tarefas com os prazos.' : 'Quando você receber uma tarefa de um evento da igreja, ela aparece aqui.')),
    abertos.length > 0 && h('section', null, h('h2', { class: 'agenda-dia-titulo' }, 'Eventos em preparação'), abertos.map(cartaoPlano)),
    antigos.length > 0 && h('details', { class: 'cartao' }, h('summary', null, `Anteriores (${antigos.length})`), antigos.map((p) =>
      h('p', null, h('a', { href: `#/planejamento/${p.id}` }, p.evento), h('small', { class: 'pequeno' }, ` · ${dataCurta(diaLocal(p.inicio))}${p.cancelado ? ' · Cancelado' : ''}`)))));
}

function cartaoPlano(p: Resumo) {
  return h('a', { class: 'cartao plan-cartao', href: `#/planejamento/${p.id}` },
    h('div', { class: 'linha' }, h('strong', null, p.evento), h('span', { class: `selo${p.rascunho ? ' selo-pendente' : ''}` }, p.rascunho ? 'Rascunho' : faltam(p.inicio))),
    h('small', { class: 'pequeno' }, [dataCurta(diaLocal(p.inicio)), p.coordenador && `Coordena: ${primeiroNome(p.coordenador)}`].filter(Boolean).join(' · ')),
    barra(p.feitas, p.total),
    h('div', { class: 'selos' }, h('small', { class: 'pequeno' }, `${p.feitas} de ${p.total} concluídas`),
      p.atrasadas > 0 && h('span', { class: 'selo selo-atrasado' }, `${p.atrasadas} fora do prazo`),
      p.sem_pessoa > 0 && p.gere && h('span', { class: 'selo selo-pendente' }, `${p.sem_pessoa} sem responsável`)));
}

// ---------------------------------------------------------------------
// Uma tarefa na lista
// ---------------------------------------------------------------------
function linhaTarefa(t: Tarefa, o: { gere: boolean; plano: string; evento?: string; parado?: boolean; rascunho?: boolean; recarregar: () => unknown }) {
  const posso = !o.parado && (o.gere || t.minha || t.ajudo);
  const esperaMim = t.minha && t.aceite === 'pendente' && !t.feita && !o.parado;
  const quem = t.responsavel?.nome ?? t.responsavel_nome;
  const marcar = h('input', { type: 'checkbox', checked: t.feita, disabled: !posso, 'aria-label': `Concluir: ${t.titulo}`, onchange: (e: Event) => {
    const c = e.currentTarget as HTMLInputElement;
    void executar(c, () => rpc('concluir_tarefa_planejamento', { p_id: t.id, p_feita: c.checked }), c.checked ? 'Tarefa concluída.' : 'Tarefa reaberta.', o.recarregar).then(() => { if (c.isConnected) c.checked = t.feita; });
  } });
  const atrasada = !t.feita && t.prazo < hojeLocal();
  const situacao = t.feita ? null : t.aceite === 'recusada' ? h('span', { class: 'selo selo-nao' }, 'Não consegue')
    : !quem ? h('span', { class: 'selo selo-pendente' }, 'Sem responsável') : t.aceite === 'pendente' && !t.minha && o.gere && !o.rascunho ? h('span', { class: 'selo' }, 'Aguardando resposta') : null;
  const resposta = h('div', { class: 'plan-resposta' });
  const perguntar = () => trocar(resposta,
    h('button', { class: 'botao botao-primario botao-pequeno', type: 'button', onclick: (e: Event) => void executar(e.currentTarget as HTMLButtonElement,
      () => rpc('responder_tarefa_planejamento', { p_id: t.id, p_sim: true }), 'Combinado! Você recebe um lembrete 2 dias antes.', o.recarregar) }, 'Consigo'),
    h('button', { class: 'botao botao-secundario botao-pequeno', type: 'button', onclick: recusar }, 'Não consigo'));
  const recusar = () => {
    const motivo = h('input', { type: 'text', maxlength: 300, placeholder: 'Recado para quem coordena (opcional)', 'aria-label': 'Recado para quem coordena' });
    trocar(resposta, motivo,
      h('button', { class: 'botao botao-primario botao-pequeno', type: 'button', onclick: (e: Event) => void executar(e.currentTarget as HTMLButtonElement,
        () => rpc('responder_tarefa_planejamento', { p_id: t.id, p_sim: false, p_motivo: motivo.value }), 'Avisamos quem coordena.', o.recarregar) }, 'Enviar'),
      h('button', { class: 'botao-link', type: 'button', onclick: perguntar }, 'Voltar'));
    motivo.focus();
  };
  if (esperaMim) perguntar();
  return h('li', { class: t.feita ? 'feita' : '' },
    h('label', { class: 'plan-marca' }, marcar),
    h('div', { class: 'plan-texto' },
      o.gere ? h('a', { href: `#/planejamento/${o.plano}/tarefa/${t.id}` }, t.titulo) : o.evento ? h('a', { href: `#/planejamento/${o.plano}` }, t.titulo) : h('strong', null, t.titulo),
      h('small', null, h('span', { class: atrasada ? 'plan-atrasada' : '' }, t.feita ? `Feita${t.feita_por ? ` por ${primeiroNome(t.feita_por)}` : ''}` : `Até ${dataCurta(t.prazo)}`),
        o.evento && ` · ${o.evento}`, !o.evento && quem && ` · ${t.minha ? 'Você' : quem}`, o.evento && t.ajudo && !t.minha && ` · Você ajuda${quem ? ` ${primeiroNome(quem)}` : ''}`),
      !o.evento && t.ajudantes.length > 0 && h('small', null, `Com ${t.ajudantes.map((a) => primeiroNome(a.nome)).join(', ')}`),
      t.detalhe && !t.feita && h('small', { class: 'plan-detalhe' }, t.detalhe),
      t.recusa && h('small', { class: 'plan-detalhe' }, `Recado: ${t.recusa}`),
      situacao && h('div', { class: 'selos' }, situacao),
      esperaMim && resposta));
}

// =====================================================================
// Novo planejamento
// =====================================================================
export async function telaNovoPlanejamento(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let d: { eventos: { id: string; titulo: string; inicio: string; comum: boolean }[]; modelos: { id: string; nome: string }[] };
  try { d = await rpc('eventos_para_planejar'); } catch (e) { return void falhou(alvo, e); }
  if (params.evento && !d.eventos.some((e) => e.id === params.evento)) return void falhou(alvo, { message: 'Este evento já tem um planejamento ou já passou.' });
  if (!d.eventos.length) return void falhou(alvo, { message: 'Não há eventos na agenda sem planejamento.' });

  const opcao = (e: { id: string; titulo: string; inicio: string }) => h('option', { value: e.id, selected: e.id === params.evento }, `${dataCurta(diaLocal(e.inicio))} · ${e.titulo}`);
  const comuns = d.eventos.filter((e) => e.comum);
  const evento = h('select', { required: true }, h('option', { value: '' }, 'Escolha o evento'), h('optgroup', { label: 'Eventos e cultos especiais' }, d.eventos.filter((e) => !e.comum).map(opcao)),
    comuns.length > 0 && h('optgroup', { label: 'Cultos de sempre' }, comuns.map(opcao)));
  const modelo = h('select', null, d.modelos.map((m) => h('option', { value: m.id }, m.nome)), h('option', { value: '' }, 'Começar em branco'));
  const eu = estado.pessoa!;
  const coord = seletorPessoa('Quem coordena', { pessoa: { id: eu.id, nome: eu.nome, foto_url: eu.foto_url ?? null }, nome: null }, false, () => desenharTarefas());
  const lugar = h('div', { 'aria-live': 'polite' });
  const criar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Criar rascunho');
  let tarefas: (TarefaPreparada & { usar: boolean })[] = [];
  let ultima: Avaliacao | null = null;
  let vez = 0;

  const desenharTarefas = () => {
    criar.disabled = !evento.value;
    if (!evento.value) return trocar(lugar);
    const passou = tarefas.filter((t) => t.passou).length;
    const linha = (t: TarefaPreparada & { usar: boolean }) => h('li', null,
      h('label', { class: 'plan-marca' }, h('input', { type: 'checkbox', checked: t.usar, 'aria-label': t.titulo, onchange: (e: Event) => { t.usar = (e.currentTarget as HTMLInputElement).checked; } })),
      h('div', { class: 'plan-texto' }, h('strong', null, t.titulo),
        h('small', null, t.passou ? h('span', { class: 'plan-atrasada' }, `Era até ${dataCurta(t.prazo)}`) : `Até ${dataCurta(t.prazo)}`, ` · ${quemFaz(t)}`)));
    trocar(lugar, ultima && blocoUltima(ultima),
      tarefas.length > 0 && h('section', { class: 'cartao' }, h('h2', null, 'Tarefas'),
        h('p', { class: 'pequeno' }, 'Desmarque o que não precisa. Depois você muda prazos e nomes.'),
        passou > 0 && h('p', { class: 'selo-aviso' }, `${plural(passou, 'tarefa deveria', 'tarefas deveriam')} estar pronta${passou > 1 ? 's' : ''}. Marque só o que ainda falta: o prazo será hoje.`),
        h('ul', { class: 'plan-tarefas' }, tarefas.map(linha))));
  };
  const quemFaz = (t: TarefaPreparada) => {
    if (t.area === COORDENA) return coord.valor().pessoa?.nome ?? 'Sem responsável';
    return t.responsavel?.nome ?? t.responsavel_nome ?? `${t.area ?? 'Geral'}: sem responsável`;
  };
  const preparar = async () => {
    const n = ++vez;
    if (!evento.value || !modelo.value) { tarefas = []; ultima = null; return desenharTarefas(); }
    try {
      const r = await rpc<{ tarefas: TarefaPreparada[]; ultima: Avaliacao | null }>('preparar_planejamento', { p_evento: evento.value, p_modelo: modelo.value });
      if (n !== vez) return;
      tarefas = r.tarefas.map((t) => ({ ...t, usar: !t.passou }));
      ultima = r.ultima;
      desenharTarefas();
    } catch (e) { trocar(lugar, h('p', { class: 'erro' }, mensagemDeErro(e))); }
  };
  const sugerir = () => {
    const e = d.eventos.find((x) => x.id === evento.value);
    const nome = e && modeloSugerido(e.titulo, d.modelos.map((m) => m.nome));
    modelo.value = d.modelos.find((m) => m.nome === nome)?.id ?? '';
  };
  evento.addEventListener('change', () => { sugerir(); void preparar(); });
  modelo.addEventListener('change', () => void preparar());

  trocar(alvo, h('form', { class: 'plan-corpo', onsubmit: (ev: Event) => {
    ev.preventDefault();
    const c = coord.valor().pessoa;
    if (!c) return avisar('Escolha quem coordena o evento.', 'erro');
    void executar(criar, async () => {
      const id = await rpc<string>('criar_planejamento', { p_evento: evento.value, p_modelo: modelo.value || null, p_coordenador: c.id,
        p_tarefas: tarefas.filter((t) => t.usar).map((t) => ({ titulo: t.titulo, detalhe: t.detalhe, area: t.area, prazo: t.passou ? hojeLocal() : t.prazo,
          responsavel_id: t.area === COORDENA ? c.id : t.responsavel?.id, responsavel_nome: t.area === COORDENA ? null : t.responsavel_nome })) });
      ir(`/planejamento/${id}`);
    }, 'Rascunho criado. Ninguém foi avisado ainda.', () => {});
  } },
  h('section', { class: 'cartao' }, h('label', { class: 'campo' }, 'Evento da agenda', evento), h('label', { class: 'campo' }, 'Modelo de tarefas', modelo), coord.el),
  lugar, criar));
  sugerir();
  await preparar();
}

function blocoUltima(u: Avaliacao) {
  return h('section', { class: 'cartao cartao-azul' }, h('span', { class: 'rotulo' }, 'Da última vez'),
    h('p', { class: 'pequeno' }, `${u.evento}, ${dataCurta(diaLocal(u.inicio))}`),
    u.funcionou && h('p', null, h('strong', null, 'Funcionou: '), u.funcionou), u.melhorar && h('p', null, h('strong', null, 'Melhorar: '), u.melhorar));
}

// =====================================================================
// Um planejamento
// =====================================================================
type Aba = 'tarefas' | 'lista' | 'programa' | 'avaliacao';
const abas = new Map<string, Aba>();

export async function telaPlanejamento(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let p: Plano;
  try { p = await rpc<Plano>('planejamento', { p_id: params.id }); } catch (e) { return void falhou(alvo, e); }
  const recarregar = () => telaPlanejamento(alvo, params);
  const parado = p.encerrado || p.evento.cancelado;
  const feitas = p.tarefas.filter((t) => t.feita).length;
  const jaFoi = new Date(p.evento.inicio) < new Date();
  const conta = (t: string, n: number) => (n ? `${t} (${n})` : t);
  const opcoes: [Aba, string][] = [['tarefas', 'Tarefas'], ['lista', conta('Lista', p.itens.filter((i) => !i.pronto).length)], ['programa', 'Programação'],
    ...(jaFoi || p.funcionou || p.melhorar ? [['avaliacao', 'Avaliação'] as [Aba, string]] : [])];
  let aba = abas.get(p.id) ?? 'tarefas';
  if (!opcoes.some(([a]) => a === aba)) aba = 'tarefas';
  const corpo = h('div', { class: 'plan-corpo' });
  const chips = h('div', { class: 'chips chips-rolagem', role: 'tablist' });
  const desenhar = () => {
    trocar(chips, opcoes.map(([a, nome]) => h('button', { type: 'button', role: 'tab', class: 'chip' + (a === aba ? ' ativo' : ''), 'aria-selected': String(a === aba),
      onclick: () => { aba = a; abas.set(p.id, a); desenhar(); } }, nome)));
    trocar(corpo, aba === 'tarefas' ? abaTarefas(p, parado, recarregar) : aba === 'lista' ? abaLista(p, parado, recarregar)
      : aba === 'programa' ? abaPrograma(p, parado, recarregar) : abaAvaliacao(p, recarregar));
  };
  desenhar();
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' }, h('h2', null, p.evento.titulo), h('span', { class: `selo${p.evento.cancelado ? ' selo-nao' : ''}` }, p.evento.cancelado ? 'Cancelado' : p.encerrado ? 'Encerrado' : faltam(p.evento.inicio))),
      h('p', { class: 'evento-linha' }, icone('relogio', 18), h('a', { href: `#/agenda/${p.evento.id}` }, quandoEvento(p.evento.inicio, p.evento.fim))),
      p.evento.local && h('p', { class: 'evento-linha' }, icone('casa', 18), h('span', null, p.evento.local)),
      p.coordenador && h('p', { class: 'evento-linha' }, icone('pessoas', 18), h('span', null, `Coordena: ${p.coordenador.nome}`)),
      p.tarefas.length > 0 && [barra(feitas, p.tarefas.length), h('small', { class: 'pequeno' }, `${feitas} de ${p.tarefas.length} tarefas concluídas`)]),
    p.gere && !parado && p.data_base !== p.data_evento && avisoDeData(p, recarregar),
    p.gere && !parado && p.rascunho && avisoRascunho(p, recarregar),
    p.gere && !jaFoi && p.ultima && (p.rascunho ? blocoUltima(p.ultima) : h('details', { class: 'plan-ultima' }, h('summary', null, 'Ver o que aprendemos da última vez'), blocoUltima(p.ultima))),
    chips, corpo,
    p.gere && gestao(p, recarregar));
}

function avisoRascunho(p: Plano, recarregar: () => unknown) {
  const pessoas = new Set(p.tarefas.filter((t) => !t.feita && t.responsavel && !t.minha).map((t) => t.responsavel!.id)).size;
  const sem = p.tarefas.filter((t) => !t.responsavel && !t.responsavel_nome).length;
  return h('section', { class: 'cartao cartao-borda' }, h('h2', null, 'Rascunho: só você e os pastores veem'),
    h('p', null, sem ? `${plural(sem, 'tarefa está', 'tarefas estão')} sem responsável. Toque em cada uma para escolher.` : 'Confira os nomes e os prazos.',
      ' Ao avisar, cada pessoa recebe uma notificação só, com todas as suas tarefas.'),
    h('button', { class: 'botao botao-primario', type: 'button', onclick: (e: Event) => {
      if (!confirm(pessoas ? `Avisar ${plural(pessoas, 'pessoa', 'pessoas')} agora?` : 'Ninguém com conta recebeu tarefas. Liberar o planejamento mesmo assim?')) return;
      void executar(e.currentTarget as HTMLButtonElement, () => rpc('avisar_equipe_planejamento', { p_id: p.id }), 'Pronto! A equipe foi avisada.', recarregar);
    } }, 'Avisar a equipe'));
}

function avisoDeData(p: Plano, recarregar: () => unknown) {
  const n = diasEntre(p.data_base, p.data_evento);
  const abertas = p.tarefas.filter((t) => !t.feita);
  const mover = (d: string) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
  const acao = (mudar: boolean, ok: string) => (e: Event) => void executar(e.currentTarget as HTMLButtonElement, () => rpc('ajustar_prazos_planejamento', { p_id: p.id, p_mudar: mudar }), ok, recarregar);
  return h('section', { class: 'cartao cartao-borda' }, h('h2', null, 'A data do evento mudou'),
    h('p', null, `De ${dataCurta(p.data_base)} para ${dataCurta(p.data_evento)}. Quer mudar os prazos junto?`),
    abertas.length > 0 && h('details', { class: 'plan-novos-prazos' }, h('summary', null, 'Ver os novos prazos'), h('ul', { class: 'plan-datas' }, abertas.map((t) =>
      h('li', null, h('span', null, t.titulo), h('small', null, `${dataCurta(t.prazo)} → `, h('strong', null, dataCurta(mover(t.prazo)))))))),
    h('div', { class: 'linha linha-botoes' },
      h('button', { class: 'botao botao-primario', type: 'button', onclick: acao(true, 'Prazos atualizados.') }, 'Mudar os prazos'),
      h('button', { class: 'botao-link', type: 'button', onclick: acao(false, 'Os prazos ficaram como estavam.') }, 'Manter como estão')));
}

function abaTarefas(p: Plano, parado: boolean, recarregar: () => unknown) {
  const minhas = p.tarefas.filter((t) => t.minha || t.ajudo);
  const lugar = h('div', { class: 'plan-corpo' });
  let so = false;
  const desenhar = () => {
    const lista = so ? minhas : p.tarefas;
    const hoje = hojeLocal();
    trocar(lugar, GRUPOS.map(([g, nome]) => {
      const ts = lista.filter((t) => grupoDaTarefa(t, hoje, p.data_base) === g);
      if (!ts.length) return null;
      const ul = h('ul', { class: 'plan-tarefas' }, ts.map((t) => linhaTarefa(t, { gere: p.gere && !parado, plano: p.id, parado, rascunho: p.rascunho, recarregar })));
      return g === 'feitas' ? h('details', { class: 'cartao', open: ts.length === lista.length }, h('summary', null, `${nome} (${ts.length})`), ul)
        : h('section', { class: 'cartao' }, h('h3', { class: g === 'atrasadas' ? 'plan-atrasada' : '' }, nome), ul);
    }), !lista.length && h('p', { class: 'vazio' }, 'Nenhuma tarefa ainda.'));
  };
  desenhar();
  return h('div', null,
    h('div', { class: 'linha plan-acoes' },
      minhas.length > 0 && minhas.length < p.tarefas.length ? h('label', { class: 'checkbox checkbox-pequeno' }, h('input', { type: 'checkbox', onchange: (e: Event) => { so = (e.currentTarget as HTMLInputElement).checked; desenhar(); } }), 'Só as minhas') : h('span'),
      p.gere && !parado && h('a', { class: 'botao botao-secundario botao-pequeno', href: `#/planejamento/${p.id}/tarefa/nova` }, '+ Nova tarefa')),
    lugar);
}

function abaLista(p: Plano, parado: boolean, recarregar: () => unknown) {
  const origens = (atual?: Origem) => h('select', { 'aria-label': 'De onde vem' }, Object.entries(ORIGENS).map(([k, n]) => h('option', { value: k, selected: k === atual }, n)));
  const formulario = (i: Item | null, fechar?: () => void) => {
    const nome = h('input', { type: 'text', maxlength: 120, required: true, placeholder: 'Ex.: Copos', 'aria-label': 'Item', value: i?.nome ?? '' });
    const qtd = h('input', { type: 'text', maxlength: 40, placeholder: 'Quanto', 'aria-label': 'Quantidade', value: i?.quantidade ?? '' });
    const quem = h('input', { type: 'text', maxlength: 80, placeholder: 'Quem traz', 'aria-label': 'Quem traz', value: i?.quem ?? '' });
    const origem = origens(i?.origem);
    const b = h('button', { class: 'botao botao-secundario botao-pequeno', type: 'submit' }, i ? 'Salvar' : 'Incluir');
    return h('form', { class: 'plan-item-form', onsubmit: (e: Event) => { e.preventDefault(); void executar(b, () => rpc('salvar_item_planejamento', { p_plano: p.id, p_id: i?.id ?? null,
      p_dados: { nome: nome.value, quantidade: qtd.value, quem: quem.value, origem: origem.value } }), '', recarregar); } },
    nome, h('div', { class: 'plan-item-campos' }, qtd, origem, quem), h('div', { class: 'linha linha-botoes' }, b,
      i && h('button', { class: 'botao-link', type: 'button', onclick: fechar }, 'Voltar'),
      i && h('button', { class: 'botao-link perigo', type: 'button', onclick: (e: Event) => void executar(e.currentTarget as HTMLButtonElement, () => rpc('apagar_item_planejamento', { p_id: i.id }), 'Item retirado.', recarregar) }, 'Tirar da lista')));
  };
  const linha = (i: Item) => {
    const li = h('li', { class: i.pronto ? 'feita' : '' });
    const normal = () => trocar(li,
      h('label', { class: 'plan-marca' }, h('input', { type: 'checkbox', checked: i.pronto, disabled: parado, 'aria-label': `Pronto: ${i.nome}`, onchange: (e: Event) => {
        const c = e.currentTarget as HTMLInputElement; void executar(c, () => rpc('marcar_item_planejamento', { p_id: i.id, p_pronto: c.checked }), '', recarregar); } })),
      h('div', { class: 'plan-texto' }, h('strong', null, i.nome, i.quantidade && ` · ${i.quantidade}`), i.quem && h('small', null, i.quem)),
      !parado && h('button', { class: 'botao-icone', type: 'button', 'aria-label': `Editar ${i.nome}`, onclick: () => trocar(li, formulario(i, normal)) }, icone('lapis', 18)));
    normal();
    return li;
  };
  return h('div', { class: 'plan-corpo' },
    (Object.keys(ORIGENS) as Origem[]).map((o) => {
      const itens = p.itens.filter((i) => i.origem === o).sort((a, b) => Number(a.pronto) - Number(b.pronto));
      return itens.length ? h('section', { class: 'cartao' }, h('h3', null, ORIGENS[o]), h('ul', { class: 'plan-tarefas' }, itens.map(linha))) : null;
    }),
    !p.itens.length && h('p', { class: 'vazio' }, 'A lista está vazia.'),
    !parado && h('section', { class: 'cartao' }, h('h3', null, 'Incluir na lista'), formulario(null)));
}

function abaPrograma(p: Plano, parado: boolean, recarregar: () => unknown) {
  const lugar = h('section', { class: 'cartao' });
  const ver = () => trocar(lugar,
    p.programa.length ? h('ol', { class: 'plan-programa' }, p.programa.map((m) => h('li', null, h('strong', null, m.hora.replace(/^0/, '').replace(':00', 'h').replace(':', 'h')),
      h('span', null, m.titulo, m.quem && h('small', null, m.quem)))))
      : h('p', { class: 'vazio' }, 'Os horários do dia, da montagem à limpeza.'),
    p.evento.tipo === 'culto' && h('p', { class: 'pequeno' }, 'A ordem do culto fica no ', h('a', { href: `#/agenda/${p.evento.id}/roteiro` }, 'roteiro'), '. Aqui entram a montagem, a recepção e o que vem depois.'),
    p.gere && !parado && h('button', { class: 'botao botao-secundario', type: 'button', onclick: editar }, p.programa.length ? 'Editar' : 'Montar a programação'));
  const editar = () => {
    const ul = h('ul', { class: 'plan-programa-form' });
    const nova = (m?: Momento) => {
      const li = h('li', null, h('input', { type: 'time', value: m?.hora ?? '', 'aria-label': 'Horário' }), h('input', { type: 'text', maxlength: 120, value: m?.titulo ?? '', placeholder: 'O que acontece', 'aria-label': 'O que acontece' }),
        h('button', { class: 'chip-x', type: 'button', 'aria-label': 'Tirar', onclick: () => li.remove() }, '×'), h('input', { type: 'text', maxlength: 80, value: m?.quem ?? '', placeholder: 'Quem (opcional)', 'aria-label': 'Quem' }));
      ul.append(li);
    };
    (p.programa.length ? p.programa : [undefined, undefined, undefined]).forEach((m) => nova(m));
    trocar(lugar, ul, h('button', { class: 'botao-link', type: 'button', onclick: () => nova() }, '+ Outro horário'), h('div', { class: 'linha linha-botoes' },
      h('button', { class: 'botao botao-primario', type: 'button', onclick: (e: Event) => {
        const programa = [...ul.children].map((li) => { const [hora, titulo, quem] = [...li.querySelectorAll('input')].map((i) => i.value.trim()); return { hora, titulo, quem }; });
        if (programa.some((m) => Boolean(m.hora) !== Boolean(m.titulo))) return avisar('Cada linha precisa do horário e do que acontece.', 'erro');
        void executar(e.currentTarget as HTMLButtonElement, () => rpc('salvar_programa_planejamento', { p_id: p.id, p_programa: programa }), 'Programação salva.', recarregar);
      } }, 'Salvar'), h('button', { class: 'botao-link', type: 'button', onclick: ver }, 'Voltar')));
  };
  ver();
  return lugar;
}

function abaAvaliacao(p: Plano, recarregar: () => unknown) {
  if (!p.gere) return h('section', { class: 'cartao' }, p.funcionou && h('p', null, h('strong', null, 'Funcionou: '), p.funcionou), p.melhorar && h('p', null, h('strong', null, 'Melhorar: '), p.melhorar),
    !p.funcionou && !p.melhorar && h('p', { class: 'vazio' }, 'Quem coordena ainda não escreveu a avaliação.'));
  const a = h('textarea', { rows: 3, maxlength: 1000 }, p.funcionou ?? '');
  const b = h('textarea', { rows: 3, maxlength: 1000 }, p.melhorar ?? '');
  const salvar = (encerrar: boolean, ok: string) => (e: Event) => {
    const abertas = p.tarefas.filter((t) => !t.feita).length;
    if (encerrar && !p.encerrado && abertas && !confirm(`${plural(abertas, 'tarefa ainda está aberta', 'tarefas ainda estão abertas')}. Encerrar mesmo assim?`)) return;
    void executar(e.currentTarget as HTMLButtonElement, () => rpc('encerrar_planejamento', { p_id: p.id, p_encerrar: encerrar, p_funcionou: a.value, p_melhorar: b.value }), ok, recarregar);
  };
  return h('section', { class: 'cartao' }, h('p', { class: 'pequeno' }, 'Uma conversa de 15 minutos com a equipe. O que ficar aqui aparece no próximo evento igual.'),
    h('label', { class: 'campo' }, 'O que funcionou?', a), h('label', { class: 'campo' }, 'O que melhorar na próxima?', b),
    h('div', { class: 'linha linha-botoes' }, p.encerrado
      ? [h('button', { class: 'botao botao-primario', type: 'button', onclick: salvar(true, 'Avaliação salva.') }, 'Salvar'), h('button', { class: 'botao-link', type: 'button', onclick: salvar(false, 'Planejamento reaberto.') }, 'Reabrir')]
      : [h('button', { class: 'botao botao-primario', type: 'button', onclick: salvar(true, 'Planejamento encerrado. Obrigado por servir!') }, 'Salvar e encerrar'), h('button', { class: 'botao-link', type: 'button', onclick: salvar(false, 'Avaliação salva.') }, 'Só salvar')]));
}

function gestao(p: Plano, recarregar: () => unknown) {
  const pastor = ['pastor', 'adm'].includes(estado.pessoa?.papel ?? '');
  const coord = seletorPessoa('Quem coordena', { pessoa: p.coordenador, nome: null }, false, (e) => {
    if (e.pessoa && e.pessoa.id !== p.coordenador?.id) void executar(null, () => rpc('trocar_coordenador_planejamento', { p_id: p.id, p_pessoa: e.pessoa!.id }), `${primeiroNome(e.pessoa.nome)} agora coordena.`, recarregar);
  });
  const juntar = h('select', { 'aria-label': 'Modelo para juntar' }, h('option', { value: '' }, 'Escolha um modelo'));
  const lugarJuntar = h('div', { class: 'linha-form' }, juntar, h('button', { class: 'botao botao-secundario botao-pequeno', type: 'button', onclick: (e: Event) => {
    if (!juntar.value) return avisar('Escolha o modelo que quer juntar.', 'erro');
    void executar(e.currentTarget as HTMLButtonElement, async () => {
      const r = await rpc<{ tarefas: TarefaPreparada[] }>('preparar_planejamento', { p_evento: p.evento.id, p_modelo: juntar.value });
      await rpc('incluir_tarefas_planejamento', { p_id: p.id, p_tarefas: r.tarefas.filter((t) => !t.passou).map((t) => ({ titulo: t.titulo, detalhe: t.detalhe, area: t.area, prazo: t.prazo,
        responsavel_id: t.area === COORDENA ? p.coordenador?.id : t.responsavel?.id, responsavel_nome: t.area === COORDENA ? null : t.responsavel_nome })) });
    }, 'Tarefas incluídas.', recarregar);
  } }, 'Juntar'));
  const detalhes = h('details', { class: 'cartao', ontoggle: async () => {
    if (!detalhes.open || juntar.options.length > 1 || !podeCriar) return;
    const d = await rpc<{ modelos: Modelo[] }>('ajustes_planejamento').catch(() => null);
    d?.modelos.forEach((m) => juntar.append(h('option', { value: m.id }, m.nome)));
  } }, h('summary', null, 'Ajustes do planejamento'));
  const podeCriar = pastor || estado.minhasFuncoes.some((f) => f === 'lider' || f === 'colider');
  detalhes.append(
    coord.el,
    ...(podeCriar && !p.encerrado ? [h('div', { class: 'campo' }, h('span', null, 'Juntar tarefas de outro modelo'), h('small', { class: 'ajuda' }, 'Ex.: a Mesa da Fartura no mesmo domingo.'), lugarJuntar)] : []),
    h('div', { class: 'linha linha-botoes' },
      pastor && p.tarefas.length > 0 ? h('button', { class: 'botao botao-secundario', type: 'button', onclick: (e: Event) => {
        const nome = prompt('Nome do modelo. Se já existir um com esse nome, ele é substituído.', p.modelo ?? p.evento.titulo)?.trim();
        if (nome) void executar(e.currentTarget as HTMLButtonElement, () => rpc('planejamento_como_modelo', { p_id: p.id, p_nome: nome }), 'Modelo salvo.', recarregar);
      } }, 'Salvar como modelo') : '',
      h('button', { class: 'botao-link perigo', type: 'button', onclick: (e: Event) => {
        if (!confirm('Apagar este planejamento, com as tarefas e a lista? O evento continua na agenda.')) return;
        void executar(e.currentTarget as HTMLButtonElement, () => rpc('apagar_planejamento', { p_id: p.id }), 'Planejamento apagado.', () => ir('/planejamento'));
      } }, 'Apagar planejamento')));
  return detalhes;
}

// =====================================================================
// Criar ou mudar uma tarefa (quem coordena)
// =====================================================================
export async function telaTarefaPlanejamento(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let p: Plano; let areas: Area[] = [];
  try {
    p = await rpc<Plano>('planejamento', { p_id: params.id });
    areas = await rpc<{ areas: Area[] }>('ajustes_planejamento').then((r) => r.areas).catch(() => []);
  } catch (e) { return void falhou(alvo, e); }
  const t = params.tarefa === 'nova' ? null : p.tarefas.find((x) => x.id === params.tarefa);
  if (t === undefined || !p.gere) return void ir(`/planejamento/${p.id}`);

  const titulo = h('textarea', { rows: 2, maxlength: 200, required: true, placeholder: 'Ex.: Comprar o café' }, t?.titulo ?? '');
  const prazo = h('input', { type: 'date', required: true, value: t?.prazo ?? '' });
  const conta = h('small', { class: 'ajuda' });
  const contar = () => { conta.textContent = prazo.value ? (prazo.value === p.data_base ? 'No dia do evento' : `${textoDias(diasEntre(p.data_base, prazo.value))} do evento`) : `O evento é em ${dataCurta(p.data_evento)}`; };
  prazo.addEventListener('input', contar); contar();
  const area = h('input', { type: 'text', maxlength: 60, list: 'plan-areas', value: t?.area ?? '', placeholder: 'Ex.: Recepção' });
  const detalhe = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Opcional' }, t?.detalhe ?? '');
  const resp = seletorPessoa('Responsável', { pessoa: t?.responsavel ?? null, nome: t?.responsavel_nome ?? null }, true);
  // Área escolhida em tarefa sem dono: já traz quem costuma cuidar dela
  area.addEventListener('change', () => {
    const a = areas.find((x) => x.nome === area.value);
    if (a && !resp.valor().pessoa && !resp.valor().nome) resp.definir({ pessoa: a.pessoa, nome: a.pessoa ? null : a.pessoa_nome });
  });
  let ajudantes = [...(t?.ajudantes ?? [])];
  const lugarAjuda = h('div', { class: 'chips chips-quebra' });
  const desenharAjuda = () => trocar(lugarAjuda, ajudantes.map((a) => h('button', { type: 'button', class: 'chip', 'aria-label': `Tirar ${a.nome}`, onclick: () => { ajudantes = ajudantes.filter((x) => x.id !== a.id); desenharAjuda(); } }, `${a.nome} ×`)));
  const ajuda = seletorPessoa('Quem ajuda (opcional)', { pessoa: null, nome: null }, false, (e) => {
    if (!e.pessoa) return;
    if (!ajudantes.some((x) => x.id === e.pessoa!.id)) ajudantes.push(e.pessoa);
    ajuda.definir({ pessoa: null, nome: null }); desenharAjuda();
  });
  ajuda.el.querySelector('.plan-escolhido')!.replaceWith(lugarAjuda);
  desenharAjuda();
  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar');
  const voltar = () => ir(`/planejamento/${p.id}`);
  trocar(alvo, h('form', { class: 'cartao', onsubmit: (e: Event) => {
    e.preventDefault();
    const r = resp.valor();
    void executar(salvar, () => rpc('salvar_tarefa_planejamento', { p_plano: p.id, p_id: t?.id ?? null, p_dados: { titulo: titulo.value, detalhe: detalhe.value, area: area.value, prazo: prazo.value,
      responsavel_id: r.pessoa?.id ?? null, responsavel_nome: r.nome, ajudantes: ajudantes.map((a) => a.id) } }), 'Tarefa salva.', voltar);
  } },
  h('p', { class: 'rotulo' }, p.evento.titulo),
  t?.aceite === 'recusada' && h('p', { class: 'selo-aviso' }, `${primeiroNome(t.responsavel?.nome ?? 'A pessoa')} não consegue fazer.${t.recusa ? ` Recado: ${t.recusa}` : ''} Escolha outra pessoa.`),
  h('label', { class: 'campo' }, 'O que fazer', titulo), h('label', { class: 'campo' }, 'Até quando', prazo, conta),
  h('label', { class: 'campo' }, 'Área', area), h('datalist', { id: 'plan-areas' }, areas.map((a) => h('option', { value: a.nome }))),
  resp.el, ajuda.el, h('label', { class: 'campo' }, 'Detalhes', detalhe),
  !p.rascunho && h('p', { class: 'pequeno' }, 'Quem for escolhido agora recebe um aviso.'),
  h('div', { class: 'linha linha-botoes' }, salvar, t && h('button', { class: 'botao-link perigo', type: 'button', onclick: (e: Event) => {
    if (confirm('Apagar esta tarefa?')) void executar(e.currentTarget as HTMLButtonElement, () => rpc('apagar_tarefa_planejamento', { p_id: t.id }), 'Tarefa apagada.', voltar);
  } }, 'Apagar'))));
}

// =====================================================================
// Áreas e modelos (pastores e ADM)
// =====================================================================
export async function telaAjustesPlanejamento(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: { pode: boolean; areas: Area[]; modelos: Modelo[] };
  try { d = await rpc('ajustes_planejamento'); } catch (e) { return void falhou(alvo, e); }
  if (!d.pode) return void ir('/planejamento');
  const gravar = (areas: Area[], ok: string) => executar(null, () => rpc('salvar_areas_planejamento', { p_areas: areas.map((a) => ({ nome: a.nome, pessoa_id: a.pessoa?.id ?? null, pessoa_nome: a.pessoa_nome })) }), ok, () => telaAjustesPlanejamento(alvo));
  const linha = (a: Area) => {
    const quem = a.pessoa?.nome ?? a.pessoa_nome;
    const det = h('details', { class: 'plan-area' }, h('summary', null, h('strong', null, a.nome), h('span', { class: quem ? '' : 'pequeno' }, quem ?? 'Escolher')));
    det.append(seletorPessoa(`Responsável: ${a.nome}`, { pessoa: a.pessoa, nome: a.pessoa_nome }, true, (e) => void gravar(d.areas.map((x) => (x === a ? { ...a, pessoa: e.pessoa, pessoa_nome: e.nome } : x)), 'Área atualizada.')).el,
      h('button', { class: 'botao-link perigo', type: 'button', onclick: () => { if (confirm(`Tirar a área ${a.nome}? As tarefas já criadas continuam.`)) void gravar(d.areas.filter((x) => x !== a), 'Área retirada.'); } }, 'Tirar esta área'));
    return det;
  };
  const nova = h('input', { type: 'text', maxlength: 60, placeholder: 'Nova área', 'aria-label': 'Nova área' });
  trocar(alvo,
    h('section', { class: 'cartao' }, h('h2', null, 'Quem cuida de cada área'), h('p', { class: 'pequeno' }, 'Ao planejar um evento, as tarefas já vêm com estes nomes. Dá para trocar em cada evento.'),
      d.areas.map(linha), h('form', { class: 'linha linha-adicionar', onsubmit: (e: Event) => { e.preventDefault(); const nome = nova.value.trim();
        if (nome.length < 2 || d.areas.some((a) => a.nome.toLowerCase() === nome.toLowerCase())) return avisar('Escreva o nome de uma área nova.', 'erro');
        void gravar([...d.areas, { nome, pessoa: null, pessoa_nome: null }], 'Área incluída.'); } }, nova, h('button', { class: 'botao botao-secundario', type: 'submit' }, 'Incluir'))),
    h('section', { class: 'cartao' }, h('div', { class: 'linha' }, h('h2', null, 'Modelos'), h('a', { class: 'botao botao-secundario botao-pequeno', href: '#/planejamento/modelo/novo' }, '+ Novo modelo')),
      h('ul', { class: 'lista-simples' }, d.modelos.map((m) => h('li', null, h('a', { href: `#/planejamento/modelo/${m.id}` }, m.nome), h('small', { class: 'pequeno' }, plural(m.tarefas.length, 'tarefa', 'tarefas')))))));
}

export async function telaModeloPlanejamento(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let d: { pode: boolean; areas: Area[]; modelos: Modelo[] };
  try { d = await rpc('ajustes_planejamento'); } catch (e) { return void falhou(alvo, e); }
  const m = d.modelos.find((x) => x.id === params.id);
  if (!d.pode || (!m && params.id !== 'novo')) return void ir('/planejamento/ajustes');
  const nome = h('input', { type: 'text', maxlength: 80, required: true, value: m?.nome ?? '', placeholder: 'Ex.: Retiro' });
  const ul = h('ul', { class: 'plan-modelo' });
  const nomesAreas = [COORDENA, ...d.areas.map((a) => a.nome)];
  const nova = (t?: TarefaModelo) => {
    const opcoes = t?.area && !nomesAreas.includes(t.area) ? [...nomesAreas, t.area] : nomesAreas;
    const li = h('li', { dataset: { detalhe: t?.detalhe ?? '' } },
      h('textarea', { rows: 1, maxlength: 200, 'aria-label': 'O que fazer', placeholder: 'O que fazer' }, t?.titulo ?? ''),
      h('button', { class: 'chip-x', type: 'button', 'aria-label': 'Tirar tarefa', onclick: () => li.remove() }, '×'),
      h('div', { class: 'plan-modelo-quando' },
        h('input', { type: 'number', min: 0, max: 365, inputmode: 'numeric', value: Math.abs(t?.dias ?? -7), 'aria-label': 'Quantos dias' }),
        h('select', { 'aria-label': 'Antes ou depois' }, h('option', { value: '-1', selected: (t?.dias ?? -7) <= 0 }, 'antes'), h('option', { value: '1', selected: (t?.dias ?? -7) > 0 }, 'depois')),
        h('select', { 'aria-label': 'Área' }, opcoes.map((a) => h('option', { value: a, selected: a === (t?.area ?? COORDENA) }, a)))));
    ul.append(li);
    return li;
  };
  (m?.tarefas ?? [undefined]).forEach((t) => nova(t));
  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar modelo');
  const voltar = () => ir('/planejamento/ajustes');
  trocar(alvo, h('form', { class: 'cartao', onsubmit: (e: Event) => {
    e.preventDefault();
    const tarefas = [...ul.children].map((li) => { const [lado, area] = [...li.querySelectorAll('select')].map((s) => s.value);
      return { titulo: li.querySelector('textarea')!.value, detalhe: (li as HTMLElement).dataset.detalhe, area, dias: Math.round(Number(li.querySelector('input')!.value) || 0) * Number(lado) }; });
    void executar(salvar, () => rpc('salvar_modelo_planejamento', { p_id: m?.id ?? null, p_nome: nome.value, p_tarefas: tarefas }), 'Modelo salvo. Vale para os próximos planejamentos.', voltar);
  } },
  h('label', { class: 'campo' }, 'Nome do modelo', nome), h('p', { class: 'pequeno' }, 'Em cada tarefa: quantos dias antes ou depois do evento, e a área. Use 0 para o próprio dia.'), ul,
  h('button', { class: 'botao-link', type: 'button', onclick: () => nova().querySelector('textarea')!.focus() }, '+ Adicionar tarefa'),
  h('div', { class: 'linha linha-botoes' }, salvar, m && h('button', { class: 'botao-link perigo', type: 'button', onclick: (e: Event) => {
    if (confirm(`Apagar o modelo ${m.nome}? Os planejamentos já criados continuam.`)) void executar(e.currentTarget as HTMLButtonElement, () => rpc('apagar_modelo_planejamento', { p_id: m.id }), 'Modelo apagado.', voltar);
  } }, 'Apagar modelo'))));
}

// =====================================================================
// Início e página do evento
// =====================================================================
export async function cartaoPlanejamentoInicio(): Promise<HTMLElement | null> {
  const n = await rpc<{ responder: number; atrasadas: number; proximas: number; recusadas: number }>('planejamento_pendentes');
  const partes = [n.responder && plural(n.responder, 'espera a sua resposta', 'esperam a sua resposta'), n.atrasadas && `${n.atrasadas} fora do prazo`,
    n.proximas && `${n.proximas} para os próximos dias`, n.recusadas && plural(n.recusadas, 'precisa de outra pessoa', 'precisam de outra pessoa')].filter(Boolean);
  return partes.length ? h('a', { class: 'cartao-link', href: '#/planejamento' }, icone('ficha', 26),
    h('div', null, h('strong', null, 'Tarefas dos eventos'), h('p', { class: 'pequeno' }, partes.join(', ') + '.')), icone('seta', 20)) : null;
}

export async function secaoPlanejamentoEvento(e: { id: string; inicio: string; cancelado: boolean }): Promise<HTMLElement | null> {
  const r = await rpc<{ id: string | null; pode_criar: boolean }>('planejamento_do_evento', { p_evento: e.id });
  const criar = r.pode_criar && !e.cancelado && new Date(e.inicio) > new Date();
  if (!r.id && !criar) return null;
  return h('a', { class: 'cartao cartao-link', href: r.id ? `#/planejamento/${r.id}` : `#/planejamento/novo/${e.id}` }, icone('ficha', 26),
    h('div', null, h('strong', null, r.id ? 'Planejamento' : 'Planejar este evento'), h('p', { class: 'pequeno' }, r.id ? 'Tarefas, lista e programação do dia' : 'Tarefas com prazo e responsável')), icone('seta', 20));
}
