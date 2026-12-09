// Ministério Raízes: cartão do visitante (sem login), QR Code para o culto
// e a lista de visitantes para acompanhamento.
import qrcode from 'qrcode-generator';
import app from '../../config/app.json';
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../base/dom';
import { DECISOES } from '../agenda/relatorio';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { carregarBairros, celularValido, dataBR, linkWhatsApp, mascararCelular } from '../pessoas/dados';

/** Endereço público do cartão do visitante. */
export const linkCartaoVisitante = () => `${location.origin}${import.meta.env.BASE_URL}#/visitante`;

// =====================================================================
// Cartão do visitante (público)
// =====================================================================
export async function telaCartaoVisitante(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let bairros: { id: string; nome: string }[] = [];
  let opcoes: string[] = ['Amigo ou família', 'Instagram', 'Passei em frente', 'Evento da igreja', 'Outro'];
  try {
    bairros = await carregarBairros();
    const { data } = await supabase.from('configuracoes').select('valor').eq('chave', 'como_conheceu').maybeSingle();
    if (Array.isArray(data?.valor)) opcoes = data.valor as string[];
  } catch {
    // segue com as opções padrão
  }
  const nome = h('input', { type: 'text', required: true, autocomplete: 'name', maxlength: 120 });
  const celular = h('input', { type: 'tel', required: true, inputmode: 'tel', autocomplete: 'tel', placeholder: '(49) 99999-9999',
    oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } });
  const bairro = h('select', null, h('option', { value: '' }, 'Escolha (opcional)'), bairros.map((b) => h('option', { value: b.id }, b.nome)));
  const pilulas = (nomeCampo: string, itens: [string, string][]) => h('div', { class: 'pilulas' },
    itens.map(([v, r]) => h('label', { class: 'pilula' }, h('input', { type: 'radio', name: nomeCampo, value: v }), r)));
  const querGC = h('input', { type: 'checkbox' });
  const pedido = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Se quiser, conte como podemos orar por você.' });
  const aceite = h('input', { type: 'checkbox', required: true });
  const robo = h('input', { type: 'text', name: 'site', tabindex: -1, autocomplete: 'off', 'aria-hidden': 'true', class: 'campo-robo' });
  const enviar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Enviar');

  const form: HTMLFormElement = h('form', { class: 'cartao visitante-form', onsubmit: async (e: Event) => {
    e.preventDefault();
    if (!celularValido(celular.value)) return avisar('Confira o celular, com DDD.', 'erro');
    if (!aceite.checked) return avisar('Para enviar, é preciso concordar com a Política de Privacidade.', 'erro');
    const fd = new FormData(form);
    const primeira = fd.get('primeira');
    enviar.disabled = true;
    const { error } = await supabase.rpc('registrar_visitante', { p_dados: {
      nome: nome.value.trim(), celular: celular.value, bairro_id: bairro.value || null,
      como_conheceu: fd.get('conheceu') ?? null, primeira_vez: primeira === null ? null : primeira === 'sim',
      quer_gc: querGC.checked, pedido_oracao: pedido.value.trim() || null, aceite: true, site: robo.value,
    } });
    if (error) {
      enviar.disabled = false;
      return avisar(mensagemDeErro(error), 'erro');
    }
    window.scrollTo(0, 0);
    trocar(alvo,
      h('section', { class: 'visitante-obrigado' },
        h('img', { src: publico('simbolo.png'), alt: '', width: 72, height: 59, class: 'simbolo-suave' }),
        h('h1', null, `Obrigado, ${nome.value.trim().split(' ')[0]}!`),
        h('p', null, 'Recebemos o seu contato. Alguém do nosso Ministério Raízes vai falar com você pelo WhatsApp nos próximos dias.'),
        querGC.checked && h('p', null, 'Vamos te ajudar a encontrar um Grupo da Casa perto de você. 🏡'),
        h('p', { class: 'frase' }, 'Que alegria ter você aqui. Volte sempre!'),
        h('a', { class: 'botao botao-secundario', href: '#/cultura' }, 'Conheça a nossa igreja'),
      ),
    );
  } },
    h('label', { class: 'campo' }, 'Seu nome', nome),
    h('label', { class: 'campo' }, 'Celular (WhatsApp)', celular),
    h('fieldset', { class: 'campo' }, h('legend', null, 'É a sua primeira vez na ICB?'), pilulas('primeira', [['sim', 'Sim, primeira vez'], ['nao', 'Já vim antes']])),
    h('label', { class: 'campo' }, 'Bairro onde mora', bairro),
    h('fieldset', { class: 'campo' }, h('legend', null, 'Como conheceu a igreja?'), pilulas('conheceu', opcoes.map((o) => [o, o]))),
    h('label', { class: 'checkbox' }, querGC, h('span', null, 'Quero conhecer um Grupo da Casa (encontros nas casas durante a semana)')),
    h('label', { class: 'campo' }, 'Pedido de oração (opcional)', pedido),
    robo,
    h('label', { class: 'checkbox checkbox-destaque' }, aceite,
      h('span', null, 'Concordo que a ICB Caçador guarde estes dados para entrar em contato comigo, conforme a ',
        h('a', { href: publico('privacidade.html'), target: '_blank' }, 'Política de Privacidade'), '.')),
    enviar,
  );

  trocar(alvo,
    h('section', { class: 'visitante-topo' },
      h('p', { class: 'rotulo' }, app.nome),
      h('h1', null, 'Que bom ter você aqui!'),
      h('p', null, 'Deixe o seu contato para a gente te conhecer melhor. Leva menos de 1 minuto.'),
    ),
    form,
  );
}

