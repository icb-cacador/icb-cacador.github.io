---
last_mapped: 2026-12-26T14:00:44Z
total_files: 170
total_tokens: 606081
---

# Mapa do código — ICB Caçador

> Gerado pelo Cartographer. Último mapeamento: 2026-12-26 (atualizado após a v0.34.0)
> Contagem de tokens aproximada (caracteres ÷ 4), sem imagens e sem `package-lock.json`.

PWA da Igreja Casa da Bênção Caçador. Frontend em Vite + TypeScript **sem framework**, publicado no GitHub Pages em app.icbcacador.com.br, mais um **site público** (`site/`, build próprio) em icbcacador.com.br. Backend em Supabase (Postgres + Auth + Storage + uma Edge Function de push). **Toda a regra de negócio e de permissão mora no banco**. O front só desenha e chama RPCs.

## Visão geral

```mermaid
graph TB
    subgraph Aparelho
        SW[Service worker<br/>Workbox + push-sw.js]
        App[SPA Vite/TS<br/>src/main.ts + nucleos/*]
    end
    subgraph Site[Site público icbcacador.com.br]
        SiteJS[site/*.html + site.ts<br/>vite.site.config.ts]
    end
    subgraph GitHub
        Pages[GitHub Pages<br/>app.icbcacador.com.br]
        SitePages[Repo icb-cacador/site<br/>Publicar o site: 6h diário ou manual]
        CI[Actions: Publicar<br/>testar → migrar → construir → publicar]
        Bkp[Actions: Backup semanal<br/>pg_dump cifrado]
    end
    subgraph Supabase
        Auth[Auth Google PKCE]
        DB[(Postgres<br/>RLS + RPCs security definer)]
        Fila[(notificacoes)]
        Cron[pg_cron + pg_net]
        Push[Edge Function push<br/>Web Push / VAPID]
        Sto[(Storage: mural, comprovantes, kids)]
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
    SitePages --> SiteJS
    SiteJS -->|fetch rpc anon: site_*| DB
    SiteJS -->|links #/visitante, #/agenda/id| App
    Bkp --> DB
```

**Modo demo** (`npm run demo`): o plugin `demo/servidor.ts` sobe um PGlite em memória com **as mesmas migrações** e imita o Supabase em `/demo` (Auth, PostgREST, Storage, push). A RLS real continua valendo.

## Estrutura de pastas

```
icb-cacador/
├── index.html               # casca + tela de abertura estática; carrega src/main.ts
├── vite.config.ts           # app: base (BASE_PATH), PWA/Workbox, __VERSAO__, plugin demo, config vitest
├── vite.site.config.ts      # site público: raiz site/, páginas em `paginas`, plugin site-partes, saída dist-site/, porta 5175
├── package.json             # v0.34.0; scripts dev, demo, build, test, icones, site, build:site
├── CHANGELOG.md             # histórico por fase/etapa (0.1.0 → 0.34.0)
├── README.md                # setup Supabase/Google/GitHub, domínios, demo, site, backup
├── src/
│   ├── main.ts              # roteador (lista de rotas), casca, abas/lateral, telaCrescer, SW
│   ├── config/app.json      # nome, slogan, cores (identidade única)
│   ├── estilos/app.css      # todo o CSS (~1880 linhas), variáveis + tema escuro
│   ├── telas/menu.ts        # Menu único: grupos da tela Mais e da barra lateral
│   ├── telas/gerais.ts      # Login, Início (cartões), Mais, Configurações, Instalar
│   └── nucleos/             # um núcleo por domínio
│       ├── base/            # dom, sessao, supabase, roteador, push, preferencias, pix, google, diagnostico
│       ├── pessoas/         # cadastro, boas-vindas, perfil, família, diretório
│       ├── grupos/          # GCs, ministérios, rede, relatório semanal do GC
│       ├── comunicacao/     # avisos, aniversários, oração, mural, chat
│       ├── culto/           # mensagem de domingo (ministrações) e culto ao vivo no YouTube
│       ├── cultura/         # Nossa Cultura (valores, características)
│       ├── agenda/          # agenda, eventos, cultos fixos, inscrições/Pix, relatório de culto
│       ├── escalas/         # escalas, trocas, roteiro do culto, manual do ministério
│       ├── raizes/          # cartão do visitante, QR, funil do Raízes
│       ├── discipulado/     # discipulado, árvore, cuidado, guia
│       ├── trilho/          # Trilho de crescimento e aprovações
│       ├── cursos/          # cursos, turmas, aulas, chamada, certificado
│       ├── louvor/          # banco de músicas, cifra (tom), modo palco, repertório do culto
│       ├── site/            # configurar.ts: cartão do ADM (em Cadastro e privacidade) que edita a configuração `site`
│       ├── metas/           # metas pessoais do ano (pilares, passos, diário, revisões) e exemplos
│       ├── painel/          # painel pastoral (metas, cuidado, crescimento, mapa, perfil, propósitos, lançamento) e painel do GC
│       ├── kids/            # sala do dia, entrada/saída com código, criança visitante, salas, aulas
│       ├── devocional/      # devocional, plano de leitura, anotações
│       ├── biblia/          # referências bíblicas e planos (puro) + links (DOM)
│       └── auditoria/       # tela de auditoria
├── supabase/
│   ├── migrations/          # 40 migrações SQL — fonte da verdade do sistema
│   ├── functions/push/      # Edge Function Deno: index.ts + webpush.ts (sem libs)
│   └── config.toml          # verify_jwt=false para push
├── tests/                   # vitest + PGlite com as migrações reais (424 testes em 34 arquivos)
├── demo/                    # servidor.ts (API simulada) + dados.ts (semente)
├── scripts/gerar-icones.mjs # ícones/splash a partir do logo (sharp)
├── site/                    # site público: páginas *.html, partes/ (cabeca, cabecalho, rodape), site.ts, site.css
├── public/                  # compartilhado pelos dois builds: ícones, fotos, push-sw.js, privacidade/termos, sitemap.xml, robots.txt
├── docs/                    # este mapa
└── .github/workflows/       # deploy.yml (Publicar), backup.yml
```

