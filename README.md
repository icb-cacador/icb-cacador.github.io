# ICB Caçador — *Uma família para fazer parte*

App (PWA) de membresia e gestão da ICB Caçador, instalável no celular e com leitura offline, e o site público da igreja.

- **App:** <https://app.icbcacador.com.br>
- **Site público:** <https://icbcacador.com.br>

- **Front-end:** Vite + TypeScript, sem framework (telas montadas com o utilitário `h()` em `src/nucleos/base/dom.ts`).
- **Backend:** Supabase (Postgres + Auth Google + RLS). As regras de negócio e de permissão ficam no banco, em funções (RPCs) `security definer`.
- **Notificações:** Web Push pela Edge Function `supabase/functions/push`, chamada a cada minuto pelo `pg_cron`.
- **Hospedagem:** GitHub Pages. O app é publicado pelo GitHub Actions deste repositório; o site público, pelo repositório `icb-cacador/site` (veja *Domínio*).

> Estado atual: **v0.36.0**, Fase 5 (site público, agenda e Grupos da Casa no site, painéis pastorais). Apresentado aos membros em 27/12/2026; lançamento para a comunidade em 24/01/2027, no Culto da Amizade. Histórico no [CHANGELOG](CHANGELOG.md).
> Mapa detalhado do código, com convenções e "onde mexer": [docs/CODEBASE_MAP.md](docs/CODEBASE_MAP.md).

---

## Estrutura

```
src/
  config/app.json          ← nome, slogan e cores do app (arquivo único de identidade)
  main.ts                  ← rotas, layout (topo + 5 abas) e atualização do app
  estilos/app.css
  nucleos/
    base/                  ← Supabase, sessão/permissões, roteador, preferências, DOM, push, Pix
    pessoas/               ← cadastro, boas-vindas, perfil, família, diretório
    grupos/                ← Grupos da Casa, ministérios, rede, relatório semanal
    comunicacao/           ← avisos, aniversários, oração, mural, conversas
    culto/                 ← mensagem de domingo
    cultura/               ← "Nossa Cultura" e editor dos textos
    agenda/                ← agenda, cultos fixos, inscrições e Pix, relatório do culto
    escalas/               ← escalas, trocas, roteiro do culto, manual do ministério
    raizes/                ← cartão do visitante e acompanhamento do Raízes
    discipulado/           ← discipulado, árvore, cuidado pastoral
    trilho/                ← Trilho de crescimento e aprovações
    cursos/                ← cursos, turmas, aulas, certificados, questionários
    louvor/                ← repertório, cifras e ensaios do louvor
    kids/                  ← Kids: turmas, check-in e aulas
    painel/                ← painel pastoral (metas, cuidado, crescimento, mapa) e painel do GC
    site/                  ← cartão do ADM que edita os textos do site público
    devocional/            ← devocional, plano de leitura, anotações
    biblia/                ← referências bíblicas e planos de leitura
    auditoria/             ← registro de quem alterou/viu o quê
  telas/gerais.ts          ← login, Início, Mais, Configurações, Instalar
site/                      ← site público: páginas, site.ts, site.css e partes/ (cabeçalho e rodapé)
vite.site.config.ts        ← build do site público (gera dist-site/)
supabase/migrations/       ← banco versionado (RLS ligada em todas as tabelas)
supabase/functions/push/   ← envio das notificações (Web Push)
tests/                     ← testes do banco (Postgres embutido) e de unidade
demo/                      ← modo demonstração: banco local com dados fictícios
scripts/gerar-icones.mjs   ← gera ícones, favicon e splash a partir de assets/logo-original.png
.github/workflows/         ← deploy (Pages + migrações) e backup semanal
```

## Papéis e permissões

- Papéis globais: `Visitante → Membro → Líder → Pastor → ADM` (vale o mais alto).
- Funções por escopo na tabela `funcoes` (líder do GC X, tesoureiro, discipulador…), com início e fim.
- As regras ficam na tabela **`permissoes`** (editável pelo ADM): cada `recurso.acao` lista os papéis e as funções que podem executá-la. As políticas RLS usam `tem_permissao(recurso, acao)`.
- Ninguém muda o próprio papel; sempre existe pelo menos um ADM; toda alteração fica na `auditoria`.
- **Primeiro ADM (instalação nova):** coloque o e-mail em `configuracoes.adm_inicial_email` antes do primeiro login (a migração traz o exemplo `adm.inicial@icbcacador.com.br`). Ao entrar pela primeira vez com essa conta Google, a pessoa vira ADM. Todos os outros começam como Visitante. Em produção essa configuração já foi apagada: o ADM continua ADM pelo papel.

