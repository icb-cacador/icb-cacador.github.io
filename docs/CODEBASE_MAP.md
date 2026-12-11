---
last_mapped: 2026-12-10T01:10:03Z
total_files: 108
total_tokens: 408840
---

# Mapa do código — ICB Caçador

> Gerado pelo Cartographer. Último mapeamento: 2026-12-10T01:10:03Z (versão 0.18.1).
> Contagem de tokens aproximada (caracteres ÷ 4), sem imagens e sem `package-lock.json`.

PWA da Igreja Casa da Bênção Caçador. Frontend em Vite + TypeScript **sem framework**, publicado no GitHub Pages. Backend em Supabase (Postgres + Auth + Storage + uma Edge Function de push). **Toda a regra de negócio e de permissão mora no banco**. O front só desenha e chama RPCs.

## Visão geral

```mermaid
graph TB
    subgraph Aparelho
        SW[Service worker<br/>Workbox + push-sw.js]
        App[SPA Vite/TS<br/>src/main.ts + nucleos/*]
    end
    subgraph GitHub
        Pages[GitHub Pages]
        CI[Actions: Publicar<br/>testar → migrar → construir → publicar]
        Bkp[Actions: Backup semanal<br/>pg_dump cifrado]
    end
    subgraph Supabase
        Auth[Auth Google PKCE]
        DB[(Postgres<br/>RLS + RPCs security definer)]
        Fila[(notificacoes)]
        Cron[pg_cron + pg_net]
        Push[Edge Function push<br/>Web Push / VAPID]
        Sto[(Storage: mural, comprovantes)]
    end
    App -->|supabase-js: rpc / from| DB
    App --> Auth
    App --> Sto
    DB -->|triggers avisar_*| Fila
    Cron -->|a cada minuto, x-segredo| Push
    Push -->|push_reservar / destinos / concluir| Fila
    Push -->|Web Push| SW
    SW -->|postMessage abrir| App
    CI -->|supabase db push| DB
    CI --> Pages
    Pages --> App
    Bkp --> DB
```

**Modo demo** (`npm run demo`): o plugin `demo/servidor.ts` sobe um PGlite em memória com **as mesmas migrações** e imita o Supabase em `/demo` (Auth, PostgREST, Storage, push). A RLS real continua valendo.

## Estrutura de pastas

```
icb-cacador/
├── index.html               # casca + tela de abertura estática; carrega src/main.ts
├── vite.config.ts           # base (BASE_PATH), PWA/Workbox, __VERSAO__, plugin demo, config vitest
├── package.json             # v0.18.1; scripts dev, demo, build, test, icones
├── CHANGELOG.md             # histórico por fase/etapa (0.1.0 → 0.18.1)
├── README.md                # setup Supabase/Google/GitHub (DESATUALIZADO: ainda diz "Fase 0")
├── src/
│   ├── main.ts              # roteador (lista de rotas), casca, abas/lateral, telaCrescer, SW
│   ├── config/app.json      # nome, slogan, cores (identidade única)
│   ├── estilos/app.css      # todo o CSS (~1500 linhas), variáveis + tema escuro
│   ├── telas/gerais.ts      # Login, Início (cartões), Mais, Configurações, Instalar
│   └── nucleos/             # um núcleo por domínio
│       ├── base/            # dom, sessao, supabase, roteador, push, preferencias, pix, google, diagnostico
│       ├── pessoas/         # cadastro, boas-vindas, perfil, família, diretório
│       ├── grupos/          # GCs, ministérios, rede, relatório semanal do GC
│       ├── comunicacao/     # avisos, aniversários, oração, mural, chat
│       ├── culto/           # mensagem de domingo (ministrações)
│       ├── cultura/         # Nossa Cultura (valores, características)
│       ├── agenda/          # agenda, eventos, cultos fixos, inscrições/Pix, relatório de culto
│       ├── escalas/         # escalas, trocas, roteiro do culto, manual do ministério
│       ├── raizes/          # cartão do visitante, QR, funil do Raízes
│       ├── discipulado/     # discipulado, árvore, cuidado, guia
│       ├── trilho/          # Trilho de crescimento e aprovações
│       ├── cursos/          # cursos, turmas, aulas, chamada, certificado
│       ├── louvor/          # banco de músicas, cifra (tom), modo palco, repertório do culto
│       ├── site/            # cartão do ADM para editar o site público (configurar.ts)
│       ├── kids/            # sala do dia, entrada/saída com código, criança visitante, salas, aulas
│       ├── devocional/      # devocional, plano de leitura, anotações
│       ├── biblia/          # referências bíblicas e planos (puro) + links (DOM)
│       └── auditoria/       # tela de auditoria
├── supabase/
│   ├── migrations/          # 21 migrações SQL (≈137k tokens) — fonte da verdade do sistema
│   ├── functions/push/      # Edge Function Deno: index.ts + webpush.ts (sem libs)
│   └── config.toml          # verify_jwt=false para push
├── tests/                   # vitest + PGlite com as migrações reais (313 testes)
├── demo/                    # servidor.ts (API simulada) + dados.ts (semente)
├── scripts/gerar-icones.mjs # ícones/splash a partir do logo (sharp)
├── public/                  # ícones, fotos, push-sw.js, privacidade.html, termos.html
├── docs/                    # este mapa
└── .github/workflows/       # deploy.yml (Publicar), backup.yml
```

