// Web Push sem bibliotecas: VAPID (RFC 8292) e criptografia aes128gcm (RFC 8291),
// só com WebCrypto — roda no Deno (Edge Function) e no Node (testes).

export interface Inscricao { endpoint: string; p256dh: string; auth: string }
export interface ChavesVapid { publica: string; privada: JsonWebKey }

const enc = new TextEncoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function deB64url(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function juntar(...partes: Uint8Array[]): Uint8Array {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let i = 0;
  for (const p of partes) { out.set(p, i); i += p.length; }
  return out;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const chave = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, chave, bytes * 8));
}

/** Gera o par de chaves VAPID (ECDSA P-256). A pública vai para o app; a privada fica no banco. */
export async function gerarChavesVapid(): Promise<ChavesVapid> {
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publica = b64url(await crypto.subtle.exportKey('raw', par.publicKey));
  const privada = await crypto.subtle.exportKey('jwk', par.privateKey);
  return { publica, privada };
}

/** Token VAPID (JWT ES256) para o serviço de push do navegador. */
export async function tokenVapid(endpoint: string, chaves: ChavesVapid, contato: string, agora = Date.now()): Promise<string> {
  const cab = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const corpo = b64url(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: contato,
  })));
  const chave = await crypto.subtle.importKey('jwk', chaves.privada, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const assinatura = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chave, enc.encode(`${cab}.${corpo}`));
  return `${cab}.${corpo}.${b64url(assinatura)}`;
}

/** Criptografa a mensagem para o aparelho (aes128gcm, um único registro). */
export async function criptografar(insc: Inscricao, mensagem: Uint8Array): Promise<Uint8Array> {
  const uaPublica = deB64url(insc.p256dh);
  const segredo = deB64url(insc.auth);
  const efemera = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublica = new Uint8Array(await crypto.subtle.exportKey('raw', efemera.publicKey));
  const uaChave = await crypto.subtle.importKey('raw', uaPublica as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const compartilhado = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaChave }, efemera.privateKey, 256));

  const ikm = await hkdf(segredo, compartilhado, juntar(enc.encode('WebPush: info\0'), uaPublica, asPublica), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const chaveAes = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, chaveAes,
    juntar(mensagem, new Uint8Array([2])) as BufferSource));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return juntar(salt, rs, new Uint8Array([asPublica.length]), asPublica, cifrado);
}

export interface Resultado { ok: boolean; status: number; expirada: boolean }

/** Envia uma notificação. expirada = o aparelho não existe mais (remover a inscrição). */
export async function enviarPush(insc: Inscricao, dados: unknown, chaves: ChavesVapid, contato: string,
  buscar: typeof fetch = fetch): Promise<Resultado> {
  const corpo = await criptografar(insc, enc.encode(JSON.stringify(dados)));
  const jwt = await tokenVapid(insc.endpoint, chaves, contato);
  const r = await buscar(insc.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${chaves.publica}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(24 * 3600),
      // Alta: o Android entrega na hora mesmo com o celular em repouso (com 'normal' pode segurar até a pessoa abrir o celular)
      Urgency: 'high',
    },
    body: corpo as BodyInit,
  });
  return { ok: r.ok, status: r.status, expirada: r.status === 404 || r.status === 410 };
}
