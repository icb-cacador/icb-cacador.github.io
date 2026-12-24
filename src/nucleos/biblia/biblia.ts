// Bíblia: livros, leitor de referências em português ("Jo 3.16", "1 Coríntios 13:4-7", "Sl 23")
// e o gerador de planos de leitura. Sem tela: os links ficam em links.ts.

export interface Livro { usfm: string; nome: string; abrev: string; caps: number; nt: boolean; nomes: string[] }

// [USFM, nome, abreviação, capítulos, outras formas]
const LIVROS_BASE: [string, string, string, number, string[]][] = [
  ['GEN', 'Gênesis', 'Gn', 50, ['ge']], ['EXO', 'Êxodo', 'Êx', 40, ['ex']], ['LEV', 'Levítico', 'Lv', 27, []],
  ['NUM', 'Números', 'Nm', 36, []], ['DEU', 'Deuteronômio', 'Dt', 34, []], ['JOS', 'Josué', 'Js', 24, []],
  ['JDG', 'Juízes', 'Jz', 21, []], ['RUT', 'Rute', 'Rt', 4, []], ['1SA', '1 Samuel', '1Sm', 31, []],
  ['2SA', '2 Samuel', '2Sm', 24, []], ['1KI', '1 Reis', '1Rs', 22, []], ['2KI', '2 Reis', '2Rs', 25, []],
  ['1CH', '1 Crônicas', '1Cr', 29, []], ['2CH', '2 Crônicas', '2Cr', 36, []], ['EZR', 'Esdras', 'Ed', 10, []],
  ['NEH', 'Neemias', 'Ne', 13, []], ['EST', 'Ester', 'Et', 10, []], ['JOB', 'Jó', 'Jó', 42, []],
  ['PSA', 'Salmos', 'Sl', 150, ['salmo']], ['PRO', 'Provérbios', 'Pv', 31, []], ['ECC', 'Eclesiastes', 'Ec', 12, []],
  ['SNG', 'Cânticos', 'Ct', 8, ['cantares', 'cântico dos cânticos', 'cantico dos canticos']], ['ISA', 'Isaías', 'Is', 66, []],
  ['JER', 'Jeremias', 'Jr', 52, []], ['LAM', 'Lamentações', 'Lm', 5, []], ['EZK', 'Ezequiel', 'Ez', 48, []],
  ['DAN', 'Daniel', 'Dn', 12, []], ['HOS', 'Oseias', 'Os', 14, ['oséias']], ['JOL', 'Joel', 'Jl', 3, []],
  ['AMO', 'Amós', 'Am', 9, []], ['OBA', 'Obadias', 'Ob', 1, []], ['JON', 'Jonas', 'Jn', 4, []],
  ['MIC', 'Miqueias', 'Mq', 7, ['miquéias']], ['NAM', 'Naum', 'Na', 3, []], ['HAB', 'Habacuque', 'Hc', 3, []],
  ['ZEP', 'Sofonias', 'Sf', 3, []], ['HAG', 'Ageu', 'Ag', 2, []], ['ZEC', 'Zacarias', 'Zc', 14, []],
  ['MAL', 'Malaquias', 'Ml', 4, []],
  ['MAT', 'Mateus', 'Mt', 28, []], ['MRK', 'Marcos', 'Mc', 16, []], ['LUK', 'Lucas', 'Lc', 24, []],
  ['JHN', 'João', 'Jo', 21, []], ['ACT', 'Atos', 'At', 28, []], ['ROM', 'Romanos', 'Rm', 16, []],
  ['1CO', '1 Coríntios', '1Co', 16, []], ['2CO', '2 Coríntios', '2Co', 13, []], ['GAL', 'Gálatas', 'Gl', 6, []],
  ['EPH', 'Efésios', 'Ef', 6, []], ['PHP', 'Filipenses', 'Fp', 4, []], ['COL', 'Colossenses', 'Cl', 4, []],
  ['1TH', '1 Tessalonicenses', '1Ts', 5, []], ['2TH', '2 Tessalonicenses', '2Ts', 3, []], ['1TI', '1 Timóteo', '1Tm', 6, []],
  ['2TI', '2 Timóteo', '2Tm', 4, []], ['TIT', 'Tito', 'Tt', 3, []], ['PHM', 'Filemom', 'Fm', 1, []],
  ['HEB', 'Hebreus', 'Hb', 13, []], ['JAS', 'Tiago', 'Tg', 5, []], ['1PE', '1 Pedro', '1Pe', 5, []],
  ['2PE', '2 Pedro', '2Pe', 3, []], ['1JN', '1 João', '1Jo', 5, []], ['2JN', '2 João', '2Jo', 1, []],
  ['3JN', '3 João', '3Jo', 1, []], ['JUD', 'Judas', 'Jd', 1, []], ['REV', 'Apocalipse', 'Ap', 22, []],
];

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** "1 Coríntios" → "1corintios"; "I Co" → "1co" */
const chave = (s: string) => semAcento(s).replace(/\./g, '').replace(/^(i{1,3})\s+/, (_, r: string) => String(r.length)).replace(/\s+/g, '');

