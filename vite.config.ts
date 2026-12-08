import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import app from './src/config/app.json' with { type: 'json' };
import pacote from './package.json' with { type: 'json' };

// No GitHub Pages o app fica em https://<usuario>.github.io/<repositorio>/
// O workflow de deploy define BASE_PATH=/<repositorio>/. Com domínio próprio, use "/".
const base = process.env.BASE_PATH || '/';

export default defineConfig(async ({ mode }) => ({
  base,
  define: { __VERSAO__: JSON.stringify(pacote.version) },
  plugins: [
    // `npm run demo`: API de demonstração local com dados fictícios (nunca no build)
    mode === 'demo' && (await import('./demo/servidor.ts')).servidorDemo(import.meta.dirname),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.png', 'favicon-32.png', 'logo.png', 'logo-branco.png', 'simbolo.png', 'simbolo-branco.png', 'icons/apple-touch-icon.png', 'icons/notificacao-192.png', 'icons/selo-96.png'],
      manifest: {
        name: app.nome,
        short_name: app.nomeCurto,
        description: app.descricao,
        lang: 'pt-BR',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: app.cores.destaque,
        theme_color: app.cores.destaque,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        globIgnores: ['splash/**'],
        // Notificações push (public/push-sw.js)
        importScripts: ['push-sw.js'],
        navigateFallback: 'index.html',
        // Páginas estáticas que não devem cair no app
        navigateFallbackDenylist: [/privacidade\.html$/, /termos\.html$/],
        runtimeCaching: [
          {
            // Leituras da API do Supabase: tenta a rede, cai para o cache se offline
            urlPattern: ({ url, request }) =>
              request.method === 'GET' && url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-leitura',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 14 },
            },
          },
          {
            // Fotos de perfil do Google
            urlPattern: ({ url }) => url.hostname.endsWith('googleusercontent.com'),
            handler: 'CacheFirst',
            options: { cacheName: 'fotos', expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
    testTimeout: 30_000,
  },
}));
