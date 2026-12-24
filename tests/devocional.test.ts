// Fase 2, Etapa 5: Devocional, plano de leitura e anotações.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let hoje = '';
let devHoje = '';
let gc = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];
const dia = (n: number) => (`(hoje_local() + ${n})::text`);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'autora', 'ana', 'beto', 'adm', 'visita'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro' where id in ($1, $2, $3)`, [p.autora, p.ana, p.beto]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  hoje = (await sistema(`select hoje_local()::text d`))[0].d;
  gc = (await sistema(`insert into grupos (nome, tipo) values ('GC Teste', 'grupo_da_casa') returning id`))[0].id;
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status) values ($1, $2, 'ativo')`, [gc, p.ana]);
}, 60_000);

const dados = (data: string, titulo: string) => JSON.stringify({ data, titulo, versiculo_ref: 'Sl 23.1', versiculo_texto: 'O Senhor é o meu pastor.', texto: 'Texto do dia.', pergunta: 'O que te preocupa?' });

describe('Devocional', () => {
  it('só pastores e autores autorizados escrevem; pastor autoriza', async () => {
    await expect(como('ana', 'select salvar_devocional(null, $1)', [dados(hoje, 'X')])).rejects.toThrow(/Só quem escreve/);
    await expect(como('autora', 'select devocional_gestao()')).rejects.toThrow(/Só quem escreve/);
    await expect(como('autora', 'select autorizar_autor_devocional($1)', [p.beto])).rejects.toThrow(/Só pastores/);
    await como('pastor', 'select autorizar_autor_devocional($1)', [p.autora]);
    expect((await sistema(`select count(*)::int n from notificacoes where origem = 'devocional_autor' and $1 = any(pessoas)`, [p.autora]))[0].n).toBe(1);
    const g = (await um('pastor', 'select devocional_gestao() g')).g;
    expect(g.autores.map((a: any) => a.id)).toEqual([p.autora]);
    devHoje = (await um('autora', 'select salvar_devocional(null, $1) id', [dados(hoje, 'O bom pastor')])).id;
    expect(devHoje).toBeTruthy();
  });

  it('agenda o push às 06:00 do dia; não duplica o dia', async () => {
    const amanha = (await sistema(`select ${dia(1)} d`))[0].d;
    const id = (await um('autora', 'select salvar_devocional(null, $1) id', [dados(amanha, 'Amanhã')])).id;
    const [n] = await sistema(`select titulo, url, status, to_char(agendada_para at time zone 'America/Sao_Paulo', 'HH24:MI') h from notificacoes where origem = 'devocional' and origem_id = $1`, [id]);
    expect(n).toMatchObject({ titulo: 'Devocional: Amanhã', url: '#/devocional', status: 'agendada', h: '06:00' });
    await expect(como('pastor', 'select salvar_devocional(null, $1)', [dados(amanha, 'Outro')])).rejects.toThrow(/Já existe/);
    await como('pastor', 'select apagar_devocional($1)', [id]);
    expect((await sistema(`select status from notificacoes where origem = 'devocional' and origem_id = $1`, [id]))[0].status).toBe('cancelada');
  });

  it('autor não mexe no devocional de outro; pastor mexe em todos', async () => {
    const id = (await um('pastor', 'select salvar_devocional(null, $1) id', [dados((await sistema(`select ${dia(2)} d`))[0].d, 'Do pastor')])).id;
    await expect(como('autora', 'select apagar_devocional($1)', [id])).rejects.toThrow(/Só quem escreveu/);
    await como('pastor', 'select salvar_devocional($1, $2)', [devHoje, dados(hoje, 'O bom pastor (revisto)')]);
  });

  it('membro vê o de hoje mas não o de amanhã; quem escreve vê os futuros', async () => {
    const d = (await um('ana', 'select devocional_do_dia() d')).d;
    expect(d.devocional.titulo).toBe('O bom pastor (revisto)');
    expect(d.proximo).toBeNull();
    expect(d.pode_compartilhar).toBe(true);
    const futuro = (await sistema(`select ${dia(2)} d`))[0].d;
    expect((await um('ana', 'select devocional_do_dia($1::date) d', [futuro])).d.devocional).toBeNull();
    expect((await um('autora', 'select devocional_do_dia($1::date) d', [futuro])).d.devocional.titulo).toBe('Do pastor');
    expect((await um('ana', 'select devocionais_lista() l')).l.map((x: any) => x.titulo)).toEqual(['O bom pastor (revisto)']);
    await expect(como(null, 'select devocional_do_dia()')).rejects.toThrow();
  });

  it('reflexão é privada e pode ir uma vez para o mural do GC', async () => {
    await como('ana', 'select salvar_reflexao($1, $2)', [devHoje, 'Deus cuida de mim.']);
    expect((await um('beto', 'select devocional_do_dia() d')).d.reflexao).toBeNull();
    expect((await um('ana', 'select devocional_do_dia() d')).d.reflexao.texto).toBe('Deus cuida de mim.');
    await expect(como('beto', 'select compartilhar_reflexao($1)', [devHoje])).rejects.toThrow(/Escreva a sua reflexão/);
    await como('beto', 'select salvar_reflexao($1, $2)', [devHoje, 'Eu também.']);
    await expect(como('beto', 'select compartilhar_reflexao($1)', [devHoje])).rejects.toThrow(/Grupo da Casa/);
    const post = (await um('ana', 'select compartilhar_reflexao($1) id', [devHoje])).id;
    const [x] = await sistema('select grupo_id, autor_id, texto from posts where id = $1', [post]);
    expect(x.grupo_id).toBe(gc);
    expect(x.autor_id).toBe(p.ana);
    expect(x.texto).toContain('O bom pastor (revisto) (Sl 23.1)');
    expect(x.texto).toContain('Deus cuida de mim.');
    await expect(como('ana', 'select compartilhar_reflexao($1)', [devHoje])).rejects.toThrow(/já foi compartilhada/);
    await como('beto', 'select salvar_reflexao($1, $2)', [devHoje, '  ']);
    expect((await sistema('select count(*)::int n from devocional_reflexoes where pessoa_id = $1', [p.beto]))[0].n).toBe(0);
  });

  it('ninguém lê as tabelas direto', async () => {
    for (const t of ['devocionais', 'devocional_reflexoes', 'leituras_feitas', 'anotacoes_ministracao', 'plano_dias']) {
      await expect(como('ana', `select * from ${t}`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe('Plano de leitura', () => {
  it('o plano 2027 já vem cadastrado, a partir de 01/01/2027', async () => {
    const pl = (await sistema(`select nome, inicio::text, (select count(*)::int from plano_dias d where d.plano_id = p.id) dias,
      (select leitura from plano_dias d where d.plano_id = p.id and inicio + dia - 1 = '2027-12-25') natal from planos_leitura p where ativo`))[0];
    expect(pl).toEqual({ nome: 'Plano de Leitura Bíblica 2027', inicio: '2027-01-01', dias: 365, natal: 'Is 60; Ez 37; Lc 2:1-20' });
  });

  it('só o ADM cadastra o plano', async () => {
    const plano = { nome: 'Evangelhos', inicio: (await sistema(`select ${dia(-3)} d`))[0].d, dias: ['Mt 1', 'Mt 2', 'Mt 3', 'Mt 4', 'Mt 5', 'Mt 6'] };
    await expect(como('pastor', 'select salvar_plano_leitura($1)', [JSON.stringify(plano)])).rejects.toThrow(/Só o ADM/);
    await como('adm', 'select salvar_plano_leitura($1)', [JSON.stringify(plano)]);
    const l = (await um('ana', 'select leitura_hoje() l')).l;
    expect(l).toMatchObject({ dia: 4, total: 6, leitura: 'Mt 4', li: false, sequencia: 0, atrasadas: 3 });
  });

  it('marca "li hoje", conta a sequência e não deixa marcar o futuro', async () => {
    for (const d of [2, 3]) await como('ana', 'select marcar_leitura($1)', [d]);
    expect((await um('ana', 'select leitura_hoje() l')).l).toMatchObject({ sequencia: 2, atrasadas: 1, li: false });
    await como('ana', 'select marcar_leitura($1)', [4]);
    expect((await um('ana', 'select leitura_hoje() l')).l).toMatchObject({ sequencia: 3, li: true, feitos: 3 });
    await expect(como('ana', 'select marcar_leitura($1)', [5])).rejects.toThrow(/ainda não chegou/);
    await como('ana', 'select marcar_leitura($1, false)', [3]);
    expect((await um('ana', 'select leitura_hoje() l')).l.sequencia).toBe(1);
    const pl = (await um('ana', 'select plano_leitura() p')).p;
    expect(pl.dias.filter((x: any) => x.li).map((x: any) => x.dia)).toEqual([2, 4]);
    expect((await um('beto', 'select leitura_hoje() l')).l.feitos).toBe(0);
  });

  it('editar o plano mantém o que foi lido; plano novo começa do zero', async () => {
    const id = (await um('ana', 'select plano_leitura() p')).p.plano.id;
    const inicio = (await sistema(`select ${dia(-3)} d`))[0].d;
    await como('adm', 'select salvar_plano_leitura($1)', [JSON.stringify({ id, nome: 'Evangelhos', inicio, dias: ['Mt 1', 'Mt 2', 'Mt 3', 'Mt 4-5'] })]);
    expect((await um('ana', 'select leitura_hoje() l')).l).toMatchObject({ leitura: 'Mt 4-5', li: true, total: 4 });
    await como('adm', 'select salvar_plano_leitura($1)', [JSON.stringify({ nome: 'Salmos', inicio: hoje, dias: ['Sl 1', 'Sl 2'] })]);
    expect((await um('ana', 'select leitura_hoje() l')).l).toMatchObject({ dia: 1, leitura: 'Sl 1', feitos: 0 });
    expect((await sistema('select count(*)::int n from planos_leitura where ativo'))[0].n).toBe(1);
  });
  it('dia livre não pede marcação, não atrasa e não quebra a sequência', async () => {
    const inicio = (await sistema(`select ${dia(-4)} d`))[0].d;
    const LIVRE = 'Dia livre: coloque a leitura em dia';
    await como('adm', 'select salvar_plano_leitura($1)', [JSON.stringify({ nome: 'Com folga', inicio, dias: ['Jo 1', 'Jo 2', LIVRE, LIVRE, 'Jo 3', 'Jo 4'] })]);
    await como('beto', 'select marcar_leitura($1)', [1]);
    await como('beto', 'select marcar_leitura($1)', [2]);
    expect((await um('beto', 'select leitura_hoje() l')).l).toMatchObject({ dia: 5, leitura: 'Jo 3', sequencia: 2, atrasadas: 0, leituras: 4, feitos: 2, livre: false });
    await como('beto', 'select marcar_leitura($1)', [5]);
    expect((await um('beto', 'select leitura_hoje() l')).l.sequencia).toBe(3);
    await expect(como('beto', 'select marcar_leitura($1)', [3])).rejects.toThrow(/Dia livre/);
    await como('adm', 'select encerrar_plano_leitura()');
  });
});

describe('Anotações da mensagem', () => {
  it('cada um vê só as suas e "Minhas anotações" junta mensagens e reflexões', async () => {
    const domingo = (await sistema(`select (hoje_local() - extract(isodow from hoje_local())::int)::text d`))[0].d;
    const m = (await sistema(`insert into ministracoes (data_culto, titulo, publicar_em) values ($1, 'Feito de propósito', now() - interval '1 day') returning id`, [domingo]))[0].id;
    await como('ana', 'select salvar_anotacao_ministracao($1, $2)', [m, 'Deus me fez com propósito.']);
    expect((await um('ana', 'select anotacao_ministracao($1) t', [m])).t).toBe('Deus me fez com propósito.');
    expect((await um('beto', 'select anotacao_ministracao($1) t', [m])).t).toBeNull();
    const a = (await um('ana', 'select minhas_anotacoes() a')).a;
    expect(a.mensagens.map((x: any) => x.titulo)).toEqual(['Feito de propósito']);
    expect(a.reflexoes.map((x: any) => [x.titulo, x.compartilhada])).toEqual([['O bom pastor (revisto)', true]]);
    await como('ana', 'select salvar_anotacao_ministracao($1, $2)', [m, '']);
    expect((await um('ana', 'select minhas_anotacoes() a')).a.mensagens).toEqual([]);
  });
});
