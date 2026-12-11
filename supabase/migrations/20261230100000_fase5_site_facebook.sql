-- Fase 5 · Etapa 1 (ajuste) — Facebook da igreja no site público
update public.configuracoes
   set valor = valor || jsonb_build_object('facebook', 'icbcacador')
 where chave = 'site' and coalesce(valor ->> 'facebook', '') = '';