## Guia dos módulos

### Base (`src/nucleos/base/`)

| Arquivo | Propósito |
|---|---|
| `dom.ts` | `h()`, `trocar()`, `icone()` (mapa `ICONES`), `avisar()` (toast), `mensagemDeErro()`, `publico()` (BASE_URL), `ativarCaixasQueCrescem()` |
| `sessao.ts` | `estado` global (sessao, pessoa, config, permissoes, minhasFuncoes, flags `atendeRaizes`, `veEstudoGC`, `veRelatoriosCulto`, `aprovaTrilho`); `pode(recurso, acao)`; `iniciarSessao`, `recarregarPessoa`, `sair`, `precisaBoasVindas` |
| `supabase.ts` | cliente; `modoDemo`, `supabaseConfigurado` |
| `roteador.ts` | `Rota`, `caminhoAtual`, `encontrarRota` (a primeira que casar), `ir` |
| `push.ts` | inscrição Web Push no aparelho (`ativarPush`, `sincronizarPush`, `esquecerAparelho`) |
| `preferencias.ts` | tema (claro/escuro/auto) e escala da letra no `localStorage` |
| `pix.ts` | BR Code estático + CRC16 |
| `google.ts` | botão Google Identity Services (fallback: redirecionamento) |
| `diagnostico.ts` | mede o tempo de abertura do app |

**Contrato de `h()`:** atributos `false/null/undefined` são ignorados, então `cond && h(...)` funciona. `onXxx` vira listener. Filhos aceitam arrays e `false`.

**`pode()`** espelha o `tem_permissao()` do banco: o papel está em `papeis` **ou** alguma função vigente está em `funcoes_permitidas`. Ele só decide a interface. A segurança real fica no banco.

### Casca e roteamento (`src/main.ts`)

- Rotas em um array `{caminho, titulo, aba?, voltar?, publica?, permissao?, render}`. `:param` casa um segmento. **A primeira rota que casar vence**, então as rotas estáticas (`/gc/rede`, `/agenda/novo`, `/trilho/editar`…) precisam vir antes de `/:id`.
- `desenhar()` roda a cada `hashchange` e a cada mudança de sessão. Ordem de checagem: login → boas-vindas → `permissao` (que manda para `#/` sem aviso). Em seguida monta topo e abas e chama `render`.
- 5 abas: Início, Meu GC, Agenda, Crescer, Mais. No computador (≥60rem) aparece uma lateral com itens `.so-lateral`.
- `telaCrescer` fica no próprio `main.ts`.
- Rotas públicas: `/visitante`, `/cultura`, `/configuracoes`, `/instalar`, `/certificado[/:codigo]`.

