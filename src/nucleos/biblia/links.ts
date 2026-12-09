// Referências bíblicas viram links para o leitor externo (bible.com). NVI e NAA têm direitos
// autorais: o app não guarda o texto da Bíblia, só o trecho curto citado pelo autor.
import { h } from '../base/dom';
import { estado } from '../base/sessao';
import { BIBLIA_PADRAO, acharReferencias, linkBiblia, type ConfigBiblia, type Referencia, type Versao } from './biblia';

const configBiblia = (): ConfigBiblia => ({ ...BIBLIA_PADRAO, ...((estado.config.biblia as Partial<ConfigBiblia> | undefined) ?? {}) });
export const versaoPreferida = (): Versao => (localStorage.getItem('icb-versao-biblia') as Versao | null) ?? configBiblia().padrao;
export const escolherVersao = (v: Versao) => localStorage.setItem('icb-versao-biblia', v);
export const link = (ref: Referencia, versao: Versao = versaoPreferida()) => linkBiblia(ref, versao, configBiblia());

/** Texto com cada referência bíblica virando link (abre fora do app) */
export function textoComReferencias(texto: string, versao?: Versao): (string | HTMLElement)[] {
  const partes: (string | HTMLElement)[] = [];
  let pos = 0;
  for (const { ref, inicio, fim } of acharReferencias(texto)) {
    if (inicio > pos) partes.push(texto.slice(pos, inicio));
    partes.push(h('a', { class: 'ref-biblia', href: link(ref, versao), target: '_blank', rel: 'noopener' }, texto.slice(inicio, fim)));
    pos = fim;
  }
  if (pos < texto.length) partes.push(texto.slice(pos));
  return partes;
}

/** Parágrafos (linha em branco separa) com as referências em link */
export const paragrafos = (texto: string, versao?: Versao) =>
  texto.split(/\n{2,}/).filter((p) => p.trim()).map((p) =>
    h('p', null, ...p.split('\n').flatMap((l, i) => [i ? h('br') : '', ...textoComReferencias(l, versao)])));

/** Escolha NVI / NAA (fica guardada no aparelho) */
export function seletorVersao(aoMudar: () => void) {
  const atual = versaoPreferida();
  return h('div', { class: 'seletor-versao', role: 'group', 'aria-label': 'Versão da Bíblia' },
    h('small', { class: 'pequeno' }, 'Abrir a Bíblia na'),
    (['NVI', 'NAA'] as Versao[]).map((v) => h('button', { type: 'button', class: `chip${v === atual ? ' ativo' : ''}`, 'aria-pressed': v === atual,
      onclick: () => { escolherVersao(v); aoMudar(); } }, v)));
}
