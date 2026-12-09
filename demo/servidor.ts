// Modo de demonstração (só no computador, `npm run demo`).
// Imita a API do Supabase (PostgREST + Auth) em cima de um Postgres embutido
// (PGlite) com TODAS as migrações reais e as mesmas regras de acesso (RLS).
// Serve para mostrar o preview de telas novas antes de publicar qualquer coisa
// no banco de produção. Nada daqui vai para o build do app.
import type { Connect, Plugin } from 'vite';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { join } from 'node:path';
import { comoSistema, criarBanco, criarUsuario } from '../tests/banco.ts';
import { gerarChavesVapid } from '../supabase/functions/push/webpush.ts';
import { semearDemo } from './dados.ts';

type Req = Parameters<Connect.NextHandleFunction>[0];
type Res = Parameters<Connect.NextHandleFunction>[1];

const IDENT = /^[a-z_][a-z0-9_]*$/;
const ident = (s: string) => {
  if (!IDENT.test(s)) throw erro(400, `Nome inválido: ${s}`);
  return `"${s}"`;
};
function erro(status: number, message: string, code = 'DEMO') {
  return Object.assign(new Error(message), { status, code });
}

function lerCorpo(req: Req): Promise<any> {
  return new Promise((ok, falha) => {
    let s = '';
    req.on('data', (c: Buffer) => (s += c));
    req.on('end', () => {
      try {
        ok(s ? JSON.parse(s) : undefined);
      } catch (e) {
        falha(e);
      }
    });
  });
}

