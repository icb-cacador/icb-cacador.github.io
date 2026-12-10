// Nome completo: mesma regra do banco (formatar_nome / nome_completo_valido).
const PARTICULAS = ['da', 'das', 'de', 'do', 'dos', 'e'];
export function formatarNome(v: string): string {
  const t = v.trim().replace(/\s+/g, ' ');
  if (!t || (t !== t.toUpperCase() && t !== t.toLowerCase())) return t;
  return t.toLowerCase().split(' ')
    .map((w, i) => (i > 0 && PARTICULAS.includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}
export function erroNomeCompleto(v: string): string | null {
  const palavras = v.trim().split(/\s+/).filter(Boolean);
  if (palavras.some((w) => w.includes('.') || (w.length < 2 && w.toLowerCase() !== 'e'))) {
    return 'Escreva os nomes por extenso, sem abreviar.';
  }
  if (palavras.filter((w) => !PARTICULAS.includes(w.toLowerCase())).length < 2) {
    return 'Informe o nome completo (nome e sobrenome).';
  }
  return null;
}
