// @vitest-environment jsdom
// Testes de unidade do front-end (sem banco).
import { describe, expect, it } from 'vitest';
import { caminhoAtual, encontrarRota, type Rota } from '../src/nucleos/base/roteador';
import { indiceDaSemana } from '../src/nucleos/cultura/dados';
import { camposAlterados } from '../src/nucleos/auditoria/telas';
import { h, mensagemDeErro, trocar } from '../src/nucleos/base/dom';

describe('Roteador', () => {
  const r = (caminho: string): Rota => ({ caminho, titulo: caminho, render: () => {} });
  const rotas = [r('/'), r('/cultura'), r('/cultura/editar'), r('/pessoas/:id')];

  it('lê o caminho do hash', () => {
    expect(caminhoAtual('#/cultura')).toBe('/cultura');
    expect(caminhoAtual('')).toBe('/');
    expect(caminhoAtual('#conteudo')).toBe('/');
    expect(caminhoAtual('#/mais?x=1')).toBe('/mais');
  });
  it('encontra rotas fixas e com parâmetro', () => {
    expect(encontrarRota(rotas, '/')?.rota.caminho).toBe('/');
    expect(encontrarRota(rotas, '/cultura/editar')?.rota.caminho).toBe('/cultura/editar');
    expect(encontrarRota(rotas, '/pessoas/abc%20d')?.params).toEqual({ id: 'abc d' });
    expect(encontrarRota(rotas, '/nao-existe')).toBeNull();
  });
});

describe('Valor da semana (rodízio)', () => {
  const ref = new Date('2026-01-04T00:00:00'); // domingo
  it('começa no primeiro item no domingo de referência', () => {
    expect(indiceDaSemana(13, new Date('2026-01-04T10:00:00'), ref)).toBe(0);
    expect(indiceDaSemana(13, new Date('2026-01-10T23:00:00'), ref)).toBe(0); // sábado da mesma semana
  });
  it('avança um item por semana e volta ao início depois do 13º', () => {
    expect(indiceDaSemana(13, new Date('2026-01-11T08:00:00'), ref)).toBe(1);
    expect(indiceDaSemana(13, new Date('2026-04-05T08:00:00'), ref)).toBe(0); // 13 semanas depois
  });
  it('funciona para datas antes da referência e listas vazias', () => {
    expect(indiceDaSemana(13, new Date('2025-12-28T08:00:00'), ref)).toBe(12);
    expect(indiceDaSemana(0)).toBe(-1);
  });
});

describe('Auditoria', () => {
  it('mostra só os campos que mudaram', () => {
    expect(camposAlterados({ papel: 'visitante', nome: 'A', atualizado_em: 1 }, { papel: 'membro', nome: 'A', atualizado_em: 2 }))
      .toEqual([{ campo: 'papel', de: 'visitante', para: 'membro' }]);
    expect(camposAlterados(null, { a: 1 })).toEqual([]);
  });
});

describe('Montagem de telas', () => {
  it('não escreve "false"/"null" na tela e não interpreta HTML', () => {
    const el = h('div', null, false, null, '<b>oi</b>', [h('span', null, 'x')]);
    expect(el.textContent).toBe('<b>oi</b>x');
    expect(el.querySelector('b')).toBeNull();
    trocar(el, false, 'novo');
    expect(el.textContent).toBe('novo');
  });
  it('erros aparecem em linguagem simples', () => {
    expect(mensagemDeErro(new Error('Failed to fetch'))).toMatch(/internet/);
    expect(mensagemDeErro({ message: 'new row violates row-level security policy' })).toMatch(/permissão/);
    expect(mensagemDeErro({ message: 'Você não pode alterar o seu próprio papel.' })).toBe('Você não pode alterar o seu próprio papel.');
    expect(mensagemDeErro(new Error('weird internal'))).toBe('Algo deu errado. Tente de novo.');
  });
});

describe('Pix (BR Code)', () => {
  it('reproduz o exemplo do manual do Banco Central', async () => {
    const { codigoPix } = await import('../src/nucleos/base/pix');
    expect(codigoPix({ chave: '123e4567-e12b-12d1-a456-426655440000', recebedor: 'Fulano de Tal', cidade: 'BRASILIA' }))
      .toBe('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
  });
  it('limita nome a 25, tira acentos e põe o valor', async () => {
    const { codigoPix, crc16 } = await import('../src/nucleos/base/pix');
    const c = codigoPix({ chave: 'contato.icbcacador@gmail.com', recebedor: 'Associação Evangélica Casa da Bênção', cidade: 'Caçador',
      valor: 720, identificador: 'INSC-ab12 cd34' });
    expect(c).toContain('5925Associacao Evangelica Cas');
    expect(c).toContain('6007CACADOR');
    expect(c).toContain('5406720.00');
    expect(c).toContain('62160512INSCab12cd34');
    expect(c.slice(-4)).toBe(crc16(c.slice(0, -4)));
  });
});