function usuarioDoToken(req: Req): string | null {
  const t = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const partes = t.split('.');
  if (partes.length !== 3) return null;
  try {
    const p = JSON.parse(Buffer.from(partes[1], 'base64url').toString());
    return typeof p.sub === 'string' ? p.sub : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------
// Tradução do subconjunto do PostgREST usado pelo app
// ---------------------------------------------------------------------
const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' };
const RESERVADOS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function montarFiltros(params: URLSearchParams, valores: unknown[], prefixo = '') {
  const partes: string[] = [];
  for (const [col, bruto] of params) {
    if (RESERVADOS.has(col)) continue;
    let v = bruto;
    let negar = false;
    if (v.startsWith('not.')) {
      negar = true;
      v = v.slice(4);
    }
    const ponto = v.indexOf('.');
    const op = v.slice(0, ponto);
    const val = v.slice(ponto + 1);
    const c = prefixo + ident(col);
    let sql: string;
    if (op === 'is') {
      if (!['null', 'true', 'false'].includes(val)) throw erro(400, 'is inválido');
      sql = `${c} is ${val}`;
    } else if (op === 'in') {
      const itens = val.replace(/^\(|\)$/g, '').split(',').filter(Boolean).map((x) => x.replace(/^"|"$/g, ''));
      valores.push(itens);
      sql = `${c}::text = any($${valores.length}::text[])`;
    } else if (OPS[op]) {
      valores.push(op.endsWith('like') ? val.replace(/\*/g, '%') : val);
      sql = `${c}::text ${OPS[op]} $${valores.length}::text`;
      // comparações de ordem precisam do tipo da coluna
      if (['gt', 'gte', 'lt', 'lte', 'eq', 'neq'].includes(op)) sql = `${c} ${OPS[op]} $${valores.length}`;
    } else {
      throw erro(400, `Filtro não suportado no modo demonstração: ${op}`);
    }
    partes.push(negar ? `not (${sql})` : sql);
  }
  return partes.length ? partes.join(' and ') : 'true';
}

function montarSelect(sel: string | null) {
  if (!sel || sel === '*') return '*';
  return sel.split(',').map((c) => c.trim()).filter(Boolean).map((c) => {
    if (c === '*') return '*';
    if (c.includes('(')) throw erro(400, 'Relações embutidas não são suportadas no modo demonstração.');
    return ident(c);
  }).join(', ');
}

function montarOrdem(ordem: string | null) {
  if (!ordem) return '';
  return ' order by ' + ordem.split(',').map((o) => {
    const [col, ...mods] = o.split('.');
    const dir = mods.includes('desc') ? 'desc' : 'asc';
    const nulls = mods.includes('nullsfirst') ? ' nulls first' : mods.includes('nullslast') ? ' nulls last' : '';
    return `${ident(col)} ${dir}${nulls}`;
  }).join(', ');
}

async function executar(tx: Transaction, metodo: string, tabela: string, params: URLSearchParams,
  corpo: any, prefer: string): Promise<{ status: number; dados: any }> {
  const t = `public.${ident(tabela)}`;
  const valores: unknown[] = [];
  const colunas = montarSelect(params.get('select'));
  const devolver = prefer.includes('return=representation');
  const agregar = (sql: string) => `select coalesce(json_agg(_s), '[]'::json) as j from (${sql}) _s`;

  if (metodo === 'GET' || metodo === 'HEAD') {
    let sql = `select ${colunas} from ${t} where ${montarFiltros(params, valores)}${montarOrdem(params.get('order'))}`;
    if (params.get('limit')) sql += ` limit ${Number(params.get('limit'))}`;
    if (params.get('offset')) sql += ` offset ${Number(params.get('offset'))}`;
    const r = await tx.query<{ j: any }>(agregar(sql), valores);
    return { status: 200, dados: r.rows[0].j };
  }

  if (metodo === 'POST') {
    const linhas = Array.isArray(corpo) ? corpo : [corpo];
    const cols = [...new Set(linhas.flatMap((l) => Object.keys(l)))].map(ident);
    valores.push(JSON.stringify(linhas));
    let sql = `insert into ${t} (${cols.join(', ')}) select ${cols.join(', ')} from json_populate_recordset(null::${t}, $1::json)`;
    if (prefer.includes('resolution=')) {
      const conflito = (params.get('on_conflict') ?? '').split(',').filter(Boolean).map(ident);
      if (!conflito.length) throw erro(400, 'Informe on_conflict no modo demonstração.');
      const atualizar = cols.filter((c) => !conflito.includes(c));
      sql += prefer.includes('ignore-duplicates') || !atualizar.length
        ? ` on conflict (${conflito.join(', ')}) do nothing`
        : ` on conflict (${conflito.join(', ')}) do update set ${atualizar.map((c) => `${c} = excluded.${c}`).join(', ')}`;
    }
    const r = await tx.query<{ j: any }>(`with _q as (${sql} returning *) ${agregar(`select ${colunas} from _q`)}`, valores);
    return { status: 201, dados: devolver ? r.rows[0].j : undefined };
  }

  if (metodo === 'PATCH') {
    const cols = Object.keys(corpo ?? {}).map(ident);
    if (!cols.length) throw erro(400, 'Nada para alterar.');
    valores.push(JSON.stringify(corpo));
    const filtros = montarFiltros(params, valores, '_t.');
    const sql = `update ${t} as _t set ${cols.map((c) => `${c} = _r.${c}`).join(', ')}
      from json_populate_record(null::${t}, $1::json) _r where ${filtros}`;
    const r = await tx.query<{ j: any }>(`with _q as (${sql} returning _t.*) ${agregar(`select ${colunas} from _q`)}`, valores);
    return { status: devolver ? 200 : 204, dados: devolver ? r.rows[0].j : undefined };
  }

  if (metodo === 'DELETE') {
    const sql = `delete from ${t} where ${montarFiltros(params, valores)}`;
    const r = await tx.query<{ j: any }>(`with _q as (${sql} returning *) ${agregar(`select ${colunas} from _q`)}`, valores);
    return { status: devolver ? 200 : 204, dados: devolver ? r.rows[0].j : undefined };
  }
  throw erro(405, 'Método não suportado');
}

async function executarRpc(tx: Transaction, funcao: string, args: Record<string, unknown>) {
  const f = ident(funcao);
  const info = await tx.query<{ proretset: boolean; tipo: string }>(
    `select p.proretset, format_type(p.prorettype, null) tipo from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1 limit 1`, [funcao]);
  if (!info.rows.length) throw erro(404, `Função ${funcao} não existe`);
  const valores: unknown[] = [];
  const lista = Object.entries(args ?? {}).map(([k, v]) => {
    // Listas simples viram array do Postgres (uuid[], text[]); objetos viram json
    const ehLista = Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object');
    valores.push(ehLista
      ? `{${(v as unknown[]).map((x) => (x === null ? 'NULL' : `"${String(x).replace(/["\\]/g, '\\$&')}"`)).join(',')}}`
      : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
    return `${ident(k)} => $${valores.length}`;
  }).join(', ');
  const chamada = `public.${f}(${lista})`;
  const { proretset, tipo } = info.rows[0];
  const sql = proretset
    ? `select coalesce(json_agg(_s), '[]'::json) as j from ${chamada} _s`
    : tipo === 'void' ? `select ${chamada}, null::json as j` : `select to_json(${chamada}) as j`;
  const r = await tx.query<{ j: any }>(sql, valores);
  return r.rows[0].j;
}