export const LIVROS: Livro[] = LIVROS_BASE.map(([usfm, nome, abrev, caps, outros], i) => ({
  usfm, nome, abrev, caps, nt: i >= 39, nomes: [...new Set([nome, abrev, ...outros].flatMap((n) => [n, semAcento(n).replace(/^./, (c) => (n[0] === n[0].toUpperCase() ? c.toUpperCase() : c))]))],
}));
const PORNOME = new Map<string, Livro>();
for (const l of LIVROS) for (const n of l.nomes) PORNOME.set(chave(n), l);
const JO = LIVROS.find((l) => l.usfm === 'JOB')!;
/** O acento só decide em "Jó" (Jó) e "Jo" (João) */
const acharLivro = (nome: string) => (/^jó$/i.test(nome.trim().normalize('NFC')) ? JO : PORNOME.get(chave(nome)));

export interface Referencia { livro: Livro; cap: number; v1?: number; v2?: number; cap2?: number; texto: string }

// Livro (com número opcional na frente) + capítulo + versículos opcionais (":" ou ".", intervalo "-" ou "–")
const NOMES_RE = [...new Set(LIVROS.flatMap((l) => l.nomes))]
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/^(\d)\s*/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const REF = new RegExp(
  `(?<![\\p{L}\\d])((?:[1-3]|I{1,3})\\s?)?(${NOMES_RE.join('|')})\\.?\\s?(\\d{1,3})(?:\\s?[:.,]\\s?(\\d{1,3})(?:\\s?[-–]\\s?(\\d{1,3}))?|\\s?[-–]\\s?(\\d{1,3}))?(?![\\p{L}\\d])`,
  'giu');

const AMBIGUAS = new Set(['os', 'is', 'am', 'na', 'ag', 'et', 'ed', 'ml', 'ex', 'at', 'ct', 'jd']);

function montar(m: RegExpExecArray): Referencia | null {
  const [texto, num, nome, cap, v1, v2, cap2] = m;
  const livro = acharLivro(`${num ? num.trim() + ' ' : ''}${nome}`);
  if (!livro || (livro.nome.match(/^\d/) && !num)) return null;
  // Abreviações que também são palavras ("Os 5 propósitos", "Na 1ª semana"): só com versículo e maiúscula
  const curta = !num && nome.length <= 3;
  if (curta && (nome[0] !== nome[0].toUpperCase() || (AMBIGUAS.has(chave(nome)) && !v1))) return null;
  const c = Number(cap);
  if (c < 1 || c > livro.caps) return null;
  return { livro, cap: c, v1: v1 ? Number(v1) : undefined, v2: v2 ? Number(v2) : undefined, cap2: cap2 ? Number(cap2) : undefined, texto };
}

/** Todas as referências de um texto, com a posição de cada uma */
export function acharReferencias(texto: string): { ref: Referencia; inicio: number; fim: number }[] {
  const achadas: { ref: Referencia; inicio: number; fim: number }[] = [];
  REF.lastIndex = 0;
  for (let m = REF.exec(texto); m; m = REF.exec(texto)) {
    const ref = montar(m);
    if (ref) achadas.push({ ref, inicio: m.index, fim: m.index + m[0].length });
  }
  return achadas;
}
export const lerReferencia = (texto: string) => acharReferencias(texto)[0]?.ref ?? null;

// "Gn 1-2", "Lc 5:27-39", "Jo 18:39-19:16" (passa de um capítulo para outro)
const TRECHO = /^((?:[1-3]\s?)?\p{L}[\p{L} ]*?)\.?\s?(\d{1,3})(?:[:.](\d{1,3}))?(?:\s?[-–]\s?(\d{1,3})(?:[:.](\d{1,3}))?)?$/u;

/**
 * As leituras de um dia do plano, separadas por ";": "Gn 1-2; Sl 1; Lc 5:27-39". Aqui tudo é referência, então
 * "Is 40", "Ed 1-2" e "At 1" valem (no texto corrido são ignoradas, por parecerem palavras).
 */
