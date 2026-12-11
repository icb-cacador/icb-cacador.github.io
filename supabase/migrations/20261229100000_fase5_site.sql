-- =====================================================================
-- Fase 5 · Etapa 1 — Site público (icbcacador.com.br)
-- O site lê tudo de uma única função pública, sem login: textos do site
-- (editáveis pelo ADM), cultura marcada como pública, horários dos cultos
-- fixos abertos a todos e o Pix da igreja. Nada de dado pessoal.
-- =====================================================================

insert into public.configuracoes (chave, valor, descricao, publico) values
  ('site', jsonb_build_object(
     'endereco', 'Rua Coronel Vidal Ramos, 386 · Centro · Caçador – SC',
     'mapa', 'https://www.google.com/maps/search/?api=1&query=Rua+Coronel+Vidal+Ramos+386+Cacador+SC',
     'email', 'contato.icbcacador@gmail.com',
     'whatsapp', '',
     'instagram', '',
     'youtube', '',
     'historia', '',
     'projetos', '[]'::jsonb),
   'Textos e contatos do site público (icbcacador.com.br)', true)
on conflict (chave) do nothing;

create or replace function public.site_publico()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'igreja', coalesce((select valor from public.configuracoes where chave = 'site'), '{}'),
    'cultura', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'titulo', c.titulo, 'subtitulo', c.subtitulo,
                   'texto', c.texto, 'referencia', c.referencia) order by c.tipo, c.ordem)
               from public.cultura_conteudos c
              where c.ativo and c.publico and c.tipo in ('visao', 'missao', 'declaracao', 'proposito', 'valor')), '[]'),
    'cultos', coalesce((select jsonb_agg(jsonb_build_object('titulo', f.titulo, 'descricao', f.descricao, 'dia_semana', f.dia_semana,
                   'horario', to_char(f.horario, 'HH24:MI'), 'regra', f.regra, 'local', f.local)
                   order by f.dia_semana, f.horario, f.regra)
               from public.eventos_fixos f where f.ativo and f.publico = 'todos'), '[]'),
    'pix', (select jsonb_build_object('chave', valor ->> 'chave', 'recebedor', valor ->> 'recebedor', 'cidade', valor ->> 'cidade')
              from public.configuracoes where chave = 'pix'))
$$;

revoke execute on function public.site_publico() from public;
grant execute on function public.site_publico() to anon, authenticated;
