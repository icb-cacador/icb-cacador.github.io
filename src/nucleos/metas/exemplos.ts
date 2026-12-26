// Pilares das metas e exemplos prontos para usar e adaptar.
export type Pilar = 'deus' | 'familia' | 'pessoal' | 'ministerio';
export type Medida = 'passos' | 'quantidade' | 'percentual';

export const PILARES: Record<Pilar, { nome: string; icone: string; pergunta: string; dica: string }> = {
  deus: { nome: 'Vida com Deus', icone: 'biblia', pergunta: 'Como quero estar mais perto de Deus no fim do ano?', dica: 'Palavra, oração, jejum, comunhão' },
  familia: { nome: 'Família', icone: 'casa', pergunta: 'Do que a minha família mais precisa de mim?', dica: 'Casamento, filhos, pais, culto no lar' },
  pessoal: { nome: 'Pessoal', icone: 'crescer', pergunta: 'Que hábito ou passo vai me fazer crescer?', dica: 'Saúde, estudo, trabalho, finanças' },
  ministerio: { nome: 'Ministério', icone: 'coracao', pergunta: 'Onde e como posso servir?', dica: 'Descobrir o propósito, servir, discipular' },
};

export interface Exemplo {
  titulo: string; porque: string; versiculo?: string; resultado: string; medida: Medida; alvo?: number; unidade?: string;
  /** mês do prazo (último dia) */
  mes: number; passos: string[];
}

export const EXEMPLOS: Record<Pilar, Exemplo[]> = {
  deus: [
    { titulo: 'Ler a Bíblia inteira com a igreja', porque: 'Quero conhecer a Deus pela Palavra, todos os dias.', versiculo: 'Sl 119:105', resultado: 'Terminar o plano de leitura em dezembro',
      medida: 'passos', mes: 12, passos: ['Participar do plano de leitura no app', 'Escolher um horário fixo', 'Fechar março em dia', 'Fechar junho em dia', 'Fechar setembro em dia', 'Terminar o plano'] },
    { titulo: 'Orar 15 minutos todos os dias', porque: 'Quero uma amizade com Deus, e não só pedidos.', versiculo: 'Mt 6:6', resultado: '6 meses com o hábito firme',
      medida: 'quantidade', alvo: 180, unidade: 'dias', mes: 12, passos: ['Definir o lugar e o horário', 'Fazer uma lista de oração', 'Convidar alguém para orar comigo'] },
  ],
  familia: [
    { titulo: 'Fazer culto no lar toda semana', porque: 'Quero que a nossa casa sirva ao Senhor.', versiculo: 'Js 24:15', resultado: '40 cultos no lar durante o ano',
      medida: 'quantidade', alvo: 40, unidade: 'cultos', mes: 12, passos: ['Combinar o dia com a família', 'Preparar os 4 primeiros', 'Avaliar juntos em junho'] },
    { titulo: 'Ter um tempo só nosso todo mês', porque: 'Quero cuidar de quem eu amo com presença.', versiculo: '1Co 13:4', resultado: '12 passeios ou encontros no ano',
      medida: 'quantidade', alvo: 12, unidade: 'encontros', mes: 12, passos: ['Marcar as datas no calendário', 'Cada um escolhe um programa'] },
  ],
  pessoal: [
    { titulo: 'Caminhar 3 vezes por semana', porque: 'Meu corpo é templo do Espírito Santo.', versiculo: '1Co 6:19', resultado: '70 caminhadas até junho',
      medida: 'quantidade', alvo: 70, unidade: 'caminhadas', mes: 6, passos: ['Fazer um check-up', 'Começar com 20 minutos', 'Chegar a 40 minutos'] },
    { titulo: 'Concluir um curso', porque: 'Quero desenvolver o que Deus me deu.', versiculo: 'Pv 18:15', resultado: 'Certificado em mãos',
      medida: 'passos', mes: 11, passos: ['Escolher o curso', 'Fazer a matrícula', 'Chegar à metade', 'Concluir'] },
    { titulo: 'Montar uma reserva de emergência', porque: 'Quero ter paz e poder ajudar outras pessoas.', versiculo: 'Pv 21:20', resultado: 'Guardar um mês de despesas',
      medida: 'percentual', mes: 12, passos: ['Anotar os gastos por 30 dias', 'Definir quanto guardar por mês', 'Quitar a dívida mais cara'] },
  ],
  ministerio: [
    { titulo: 'Descobrir onde servir e começar', porque: 'Deus me deu dons para servir às pessoas.', versiculo: '1Pe 4:10', resultado: 'Estar servindo em um ministério até maio',
      medida: 'passos', mes: 5, passos: ['Conversar com meu líder ou pastor', 'Conhecer 2 ministérios', 'Servir 1 mês em um deles', 'Assumir um compromisso'] },
    { titulo: 'Caminhar com uma pessoa na fé', porque: 'Alguém caminhou comigo. Quero fazer o mesmo.', versiculo: '2Tm 2:2', resultado: '10 encontros com essa pessoa',
      medida: 'quantidade', alvo: 10, unidade: 'encontros', mes: 11, passos: ['Orar por um nome', 'Fazer o convite', 'Marcar o primeiro encontro'] },
  ],
};
