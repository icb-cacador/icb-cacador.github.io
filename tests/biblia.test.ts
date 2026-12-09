// Leitor de referências bíblicas e gerador de planos de leitura.
import { describe, expect, it } from 'vitest';
import { acharReferencias, gerarPlano, linkBiblia, lerReferencia } from '../src/nucleos/biblia/biblia';

const refs = (t: string) => acharReferencias(t).map((x) => x.ref.texto);

describe('Referências bíblicas', () => {
  it('lê abreviações, nomes, números e intervalos', () => {
    expect(refs('Leia Jo 3.16 e 1 Coríntios 13:4-7, depois Sl 23 e II Tm 3.16.')).toEqual(['Jo 3.16', '1 Coríntios 13:4-7', 'Sl 23', 'II Tm 3.16']);
    expect(refs('1Jo 4.8 · Gênesis 1 · Mt 5-7 · Lc 15.11–32')).toEqual(['1Jo 4.8', 'Gênesis 1', 'Mt 5-7', 'Lc 15.11–32']);
    expect(refs('Joao 3:16 e Cantares 2')).toEqual(['Joao 3:16', 'Cantares 2']);
  });

  it('não confunde palavras comuns com livros', () => {
    expect(refs('Os 5 propósitos, Na 1ª semana, Is 2 pessoas, Jo 99, Mateus 40')).toEqual([]);
    expect(refs('Os 6.6 e Is 53.5')).toEqual(['Os 6.6', 'Is 53.5']);
    expect(refs('Samuel 3 e Coríntios 13')).toEqual([]);
  });

  it('monta o link do bible.com (NVI 129, NAA 1840)', () => {
    expect(linkBiblia(lerReferencia('Jo 3.16-18')!, 'NVI')).toBe('https://www.bible.com/bible/129/JHN.3.16-18.NVI');
    expect(linkBiblia(lerReferencia('1 Coríntios 13')!, 'NAA')).toBe('https://www.bible.com/bible/1840/1CO.13.NAA');
  });

  it('gera planos com todos os capítulos', () => {
    const nt = gerarPlano('nt');
    expect(nt).toHaveLength(365);
    expect(nt[0]).toBe('Mt 1');
    expect(nt.slice(0, 7)).toEqual(['Mt 1', 'Mt 2', 'Mt 3', 'Mt 4', 'Mt 5', 'Dia livre: coloque a leitura em dia', 'Dia livre: coloque a leitura em dia']);
    expect(nt.filter((d) => d.startsWith('Dia livre'))).toHaveLength(105);
    expect(nt.at(-1)).toMatch(/Ap \d+-22|Ap 22/);
    const ev = gerarPlano('evangelhos');
    expect(ev).toHaveLength(90);
    expect(ev.join(' ')).toContain('Jo 21');
    expect(gerarPlano('biblia')[0]).toMatch(/^Gn 1-/);
  });
});
