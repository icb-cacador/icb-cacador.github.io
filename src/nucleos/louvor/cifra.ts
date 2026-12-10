// =====================================================================
// Cifra: reconhece linhas de acordes (formato do Cifra Club: acordes na
// linha de cima da letra) e muda o tom mantendo o alinhamento.
// Funções puras, sem DOM (testadas em tests/cifra.test.ts).
// =====================================================================

const SUSTENIDOS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BEMOIS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTA: Record<string, number> = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5, 'F#': 6, Gb: 6,
  G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};
// Tons que se escrevem com bemol (maiores e menores)
const TONS_BEMOL = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

// Acorde: tônica, acidente, complemento (m, 7, maj7, sus4, add9, °, (9), 7M, 4/9…) e baixo opcional
const ACORDE = /^([A-G])([#b]?)((?:m(?!aj)|maj|min|dim|aug|sus|add|M|º|°|\+|-|[0-9]|\(|\)|\/(?=[0-9])|#|b)*)(?:\/([A-G])([#b]?))?$/;
// Marcas que podem aparecer na linha de acordes sem ser acorde
const MARCA = /^(\||\|\||-+|x\d+|\(?\d+x\)?|\(|\)|%|\.{2,}|…|\/)$/i;
const SECAO = /^\[[^\]]{1,30}\]$/;

export interface Linha { tipo: 'acordes' | 'letra' | 'secao' | 'tab' | 'vazia'; texto: string }

export function ehAcorde(t: string): boolean {
  return ACORDE.test(t);
}

/** Linha só de acordes (pode começar com [Intro], [Solo]…). */
export function ehLinhaDeAcordes(linha: string): boolean {
  let tokens = linha.trim().split(/\s+/).filter(Boolean);
  if (tokens.length && SECAO.test(tokens[0])) tokens = tokens.slice(1);
  const acordes = tokens.filter(ehAcorde);
  if (!acordes.length) return false;
  if (!tokens.every((t) => ehAcorde(t) || MARCA.test(t))) return false;
  return true;
}

/**
 * Limpa o texto colado: o celular costuma trazer caracteres invisíveis (espaço de largura zero
 * no começo de cada linha, marca de ordem de bytes) e espaços "não separáveis" no lugar de espaços.
 */
export function limparCifra(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/\t/g, '    ');
}

export function classificar(texto: string): Linha[] {
  return limparCifra(texto).split('\n').map((l) => {
    const t = l.replace(/\s+$/, '');
    if (!t.trim()) return { tipo: 'vazia', texto: '' };
    if (/^\s*[A-Ga-g][#b]?\|[-0-9|hpbr/\\~x ]*$/.test(t) || /^\s*[eBGDAE]\|/.test(t)) return { tipo: 'tab', texto: t };
    if (ehLinhaDeAcordes(t)) return { tipo: 'acordes', texto: t };
    if (SECAO.test(t.trim())) return { tipo: 'secao', texto: t.trim() };
    return { tipo: 'letra', texto: t };
  });
}

function nomeNota(n: number, bemol: boolean) {
  return (bemol ? BEMOIS : SUSTENIDOS)[((n % 12) + 12) % 12];
}

/** Tom resultante de subir/descer `semitons` (ex.: G +2 → A; Em +1 → Fm). Vazio se o tom não for reconhecido. */
export function transporTom(tom: string, semitons: number): string {
  const m = tom.trim().match(/^([A-G])([#b]?)(m?)$/);
  if (!m) return '';
  const n = NOTA[m[1] + m[2]] + semitons;
  const menor = m[3];
  // Escolhe a grafia que vira um tom "conhecido" (Bb e não A#; F# e não Gb)
  const comBemol = nomeNota(n, true) + menor;
  const comSust = nomeNota(n, false) + menor;
  if (comBemol === comSust) return comSust;
  return TONS_BEMOL.has(comBemol) ? comBemol : comSust;
}

/** O tom de destino pede bemóis? (Sem tom, decide pela direção: descer tende a bemol.) */
export function usaBemol(tomDestino: string, semitons = 0): boolean {
  if (tomDestino) return TONS_BEMOL.has(tomDestino) || (/b/.test(tomDestino.slice(1)) && !tomDestino.includes('#'));
  return semitons < 0;
}

export function transporAcorde(acorde: string, semitons: number, bemol: boolean): string {
  const m = acorde.match(ACORDE);
  if (!m || semitons % 12 === 0) return acorde;
  const raiz = nomeNota(NOTA[m[1] + m[2]] + semitons, bemol);
  const baixo = m[4] ? '/' + nomeNota(NOTA[m[4] + (m[5] ?? '')] + semitons, bemol) : '';
  return raiz + m[3] + baixo;
}

/** Transpõe uma linha de acordes mantendo cada acorde na mesma coluna (sobre a mesma sílaba). */
export function transporLinha(linha: string, semitons: number, bemol: boolean): string {
  if (semitons % 12 === 0) return linha;
  let saida = '';
  let deficit = 0; // quantas colunas a saída passou da posição original
  for (const parte of linha.match(/\s+|\S+/g) ?? []) {
    if (/^\s/.test(parte)) {
      // espaço: absorve o que o acorde anterior cresceu, sem colar dois acordes
      const largura = Math.max(1, parte.length - deficit);
      deficit -= parte.length - largura;
      saida += ' '.repeat(largura);
      continue;
    }
    const novo = ehAcorde(parte) ? transporAcorde(parte, semitons, bemol) : parte;
    deficit += novo.length - parte.length;
    saida += novo;
  }
  return saida;
}

/** Texto inteiro transposto (só as linhas de acordes mudam). */
export function transporCifra(texto: string, semitons: number, tomOriginal = ''): Linha[] {
  const destino = tomOriginal ? transporTom(tomOriginal, semitons) : '';
  const bemol = usaBemol(destino, semitons);
  return classificar(texto).map((l) => (l.tipo === 'acordes' ? { ...l, texto: transporLinha(l.texto, semitons, bemol) } : l));
}

/** Normaliza o deslocamento para -6..+5 (o caminho mais curto). */
export function normalizarSemitons(s: number): number {
  const r = ((s % 12) + 12) % 12;
  return r > 5 ? r - 12 : r;
}

/** Quantos semitons do tom A até o tom B (ex.: G → A = 2). null se algum não for reconhecido. */
export function distanciaTons(de: string, para: string): number | null {
  const a = de.trim().match(/^([A-G][#b]?)m?$/);
  const b = para.trim().match(/^([A-G][#b]?)m?$/);
  if (!a || !b || NOTA[a[1]] === undefined || NOTA[b[1]] === undefined) return null;
  return normalizarSemitons(NOTA[b[1]] - NOTA[a[1]]);
}

export const tomValido = (t: string) => /^([A-G])([#b]?)(m?)$/.test(t.trim()) && NOTA[t.trim().replace(/m$/, '')] !== undefined;