## Guia dos módulos

### Base (`src/nucleos/base/`)

| Arquivo | Propósito |
|---|---|
| `dom.ts` | `h()`, `trocar()`, `icone()` (mapa `ICONES`), `avisar()` (toast), `mensagemDeErro()`, `publico()` (BASE_URL), `ativarCaixasQueCrescem()` |
| `sessao.ts` | `estado` global (sessao, pessoa, config, permissoes, minhasFuncoes, flags `atendeRaizes`, `veEstudoGC`, `veRelatoriosCulto`, `aprovaTrilho`, `veLouvor`, `veKids`); `pode(recurso, acao)`; `iniciarSessao`, `recarregarPessoa`, `sair`, `precisaBoasVindas` |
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
- `desenharAvisos` junta 14 fontes em `Promise.all`, quase todas com `.catch(() => null)` (`minha_familia` e `temGrupoDaCasa` não têm). O cartão "perfil X% completo" é calculado depois delas (`itensDoPerfil` + `temGrupoDaCasa`).
- `telaMais`: menu e seção Gestão (15 itens: painel, pessoas, Raízes, Trilho, pagamentos, relatórios de culto, QR do visitante, material, ministrações, devocional, cadastro, cultura, lembretes, auditoria…), condicionada a `pode()` e às flags. Botão "Sair da conta" no fim.
- A **lateral do computador** (`main.ts`, lista `gestao`) é outra lista, menor: item de gestão novo precisa entrar nos dois lugares.
- `telaConfiguracoes`: letra, tema, push, categorias de notificação, horário de silêncio e a seção "Conta" (Sair da conta).
- `telaLogin`: no modo demo, mostra o seletor "Entrar como" com um JWT `alg:none`.

### Domínios

