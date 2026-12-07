// Cliente único do Supabase. As chaves vêm de variáveis de ambiente (.env.local / secrets do GitHub).
// A "anon key" é pública por natureza: a segurança está nas políticas RLS do banco.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Modo de demonstração local (npm run demo): API simulada com dados fictícios. */
export const modoDemo = import.meta.env.VITE_DEMO === '1';

const url = modoDemo
  ? window.location.origin + '/demo'
  : (import.meta.env.VITE_SUPABASE_URL as string | undefined);
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigurado = Boolean(url && chave);

export const supabase: SupabaseClient = createClient(
  url || 'https://nao-configurado.supabase.co',
  chave || 'nao-configurado',
  {
    auth: {
      flowType: 'pkce', // retorno do Google chega como ?code=…, sem conflitar com as rotas (#/…)
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);
