// Preferências locais do aparelho: tema (claro/escuro) e tamanho da fonte.
// Ficam no próprio celular (localStorage), pois são do aparelho, não da conta.

export type Tema = 'auto' | 'claro' | 'escuro';
export const ESCALAS = [0.9, 1, 1.15, 1.3, 1.5] as const;

const CHAVE = 'icb:preferencias';

interface Prefs {
  tema: Tema;
  escala: number;
}

export function lerPreferencias(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) || '{}');
    return { tema: p.tema ?? 'auto', escala: ESCALAS.includes(p.escala) ? p.escala : 1 };
  } catch {
    return { tema: 'auto', escala: 1 };
  }
}

export function salvarPreferencias(p: Partial<Prefs>) {
  const atual = { ...lerPreferencias(), ...p };
  localStorage.setItem(CHAVE, JSON.stringify(atual));
  aplicarPreferencias();
}

export function aplicarPreferencias() {
  const { tema, escala } = lerPreferencias();
  const raiz = document.documentElement;
  const escuro = tema === 'escuro' || (tema === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  raiz.dataset.tema = escuro ? 'escuro' : 'claro';
  raiz.style.setProperty('--escala', String(escala));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', escuro ? '#0F1729' : '#1E5BD6');
}

matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', aplicarPreferencias);
