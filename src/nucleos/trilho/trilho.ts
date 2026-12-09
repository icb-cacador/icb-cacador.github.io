// Trilho de crescimento (N8): o mapa de cada pessoa, os avisos "Já fiz", a fila de aprovação
// (pastores e liderança do Raízes) e o editor das etapas e requisitos (ADM).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { dataBR } from '../pessoas/dados';

type EstadoReq = 'feito' | 'pedido' | 'falta';
interface Requisito {
  id: string; nome: string; descricao: string | null; tipo: string; parametro: number | null; obrigatorio: boolean;
  automatico: boolean; estado: EstadoReq; data: string | null; confirmado_por: string | null; curso_id: string | null;
}
interface Etapa {
  id: string; ordem: number; nome: string; descricao: string | null; cor: string | null; libera: string[]; pode_aprovar: boolean;
  status: 'concluida' | 'aguardando' | 'atual' | 'proxima'; concluida_em: string | null; aprovado_por: string | null;
  comentario: string | null; aprovacao_id: string | null; requisitos: Requisito[];
}
interface Trilho { pessoa: { id: string; nome: string; papel: string; eu: boolean }; pode_aprovar: boolean; etapas: Etapa[] }
interface Fila {
  pedidos: { pessoa_id: string; nome: string; requisito_id: string; requisito: string; tipo: string; etapa: string; ordem: number; data: string | null; informado_em: string }[];
  aptos: { id: string; pessoa_id: string; nome: string; papel: string; etapa: string; ordem: number; libera: string[]; criado_em: string;
    requisitos: { nome: string; estado: EstadoReq; obrigatorio: boolean }[] }[];
  decididas: { pessoa_id: string; nome: string; etapa: string; ordem: number; status: string; decidido_em: string; por: string | null; comentario: string | null }[];
}
interface ReqEdicao { id?: string; nome: string; descricao?: string | null; tipo: string; parametro: number | null; obrigatorio: boolean; curso_id?: string | null }
interface EtapaEdicao { id?: string; nome: string; descricao: string | null; cor: string | null; libera: string[]; aprovadores: string[]; requisitos: ReqEdicao[] }

export const LIBERA: Record<string, string> = {
  membro: 'Tornar-se Membro', servir: 'Servir nos ministérios', discipular: 'Ser discipulador', liderar: 'Liderar GC ou ministério',
};
const TIPOS: [string, string][] = [
  ['curso', 'Curso'], ['encontro', 'Encontro'], ['alianca', 'Aliança'], ['batismo', 'Batismo'], ['entrevista', 'Entrevista'],
  ['tempo_gc', 'Tempo em GC (automático)'], ['discipulador', 'Ter discipulador (automático)'], ['outro', 'Outro'],
];
const APROVADORES: [string, string][] = [['pastores', 'Pastores'], ['lideres_raizes', 'Liderança do Raízes']];
const CORES = ['#2F6F73', '#5E8F6B', '#B5751F', '#8A5A7A', '#3F6FA0', '#A5523F'];

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const executar = (fn: () => Promise<unknown>, ok: string | null, depois: () => unknown) => async (ev?: Event) => {
  const b = ev?.currentTarget as HTMLButtonElement | undefined;
  if (b) b.disabled = true;
  try {
    await fn();
    if (ok) avisar(ok);
    await depois();
  } catch (e) {
    if (b) b.disabled = false;
    avisar(mensagemDeErro(e), 'erro');
  }
};
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const primeiro = (nome: string | null) => (nome ?? '').split(' ')[0];

/** Texto de quando o app confere sozinho */
function dicaAutomatica(r: Requisito, eu: boolean) {
  if (r.tipo === 'tempo_gc') return r.parametro ? `O app confere sozinho: participar de um Grupo da Casa há ${r.parametro} ${r.parametro === 1 ? 'mês' : 'meses'}.` : 'O app confere sozinho: participar de um Grupo da Casa.';
  return eu ? 'O app confere sozinho quando você tiver um discipulador.' : 'O app confere sozinho quando a pessoa tiver um discipulador.';
}