---

## Rodar no computador

Pré-requisito: Node.js 24 (a mesma versão do deploy).

```powershell
npm install
copy .env.example .env.local   # e preencha com os dados do Supabase
npm run dev                    # abre em http://localhost:5173
```

Sem o `.env.local`, `npm run dev` mostra só a tela de entrada com o aviso de banco não configurado.

Para testar o app inteiro **sem internet e sem Supabase**, use `npm run demo`. Ele cria um banco local (PGlite) com as mesmas migrações, preenche com pessoas e dados fictícios e mostra "Entrar como" para escolher quem usar. Tudo fica em memória: ao reiniciar, volta ao estado inicial.

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run demo` | App completo com banco local e dados fictícios |
| `npm test` | Testes do banco (regras e permissões) e de unidade |
| `npm run build` | Verifica os tipos e gera `dist/` |
| `npm run build:site` | Verifica os tipos e gera o site público em `dist-site/` |
| `npx vite --config vite.site.config.ts --mode demo` | Prévia do site público com os dados da demonstração (porta 5175) |
| `npm run icones` | Regera ícones/splash a partir do logo e das cores do `app.json` |

Os testes de permissão rodam as migrações num Postgres embutido (PGlite) com um `auth` simulado igual ao do Supabase — não precisa de Docker nem internet.

---

## Colocar no ar (primeira vez)

### 1. Supabase
1. Crie um projeto em <https://supabase.com> (plano Free, região **São Paulo**).
2. Aplique as migrações — escolha **uma** forma:
   - **Pelo painel:** *SQL Editor* → cole e rode, em ordem, cada arquivo de `supabase/migrations/`.
   - **Pelo GitHub Actions:** cadastre o secret `SUPABASE_DB_URL` (passo 3); o deploy aplica sozinho.
3. Anote em *Project Settings → API*: **Project URL** e **anon public key**.

### 2. Login com Google
1. No [Google Cloud Console](https://console.cloud.google.com/): crie um projeto → *APIs e serviços → Tela de permissão OAuth* (tipo Externo, nome "ICB Caçador", logo) → *Credenciais → Criar ID do cliente OAuth* (Aplicativo da Web).
2. Em **URIs de redirecionamento autorizados**, coloque: `https://SEU-PROJETO.supabase.co/auth/v1/callback`.
3. No Supabase: *Authentication → Sign In / Providers → Google* → ative e cole o *Client ID* e o *Client Secret*.
4. No Supabase: *Authentication → URL Configuration*:
   - **Site URL:** `https://app.icbcacador.com.br/`
   - **Redirect URLs:** a mesma URL e `http://localhost:5173/` (para desenvolvimento).
5. **Modo de teste → produção.** Enquanto o app não está publicado, deixe a tela de permissão em **Teste** e
   cadastre em *Público → Usuários de teste* os e-mails de quem vai testar (até 100). Depois do primeiro deploy,
   preencha em *Branding*:
   - Página inicial: `https://app.icbcacador.com.br/`
   - Política de privacidade: `https://app.icbcacador.com.br/privacidade.html`
   - Termos de serviço: `https://app.icbcacador.com.br/termos.html`
   - Domínios autorizados: `icbcacador.com.br` e `jhbcpclyiydxjjarcuzq.supabase.co`

   e clique em **Publicar app**. Como o app só pede nome, e-mail e foto, não exige verificação do Google
   (se enviar um logo, o Google pede verificação de marca, que leva alguns dias).

### Domínio
- O app fica em **app.icbcacador.com.br** (domínio próprio do repositório `icb-cacador.github.io`, definido em *Settings → Pages → Custom domain*; o endereço antigo `icb-cacador.github.io` redireciona sozinho).
- O endereço principal **icbcacador.com.br** é o site público. O código fica aqui, em `site/` (páginas HTML, `site.ts`, `site.css`, cabeçalho e rodapé em `site/partes/`); o repositório `icb-cacador/site` só publica (workflow *Publicar o site*: todo dia às 6h ou quando pedido em Actions).
  - Prévia local com dados fictícios: `npx vite --config vite.site.config.ts --mode demo` (porta 5175). **Atenção:** `npm run site`, sem `--mode demo`, lê o `.env.local` e mostra os dados reais. `npm run build:site` gera `dist-site/`.
  - Mudou algo em `site/`? Depois do push do app, rode o workflow do site: `gh workflow run publicar.yml -R icb-cacador/site`.
  - Os textos e contatos vêm da configuração `site` (editada no app pelo ADM) pela função `site_publico()`; mudar textos não exige publicar.
