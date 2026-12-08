### 9. Publicar no app ⏸
Depois do passo 8, **perguntar com seleção** (pode marcar as duas): "O que publicar no app?" — opções **Estudo dos Grupos da Casa** / **Mensagem de domingo** / **Nada agora**. Nunca publicar sem essa resposta. Antes de gravar, mostrar a Mateus o que vai ser gravado e esperar o "ok".

Os arquivos ficam em pastas **privadas**; só cada arquivo publicado é liberado como "qualquer pessoa com o link pode ver" (`share_file` com `permissionId: "anyoneWithLink"`, `role: "reader"`). Nunca mexer no compartilhamento das pastas. Envio sempre com `create_file` (`disableConversionToGoogleType: true`, `base64Content` como referência `sha256:<hash>:<caminho absoluto>`); se já existir um arquivo com o mesmo nome, perguntar se substitui. Gravar no app com o conector Supabase (projeto `jhbcpclyiydxjjarcuzq`, `execute_sql`).

#### 9a. Estudo dos Grupos da Casa
1. Pasta **"0 Materiais Grupos da Casa"** (id `1imcyTaRGp0iqvE-TOo63b2g_h92aMjfq`; se falhar, `search_files` com `title contains 'Materiais Grupos da Casa' and mimeType = 'application/vnd.google-apps.folder'`): enviar o PDF do estudo (`application/pdf`) direto nela e liberar o link.
2. Semana = a segunda-feira **depois** do culto (mensagem de 13/12 → semana de 14/12).
   ```sql
   insert into public.gc_materiais (semana, tema, referencia, link)
   values ('AAAA-MM-DD', 'Tema', 'Referência', 'https://drive.google.com/...')
   on conflict (semana) do update
     set tema = excluded.tema, referencia = excluded.referencia, link = excluded.link;
   ```
3. O app avisa sozinho (push) líderes, colíderes, supervisores, pastores e ADM — só eles veem o estudo. Se já havia material para essa semana, avisar o que foi substituído.

#### 9b. Mensagem de domingo
1. Na pasta do culto do passo 8 (**"01 Materiais Cultos"** → `dd.mm.aa - Título`), enviar a **Capa 16_9** (`image/png`) e o **Membresia.pdf** (`application/pdf`) e liberar o link dos dois.
2. Perguntar com seleção **quando publicar e notificar**: **Sábado anterior, 18:00 (padrão)** / **Agora** / **Outro horário** (pedir data e hora). Horário de Brasília.
   ```sql
   insert into public.ministracoes (data_culto, titulo, texto_base, serie, capa_url, esboco_url, publicar_em)
   values ('AAAA-MM-DD', 'Título', 'Texto-base', null, 'https://drive.google.com/file/d/<id capa>/view',
           'https://drive.google.com/file/d/<id pdf>/view',
           coalesce(null /* ou 'AAAA-MM-DD HH:MI-03' */, public.publicacao_padrao_ministracao('AAAA-MM-DD')))
   on conflict (data_culto) do update
     set titulo = excluded.titulo, texto_base = excluded.texto_base, serie = excluded.serie,
         capa_url = excluded.capa_url, esboco_url = excluded.esboco_url, publicar_em = excluded.publicar_em;
   ```
   `serie` = nome da série (ou `null` se for avulsa). Para "Agora", usar `now()`.
3. No horário escolhido, a mensagem aparece no Início do app e todos que ativaram as notificações recebem o aviso. Se a notificação já saiu, corrigir o texto não envia de novo.

Responder com os links e: "Estudo publicado para a semana de DD/MM a DD/MM" e/ou "Mensagem agendada para sáb., DD/MM, 18:00".