// =====================================================================
// Card na aba Crescer: a etapa atual e o progresso
// =====================================================================
export async function cartaoTrilhoCrescer(): Promise<HTMLElement | null> {
  if (!estado.pessoa) return null;
  const t = await rpc<Trilho>('meu_trilho');
  const atual = t.etapas.find((e) => e.status !== 'concluida');
  const concluidas = t.etapas.filter((e) => e.status === 'concluida').length;
  const obrig = atual?.requisitos.filter((r) => r.obrigatorio) ?? [];
  const feitos = obrig.filter((r) => r.estado === 'feito').length;
  return h('a', { class: 'cartao cartao-link cartao-trilho', href: '#/trilho' },
    h('div', { class: 'trilho-mini' }, t.etapas.map((e) => h('span', {
      class: `trilho-mini-ponto${e.status === 'concluida' ? ' feito' : e === atual ? ' atual' : ''}`, style: `--cor:${e.cor ?? 'var(--destaque)'}` }))),
    h('div', null,
      h('strong', null, 'Meu Trilho'),
      h('p', { class: 'pequeno' }, atual
        ? atual.status === 'aguardando'
          ? `Etapa ${atual.ordem} · ${atual.nome}: aguardando aprovação`
          : `Etapa ${atual.ordem} · ${atual.nome}: ${feitos} de ${obrig.length} passos`
        : concluidas ? 'Você concluiu todas as etapas. Adorar a Deus!' : 'Veja o seu caminho de crescimento.')),
    icone('seta', 20));
}

/** Card do Início para quem aprova: pendências do Trilho */
export async function cartaoTrilhoInicio(): Promise<HTMLElement | null> {
  if (!estado.aprovaTrilho) return null;
  const n = await rpc<number>('pendencias_trilho');
  if (!n) return null;
  return h('a', { class: 'cartao cartao-link cartao-borda', href: '#/trilho/aprovacoes' },
    icone('crescer', 26),
    h('div', null, h('strong', null, 'Aprovações do Trilho'),
      h('p', { class: 'pequeno' }, n === 1 ? '1 pendência para olhar' : `${n} pendências para olhar`)),
    icone('seta', 20));
}

// =====================================================================
// Meu Trilho (e o Trilho de outra pessoa, para quem aprova / liderança do GC / discipulador)
// =====================================================================
export async function telaTrilho(alvo: HTMLElement, params: Record<string, string> = {}): Promise<void> {
  carregando(alvo);
  let t: Trilho;
  try {
    t = await rpc<Trilho>('meu_trilho', params.id ? { p_pessoa: params.id } : {});
  } catch (e) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Trilho'), h('p', null, mensagemDeErro(e))));
  }
  const recarregar = () => telaTrilho(alvo, params);
  const eu = t.pessoa.eu;
  const atual = t.etapas.find((e) => e.status !== 'concluida');

  const topo = h('section', { class: 'cartao trilho-topo' },
    !eu && h('p', { class: 'rotulo' }, `Trilho de ${t.pessoa.nome}`),
    h('h2', null, atual ? `Etapa ${atual.ordem} · ${atual.nome}` : 'Todas as etapas concluídas'),
    h('p', { class: 'pequeno' }, atual
      ? atual.status === 'aguardando'
        ? (eu ? 'Você cumpriu os passos desta etapa. A liderança vai conversar com você e aprovar.' : 'Cumpriu os passos. Aguardando aprovação.')
        : (eu ? 'Quando fizer um passo, toque em "Já fiz". A liderança confirma.' : 'Confirme os passos que a pessoa já fez.')
      : 'O centro do Trilho é o que nunca termina: Adorar a Deus.'));

  const etapas = h('ol', { class: 'trilho-mapa' }, t.etapas.map((e) => cartaoEtapa(e, t, recarregar)));
  trocar(alvo, topo, etapas,
    h('div', { class: 'trilho-centro', style: '--cor:var(--destaque)' },
      h('strong', null, 'Adorar a Deus'), h('p', { class: 'pequeno' }, 'O centro de tudo, em cada etapa.')),
    eu && h('p', { class: 'pequeno centro' }, h('a', { href: '#/cultura' }, 'O que é o Trilho? Veja em Nossa Cultura')));
}

