// Pequeno utilitário para montar telas sem framework.
// Todo texto passa por textContent, então nunca há injeção de HTML.

type Filho = Node | string | number | null | undefined | false | Filho[];
type Atributos = Record<string, unknown> & {
  class?: string;
  style?: string;
};

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Atributos | null = null,
  ...filhos: Filho[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      } else if (k === 'dataset' && typeof v === 'object') {
        Object.assign(el.dataset, v);
      } else if (v === true) {
        el.setAttribute(k, '');
      } else {
        el.setAttribute(k, String(v));
      }
    }
  }
  anexar(el, filhos);
  return el;
}

function anexar(el: Node, filhos: Filho[]) {
  for (const f of filhos) {
    if (f === null || f === undefined || f === false) continue;
    if (Array.isArray(f)) anexar(el, f);
    else if (f instanceof Node) el.appendChild(f);
    else el.appendChild(document.createTextNode(String(f)));
  }
}

/** Ícones de traço simples (SVG inline), desenhados para 24×24. */
const ICONES: Record<string, string> = {
  inicio: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10',
  gc: 'M3 20c0-3 3-5 6-5s6 2 6 5M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16 13a3 3 0 1 0 0-6M17 15c2.5.3 4 2 4 5',
  agenda: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  crescer: 'M12 21V11M12 11C12 7 9 4 5 4c0 4 3 7 7 7zM12 14c0-3 3-6 7-6 0 4-3 6-7 6',
  mais: 'M4 7h16M4 12h16M4 17h16',
  voltar: 'M15 5l-7 7 7 7',
  sair: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  cultura: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z',
  pessoas: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 20c0-3 3-5 6-5s6 2 6 5M17 11a3 3 0 1 0 0-6M22 20c0-3-2-5-5-5',
  escudo: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7zM9 12l2 2 4-4',
  config: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  instalar: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  lapis: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  seta: 'M9 5l7 7-7 7',
  grafico: 'M3 21h18M6 21V11M11 21V5M16 21v-7M21 21V9',
  livro: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14',
  relogio: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2',
  casa: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5',
  estrela: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  coracao: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  olho: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  conversa: 'M4 20l1.3-3.9A8 8 0 1 1 8 19.3zM9 10h.01M12 10h.01M15 10h.01',
  ficha: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  musica: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  dinheiro: 'M3 7h18v10H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 10v4M18 10v4',
  sino: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  biblia: 'M6 3h12v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 7v6M9.5 9.5h5',
  foto: 'M4 6h16v13H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5v.01',
  mensagem: 'M4 5h16v11H10l-4 4v-4H4zM8 9.5h8M8 12.5h5',
  enviar: 'M4 12l16-8-6 16-2.5-6.5zM11.5 13.5L20 4',
  compartilhar: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6M8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  mudo: 'M6 16v-5a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8M10 21h4M3 3l18 18',
  kids: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M10.5 6.5v.01M13.5 6.5v.01M10.5 8.5c.8.7 2.2.7 3 0M6 21v-3a6 6 0 0 1 12 0v3M9 21v-3M15 21v-3',
  bolo: 'M4 21h16M5 21v-8h14v8M5 16.5c2.3 1.3 4.7-1.3 7 0s4.7 1.3 7 0M9 13V9M15 13V9M12 13V8M9 6.5v.01M12 5.5v.01M15 6.5v.01',
};

export function icone(nome: keyof typeof ICONES | string, tamanho = 24): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(tamanho));
  svg.setAttribute('height', String(tamanho));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONES[nome] ?? '');
  svg.appendChild(path);
  return svg;
}

/** Caminho de um arquivo de /public respeitando o "base" do GitHub Pages. */
export const publico = (arquivo: string) => import.meta.env.BASE_URL + arquivo.replace(/^\//, '');

/** Mostra um aviso rápido no rodapé da tela. */
export function avisar(texto: string, tipo: 'ok' | 'erro' = 'ok') {
  const el = h('div', { class: `aviso aviso-${tipo}`, role: 'status' }, texto);
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('saindo'), 3200);
  setTimeout(() => el.remove(), 3700);
}

/** Converte erros técnicos em linguagem simples. */
export function mensagemDeErro(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sem conexão com a internet. Tente de novo em instantes.';
  if (/JWT|token|session/i.test(msg)) return 'Sua sessão expirou. Entre novamente.';
  if (/permiss|42501|row-level security/i.test(msg)) {
    // As mensagens do banco já vêm em português quando são nossas
    return /Você|Precisa|Ninguém|O vínculo/.test(msg) ? msg : 'Você não tem permissão para fazer isso.';
  }
  return /[áéíóúãõç]/i.test(msg) ? msg : 'Algo deu errado. Tente de novo.';
}

/** Troca todo o conteúdo de um elemento (ignora valores vazios como false/null). */
export function trocar(el: Element, ...filhos: Filho[]) {
  el.replaceChildren();
  anexar(el, filhos);
}

/** Caixas de texto crescem com o conteúdo (nada fica escondido). Usa o CSS field-sizing quando existe; senão, ajusta a altura. */
export function ativarCaixasQueCrescem() {
  if (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')) return;
  const ajustar = (t: HTMLTextAreaElement) => {
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  };
  document.addEventListener('input', (e) => { if (e.target instanceof HTMLTextAreaElement) ajustar(e.target); });
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (n instanceof HTMLTextAreaElement) requestAnimationFrame(() => ajustar(n));
      else if (n instanceof HTMLElement) n.querySelectorAll('textarea').forEach((t) => requestAnimationFrame(() => ajustar(t)));
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** Data de hoje (AAAA-MM-DD) no fuso de Caçador, não em UTC. */
export const hojeCacador = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
