// Pix estático no padrão BR Code (EMV), gerado no próprio app: sem gateway e sem taxas.
// Manual do BC: https://www.bcb.gov.br/estabilidadefinanceira/pix (Manual de Padrões para Iniciação do Pix)

export interface DadosPix {
  chave: string;
  recebedor: string;
  cidade: string;
  /** Valor em reais (opcional: sem valor, a pessoa digita no banco). */
  valor?: number;
  /** Identificador que aparece no extrato (até 25 letras/números). */
  identificador?: string;
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
const campo = (id: string, valor: string) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

export function crc16(texto: string) {
  let crc = 0xffff;
  for (let i = 0; i < texto.length; i++) {
    crc ^= texto.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Texto do "Pix copia e cola" (o mesmo que vai no QR Code). */
export function codigoPix(d: DadosPix) {
  const nome = semAcento(d.recebedor).replace(/[^\w ]/g, '').trim().slice(0, 25);
  const cidade = semAcento(d.cidade).replace(/[^\w ]/g, '').trim().toUpperCase().slice(0, 15);
  const id = semAcento(d.identificador ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const corpo = [
    campo('00', '01'),
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', d.chave.trim())),
    campo('52', '0000'),
    campo('53', '986'),
    d.valor && d.valor > 0 ? campo('54', d.valor.toFixed(2)) : '',
    campo('58', 'BR'),
    campo('59', nome),
    campo('60', cidade),
    campo('62', campo('05', id)),
    '6304',
  ].join('');
  return corpo + crc16(corpo);
}

export const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
