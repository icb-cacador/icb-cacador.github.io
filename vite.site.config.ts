// Site público (icbcacador.com.br): páginas estáticas leves, sem PWA.
// `npm run site` (prévia local) e `npm run build:site` (gera dist-site/).
// O cabeçalho e o rodapé ficam em site/partes/ e entram em todas as páginas no build.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const raiz = resolve(import.meta.dirname, 'site');
const paginas = ['index', 'quem-somos/index', 'contribua/index', 'contato/index', 'agenda/index', 'grupos-da-casa/index', '404'];

const partes = (): Plugin => ({
  name: 'site-partes',
  // 'pre': antes do Vite processar o HTML, para o <script> do rodapé entrar no bundle
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace(/<!--\s*parte:([\w-]+)\s*-->/g, (_, nome: string) =>
      readFileSync(resolve(raiz, 'partes', `${nome}.html`), 'utf8')),
  },
});

export default defineConfig(async ({ mode }) => ({
  root: raiz,
  base: '/',
  publicDir: resolve(import.meta.dirname, 'public'),
  // `--mode demo`: usa a API de demonstração local (dados fictícios), como no app
  plugins: [partes(), mode === 'demo' && (await import('./demo/servidor.ts')).servidorDemo(import.meta.dirname)],
  envDir: import.meta.dirname,
  server: { port: 5175 },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-site'),
    emptyOutDir: true,
    rollupOptions: { input: Object.fromEntries(paginas.map((p) => [p, resolve(raiz, `${p}.html`)])) },
  },
}));
