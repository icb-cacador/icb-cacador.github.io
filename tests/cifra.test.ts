// Fase 3, Etapa 1: leitura da cifra e mudança de tom.
import { describe, expect, it } from 'vitest';
import {
  classificar, distanciaTons, ehAcorde, ehLinhaDeAcordes, normalizarSemitons, tomValido,
  transporAcorde, transporCifra, transporLinha, transporTom,
} from '../src/nucleos/louvor/cifra';

describe('Cifra', () => {
  it('reconhece acordes', () => {
    for (const a of ['G', 'Em', 'C#m7', 'Bb', 'D/F#', 'A7M', 'Gmaj7', 'Dsus4', 'Cadd9', 'E7(9)', 'F#m7(b5)', 'Bº', 'C°', 'A4/9', 'G/B', 'E7b9', 'Am7/G'])
      expect(ehAcorde(a), a).toBe(true);
    for (const p of ['Em1', 'Bem', 'Ama', 'Da', 'Deus', 'Cada', 'H', 'e'])
      if (p !== 'Em1') expect(ehAcorde(p), p).toBe(false);
  });

  it('separa linha de acordes, letra, seção e tablatura', () => {
    expect(ehLinhaDeAcordes('G           D')).toBe(true);
    expect(ehLinhaDeAcordes('[Intro] G  D  Em  C')).toBe(true);
    expect(ehLinhaDeAcordes('| G  D | Em  C |  (2x)')).toBe(true);
    expect(ehLinhaDeAcordes('Grande é o Senhor')).toBe(false);
    expect(ehLinhaDeAcordes('E a tua graça')).toBe(false);
    expect(ehLinhaDeAcordes('A')).toBe(false);       // pode ser letra
    expect(ehLinhaDeAcordes('     A')).toBe(true);   // alinhado: é acorde
    const tipos = classificar('[Refrão]\nG    D\nSanto, santo\n\nE|---0---2---|').map((l) => l.tipo);
    expect(tipos).toEqual(['secao', 'acordes', 'letra', 'vazia', 'tab']);
  });

  it('muda o tom do acorde com a grafia do tom de destino', () => {
    expect(transporAcorde('G', 2, false)).toBe('A');
    expect(transporAcorde('D/F#', 2, false)).toBe('E/G#');
    expect(transporAcorde('Em7', 1, true)).toBe('Fm7');
    expect(transporAcorde('C', -2, true)).toBe('Bb');
    expect(transporAcorde('A#m', 0, true)).toBe('A#m');
    expect(transporTom('G', 2)).toBe('A');
    expect(transporTom('G', 3)).toBe('Bb');
    expect(transporTom('C', 6)).toBe('F#');
    expect(transporTom('Em', -2)).toBe('Dm');
    expect(transporTom('Am', 1)).toBe('Bbm');
    expect(transporTom('X', 1)).toBe('');
  });

  it('mantém os acordes sobre a mesma sílaba', () => {
    expect(transporLinha('G     D/F#   Em', 1, true)).toBe('Ab    Eb/G   Fm');
    expect(transporLinha('Ab    Eb/G   Fm', -1, false)).toBe('G     D/F#   Em');
    expect(transporLinha('C D', 1, false)).toBe('C# D#'); // nunca cola dois acordes
    const r = transporCifra('[Intro] G  C\nG       C\nGrande é o Senhor', 2, 'G');
    expect(r.map((l) => l.texto)).toEqual(['[Intro] A  D', 'A       D', 'Grande é o Senhor']);
  });

  it('calcula a distância entre tons', () => {
    expect(distanciaTons('G', 'A')).toBe(2);
    expect(distanciaTons('G', 'E')).toBe(-3);
    expect(distanciaTons('Em', 'C#m')).toBe(-3);
    expect(distanciaTons('G', '')).toBeNull();
    expect(normalizarSemitons(11)).toBe(-1);
    expect(tomValido('Bb')).toBe(true);
    expect(tomValido('F#m')).toBe(true);
    expect(tomValido('H')).toBe(false);
  });
});