function cartaoEtapa(e: Etapa, t: Trilho, recarregar: () => unknown) {
  const eu = t.pessoa.eu;
  const aberta = e.status === 'atual' || e.status === 'aguardando' || (!eu && e.pode_aprovar && e.status !== 'proxima');
  const selo = {
    concluida: h('span', { class: 'selo selo-lider' }, `✓ Concluída${e.concluida_em ? ` em ${dataBR(e.concluida_em)}` : ''}`),
    aguardando: h('span', { class: 'selo selo-pendente' }, 'Aguardando aprovação'),
    atual: h('span', { class: 'selo' }, 'Etapa atual'),
    proxima: h('span', { class: 'selo selo-apagado' }, 'Próxima'),
  }[e.status];
  const libera = e.libera.length ? h('p', { class: 'pequeno' }, h('strong', null, 'Libera: '), e.libera.map((l) => LIBERA[l] ?? l).join(' · ')) : null;
  const recado = e.comentario && e.status !== 'concluida' && h('p', { class: 'trilho-recado' }, h('strong', null, 'Recado da liderança: '), e.comentario);
  const aprovacao = e.status === 'concluida' && (e.aprovado_por || e.comentario) && h('p', { class: 'pequeno' },
    [e.aprovado_por && `Aprovada por ${e.aprovado_por}`, e.comentario].filter(Boolean).join(' · '));

  const corpo = h('div', { class: 'trilho-etapa-corpo' },
    e.descricao && h('p', { class: 'pequeno' }, e.descricao),
    recado,
    h('ul', { class: 'trilho-requisitos' }, e.requisitos.map((r) => linhaRequisito(r, e, t, recarregar))),
    libera,
    aprovacao,
    !eu && e.pode_aprovar && acoesEtapa(e, t, recarregar));

  const cabeca = [
    h('span', { class: 'trilho-numero' }, e.status === 'concluida' ? '✓' : String(e.ordem)),
    h('div', { class: 'trilho-etapa-titulo' }, h('strong', null, e.nome), selo),
  ];
  return h('li', { class: `trilho-etapa trilho-${e.status}`, style: `--cor:${e.cor ?? 'var(--destaque)'}` },
    h('details', { class: 'cartao', open: aberta }, h('summary', null, cabeca), corpo));
}

