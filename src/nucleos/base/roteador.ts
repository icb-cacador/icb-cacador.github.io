// Roteador por "hash" (#/rota). Funciona no GitHub Pages sem configurar o servidor.

export interface Rota {
  caminho: string; // ex.: "/cultura"
  titulo: string;
  aba?: 'inicio' | 'gc' | 'agenda' | 'crescer' | 'mais';
  publica?: boolean; // pode ser vista sem login
  voltar?: string; // rota do botão "voltar"
  permissao?: [recurso: string, acao: string];
  render: (alvo: HTMLElement, params: Record<string, string>) => void | Promise<void>;
}

/** Lê o caminho atual a partir do hash. */
export function caminhoAtual(hash = window.location.hash): string {
  const c = hash.replace(/^#/, '').split('?')[0];
  return c && c.startsWith('/') ? c : '/';
}

/** Encontra a rota (suporta parâmetros como /pessoas/:id). */
export function encontrarRota(rotas: Rota[], caminho: string): { rota: Rota; params: Record<string, string> } | null {
  for (const rota of rotas) {
    const partesRota = rota.caminho.split('/').filter(Boolean);
    const partes = caminho.split('/').filter(Boolean);
    if (partesRota.length !== partes.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < partes.length; i++) {
      if (partesRota[i].startsWith(':')) params[partesRota[i].slice(1)] = decodeURIComponent(partes[i]);
      else if (partesRota[i] !== partes[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { rota, params };
  }
  return null;
}

export const ir = (caminho: string) => {
  window.location.hash = '#' + caminho;
};
