// Agenda: cultos fixos (geram as datas sozinhos), eventos e o encontro dos grupos de que a pessoa participa.
// Criam eventos: pastores, ADM e líderes de ministério/equipe. Cultos fixos: pastores e ADM.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nivelPapel } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';
import { secaoRelatorioCulto } from './relatorio';
import { secaoEscalaCulto } from '../escalas/escalas';
import { secaoPlanejamentoEvento } from '../planejamento/planejamento';
import { camposInscricao, configInscricao, secaoInscricao } from './inscricoes';

type Proposito = 'missoes' | 'adoracao' | 'comunhao' | 'discipulado' | 'servico';
interface ItemAgenda {
  id: string; origem: 'evento' | 'grupo'; tipo: 'culto' | 'reuniao' | 'evento'; titulo: string; inicio: string; fim: string;
  local: string; proposito: Proposito; grupo_id: string | null; grupo_tipo: string | null; grupo: string | null;
  cancelado: boolean; publico: string; fixo: boolean; posso_editar: boolean;
}
interface Evento {
  id: string; tipo: 'culto' | 'reuniao' | 'evento'; titulo: string; descricao: string; inicio: string; fim: string; local: string;
  proposito: Proposito; publico: 'todos' | 'grupos' | 'lideranca'; grupos: { id: string; nome: string; tipo: string }[];
  responsavel_id: string | null; responsavel: string | null; responsavel_foto: string | null;
  cancelado: boolean; fixo: boolean; editado: boolean; avisar: boolean; posso_editar: boolean;
}
interface Fixo {
  id: string; titulo: string; descricao: string; tipo: string; proposito: Proposito; dia_semana: number; horario: string;
  duracao_min: number; regra: 'semanal' | 'primeira_do_mes' | 'exceto_primeira'; local: string; ativo: boolean;
}

export const PROPOSITOS: Record<Proposito, [string, string]> = {
  adoracao: ['Adoração', 'Celebrar a presença de Deus'],
  comunhao: ['Comunhão', 'Integrar a família de Deus'],
  discipulado: ['Discipulado', 'Educar o povo de Deus'],
  servico: ['Serviço', 'Demonstrar o amor de Deus'],
  missoes: ['Missões', 'Proclamar a palavra de Deus'],
};
const TIPOS: Record<string, string> = { culto: 'Culto', reuniao: 'Reunião', evento: 'Evento' };
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const REGRAS: Record<string, string> = {
  semanal: 'Toda semana', primeira_do_mes: 'Só no primeiro do mês', exceto_primeira: 'Todas, menos a primeira do mês',
};
const FUSO = 'America/Sao_Paulo';
const ENDERECO_IGREJA = 'ICB Caçador · Rua Coronel Vidal Ramos, 386';