### Telas gerais (`src/telas/gerais.ts`)

- `telaInicio`: saudação, cartão do devocional, avisos pessoais, Valor da semana, característica da cultura (rodízio semanal por `indiceDaSemana`), culto de domingo e acesso rápido.
- `desenharAvisos` junta 14 fontes em `Promise.all`, cada uma com `.catch(() => null)`. A última é o "perfil X% completo" (`itensDoPerfil` + `temGrupoDaCasa`).
- `telaMais`: menu e seção Gestão, condicionada a `pode()` e às flags.
- `telaConfiguracoes`: letra, tema, push e 15 categorias de notificação mais o horário de silêncio.
- `telaLogin`: no modo demo, mostra o seletor "Entrar como" com um JWT `alg:none`.

### Domínios

| Núcleo | Arquivos | Telas / rotas principais | RPCs-chave |
|---|---|---|---|
| **pessoas** | dados, telas, boas-vindas, perfil, familia, diretorio | `/perfil`, `/perfil/:secao`, `/perfil/familia`, `/boas-vindas`, `/pessoas`, `/gestao/pessoas` | CRUD em `pessoas` sob RLS, `minha_familia`, consentimentos, LGPD (`exportar`, `anonimizar_pessoa`) |
| **grupos** | dados, telas, relatorio | `/gc`, `/gc/:id`, `/gc/rede`, `/gc/sem-gc`, `/ministerios/:id`, relatório semanal | `grupo_detalhe`, pedidos de entrada, `material_da_semana`, relatório do GC (fila offline `enviarFila`) |
| **comunicacao** | avisos, aniversarios, oracao, mural, chat | `/avisos`, `/aniversariantes`, `/oracao`, `/mural`, `/conversas` | `avisos_lista`, `aniversariantes`, `mural_lista`, chat (Realtime + polling) |
| **culto** | telas | `/culto`, `/gestao/ministracoes` | tabela `ministracoes`; caixa de anotação do devocional |
| **cultura** | dados, telas, card, lembretes | `/cultura`, `/cultura/editar`, `/cultura/card/:id` (pública; imagem 1080×1920 em canvas + Web Share), `/gestao/lembretes-cultura` | `cultura_conteudos`, `cultura_da_semana`, `lembretes_cultura`, `salvar_lembretes_cultura`. `indiceDaSemana` (front) e `cultura_da_semana` (SQL) precisam girar igual |
| **agenda** | agenda, inscricoes, relatorio | `/agenda`, `/agenda/:id[/editar|/inscritos|/relatorio|/roteiro]`, `/agenda/fixos`, `/financeiro/pagamentos`, `/cultos/relatorios` | `agenda`, `evento_detalhe`, `inscrever`, `marcar_pagamento`, `relatorio_culto`. **Exporta os utilitários de data no fuso de Caçador** (`hojeLocal`, `diaLocal`, `somarDias`, `quandoEvento`) e `PROPOSITOS` |
| **escalas** | escalas | `/escalas`, `/escalas/:id?mes=`, `/agenda/:id/roteiro`, `/ministerios/:id/manual` | `escala_mes`, `gerar_escala`, `publicar_escala`, trocas, `roteiro`, `salvar_roteiro` |
| **raizes** | telas | `/visitante` (pública), `/cartao-visitante`, `/raizes`, `/raizes/:id` | `registrar_visitante` (anon), `raizes_lista`, `visitante_detalhe`, `definir_responsavel_visitante`, `encaminhar_visitante_gc`. `svgQR` é reutilizado pelo Pix |
| **discipulado** | discipulado | `/discipulado`, `/discipulado/:id`, `/arvore`, `/cuidado`, `/guia` | `meu_discipulado`, `definir_discipulador`, `registrar_encontro_discipulado`, `alertas_discipulado` |
| **painel** | painel | `/painel`, `/gc/:id/painel` | `painel_pastoral`, `painel_mapa` (Leaflet), `painel_propositos`, `painel_gc`, `salvar_metas` |
| **trilho** | trilho | `/trilho`, `/trilho/pessoa/:id`, `/trilho/aprovacoes`, `/trilho/editar` | `meu_trilho`, `informar_requisito`, `confirmar_requisito`, `decidir_aprovacao_trilho`, `fila_trilho`, `salvar_trilho` |
| **cursos** | cursos, questionarios | `/cursos`, `/cursos/turma/:id`, `/cursos/turma/:id/questionarios` (montar), `…/questionario/:q` (responder), `…/respostas/:q` (corrigir), `/certificado/:codigo` (pública) | `cursos_lista`, `turma_detalhe`, `salvar_aula`, `marcar_presenca`, `encerrar_turma`, `verificar_certificado` (anon); questionários: `questionarios_turma`, `questionarios_curso`, `salvar_questionario`, `abrir_questionario`, `enviar_respostas`, `respostas_questionario`, `corrigir_tentativa`, `salvar_nota_minima` |
| **louvor** | louvor, cifra (funções puras: acordes, mudança de tom), repertorio (cópia offline em localStorage `icb.louvor.rep.<evento>`) | `/louvor`, `/louvor/nova`, `/louvor/:id` (cifra, tom, modo palco), `/louvor/:id/editar`, `/louvor/culto/:id`, `/louvor/culto/:id/editar` | `ve_louvor`, `musicas_louvor`, `musica`, `salvar_musica`, `apagar_musica`, `cultos_louvor`, `repertorio`, `salvar_repertorio`, `salvar_anotacao_equipe`, `salvar_nota_pessoal` |
| **kids** | kids (início, sala do dia, configurar), aulas | `/kids`, `/kids/culto/:id` (sala do dia), `/kids/configurar`, `/kids/aulas`, `/kids/aula/nova`, `/kids/aula/:id`, `/kids/aula/:id/editar` | `ve_kids`, `kids_inicio`, `kids_sala`, `kids_entrada`, `kids_desmarcar`, `kids_trocar_sala`, `kids_saida`, `kids_chamar`, `kids_cadastrar_visitante`, `kids_adultos`, `kids_vincular_familia`, `kids_configurar`, `kids_salvar_salas`, `kids_abrir_evento` |
| **devocional** | devocional | `/devocional[/:data]`, `/leitura`, `/anotacoes`, `/gestao/devocional`, `/gestao/leitura` | `devocional_do_dia`, `salvar_reflexao`, `compartilhar_reflexao`, `leitura_hoje`, `marcar_leitura`, `salvar_plano_leitura` |
| **biblia** | biblia (puro), links (DOM) | — | `acharReferencias`, `lerReferencia`, `linkBiblia` (bible.com: NVI 129, NAA 1840), `gerarPlano`; a versão fica em `localStorage['icb-versao-biblia']` |
| **auditoria** | telas | `/gestao/auditoria` | tabela `auditoria` |