| Núcleo | Arquivos | Telas / rotas principais | RPCs-chave |
|---|---|---|---|
| **pessoas** | dados, telas, boas-vindas, perfil, familia, diretorio, nome (`formatarNome`, `erroNomeCompleto`) | `/perfil`, `/perfil/:secao`, `/perfil/familia`, `/perfil/filho/:id`, `/boas-vindas`, `/pessoas`, `/gestao/pessoas`, `/gestao/cadastro` | CRUD em `pessoas` sob RLS, `minha_familia`, consentimentos, LGPD (`exportar`, `anonimizar_pessoa`) |
| **grupos** | dados, telas, relatorio | `/gc`, `/gc/:id`, `/gc/rede`, `/gc/sem-gc`, `/ministerios/:id`, relatório semanal | `grupo_detalhe`, pedidos de entrada, `material_da_semana`, relatório do GC (fila offline `enviarFila`) |
| **comunicacao** | avisos, aniversarios, oracao, mural, chat | `/avisos`, `/aniversariantes`, `/oracao`, `/mural`, `/conversas` | `avisos_lista`, `aniversariantes`, `mural_lista`, chat (Realtime + polling) |
| **culto** | telas | `/culto`, `/gestao/ministracoes` | tabela `ministracoes` (com `live_url` e `live_inicio`), `ministracoes_gestao`; caixa de anotação do devocional. Culto ao vivo: `estadoLive`, `idYoutube`, vídeo embutido e tela dividida com o esboço (`localStorage['culto.dividido']`); a tela se atualiza a cada 30 s |
| **cultura** | dados, telas, card, lembretes | `/cultura`, `/cultura/editar`, `/cultura/card/:id` (pública; imagem 1080×1920 em canvas + Web Share), `/gestao/lembretes-cultura` | `cultura_conteudos`, `cultura_da_semana`, `lembretes_cultura`, `salvar_lembretes_cultura`. `indiceDaSemana` (front) e `cultura_da_semana` (SQL) precisam girar igual |
| **agenda** | agenda, inscricoes, relatorio | `/agenda`, `/agenda/:id[/editar|/inscritos|/relatorio|/roteiro]`, `/agenda/fixos`, `/financeiro/pagamentos`, `/cultos/relatorios` | `agenda`, `evento_detalhe`, `inscrever`, `marcar_pagamento`, `relatorio_culto`; opção "Mostrar no site" (`eventos.no_site`, só público 'todos') e inscrições `origem='site'` (selo "pelo site", celular e e-mail na lista e no CSV). **Exporta os utilitários de data no fuso de Caçador** (`hojeLocal`, `diaLocal`, `somarDias`, `quandoEvento`) e `PROPOSITOS` |
| **escalas** | escalas | `/escalas`, `/escalas/:id?mes=`, `/agenda/:id/roteiro`, `/ministerios/:id/manual` | `escala_mes`, `gerar_escala`, `publicar_escala`, trocas, `roteiro`, `salvar_roteiro`, `salvar_roteiro_modelo`, `apagar_roteiro_modelo`, `escala_do_culto` (no evento, com atalho para a escala). Só o momento marcado como louvor (`roteiro_itens.louvor`) recebe as músicas |
| **raizes** | telas | `/visitante` (pública), `/cartao-visitante`, `/raizes`, `/raizes/:id` | `registrar_visitante` (anon), `raizes_lista`, `visitante_detalhe`, `definir_responsavel_visitante`, `encaminhar_visitante_gc`. `svgQR` é reutilizado pelo Pix |
| **discipulado** | discipulado | `/discipulado`, `/discipulado/:id`, `/arvore`, `/cuidado`, `/guia` | `meu_discipulado`, `definir_discipulador`, `registrar_encontro_discipulado`, `alertas_discipulado`; mostra as metas compartilhadas (`secaoMetasDiscipulado`, do núcleo metas) |
| **painel** | painel | `/painel` (pastor/ADM, permissão `painel.ver`), `/gc/:id/painel` (liderança, supervisão, pastores) | `painel_pastoral`, `painel_mapa` (Leaflet por import dinâmico), `painel_propositos`, `painel_gc`, `salvar_metas` (metas **da igreja**), `painel_metas` (totais das metas **pessoais**) |
| **aconselhamento** | aconselhamento | `/aconselhamento`, `/aconselhamento/pedir`, `/aconselhamento/alterar/:id`; pastor/ADM: `/aconselhamento/agenda`, `/aconselhamento/horarios` | `aconselhamento`, `horarios_aconselhamento`, `pedir_aconselhamento` (cria e altera), `cancelar_aconselhamento`, `responder_aconselhamento`, `agenda_aconselhamento`, `salvar_agenda_aconselhamento`, `salvar_data_aconselhamento`, `encerrar_aconselhamento` |
| **metas** | metas, exemplos | `/metas`, `/metas/nova/:pilar/:ano`, `/metas/:id`, `/metas/:id/editar`, `/metas/revisao/:ano/:periodo` (privadas; uma meta pode ser compartilhada com o discipulador atual, sem o diário) | `minhas_metas`, `minha_meta`, `salvar_meta`, `marcar_passo_meta`, `registrar_progresso_meta`, `mudar_situacao_meta`, `apagar_meta`, `comentar_meta`, `apagar_comentario_meta`, `compartilhar_meta`, `conversar_meta`, `apagar_conversa_meta`, `metas_do_discipulado`, `minha_revisao_metas`, `salvar_revisao_metas` |
| **site** | configurar | cartão em `/gestao/cadastro` | edita a configuração pública `site` (endereço, mapa, contatos, história, projetos) lida por `site_publico()` |
| **trilho** | trilho | `/trilho`, `/trilho/pessoa/:id`, `/trilho/aprovacoes`, `/trilho/editar` | `meu_trilho`, `informar_requisito`, `confirmar_requisito`, `decidir_aprovacao_trilho`, `fila_trilho`, `salvar_trilho` |
| **cursos** | cursos, questionarios | `/cursos`, `/cursos/turma/:id`, `/cursos/turma/:id/questionarios` (montar), `…/questionario/:q` (responder), `…/respostas/:q` (corrigir), `/certificado/:codigo` (pública) | `cursos_lista`, `turma_detalhe`, `salvar_aula`, `marcar_presenca`, `encerrar_turma`, `verificar_certificado` (anon); questionários: `questionarios_turma`, `questionarios_curso`, `salvar_questionario`, `abrir_questionario`, `enviar_respostas`, `respostas_questionario`, `corrigir_tentativa`, `salvar_nota_minima` |
| **louvor** | louvor, cifra (funções puras: acordes, mudança de tom), repertorio (cópia offline em localStorage `icb.louvor.rep.<evento>`) | `/louvor`, `/louvor/nova`, `/louvor/:id` (cifra, tom, modo palco), `/louvor/:id/editar`, `/louvor/culto/:id`, `/louvor/culto/:id/editar` | `ve_louvor`, `musicas_louvor`, `musica`, `salvar_musica`, `apagar_musica`, `cultos_louvor`, `repertorio`, `salvar_repertorio`, `salvar_anotacao_equipe`, `salvar_nota_pessoal` |
| **kids** | kids (início, sala do dia, configurar), aulas | `/kids`, `/kids/culto/:id` (sala do dia), `/kids/configurar`, `/kids/aulas`, `/kids/aula/nova`, `/kids/aula/:id`, `/kids/aula/:id/editar` | `ve_kids`, `kids_inicio`, `kids_sala`, `kids_entrada`, `kids_desmarcar`, `kids_trocar_sala`, `kids_saida`, `kids_chamar`, `kids_cadastrar_visitante`, `kids_adultos`, `kids_vincular_familia`, `kids_configurar`, `kids_salvar_salas`, `kids_abrir_evento` |
| **devocional** | devocional | `/devocional[/:data]`, `/leitura`, `/anotacoes`, `/gestao/devocional`, `/gestao/leitura` | `devocional_do_dia`, `salvar_reflexao`, `compartilhar_reflexao`, `leitura_hoje`, `marcar_leitura`, `participar_plano_leitura` (liga o lembrete diário), `plano_leitura`, `salvar_plano_leitura`, `encerrar_plano_leitura` |
| **biblia** | biblia (puro), links (DOM) | — | `acharReferencias`, `lerReferencia`, `lerLeituras` (leituras do dia separadas por `;`; "Jó" é o livro de Jó, "Jo" é João), `linkBiblia` (bible.com: NVI 129, NAA 1840), `gerarPlano`; a versão fica em `localStorage['icb-versao-biblia']` |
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
| `…23100000_fase2_questionarios` | `questionarios`, `questoes`, `tentativas` (só via RPC); `cursos.nota_minima`, `matriculas.nota`; `encerrar_turma`, `concluir_matricula_interno` e `certificado` redefinidas (aprovação = frequência e nota, via `aprovado_no_curso`) |
| `…24100000_fase3_louvor` | `musicas` ganha `cifra`, `bpm`, `marcadores`, `link_cifra`; `ve_louvor`, `musicas_louvor`, `musica`, `apagar_musica`; `salvar_musica` redefinida (edita: liderança do Louvor; quem monta roteiro só cria o básico) |
| `…25100000_fase3_repertorio` | `repertorios`, `repertorio_musicas`, `musica_notas`; `escala_funcoes.monta_repertorio` (função "Ministro(a) de louvor", sem conflito de momento); `musicas.anotacao_equipe`; `musicas_do_culto`/`musicas_tocadas` (repertório ou, sem ele, roteiro); `roteiro`, `escala_mes`, `conflito_escala`, `musica`, `musicas_louvor`, `salvar_musica`, `apagar_musica` redefinidas |
| `…26100000_nome_completo` | trigger `pessoas_conferir_nome`: nome e sobrenome sem abreviar quando um usuário altera o nome; `formatar_nome`, `nome_completo_valido` |
| `…27100000_fase3_kids` | `kids_salas` (padrão: 1 sala de 1 a 12 anos), `kids_presencas` (código nulo = só presença), `kids_eventos_abertos`; config `kids.checkin` (começa desligado); `kids_inicio`, `kids_sala`, `kids_entrada`, `kids_saida` (código ou liderança com motivo, auditado), `kids_chamar`, `kids_cadastrar_visitante`, `kids_vincular_familia`, `kids_configurar`, `kids_salvar_salas`, `kids_abrir_evento`; categoria de notificação `kids` (a pessoa não desliga) |
| `…28100000_fase3_kids_aulas` | `kids_aulas` (uma por data; PDF no bucket privado `kids`, até 10 MB); `kids_aulas`, `kids_aula` (pais: só o resumo, se o filho esteve na sala), `salvar_kids_aula`, `apagar_kids_aula`, `kids_aula_semana`, `kids_aprendeu`, `kids_configurar_aviso_pais`, `kids_recepcao_escala`; cron `avisos-kids` (12h): véspera 18h para a equipe escalada (categoria escalas) e dia da aula 17h para os pais (categoria `kids_aulas`, só com `kids.aviso_pais` ligado — começa desligado); função de escala "Recepção Kids" (desligada) |
| `…29100000_fase5_site` | configuração pública `site` (endereço, mapa, contatos, história, projetos); `site_publico()` para anon: textos do site, cultura pública (visão, missão, declaração, propósitos, valores), cultos fixos abertos e Pix |
| `…30100000_fase5_site_facebook` | Facebook da igreja na configuração `site` |
| `…31100000_fase5_site_agenda_grupos` | `eventos.no_site`; inscrições pelo site (`inscricoes.origem/contato_*`, responsável opcional), `site_agenda()`, `inscrever_site()`, `limpar_inscricoes_site()` (cron 90 dias), `bairros.lat/lng`, `site_grupos()`, `site_bairros()` |
| `…31110000_adm_inicial_sem_email` | apaga a configuração `adm_inicial_email` em produção (testes e demo usam adm.inicial@icbcacador.com.br) |
| `20270101100000_fase5_paineis` | `pessoas.membro_desde` (gatilho), permissão `painel.ver`, configuração `metas`, `salvar_metas()`, `pessoas_ativas(data)` (interna), `painel_pastoral()`, `painel_mapa()`, `painel_propositos(meses)`, `painel_gc(grupo)` |
| `20270102100000_culto_ao_vivo` | `ministracoes.live_url`/`live_inicio` (padrão domingo 09:30); gatilho `avisar_ministracao_live` agenda os avisos `culto_live_30` e `culto_live` (categoria `culto`, público todos) só quando há link |
| `20270103100000_roteiro_modelos` | `roteiro_modelos` (nome único sem diferenciar maiúsculas; salvar com o mesmo nome substitui; sem músicas), `roteiro_itens.louvor`; `roteiro`, `salvar_roteiro` e `escala_do_culto` redefinidas |
| `20270104100000_plano_leitura_2027` | só dados: plano da igreja, 365 dias a partir de 01/01/2027. Não faz nada se já houver um plano ativo |
| `20270105100000_plano_leitura_lembrete` | `plano_participantes`, `participar_plano_leitura`; cron `lembrete-leitura` (aviso às 6h, só para quem participa e ainda não leu); `em_silencio_para`; `push_destinos`, `leitura_hoje` e `marcar_leitura` redefinidas |
| `20270106100000_metas` | `metas`, `meta_passos`, `meta_comentarios` (diário); limites: 2 em andamento por pilar, 12 passos, 40 por ano; cron `lembrete-metas`; `meus_dados` redefinida |
| `20270107100000_metas_v2` | `metas.compartilhada_com`, `meta_conversas`, `meta_revisoes` (abrem em 1º de junho e 1º de dezembro), `painel_metas` (só a partir de 5 pessoas); origem `metas_partilha` (categoria `metas`); redefine `minha_meta`, `minhas_metas`, `meta_json`, `agendar_lembrete_metas` e `meus_dados` |
| `20270108100000_lgpd_completa` | `meus_dados` com todos os domínios; `apagar_dados_pessoa` (interna) chamada pelo gatilho `pessoas_dados_anonimizado`, só dentro de `anonimizar_pessoa` (modo sistema); `fotos_da_pessoa`; `ve_foto_mural` redefinida |
| `20270109100000_cursos_filhos` | `cursos.para_filhos`/`idade_minima`/`idade_maxima`, `matriculas.autorizado_por`/`autorizado_em`; `matricular_filho` (só o responsável, com autorização); auxiliares internas `e_meu_filho`, `filho_na_turma`, `destinatarios_matricula` (avisos de menor vão para os responsáveis); aula desses cursos não vira evento da Agenda e o local só sai para famílias matriculadas e equipe; redefine as RPCs de cursos, `remover_filho` e `meus_dados`; `versao_termos` = 2026-12-29 |
| `20270110100000_aconselhamento` | tabelas `aconselhamento_*` (só RPC, fora da auditoria); `aconselhamento_livres` calcula as vagas (24 h a 30 dias, 50 min); cron `limpar-aconselhamento` apaga textos e avisos após 30 dias; `notificacoes_ver` esconde as origens `aconselhamento*`; redefine `categoria_notificacao`, `apagar_dados_pessoa` e `meus_dados`; `versao_termos` = 2026-12-31 |
| `20270112100000_planejamento_eventos` | tabelas `planejamento*` (só RPC), 15 modelos e áreas sem nomes; rascunho até `avisado_em`; `avisar_tarefas_novas` agrupa um aviso por pessoa; `data_base` guarda a data usada nos prazos (se o evento mudar, `ajustar_prazos_planejamento`); cron `avisos-planejamento`; origens `planejamento` e `planejamento_lembrete`; redefine `categoria_notificacao`, `apagar_dados_pessoa` e `meus_dados` |

