// Minhas metas: quatro pilares, passos, porcentagem e diário. Privadas: só a própria pessoa vê.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { ir } from '../base/roteador';
import { supabase } from '../base/supabase';
import { dataBR } from '../pessoas/dados';
import { hojeLocal } from '../agenda/agenda';
import { EXEMPLOS, PILARES, type Exemplo, type Medida, type Pilar } from './exemplos';

interface Passo { id: string; titulo: string; prazo: string | null; feito: boolean }
interface Meta {
  id: string; ano: number; pilar: Pilar; titulo: string; porque: string | null; versiculo: string | null; resultado: string | null;
  medida: Medida; alvo: number | null; unidade: string | null; progresso: number; prazo: string | null;
  status: 'andamento' | 'pausada' | 'concluida'; percentual: number; passos: Passo[];
  comentarios: { id: string; texto: string; criado_em: string }[];
}
interface Metas { ano: number; anos: number[]; pode_criar: boolean; metas: Meta[] }

const LIMITE = 2;
const ordemPilares = Object.keys(PILARES) as Pilar[];

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const falhou = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('p', null, mensagemDeErro(e)), h('a', { href: '#/metas' }, 'Ver minhas metas')));
const barra = (pct: number, rotulo: string) => h('div', { class: 'progresso', role: 'progressbar', 'aria-label': rotulo, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
  h('span', { style: `width:${pct}%` }));
const atrasado = (prazo: string | null) => Boolean(prazo && prazo < hojeLocal());

/** Cartão na aba Crescer */
export function cartaoMetasCrescer() {
  return h('a', { class: 'cartao cartao-link', href: '#/metas' },
    icone('estrela', 28),
    h('div', null, h('strong', null, 'Minhas metas'), h('p', { class: 'pequeno' }, 'Um ano com propósito: metas simples, passo a passo. Só você vê.')),
    icone('seta', 20));
}

// =====================================================================
// Todas as metas do ano, por pilar
// =====================================================================
let anoVisto: number | null = null;

export async function telaMetas(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Metas;
  try {
    d = await rpc<Metas>('minhas_metas', { p_ano: anoVisto });
  } catch (e) {
    return void falhou(alvo, e);
  }
  const valendo = d.metas.filter((m) => m.status !== 'pausada');
  const media = valendo.length ? Math.floor(valendo.reduce((s, m) => s + m.percentual, 0) / valendo.length) : 0;
  const concluidas = d.metas.filter((m) => m.status === 'concluida').length;

  const itemMeta = (m: Meta) => {
    const proximo = m.passos.find((p) => !p.feito);
    return h('a', { class: `meta-item meta-${m.status}`, href: `#/metas/${m.id}` },
      h('div', { class: 'meta-item-topo' }, h('strong', null, m.titulo), h('span', { class: 'meta-pct' }, `${m.percentual}%`)),
      barra(m.percentual, m.titulo),
      h('small', null, m.status === 'concluida' ? '✓ Concluída' : m.status === 'pausada' ? 'Pausada'
        : proximo ? `Próximo passo: ${proximo.titulo}` : m.prazo ? `Até ${dataBR(m.prazo)}` : 'Em andamento'));
  };

  trocar(alvo,
    h('section', { class: 'cartao cartao-azul' },
      h('span', { class: 'rotulo' }, 'Um ano com propósito'),
      h('h2', null, `Minhas metas ${d.ano}`),
      d.metas.length
        ? [h('p', null, `${d.metas.length} ${d.metas.length === 1 ? 'meta' : 'metas'}`, concluidas > 0 && ` · ${concluidas} ${concluidas === 1 ? 'concluída' : 'concluídas'}`, ` · ${media}% do caminho`),
          barra(media, 'Andamento geral')]
        : [h('p', null, 'Escolha poucas metas, claras e possíveis. Uma em cada pilar já é um ótimo começo.'),
          h('p', { class: 'pequeno' }, '“Consagre ao Senhor tudo o que você faz, e os seus planos serão bem-sucedidos.” Provérbios 16:3')],
      h('p', { class: 'pequeno meta-privada' }, icone('escudo', 16), ' Só você vê as suas metas.'),
      d.anos.length > 1 && h('div', { class: 'chips' }, d.anos.map((a) => h('button', { class: `chip${a === d.ano ? ' ativo' : ''}`, type: 'button', 'aria-pressed': String(a === d.ano),
        onclick: () => { anoVisto = a; void telaMetas(alvo); } }, String(a))))),
    ordemPilares.map((k) => {
      const p = PILARES[k];
      const minhas = d.metas.filter((m) => m.pilar === k);
      const cabe = d.pode_criar && minhas.filter((m) => m.status === 'andamento').length < LIMITE;
      return h('section', { class: 'cartao meta-pilar' },
        h('div', { class: 'meta-pilar-topo' }, icone(p.icone, 24), h('div', null, h('h2', null, p.nome), h('p', { class: 'pequeno' }, minhas.length ? p.dica : p.pergunta))),
        minhas.map(itemMeta),
        cabe && h('a', { class: minhas.length ? 'botao-link' : 'botao botao-secundario', href: `#/metas/nova/${k}/${d.ano}` }, minhas.length ? '+ Outra meta' : '+ Criar meta'));
    }));
}

// =====================================================================
// Criar e editar
// =====================================================================
const PASSOS_MAX = 12;
const NOMES_MEDIDA: Record<Medida, [string, string]> = {
  passos: ['Pelos passos', 'A porcentagem sobe a cada passo concluído'],
  quantidade: ['Por quantidade', 'Ex.: 40 cultos no lar, 12 livros'],
  percentual: ['Eu informo a %', 'Você atualiza a porcentagem quando quiser'],
};

export async function telaFormMeta(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  let m: Meta | null = null;
  if (params.id) {
    carregando(alvo);
    try { m = await rpc<Meta>('minha_meta', { p_id: params.id }); } catch (e) { return void falhou(alvo, e); }
  }
  const ano = m?.ano ?? (Number(params.ano) || Number(hojeLocal().slice(0, 4)));
  const inicial: Pilar = m?.pilar ?? (params.pilar in PILARES ? params.pilar as Pilar : 'deus');

  const pilar = h('select', null, ordemPilares.map((k) => h('option', { value: k, selected: k === inicial }, PILARES[k].nome)));
  const pergunta = h('p', { class: 'pequeno' });
  const titulo = h('input', { type: 'text', maxlength: 120, required: true, placeholder: 'Ex.: Fazer culto no lar toda semana', value: m?.titulo ?? '' });
  const porque = h('textarea', { rows: 2, maxlength: 500, placeholder: 'O propósito por trás da meta' }, m?.porque ?? '');
  const versiculo = h('input', { type: 'text', maxlength: 60, placeholder: 'Ex.: Js 24:15', value: m?.versiculo ?? '' });
  const resultado = h('input', { type: 'text', maxlength: 200, placeholder: 'Ex.: 40 cultos no lar durante o ano', value: m?.resultado ?? '' });
  const alvoQtd = h('input', { type: 'number', min: 1, max: 100000, inputmode: 'numeric', value: m?.alvo ?? '' });
  const unidade = h('input', { type: 'text', maxlength: 30, placeholder: 'cultos, livros, dias…', value: m?.unidade ?? '' });
  const prazo = h('input', { type: 'date', min: `${ano}-01-01`, max: `${ano}-12-31`, value: m?.prazo ?? `${ano}-12-31` });
  const qtd = h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Quanto quero alcançar', alvoQtd), h('label', { class: 'campo' }, 'De quê', unidade));

  let medida: Medida = m?.medida ?? 'passos';
  const opcoes = h('div', { class: 'meta-medidas', role: 'radiogroup', 'aria-label': 'Como vou medir' });
  const ajudaPassos = h('p', { class: 'pequeno' });
  const desenharMedida = () => {
    trocar(opcoes, (Object.keys(NOMES_MEDIDA) as Medida[]).map((k) => h('label', { class: 'meta-medida' },
      h('input', { type: 'radio', name: 'medida', value: k, checked: k === medida, onchange: () => { medida = k; mostrarMedida(); } }),
      h('span', null, h('strong', null, NOMES_MEDIDA[k][0]), h('small', null, NOMES_MEDIDA[k][1])))));
    mostrarMedida();
  };
  const mostrarMedida = () => {
    qtd.hidden = medida !== 'quantidade';
    ajudaPassos.textContent = medida === 'passos' ? 'Divida a meta em partes pequenas. Cada passo concluído aumenta a porcentagem.' : 'O que você precisa fazer para chegar lá? (opcional)';
  };

  const lista = h('ul', { class: 'meta-form-passos' });
  const mais = h('button', { class: 'botao-link', type: 'button', onclick: () => novoPasso().querySelector('input')!.focus() }, '+ Adicionar passo');
  const contar = () => { mais.hidden = lista.childElementCount >= PASSOS_MAX; };
  const novoPasso = (p?: Partial<Passo>) => {
    const li = h('li', { dataset: { id: p?.id ?? '' } },
      h('input', { type: 'text', maxlength: 120, value: p?.titulo ?? '', placeholder: 'Um passo simples', 'aria-label': 'Passo' }),
      h('input', { type: 'date', value: p?.prazo ?? '', 'aria-label': 'Data do passo (opcional)' }),
      h('button', { class: 'chip-x', type: 'button', 'aria-label': 'Tirar passo', onclick: () => { li.remove(); contar(); } }, '×'));
    lista.append(li);
    contar();
    return li;
  };

  const usar = (e: Exemplo) => {
    titulo.value = e.titulo; porque.value = e.porque; versiculo.value = e.versiculo ?? ''; resultado.value = e.resultado;
    alvoQtd.value = String(e.alvo ?? ''); unidade.value = e.unidade ?? '';
    prazo.value = `${ano}-${String(e.mes).padStart(2, '0')}-${new Date(ano, e.mes, 0).getDate()}`;
    medida = e.medida;
    lista.replaceChildren();
    e.passos.forEach((t) => novoPasso({ titulo: t }));
    desenharMedida();
    avisar('Exemplo preenchido. Agora deixe com a sua cara.');
    titulo.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const exemplos = h('div', { class: 'meta-exemplos' });
  const mudarPilar = () => {
    const k = pilar.value as Pilar;
    pergunta.textContent = PILARES[k].pergunta;
    trocar(exemplos, !m && [h('p', { class: 'rotulo' }, 'Precisa de uma ideia? Toque para usar'),
      EXEMPLOS[k].map((e) => h('button', { class: 'meta-exemplo', type: 'button', onclick: () => usar(e) }, h('strong', null, e.titulo), h('small', null, e.resultado)))]);
  };
  pilar.addEventListener('change', mudarPilar);
  mudarPilar();
  desenharMedida();
  if (m) m.passos.forEach(novoPasso); else for (let i = 0; i < 3; i++) novoPasso();

  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, m ? 'Salvar' : 'Criar meta');
  trocar(alvo, h('form', { class: 'form-meta', onsubmit: async (ev: Event) => {
    ev.preventDefault();
    const passos = [...lista.children].map((li) => {
      const [t, d] = li.querySelectorAll('input');
      return { id: (li as HTMLElement).dataset.id || null, titulo: t.value.trim(), prazo: d.value || null };
    }).filter((p) => p.titulo);
    if (m && m.medida !== medida && m.medida !== 'passos' && m.progresso > 0 && !confirm('Mudar a forma de medir recomeça a contagem desta meta. Continuar?')) return;
    salvar.disabled = true;
    try {
      const id = await rpc<string>('salvar_meta', { p_id: m?.id ?? null, p_dados: { ano, pilar: pilar.value, titulo: titulo.value, porque: porque.value, versiculo: versiculo.value,
        resultado: resultado.value, medida, alvo: alvoQtd.value || null, unidade: unidade.value, prazo: prazo.value || null, passos } });
      avisar(m ? 'Meta atualizada.' : 'Meta criada. Um passo de cada vez!');
      ir(`/metas/${id}`);
    } catch (e) {
      salvar.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  } },
    h('section', { class: 'cartao' },
      h('h2', null, m ? 'Editar meta' : `Nova meta para ${ano}`),
      h('label', { class: 'campo' }, 'Pilar', pilar), pergunta, exemplos),
    h('section', { class: 'cartao' },
      h('label', { class: 'campo' }, '1. O que quero alcançar?', titulo),
      h('label', { class: 'campo' }, '2. Por que isso importa?', porque),
      h('label', { class: 'campo' }, 'Versículo (opcional)', versiculo),
      h('label', { class: 'campo' }, '3. Como vou saber que consegui?', resultado),
      h('label', { class: 'campo' }, '4. Até quando?', prazo)),
    h('section', { class: 'cartao' }, h('h2', null, 'Como vou medir'), opcoes, qtd),
    h('section', { class: 'cartao' }, h('h2', null, 'Passos'), ajudaPassos, lista, mais),
    salvar));
}

// =====================================================================
// Uma meta: passos, progresso e diário
// =====================================================================
export async function telaMeta(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let m: Meta;
  try { m = await rpc<Meta>('minha_meta', { p_id: params.id }); } catch (e) { return void falhou(alvo, e); }
  const recarregar = () => telaMeta(alvo, params);
  const executar = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) avisar(ok);
    } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
    await recarregar();
  };
  const situacao = (p_status: Meta['status'], ok: string) => () => executar(() => rpc('mudar_situacao_meta', { p_meta: m.id, p_status }), ok);
  const aberta = m.status === 'andamento';
  const registrar = (valor: number) => executar(() => rpc('registrar_progresso_meta', { p_meta: m.id, p_valor: valor }), 'Progresso registrado.');

  const medidor = () => {
    if (!aberta || m.medida === 'passos') return null;
    if (m.medida === 'percentual') {
      const saida = h('output', null, `${m.progresso}%`);
      const faixa = h('input', { type: 'range', min: 0, max: 100, step: 5, value: m.progresso, 'aria-label': 'Porcentagem da meta',
        oninput: () => { saida.textContent = `${faixa.value}%`; }, onchange: () => registrar(Number(faixa.value)) });
      return h('div', { class: 'meta-faixa' }, h('span', null, 'Arraste para atualizar'), faixa, saida);
    }
    const campo = h('input', { type: 'number', min: 0, max: 100000, inputmode: 'numeric', value: m.progresso, 'aria-label': 'Quanto já fiz',
      onchange: () => { if (campo.value !== '') void registrar(Number(campo.value)); } });
    return h('div', { class: 'meta-contador' },
      h('button', { class: 'botao botao-secundario', type: 'button', 'aria-label': 'Tirar 1', disabled: m.progresso === 0, onclick: () => registrar(m.progresso - 1) }, '−'),
      campo,
      h('button', { class: 'botao botao-primario', type: 'button', 'aria-label': 'Somar 1', onclick: () => registrar(m.progresso + 1) }, '+ 1'),
      h('span', { class: 'pequeno' }, `de ${m.alvo} ${m.unidade ?? ''}`));
  };

  const texto = h('textarea', { rows: 2, maxlength: 1000, required: true, placeholder: 'Como foi esta semana? O que Deus tem ensinado?', 'aria-label': 'Novo comentário' });
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('span', { class: 'rotulo' }, PILARES[m.pilar].nome),
      h('h2', null, m.titulo),
      h('div', { class: 'meta-numero' }, h('strong', null, `${m.percentual}%`),
        h('span', { class: 'pequeno' }, m.status === 'concluida' ? 'Concluída' : m.status === 'pausada' ? 'Pausada' : m.prazo ? `até ${dataBR(m.prazo)}${atrasado(m.prazo) ? ' · prazo passou, que tal ajustar?' : ''}` : 'Em andamento')),
      barra(m.percentual, m.titulo),
      medidor(),
      (m.porque || m.versiculo) && h('blockquote', { class: 'meta-porque' }, m.porque, m.versiculo && h('cite', null, m.versiculo)),
      m.resultado && h('p', { class: 'pequeno' }, h('strong', null, 'Vou saber que consegui: '), m.resultado),
      aberta && m.percentual >= 100 && h('button', { class: 'botao botao-primario', type: 'button', onclick: situacao('concluida', 'Meta concluída. Deus seja louvado!') }, 'Concluir a meta 🎉'),
      m.status === 'pausada' && h('button', { class: 'botao botao-primario', type: 'button', onclick: situacao('andamento', 'Meta retomada.') }, 'Retomar'),
      m.status === 'concluida' && h('p', null, '“Até aqui o Senhor nos ajudou.” 1 Samuel 7:12')),
    m.passos.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, `Passos (${m.passos.filter((p) => p.feito).length} de ${m.passos.length})`),
      h('ul', { class: 'meta-passos' }, m.passos.map((p) => h('li', null, h('label', null,
        h('input', { type: 'checkbox', checked: p.feito, disabled: !aberta, onchange: (e: Event) => executar(() => rpc('marcar_passo_meta', { p_passo: p.id, p_sim: (e.target as HTMLInputElement).checked })) }),
        h('span', { class: p.feito ? 'feito' : '' }, p.titulo, p.prazo && h('small', { class: !p.feito && aberta && atrasado(p.prazo) ? 'atrasado' : '' }, `até ${dataBR(p.prazo)}`))))))),
    h('section', { class: 'cartao' },
      h('h2', null, 'Diário da meta'),
      h('form', { class: 'meta-comentar', onsubmit: (ev: Event) => { ev.preventDefault(); void executar(() => rpc('comentar_meta', { p_meta: m.id, p_texto: texto.value })); } },
        texto, h('button', { class: 'botao botao-secundario', type: 'submit' }, 'Anotar')),
      m.comentarios.length > 0 && h('ul', { class: 'meta-comentarios' }, m.comentarios.map((c) => h('li', null,
        h('div', { class: 'linha' }, h('small', null, new Date(c.criado_em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: 'numeric', month: 'long', year: 'numeric' })),
          h('button', { class: 'chip-x', type: 'button', 'aria-label': 'Apagar comentário', onclick: () => { if (confirm('Apagar este comentário?')) void executar(() => rpc('apagar_comentario_meta', { p_id: c.id })); } }, '×')),
        h('p', null, c.texto))))),
    h('div', { class: 'linha linha-botoes meta-acoes' },
      h('a', { class: 'botao-link', href: `#/metas/${m.id}/editar` }, 'Editar'),
      aberta && h('button', { class: 'botao-link', type: 'button', onclick: situacao('pausada', 'Meta pausada. Volte quando quiser.') }, 'Pausar'),
      aberta && m.percentual < 100 && h('button', { class: 'botao-link', type: 'button', onclick: () => { if (confirm('Marcar a meta como concluída?')) void situacao('concluida', 'Meta concluída. Deus seja louvado!')(); } }, 'Concluir'),
      m.status === 'concluida' && h('button', { class: 'botao-link', type: 'button', onclick: situacao('andamento', 'Meta reaberta.') }, 'Reabrir'),
      h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
        if (!confirm('Apagar esta meta, os passos e o diário? Não dá para desfazer.')) return;
        try { await rpc('apagar_meta', { p_id: m.id }); avisar('Meta apagada.'); ir('/metas'); } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
      } }, 'Apagar')));
}