**Padrão das telas:** `tela*(alvo, params)` mostra "Carregando…", chama uma RPC que devolve **um JSON pronto e já filtrado** (com flags `posso_*` e `gere`) e monta o DOM com `h()`. Depois de uma ação, chama `recarregar()` (a própria tela de novo). **Cartões:** `cartao*()` retorna `HTMLElement | null`, e `null` significa que o cartão não aparece.

Helpers locais (`rpc<T>`, `executar`, `carregando`, `plural`) aparecem **copiados** em vários núcleos. Uma correção num deles não chega aos outros.

### Banco (`supabase/migrations/`)

| Migração | Conteúdo |
|---|---|
| `…145401_fundacao` | enums `papel_global`, `tipo_grupo`, `proposito`; `pessoas`, `grupos`, `funcoes`, `permissoes`, `configuracoes`, `cultura_conteudos`, `auditoria`; `eu()`, `meu_papel()`, `tem_papel_minimo()`, `tem_funcao()`, `tem_permissao()`; trigger de primeiro login (e-mail ADM vira adm) |
| `…145439_dados_iniciais` / `…145441_endurecer_funcoes` / `…180000_valores_revisados` | carga inicial (igreja, redes, cultura), `search_path` e valores |
| `…200000_fase1a_pessoas` | cadastro, família, responsáveis, saúde (com consentimento e auditoria), LGPD, `modo_sistema()` |
| `…08100000_fase1a_grupos` | GCs, ministérios, `grupo_membros` (um GC por pessoa), funções por grupo, `lidera_grupo`, `gere_grupo` |
| `…08120000_fase1a_relatorios` | material da semana, relatório do GC, presenças, Raízes (`atende_raizes`, `raizes_visitantes`) |
| `…09100000_fase1a_avisos` | **nome enganoso**: push (fila `notificacoes`, `push_config`, `push_*`), ministrações, busca de família |
| `…10100000_fase1b_avisos` | avisos oficiais, `pessoas_do_publico`, preferências e silêncio (`em_silencio`), `categoria_notificacao` |
| `…11…aniversarios_oracao`, `…12…mural`, `…13…chat` | aniversários (cron 08:00), oração, mural (bucket `mural`), chat |
| `…14100000_fase1c_agenda` | `eventos`, `eventos_fixos`, `hoje_local()`, `instante_local()`, cron `gerar-agenda` |
| `…14110000_fase1c_relatorio_culto` / `…15…inscricoes` | relatório do culto e visitantes; inscrições, Pix manual, bucket `comprovantes` |
| `…16100000_fase1c_escalas` | escalas, indisponibilidades, trocas, músicas, roteiro, manual |
| `…17…discipulado`, `…18…raizes_funil`, `…19…trilho`, `…20…cursos`, `…21…devocional` | Fase 2 (ver Guia de navegação) |
| `…22100000_fase2_lembretes_cultura` | config `lembretes_cultura`, cron `lembretes-cultura` (06:00 local) → `agendar_lembretes_cultura`; categoria `cultura` ignora a preferência da pessoa (`publico_da_notificacao` redefinida) |
| `20270101100000_fase5_paineis` | `pessoas.membro_desde` (gatilho), permissão `painel.ver`, configuração `metas`, `salvar_metas()`, `pessoas_ativas(data)` (interna), `painel_pastoral()`, `painel_mapa()`, `painel_propositos(meses)`, `painel_gc(grupo)` |
| `…31110000_adm_inicial_sem_email` | apaga a configuração `adm_inicial_email` em produção (testes e demo usam adm.inicial@icbcacador.com.br) |
| `…31100000_fase5_site_agenda_grupos` | `eventos.no_site`; inscrições pelo site (`inscricoes.origem/contato_*`, responsável opcional), `site_agenda()`, `inscrever_site()`, `limpar_inscricoes_site()` (cron 90 dias), `bairros.lat/lng`, `site_grupos()`, `site_bairros()` |
| `…30100000_fase5_site_facebook` | Facebook da igreja na configuração `site` |
| `…29100000_fase5_site` | configuração pública `site` (endereço, mapa, contatos, história, projetos); `site_publico()` para anon: textos do site, cultura pública (visão, missão, declaração, propósitos, valores), cultos fixos abertos e Pix |
| `…28100000_fase3_kids_aulas` | `kids_aulas` (uma por data; PDF no bucket privado `kids`, até 10 MB); `kids_aulas`, `kids_aula` (pais: só o resumo, se o filho esteve na sala), `salvar_kids_aula`, `apagar_kids_aula`, `kids_aula_semana`, `kids_aprendeu`, `kids_configurar_aviso_pais`, `kids_recepcao_escala`; cron `avisos-kids` (12h): véspera 18h para a equipe escalada (categoria escalas) e dia da aula 17h para os pais (categoria `kids_aulas`, só com `kids.aviso_pais` ligado — começa desligado); função de escala "Recepção Kids" (desligada) |
| `…27100000_fase3_kids` | `kids_salas` (padrão: 1 sala de 1 a 12 anos), `kids_presencas` (código nulo = só presença), `kids_eventos_abertos`; config `kids.checkin` (começa desligado); `kids_inicio`, `kids_sala`, `kids_entrada`, `kids_saida` (código ou liderança com motivo, auditado), `kids_chamar`, `kids_cadastrar_visitante`, `kids_vincular_familia`, `kids_configurar`, `kids_salvar_salas`, `kids_abrir_evento`; categoria de notificação `kids` (a pessoa não desliga) |
| `…26100000_nome_completo` | trigger `pessoas_conferir_nome`: nome e sobrenome sem abreviar quando um usuário altera o nome; `formatar_nome`, `nome_completo_valido` |
| `…25100000_fase3_repertorio` | `repertorios`, `repertorio_musicas`, `musica_notas`; `escala_funcoes.monta_repertorio` (função "Ministro(a) de louvor", sem conflito de momento); `musicas.anotacao_equipe`; `musicas_do_culto`/`musicas_tocadas` (repertório ou, sem ele, roteiro); `roteiro`, `escala_mes`, `conflito_escala`, `musica`, `musicas_louvor`, `salvar_musica`, `apagar_musica` redefinidas |
| `…24100000_fase3_louvor` | `musicas` ganha `cifra`, `bpm`, `marcadores`, `link_cifra`; `ve_louvor`, `musicas_louvor`, `musica`, `apagar_musica`; `salvar_musica` redefinida (edita: liderança do Louvor; quem monta roteiro só cria o básico) |
| `…23100000_fase2_questionarios` | `questionarios`, `questoes`, `tentativas` (só via RPC); `cursos.nota_minima`, `matriculas.nota`; `encerrar_turma`, `concluir_matricula_interno` e `certificado` redefinidas (aprovação = frequência e nota, via `aprovado_no_curso`) |

