// Regras puras do planejamento (sem tela nem banco): modelo sugerido, textos de prazo e agrupamento das tarefas.
const PISTAS: [RegExp, string][] = [
  [/amizade/, 'Culto da Amizade'], [/batismo/, 'Batismo'], [/mutir/, 'Mutirão'], [/caf[eé].*visitante/, 'Café dos visitantes'],
  [/dia d(as|os) (m[aã]es|pais)/, 'Dia das Mães ou dos Pais'], [/encontro (com deus|de princ)|reencontro/, 'Encontro de fim de semana'],
  [/mulheres|homens/, 'Encontro de mulheres ou de homens'], [/crian[cç]as/, 'Festa das crianças'], [/confraterniza/, 'Confraternização'],
  [/formatura|alian[cç]a/, 'Formatura ou Aliança'], [/anivers[aá]rio|p[aá]scoa|natal|cantata|virada/, 'Culto especial'],
  [/casas de paz/, 'Casas de Paz'], [/fartura/, 'Mesa da Fartura'], [/curso|cce|aula/, 'Curso'],
];

/** O modelo que combina com o nome do evento (ou nulo) */
export function modeloSugerido(titulo: string, modelos: string[]): string | null {
  const t = titulo.toLowerCase();
  return PISTAS.find(([r, nome]) => r.test(t) && modelos.includes(nome))?.[1] ?? null;
}

const umDia = 86_400_000;
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / umDia);

/** "3 dias antes", "No dia", "7 dias depois" */
export function textoDias(n: number) {
  if (n === 0) return 'No dia';
  const q = Math.abs(n);
  return `${q} ${q === 1 ? 'dia' : 'dias'} ${n < 0 ? 'antes' : 'depois'}`;
}

export type Grupo = 'atrasadas' | 'semana' | 'proximas' | 'dia' | 'depois' | 'feitas';
export const GRUPOS: [Grupo, string][] = [['atrasadas', 'Fora do prazo'], ['semana', 'Próximos 7 dias'], ['proximas', 'Mais adiante'],
  ['dia', 'No dia do evento'], ['depois', 'Depois do evento'], ['feitas', 'Concluídas']];

export function grupoDaTarefa(t: { prazo: string; feita: boolean }, hoje: string, evento: string): Grupo {
  if (t.feita) return 'feitas';
  if (t.prazo < hoje) return 'atrasadas';
  if (t.prazo === evento) return 'dia';
  if (t.prazo > evento) return 'depois';
  return diasEntre(hoje, t.prazo) <= 7 ? 'semana' : 'proximas';
}