// ---------------------------------------------------------------------
// Datas (sempre no horário de Caçador)
// ---------------------------------------------------------------------
const partes = (iso: string | Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
};
export const diaLocal = (iso: string | Date) => partes(iso).data;
export const horaHHMM = (iso: string) => partes(iso).hora;
export const horaLocal = (iso: string) => partes(iso).hora.replace(/^0/, '').replace(':00', 'h').replace(':', 'h');
export const somarDias = (data: string, n: number) => {
  const d = new Date(data + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const hojeLocal = () => diaLocal(new Date());
const paraInstante = (data: string, hora: string) => new Date(`${data}T${hora}:00-03:00`).toISOString();
function rotuloDia(data: string) {
  const hoje = hojeLocal();
  const d = new Date(data + 'T12:00:00Z');
  const longo = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  if (data === hoje) return `Hoje · ${longo}`;
  if (data === somarDias(hoje, 1)) return `Amanhã · ${longo}`;
  return longo.charAt(0).toUpperCase() + longo.slice(1);
}
export function quandoEvento(inicio: string, fim: string) {
  const d = new Date(diaLocal(inicio) + 'T12:00:00Z').toLocaleDateString('pt-BR',
    { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const mesmoDia = diaLocal(inicio) === diaLocal(fim);
  return `${d.charAt(0).toUpperCase() + d.slice(1)}, ${horaLocal(inicio)}${mesmoDia && fim !== inicio ? ` às ${horaLocal(fim)}` : ''}`;
}

const podeCriar = async () => Boolean((await supabase.rpc('pode_criar_evento')).data);
const souPastor = () => nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('pastor');

async function carregar(de: string, ate: string): Promise<ItemAgenda[]> {
  const { data, error } = await supabase.rpc('agenda', { p_de: de, p_ate: ate });
  if (error) throw error;
  return (data ?? []) as ItemAgenda[];
}

function linkDoItem(i: ItemAgenda) {
  if (i.origem === 'evento') return `#/agenda/${i.id}`;
  return i.grupo_tipo === 'grupo_da_casa' ? `#/gc/${i.id}` : `#/ministerios/${i.id}`;
}

function itemAgenda(i: ItemAgenda) {
  return h('a', { class: `agenda-item tipo-${i.tipo}${i.cancelado ? ' cancelado' : ''}`, href: linkDoItem(i) },
    h('span', { class: 'agenda-hora' }, horaLocal(i.inicio)),
    h('span', { class: 'agenda-texto' },
      h('strong', null, i.titulo),
      h('small', null, i.cancelado ? 'Cancelado' : [i.origem === 'evento' && i.publico === 'grupos' && i.grupo, i.local].filter(Boolean).join(' · ')
        || (i.publico === 'lideranca' ? 'Só a liderança' : ''))),
    h('span', { class: `proposito-ponto prop-${i.proposito}`, title: PROPOSITOS[i.proposito][0], 'aria-label': `Propósito: ${PROPOSITOS[i.proposito][0]}` }));
}

// ---------------------------------------------------------------------
// Tela da agenda (lista e mês)
// ---------------------------------------------------------------------
type Filtro = 'tudo' | 'cultos' | 'gc' | 'ministerios' | 'eventos';
const FILTROS: [Filtro, string][] = [['tudo', 'Tudo'], ['cultos', 'Cultos'], ['gc', 'Meu GC'], ['ministerios', 'Ministérios'], ['eventos', 'Eventos']];
function passa(i: ItemAgenda, f: Filtro) {
  switch (f) {
    case 'cultos': return i.tipo === 'culto';
    case 'gc': return i.grupo_tipo === 'grupo_da_casa';
    case 'ministerios': return i.grupo_tipo === 'ministerio' || i.grupo_tipo === 'equipe';
    case 'eventos': return i.origem === 'evento' && i.tipo !== 'culto';
    default: return true;
  }
}

let ultimoModo: 'lista' | 'mes' = 'lista';
let ultimoFiltro: Filtro = 'tudo';

export async function telaAgenda(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const [criar] = await Promise.all([podeCriar()]);
  let modo = ultimoModo;
  let filtro = ultimoFiltro;
  let mes = hojeLocal().slice(0, 7); // AAAA-MM
  let diaEscolhido = hojeLocal();
  const corpo = h('div', { class: 'agenda-corpo' });

  const chips = h('div', { class: 'chips chips-rolagem', role: 'tablist', 'aria-label': 'Filtrar a agenda' });
  const desenharChips = () => trocar(chips, FILTROS.map(([f, nome]) => h('button', {
    type: 'button', class: 'chip' + (filtro === f ? ' ativo' : ''), role: 'tab', 'aria-selected': String(filtro === f),
    onclick: () => { filtro = ultimoFiltro = f; desenharChips(); void desenhar(); } }, nome)));
  const botaoModo = h('button', { type: 'button', class: 'botao botao-secundario agenda-modo' });
  const desenharModo = () => trocar(botaoModo, icone(modo === 'lista' ? 'agenda' : 'mais', 18), modo === 'lista' ? 'Ver o mês' : 'Ver em lista');
  botaoModo.addEventListener('click', () => { modo = ultimoModo = modo === 'lista' ? 'mes' : 'lista'; desenharModo(); void desenhar(); });

  async function desenharLista() {
    const de = hojeLocal();
    const itens = (await carregar(de, somarDias(de, 59))).filter((i) => passa(i, filtro));
    if (!itens.length) return trocar(corpo, h('p', { class: 'vazio' }, 'Nada na agenda nos próximos 60 dias com esse filtro.'));
    const porDia = new Map<string, ItemAgenda[]>();
    for (const i of itens) {
      if (new Date(i.fim) < new Date() && !i.cancelado) continue; // já acabou
      const d = diaLocal(i.inicio);
      porDia.set(d, [...(porDia.get(d) ?? []), i]);
    }
    trocar(corpo, [...porDia].map(([d, lista]) => h('section', { class: 'agenda-dia' },
      h('h2', { class: 'agenda-dia-titulo' }, rotuloDia(d)),
      h('div', { class: 'cartao agenda-lista' }, lista.map(itemAgenda)))));
  }

  async function desenharMes() {
    const [ano, m] = mes.split('-').map(Number);
    const primeiro = `${mes}-01`;
    const diasNoMes = new Date(Date.UTC(ano, m, 0)).getUTCDate();
    const ultimo = `${mes}-${String(diasNoMes).padStart(2, '0')}`;
    const itens = (await carregar(primeiro, ultimo)).filter((i) => passa(i, filtro));
    const porDia = new Map<string, ItemAgenda[]>();
    for (const i of itens) { const d = diaLocal(i.inicio); porDia.set(d, [...(porDia.get(d) ?? []), i]); }
    if (diaEscolhido.slice(0, 7) !== mes) diaEscolhido = primeiro;
    const inicioSemana = new Date(primeiro + 'T12:00:00Z').getUTCDay();
    const nomeMes = new Date(primeiro + 'T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const mudarMes = (n: number) => {
      const d = new Date(Date.UTC(ano, m - 1 + n, 1));
      mes = d.toISOString().slice(0, 7);
      diaEscolhido = mes === hojeLocal().slice(0, 7) ? hojeLocal() : `${mes}-01`;
      void desenhar();
    };
    const lista = h('div', { class: 'cartao agenda-lista' });
    const desenharDia = () => {
      const doDia = porDia.get(diaEscolhido) ?? [];
      trocar(lista, doDia.length ? doDia.map(itemAgenda) : h('p', { class: 'vazio' }, 'Nada neste dia.'));
      grade.querySelectorAll('.cal-dia').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.dia === diaEscolhido)));
      tituloDia.textContent = rotuloDia(diaEscolhido);
    };
    const tituloDia = h('h2', { class: 'agenda-dia-titulo' });
    const grade = h('div', { class: 'cal-grade', role: 'grid' },
      ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((x) => h('span', { class: 'cal-cab', 'aria-hidden': 'true' }, x)),
      Array.from({ length: inicioSemana }, () => h('span')),
      Array.from({ length: diasNoMes }, (_, k) => {
        const d = `${mes}-${String(k + 1).padStart(2, '0')}`;
        const doDia = (porDia.get(d) ?? []).filter((i) => !i.cancelado);
        return h('button', { type: 'button', class: 'cal-dia' + (d === hojeLocal() ? ' hoje' : ''), dataset: { dia: d },
          'aria-label': `${k + 1}: ${doDia.length} ${doDia.length === 1 ? 'compromisso' : 'compromissos'}`,
          onclick: () => { diaEscolhido = d; desenharDia(); } },
          h('span', null, String(k + 1)),
          h('span', { class: 'cal-pontos' }, doDia.slice(0, 3).map((i) => h('i', { class: `prop-${i.proposito}` }))));
      }));
    trocar(corpo,
      h('div', { class: 'cartao' },
        h('div', { class: 'cal-topo' },
          h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Mês anterior', onclick: () => mudarMes(-1) }, icone('voltar', 20)),
          h('strong', null, nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1)),
          h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Próximo mês', onclick: () => mudarMes(1) }, icone('seta', 20))),
        grade),
      h('section', { class: 'agenda-dia' }, tituloDia, lista));
    desenharDia();
  }

  async function desenhar() {
    try {
      if (modo === 'lista') await desenharLista(); else await desenharMes();
    } catch (e) {
      trocar(corpo, h('p', { class: 'erro' }, mensagemDeErro(e)));
    }
  }

  desenharChips();
  desenharModo();
  await desenhar();
  trocar(alvo,
    h('div', { class: 'linha agenda-acoes' },
      botaoModo,
      h('div', { class: 'linha' },
        souPastor() && h('a', { class: 'botao botao-secundario', href: '#/agenda/fixos' }, 'Cultos fixos'),
        criar && h('a', { class: 'botao botao-primario', href: '#/agenda/novo' }, icone('lapis', 18), 'Novo evento'))),
    chips,
    corpo,
    h('p', { class: 'pequeno agenda-legenda' }, 'Cores dos propósitos: ',
      Object.entries(PROPOSITOS).map(([k, [nome]]) => h('span', { class: 'legenda-item' }, h('i', { class: `proposito-ponto prop-${k}` }), nome))));
}

// ---------------------------------------------------------------------
// Um evento
// ---------------------------------------------------------------------
async function buscarEvento(id: string): Promise<Evento | null> {
  const { data } = await supabase.rpc('evento_detalhe', { p_evento: id });
  return ((data ?? []) as Evento[])[0] ?? null;
}

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
function linkGoogleAgenda(e: Evento) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.titulo, dates: `${utc(e.inicio)}/${utc(e.fim)}`,
    details: e.descricao || 'ICB Caçador', location: e.local });
  return `https://calendar.google.com/calendar/render?${q}`;
}
function baixarICS(e: Evento) {
  const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ICB Cacador//Agenda//PT-BR', 'BEGIN:VEVENT',
    `UID:${e.id}@icb-cacador`, `DTSTAMP:${utc(new Date().toISOString())}`, `DTSTART:${utc(e.inicio)}`, `DTEND:${utc(e.fim)}`,
    `SUMMARY:${esc(e.titulo)}`, e.local && `LOCATION:${esc(e.local)}`, e.descricao && `DESCRIPTION:${esc(e.descricao)}`,
    'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'evento-icb.ics' });
  document.body.append(a); a.click(); a.remove();
}
function publicoTexto(e: Pick<Evento, 'publico' | 'grupos'>) {
  if (e.publico === 'todos') return 'Igreja toda';
  if (e.publico === 'lideranca') return 'Só a liderança';
  return e.grupos.map((g) => g.nome).join(', ');
}

