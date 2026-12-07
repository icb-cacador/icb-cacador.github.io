/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Versão do app (do package.json), injetada no build. */
declare const __VERSAO__: string;

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_DEMO?: string;
}
