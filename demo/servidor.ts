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
// Plugin do Vite
// ---------------------------------------------------------------------
export function servidorDemo(raizProjeto: string): Plugin {
  let banco: Promise<PGlite> | null = null;
  const iniciar = async () => {
    const db = await criarBanco(join(raizProjeto, 'supabase', 'migrations'));
    await semearDemo(db);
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