- DNS no Registro.br: `app` e `www` como CNAME para `icb-cacador.github.io`; a raiz com os 4 registros A do GitHub Pages (185.199.108–111.153). Domínio verificado na organização do GitHub.

As páginas `public/privacidade.html` e `public/termos.html` são estáticas (abrem sem login e sem JavaScript).
Revise os textos com a liderança antes de divulgar o app.

### 3. GitHub
1. Crie o repositório (ex.: `icb-cacador`) e envie o código (`git push`).
2. *Settings → Pages → Source:* **GitHub Actions**.
3. *Settings → Secrets and variables → Actions → Secrets:*
   - `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (obrigatórios)
   - `SUPABASE_DB_URL` (opcional: aplica migrações no deploy e permite o backup) — em *Supabase → Connect → Session pooler*, com a senha do banco.
   - `BACKUP_SENHA` (para o backup semanal)
4. Cada push na `main` testa, migra e publica. O endereço aparece em *Actions → Publicar*.

### 4. Notificações (função `push`)
O deploy automático publica o site e as migrações, **mas não a função `push`**. Ela é publicada à parte, uma vez (`supabase functions deploy push`), e só precisa ser publicada de novo quando `supabase/functions/push/` mudar. Depois de publicada, ela gera sozinha as chaves VAPID na primeira chamada. O `pg_cron` e o `pg_net` precisam estar ativos no Supabase para a fila andar.

Com **domínio próprio**: configure em *Settings → Pages → Custom domain* e crie a variável (*Variables*) `BASE_PATH` = `/`.

---

## Custos

| Serviço | Plano | Custo |
|---|---|---|
| GitHub Pages + Actions | Gratuito (repositório público) | R$ 0 |
| Supabase | Free: 500 MB de banco, 1 GB de arquivos, 50 mil usuários ativos/mês | R$ 0 |
| Google OAuth | Gratuito | R$ 0 |

- O projeto Free do Supabase **pausa após 7 dias sem uso**. Para reativar: entre no painel do Supabase e clique em *Restore project* (leva alguns minutos; os dados são mantidos).
- **Quando migrar para o Supabase Pro (US$ 25/mês):** ao passar de ~400 usuários ativos, se o banco se aproximar de 500 MB, ou quando a igreja quiser backup diário automático com restauração por data.

---

## Backup e restauração

O workflow **Backup semanal** (`.github/workflows/backup.yml`) roda toda segunda-feira às 03:00 e também pode ser disparado manualmente em *Actions*. Ele gera um `pg_dump` **criptografado com a senha `BACKUP_SENHA`** e guarda como artefato por 90 dias.

> Guarde a `BACKUP_SENHA` em local seguro fora do GitHub. Sem ela o backup não pode ser aberto. Recomenda-se baixar um backup por mês e guardar no Google Drive da igreja.

**Restaurar:**
```powershell
gpg --decrypt backup-icb-AAAA-MM-DD.dump.gpg > backup.dump
pg_restore --clean --if-exists --no-owner -d "postgresql://...(URL do banco)..." backup.dump
```
(É preciso ter o PostgreSQL 17 e o GPG instalados. Para restaurar num projeto novo, aplique antes as migrações.)

---

## Trocar nome, slogan, cores ou logo

1. Edite `src/config/app.json` (nome, nome curto, slogan, cores).
2. Para trocar o logo, substitua `assets/logo-original.png` (PNG com fundo transparente).
3. Rode `npm run icones` e depois `npm run build` (ou faça push).
4. Os textos de visão, missão, valores etc. **não estão no código**: edite pelo app em *Mais → Editar Nossa Cultura* (Pastor/ADM).

---

## Segurança e LGPD

- RLS ligada em todas as tabelas, testada papel por papel (`tests/*.test.ts`). As tabelas mais novas não têm acesso direto: tudo passa por funções que conferem quem pode o quê.
- Segredos só em *secrets* do GitHub/Supabase; no front-end vai apenas a *anon key*, que é pública por natureza.
- Os arquivos usam apenas o e-mail de exemplo do primeiro ADM. O único e-mail real no código é o institucional da igreja, público de propósito (Pix, site e Política de Privacidade). Um e-mail pessoal antigo continua no histórico do git.
