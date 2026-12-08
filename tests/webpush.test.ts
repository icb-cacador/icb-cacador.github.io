// Confere a criptografia do Web Push fazendo o papel do navegador: decifra o que foi enviado.
import { describe, expect, it } from 'vitest';
import { b64url, criptografar, deB64url, enviarPush, gerarChavesVapid, tokenVapid } from '../supabase/functions/push/webpush';

const enc = new TextEncoder();

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const k = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, k, bytes * 8));
}

async function aparelho() {
  const par = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { par, pub, auth, insc: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: b64url(pub), auth: b64url(auth) } };
}

/** O que o navegador faz ao receber (RFC 8291). */
async function decifrar(corpo: Uint8Array, a: Awaited<ReturnType<typeof aparelho>>) {
  const salt = corpo.slice(0, 16);
  const rs = new DataView(corpo.buffer, corpo.byteOffset + 16, 4).getUint32(0);
  const idlen = corpo[20];
  const asPub = corpo.slice(21, 21 + idlen);
  const cifrado = corpo.slice(21 + idlen);
  const asChave = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const comp = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asChave }, a.par.privateKey, 256));
  const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...a.pub, ...asPub]);
  const ikm = await hkdf(a.auth, comp, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const claro = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, k, cifrado));
  expect(claro[claro.length - 1]).toBe(2); // delimitador do último registro
  return { rs, texto: new TextDecoder().decode(claro.slice(0, -1)) };
}

describe('Web Push', () => {
  it('o aparelho consegue decifrar a mensagem', async () => {
    const a = await aparelho();
    const msg = JSON.stringify({ titulo: 'Culto de Celebração: Você foi feito de propósito', corpo: 'Ação, coração ✓' });
    const corpo = await criptografar(a.insc, enc.encode(msg));
    const r = await decifrar(corpo, a);
    expect(r.rs).toBe(4096);
    expect(r.texto).toBe(msg);
  });

  it('o token VAPID é um JWT ES256 válido para o serviço de push', async () => {
    const chaves = await gerarChavesVapid();
    expect(deB64url(chaves.publica)).toHaveLength(65);
    const jwt = await tokenVapid('https://fcm.googleapis.com/fcm/send/abc', chaves, 'https://icb-cacador.github.io', 1_700_000_000_000);
    const [cab, corpo, assin] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(deB64url(cab)))).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(new TextDecoder().decode(deB64url(corpo)))).toEqual({
      aud: 'https://fcm.googleapis.com', exp: 1_700_000_000 + 12 * 3600, sub: 'https://icb-cacador.github.io' });
    const pub = await crypto.subtle.importKey('raw', deB64url(chaves.publica) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, deB64url(assin) as BufferSource, enc.encode(`${cab}.${corpo}`));
    expect(ok).toBe(true);
  });

  it('envia com os cabeçalhos certos e marca aparelho expirado', async () => {
    const a = await aparelho();
    const chaves = await gerarChavesVapid();
    let pedido: RequestInit | undefined;
    const falso = (async (_url: string, init: RequestInit) => { pedido = init; return new Response(null, { status: 410 }); }) as unknown as typeof fetch;
    const r = await enviarPush(a.insc, { titulo: 'Oi' }, chaves, 'https://icb-cacador.github.io', falso);
    expect(r).toEqual({ ok: false, status: 410, expirada: true });
    const h = pedido!.headers as Record<string, string>;
    expect(h['Content-Encoding']).toBe('aes128gcm');
    expect(h.Authorization).toMatch(new RegExp(`^vapid t=.+\\..+\\..+, k=${chaves.publica}$`));
    expect((await decifrar(pedido!.body as Uint8Array, a)).texto).toBe('{"titulo":"Oi"}');
  });
});