**Modelo de permissão**

- Papel global: visitante(1) < membro(2) < lider(3) < pastor(4) < adm(5).
- A liderança real vem de `funcoes` (lider, colider, supervisor, anfitriao, lider_treinamento, discipulador, autor_devocional…), com `inicio` e `fim`.
- `tem_permissao(recurso, acao)` olha a tabela `permissoes`, editável pelo ADM.
- Várias regras usam `tem_papel_minimo('pastor')` direto, sem passar por `permissoes`.

**Grupos:** árvore igreja → rede → (supervisão) → grupo_da_casa. Ministérios ficam sob a igreja. O Raízes é um ministério especial, com o id em `configuracoes.raizes_grupo`.

## Fluxos de dados

### Login e sessão

```mermaid
sequenceDiagram
    participant U as Pessoa
    participant A as App (sessao.ts)
    participant G as Google / Supabase Auth
    participant DB as Postgres
    U->>A: Entrar com Google
    A->>G: signInWithOAuth (PKCE) ou ID token (GIS)
    G-->>A: sessão (?code=)
    Note over DB: trigger em auth.users cria a linha em pessoas<br/>(e-mail ADM inicial → papel adm)
    A->>DB: pessoas por auth_user_id (até 4 tentativas)
    A->>DB: permissoes, funcoes, configuracoes + RPCs de flags
    A->>A: precisaBoasVindas()? → #/boas-vindas
    A->>A: desenhar() rota
```