export async function telaEvento(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const e = await buscarEvento(params.id);
  if (!e) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Evento não encontrado'),
      h('p', null, 'Ele pode ter sido apagado ou não ser para você.'), h('a', { class: 'botao botao-secundario', href: '#/agenda' }, 'Ver a agenda')));
  }
  const cancelar = async () => {
    const msg = e.cancelado ? 'Desfazer o cancelamento?' : `Cancelar "${e.titulo}" de ${quandoEvento(e.inicio, e.fim)}? Quem é do público recebe um aviso.`;
    if (!confirm(msg)) return;
    const { error } = await supabase.from('eventos').update({ cancelado: !e.cancelado }).eq('id', e.id);
    if (error) return avisar(mensagemDeErro(error), 'erro');
    avisar(e.cancelado ? 'O evento voltou para a agenda.' : 'Evento cancelado.');
    await telaEvento(alvo, params);
  };
  const apagar = async () => {
    if (!confirm('Apagar este evento? Ele some da agenda de todos. Se tiver um planejamento, as tarefas também são apagadas.')) return;
    const { error } = await supabase.from('eventos').delete().eq('id', e.id);
    if (error) return avisar(mensagemDeErro(error), 'erro');
    avisar('Evento apagado.');
    location.hash = '#/agenda';
  };
  const mapa = e.local && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.local + ', Caçador SC')}`;
  trocar(alvo,
    h('article', { class: `cartao evento-detalhe${e.cancelado ? ' cancelado' : ''}` },
      h('div', { class: 'linha' },
        h('span', { class: `selo prop-fundo-${e.proposito}` }, PROPOSITOS[e.proposito][0]),
        h('span', { class: 'pequeno' }, TIPOS[e.tipo], e.fixo && ' fixo')),
      e.cancelado && h('p', { class: 'selo-aviso' }, 'Este evento foi cancelado.'),
      h('h2', null, e.titulo),
      h('p', { class: 'evento-linha' }, icone('relogio', 18), h('span', null, quandoEvento(e.inicio, e.fim))),
      e.local && h('p', { class: 'evento-linha' }, icone('casa', 18), h('span', null, e.local, ' · ',
        h('a', { href: mapa as string, target: '_blank', rel: 'noopener' }, 'Abrir no mapa'))),
      h('p', { class: 'evento-linha' }, icone('pessoas', 18), h('span', null, publicoTexto(e))),
      e.descricao && h('p', { class: 'evento-descricao' }, e.descricao),
      e.responsavel && h('div', { class: 'evento-responsavel' }, avatar({ nome: e.responsavel, foto_url: e.responsavel_foto }, 32),
        h('span', null, h('small', null, 'Responsável'), h('strong', null, e.responsavel))),
      !e.cancelado && h('div', { class: 'linha evento-agenda' },
        h('a', { class: 'botao botao-secundario', href: linkGoogleAgenda(e), target: '_blank', rel: 'noopener' }, icone('agenda', 18), 'Google Agenda'),
        h('button', { type: 'button', class: 'botao-link', onclick: () => baixarICS(e) }, 'Outro calendário (.ics)')),
    ),
    e.posso_editar && h('section', { class: 'cartao' },
      h('h2', null, 'Gestão'),
      e.fixo && h('p', { class: 'pequeno' }, 'Este é um culto fixo. Mudanças aqui valem só para esta data; para mudar todas, use "Cultos fixos" na agenda.'),
      h('div', { class: 'linha' },
        h('a', { class: 'botao botao-secundario', href: `#/agenda/${e.id}/editar` }, icone('lapis', 18), 'Editar'),
        h('button', { type: 'button', class: 'botao-link' + (e.cancelado ? '' : ' perigo'), onclick: cancelar }, e.cancelado ? 'Desfazer cancelamento' : 'Cancelar esta data'),
        !e.fixo && h('button', { type: 'button', class: 'botao-link perigo', onclick: apagar }, 'Apagar'))),
  );
  const [inscricao, relatorio, escala, planejamento] = await Promise.all([
    secaoInscricao(e.id, () => telaEvento(alvo, params)).catch(() => null),
    secaoRelatorioCulto(e),
    secaoEscalaCulto(e),
    secaoPlanejamentoEvento(e).catch(() => null),
  ]);
  if (planejamento) alvo.firstElementChild?.after(planejamento);
  if (relatorio) alvo.firstElementChild?.after(relatorio);
  if (escala) alvo.firstElementChild?.after(escala);
  if (inscricao) alvo.firstElementChild?.after(inscricao);
}