**Tarefas agendadas (pg_cron, em UTC; Caçador = UTC−3)**

| Tarefa | UTC | Caçador |
|---|---|---|
| `enviar-push` | `* * * * *` | a cada minuto |
| `limpar-inscricoes-site` | `0 6 * * *` | 03:00 |
| `limpar-aconselhamento` | `20 6 * * *` | 03:20 |
| `gerar-agenda` | `0 8 * * *` | 05:00 |
| `lembrete-leitura` | `5 8 * * *` | 05:05 (aviso sai às 06:00) |
| `lembretes-cultura` | `0 9 * * *` | 06:00 |
| `lembrete-metas` | `15 9 1 * *` | dia 1, 06:15 (aviso às 08:00; não roda em janeiro) |
| `aniversarios-do-dia` | `0 11 * * *` | 08:00 |
| `avisos-planejamento` | `0 11 * * *` | 08:00 |
| `avisos-kids` | `0 15 * * *` | 12:00 |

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

**Dois domínios:** o app sai em **app.icbcacador.com.br** (Pages deste repositório; `icb-cacador.github.io` redireciona) e o site público em **icbcacador.com.br**. O site é construído a partir de `site/` deste repositório, mas quem publica é o repositório separado **icb-cacador/site**, com o workflow "Publicar o site" (`publicar.yml`): roda todo dia às 6h, em push nele e sob demanda (`gh workflow run publicar.yml -R icb-cacador/site`). Ele usa as variáveis `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` (chave publicável) do próprio repositório. Mudança só em `site/` precisa do push do app **e** de rodar esse workflow. As migrações vão pelo deploy do app.