// =====================================================================
// QR Code do cartão (para imprimir ou mostrar no telão)
// =====================================================================
export function svgQR(texto: string, tamanho = 280, rotulo = `QR Code para ${texto}`) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  const margem = 2;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n + margem * 2} ${n + margem * 2}`);
  svg.setAttribute('width', String(tamanho));
  svg.setAttribute('height', String(tamanho));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', rotulo);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const fundo = document.createElementNS(ns, 'rect');
  fundo.setAttribute('width', '100%');
  fundo.setAttribute('height', '100%');
  fundo.setAttribute('fill', '#fff');
  svg.appendChild(fundo);
  let d = '';
  for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) if (qr.isDark(l, c)) d += `M${c + margem} ${l + margem}h1v1h-1z`;
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#1d2b2a');
  svg.appendChild(path);
  return svg;
}

export function telaQRVisitante(alvo: HTMLElement) {
  const link = linkCartaoVisitante();
  const qr = svgQR(link, 300);
  trocar(alvo,
    h('p', { class: 'ajuda nao-imprimir' }, 'Mostre no telão ou imprima para a recepção. Quem escanear abre o cartão do visitante, sem precisar de conta. Os contatos chegam para o Ministério Raízes.'),
    h('section', { class: 'cartao cartao-qr' },
      h('img', { src: publico('logo.png'), alt: app.nome, class: 'cartao-qr-logo' }),
      h('h2', null, 'Primeira vez aqui?'),
      h('p', null, 'Aponte a câmera do celular e deixe o seu contato.'),
      qr,
      h('p', { class: 'pequeno cartao-qr-link' }, link.replace(/^https?:\/\//, '')),
    ),
    h('div', { class: 'linha linha-botoes nao-imprimir' },
      h('button', { class: 'botao botao-primario', type: 'button', onclick: () => window.print() }, 'Imprimir'),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: async () => {
        try {
          await navigator.clipboard.writeText(link);
          avisar('Link copiado.');
        } catch {
          avisar(link);
        }
      } }, 'Copiar link'),
      h('a', { class: 'botao botao-secundario', href: '#/visitante' }, 'Ver o cartão'),
    ),
  );
}

// =====================================================================
// Funil do Raízes: painel por etapa e a página de cada visitante
// =====================================================================
interface Visitante {
  id: string; nome: string; celular: string | null; bairro_id: string | null; bairro: string | null; como_conheceu: string | null;
  primeira_vez: boolean | null; quer_gc: boolean; pedido_oracao: string | null; origem: 'cartao' | 'gc' | 'culto'; gc: string | null; culto: string | null;
  decisao: 'aceitou_jesus' | 'batismo' | 'reconciliacao' | null;
  etapa: string; etapa_em: string; observacoes: string | null; criado_em: string; contato_em: string | null; contato_por: string | null;
  registrado_por: string | null; responsavel_id: string | null; responsavel: string | null;
  gc_encaminhado_id: string | null; gc_encaminhado: string | null; encaminhado_em: string | null; tem_conta: boolean; ultimo_contato: string | null;
}
interface GCRaizes { id: string; nome: string; bairro_id: string | null; bairro: string | null; dia_semana: number | null; horario: string | null }
interface Painel { eu: string; gere: boolean; visitantes: Visitante[]; equipe: { id: string; nome: string }[]; gcs: GCRaizes[] }
interface Contato { tipo: string; anotacao: string | null; criado_em: string; por: string | null }
interface DetalheVisitante extends Visitante {
  contatos: Contato[];
  conta: { nome: string; papel: string; gc: string | null; discipulador: string | null } | null;
}

export const ETAPAS: Record<string, string> = {
  novo: 'Novo', contato: 'Contato feito', visitou_gc: 'Visitou um GC', discipulado: 'Encaminhado ao Discipulado',
  curso_membresia: 'Curso de Membresia', membro: 'Membro', arquivado: 'Arquivado',
};
const ETAPAS_CURTAS: Record<string, string> = {
  novo: 'Novos', contato: 'Contato', visitou_gc: 'GC', discipulado: 'Discipulado', curso_membresia: 'Curso', membro: 'Membros', arquivado: 'Arquivados',
};
const TIPOS_CONTATO: [string, string][] = [['whatsapp', 'WhatsApp'], ['ligacao', 'Ligação'], ['visita', 'Visita'], ['conversa', 'Conversa no culto'], ['outro', 'Outro']];
const ROTULO_CONTATO: Record<string, string> = { ...Object.fromEntries(TIPOS_CONTATO), gc: 'Grupo da Casa', etapa: 'Etapa' };
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const META_HORAS = 48;

const horasDesde = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;
const quandoFoi = (iso: string) => {
  const horas = horasDesde(iso);
  if (horas < 1) return 'agora há pouco';
  if (horas < 24) return `há ${Math.floor(horas)}h`;
  const d = Math.floor(horas / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
};
const origemVisitante = (v: Visitante) => v.origem === 'gc'
  ? `Visitou o GC ${v.gc ?? ''}${v.registrado_por ? ` (por ${v.registrado_por.split(' ')[0]})` : ''}`
  : v.origem === 'culto' ? `Visitou o ${v.culto ?? 'culto'}` : 'Cartão do visitante';

/** Selo da meta de 48h para o primeiro contato */
function seloMeta(v: Visitante) {
  if (v.etapa !== 'novo') return null;
  const horas = horasDesde(v.criado_em);
  return horas > META_HORAS
    ? h('span', { class: 'selo selo-atrasado' }, `Passou da meta de 48h (${Math.floor(horas / 24)} dias)`)
    : h('span', { class: 'selo selo-pendente' }, `Contato em até ${Math.max(1, Math.ceil(META_HORAS - horas))}h`);
}

async function rpcRaizes<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const acao = (fn: () => Promise<unknown>, ok: string, depois: () => unknown) => async (ev?: Event) => {
  const b = ev?.currentTarget as HTMLButtonElement | undefined;
  if (b) b.disabled = true;
  try {
    await fn();
    avisar(ok);
    await depois();
  } catch (e) {
    if (b) b.disabled = false;
    avisar(mensagemDeErro(e), 'erro');
  }
};

let filtroRaizes = 'novo';
let soMeus = false;

export async function telaRaizes(alvo: HTMLElement) {
  if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let d: Painel;
  try {
    d = await rpcRaizes<Painel>('raizes_lista');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaRaizes(alvo);
  const lista = h('ul', { class: 'lista-grupos lista-raizes' });
  const pilulas = h('div', { class: 'pilulas funil-etapas' });

  const visiveis = () => d.visitantes.filter((v) => !soMeus || v.responsavel_id === d.eu);
  const desenhar = () => {
    const base = visiveis();
    const conta = (e: string) => base.filter((v) => v.etapa === e).length;
    trocar(pilulas, Object.keys(ETAPAS).map((e) => h('label', { class: 'pilula' },
      h('input', { type: 'radio', name: 'etapa-raizes', value: e, checked: e === filtroRaizes, onchange: () => { filtroRaizes = e; desenhar(); } }),
      `${ETAPAS_CURTAS[e]} `, h('span', { class: 'pilula-num' }, String(conta(e))))));
    const vis = base.filter((v) => v.etapa === filtroRaizes);
    trocar(lista, vis.length ? vis.map((v) => cartaoVisitante(v, d, recarregar)) : h('li', { class: 'cartao pequeno' },
      filtroRaizes === 'novo' ? 'Nenhum visitante novo. Que venham muitos!' : `Ninguém em "${ETAPAS[filtroRaizes]}".`));
  };

  const semResp = d.visitantes.filter((v) => v.etapa === 'novo' && !v.responsavel_id).length;
  const atrasados = d.visitantes.filter((v) => v.etapa === 'novo' && horasDesde(v.criado_em) > META_HORAS).length;
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'Do primeiro contato até virar Membro. Quem pega um visitante toca em "Eu cuido". A meta é falar com a pessoa em até 48 horas.'),
    (semResp > 0 || atrasados > 0) && h('p', { class: 'cartao cartao-borda pequeno' }, [
      semResp > 0 && `${semResp} ${semResp === 1 ? 'visitante novo sem responsável' : 'visitantes novos sem responsável'}`,
      atrasados > 0 && `${atrasados} ${atrasados === 1 ? 'passou' : 'passaram'} da meta de 48h`,
    ].filter(Boolean).join(' · ')),
    h('label', { class: 'interruptor interruptor-compacto' },
      h('span', null, h('strong', null, 'Só os meus')),
      h('input', { type: 'checkbox', role: 'switch', checked: soMeus, onchange: (e: Event) => { soMeus = (e.target as HTMLInputElement).checked; desenhar(); } })),
    pilulas,
    lista,
    h('a', { class: 'atalho', href: '#/cartao-visitante' },
      h('span', { class: 'atalho-icone' }, icone('ficha', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'QR Code do cartão do visitante'), h('small', null, 'Para o telão e a recepção')),
      icone('seta', 16)),
  );
  desenhar();
}

function cartaoVisitante(v: Visitante, d: Painel, recarregar: () => unknown) {
  const meu = v.responsavel_id === d.eu;
  return h('li', { class: `grupo-item visitante-item${v.etapa === 'novo' && horasDesde(v.criado_em) > META_HORAS ? ' visitante-atrasado' : ''}` },
    h('a', { class: 'visitante-cabeca', href: `#/raizes/${v.id}` },
      h('div', null,
        h('strong', null, v.nome),
        h('span', { class: 'pequeno' }, [origemVisitante(v), quandoFoi(v.criado_em)].join(' · ')),
        h('span', { class: 'pequeno' }, v.responsavel ? `${meu ? 'Você cuida' : `Com ${v.responsavel.split(' ')[0]}`}${v.ultimo_contato ? ` · último contato ${quandoFoi(v.ultimo_contato)}` : ''}` : 'Sem responsável'),
      ),
      icone('seta', 18)),
    h('div', { class: 'selos' },
      seloMeta(v),
      v.primeira_vez && h('span', { class: 'selo' }, 'Primeira vez'),
      v.quer_gc && h('span', { class: 'selo selo-lider' }, 'Quer um GC'),
      v.decisao && h('span', { class: 'selo selo-decisao' }, DECISOES[v.decisao]),
      v.gc_encaminhado && h('span', { class: 'selo' }, `GC ${v.gc_encaminhado}`),
      v.tem_conta && h('span', { class: 'selo' }, 'Tem conta no app')),
    !v.responsavel_id && v.etapa !== 'arquivado' && h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'button',
        onclick: acao(() => rpcRaizes('definir_responsavel_visitante', { p_id: v.id, p_pessoa: d.eu }), `Você cuida de ${v.nome.split(' ')[0]}.`, recarregar) }, 'Eu cuido')),
  );
}

