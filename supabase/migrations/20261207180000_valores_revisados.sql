-- Textos dos 13 valores ALICERCE FORTE revisados: mais curtos, acolhedores e no contexto do app.
-- O sentido segue o manual ICB-001; Pastor/ADM podem ajustar depois em "Editar Nossa Cultura".
update public.cultura_conteudos c
set texto = v.texto
from (values
  ('Acolhimento', $$Acolher é se aproximar. Somos todos diferentes, e cada pessoa é importante e amada por Deus, que nos criou com propósito. Aqui, todos têm lugar.$$),
  ('Louvor e Diversão', $$Louvar a Deus enche o ambiente de alegria e paz. Gostamos de estar juntos e de nos divertir: com Jesus, a alegria faz parte dos nossos encontros.$$),
  ('Intimidade', $$Intimidade é passar tempo juntos e se conhecer de verdade. Queremos ser uma família em Cristo em que todos podem contar uns com os outros.$$),
  ('Crescimento', $$Desejamos que cada vez mais pessoas conheçam o amor de Deus. Uma igreja saudável cresce em número e em maturidade, porque se importa com as pessoas.$$),
  ('Encorajamento', $$Quando alguém está desanimado ou pensando em desistir, vamos ao seu encontro. Em nossa família, uns animam os outros, levantam quem caiu e fortalecem quem está cansado.$$),
  ('Relacionamento', $$Ninguém foi feito para caminhar sozinho. Queremos que todos se sintam à vontade para compartilhar a vida, conhecer a família em Cristo e incluir quem está chegando. Que tal marcar um café esta semana?$$),
  ('Compreensão', $$Deus nos deu dois ouvidos e uma boca. Estamos sempre dispostos a ouvir e a compreender: nenhuma pergunta, medo ou dúvida é pequena demais.$$),
  ('Evangelização', $$Muitas pessoas na nossa cidade ainda não conhecem o amor de Jesus. Cada um de nós está aqui porque alguém se importou. Somos uma igreja que vai ao encontro das pessoas.$$),
  ('Fidelidade', $$Valorizamos a verdade, a transparência e o compromisso com Deus, com a sua Palavra e uns com os outros. Cultivamos conversas que edificam e cuidamos para que ninguém seja exposto ou excluído.$$),
  ('Orientação', $$Queremos ajudar cada pessoa a se aproximar de Deus e a viver tudo o que Ele preparou. Mais do que ajudar num momento, caminhamos junto, cuidando do corpo, das emoções e do espírito.$$),
  ('Receptividade', $$Ser bem recebido marca o coração. Por isso, recebemos cada pessoa com o mesmo carinho com que Jesus nos recebe.$$),
  ('Testemunho', $$Nosso jeito de viver mostra o que Deus fez em nós. Queremos deixar por onde passamos a marca de Jesus: respeito, gentileza e amor em tudo o que fazemos.$$),
  ('Espiritualidade', $$Na vida com Deus encontramos força, sabedoria e direção. O Espírito Santo é nosso amigo, consolador e guia; é com Ele que vivemos todos esses valores. Cultive essa amizade todos os dias.$$)
) as v(titulo, texto)
where c.tipo = 'valor' and c.titulo = v.titulo;