## Site público (`site/`)

- **Build próprio:** `vite.site.config.ts` (raiz `site/`, `publicDir` = `public/` do app, saída `dist-site/`, porta 5175, sem PWA). `npm run build:site`. Prévia com dados fictícios: `vite --config vite.site.config.ts --mode demo` (o `npm run site` sem `--mode demo` lê o `.env.local`, que aponta para o banco real).
- **Páginas:** `index`, `quem-somos/`, `agenda/`, `grupos-da-casa/`, `contribua/`, `contato/`, `404`. Cada uma tem `<!-- parte:cabeca -->`, `<!-- parte:cabecalho -->` e `<!-- parte:rodape -->`, trocadas pelo plugin `site-partes` (`transformIndexHtml`, `order: 'pre'`) pelos arquivos de `site/partes/`. Título, descrição, canonical e Open Graph ficam em cada página; JSON-LD `Church` só na inicial.
- **`site.ts`** (um script para todas as páginas): `rpc()` faz POST em `/rest/v1/rpc/<nome>` com a chave anônima (no demo, `${origin}/demo`). Preenche os elementos `data-site="…"` (endereço, contatos, cultos, visão e missão, propósitos, valores, história, projetos, Pix com QR, eventos, mapa dos grupos); blocos `*-bloco` começam `hidden` e só aparecem com dados. Erro do banco só é mostrado quando é `P0001` (mensagem do `raise exception`); se a leitura falha, fica o texto estático do HTML.
- **Formulários** (`abrirFormulario`, `<dialog>`): campo isca `site`, aceite da Política de Privacidade obrigatório. "Quero me inscrever" → `inscrever_site` (nome completo, celular, e-mail, 1 a 10 pessoas; só evento gratuito sem perguntas; um celular por evento; 200 por hora; dados apagados 90 dias depois). "Quero participar" de GC → `registrar_visitante` com `quer_gc`.
- **Mapa dos Grupos da Casa:** Leaflet por import dinâmico, tiles do OpenStreetMap, um círculo por bairro (`bairros.lat/lng`); nunca endereço nem líder.
- **Nova página:** criar `site/<slug>/index.html` com o esqueleto → incluir em `paginas` (`vite.site.config.ts`) → `public/sitemap.xml` → menu em `site/partes/cabecalho.html` → ganchos `data-site` em `site.ts`.
- **Manter em sincronia com o app:** `codigoPix` (importado de `src/nucleos/base/pix`), links para `app.icbcacador.com.br/#/…`, os formatos JSON das RPCs `site_*` (interfaces em `site.ts`), `privacidade.html`/`termos.html` (em `public/`, compartilhados).

