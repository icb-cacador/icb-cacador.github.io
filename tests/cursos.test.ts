// Fase 2, Etapa 4: Cursos (turmas, aulas na Agenda, chamada, frequência, certificado, Trilho).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let louvor = '';
let membresia = '';
let turma = '';
const aulas: string[] = [];

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderLouvor', 'prof', 'ana', 'beto', 'visita', 'outro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id in ($1, $2, $3, $4, $5)`, [p.liderLouvor, p.prof, p.ana, p.beto, p.outro]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  louvor = (await sistema(`select id from grupos where nome = 'Louvor'`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderLouvor, louvor]);
  membresia = (await sistema(`select id from cursos where nome = 'Curso de Membresia'`))[0].id;
}, 60_000);

describe('Cursos', () => {
  it('os cursos do Trilho entram no catálogo ligados aos passos', async () => {
    const l = (await um('ana', 'select cursos_lista() l')).l;
    expect(l.cursos.map((c: any) => c.nome)).toEqual(['Curso CCE', 'Curso CTD', 'Curso de Liderança', 'Curso de Membresia']);
    expect(l.cursos.find((c: any) => c.nome === 'Curso de Membresia').no_trilho).toBe('Etapa 1');
    expect(l.pode_criar).toBe(false);
    expect((await sistema(`select count(*)::int n from trilho_requisitos where tipo = 'curso' and curso_id is null`))[0].n).toBe(0);
  });

  it('líder de ministério cria curso só para o seu ministério; membro não cria', async () => {
    await expect(como('ana', 'select salvar_curso(null, $1)', [JSON.stringify({ nome: 'X' })])).rejects.toThrow(/Só pastores/);
    await expect(como('liderLouvor', 'select salvar_curso(null, $1)', [JSON.stringify({ nome: 'Teoria musical' })])).rejects.toThrow(/ministério que você lidera/);
    const c = (await um('liderLouvor', 'select salvar_curso(null, $1) id', [JSON.stringify({ nome: 'Teoria musical', ministerio_id: louvor, proposito: 'adoracao' })])).id;
    expect(c).toBeTruthy();
    await expect(como('liderLouvor', 'select salvar_turma(null, $1, $2)', [membresia, JSON.stringify({ nome: 'T' })])).rejects.toThrow(/não cuida/);
  });

  it('pastor cria turma com professor; aula presencial entra na Agenda sem avisar a igreja', async () => {
    turma = (await um('pastor', 'select salvar_turma(null, $1, $2) id', [membresia, JSON.stringify({ nome: 'Turma de dezembro', local: 'Salão', professores: [p.prof] })])).id;
    expect((await sistema(`select pessoas from notificacoes where origem = 'curso' and origem_id = $1`, [turma]))[0].pessoas).toEqual([p.prof]);
    await expect(como('ana', 'select salvar_aula(null, $1, $2)', [turma, JSON.stringify({ titulo: 'Aula 1', inicio: '2026-12-01T19:30:00-03:00' })])).rejects.toThrow(/Só quem ensina/);
    for (const [i, d] of ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-08'].entries()) {
      aulas.push((await um('prof', 'select salvar_aula(null, $1, $2) id', [turma, JSON.stringify({ titulo: `Aula ${i + 1}`, inicio: `${d}T19:30:00-03:00` })])).id);
    }
    const [ev] = await sistema('select e.titulo, e.local, e.avisar, e.publico from aulas a join eventos e on e.id = a.evento_id where a.id = $1', [aulas[0]]);
    expect(ev).toMatchObject({ titulo: 'Curso de Membresia · Aula 1', local: 'Salão', avisar: false, publico: 'todos' });
    await expect(como('prof', 'select salvar_aula(null, $1, $2)', [turma, JSON.stringify({ titulo: 'Vídeo', video_url: 'https://vimeo.com/1' })])).rejects.toThrow(/YouTube/);
    aulas.push((await um('prof', 'select salvar_aula(null, $1, $2) id', [turma, JSON.stringify({ titulo: 'Aula online', video_url: 'https://www.youtube.com/watch?v=abc' })])).id);
  });

  it('a pessoa se inscreve (visitante também) e o visitante do Raízes vai para "Curso de Membresia"', async () => {
    await como(null, 'select registrar_visitante($1)', [JSON.stringify({ nome: 'visita', celular: '(49) 98888-7777', aceite: true })]);
    await sistema(`update pessoas set celular = '(49) 98888-7777' where id = $1`, [p.visita]);
    for (const n of ['ana', 'beto', 'visita']) await como(n, 'select inscrever_turma($1)', [turma]);
    await expect(como('ana', 'select inscrever_turma($1)', [turma])).rejects.toThrow(/já está/);
    expect((await sistema(`select etapa from raizes_visitantes where nome = 'visita'`))[0].etapa).toBe('curso_membresia');
    const d = (await um('visita', 'select turma_detalhe($1) d', [turma])).d;
    expect(d.minha.status).toBe('ativa');
    expect(d.alunos).toBeNull(); // aluno não vê a lista da turma
    expect(d.aulas.find((a: any) => a.titulo === 'Aula online').video_url).toMatch(/youtube/);
    const fora = (await um('outro', 'select turma_detalhe($1) d', [turma])).d;
    expect(fora.aulas.find((a: any) => a.titulo === 'Aula online').video_url).toBeNull(); // vídeo só para inscritos
  });

  it('chamada: só o professor marca; aula online o aluno marca "assisti"; frequência', async () => {
    await expect(como('ana', 'select marcar_presenca($1, $2, true)', [aulas[0], p.ana])).rejects.toThrow(/Só quem ensina/);
    for (const a of aulas.slice(0, 4)) await como('prof', 'select marcar_presenca($1, $2, true)', [a, p.ana]);
    await como('prof', 'select marcar_presenca($1, $2, true)', [aulas[0], p.beto]);
    await como('prof', 'select marcar_presenca($1, $2, false)', [aulas[1], p.beto]);
    for (const a of aulas.slice(0, 3)) await como('prof', 'select marcar_presenca($1, $2, true)', [a, p.visita]);
    await como('ana', 'select assisti_aula($1)', [aulas[4]]);
    await como('visita', 'select assisti_aula($1)', [aulas[4]]);
    await expect(como('outro', 'select assisti_aula($1)', [aulas[4]])).rejects.toThrow(/Inscreva-se/);
    const d = (await um('prof', 'select turma_detalhe($1) d', [turma])).d;
    const freq = Object.fromEntries(d.alunos.map((a: any) => [a.nome, a.frequencia]));
    expect(freq).toEqual({ ana: 100, beto: 20, visita: 80 });
  });

  it('encerrar conclui quem atingiu 75%, gera certificado verificável e marca o passo do Trilho', async () => {
    const r = (await um('prof', 'select encerrar_turma($1) r', [turma])).r;
    expect(r).toEqual({ concluiram: 2, nao_concluiram: 1 });
    const [m] = await sistema(`select status, certificado, frequencia from matriculas where pessoa_id = $1`, [p.visita]);
    expect(m).toMatchObject({ status: 'concluida', frequencia: 80 });
    expect(m.certificado).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect((await um('beto', 'select turma_detalhe($1) d', [turma])).d.minha.status).toBe('nao_concluiu');
    const v = (await como(null, 'select verificar_certificado($1) v', [m.certificado.toLowerCase()])).rows[0].v;
    expect(v).toMatchObject({ nome: 'visita', curso: 'Curso de Membresia', frequencia: 80 });
    expect((await como(null, 'select verificar_certificado($1) v', ['XXXXX-XXXXX'])).rows[0].v).toBeNull();
    const t = (await um('visita', 'select meu_trilho() t')).t;
    expect(t.etapas[0].requisitos.find((x: any) => x.nome === 'Curso de Membresia')).toMatchObject({ estado: 'feito', curso_id: membresia });
    expect((await um('visita', 'select certificado($1) c', [turma])).c.nome).toBe('visita');
    await expect(como('ana', 'select certificado($1, $2)', [turma, p.visita])).rejects.toThrow(/Sem permissão/);
    await expect(como('prof', 'select marcar_presenca($1, $2, true)', [aulas[0], p.beto])).rejects.toThrow(/encerrada/);
  });

  it('o professor pode concluir alguém depois (caso especial)', async () => {
    const [m] = await sistema(`select id from matriculas where pessoa_id = $1`, [p.beto]);
    await como('prof', 'select concluir_matricula($1, true)', [m.id]);
    expect((await sistema(`select status, certificado is not null c from matriculas where id = $1`, [m.id]))[0]).toEqual({ status: 'concluida', c: true });
  });

  it('o editor do Trilho guarda o curso ligado ao passo', async () => {
    await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.outro]);
    const cfg = (await um('outro', 'select trilho_config() c')).c;
    expect(cfg.cursos.length).toBeGreaterThanOrEqual(5);
    const passo = cfg.etapas[0].requisitos.find((r: any) => r.tipo === 'curso');
    expect(passo.curso_id).toBe(membresia);
    await como('outro', 'select salvar_trilho($1)', [JSON.stringify(cfg.etapas)]);
    expect((await sistema(`select curso_id from trilho_requisitos where nome = 'Curso de Membresia'`))[0].curso_id).toBe(membresia);
  });

  it('anônimo só consegue verificar certificado', async () => {
    await expect(como(null, 'select cursos_lista()')).rejects.toThrow(/permission denied/);
    await expect(como(null, 'select inscrever_turma($1)', [turma])).rejects.toThrow(/permission denied/);
  });
});
