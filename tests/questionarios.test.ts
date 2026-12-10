// Fase 2, Etapa 7: Questionários, notas e boletim dos Cursos.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let curso = '';
let turma = '';
let q1 = '';   // só múltipla escolha, desde o início
let q2 = '';   // com aberta, abre depois da 2ª aula
const aulas: string[] = [];
let questoes1: any[] = [];

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];
const j = (x: unknown) => JSON.stringify(x);
const enviar = (quem: string, q: string, resp: object) =>
  como(quem, 'select enviar_respostas($1, $2, $3) r', [q, turma, j(resp)]).then((r) => r.rows[0].r);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'prof', 'ana', 'beto', 'caio', 'outro'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id in ($1, $2, $3, $4, $5)`, [p.prof, p.ana, p.beto, p.caio, p.outro]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  curso = (await um('pastor', 'select salvar_curso(null, $1) id', [j({ nome: 'Curso de Teste', frequencia_minima: 50 })])).id;
  turma = (await um('pastor', 'select salvar_turma(null, $1, $2) id', [curso, j({ nome: 'Turma A', professores: [p.prof] })])).id;
  // Duas aulas já aconteceram; a terceira é no futuro
  for (const [i, quando] of [`now() - interval '10 days'`, `now() - interval '3 days'`, `now() + interval '7 days'`].entries()) {
    const inicio = (await sistema(`select to_char(${quando}, 'YYYY-MM-DD"T"HH24:MI:SSOF') i`))[0].i;
    aulas.push((await um('prof', 'select salvar_aula(null, $1, $2) id', [turma, j({ titulo: `Aula ${i + 1}`, inicio })])).id);
  }
  for (const n of ['ana', 'beto', 'caio']) await como(n, 'select inscrever_turma($1)', [turma]);
}, 60_000);

describe('Questionários dos Cursos', () => {
  it('professor ou quem cuida do curso monta; aluno não', async () => {
    const dados = {
      titulo: 'Revisão 1', instrucoes: 'Marque a alternativa certa.',
      questoes: [
        { tipo: 'escolha', enunciado: 'Quem é o caminho?', opcoes: ['Moisés', 'Jesus', 'Davi'], correta: 1, pontos: 2 },
        { tipo: 'escolha', enunciado: 'A Bíblia tem quantos livros?', opcoes: ['66', '73'], correta: 0 },
        { tipo: 'escolha', enunciado: 'Jo 3.16 fala do amor de Deus.', opcoes: ['Verdadeiro', 'Falso'], correta: 0, pontos: 1 },
      ],
    };
    await expect(como('ana', 'select salvar_questionario(null, $1, $2)', [curso, j(dados)])).rejects.toThrow(/Só quem ensina ou cuida/);
    await expect(como('prof', 'select salvar_questionario(null, $1, $2)', [curso, j({ ...dados, questoes: [{ tipo: 'escolha', enunciado: 'X', opcoes: ['a', 'b'] }] })]))
      .rejects.toThrow(/Marque a opção certa da pergunta 1/);
    await expect(como('prof', 'select salvar_questionario(null, $1, $2)', [curso, j({ ...dados, questoes: [{ tipo: 'escolha', enunciado: 'X', opcoes: ['a', ' '], correta: 0 }] })]))
      .rejects.toThrow(/pelo menos 2 opções/);
    q1 = (await um('prof', 'select salvar_questionario(null, $1, $2) id', [curso, j(dados)])).id;
    q2 = (await um('pastor', 'select salvar_questionario(null, $1, $2) id', [curso, j({
      titulo: 'Prova final', apos_aula: 2,
      questoes: [
        { tipo: 'escolha', enunciado: 'Os propósitos são cinco.', opcoes: ['Verdadeiro', 'Falso'], correta: 0, pontos: 2 },
        { tipo: 'aberta', enunciado: 'O que você aprendeu sobre comunhão?', pontos: 3 },
      ],
    })])).id;
    const ed = (await um('prof', 'select questionarios_curso($1) r', [curso])).r;
    expect(ed.questionarios.map((q: any) => q.titulo)).toEqual(['Revisão 1', 'Prova final']);
    expect(ed.questionarios[0].questoes[0]).toMatchObject({ tipo: 'escolha', correta: 1, pontos: 2 });
    await expect(como('ana', 'select questionarios_curso($1)', [curso])).rejects.toThrow(/Só quem ensina/);
    await expect(como('ana', 'select * from questoes')).rejects.toThrow(/permission denied/);
  });

  it('o aluno não vê o gabarito; o questionário só abre depois da aula marcada', async () => {
    const a = (await um('ana', 'select abrir_questionario($1, $2) r', [q1, turma])).r;
    expect(a.pode_responder).toBe(true);
    expect(a.restam).toBe(3);
    expect(a.questoes.every((x: any) => x.correta === null)).toBe(true);
    questoes1 = a.questoes;
    await expect(como('outro', 'select abrir_questionario($1, $2)', [q1, turma])).rejects.toThrow(/Só quem está na turma/);

    // A prova final abre depois da 2ª aula (que já aconteceu); com apos_aula 3, ainda não
    expect((await um('ana', 'select abrir_questionario($1, $2) r', [q2, turma])).r.titulo).toBe('Prova final');
    await como('prof', 'select salvar_questionario($1, null, $2)', [q2, j({ titulo: 'Prova final', apos_aula: 3 })]);
    await expect(como('ana', 'select abrir_questionario($1, $2)', [q2, turma])).rejects.toThrow(/ainda não abriu/);
    const lista = (await um('ana', 'select questionarios_turma($1) r', [turma])).r;
    expect(lista.questionarios.map((q: any) => [q.titulo, q.aberto])).toEqual([['Revisão 1', true], ['Prova final', false]]);
    await como('prof', 'select salvar_questionario($1, null, $2)', [q2, j({ titulo: 'Prova final', apos_aula: 2 })]);
  });

  it('múltipla escolha é corrigida na hora; até 3 tentativas e vale a maior', async () => {
    const [x1, x2, x3] = questoes1.map((q) => q.id);
    await expect(enviar('ana', q1, { [x1]: 1 })).rejects.toThrow(/Responda todas/);
    // 1ª: acerta só a de 2 pontos → 2/4 = 50
    expect(await enviar('ana', q1, { [x1]: 1, [x2]: 1, [x3]: 1 })).toMatchObject({ numero: 1, nota: 50, aguardando: false });
    const depois = (await um('ana', 'select abrir_questionario($1, $2) r', [q1, turma])).r;
    expect(depois.tentativas[0].resultado).toEqual({ [x1]: true, [x2]: false, [x3]: false });
    expect(depois.questoes[0].correta).toBeNull(); // ainda tem tentativas: sem gabarito
    // 2ª: 75; 3ª: 25 → vale 75
    expect((await enviar('ana', q1, { [x1]: 1, [x2]: 0, [x3]: 1 })).nota).toBe(75);
    expect((await enviar('ana', q1, { [x1]: 0, [x2]: 0, [x3]: 1 })).nota).toBe(25);
    await expect(enviar('ana', q1, { [x1]: 1, [x2]: 0, [x3]: 0 })).rejects.toThrow(/3 tentativas/);
    const fim = (await um('ana', 'select abrir_questionario($1, $2) r', [q1, turma])).r;
    expect(fim).toMatchObject({ pode_responder: false, restam: 0, melhor: 75 });
    expect(fim.questoes.map((q: any) => q.correta)).toEqual([1, 0, 0]); // gabarito depois da última

    // Nota 100 encerra as tentativas
    expect((await enviar('beto', q1, { [x1]: 1, [x2]: 0, [x3]: 0 })).nota).toBe(100);
    await expect(enviar('beto', q1, { [x1]: 1, [x2]: 0, [x3]: 0 })).rejects.toThrow(/nota máxima/);
  });

  it('com respostas, as perguntas não mudam (só título e liberação)', async () => {
    await como('prof', 'select salvar_questionario($1, null, $2)', [q1, j({
      titulo: 'Revisão da 1ª aula', questoes: [{ tipo: 'escolha', enunciado: 'Nova', opcoes: ['a', 'b'], correta: 0 }],
    })]);
    const ed = (await um('prof', 'select questionarios_curso($1) r', [curso])).r.questionarios[0];
    expect(ed.titulo).toBe('Revisão da 1ª aula');
    expect(ed.questoes).toHaveLength(3);
    expect(ed.tem_respostas).toBe(true);
    await expect(como('prof', 'select apagar_questionario($1)', [q1])).rejects.toThrow(/Desative/);
  });

  it('pergunta aberta: aguarda o professor; ele corrige e o aluno é avisado', async () => {
    const qs = (await um('ana', 'select abrir_questionario($1, $2) r', [q2, turma])).r.questoes;
    const [vf, aberta] = qs.map((q: any) => q.id);
    expect(await enviar('ana', q2, { [vf]: 0, [aberta]: 'Que caminhamos juntos como família.' }))
      .toMatchObject({ nota: null, aguardando: true });
    expect((await sistema(`select pessoas from notificacoes where titulo = 'Respostas para corrigir'`))[0].pessoas).toEqual([p.prof]);
    expect((await um('ana', 'select abrir_questionario($1, $2) r', [q2, turma])).r).toMatchObject({ pode_responder: false, aguardando: true });
    await expect(enviar('ana', q2, { [vf]: 0, [aberta]: 'De novo' })).rejects.toThrow(/Aguarde o professor/);

    const prof = (await um('prof', 'select questionarios_turma($1) r', [turma])).r;
    expect(prof.questionarios.find((q: any) => q.id === q2).para_corrigir).toBe(1);
    const resp = (await um('prof', 'select respostas_questionario($1, $2) r', [q2, turma])).r;
    const t = resp.tentativas[0];
    expect(t).toMatchObject({ nome: 'ana', status: 'aguardando' });
    expect(t.respostas[aberta]).toBe('Que caminhamos juntos como família.');
    await expect(como('ana', 'select respostas_questionario($1, $2)', [q2, turma])).rejects.toThrow(/Só quem ensina/);
    await expect(como('ana', 'select corrigir_tentativa($1, $2)', [t.id, j({ [aberta]: 3 })])).rejects.toThrow(/Só quem ensina/);
    await expect(como('prof', 'select corrigir_tentativa($1, $2)', [t.id, j({ [aberta]: 5 })])).rejects.toThrow(/de 0 a 3/);
    await expect(como('prof', 'select corrigir_tentativa($1, $2)', [t.id, j({})])).rejects.toThrow(/todas as perguntas abertas/);
    // 2 (V/F) + 2 de 3 na aberta = 4/5 = 80
    expect((await um('prof', 'select corrigir_tentativa($1, $2) n', [t.id, j({ [aberta]: 2 })])).n).toBe(80);
    expect((await sistema(`select corpo, pessoas from notificacoes where titulo = 'Questionário corrigido'`))[0])
      .toMatchObject({ corpo: '"Prova final": sua nota foi 80.', pessoas: [p.ana] });
    const ana = (await um('ana', 'select abrir_questionario($1, $2) r', [q2, turma])).r;
    expect(ana.tentativas[0].resultado).toEqual({ [vf]: true, [aberta]: 2 });
  });

  it('boletim: média das melhores notas (sem resposta conta zero) e frequência', async () => {
    // Presença: ana e beto nas 2 aulas; caio em nenhuma
    for (const a of aulas.slice(0, 2)) for (const n of ['ana', 'beto']) {
      await como('prof', 'select marcar_presenca($1, $2, true)', [a, p[n]]);
    }
    // Um questionário que só abre depois da 3ª aula (no futuro) ainda não conta na nota
    const q3 = (await um('prof', 'select salvar_questionario(null, $1, $2) id', [curso, j({ titulo: 'Depois', apos_aula: 3,
      questoes: [{ tipo: 'escolha', enunciado: 'X', opcoes: ['a', 'b'], correta: 0 }] })])).id;
    const b = (await um('ana', 'select questionarios_turma($1) r', [turma])).r;
    expect(b.meu_boletim).toMatchObject({ frequencia: 100, nota: 78 }); // (75 + 80) / 2 = 77,5 → 78
    await como('prof', 'select apagar_questionario($1)', [q3]);
    expect(b.boletim).toBeNull(); // aluno não vê o boletim da turma
    const prof = (await um('prof', 'select questionarios_turma($1) r', [turma])).r;
    expect(prof.boletim.map((x: any) => [x.nome, x.frequencia, x.nota])).toEqual([
      ['ana', 100, 78], ['beto', 100, 50], ['caio', 0, 0],
    ]);
    expect(await um('outro', 'select questionarios_turma($1) r', [turma])).toMatchObject({ r: null });
  });

  it('nota mínima é opcional; com ela, o certificado exige frequência e nota', async () => {
    await expect(como('prof', 'select salvar_nota_minima($1, 70::smallint)', [curso])).rejects.toThrow(/Só quem cuida/);
    await como('pastor', 'select salvar_nota_minima($1, 70::smallint)', [curso]);

    // Beto respondeu a prova final mas ficou aguardando: encerrar exige corrigir antes
    const [vf, aberta] = (await um('beto', 'select abrir_questionario($1, $2) r', [q2, turma])).r.questoes.map((q: any) => q.id);
    await enviar('beto', q2, { [vf]: 1, [aberta]: 'Pouca coisa.' });
    await expect(como('prof', 'select encerrar_turma($1)', [turma])).rejects.toThrow(/Corrija as respostas abertas/);
    const t = (await um('prof', 'select respostas_questionario($1, $2) r', [q2, turma])).r.tentativas.find((x: any) => x.nome === 'beto');
    await como('prof', 'select corrigir_tentativa($1, $2)', [t.id, j({ [aberta]: 1 })]); // 1/5 = 20 → média (100 + 20) / 2 = 60

    const r = (await um('prof', 'select encerrar_turma($1) r', [turma])).r;
    expect(r).toEqual({ concluiram: 1, nao_concluiram: 2 }); // ana (100%, 78) sim; beto (nota 60) e caio (frequência) não
    const m = await sistema(`select p.nome, m.status, m.nota, m.frequencia from matriculas m join pessoas p on p.id = m.pessoa_id
                              where m.turma_id = $1 order by p.nome`, [turma]);
    expect(m.map((x: any) => [x.nome, x.status, x.nota])).toEqual([['ana', 'concluida', 78], ['beto', 'nao_concluiu', 60], ['caio', 'nao_concluiu', 0]]);
    expect((await um('ana', 'select certificado($1) c', [turma])).c.nota).toBe(78);

    // Depois de encerrada: não responde mais, e o gabarito aparece
    const fim = (await um('beto', 'select abrir_questionario($1, $2) r', [q2, turma])).r;
    expect(fim.pode_responder).toBe(false);
    expect(fim.questoes[0].correta).toBe(0);
  });

  it('curso sem questionário continua só pela frequência', async () => {
    const outro = (await um('pastor', 'select salvar_curso(null, $1) id', [j({ nome: 'Sem prova', frequencia_minima: 50 })])).id;
    await como('pastor', 'select salvar_nota_minima($1, 90::smallint)', [outro]);
    const t2 = (await um('pastor', 'select salvar_turma(null, $1, $2) id', [outro, j({ nome: 'T', professores: [p.prof] })])).id;
    const inicio = (await sistema(`select to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SSOF') i`))[0].i;
    const a = (await um('prof', 'select salvar_aula(null, $1, $2) id', [t2, j({ titulo: 'Única', inicio })])).id;
    await como('caio', 'select inscrever_turma($1)', [t2]);
    await como('prof', 'select marcar_presenca($1, $2, true)', [a, p.caio]);
    expect((await um('prof', 'select encerrar_turma($1) r', [t2])).r).toEqual({ concluiram: 1, nao_concluiram: 0 });
    expect((await sistema(`select nota from matriculas where turma_id = $1`, [t2]))[0].nota).toBeNull();
  });
});
