-- =====================================================================
-- Ajustes de segurança apontados pelo verificador do Supabase.
-- - Funções de gatilho não podem ser chamadas pela API.
-- - tem_funcao (não usada em políticas) fica só para usuários logados.
-- - search_path fixo nas funções utilitárias.
-- As funções usadas nas políticas RLS (eu, meu_papel, tem_papel_minimo,
-- tem_permissao) continuam executáveis: as políticas precisam delas, e elas
-- só revelam informações da própria pessoa logada.
-- =====================================================================
alter function public.tocar_atualizado_em() set search_path = public;
alter function public.nivel_papel(public.papel_global) set search_path = public;

revoke execute on function public.auditar_alteracao() from public, anon, authenticated;
revoke execute on function public.criar_pessoa_ao_cadastrar() from public, anon, authenticated;
revoke execute on function public.proteger_papel() from public, anon, authenticated;
revoke execute on function public.tocar_atualizado_em() from public, anon, authenticated;

revoke execute on function public.tem_funcao(text, uuid) from public, anon;
grant execute on function public.tem_funcao(text, uuid) to authenticated;