function linhaRequisito(r: Requisito, e: Etapa, t: Trilho, recarregar: () => unknown) {
  const eu = t.pessoa.eu;
  const marca = r.estado === 'feito' ? '✓' : r.estado === 'pedido' ? '⏳' : '';
  const detalhe = r.estado === 'feito'
    ? [r.automatico ? 'Conferido pelo app' : r.confirmado_por ? `Confirmado por ${primeiro(r.confirmado_por)}` : 'Feito', r.data && dataBR(r.data)].filter(Boolean).join(' · ')
    : r.estado === 'pedido' ? (eu ? 'Você avisou. Aguardando a liderança confirmar.' : 'A pessoa avisou que já fez.')
    : r.automatico ? dicaAutomatica(r, eu) : null;
  const podeAgir = e.status !== 'concluida' || !eu;
  let botoes: HTMLElement | null = null;
  if (!r.automatico && podeAgir) {
    if (eu && r.estado === 'falta' && e.status !== 'proxima') {
      botoes = h('button', { class: 'botao botao-secundario botao-pequeno', type: 'button',
        onclick: executar(() => rpc('informar_requisito', { p_requisito: r.id }), 'Avisado. A liderança vai confirmar.', recarregar) }, 'Já fiz');
    } else if (eu && r.estado === 'pedido') {
      botoes = h('button', { class: 'botao-link', type: 'button',
        onclick: executar(() => rpc('informar_requisito', { p_requisito: r.id, p_sim: false }), 'Aviso desfeito.', recarregar) }, 'Desfazer');
    } else if (!eu && e.pode_aprovar) {
      botoes = r.estado === 'feito'
        ? h('button', { class: 'botao-link', type: 'button',
            onclick: executar(() => rpc('confirmar_requisito', { p_pessoa: t.pessoa.id, p_requisito: r.id, p_sim: false }), 'Desfeito.', recarregar) }, 'Desfazer')
        : h('button', { class: 'botao botao-secundario botao-pequeno', type: 'button',
            onclick: executar(() => rpc('confirmar_requisito', { p_pessoa: t.pessoa.id, p_requisito: r.id }), 'Confirmado.', recarregar) },
            r.estado === 'pedido' ? 'Confirmar' : 'Marcar feito');
    }
  }
  return h('li', { class: `trilho-req req-${r.estado}` },
    h('span', { class: 'trilho-req-marca', 'aria-hidden': 'true' }, marca),
    h('div', null,
      h('span', null, r.nome, !r.obrigatorio && h('small', { class: 'pequeno' }, ' (opcional)')),
      r.descricao && h('small', { class: 'pequeno' }, r.descricao),
      detalhe && h('small', { class: 'pequeno' }, detalhe),
      eu && r.curso_id && r.estado === 'falta' && e.status !== 'concluida' && h('a', { class: 'pequeno', href: '#/cursos' }, 'Ver as turmas deste curso →')),
    botoes);
}

function acoesEtapa(e: Etapa, t: Trilho, recarregar: () => unknown) {
  if (e.status === 'aguardando' && e.aprovacao_id) return formAprovar(e.aprovacao_id, t.pessoa.nome, e, recarregar);
  if (e.status === 'concluida') {
    return h('div', { class: 'acoes' }, h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
      if (!confirm(`Desmarcar a etapa "${e.nome}" de ${t.pessoa.nome}?`)) return;
      void executar(() => rpc('marcar_etapa_trilho', { p_pessoa: t.pessoa.id, p_etapa: e.id, p_concluida: false }), 'Etapa desmarcada.', recarregar)(ev);
    } }, 'Desmarcar etapa'));
  }
  return h('div', { class: 'acoes' }, h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
    if (!confirm(`Marcar a etapa "${e.nome}" como concluída para ${t.pessoa.nome}, sem conferir os passos? Use para quem já fez antes do app.`)) return;
    void executar(() => rpc('marcar_etapa_trilho', { p_pessoa: t.pessoa.id, p_etapa: e.id, p_concluida: true }), 'Etapa marcada como concluída.', recarregar)(ev);
  } }, 'Marcar etapa como concluída'));
}

function formAprovar(id: string, nome: string, e: { nome: string; libera: string[] }, recarregar: () => unknown) {
  const comentario = h('textarea', { rows: 2, maxlength: 600, placeholder: 'Recado para a pessoa (obrigatório no "Ainda não")', 'aria-label': 'Recado' });
  return h('div', { class: 'trilho-aprovar' },
    e.libera.includes('membro') && h('p', { class: 'pequeno' }, `Aprovando, ${primeiro(nome)} passa a ser Membro.`),
    comentario,
    h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'button',
        onclick: executar(() => rpc('decidir_aprovacao_trilho', { p_id: id, p_aprovar: true, p_comentario: comentario.value }), 'Etapa aprovada. A pessoa recebe um aviso.', recarregar) }, 'Aprovar'),
      h('button', { class: 'botao botao-secundario', type: 'button',
        onclick: executar(() => rpc('decidir_aprovacao_trilho', { p_id: id, p_aprovar: false, p_comentario: comentario.value }), 'Recado enviado.', recarregar) }, 'Ainda não')));
}