### Uma tela típica

```mermaid
sequenceDiagram
    participant T as tela*(alvo)
    participant DB as RPC security definer
    T->>T: trocar(alvo, "Carregando…")
    T->>DB: supabase.rpc('x', {p_...})
    DB-->>T: JSON filtrado + flags posso_*
    T->>T: monta com h(); pode()/flags escondem botões
    Note over T: ação → rpc → avisar() → recarregar()
```

### Notificação push

```mermaid
sequenceDiagram
    participant Src as Tabela de origem (aviso, evento, escala…)
    participant N as notificacoes
    participant C as pg_cron (1 min)
    participant F as Edge Function push
    participant SW as push-sw.js
    Src->>N: trigger avisar_* (origem, origem_id, agendada_para)
    C->>F: net.http_post + x-segredo (só se houver vencida)
    F->>N: push_reservar (skip locked)
    F->>N: push_destinos (público, preferências, silêncio)
    F->>SW: Web Push cifrado (RFC 8291, VAPID)
    F->>N: push_concluir (remove aparelhos 404/410; silêncio volta +15 min)
    SW->>SW: mostra a notificação; clique → focus + postMessage ou abre url?de=notificacao
```

### Publicação

`git push` na `main` dispara o workflow **Publicar**: `npm test` → `supabase db push --include-all` (**migrações em produção**, se houver o secret `SUPABASE_DB_URL`) → `npm run build` → Pages. **A Edge Function `push` não é implantada pelo CI**; o deploy dela é manual.