## Convenções

- **Idioma:** código, nomes, comentários e mensagens em pt-BR. "Grupos da Casa" (nunca "células"). "Discipulado" (nunca "GDP").
- **SQL:**
  - Funções de negócio são `security definer set search_path = public`.
  - Cada migração termina com `revoke execute … from public, anon` + `grant execute … to authenticated`. Helpers internos e funções de trigger também levam revoke de `authenticated`.
  - Tabelas novas (Fase 1C/2) ficam com RLS ligada, **sem policies** e `revoke all`, ou seja, só RPC.
  - Exceções `anon`: `registrar_visitante`, `verificar_certificado` e as do site (`site_publico`, `site_agenda`, `site_grupos`, `site_bairros`, `inscrever_site`).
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
   - `new Date().toISOString().slice(0,10)` é UTC e erra entre 21h e meia-noite em Caçador. Ainda aparece em `agenda.ts`, `culto/telas.ts`, `grupos/relatorio.ts` e `devocional.ts` (`somarDias`/`diaLongo` usam o fuso do navegador). Há também `hojeCacador` em `base/dom.ts`.
   - Os testes usam o relógio real, em UTC no PGlite.
   - Há offset fixo `-03:00` em `agenda.ts`, `inscricoes.ts` e `cursos.ts`.
