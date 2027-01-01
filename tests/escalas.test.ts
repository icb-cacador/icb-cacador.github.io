// Fase 1C, Etapa 3: escalas, trocas, roteiro do culto e relatório pelo Boas-vindas.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
const g: Record<string, string> = {};
const f: Record<string, string> = {};
let mes = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderLouvor', 'gabi', 'lari', 'dani', 'beto', 'membro', 'liderRaizes', 'servo', 'outro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  for (const r of await sistema(`select id, nome from grupos where tipo = 'ministerio'`)) g[r.nome] = r.id;
  for (const r of await sistema(`select f.id, f.nome from escala_funcoes f`)) f[r.nome] = r.id;
  const servir = (grupo: string, quem: string, atuacoes: string[]) =>
    sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em, atuacoes) values ($1, $2, 'ativo', current_date, $3)`,
      [g[grupo], p[quem], atuacoes]);
  await servir('Louvor', 'gabi', ['Vocal']);
  await servir('Louvor', 'lari', ['Vocal']);
  await servir('Louvor', 'dani', ['Vocal']);
  await servir('Louvor', 'beto', ['Vocal', 'Bateria']);
  await servir('Raízes', 'servo', ['Recepção']);
  await servir('Raízes', 'outro', ['Recepção']);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider'), ($3, $4, 'lider')`,
    [p.liderLouvor, g['Louvor'], p.liderRaizes, g['Raízes']]);
  mes = (await sistema(`select to_char(date_trunc('month', current_date + 2) + interval '1 month', 'YYYY-MM-DD') m`))[0].m; // + 2: no fim do mês, o lembrete da véspera do dia 1º já teria passado
}, 60_000);

