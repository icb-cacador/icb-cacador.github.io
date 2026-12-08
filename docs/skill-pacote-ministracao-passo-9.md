### 9. Material da semana no app ⏸
Depois do passo 8 (ou se Mateus não quis salvar as imagens), **perguntar com seleção**: "Publicar o estudo dos Grupos da Casa no app?" — opções **Publicar** / **Agora não**. Nunca publicar sem essa resposta. Se for "Agora não", parar aqui.

1. **Pasta do Drive** (continua privada): **"0 Materiais Grupos da Casa"** (id `1imcyTaRGp0iqvE-TOo63b2g_h92aMjfq`; se falhar, `search_files` com `title contains 'Materiais Grupos da Casa' and mimeType = 'application/vnd.google-apps.folder'`). Enviar o PDF direto nessa pasta.
2. **Enviar o PDF do estudo** com `create_file` (`contentMimeType: application/pdf`, `disableConversionToGoogleType: true`, `base64Content` como referência `sha256:<hash>:<caminho absoluto>`). Se já existir um PDF com o mesmo nome na pasta, perguntar se substitui.
3. **Liberar só esse arquivo** com `share_file` (`permissionId: "anyoneWithLink"`, `role: "reader"`). Não mexer no compartilhamento da pasta. Guardar o `shareableLink`.
4. **Gravar no app** (conector Supabase, projeto `jhbcpclyiydxjjarcuzq`, `execute_sql`):
   - `semana` = a segunda-feira **depois** do culto (mensagem de domingo 13/12 → semana de 14/12).
   - `tema` = título da mensagem; `referencia` = texto-base (ex.: `Isaías 51:1–16`); `link` = o `shareableLink`.
   - Antes de gravar, mostrar a Mateus: semana, tema, referência e link, e esperar o "ok".
   ```sql
   insert into public.gc_materiais (semana, tema, referencia, link)
   values ('AAAA-MM-DD', 'Tema', 'Referência', 'https://drive.google.com/...')
   on conflict (semana) do update
     set tema = excluded.tema, referencia = excluded.referencia, link = excluded.link;
   ```
   Se já havia material para essa semana, avisar o que foi substituído.
5. Responder com o link do PDF e "Publicado no app para a semana de DD/MM a DD/MM". O tema aparece já preenchido no relatório dos líderes e no cartão "Estudo desta semana" da página de cada GC.