export async function telaVisitante(alvo: HTMLElement, params: Record<string, string>) {
  if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let v: DetalheVisitante;
  let d: Painel;
  try {
    [v, d] = await Promise.all([rpcRaizes<DetalheVisitante>('visitante_detalhe', { p_id: params.id }), rpcRaizes<Painel>('raizes_lista')]);
  } catch (e) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Visitante'), h('p', null, mensagemDeErro(e))));
  }
  const recarregar = () => telaVisitante(alvo, params);
  const meu = v.responsavel_id === d.eu;
  const primeiroNome = (estado.pessoa?.nome ?? '').split(' ')[0];
  const mensagem = `Olá, ${v.nome.split(' ')[0]}! Aqui é ${primeiroNome}, da ${app.nome}. Que alegria ter você com a gente!`;

  const cabeca = h('section', { class: 'cartao' },
    h('div', { class: 'linha-pessoa' },
      h('div', null,
        h('h2', null, v.nome),
        h('p', { class: 'pequeno' }, [origemVisitante(v), dataBR(v.criado_em)].join(' · '))),
      v.celular && h('a', { class: 'botao-icone', href: `${linkWhatsApp(v.celular)}?text=${encodeURIComponent(mensagem)}`, target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${v.nome}` }, icone('conversa', 20))),
    h('div', { class: 'selos' },
      h('span', { class: 'selo selo-lider' }, ETAPAS[v.etapa]),
      seloMeta(v),
      v.primeira_vez && h('span', { class: 'selo' }, 'Primeira vez'),
      v.quer_gc && h('span', { class: 'selo' }, 'Quer um GC'),
      v.decisao && h('span', { class: 'selo selo-decisao' }, DECISOES[v.decisao])),
    h('p', { class: 'pequeno' }, [v.celular, v.bairro, v.como_conheceu && `conheceu por: ${v.como_conheceu}`].filter(Boolean).join(' · ')),
    v.pedido_oracao && h('p', { class: 'pedido-oracao' }, '🙏 ', v.pedido_oracao),
    v.conta && h('p', { class: 'pequeno' }, h('strong', null, 'Conta no app: '),
      [v.conta.nome, v.conta.papel === 'visitante' ? 'Visitante' : v.conta.papel === 'membro' ? 'Membro' : 'Liderança',
       v.conta.gc ? `GC ${v.conta.gc}` : 'sem GC', v.conta.discipulador ? `discipulado com ${v.conta.discipulador}` : null].filter(Boolean).join(' · ')));

  // Responsável
  const outros = d.equipe.filter((p) => p.id !== v.responsavel_id);
  const trocarResp = !d.gere ? null : h('select', { 'aria-label': 'Passar para outra pessoa' },
    h('option', { value: '' }, 'Passar para…'), outros.map((p) => h('option', { value: p.id }, p.nome)));
  trocarResp?.addEventListener('change', () => {
    const quem = trocarResp.value;
    if (!quem) return;
    void acao(() => rpcRaizes('definir_responsavel_visitante', { p_id: v.id, p_pessoa: quem }), 'Responsável trocado. A pessoa recebe um aviso.', recarregar)();
  });
  const responsavel = h('section', { class: 'cartao' },
    h('h2', null, 'Responsável'),
    h('p', null, v.responsavel ? (meu ? 'Você cuida desta pessoa.' : `${v.responsavel} cuida desta pessoa.`) : 'Ninguém pegou ainda.'),
    h('div', { class: 'acoes' },
      !meu && (!v.responsavel_id || d.gere) && h('button', { class: 'botao botao-primario', type: 'button',
        onclick: acao(() => rpcRaizes('definir_responsavel_visitante', { p_id: v.id, p_pessoa: d.eu }), 'Agora você cuida desta pessoa.', recarregar) }, 'Eu cuido'),
      (meu || (d.gere && v.responsavel_id)) && h('button', { class: 'botao-link', type: 'button',
        onclick: acao(() => rpcRaizes('definir_responsavel_visitante', { p_id: v.id, p_pessoa: null }), 'Responsável retirado.', recarregar) }, meu ? 'Não consigo cuidar' : 'Tirar responsável'),
      trocarResp));

  // Registrar contato
  const tipo = h('select', { 'aria-label': 'Como foi o contato' }, TIPOS_CONTATO.map(([k, r]) => h('option', { value: k }, r)));
  const anotacao = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Como foi? Ex.: respondeu, vem no domingo com a esposa' });
  const contato = v.etapa === 'arquivado' ? null : h('form', { class: 'cartao' },
    h('h2', null, 'Registrar contato'),
    h('label', { class: 'campo' }, 'Como', tipo),
    h('label', { class: 'campo' }, 'Anotação', anotacao),
    h('button', { class: 'botao botao-primario', type: 'submit' }, 'Registrar'));
  contato?.addEventListener('submit', (ev: Event) => {
    ev.preventDefault();
    void acao(() => rpcRaizes('registrar_contato_visitante', { p_id: v.id, p_tipo: tipo.value, p_anotacao: anotacao.value }),
      v.etapa === 'novo' ? 'Contato registrado. Etapa: Contato feito.' : 'Contato registrado.', recarregar)();
  });

  // Encaminhar para um GC (os do bairro da pessoa primeiro)
  const gcs = [...d.gcs].sort((a, b) => Number(b.bairro_id === v.bairro_id && !!v.bairro_id) - Number(a.bairro_id === v.bairro_id && !!v.bairro_id) || a.nome.localeCompare(b.nome));
  const gcSel = h('select', { 'aria-label': 'Grupo da Casa' },
    h('option', { value: '' }, 'Escolher GC…'),
    gcs.map((g) => h('option', { value: g.id, selected: g.id === v.gc_encaminhado_id },
      [g.nome, g.bairro, g.dia_semana != null ? `${DIAS_SEMANA[g.dia_semana]}${g.horario ? ` ${g.horario.slice(0, 5)}` : ''}` : null].filter(Boolean).join(' · '))));
  const encaminhar = v.etapa !== 'arquivado' && v.etapa !== 'membro' && !v.conta?.gc && h('section', { class: 'cartao' },
    h('h2', null, 'Grupo da Casa'),
    h('p', { class: 'pequeno' }, v.gc_encaminhado
      ? `Encaminhado ao GC ${v.gc_encaminhado} em ${dataBR(v.encaminhado_em)}. A liderança do GC recebeu nome, celular e bairro.`
      : 'Ao encaminhar, a liderança do GC recebe nome, celular e bairro para convidar. Os GCs do bairro da pessoa aparecem primeiro.'),
    h('div', { class: 'linha-form' }, gcSel,
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: (ev: Event) => {
        if (!gcSel.value) return avisar('Escolha um GC.', 'erro');
        void acao(() => rpcRaizes('encaminhar_visitante_gc', { p_id: v.id, p_grupo: gcSel.value }), 'Encaminhado. A liderança do GC recebeu um aviso.', recarregar)(ev);
      } }, 'Encaminhar')));

  // Etapa e anotações
  const etapa = h('select', { 'aria-label': 'Etapa' }, Object.entries(ETAPAS).map(([k, r]) => h('option', { value: k, selected: v.etapa === k }, r)));
  etapa.addEventListener('change', () => void acao(() => rpcRaizes('atualizar_visitante', { p_id: v.id, p_etapa: etapa.value }), 'Etapa atualizada.', recarregar)());
  const obs = h('textarea', { rows: 3, placeholder: 'Anotações do acompanhamento' }, v.observacoes ?? '');
  obs.addEventListener('change', () => void acao(() => rpcRaizes('atualizar_visitante', { p_id: v.id, p_observacoes: obs.value }), 'Anotação salva.', () => null)());
  const etapaSec = h('section', { class: 'cartao' },
    h('h2', null, 'Etapa'),
    h('p', { class: 'pequeno' }, v.tem_conta
      ? 'A etapa anda sozinha quando a pessoa entra num GC, ganha um discipulador ou vira Membro. Dá para mudar à mão.'
      : 'Quando a pessoa criar a conta no app com este celular, a etapa passa a andar sozinha.'),
    h('label', { class: 'campo' }, 'Etapa atual', etapa),
    h('label', { class: 'campo' }, 'Anotações', obs));

  const historico = h('section', { class: 'cartao' },
    h('h2', null, 'Histórico'),
    v.contatos.length
      ? h('ul', { class: 'lista-historico' }, v.contatos.map((c) => h('li', null,
          h('span', { class: 'pequeno' }, `${dataBR(c.criado_em)} · ${ROTULO_CONTATO[c.tipo] ?? c.tipo}${c.por ? ` · ${c.por.split(' ')[0]}` : ''}`),
          c.anotacao && h('span', null, c.anotacao))))
      : h('p', { class: 'pequeno' }, 'Nenhum contato registrado ainda.'));

  trocar(alvo, cabeca, responsavel, contato, encaminhar, etapaSec, historico);
}

// =====================================================================
// Na página do GC: visitantes que o Raízes encaminhou (para a liderança)
// =====================================================================
export async function secaoEncaminhadosGC(grupo: string): Promise<HTMLElement | null> {
  const { data, error } = await supabase.rpc('encaminhados_gc', { p_grupo: grupo });
  const lista = (error ? [] : data ?? []) as { id: string; nome: string; celular: string | null; bairro: string | null; encaminhado_em: string; responsavel: string | null; resposta: string | null }[];
  if (!lista.length) return null;
  const sec = h('section', { class: 'cartao cartao-borda' },
    h('h2', null, `Visitantes para convidar (${lista.length})`),
    h('p', { class: 'pequeno' }, 'O Raízes encaminhou estas pessoas para o seu GC. Convide e depois conte se a pessoa veio.'),
    h('ul', { class: 'lista-simples' }, lista.map((v) => h('li', null,
      h('span', null,
        h('strong', null, v.nome),
        h('small', null, [v.bairro, `encaminhado em ${dataBR(v.encaminhado_em)}`, v.responsavel && `Raízes: ${v.responsavel.split(' ')[0]}`].filter(Boolean).join(' · ')),
        v.resposta && !v.resposta.startsWith('Veio') && h('small', null, v.resposta)),
      v.resposta?.startsWith('Veio') ? h('span', { class: 'selo selo-lider' }, '✓ Veio') : h('span', { class: 'linha-botoes' },
        v.celular && h('a', { class: 'botao-icone', href: linkWhatsApp(v.celular), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${v.nome}` }, icone('conversa', 20)),
        h('button', { class: 'botao-link', type: 'button', onclick: acao(() => rpcRaizes('visita_gc_encaminhado', { p_id: v.id, p_veio: true }), 'Que bom! O Raízes foi avisado.', () => recarregar()) }, 'Veio'),
        h('button', { class: 'botao-link', type: 'button', onclick: acao(() => rpcRaizes('visita_gc_encaminhado', { p_id: v.id, p_veio: false }), 'Anotado. O Raízes foi avisado.', () => recarregar()) }, 'Ainda não'))))));
  const recarregar = async () => { const novo = await secaoEncaminhadosGC(grupo); if (novo) sec.replaceWith(novo); else sec.remove(); };
  return sec;
}
