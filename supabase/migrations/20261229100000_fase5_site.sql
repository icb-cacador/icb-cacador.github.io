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
     'whatsapp', '(49) 99196-2700',
     'instagram', 'icb.cacador',
     'youtube', '',
     'historia', 'A Igreja Casa da Bênção nasceu em 9 de junho de 1964, em Belo Horizonte (MG), com o nome de Tabernáculo Evangélico de Jesus. Foi fundada pelos missionários Doriel e Ruth de Oliveira. Os primeiros anos foram de forte perseguição religiosa e política, a ponto de o missionário Doriel chegar a ser preso. Mesmo assim, a igreja cresceu, marcada por milagres e libertações.

Em 1970 a igreja se mudou para Brasília. A primeira sede foi uma pequena igreja de madeira em Taguatinga, e a oração e o evangelismo nas praças da capital fizeram a obra crescer. Na década de 1980 veio o templo de alvenaria e, em 1985, a Catedral da Bênção, com 5.000 lugares, inaugurada com mais de 10.000 pessoas presentes.

Hoje são mais de 2.000 igrejas no Brasil e em vários países, como Estados Unidos, Argentina, Chile, Gana, Costa do Marfim, Japão, Inglaterra e Suíça. A ICB Caçador faz parte dessa família: uma igreja com propósitos, que quer alcançar pessoas para Cristo, conectá-las à família de Deus, ajudá-las a crescer, servir e honrar a Deus com a vida.',
     'projetos', jsonb_build_array(jsonb_build_object('titulo', 'Mesa da Fartura', 'texto', 'Nos primeiros domingos do mês arrecadamos alimentos e roupas, que depois são entregues a famílias que precisam de apoio. Quer ajudar? Traga a sua doação no culto do primeiro domingo do mês.'))),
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