export function lerLeituras(leitura: string): { texto: string; nome: string; ref: Referencia | null }[] {
  return leitura.split(';').map((t) => t.trim()).filter(Boolean).map((texto) => {
    const m = TRECHO.exec(texto);
    const livro = m && acharLivro(m[1]);
    const cap = Number(m?.[2]);
    if (!m || !livro || cap < 1 || cap > livro.caps) return { texto, nome: texto, ref: null };
    const [, , , v, fim, vFim] = m;
    const nome = `${livro.usfm === 'PSA' && (v || !fim) ? 'Salmo' : livro.nome} ${texto.slice(m[1].length).replace(/^\.?\s?/, '').replace('-', '–')}`;
    const ref: Referencia = { livro, cap, texto };
    // Entre capítulos ou de vários capítulos: o link abre o primeiro capítulo
    if (v && !vFim) Object.assign(ref, { v1: Number(v), v2: fim ? Number(fim) : undefined });
    else if (fim) ref.cap2 = Number(fim);
    return { texto, nome, ref };
  });
}

export type Versao = 'NVI' | 'NAA';
export interface ConfigBiblia { url: string; versoes: Record<string, number>; padrao: Versao }
export const BIBLIA_PADRAO: ConfigBiblia = { url: 'https://www.bible.com/bible', versoes: { NVI: 129, NAA: 1840 }, padrao: 'NVI' };

/** Link no bible.com: .../bible/129/JHN.3.16-18.NVI */
export function linkBiblia(ref: Referencia, versao: Versao, c: ConfigBiblia = BIBLIA_PADRAO) {
  const id = c.versoes[versao] ?? c.versoes.NVI ?? 129;
  const trecho = ref.v1 ? `${ref.cap}.${ref.v1}${ref.v2 ? `-${ref.v2}` : ''}` : `${ref.cap}`;
  return `${c.url.replace(/\/$/, '')}/${id}/${ref.livro.usfm}.${trecho}.${versao}`;
}

// ---------------------------------------------------------------------
// Gerador de planos de leitura
// ---------------------------------------------------------------------
export const MODELOS_PLANO: { id: string; nome: string; dias: number; livros: (l: Livro, i: number) => boolean }[] = [
  { id: 'nt', nome: 'Novo Testamento em 1 ano', dias: 365, livros: (l) => l.nt },
  { id: 'biblia', nome: 'Bíblia inteira em 1 ano', dias: 365, livros: () => true },
  { id: 'evangelhos', nome: 'Os 4 Evangelhos em 90 dias', dias: 90, livros: (_l, i) => i >= 39 && i <= 42 },
  { id: 'salmos', nome: 'Salmos e Provérbios em 6 meses', dias: 181, livros: (l) => l.usfm === 'PSA' || l.usfm === 'PRO' },
];

/** Reparte os capítulos dos livros escolhidos em N dias: "Mt 1-2", "Mt 28; Mc 1" */
export function gerarPlano(modelo: string): string[] {
  const m = MODELOS_PLANO.find((x) => x.id === modelo);
  if (!m) return [];
  const caps = LIVROS.filter(m.livros).flatMap((l) => Array.from({ length: l.caps }, (_, i) => ({ l, c: i + 1 })));
  const porDia: { l: Livro; c: number }[][] = Array.from({ length: m.dias }, () => []);
  if (caps.length >= m.dias) {
    caps.forEach((x, i) => porDia[Math.floor((i * m.dias) / caps.length)].push(x));
  } else {
    // Menos capítulos que dias: lê nos primeiros dias de cada semana do plano e deixa o fim da semana livre
    const leitura = Array.from({ length: m.dias }, (_, d) => d)
      .sort((a, b) => (a % 7) - (b % 7) || a - b).slice(0, caps.length).sort((a, b) => a - b);
    caps.forEach((x, i) => porDia[leitura[i]].push(x));
  }
  const dias = porDia.map((fatia) => {
    if (!fatia.length) return 'Dia livre: coloque a leitura em dia';
    const grupos: string[] = [];
    let i = 0;
    while (i < fatia.length) {
      let j = i;
      while (j + 1 < fatia.length && fatia[j + 1].l === fatia[i].l) j++;
      grupos.push(`${fatia[i].l.abrev} ${fatia[i].c}${j > i ? `-${fatia[j].c}` : ''}`);
      i = j + 1;
    }
    return grupos.join('; ');
  });
  return dias;
}