// ---------------------------------------------------------------------
// Storage simulado (em memória). Usa ve_foto_mural / eu() do próprio banco.
// ---------------------------------------------------------------------
type Arquivos = Map<string, { tipo: string; dados: Buffer }>;
const tokens = new Map<string, { caminho: string; ate: number }>();

function lerBruto(req: Req): Promise<Buffer> {
  return new Promise((ok, falha) => {
    const partes: Buffer[] = [];
    req.on('data', (c: Buffer) => partes.push(c));
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', falha);
  });
}

async function storageDemo(req: Req, res: Res, caminho: string, url: URL, db: PGlite,
  emFila: <T>(fn: () => Promise<T>) => Promise<T>, arquivos: Arquivos): Promise<{ status: number; dados: unknown } | null> {
  const sub = usuarioDoToken(req);
  const comoQuem = <T>(fn: (tx: Transaction) => Promise<T>) => emFila(() => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? '']);
    await tx.exec(sub ? 'set local role authenticated' : 'set local role anon');
    return fn(tx);
  }));
  const eu = () => comoQuem(async (tx) => (await tx.query<any>(
    `select eu()::text eu, tem_papel_minimo('membro') membro, tem_papel_minimo('pastor') pastor`)).rows[0]);

  // Arquivo pelo link assinado (não precisa de login, como no Supabase)
  let m = caminho.match(/^\/storage\/v1\/object\/sign\/mural\/(.+)$/);
  if (m && req.method === 'GET') {
    const t = tokens.get(url.searchParams.get('token') ?? '');
    const arq = t && t.ate > Date.now() && t.caminho === decodeURIComponent(m[1]) ? arquivos.get(t.caminho) : undefined;
    if (!arq) return { status: 400, dados: { statusCode: '400', error: 'InvalidJWT', message: 'Link inválido ou vencido' } };
    res.statusCode = 200;
    res.setHeader('Content-Type', arq.tipo);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(arq.dados);
    return null;
  }
  // Comprovantes de pagamento (bucket privado): link assinado aberto, como no Supabase
  m = caminho.match(/^\/storage\/v1\/object\/sign\/comprovantes\/(.+)$/);
  if (m && req.method === 'GET') {
    const t = tokens.get(url.searchParams.get('token') ?? '');
    const chave = 'comprovantes:' + decodeURIComponent(m[1]);
    const arq = t && t.ate > Date.now() && t.caminho === chave ? arquivos.get(chave) : undefined;
    if (!arq) return { status: 400, dados: { statusCode: '400', error: 'InvalidJWT', message: 'Link inválido ou vencido' } };
    res.statusCode = 200;
    res.setHeader('Content-Type', arq.tipo);
    res.end(arq.dados);
    return null;
  }
  if (!sub) return { status: 401, dados: { message: 'Faça login' } };
  m = caminho.match(/^\/storage\/v1\/object\/(sign\/)?comprovantes\/(.+)$/);
  if (m && req.method === 'POST') {
    const nome = decodeURIComponent(m[2]);
    const pode = await comoQuem(async (tx) => (await tx.query<any>(`select confere_comprovante($1) ok`, [nome])).rows[0].ok);
    if (!pode) return { status: 403, dados: { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' } };
    if (m[1]) { // link assinado
      const { expiresIn = 600 } = (await lerCorpo(req)) ?? {};
      if (!arquivos.has('comprovantes:' + nome)) return { status: 400, dados: { message: 'Object not found' } };
      const token = crypto.randomUUID();
      tokens.set(token, { caminho: 'comprovantes:' + nome, ate: Date.now() + Number(expiresIn) * 1000 });
      return { status: 200, dados: { signedURL: `/object/sign/comprovantes/${nome}?token=${token}` } };
    }
    let dados = await lerBruto(req);
    let tipo = String(req.headers['content-type'] ?? 'application/octet-stream');
    const limite = tipo.match(/boundary=(?:"([^"]+)"|([^;]+))/);
    if (tipo.startsWith('multipart/') && limite) {
      const sep = Buffer.from(`--${limite[1] ?? limite[2]}`);
      let i = dados.indexOf(sep);
      while (i >= 0) {
        const fim = dados.indexOf(sep, i + sep.length);
        if (fim < 0) break;
        const parte = dados.subarray(i + sep.length + 2, fim - 2);
        const corte = parte.indexOf('\r\n\r\n');
        const ct = parte.subarray(0, corte).toString().match(/content-type:\s*([^\r\n]+)/i)?.[1];
        if (ct && !ct.startsWith('text/')) { dados = Buffer.from(parte.subarray(corte + 4)); tipo = ct; break; }
        i = fim;
      }
    }
    if (dados.length > 5 * 1024 * 1024) return { status: 413, dados: { message: 'Arquivo grande demais.' } };
    arquivos.set('comprovantes:' + nome, { tipo, dados });
    return { status: 200, dados: { Key: `comprovantes/${nome}`, Id: crypto.randomUUID() } };
  }

  // Links assinados: só para quem pode ver a foto
  if (caminho === '/storage/v1/object/sign/mural' && req.method === 'POST') {
    const { paths = [], expiresIn = 3600 } = (await lerCorpo(req)) ?? {};
    const vejo = await comoQuem(async (tx) => (await tx.query<any>(
      `select p, ve_foto_mural(p) ok from unnest($1::text[]) p`, [paths])).rows);
    return { status: 200, dados: vejo.map(({ p, ok }) => {
      if (!ok || !arquivos.has(p)) return { path: p, signedURL: null, error: 'Either the object does not exist or you do not have access to it' };
      const token = crypto.randomUUID();
      tokens.set(token, { caminho: p, ate: Date.now() + Number(expiresIn) * 1000 });
      return { path: p, signedURL: `/object/sign/mural/${p}?token=${token}`, error: null };
    }) };
  }

  // Enviar: só membros, e só na própria pasta
  m = caminho.match(/^\/storage\/v1\/object\/mural\/(.+)$/);
  if (m && (req.method === 'POST' || req.method === 'PUT')) {
    const nome = decodeURIComponent(m[1]);
    const quem = await eu();
    if (!quem?.membro || nome.split('/')[0] !== quem.eu) {
      return { status: 403, dados: { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' } };
    }
    let dados = await lerBruto(req);
    let tipo = String(req.headers['content-type'] ?? 'image/jpeg');
    // O supabase-js manda Blob como multipart/form-data: tira o arquivo de dentro
    const limite = tipo.match(/boundary=(?:"([^"]+)"|([^;]+))/);
    if (tipo.startsWith('multipart/') && limite) {
      const sep = Buffer.from(`--${limite[1] ?? limite[2]}`);
      let i = dados.indexOf(sep);
      while (i >= 0) {
        const fim = dados.indexOf(sep, i + sep.length);
        if (fim < 0) break;
        const parte = dados.subarray(i + sep.length + 2, fim - 2);
        const corte = parte.indexOf('\r\n\r\n');
        const cab = parte.subarray(0, corte).toString();
        const ct = cab.match(/content-type:\s*([^\r\n]+)/i)?.[1];
        if (ct && !ct.startsWith('text/')) {
          dados = Buffer.from(parte.subarray(corte + 4));
          tipo = ct;
          break;
        }
        i = fim;
      }
    }
    if (dados.length > 3 * 1024 * 1024) return { status: 413, dados: { message: 'A foto é grande demais.' } };
    arquivos.set(nome, { tipo, dados });
    return { status: 200, dados: { Key: `mural/${nome}`, Id: crypto.randomUUID() } };
  }

  // Apagar: da própria pasta (pastores/ADM, de qualquer uma)
  if (caminho === '/storage/v1/object/mural' && req.method === 'DELETE') {
    const { prefixes = [] } = (await lerCorpo(req)) ?? {};
    const quem = await eu();
    const apagados = (prefixes as string[]).filter((p) => (quem?.pastor || p.split('/')[0] === quem?.eu) && arquivos.delete(p));
    return { status: 200, dados: apagados.map((p) => ({ name: p, bucket_id: 'mural' })) };
  }
  return { status: 404, dados: { message: 'Rota de storage desconhecida no modo demonstração' } };
}

/** Fotos de exemplo para os posts semeados: paisagens simples em SVG, convertidas em JPEG. */
async function fotosDeExemplo(db: PGlite, arquivos: Arquivos) {
  const sharp = (await import('sharp')).default;
  await comoSistema(db);
  const fotos = (await db.query<{ f: string }>('select unnest(fotos) f from posts')).rows.map((r) => r.f);
  const paletas = [['#2f6f73', '#c6d5d0', '#f3e7c9'], ['#6e9c9a', '#e3e8e4', '#f2b33d'], ['#1f4f52', '#7fa6a4', '#f7d27a'],
    ['#8a6e52', '#d6ccba', '#fbe7b0'], ['#4f5d5c', '#b9ccc7', '#f0e9dd'], ['#2b4f6b', '#9cc2d6', '#fde3b0']];
  for (const [i, f] of fotos.entries()) {
    const [a, b, c] = paletas[i % paletas.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${i % 2 ? 1500 : 900}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
      <circle cx="${300 + (i * 170) % 600}" cy="${220 + (i * 60) % 200}" r="90" fill="${c}" opacity="0.9"/>
      <path d="M0 ${i % 2 ? 1100 : 640} Q300 ${i % 2 ? 950 : 520} 600 ${i % 2 ? 1080 : 620} T1200 ${i % 2 ? 1000 : 580} V${i % 2 ? 1500 : 900} H0Z" fill="${a}" opacity="0.85"/>
      <path d="M0 ${i % 2 ? 1250 : 760} Q400 ${i % 2 ? 1150 : 680} 800 ${i % 2 ? 1260 : 760} T1200 ${i % 2 ? 1220 : 720} V${i % 2 ? 1500 : 900} H0Z" fill="${a}"/>
      <text x="60" y="${i % 2 ? 1420 : 850}" font-family="sans-serif" font-size="42" fill="#fff" opacity="0.8">Foto de exemplo ${i + 1}</text>
    </svg>`;
    arquivos.set(f, { tipo: 'image/jpeg', dados: await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer() });
  }
}

// ---------------------------------------------------------------------
// Plugin do Vite
// ---------------------------------------------------------------------
export function servidorDemo(raizProjeto: string): Plugin {
  let banco: Promise<PGlite> | null = null;
  const arquivos: Arquivos = new Map();
  const iniciar = async () => {
    const db = await criarBanco(join(raizProjeto, 'supabase', 'migrations'));
    await semearDemo(db);
    await fotosDeExemplo(db, arquivos);
    console.log('\n  [demo] Banco de demonstração pronto (dados fictícios).\n');
    return db;
  };
  // Uma requisição por vez: o PGlite tem uma única conexão
  let fila: Promise<unknown> = Promise.resolve();
  const emFila = <T>(fn: () => Promise<T>) => {
    const p = fila.then(fn, fn);
    fila = p.catch(() => undefined);
    return p;
  };

  return {
    name: 'icb-demo',
    configureServer(server) {
      banco = iniciar();
      server.middlewares.use('/demo', async (req, res: Res) => {
        const url = new URL(req.url ?? '/', 'http://demo');
        const responder = (status: number, dados?: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(dados === undefined ? '' : JSON.stringify(dados));
        };
        try {
          const db = await banco!;
          const caminho = url.pathname;

          // --- Auth simulado ------------------------------------------------
          if (caminho.startsWith('/auth/v1/')) {
            if (caminho === '/auth/v1/logout') return responder(204);
            const sub = usuarioDoToken(req);
            if (caminho === '/auth/v1/user' && sub) {
              const r = await emFila(async () => {
                await comoSistema(db);
                return db.query<any>(`select id, email, raw_user_meta_data from auth.users where id = $1`, [sub]);
              });
              const x = r.rows[0];
              if (!x) return responder(401, { message: 'Sessão inválida' });
              return responder(200, { id: x.id, email: x.email, aud: 'authenticated', role: 'authenticated',
                user_metadata: x.raw_user_meta_data, app_metadata: { provider: 'google' } });
            }
            return responder(200, {});
          }

          // --- Função "push" simulada: só a chave pública (no demo nada é enviado) ---
          if (caminho === '/functions/v1/push') {
            const chave = await emFila(async () => {
              await comoSistema(db);
              const atual = (await db.query<{ chave_publica: string | null }>('select chave_publica from push_config')).rows[0]?.chave_publica;
              if (atual) return atual;
              const novas = await gerarChavesVapid();
              await db.query('update push_config set chave_publica = $1, chave_privada = $2', [novas.publica, JSON.stringify(novas.privada)]);
              return novas.publica;
            });
            return responder(200, { chave });
          }

          // --- Lista de pessoas para "entrar como" (tela de login do demo) ---
          if (caminho === '/pessoas-demo') {
            const r = await emFila(async () => {
              await comoSistema(db);
              return db.query<any>(`select u.id auth_id, u.email, p.nome, p.papel, p.foto_url,
                  (select string_agg(f.funcao, ', ') from funcoes f where f.pessoa_id = p.id) funcoes
                from auth.users u join pessoas p on p.auth_user_id = u.id
                where p.ativo order by p.nome`);
            });
            return responder(200, r.rows);
          }
          if (caminho === '/nova-pessoa' && req.method === 'POST') {
            const corpo = await lerCorpo(req);
            const nome = String(corpo?.nome || 'Pessoa Nova');
            const email = `${nome.toLowerCase().normalize('NFD').replace(/[^a-z]+/g, '.')}.${Date.now() % 10000}@exemplo.com`;
            const id = await emFila(() => criarUsuario(db, email, nome));
            return responder(200, { auth_id: id, email, nome });
          }

          // --- Storage simulado (bucket "mural", com as mesmas regras do banco) ---
          if (caminho.startsWith('/storage/v1/')) {
            const s = await storageDemo(req, res, caminho, url, db, emFila, arquivos);
            if (s) return responder(s.status, s.dados);
            return;
          }

          // --- PostgREST simulado -------------------------------------------
          const m = caminho.match(/^\/rest\/v1\/(rpc\/)?([a-z_]+)$/);
          if (!m) return responder(404, { message: 'Rota desconhecida no modo demonstração' });
          const corpo = ['POST', 'PATCH'].includes(req.method ?? '') ? await lerCorpo(req) : undefined;
          const sub = usuarioDoToken(req);
          const prefer = String(req.headers.prefer ?? '');
          const objeto = String(req.headers.accept ?? '').includes('vnd.pgrst.object');

          const resultado = await emFila(() => db.transaction(async (tx) => {
            await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? '']);
            await tx.exec(sub ? 'set local role authenticated' : 'set local role anon');
            if (m[1]) {
              const args = req.method === 'GET' ? Object.fromEntries(url.searchParams) : corpo;
              return { status: 200, dados: await executarRpc(tx, m[2], args ?? {}) };
            }
            return executar(tx, req.method ?? 'GET', m[2], url.searchParams, corpo, prefer);
          }));

          if (objeto && Array.isArray(resultado.dados)) {
            if (resultado.dados.length !== 1) {
              return responder(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned',
                details: `The result contains ${resultado.dados.length} rows`, hint: null });
            }
            return responder(resultado.status, resultado.dados[0]);
          }
          return responder(resultado.status, resultado.dados);
        } catch (e: any) {
          const code = e?.code ?? '';
          const status = e?.status ?? (code === '42501' ? 403 : code === 'P0001' ? 400 : 400);
          if (!e?.status) console.log('  [demo] erro:', e?.message);
          return responder(status, { message: e?.message ?? String(e), code, details: e?.detail ?? null, hint: e?.hint ?? null });
        }
      });
    },
  };
}