3. **Testes dependem da ordem dentro do arquivo:** os `it` acumulam estado. Cada arquivo cria seu próprio banco no `beforeAll` (timeout de 60 s) aplicando todas as migrações. Alguns usam datas fixas (`cursos`: aulas em 01–08/12/2026; `aniversarios-oracao`: `2027-03-10`; `lembretes-cultura` e `devocional`: 2027). `biblia.test.ts` lê o arquivo da migração do plano 2027 por expressão regular e confere os 1189 capítulos.
4. **Demo:**
   - `demo/servidor.ts` entende só um subconjunto do PostgREST (sem embed, `or=`, `contains`). Consulta nova com esses recursos quebra o demo com 400.
   - Se `dados.ts` lança erro, o servidor cai. Reinicie com `preview_start icb-demo`.
   - Mudou só a migração? Faça `touch demo/dados.ts` para reaplicar.
5. **Migrações vão para produção no push.** Um erro de SQL bloqueia o deploy do site. Nunca edite uma migração já aplicada: crie outra.
6. **Funções redefinidas em cascata:**
   - `pode_servir`, `motivo_discipular` (Trilho), `estado_requisito`/`meu_trilho`/`trilho_config`/`salvar_trilho` (Cursos), `raizes_lista`/`atualizar_visitante` (funil), `pode_relatar_culto` (escalas).
   - Também: `push_destinos`, `leitura_hoje`, `marcar_leitura` (lembrete do plano), `roteiro`, `salvar_roteiro`, `escala_do_culto` (modelos), `ministracoes_gestao`, `preparar_ministracao` (ao vivo), `minha_meta`, `agendar_lembrete_metas` (metas v2), `meus_dados`, `ve_foto_mural` (LGPD), `publico_da_notificacao` (Kids).
   - A versão que vale é a **da última migração** que a define. Copie dela, e só a função que vai mudar.
7. **Triggers com efeitos colaterais:**
   - `update pessoas set papel` dispara o Trilho (aprova a etapa que libera "membro") e o funil do Raízes.
   - Inserir em `discipulados` ou `grupo_membros` reavalia o Trilho e o funil.
   - O funil só avança, nunca recua.
8. **`fila_trilho()` roda `avaliar_trilho` para todas as pessoas** a cada abertura, para o tempo de GC contar.
9. **`estado.pessoa` é mutado direto** por `salvarEu`. Para refletir no menu ou no avatar, use `recarregarPessoa()`.
10. **Push depende de `pg_cron` + `pg_net`** em produção. A função `push` tem `verify_jwt=false`: o POST é protegido só pelo `x-segredo`.
11. **README** cobre instalação, domínios, comandos e backup; a versão e o histórico estão no CHANGELOG. Ao mudar comandos ou domínios, atualize os dois e este mapa.
12. **E-mail do ADM inicial:** os arquivos usam o exemplo `adm.inicial@icbcacador.com.br`; a migração `20261231110000_adm_inicial_sem_email` apagou a configuração em produção (o ADM é ADM pelo papel). O e-mail antigo continua no histórico do git. O único e-mail real nos arquivos é o institucional (Pix, site, privacidade), público de propósito. `tests/permissoes.test.ts` garante que `adm_inicial_email` não vaza para o anônimo.
13. **`pessoas.membro_desde` só muda pelo gatilho** `pessoas_membro_desde` (quando o papel sai de visitante). O `demo/dados.ts` desliga o gatilho para espalhar as datas por 12 meses e religa no fim.
14. **Demo não envia nada:** no fim de `demo/dados.ts` um `update notificacoes set status = 'enviada' … origem in (…)` lista as origens. Origem nova precisa entrar nessa lista.
15. **Nome completo obrigatório:** o gatilho `pessoas_conferir_nome` rejeita nome abreviado ou de uma palavra quando um usuário altera o nome. Testes e semente precisam de nome e sobrenome.
16. **Dois builds:** `npm run build` (app, PWA, `dist/`, no CI) e `npm run build:site` (site, `dist-site/`, publicado pelo outro repositório). Leaflet entra nos dois só por import dinâmico.
17. **PWA:** `registerType: 'prompt'`; `privacidade.html` e `termos.html` fora do fallback de navegação; leituras `/rest/` do Supabase em cache `NetworkFirst` (14 dias).