## Convenções

- **Idioma:** código, nomes, comentários e mensagens em pt-BR. "Grupos da Casa" (nunca "células"). "Discipulado" (nunca "GDP").
- **SQL:**
  - Funções de negócio são `security definer set search_path = public`.
  - Cada migração termina com `revoke execute … from public, anon` + `grant execute … to authenticated`. Helpers internos e funções de trigger também levam revoke de `authenticated`.
  - Tabelas novas (Fase 1C/2) ficam com RLS ligada, **sem policies** e `revoke all`, ou seja, só RPC.
  - Exceções `anon`: `registrar_visitante` e `verificar_certificado`.
- **`categoria_notificacao(origem)` é redefinida inteira** em toda migração que cria uma origem nova. É preciso copiar todas as anteriores e acrescentar a nova. Ao criar uma categoria, adicione também em `telaConfiguracoes`.
- **Mensagens de erro do banco** (`raise exception`) precisam ter acento pt-BR. Senão o `mensagemDeErro()` as troca por "Algo deu errado". Em permissão, só passam as que começam com Você/Precisa/Ninguém/O vínculo.
- **Datas:**
  - No SQL, use `hoje_local()` e `instante_local(data, 'HH:MM')` (America/Sao_Paulo).
  - No front, use as funções de `agenda/agenda.ts`, ou `toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })`.
- **Versão:** `package.json` + entrada no `CHANGELOG.md` a cada etapa. O app mostra `__VERSAO__` em Mais.
- **Identidade:** `src/config/app.json` (nome, slogan, cores) + variáveis em `app.css`. Fontes: Lora (títulos) e DM Sans.

## Pegadinhas

1. **Ordem das rotas:** rotas com `:param` capturam as estáticas que vierem depois delas.
2. **Fuso horário:**
   - `new Date().toISOString().slice(0,10)` é UTC e erra entre 21h e meia-noite em Caçador. Ainda aparece em `sessao.ts` (funções vigentes), no `max` das datas de `boas-vindas.ts`/`perfil.ts`, e nas próprias `somarDias`/`diaLongo` de `devocional.ts` (que usam o fuso do navegador).
   - Os testes usam o relógio real, em UTC no PGlite.
   - Há offset fixo `-03:00` em `agenda.ts`, `inscricoes.ts` e `cursos.ts`.
