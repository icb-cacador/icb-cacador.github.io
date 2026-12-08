// Medição da abertura do app (para investigar lentidão em celulares).
// Guarda as últimas aberturas neste aparelho; aparece em Configurações → Diagnóstico.
const CHAVE = 'icb-diagnostico-abertura';
const LIMITE = 6;

interface Abertura { quando: string; origem: string; marcas: [string, number][] }

const atual: Abertura = {
  quando: new Date().toISOString(),
  origem: new URLSearchParams(location.search).get('de') === 'notificacao' ? 'notificação' : 'normal',
  marcas: [],
};
let salvo = false;

/** Registra uma etapa com o tempo (ms) desde que o celular começou a abrir a página. */
export function marcar(nome: string) {
  atual.marcas.push([nome, Math.round(performance.now())]);
  if (salvo) gravar();
}

function gravar() {
  try {
    const lista: Abertura[] = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    const i = lista.findIndex((a) => a.quando === atual.quando);
    if (i >= 0) lista[i] = atual; else lista.unshift(atual);
    localStorage.setItem(CHAVE, JSON.stringify(lista.slice(0, LIMITE)));
    salvo = true;
  } catch { /* sem armazenamento: ignora */ }
}

/** Fecha a medição (chamado depois da primeira tela aparecer). */
export function concluirMedicao() {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (nav) {
    atual.marcas.unshift(
      ['página pedida', Math.round(nav.fetchStart)],
      ['página recebida', Math.round(nav.responseEnd)],
      ['página montada', Math.round(nav.domInteractive)],
    );
  }
  atual.marcas.sort((a, b) => a[1] - b[1]);
  gravar();
}

export function aberturasMedidas(): Abertura[] {
  try { return JSON.parse(localStorage.getItem(CHAVE) || '[]'); } catch { return []; }
}

marcar('app começou');
if (document.visibilityState !== 'visible') {
  marcar('app aberto escondido');
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') marcar('app ficou visível');
  }, { once: true });
}
