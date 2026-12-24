// Leitor de referências bíblicas e gerador de planos de leitura.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVROS, acharReferencias, gerarPlano, linkBiblia, lerLeituras, lerReferencia } from '../src/nucleos/biblia/biblia';

const refs = (t: string) => acharReferencias(t).map((x) => x.ref.texto);

const PLANO_2027 = [...readFileSync('supabase/migrations/20270104100000_plano_leitura_2027.sql', 'utf8').matchAll(/^ {4}'([^']+)',?$/gm)].map((m) => m[1]);

describe('Leituras do plano', () => {
  it('lê siglas que parecem palavras, versículos e trechos entre capítulos', () => {
    const links = (t: string) => lerLeituras(t).map((x) => [x.nome, x.ref && linkBiblia(x.ref, 'NVI').split('/').pop()]);
    expect(links('Is 40; Ed 1-2; At 1')).toEqual([['Isaías 40', 'ISA.40.NVI'], ['Esdras 1–2', 'EZR.1.NVI'], ['Atos 1', 'ACT.1.NVI']]);
    expect(links('1 Sm 10-11; Sl 119:1-20; Jo 18:39-19:16')).toEqual([['1 Samuel 10–11', '1SA.10.NVI'], ['Salmo 119:1–20', 'PSA.119.1-20.NVI'], ['João 18:39–19:16', 'JHN.18.NVI']]);
    expect(links('Mt 40; Descanso')).toEqual([['Mt 40', null], ['Descanso', null]]);
  });

  it('o plano de 2027 tem 365 dias, 3 leituras por dia e a Bíblia inteira', () => {
    expect(PLANO_2027).toHaveLength(365);
    const lidos = new Set<string>();
    for (const dia of PLANO_2027) {
      const l = lerLeituras(dia);
      expect(l, dia).toHaveLength(3);
      for (const { ref, texto } of l) {
        expect(ref, texto).not.toBeNull();
        const ate = ref!.cap2 ?? ref!.cap;
        expect(ate, texto).toBeLessThanOrEqual(ref!.livro.caps);
        for (let c = ref!.cap; c <= ate; c++) lidos.add(`${ref!.livro.usfm} ${c}`);
      }
    }
    expect(lidos.size).toBe(LIVROS.reduce((n, l) => n + l.caps, 0));
    expect(lidos.size).toBe(1189);
    expect([PLANO_2027[0], PLANO_2027[364]]).toEqual(['Gn 1-2; Sl 1; Lc 5:27-39', 'Is 66; Ez 48; Lc 5:1-26']);
  });
});

describe('Referências bíblicas', () => {
  it('lê abreviações, nomes, números e intervalos', () => {
    expect(refs('Leia Jo 3.16 e 1 Coríntios 13:4-7, depois Sl 23 e II Tm 3.16.')).toEqual(['Jo 3.16', '1 Coríntios 13:4-7', 'Sl 23', 'II Tm 3.16']);
    expect(refs('1Jo 4.8 · Gênesis 1 · Mt 5-7 · Lc 15.11–32')).toEqual(['1Jo 4.8', 'Gênesis 1', 'Mt 5-7', 'Lc 15.11–32']);
    expect(refs('Joao 3:16 e Cantares 2')).toEqual(['Joao 3:16', 'Cantares 2']);
  });

  it('separa Jó de João', () => {
    const livros = (t: string) => acharReferencias(t).map((x) => x.ref.livro.usfm);
    expect(livros('Jó 1.21, Jó 38, Jo 1.21 e 1 Jo 4.8')).toEqual(['JOB', 'JOB', 'JHN', '1JN']);
    expect(lerLeituras('Jó 1; Jo 1').map((x) => x.nome)).toEqual(['Jó 1', 'João 1']);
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