3. **Testes dependem da ordem dentro do arquivo:** os `it` acumulam estado. Cada arquivo cria seu próprio banco no `beforeAll` (timeout de 60 s) aplicando todas as migrações. Alguns usam datas fixas (`cursos`: aulas em 01–08/12/2026; `aniversarios-oracao`: `2027-03-10`).
4. **Demo:**
   - `demo/servidor.ts` entende só um subconjunto do PostgREST (sem embed, `or=`, `contains`). Consulta nova com esses recursos quebra o demo com 400.
   - Se `dados.ts` lança erro, o servidor cai. Reinicie com `preview_start icb-demo`.
   - Mudou só a migração? Faça `touch demo/dados.ts` para reaplicar.
5. **Migrações vão para produção no push.** Um erro de SQL bloqueia o deploy do site. Nunca edite uma migração já aplicada: crie outra.
6. **Funções redefinidas em cascata:**
   - `pode_servir`, `motivo_discipular` (Trilho), `estado_requisito`/`meu_trilho`/`trilho_config`/`salvar_trilho` (Cursos), `raizes_lista`/`atualizar_visitante` (funil), `pode_relatar_culto` (escalas).
   - A versão que vale é a **da última migração** que a define.
7. **Triggers com efeitos colaterais:**
   - `update pessoas set papel` dispara o Trilho (aprova a etapa que libera "membro") e o funil do Raízes.
   - Inserir em `discipulados` ou `grupo_membros` reavalia o Trilho e o funil.
   - O funil só avança, nunca recua.
8. **`fila_trilho()` roda `avaliar_trilho` para todas as pessoas** a cada abertura, para o tempo de GC contar.
9. **`estado.pessoa` é mutado direto** por `salvarEu`. Para refletir no menu ou no avatar, use `recarregarPessoa()`.
10. **Push depende de `pg_cron` + `pg_net`** em produção. A função `push` tem `verify_jwt=false`: o POST é protegido só pelo `x-segredo`.
11. **README desatualizado** ("Fase 0", árvore antiga, não cita `npm run demo`). Este mapa e o CHANGELOG são as referências atuais.
12. O e-mail do ADM inicial está numa migração versionada (repositório público). O README avisa.

## Guia de navegação

| Para… | Mexa em |
|---|---|
| **Nova tela** | crie `tela*` no núcleo → registre a rota em `src/main.ts` (estáticas antes de `:param`) → link em `telaMais` (`gerais.ts`) e/ou na lateral do `main.ts` → CSS em `app.css` |
| **Novo cartão no Início** | `cartao*()` no núcleo, retornando `null` quando não houver o que mostrar → `desenharAvisos` ou `telaInicio` em `src/telas/gerais.ts` |
| **Nova regra/RPC** | **nova** migração `supabase/migrations/AAAAMMDDhhmmss_*.sql` (security definer, revoke/grant) → teste em `tests/*.test.ts` (padrão `sistema()`/`como()`/`um()`) → dados em `demo/dados.ts` |
| **Nova categoria de notificação** | redefinir `categoria_notificacao` inteira na migração + trigger `avisar_*` + chave em `telaConfiguracoes` |
| **Permissão nova** | `insert into permissoes` na migração (+ `tem_permissao` no SQL) e `pode()` no front |
| **Mexer em login/sessão** | `base/sessao.ts`, `base/google.ts`, `base/supabase.ts`, `telaLogin` em `gerais.ts`; trigger de primeiro login na `fundacao` |
| **Push** | `base/push.ts` (aparelho), `public/push-sw.js`, `supabase/functions/push/` (deploy manual), funções `push_*` (migrações de avisos) |
| **Identidade visual / ícones** | `src/config/app.json` → `npm run icones`; variáveis em `app.css`; mapa `ICONES` em `base/dom.ts` |
| **Bíblia / leitura** | `nucleos/biblia/biblia.ts` (puro, testado em `tests/biblia.test.ts`), `links.ts`; config `biblia` no banco |
| **Ajustar o modo demo** | `demo/dados.ts` (semente relativa a `current_date`), `demo/servidor.ts` (tradução PostgREST) |
| **Rodar** | `npm run demo` (sem internet), `npm test`, `npm run build` (`tsc --noEmit` + Vite) |
