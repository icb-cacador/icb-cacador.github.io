// Notificações push neste aparelho: ativar, desativar e manter a inscrição em dia.
import { supabase } from './supabase';

export type SituacaoPush = 'indisponivel' | 'instalar-iphone' | 'bloqueado' | 'ativo' | 'inativo';

const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const suporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registro() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 4000)),
  ]);
}

async function inscricaoAtual() {
  if (!suporta()) return null;
  const reg = await registro();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function situacaoPush(): Promise<SituacaoPush> {
  if (!suporta()) return ehIOS() && !instalado() ? 'instalar-iphone' : 'indisponivel';
  if (Notification.permission === 'denied') return 'bloqueado';
  if (Notification.permission !== 'granted') return 'inativo';
  return (await inscricaoAtual()) ? 'ativo' : 'inativo';
}

function bytes(b64url: string) {
  const t = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function chavePublica(): Promise<string> {
  const { data } = await supabase.rpc('push_chave_publica');
  if (data) return data as string;
  // Primeira vez: a função gera as chaves
  const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/push`);
  if (!r.ok) throw new Error('Não foi possível preparar as notificações. Tente de novo mais tarde.');
  return (await r.json()).chave as string;
}

function nomeAparelho() {
  const ua = navigator.userAgent;
  const so = /android/i.test(ua) ? 'Android' : ehIOS() ? 'iPhone' : /windows/i.test(ua) ? 'Windows' : /mac/i.test(ua) ? 'Mac' : 'Computador';
  const nav = /edg\//i.test(ua) ? 'Edge' : /firefox/i.test(ua) ? 'Firefox' : /chrome/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : '';
  return [so, nav].filter(Boolean).join(' · ');
}

async function salvar(insc: PushSubscription) {
  const j = insc.toJSON();
  const { error } = await supabase.rpc('salvar_push', {
    p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_aparelho: nomeAparelho(),
  });
  if (error) throw error;
}

/** Pede a permissão e inscreve este aparelho. */
export async function ativarPush(): Promise<SituacaoPush> {
  if (!suporta()) return situacaoPush();
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') return situacaoPush();
  const reg = await registro();
  if (!reg) throw new Error('O app ainda está carregando. Tente de novo em alguns segundos.');
  let insc = await reg.pushManager.getSubscription();
  if (!insc) {
    insc = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(await chavePublica()) as BufferSource });
  }
  await salvar(insc);
  return 'ativo';
}

export async function desativarPush() {
  const insc = await inscricaoAtual();
  if (!insc) return;
  await supabase.rpc('remover_push', { p_endpoint: insc.endpoint });
  await insc.unsubscribe();
}

/** Ao sair da conta: este aparelho deixa de receber os avisos dessa pessoa. */
export async function esquecerAparelho() {
  try {
    const insc = await inscricaoAtual();
    if (insc) await supabase.rpc('remover_push', { p_endpoint: insc.endpoint });
  } catch { /* sem internet: a inscrição passa para quem entrar depois */ }
}

/** Ao entrar: se a permissão já foi dada, garante que o aparelho está ligado a quem entrou. */
export async function sincronizarPush() {
  try {
    if (!suporta() || Notification.permission !== 'granted') return;
    const insc = await inscricaoAtual();
    if (insc) await salvar(insc);
  } catch { /* tenta de novo na próxima abertura */ }
}

export const PUSH_AVISO_DISPENSADO = 'icb.push-aviso-dispensado';
