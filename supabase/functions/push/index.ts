// Edge Function "push":
//  GET  → devolve a chave pública VAPID (gera o par na primeira vez)
//  POST → chamada pelo agendador (pg_cron) com o cabeçalho x-segredo:
//         envia as notificações vencidas da fila para os aparelhos.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { type ChavesVapid, enviarPush, gerarChavesVapid } from './webpush.ts';

const CONTATO = 'https://icb-cacador.github.io';
const ICONE = 'https://icb-cacador.github.io/icons/icon-192.png';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-segredo',
};

const banco = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function configuracao() {
  const { data, error } = await banco.from('push_config').select('chave_publica, chave_privada, segredo').eq('id', true).single();
  if (error) throw error;
  return data as { chave_publica: string | null; chave_privada: JsonWebKey | null; segredo: string };
}

async function chaves(): Promise<ChavesVapid> {
  const c = await configuracao();
  if (c.chave_publica && c.chave_privada) return { publica: c.chave_publica, privada: c.chave_privada };
  const novas = await gerarChavesVapid();
  // Só grava se ainda não existe (duas chamadas ao mesmo tempo não trocam a chave)
  await banco.from('push_config').update({ chave_publica: novas.publica, chave_privada: novas.privada })
    .eq('id', true).is('chave_publica', null);
  const d = await configuracao();
  return { publica: d.chave_publica!, privada: d.chave_privada! };
}

function igual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function enviarFila() {
  const vapid = await chaves();
  let total = 0;
  for (let rodada = 0; rodada < 10; rodada++) {
    const { data: fila, error } = await banco.rpc('push_reservar', { p_limite: 5 });
    if (error) throw error;
    if (!fila?.length) break;
    for (const n of fila) {
      const { data: destinos, error: e2 } = await banco.rpc('push_destinos', { p_notificacao: n.id });
      if (e2) throw e2;
      const dados = { titulo: n.titulo, corpo: n.corpo, url: n.url ?? '#/', tag: `${n.origem ?? 'aviso'}-${n.origem_id ?? n.id}`, icone: ICONE };
      let enviados = 0, falhas = 0;
      const remover: string[] = [];
      const lista = destinos ?? [];
      for (let i = 0; i < lista.length; i += 20) {
        await Promise.all(lista.slice(i, i + 20).map(async (d: { inscricao_id: string; pessoa_id: string; endpoint: string; p256dh: string; auth: string }) => {
          try {
            const r = await enviarPush(d, dados, vapid, CONTATO);
            if (r.ok) enviados++;
            else { falhas++; if (r.expirada) remover.push(d.inscricao_id); }
          } catch {
            falhas++;
          }
        }));
      }
      // Quem estava na lista conta como entregue (no horário de silêncio a pessoa nem aparece: fica para depois)
      const pessoas = [...new Set(lista.map((d: { pessoa_id: string }) => d.pessoa_id))];
      const { error: e3 } = await banco.rpc('push_concluir', {
        p_notificacao: n.id, p_enviados: enviados, p_falhas: falhas, p_remover: remover, p_pessoas: pessoas,
      });
      if (e3) throw e3;
      total++;
    }
  }
  return total;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    if (req.method === 'GET') return json({ chave: (await chaves()).publica });
    if (req.method === 'POST') {
      const { segredo } = await configuracao();
      if (!igual(req.headers.get('x-segredo') ?? '', segredo)) return json({ erro: 'não autorizado' }, 401);
      return json({ notificacoes: await enviarFila() });
    }
    return json({ erro: 'método não suportado' }, 405);
  } catch (e) {
    console.error(e);
    return json({ erro: 'falha no envio' }, 500);
  }
});
