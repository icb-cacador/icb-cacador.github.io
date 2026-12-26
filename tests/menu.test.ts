// Menu único (tela "Mais" e barra lateral): grupos certos, sem repetição e só com telas que existem.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const permitido = new Set<string>();
const estado = vi.hoisted(() => ({
  pessoa: { papel: 'visitante' }, minhasFuncoes: [] as string[], atendeRaizes: false, aprovaTrilho: false,
  veRelatoriosCulto: false, veLouvor: false, veKids: false, veEstudoGC: false,
}));
vi.mock('../src/nucleos/base/sessao', () => ({
  estado, pode: (r: string, a: string) => permitido.has(`${r}.${a}`) || permitido.has('*'),
  nivelPapel: (p: string) => ['visitante', 'membro', 'lider', 'pastor', 'adm'].indexOf(p) + 1,
}));
const { gruposDoMenu, itemAtual } = await import('../src/telas/menu');

const tudo = () => {
  permitido.add('*');
  Object.assign(estado, { pessoa: { papel: 'adm' }, atendeRaizes: true, aprovaTrilho: true, veRelatoriosCulto: true, veLouvor: true, veKids: true, veEstudoGC: true });
};
beforeEach(() => {
  permitido.clear();
  Object.assign(estado, { pessoa: { papel: 'visitante' }, minhasFuncoes: [], atendeRaizes: false, aprovaTrilho: false, veRelatoriosCulto: false, veLouvor: false, veKids: false, veEstudoGC: false });
});

describe('Menu', () => {
  it('visitante não vê gestão, conversas nem escalas', () => {
    const g = gruposDoMenu();
    expect(g.map((x) => x.id)).toEqual(['comunidade', 'servir', 'conta']);
    const hrefs = g.flatMap((x) => x.itens.map((i) => i.href));
    expect(hrefs).not.toContain('#/conversas');
    expect(hrefs).not.toContain('#/escalas');
  });
  it('grupo sem nada para a pessoa não aparece', () => {
    estado.pessoa.papel = 'membro';
    permitido.add('devocional.publicar');
    expect(gruposDoMenu().filter((g) => g.gestao).map((g) => [g.id, g.itens.length])).toEqual([['publicar', 1]]);
  });
  it('o ADM vê os 7 grupos, sem item repetido, e toda tela existe', () => {
    tudo();
    const g = gruposDoMenu();
    expect(g).toHaveLength(7);
    const hrefs = g.flatMap((x) => x.itens.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const main = readFileSync(join(import.meta.dirname, '..', 'src', 'main.ts'), 'utf8');
    for (const href of hrefs.filter((x) => x.startsWith('#'))) expect(main).toContain(`caminho: '${href.slice(1)}'`);
  });
  it('marca o item da tela aberta', () => {
    tudo();
    const g = gruposDoMenu();
    expect(itemAtual(g, '/escalas/123')).toBe('#/escalas');
    expect(itemAtual(g, '/gestao/pessoas')).toBe('#/gestao/pessoas');
    expect(itemAtual(g, '/gc/sem-gc')).toBe('#/gc/rede');
    expect(itemAtual(g, '/gc/123')).toBeNull();
    expect(itemAtual(g, '/')).toBeNull();
  });
});
