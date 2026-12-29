// Cursos para os filhos (Projeto Caminho): o responsável matricula, com autorização.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let curso = '';
let turma = '';
let aula = '';
let familia = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0] as any;
const detalhe = async (quem: string) => (await um(quem, 'select turma_detalhe($1) d', [turma])).d;
const matricular = (quem: string, filho: string, sim = true, autorizo = true) =>
  como(quem, 'select matricular_filho($1, $2, $3, $4)', [turma, p[filho], sim, autorizo]);
const nascido = (anos: number) => sistema(`select (hoje_local() - make_interval(years => $1) - interval '10 days')::date::text d`, [anos]).then((r) => r[0].d);

beforeAll(async () => {
  db = await criarBanco();
  for (const n of ['pastor', 'prof', 'mae', 'pai', 'outra', 'ana']) {
    u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
    p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  }
  await sistema(`update pessoas set papel = 'membro' where id = any($1)`, [[p.prof, p.mae, p.pai, p.outra, p.ana]]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set celular = '49999990000' where id = $1`, [p.mae]);
  for (const [resp, filhos] of [[['mae', 'pai'], [['teen', 14], ['crianca', 8], ['quase', 11]]], [['outra'], [['vizinho', 15]]]] as [string[], [string, number][]][]) {
    const f = (await sistema(`insert into familias (nome) values ('F') returning id`))[0].id;
    if (resp[0] === 'mae') familia = f;
    for (const r of resp) await sistema(`insert into familia_membros (familia_id, pessoa_id, papel, status) values ($1, $2, 'responsavel', 'ativo')`, [f, p[r]]);
    for (const [nome, idade] of filhos) p[nome] = (await um(resp[0], `select adicionar_filho($1, $2, $3, '') id`, [f, `${nome} Silva`, await nascido(idade)])).id;
  }
}, 60_000);

describe('Cursos para os filhos', () => {
  it('pastor cria o curso com idades; aula exige data e não vira evento da Agenda', async () => {
    await expect(como('pastor', 'select salvar_curso(null, $1)', [JSON.stringify({ nome: 'X', para_filhos: true, idade_minima: 15, idade_maxima: 12 })])).rejects.toThrow(/idade mínima/);
    curso = (await um('pastor', 'select salvar_curso(null, $1) id', [JSON.stringify({ nome: 'Projeto Caminho', para_filhos: true, idade_minima: 12, idade_maxima: 17 })])).id;
    turma = (await um('pastor', 'select salvar_turma(null, $1, $2) id', [curso, JSON.stringify({ nome: 'Turma 2027', local: 'Casa secreta', vagas: 2, professores: [p.prof] })])).id;
    await expect(como('prof', 'select salvar_aula(null, $1, $2)', [turma, JSON.stringify({ titulo: 'V', video_url: 'https://youtu.be/abc' })])).rejects.toThrow(/precisa de data/);
    aula = (await um('prof', `select salvar_aula(null, $1, jsonb_build_object('titulo', 'Tema 1', 'local', 'Rua tal', 'inicio', now() - interval '1 hour')) id`, [turma])).id;
    expect((await sistema('select evento_id from aulas where id = $1', [aula]))[0].evento_id).toBeNull();
    expect((await sistema(`select count(*)::int n from eventos where titulo like 'Projeto Caminho%'`))[0].n).toBe(0);
  });

  it('o local só aparece para a equipe e as famílias matriculadas', async () => {
    const lista = async (quem: string) => JSON.stringify((await um(quem, 'select cursos_lista() l')).l);
    for (const q of ['mae', 'ana']) {
      expect(await lista(q)).not.toContain('Casa secreta');
      expect(JSON.stringify(await detalhe(q))).not.toMatch(/Casa secreta|Rua tal/);
    }
    expect((await detalhe('prof')).local).toBe('Casa secreta');
  });

  it('só o responsável matricula, com autorização e na idade certa', async () => {
    const f = (await detalhe('mae')).filhos;
    expect(f.map((x: any) => [x.idade, x.serve]).sort()).toEqual([[11, false], [14, true], [8, false]]);
    expect((await detalhe('ana')).filhos).toEqual([]);
    await expect(matricular('mae', 'teen', true, false)).rejects.toThrow(/autorização/);
    await expect(matricular('mae', 'crianca')).rejects.toThrow(/12 a 17/);
    await expect(matricular('outra', 'teen')).rejects.toThrow(/não é responsável/);
    await expect(matricular('pastor', 'teen')).rejects.toThrow(/não é responsável/);
    await expect(matricular('mae', 'mae')).rejects.toThrow(/não é responsável/);
    await expect(como('ana', 'select inscrever_turma($1)', [turma])).rejects.toThrow(/para os filhos/);
    await expect(como('prof', 'select matricular($1, $2)', [turma, p.teen])).rejects.toThrow(/responsável/);
    await expect(como('prof', 'select matricular($1, $2)', [turma, p.ana])).rejects.toThrow(/responsável/);
    await matricular('mae', 'teen');
    const [m] = await sistema('select status, inscrito_por, autorizado_por, autorizado_em from matriculas where pessoa_id = $1', [p.teen]);
    expect(m).toMatchObject({ status: 'ativa', inscrito_por: p.mae, autorizado_por: p.mae });
    expect(m.autorizado_em).toBeTruthy();
    await expect(matricular('pai', 'teen')).rejects.toThrow(/já está/);
    const [aviso] = await sistema(`select corpo, pessoas from notificacoes where origem = 'curso' and corpo like 'Nova matrícula%'`);
    expect(aviso.pessoas).toEqual([p.prof]);
    expect(aviso.corpo).not.toContain('teen');
  });

  it('quem faz 12 anos até o começo da turma já pode entrar', async () => {
    await sistema(`update turmas set inicio = hoje_local() + 360 where id = $1`, [turma]);
    expect((await detalhe('mae')).filhos.find((x: any) => x.id === p.quase)).toMatchObject({ idade: 12, serve: true });
    await sistema('update turmas set inicio = null where id = $1', [turma]);
  });

  it('os dois responsáveis veem a turma; a equipe vê idade e contato; as outras famílias não veem ninguém', async () => {
    for (const q of ['mae', 'pai']) {
      const d = await detalhe(q);
      expect(d.local).toBe('Casa secreta');
      expect(d.alunos).toBeNull();
      expect(d.filhos.find((x: any) => x.id === p.teen).status).toBe('ativa');
      expect((await um(q, 'select cursos_lista() l')).l.dos_filhos).toHaveLength(1);
    }
    const [al] = (await detalhe('prof')).alunos;
    expect(al.idade).toBe(14);
    expect(al.responsaveis.map((r: any) => r.telefone).sort()).toEqual(['49999990000', null]);
    expect(JSON.stringify(await detalhe('outra'))).not.toMatch(/teen|49999990000|Casa secreta/);
  });

  it('avisos vão para os responsáveis, sem repetir', async () => {
    await matricular('outra', 'vizinho');
    const id = (await um('prof', `select salvar_aula(null, $1, jsonb_build_object('titulo', 'Tema 2', 'inicio', now() + interval '7 days')) id`, [turma])).id;
    const [n] = await sistema(`select pessoas from notificacoes where origem = 'curso' and origem_id = $1`, [id]);
    expect([...n.pessoas].sort()).toEqual([p.mae, p.pai, p.outra].sort());
  });

  it('respeita as vagas e o cancelamento pelo responsável', async () => {
    await sistema(`update pessoas set nascimento = nascimento - interval '5 years' where id = $1`, [p.crianca]);
    await expect(matricular('mae', 'crianca')).rejects.toThrow(/vagas/);
    await expect(matricular('mae', 'vizinho', false)).rejects.toThrow(/não é responsável/);
    await matricular('outra', 'vizinho', false);
    expect((await detalhe('outra')).local).toBe('');
    await matricular('mae', 'crianca');
  });

  it('curso com turma não deixa de ser para os filhos; editar sem o campo mantém tudo', async () => {
    await expect(como('pastor', 'select salvar_curso($1, $2)', [curso, JSON.stringify({ nome: 'Projeto Caminho', para_filhos: false })])).rejects.toThrow(/crie outro curso/);
    await como('pastor', 'select salvar_curso($1, $2)', [curso, JSON.stringify({ nome: 'Projeto Caminho' })]);
    expect((await sistema('select para_filhos, idade_minima, idade_maxima from cursos where id = $1', [curso]))[0]).toEqual({ para_filhos: true, idade_minima: 12, idade_maxima: 17 });
  });

  it('curso comum que vira "para os filhos" tira as aulas da Agenda', async () => {
    const c = (await um('pastor', 'select salvar_curso(null, $1) id', [JSON.stringify({ nome: 'Comum' })])).id;
    const t = (await um('pastor', 'select salvar_turma(null, $1, $2) id', [c, JSON.stringify({ nome: 'T' })])).id;
    await como('pastor', `select salvar_aula(null, $1, jsonb_build_object('titulo', 'A', 'inicio', now() + interval '1 day'))`, [t]);
    const eventos = () => sistema(`select count(*)::int n from eventos where titulo like 'Comum%'`).then((r) => r[0].n);
    expect(await eventos()).toBe(1);
    await como('ana', 'select inscrever_turma($1)', [t]);
    await expect(como('pastor', 'select salvar_curso($1, $2)', [c, JSON.stringify({ nome: 'Comum', para_filhos: true })])).rejects.toThrow(/adultos/);
    await como('ana', 'select inscrever_turma($1, false)', [t]);
    await como('pastor', 'select salvar_curso($1, $2)', [c, JSON.stringify({ nome: 'Comum', para_filhos: true })]);
    expect(await eventos()).toBe(0);
  });

  it('tirar o filho da família cancela a matrícula', async () => {
    await como('mae', 'select remover_filho($1)', [p.crianca]);
    expect((await sistema('select status from matriculas where pessoa_id = $1', [p.crianca]))[0].status).toBe('cancelada');
    expect((await detalhe('prof')).alunos).toHaveLength(1);
  });

  it('encerrar gera o certificado que só os pais e a equipe abrem', async () => {
    await como('prof', 'select marcar_presenca($1, $2, true)', [aula, p.teen]);
    await como('prof', 'select encerrar_turma($1)', [turma]);
    const [n] = await sistema(`select corpo, pessoas from notificacoes where titulo like 'Curso concluído%'`);
    expect(n.corpo).toContain('teen concluiu Projeto Caminho');
    expect([...n.pessoas].sort()).toEqual([p.mae, p.pai].sort());
    expect((await um('pai', 'select certificado($1, $2) c', [turma, p.teen])).c.nome).toBe('teen Silva');
    await expect(como('outra', 'select certificado($1, $2)', [turma, p.teen])).rejects.toThrow(/permissão/);
    await expect(como('outra', 'select turma_detalhe($1)', [turma])).rejects.toThrow(/encerrada/);
    expect((await detalhe('mae')).filhos.find((x: any) => x.id === p.teen).status).toBe('concluida');
  });

  it('os pais baixam os dados do curso dos filhos; visitante sem login não chama nada', async () => {
    const d = (await um('mae', 'select meus_dados() d')).d;
    expect(d.cursos_dos_filhos.find((x: any) => x.filho === 'teen Silva')).toMatchObject({ curso: 'Projeto Caminho', status: 'concluida' });
    expect((await um('ana', 'select meus_dados() d')).d.cursos_dos_filhos).toEqual([]);
    await expect(como(null, 'select matricular_filho($1, $2)', [turma, p.teen])).rejects.toThrow();
    expect(familia).toBeTruthy();
  });
});
