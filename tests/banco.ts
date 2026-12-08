// Banco de testes: Postgres embutido (PGlite) com um "auth" simulado igual ao do Supabase.
// Aplica todas as migrações de supabase/migrations em ordem.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const AUTH_SIMULADO = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb
  );
  -- No Supabase, auth.uid() lê o "sub" do JWT da requisição
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
`;

export async function criarBanco(pasta = join(import.meta.dirname, '..', 'supabase', 'migrations')) {
  const db = new PGlite();
  await db.exec(AUTH_SIMULADO);
  for (const arq of readdirSync(pasta).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(pasta, arq), 'utf8'));
  }
  return db;
}

/** Cria um usuário de login (dispara o gatilho que cria a pessoa). Retorna o id do auth. */
export async function criarUsuario(db: PGlite, email: string, nome = email.split('@')[0]) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify({ full_name: nome })],
  );
  return r.rows[0].id;
}

/** Atua como o usuário informado (ou anônimo se null), sob RLS. */
export async function comoUsuario(db: PGlite, authId: string | null) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [authId ?? '']);
  await db.exec(authId ? 'set role authenticated' : 'set role anon');
}

/** Volta ao superusuário (sem RLS) para preparar dados. */
export async function comoSistema(db: PGlite) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
}