18. **Horário de silêncio:** o padrão é 22h–7h. `em_silencio_para` abre uma exceção só para a origem `leitura`, das 6h às 7h, e só para quem mantém o fim padrão. O devocional, marcado para as 6h, chega às 7h para essas pessoas.
19. **Metas compartilhadas valem só para o discipulador atual:** trocou o discipulador, o novo não vê nada até a pessoa compartilhar de novo. As mensagens ficam presas a `com_id`, e o diário nunca é compartilhado. As chaves dos pilares estão em `exemplos.ts` **e** no SQL (`painel_metas`).
20. **Duas "metas" no código:** `.metas`/`.meta-topo` (CSS), `salvar_metas()` e a configuração `metas` são do painel (metas da igreja). As metas pessoais são o núcleo `metas/` e a tabela `metas`.
21. **Mudar só `data_culto` por SQL** move `live_inicio`, mas não reagenda os avisos ao vivo: o gatilho escuta `live_url`, `live_inicio` e `titulo`. Pela tela funciona, porque ela envia todas as colunas.
22. **Tabela nova com dado de pessoa** precisa entrar em `apagar_dados_pessoa()` e em `meus_dados()`. O teste "Tabelas novas" de `tests/lgpd.test.ts` falha até ela ser avaliada. Na exclusão, o app apaga as fotos do mural **antes** de chamar `anonimizar_pessoa` (o banco não apaga arquivos do Storage).

## Guia de navegação

| Para… | Mexa em |
|---|---|
| **Nova tela** | crie `tela*` no núcleo → registre a rota em `src/main.ts` (estáticas antes de `:param`) → item em `src/telas/menu.ts` (vale para a tela Mais e para a barra lateral) → CSS em `app.css` |
| **Página ou dado no site público** | ver "Site público": `site/<slug>/index.html`, `paginas`, `sitemap.xml`, menu em `partes/cabecalho.html`, `site.ts`; RPC nova com `grant execute … to anon` e teste em `tests/site*.test.ts`; publicar = push do app + `gh workflow run publicar.yml -R icb-cacador/site` |
| **Número novo no painel** | `painel_pastoral()`/`painel_gc()` numa migração nova → `tests/paineis.test.ts` → `src/nucleos/painel/painel.ts` |
| **Novo cartão no Início** | `cartao*()` no núcleo, retornando `null` quando não houver o que mostrar → `desenharParaVoce` (pendências, uma linha) ou `telaInicio` em `src/telas/gerais.ts` |
| **Nova regra/RPC** | **nova** migração `supabase/migrations/AAAAMMDDhhmmss_*.sql` (security definer, revoke/grant) → teste em `tests/*.test.ts` (padrão `sistema()`/`como()`/`um()`) → dados em `demo/dados.ts` |
| **Nova categoria de notificação** | redefinir `categoria_notificacao` inteira na migração + trigger `avisar_*` + chave em `telaConfiguracoes` |
| **Metas pessoais** | `nucleos/metas/metas.ts` (telas), `exemplos.ts` (pilares e exemplos), nova migração para as regras, `tests/metas.test.ts` |
| **Planejamento de eventos** | `nucleos/planejamento/planejamento.ts` (telas), `regras.ts` (modelo sugerido e grupos de prazo, puro), nova migração para as regras, `tests/planejamento.test.ts`. Apagar o evento apaga o planejamento (cascade) |
| **Culto ao vivo** | `nucleos/culto/telas.ts` + gatilhos de `ministracoes`; `tests/avisos.test.ts` |
| **Permissão nova** | `insert into permissoes` na migração (+ `tem_permissao` no SQL) e `pode()` no front |
| **Mexer em login/sessão** | `base/sessao.ts`, `base/google.ts`, `base/supabase.ts`, `telaLogin` em `gerais.ts`; trigger de primeiro login na `fundacao` |
| **Push** | `base/push.ts` (aparelho), `public/push-sw.js`, `supabase/functions/push/` (deploy manual), funções `push_*` (migrações de avisos) |
| **Identidade visual / ícones** | `src/config/app.json` → `npm run icones`; variáveis em `app.css`; mapa `ICONES` em `base/dom.ts` |
| **Bíblia / leitura** | `nucleos/biblia/biblia.ts` (puro, testado em `tests/biblia.test.ts`), `links.ts`; config `biblia` no banco |
| **Ajustar o modo demo** | `demo/dados.ts` (semente relativa a `current_date`), `demo/servidor.ts` (tradução PostgREST) |
| **Rodar** | `npm run demo` (sem internet), `npm test`, `npm run build` (`tsc --noEmit` + Vite) |