// =====================================================================
// Fila de aprovação (pastores e liderança do Raízes)
// =====================================================================
export async function telaAprovacoesTrilho(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let f: Fila;
  try {
    f = await rpc<Fila>('fila_trilho');
  } catch (e) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Aprovações do Trilho'), h('p', null, mensagemDeErro(e))));
  }
  const recarregar = () => telaAprovacoesTrilho(alvo);
  const marcaReq = (s: EstadoReq) => (s === 'feito' ? '✓' : s === 'pedido' ? '⏳' : '○');

  const aptos = h('section', { class: 'cartao' },
    h('h2', null, `Etapas para aprovar${f.aptos.length ? ` (${f.aptos.length})` : ''}`),
    f.aptos.length
      ? h('ul', { class: 'lista-trilho-fila' }, f.aptos.map((a) => h('li', null,
          h('div', { class: 'fila-cabeca' },
            h('strong', null, a.nome),
            h('small', { class: 'pequeno' }, `Etapa ${a.ordem} · ${a.etapa} · desde ${dataBR(a.criado_em)} · `,
              h('a', { href: `#/trilho/pessoa/${a.pessoa_id}` }, 'ver o Trilho'))),
          h('div', { class: 'selos' }, a.requisitos.map((r) => h('span', { class: `selo${r.estado === 'feito' ? ' selo-lider' : ' selo-apagado'}` },
            `${marcaReq(r.estado)} ${r.nome}${r.obrigatorio ? '' : ' (opcional)'}`))),
          formAprovar(a.id, a.nome, { nome: a.etapa, libera: a.libera }, recarregar))))
      : h('p', { class: 'pequeno' }, 'Ninguém aguardando aprovação.'));

  const pedidos = h('section', { class: 'cartao' },
    h('h2', null, `"Já fiz" para confirmar${f.pedidos.length ? ` (${f.pedidos.length})` : ''}`),
    f.pedidos.length
      ? h('ul', { class: 'lista-simples' }, f.pedidos.map((p) => h('li', null,
          h('span', null, h('strong', null, p.nome),
            h('small', null, `${p.requisito} · etapa ${p.ordem} · avisou em ${dataBR(p.informado_em)}`)),
          h('span', { class: 'linha-botoes' },
            h('button', { class: 'botao botao-secundario botao-pequeno', type: 'button',
              onclick: executar(() => rpc('confirmar_requisito', { p_pessoa: p.pessoa_id, p_requisito: p.requisito_id }), 'Confirmado.', recarregar) }, 'Confirmar'),
            h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
              if (!confirm(`Tirar o aviso de ${p.nome} sobre "${p.requisito}"?`)) return;
              void executar(() => rpc('confirmar_requisito', { p_pessoa: p.pessoa_id, p_requisito: p.requisito_id, p_sim: false }), 'Aviso retirado.', recarregar)(ev);
            } }, 'Não confere')))))
      : h('p', { class: 'pequeno' }, 'Nenhum aviso para confirmar.'));

  const decididas = f.decididas.length > 0 && h('details', { class: 'cartao' },
    h('summary', null, `Decididas nos últimos 30 dias (${f.decididas.length})`),
    h('ul', { class: 'lista-simples' }, f.decididas.map((d) => h('li', null,
      h('span', null, h('a', { href: `#/trilho/pessoa/${d.pessoa_id}` }, h('strong', null, d.nome)),
        h('small', null, [`Etapa ${d.ordem} · ${d.etapa}`, d.status === 'aprovada' ? 'aprovada' : 'ainda não', d.por && `por ${primeiro(d.por)}`, dataBR(d.decidido_em)].filter(Boolean).join(' · ')),
        d.comentario && h('small', null, d.comentario))))));

  trocar(alvo,
    h('p', { class: 'ajuda' }, 'O Trilho sugere, uma pessoa aprova. Quando alguém cumpre os passos de uma etapa, aparece aqui.'),
    aptos, pedidos, decididas,
    estado.pessoa && ['adm'].includes(estado.pessoa.papel) && h('a', { class: 'atalho', href: '#/trilho/editar' },
      h('span', { class: 'atalho-icone' }, icone('lapis', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Editar o Trilho'), h('small', null, 'Etapas, passos e quem aprova')),
      icone('seta', 16)));
}

// =====================================================================
// Editor do Trilho (ADM)
// =====================================================================
export async function telaEditarTrilho(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let cfg: { config: { exigir_servir?: boolean; exigir_discipular?: boolean }; etapas: EtapaEdicao[]; cursos: { id: string; nome: string }[] };
  try {
    cfg = await rpc('trilho_config');
  } catch (e) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Editar o Trilho'), h('p', null, mensagemDeErro(e))));
  }
  const etapas = cfg.etapas;
  const config = { exigir_servir: !!cfg.config.exigir_servir, exigir_discipular: !!cfg.config.exigir_discipular };
  const lista = h('ol', { class: 'lista-trilho-edicao' });

  const marcar = (arr: string[], v: string, sim: boolean) => (sim ? [...new Set([...arr, v])] : arr.filter((x) => x !== v));
  const mover = <T,>(arr: T[], i: number, d: number) => { [arr[i], arr[i + d]] = [arr[i + d], arr[i]]; desenhar(); };

  const linhaReq = (e: EtapaEdicao, r: ReqEdicao, j: number) => {
    const meses = h('input', { type: 'number', min: 0, max: 120, value: r.parametro ?? '', 'aria-label': 'Meses no GC', class: 'campo-meses',
      oninput: (ev: Event) => { const v = (ev.target as HTMLInputElement).value; r.parametro = v === '' ? null : Number(v); } });
    return h('li', { class: 'trilho-req-edicao' },
      h('input', { type: 'text', maxlength: 80, value: r.nome, 'aria-label': `Passo ${j + 1}`, placeholder: 'Nome do passo',
        oninput: (ev: Event) => { r.nome = (ev.target as HTMLInputElement).value; } }),
      h('div', { class: 'linha-form' },
        h('select', { 'aria-label': 'Tipo', onchange: (ev: Event) => { r.tipo = (ev.target as HTMLSelectElement).value; desenhar(); } },
          TIPOS.map(([k, rot]) => h('option', { value: k, selected: r.tipo === k }, rot))),
        r.tipo === 'tempo_gc' && h('label', { class: 'pequeno' }, meses, ' meses')),
      r.tipo === 'curso' && h('select', { 'aria-label': 'Curso ligado', onchange: (ev: Event) => { r.curso_id = (ev.target as HTMLSelectElement).value || null; } },
        h('option', { value: '' }, 'Sem curso no app (a pessoa avisa "Já fiz")'),
        cfg.cursos.map((c) => h('option', { value: c.id, selected: r.curso_id === c.id }, `Concluir: ${c.nome}`))),
      h('div', { class: 'linha-form' },
        h('label', { class: 'checkbox' }, h('input', { type: 'checkbox', checked: r.obrigatorio,
          onchange: (ev: Event) => { r.obrigatorio = (ev.target as HTMLInputElement).checked; } }), 'Obrigatório'),
        h('span', { class: 'linha-botoes' },
          h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Subir passo', disabled: j === 0, onclick: () => mover(e.requisitos, j, -1) }, '↑'),
          h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Descer passo', disabled: j === e.requisitos.length - 1, onclick: () => mover(e.requisitos, j, 1) }, '↓'),
          h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Tirar passo', onclick: () => { e.requisitos.splice(j, 1); desenhar(); } }, '×'))));
  };

  const desenhar = () => trocar(lista, etapas.map((e, i) => h('li', { class: 'cartao', style: `--cor:${e.cor ?? 'var(--destaque)'}` },
    h('div', { class: 'etapa-edicao-cabeca' },
      h('span', { class: 'trilho-numero' }, String(i + 1)),
      h('strong', null, `Etapa ${i + 1}`),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Subir etapa', disabled: i === 0, onclick: () => mover(etapas, i, -1) }, '↑'),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Descer etapa', disabled: i === etapas.length - 1, onclick: () => mover(etapas, i, 1) }, '↓'),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Tirar etapa', onclick: () => {
        if (!confirm(`Tirar a etapa "${e.nome}"? Quem já concluiu continua com o histórico guardado.`)) return;
        etapas.splice(i, 1); desenhar();
      } }, '×')),
    h('input', { type: 'text', maxlength: 60, value: e.nome, placeholder: 'Nome da etapa', 'aria-label': `Nome da etapa ${i + 1}`, class: 'etapa-edicao-nome',
      oninput: (ev: Event) => { e.nome = (ev.target as HTMLInputElement).value; } }),
    h('textarea', { rows: 2, maxlength: 600, placeholder: 'Descrição curta', 'aria-label': 'Descrição',
      oninput: (ev: Event) => { e.descricao = (ev.target as HTMLTextAreaElement).value; } }, e.descricao ?? ''),
    h('div', { class: 'cores' }, CORES.map((c) => h('button', { type: 'button', class: `cor${e.cor === c ? ' escolhida' : ''}`, style: `background:${c}`,
      'aria-label': `Cor ${c}`, onclick: () => { e.cor = c; desenhar(); } }))),
    h('fieldset', { class: 'grupo-opcoes' }, h('legend', null, 'Ao aprovar, libera'),
      Object.entries(LIBERA).map(([k, rot]) => h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', checked: e.libera.includes(k), onchange: (ev: Event) => { e.libera = marcar(e.libera, k, (ev.target as HTMLInputElement).checked); } }), rot))),
    h('fieldset', { class: 'grupo-opcoes' }, h('legend', null, 'Quem aprova'),
      APROVADORES.map(([k, rot]) => h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', checked: e.aprovadores.includes(k), onchange: (ev: Event) => { e.aprovadores = marcar(e.aprovadores, k, (ev.target as HTMLInputElement).checked); } }), rot))),
    h('h3', null, 'Passos'),
    h('ol', { class: 'lista-req-edicao' }, e.requisitos.map((r, j) => linhaReq(e, r, j))),
    h('button', { class: 'botao-link', type: 'button', onclick: () => { e.requisitos.push({ nome: '', tipo: 'outro', parametro: null, obrigatorio: true }); desenhar(); } }, '+ Passo'))));
  desenhar();

  const interruptor = (chave: keyof typeof config, titulo: string, texto: string) => h('label', { class: 'interruptor' },
    h('span', null, h('strong', null, titulo), h('small', null, texto)),
    h('input', { type: 'checkbox', role: 'switch', checked: config[chave], onchange: (ev: Event) => { config[chave] = (ev.target as HTMLInputElement).checked; } }));

  trocar(alvo,
    h('p', { class: 'pequeno intro' }, 'Os propósitos nunca mudam, mas os programas sempre se ajustam. Etapas e passos tirados ficam guardados no histórico de quem já fez.'),
    lista,
    h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => {
      etapas.push({ nome: '', descricao: null, cor: CORES[etapas.length % CORES.length], libera: [], aprovadores: ['pastores', 'lideres_raizes'], requisitos: [] });
      desenhar();
    } }, '+ Nova etapa'),
    h('section', { class: 'cartao' },
      h('h2', null, 'Exigir o Trilho'),
      h('p', { class: 'pequeno' }, 'Desligado, servir e discipular continuam como hoje. Ligado, só quem concluiu a etapa que libera aquilo.'),
      interruptor('exigir_servir', 'Para entrar nas escalas', 'Precisa da etapa que libera "Servir nos ministérios"'),
      interruptor('exigir_discipular', 'Para ser indicado como discipulador', 'Precisa da etapa que libera "Ser discipulador" (pastores e líderes de GC não precisam)')),
    h('div', { class: 'barra-salvar' },
      h('button', { class: 'botao botao-primario botao-bloco', type: 'button',
        onclick: executar(() => rpc('salvar_trilho', { p_etapas: etapas, p_config: config }), 'Trilho salvo.', () => telaEditarTrilho(alvo)) }, 'Salvar Trilho')));
}
