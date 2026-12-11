// Botão oficial "Fazer login com o Google" (Google Identity Services).
// Vantagem: a janela do Google mostra o endereço do app (app.icbcacador.com.br),
// e não o endereço técnico do banco (….supabase.co). O Google entrega um "ID token"
// que o Supabase confere com signInWithIdToken.
//
// Quando não dá para usar (sem VITE_GOOGLE_CLIENT_ID, script bloqueado ou iPhone com o app
// instalado, onde a janela do Google não volta para o app), usamos o login por redirecionamento.
import { supabase } from './supabase';

interface RespostaGoogle { credential: string }
interface GoogleId {
  initialize(opcoes: Record<string, unknown>): void;
  renderButton(el: HTMLElement, opcoes: Record<string, unknown>): void;
}
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

/** iPhone/iPad com o app instalado na Tela de Início */
function iphoneInstalado() {
  const standalone = (navigator as { standalone?: boolean }).standalone === true
    || matchMedia('(display-mode: standalone)').matches;
  return standalone && /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function podeUsarBotaoGoogle() {
  return Boolean(CLIENT_ID) && !iphoneInstalado();
}

let carregando: Promise<GoogleId> | null = null;
function carregarScript(): Promise<GoogleId> {
  carregando ??= new Promise((ok, falha) => {
    if (window.google?.accounts?.id) return ok(window.google.accounts.id);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? ok(window.google.accounts.id) : falha(new Error('Google indisponível')));
    s.onerror = () => { carregando = null; falha(new Error('Não foi possível carregar o login do Google')); };
    document.head.appendChild(s);
  });
  return carregando;
}

/** Nonce: o Google recebe o resumo (SHA-256) e o Supabase confere com o valor original. */
async function gerarNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const bruto = btoa(String.fromCharCode(...bytes)).replace(/[^a-zA-Z0-9]/g, '');
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bruto));
  const hex = Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, '0')).join('');
  return { bruto, hex };
}

/**
 * Desenha o botão do Google dentro de `alvo`.
 * Retorna false se não deu (aí a tela mostra o botão de redirecionamento).
 */
export async function desenharBotaoGoogle(alvo: HTMLElement, aoErro: (e: unknown) => void): Promise<boolean> {
  if (!podeUsarBotaoGoogle()) return false;
  try {
    const gsi = await carregarScript();
    const nonce = await gerarNonce();
    gsi.initialize({
      client_id: CLIENT_ID,
      nonce: nonce.hex,
      ux_mode: 'popup',
      use_fedcm_for_button: true,
      itp_support: true,
      callback: async (r: RespostaGoogle) => {
        const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: r.credential, nonce: nonce.bruto });
        if (error) aoErro(error);
      },
    });
    const largura = Math.min(360, Math.max(240, alvo.clientWidth || 320));
    gsi.renderButton(alvo, {
      type: 'standard', theme: 'outline', size: 'large', shape: 'pill',
      text: 'signin_with', logo_alignment: 'center', locale: 'pt-BR', width: largura,
    });
    return true;
  } catch {
    return false;
  }
}