// ---------------------------------------------------------------------
// Criar / editar evento
// ---------------------------------------------------------------------
export async function telaFormEvento(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const editando = params.id ? await buscarEvento(params.id) : null;
  if (params.id && !editando?.posso_editar) return trocar(alvo, h('p', { class: 'erro' }, 'Você não pode editar este evento.'));
  if (!params.id && !(await podeCriar())) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('p', null, 'Eventos são criados por pastores, ADM e líderes de ministério.')));
  }
  const { data: gruposData } = await supabase.rpc('grupos_para_evento');
  const grupos = (gruposData ?? []) as { id: string; nome: string; tipo: string }[];

  const titulo = h('input', { type: 'text', required: true, maxlength: 120, placeholder: 'Ex.: Retiro de casais' }) as HTMLInputElement;
  const tipo = h('select', null,
    h('option', { value: 'evento' }, 'Evento'), h('option', { value: 'reuniao' }, 'Reunião'),
    souPastor() && h('option', { value: 'culto' }, 'Culto')) as HTMLSelectElement;
  const proposito = h('select', { required: true },
    h('option', { value: '' }, 'Escolha o propósito'),
    Object.entries(PROPOSITOS).map(([k, [nome, desc]]) => h('option', { value: k }, `${nome} — ${desc}`))) as HTMLSelectElement;
  const data = h('input', { type: 'date', required: true, min: editando ? undefined : hojeLocal() }) as HTMLInputElement;
  const horaInicio = h('input', { type: 'time', required: true, value: '19:30' }) as HTMLInputElement;
  const horaFim = h('input', { type: 'time', required: true, value: '21:30' }) as HTMLInputElement;
  const dataFim = h('input', { type: 'date' }) as HTMLInputElement;
  const local = h('input', { type: 'text', maxlength: 200, placeholder: ENDERECO_IGREJA, list: 'locais-evento' }) as HTMLInputElement;
  const descricao = h('textarea', { rows: 4, maxlength: 4000, placeholder: 'O que vai acontecer, o que levar, valores…' }) as HTMLTextAreaElement;
  const publico = h('select', null,
    h('option', { value: 'todos' }, 'Igreja toda'), h('option', { value: 'grupos' }, 'Grupos ou ministérios específicos'),
    h('option', { value: 'lideranca' }, 'Só a liderança (líderes, colíderes, supervisores e pastores)')) as HTMLSelectElement;
  const escolhidos = new Set<string>(editando?.grupos.map((g) => g.id) ?? []);
  const rotuloTipo: Record<string, string> = { grupo_da_casa: 'Grupos da Casa', ministerio: 'Ministérios', equipe: 'Equipes', rede: 'Redes', supervisao: 'Supervisões' };
  const porTipo = new Map<string, typeof grupos>();
  for (const g of grupos) porTipo.set(g.tipo, [...(porTipo.get(g.tipo) ?? []), g]);
  const caixaGrupos = h('fieldset', { class: 'grupos-evento', hidden: true },
    h('legend', null, 'Para quem'),
    [...porTipo].map(([t, lista]) => h('div', null,
      h('p', { class: 'rotulo' }, rotuloTipo[t] ?? 'Outros'),
      h('div', { class: 'chips chips-quebra' }, lista.map((g) => {
        const b = h('button', { type: 'button', class: 'chip' + (escolhidos.has(g.id) ? ' ativo' : ''), 'aria-pressed': String(escolhidos.has(g.id)) }, g.nome);
        b.addEventListener('click', () => {
          if (escolhidos.has(g.id)) escolhidos.delete(g.id); else escolhidos.add(g.id);
          b.classList.toggle('ativo', escolhidos.has(g.id)); b.setAttribute('aria-pressed', String(escolhidos.has(g.id)));
        });
        return b;
      })))));
  publico.addEventListener('change', () => { caixaGrupos.hidden = publico.value !== 'grupos'; });

  // Responsável (padrão: quem cria)
  let responsavel: { id: string; nome: string } | null = editando?.responsavel_id
    ? { id: editando.responsavel_id, nome: editando.responsavel ?? '' } : estado.pessoa ? { id: estado.pessoa.id, nome: estado.pessoa.nome } : null;
  const nomeResp = h('strong');
  const buscaResp = h('input', { type: 'search', placeholder: 'Trocar: buscar pelo nome', 'aria-label': 'Buscar responsável' }) as HTMLInputElement;
  const listaResp = h('ul', { class: 'lista-simples' });
  const desenharResp = () => { nomeResp.textContent = responsavel?.nome || 'Ninguém'; };
  let espera = 0;
  buscaResp.addEventListener('input', () => {
    window.clearTimeout(espera);
    espera = window.setTimeout(async () => {
      if (!buscaResp.value.trim()) return trocar(listaResp);
      const { data: ps } = await supabase.rpc('pessoas_para_responsavel', { p_termo: buscaResp.value.trim() });
      trocar(listaResp, ((ps ?? []) as { id: string; nome: string; foto_url: string | null }[]).slice(0, 6).map((p) =>
        h('li', null, h('button', { type: 'button', class: 'botao-link', onclick: () => {
          responsavel = { id: p.id, nome: p.nome }; desenharResp(); buscaResp.value = ''; trocar(listaResp);
        } }, p.nome))));
    }, 250);
  });
  desenharResp();

  const avisarPush = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  // Site público (icbcacador.com.br): só eventos abertos à igreja toda
  const noSite = h('input', { type: 'checkbox' }) as HTMLInputElement;
  if (editando) noSite.checked = Boolean((await supabase.from('eventos').select('no_site').eq('id', editando.id).maybeSingle()).data?.no_site);
  const caixaSite = h('label', { class: 'checkbox' }, noSite,
    h('span', null, 'Mostrar no site da igreja', h('br'),
      h('small', { class: 'ajuda' }, 'Aparece em icbcacador.com.br. Se for gratuito e sem perguntas, dá para se inscrever pelo próprio site.')));
  const mostrarCaixaSite = () => { caixaSite.hidden = publico.value !== 'todos'; };
  publico.addEventListener('change', mostrarCaixaSite);
  const inscricao = camposInscricao(editando ? await configInscricao(editando.id) : null);
  if (editando) {
    titulo.value = editando.titulo;
    tipo.value = editando.tipo;
    if (editando.tipo === 'culto' && !souPastor()) tipo.disabled = true;
    proposito.value = editando.proposito;
    data.value = diaLocal(editando.inicio);
    horaInicio.value = partes(editando.inicio).hora;
    horaFim.value = partes(editando.fim).hora;
    if (diaLocal(editando.fim) !== diaLocal(editando.inicio)) dataFim.value = diaLocal(editando.fim);
    local.value = editando.local;
    descricao.value = editando.descricao;
    publico.value = editando.publico;
    caixaGrupos.hidden = editando.publico !== 'grupos';
  }
  mostrarCaixaSite();

  const botao = h('button', { class: 'botao botao-primario', type: 'submit' }, editando ? 'Salvar' : 'Criar evento');
  const salvar = async (ev: Event) => {
    ev.preventDefault();
    if (publico.value === 'grupos' && !escolhidos.size) return avisar('Escolha pelo menos um grupo ou ministério.', 'erro');
    const inicio = paraInstante(data.value, horaInicio.value);
    const fim = paraInstante(dataFim.value || data.value, horaFim.value);
    if (new Date(fim) < new Date(inicio)) return avisar('O fim está antes do começo. Confira os horários (ou a data de término).', 'erro');
    const dados: Record<string, unknown> = {
      titulo: titulo.value.trim(), tipo: tipo.value, proposito: proposito.value, inicio, fim,
      local: local.value.trim(), descricao: descricao.value.trim(), publico: publico.value,
      grupos: publico.value === 'grupos' ? [...escolhidos] : [], responsavel_id: responsavel?.id ?? null,
      no_site: publico.value === 'todos' && noSite.checked,
    };
    if (!editando) dados.avisar = avisarPush.checked;
    try { Object.assign(dados, inscricao.valores()); } catch (e) { return avisar((e as Error).message, 'erro'); }
    botao.setAttribute('disabled', '');
    const r = editando
      ? await supabase.from('eventos').update(dados).eq('id', editando.id).select('id').single()
      : await supabase.from('eventos').insert(dados).select('id').single();
    botao.removeAttribute('disabled');
    if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
    avisar(editando ? 'Evento atualizado.' : avisarPush.checked ? 'Evento criado! O aviso sai em até 1 minuto.' : 'Evento criado.');
    location.hash = `#/agenda/${(r.data as { id: string }).id}`;
  };

  trocar(alvo,
    h('form', { class: 'cartao form-evento', onsubmit: salvar },
      editando?.fixo && h('p', { class: 'selo-aviso' }, 'Culto fixo: as mudanças valem só para esta data.'),
      h('label', { class: 'campo' }, 'Título', titulo),
      h('div', { class: 'grade-2' },
        h('label', { class: 'campo' }, 'Tipo', tipo),
        h('label', { class: 'campo' }, 'Propósito', proposito)),
      h('div', { class: 'grade-3 form-horario' },
        h('label', { class: 'campo' }, 'Data', data),
        h('label', { class: 'campo' }, 'Começa', horaInicio),
        h('label', { class: 'campo' }, 'Termina', horaFim)),
      h('details', { class: 'form-detalhe', open: Boolean(dataFim.value) },
        h('summary', null, 'Termina em outro dia (retiro, acampamento)'),
        h('label', { class: 'campo' }, 'Data de término', dataFim)),
      h('label', { class: 'campo' }, 'Local', local),
      h('datalist', { id: 'locais-evento' }, h('option', { value: ENDERECO_IGREJA })),
      h('label', { class: 'campo' }, 'Público', publico),
      caixaGrupos,
      caixaSite,
      h('div', { class: 'campo' }, 'Responsável', h('p', { class: 'pequeno' }, nomeResp), buscaResp, listaResp),
      h('label', { class: 'campo' }, 'Descrição (opcional)', descricao),
      tipo.value !== 'culto' && inscricao.el,
      !editando && h('label', { class: 'checkbox' }, avisarPush, 'Avisar o público por notificação'),
      botao));
}