describe('Escalas', () => {
  it('cria os ministérios Adoração e Limpeza com as funções iniciais', () => {
    expect(g['Adoração']).toBeTruthy();
    expect(g['Limpeza']).toBeTruthy();
    for (const n of ['Boas-vindas', 'Som', 'Dízimos e ofertas', 'Ministrar a Palavra', 'Vocal', 'Bateria', 'Limpeza']) expect(f[n]).toBeTruthy();
  });

  it('só a liderança gera; o rascunho fica escondido até publicar', async () => {
    await expect(como('gabi', 'select gerar_escala($1, $2)', [g['Louvor'], mes])).rejects.toThrow(/liderança/);
    // Lari não pode no 1º domingo do mês
    const domingo1 = (await sistema(`select min(d)::date d from generate_series($1::date, $1::date + 6, interval '1 day') d where extract(dow from d) = 0`, [mes]))[0].d;
    await como('lari', `insert into indisponibilidades (de, ate, motivo) values ($1, $1, 'Viagem')`, [domingo1]);
    const n = (await um('liderLouvor', 'select gerar_escala($1, $2) n', [g['Louvor'], mes])).n;
    expect(n).toBeGreaterThan(8);
    const linhas = await sistema(`select s.pessoa_id, s.evento_id, s.data, f.nome, f.momentos from escalas s join escala_funcoes f on f.id = s.funcao_id`);
    // Lari fora do dia em que não pode
    expect(linhas.some((l) => l.pessoa_id === p.lari && String(l.data).slice(0, 10) === new Date(domingo1).toISOString().slice(0, 10))).toBe(false);
    // ninguém em duas funções no mesmo momento do mesmo culto
    const chave = new Set<string>();
    for (const l of linhas) {
      for (const m of l.momentos) {
        const k = `${l.pessoa_id}|${l.evento_id}|${m}`;
        expect(chave.has(k)).toBe(false);
        chave.add(k);
      }
    }
    // a bateria (só o Beto toca) vem antes do vocal: nunca fica vazia
    const bateria = linhas.filter((l) => l.nome === 'Bateria');
    expect(bateria.length).toBeGreaterThan(4);
    expect(bateria.every((l) => l.pessoa_id === p.beto)).toBe(true);
    // rodízio justo entre os vocais
    const vezes = [p.gabi, p.lari, p.dani].map((x) => linhas.filter((l) => l.pessoa_id === x && l.nome === 'Vocal').length);
    expect(Math.max(...vezes) - Math.min(...vezes)).toBeLessThanOrEqual(2);
    // rascunho: quem serve ainda não vê
    expect((await um('gabi', 'select minhas_escalas() m')).m.escalas).toEqual([]);
    const visto = (await um('gabi', 'select escala_mes($1, $2) e', [g['Louvor'], mes])).e;
    expect(visto.gere).toBe(false);
    expect(visto.vagas.every((v: any) => v.pessoas.length === 0)).toBe(true);
    expect(visto.pessoas).toBeNull();
  });

  it('publica: avisa cada pessoa e agenda o lembrete da véspera', async () => {
    const n = (await um('liderLouvor', 'select publicar_escala($1, $2) n', [g['Louvor'], mes])).n;
    expect(n).toBeGreaterThan(8);
    const avisos = await sistema(`select pessoas from notificacoes where origem = 'escala'`);
    expect(avisos.length).toBe(4);
    expect((await sistema(`select count(*)::int n from notificacoes where origem = 'escala_lembrete' and status = 'agendada'`))[0].n).toBe(n);
    const minhas = (await um('gabi', 'select minhas_escalas() m')).m;
    expect(minhas.escalas.length).toBeGreaterThan(0);
    expect(minhas.escalas[0].grupo).toBe('Louvor');
    expect(minhas.ministerios.map((m: any) => m.nome)).toEqual(['Louvor']);
  });

  it('escalar à mão respeita função, indisponibilidade e quem define', async () => {
    const vaga = (await sistema(`select v.* from vagas_escala($1, $2::date, ($2::date + interval '1 month')::date - 1) v
                                   where v.funcao_id = $3 order by v.inicio limit 1`, [g['Louvor'], mes, f['Bateria']]))[0];
    await expect(como('liderLouvor', 'select escalar($1, $2, $3, $4)', [f['Bateria'], vaga.evento_id, vaga.data, p.membro]))
      .rejects.toThrow(/não serve nesta função/);
    // Visitante no ministério ainda não serve
    await sistema(`update pessoas set papel = 'visitante' where id = $1`, [p.beto]);
    await expect(como('liderLouvor', 'select escalar($1, $2, $3, $4)', [f['Bateria'], vaga.evento_id, vaga.data, p.beto]))
      .rejects.toThrow(/precisa ser membro/);
    await sistema(`update pessoas set papel = 'membro' where id = $1`, [p.beto]);
    // Palavra: só pastores
    const culto = (await sistema(`select v.* from vagas_escala($1, $2::date, ($2::date + interval '1 month')::date - 1) v
                                    where v.funcao_id = $3 order by v.inicio limit 1`, [g['Adoração'], mes, f['Ministrar a Palavra']]))[0];
    await expect(como('liderLouvor', 'select escalar($1, $2, $3, $4)', [f['Ministrar a Palavra'], culto.evento_id, culto.data, p.membro]))
      .rejects.toThrow(/não monta/);
    expect((await um('pastor', 'select escalar($1, $2, $3, $4) id', [f['Ministrar a Palavra'], culto.evento_id, culto.data, p.membro])).id).toBeTruthy();
    // o gerar automático não mexe na Palavra
    await um('pastor', 'select gerar_escala($1, $2)', [g['Adoração'], mes]);
    expect((await sistema(`select count(*)::int n from escalas where funcao_id = $1`, [f['Ministrar a Palavra']]))[0].n).toBe(1);
  });

  it('quem não pode avisa a liderança', async () => {
    const minha = (await um('gabi', 'select minhas_escalas() m')).m.escalas[0];
    await um('gabi', 'select responder_escala($1, false, $2)', [minha.id, 'Plantão no trabalho']);
    const aviso = (await sistema(`select titulo, pessoas from notificacoes where origem = 'escala' and origem_id = $1`, [minha.id]))[0];
    expect(aviso.titulo).toMatch(/gabi não pode servir: Vocal/);
    expect(aviso.pessoas).toEqual([p.liderLouvor]);
    expect((await sistema(`select status from notificacoes where origem = 'escala_lembrete' and origem_id = $1`, [minha.id]))[0].status).toBe('cancelada');
    await um('gabi', 'select responder_escala($1, true)', [minha.id]);
    expect((await sistema(`select status from escalas where id = $1`, [minha.id]))[0].status).toBe('confirmado');
  });

  it('troca: colega aceita e o líder aprova', async () => {
    // uma escala da Lari num culto em que a Gabi não está como vocal
    const alvo = (await sistema(`select s.id from escalas s where s.pessoa_id = $1 and s.funcao_id = $3
        and not exists (select 1 from escalas o where o.evento_id = s.evento_id and o.pessoa_id = $2) order by s.data limit 1`,
      [p.lari, p.gabi, f['Vocal']]))[0];
    expect(alvo).toBeTruthy();
    const troca = (await um('lari', 'select pedir_troca($1, $2) id', [alvo.id, 'Aniversário da mãe'])).id;
    const aviso = (await sistema(`select pessoas from notificacoes where origem = 'escala_troca' and origem_id = $1`, [troca]))[0];
    expect(aviso.pessoas).toContain(p.gabi);
    expect(aviso.pessoas).not.toContain(p.membro);
    await expect(como('membro', 'select aceitar_troca($1)', [troca])).rejects.toThrow(/não pode assumir/);
    expect((await um('gabi', 'select minhas_escalas() m')).m.posso_assumir.length).toBeGreaterThan(0);
    await um('gabi', 'select aceitar_troca($1)', [troca]);
    expect((await um('liderLouvor', 'select minhas_escalas() m')).m.aprovar.map((t: any) => t.substituto)).toEqual(['gabi']);
    await expect(como('gabi', 'select decidir_troca($1, true)', [troca])).rejects.toThrow(/Só quem monta/);
    await um('liderLouvor', 'select decidir_troca($1, true)', [troca]);
    const s = (await sistema(`select pessoa_id, status from escalas where id = $1`, [alvo.id]))[0];
    expect(s).toEqual({ pessoa_id: p.gabi, status: 'confirmado' });
    expect((await sistema(`select pessoas from notificacoes where origem = 'escala_lembrete' and origem_id = $1 and status = 'agendada'`, [alvo.id]))[0].pessoas)
      .toEqual([p.gabi]);
  });

  it('roteiro: escalados e liderança veem; a liderança edita, com músicas', async () => {
    const ev = (await sistema(`select s.evento_id from escalas s where s.pessoa_id = $1 and s.publicada and s.status <> 'recusou' order by s.data limit 1`, [p.gabi]))[0].evento_id;
    await expect(como('membro', 'select roteiro($1)', [ev])).rejects.toThrow(/roteiro aparece/);
    const visto = (await um('gabi', 'select roteiro($1) r', [ev])).r;
    expect(visto.posso_editar).toBe(false);
    await expect(como('gabi', 'select salvar_roteiro($1, $2)', [ev, '[]'])).rejects.toThrow(/liderança/);
    const musica = (await um('liderLouvor', `select salvar_musica(null, '{"titulo":"Grande é o Senhor","artista":"Adhemar de Campos","tom":"G"}') id`)).id;
    expect((await um('liderLouvor', `select salvar_musica(null, '{"titulo":"grande é o senhor","artista":"adhemar de campos"}') id`)).id).toBe(musica);
    await um('liderLouvor', 'select salvar_roteiro($1, $2)', [ev, JSON.stringify([
      { titulo: 'Abertura e oração', duracao_min: 5, responsavel_texto: 'Pr. Mateus' },
      { titulo: 'Louvor', duracao_min: 25, funcao_id: f['Vocal'], musicas: [{ musica_id: musica, tom: 'A' }] },
    ])]);
    const r = (await um('gabi', 'select roteiro($1) r', [ev])).r;
    expect(r.itens.map((i: any) => i.titulo)).toEqual(['Abertura e oração', 'Louvor']);
    expect(r.itens[1].responsaveis).toContain('gabi');
    expect(r.itens[1].musicas[0]).toMatchObject({ titulo: 'Grande é o Senhor', tom: 'A' });
    expect(r.escala.find((x: any) => x.funcao === 'Vocal').pessoas.length).toBeGreaterThan(0);
  });

  it('roteiro: só o momento marcado como louvor é o louvor, mesmo ligado ao Ministro(a)', async () => {
    const ev = (await sistema(`select s.evento_id from escalas s where s.pessoa_id = $1 and s.publicada and s.status <> 'recusou' order by s.data limit 1`, [p.gabi]))[0].evento_id;
    await um('liderLouvor', 'select salvar_roteiro($1, $2)', [ev, JSON.stringify([
      { titulo: 'Oração de abertura', funcao_id: f['Vocal'] },
      { titulo: 'Louvor', funcao_id: f['Vocal'] },
      { titulo: 'Adoração', louvor: true },
      { titulo: 'Momento de louvor', louvor: false },
    ])]);
    const r = (await um('gabi', 'select roteiro($1) r', [ev])).r;
    expect(r.itens.map((i: any) => i.louvor)).toEqual([false, true, true, false]);
  });

  it('modelos de roteiro: a liderança salva, sobrescreve pelo nome e apaga', async () => {
    const ev = (await sistema(`select s.evento_id from escalas s where s.pessoa_id = $1 and s.publicada and s.status <> 'recusou' order by s.data limit 1`, [p.gabi]))[0].evento_id;
    const itens = [
      { titulo: 'Abertura', duracao_min: 5, responsavel_texto: 'Pr. Mateus', musicas: [{ musica_id: 'x' }] },
      { titulo: 'Louvor', duracao_min: '25', funcao_id: f['Vocal'] },
      { titulo: '  ' },
    ];
    await expect(como('gabi', 'select salvar_roteiro_modelo($1, $2)', ['Celebração', JSON.stringify(itens)])).rejects.toThrow(/liderança/);
    await expect(como('liderLouvor', 'select salvar_roteiro_modelo($1, $2)', ['', JSON.stringify(itens)])).rejects.toThrow(/nome ao modelo/);
    await expect(como('liderLouvor', 'select salvar_roteiro_modelo($1, $2)', ['Vazio', '[]'])).rejects.toThrow(/pelo menos um/);
    const id = (await um('liderLouvor', 'select salvar_roteiro_modelo($1, $2) id', ['Celebração', JSON.stringify(itens)])).id;
    const mesmo = (await um('pastor', 'select salvar_roteiro_modelo($1, $2) id', [' celebração ', JSON.stringify(itens.slice(0, 1))])).id;
    expect(mesmo).toBe(id);
    await um('pastor', 'select salvar_roteiro_modelo($1, $2)', ['Santa Ceia', JSON.stringify(itens)]);
    const modelos = (await um('liderLouvor', 'select roteiro($1) r', [ev])).r.modelos;
    expect(modelos.map((m: any) => m.nome)).toEqual(['celebração', 'Santa Ceia']);
    expect(modelos[0].itens).toEqual([{ titulo: 'Abertura', duracao_min: 5, funcao_id: null, responsavel_texto: 'Pr. Mateus', observacao: '', louvor: false }]);
    expect(modelos[1].itens[1]).toMatchObject({ titulo: 'Louvor', duracao_min: 25, funcao_id: f['Vocal'], louvor: true });
    expect((await um('gabi', 'select roteiro($1) r', [ev])).r.modelos).toBeNull();
    await expect(como('gabi', 'select apagar_roteiro_modelo($1)', [id])).rejects.toThrow(/liderança/);
    await um('liderLouvor', 'select apagar_roteiro_modelo($1)', [id]);
    expect((await um('liderLouvor', 'select roteiro($1) r', [ev])).r.modelos.map((m: any) => m.nome)).toEqual(['Santa Ceia']);
    await expect(como('liderLouvor', 'select * from roteiro_modelos')).rejects.toThrow(/permission denied/);
  });

  it('escala do culto diz o ministério e quem pode ajustar a escala', async () => {
    const ev = (await sistema(`select s.evento_id from escalas s where s.pessoa_id = $1 and s.publicada and s.status <> 'recusou' order by s.data limit 1`, [p.gabi]))[0].evento_id;
    const esc = async (quem: string) => (await um(quem, 'select escala_do_culto($1) e', [ev])).e as any[];
    const louvor = (await esc('liderLouvor')).find((x) => x.funcao === 'Vocal');
    expect(louvor).toMatchObject({ grupo: 'Louvor', grupo_id: g['Louvor'], gere: true });
    expect((await esc('liderLouvor')).filter((x) => x.grupo !== 'Louvor').every((x) => x.gere === false)).toBe(true);
    expect((await esc('gabi')).every((x) => x.gere === false)).toBe(true);
    expect((await esc('pastor')).every((x) => x.gere === true)).toBe(true);
  });

  it('relatório do culto: preenche quem está escalado no Boas-vindas', async () => {
    const passado = async () => (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim, avisar)
      values ('Culto', 'culto', 'adoracao', now() - interval '1 day', now() - interval '22 hours', false) returning id`))[0].id;
    const comEscala = await passado();
    const semEscala = await passado();
    await sistema(`insert into escalas (funcao_id, evento_id, data, pessoa_id, publicada, status) values ($1, $2, current_date - 1, $3, true, 'confirmado')`,
      [f['Boas-vindas'], comEscala, p.servo]);
    const pode = async (quem: string, ev: string) => (await um(quem, 'select pode_relatar_culto($1) ok', [ev])).ok;
    expect(await pode('servo', comEscala)).toBe(true);
    expect(await pode('outro', comEscala)).toBe(false);
    expect(await pode('liderRaizes', comEscala)).toBe(true);
    expect(await pode('outro', semEscala)).toBe(true); // sem escala, vale quem serve no Raízes
  });

  it('nada de leitura ou escrita direta', async () => {
    await expect(como('gabi', 'select * from escalas')).rejects.toThrow(/permission denied/);
    await expect(como('liderLouvor', `insert into musicas (titulo) values ('x')`)).rejects.toThrow(/permission denied/);
    await expect(como('lari', 'select * from indisponibilidades')).resolves.toBeTruthy();
    expect((await como('gabi', 'select * from indisponibilidades')).rows).toEqual([]);
  });
});
