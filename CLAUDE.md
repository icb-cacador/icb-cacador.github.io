# ICB Caçador — app da igreja

## Visão geral do código

PWA da Igreja Casa da Bênção Caçador. Frontend em Vite + TypeScript sem framework, publicado no GitHub Pages em app.icbcacador.com.br. O site público (icbcacador.com.br) sai da pasta `site/` com build próprio (`vite.site.config.ts`) e é publicado pelo repositório icb-cacador/site. Backend em Supabase (Postgres com RLS e RPCs `security definer`, Auth Google, Storage e a Edge Function `push`). A regra de negócio e as permissões ficam no banco. O front só desenha e chama RPCs.

**Stack:** Vite 8, TypeScript (strict), supabase-js, vite-plugin-pwa/Workbox, vitest + PGlite (testes com as migrações reais), sharp.
**Estrutura:**
- `src/main.ts`: rotas e casca.
- `src/telas/gerais.ts`: Início, Mais e Configurações.
- `src/nucleos/<domínio>/`: telas e cartões por domínio.
- `supabase/migrations/`: fonte da verdade.
- `site/`: site público (páginas, `partes/`, `site.ts`).
- `tests/`, `demo/`: modo demonstração local.
- `.github/workflows/`.

Arquitetura detalhada, convenções, pegadinhas e o guia de "onde mexer": [docs/CODEBASE_MAP.md](docs/CODEBASE_MAP.md).

## Regras do projeto

- Tudo em pt-BR. Diga "Grupos da Casa" (nunca "células") e "Discipulado" (nunca "GDP").
- Nunca faça `git push` (publica o site e aplica migrações em produção) nem deploy de Edge Function sem preview aprovado pelo responsável.
- Nunca edite uma migração já aplicada: crie uma nova.
- Datas no fuso de Caçador: `hoje_local()` no SQL; no front, `agenda/agenda.ts` ou `toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })`.
- Comandos: `npm run demo`, `npm test`, `npm run build`, `npm run build:site`.