// ---------------------------------------------------------------------
// Cultos fixos (pastores e ADM)
// ---------------------------------------------------------------------
export async function telaCultosFixos(alvo: HTMLElement) {
  if (!souPastor()) { location.hash = '#/agenda'; return; }
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.from('eventos_fixos').select('*').order('dia_semana').order('horario');
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const fixos = (data ?? []) as Fixo[];

  const formFixo = (f: Fixo | null) => {
    const titulo = h('input', { type: 'text', required: true, maxlength: 120, value: f?.titulo ?? '' }) as HTMLInputElement;
    const dia = h('select', null, DIAS.map((d, i) => h('option', { value: String(i), selected: f?.dia_semana === i }, d))) as HTMLSelectElement;
    const hora = h('input', { type: 'time', required: true, value: f?.horario.slice(0, 5) ?? '19:30' }) as HTMLInputElement;
    const duracao = h('input', { type: 'number', min: 15, max: 1440, step: 15, value: String(f?.duracao_min ?? 120) }) as HTMLInputElement;
    const regra = h('select', null, Object.entries(REGRAS).map(([k, v]) => h('option', { value: k, selected: f?.regra === k }, v))) as HTMLSelectElement;
    const proposito = h('select', null, Object.entries(PROPOSITOS).map(([k, [n]]) => h('option', { value: k, selected: (f?.proposito ?? 'adoracao') === k }, n))) as HTMLSelectElement;
    const local = h('input', { type: 'text', maxlength: 200, value: f?.local ?? ENDERECO_IGREJA }) as HTMLInputElement;
    const descricao = h('textarea', { rows: 2, maxlength: 2000 }, f?.descricao ?? '') as HTMLTextAreaElement;
    const ativo = h('input', { type: 'checkbox', checked: f?.ativo ?? true }) as HTMLInputElement;
    const salvar = async (e: Event) => {
      e.preventDefault();
      const dados = { titulo: titulo.value.trim(), dia_semana: Number(dia.value), horario: hora.value, duracao_min: Number(duracao.value),
        regra: regra.value, proposito: proposito.value, local: local.value.trim(), descricao: descricao.value.trim(), ativo: ativo.checked, tipo: 'culto' };
      const r = f ? await supabase.from('eventos_fixos').update(dados).eq('id', f.id) : await supabase.from('eventos_fixos').insert(dados);
      if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
      avisar('Salvo. As próximas datas da agenda já foram atualizadas.');
      await telaCultosFixos(alvo);
    };
    return h('form', { class: 'form-fixo', onsubmit: salvar },
      h('label', { class: 'campo' }, 'Nome', titulo),
      h('div', { class: 'grade-3 form-horario' }, h('label', { class: 'campo' }, 'Dia', dia), h('label', { class: 'campo' }, 'Horário', hora),
        h('label', { class: 'campo' }, 'Duração (min)', duracao)),
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Quando', regra), h('label', { class: 'campo' }, 'Propósito', proposito)),
      h('label', { class: 'campo' }, 'Local', local),
      h('label', { class: 'campo' }, 'Descrição (opcional)', descricao),
      h('label', { class: 'checkbox' }, ativo, 'Ativo (aparece na agenda)'),
      h('button', { class: 'botao botao-primario', type: 'submit' }, f ? 'Salvar' : 'Adicionar'));
  };

  trocar(alvo,
    h('p', { class: 'pequeno' }, 'Os cultos fixos aparecem sozinhos na agenda pelas próximas 12 semanas. Mudar aqui atualiza as próximas datas; ',
      'para mudar ou cancelar uma data só (um feriado, por exemplo), abra o culto na agenda.'),
    fixos.map((f) => h('details', { class: `cartao form-detalhe${f.ativo ? '' : ' inativo'}` },
      h('summary', null, h('span', null, h('strong', null, f.titulo), h('br'),
        h('small', null, `${DIAS[f.dia_semana]} · ${f.horario.slice(0, 5)} · ${REGRAS[f.regra]}${f.ativo ? '' : ' · inativo'}`))),
      formFixo(f))),
    h('details', { class: 'cartao form-detalhe' }, h('summary', null, '+ Novo culto ou reunião fixa'), formFixo(null)));
}

// ---------------------------------------------------------------------
// Card do Início: os próximos compromissos
// ---------------------------------------------------------------------
export async function cartaoAgendaInicio(): Promise<HTMLElement | null> {
  const hoje = hojeLocal();
  const itens = (await carregar(hoje, somarDias(hoje, 7))).filter((i) => !i.cancelado && new Date(i.fim) > new Date()).slice(0, 3);
  if (!itens.length) return null;
  return h('section', { class: 'cartao agenda-inicio' },
    h('div', { class: 'linha' }, h('h2', null, 'Próximos na agenda'), h('a', { class: 'pequeno', href: '#/agenda' }, 'Ver agenda →')),
    h('div', { class: 'agenda-lista' }, itens.map((i) => {
      const d = diaLocal(i.inicio);
      const quando = d === hoje ? 'Hoje' : d === somarDias(hoje, 1) ? 'Amanhã'
        : new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).replace('.', '');
      const el = itemAgenda(i);
      el.querySelector('.agenda-hora')!.replaceChildren(h('small', null, quando), document.createTextNode(horaLocal(i.inicio)));
      return el;
    })));
}
