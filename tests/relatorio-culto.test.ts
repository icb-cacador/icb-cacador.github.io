// Fase 1C: relatório de culto (quem preenche e vê, números, decisões e visitantes no Raízes).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let culto = '';
let futuro = '';
let evento = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
const salvar = (quem: string, ev: string, dados: Record<string, unknown>) =>
  como(quem, 'select salvar_relatorio_culto($1, $2) id', [ev, JSON.stringify(dados)]);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['pastor', 'liderRaizes', 'servoRaizes', 'ana'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'membro'`);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  const raizes = (await sistema(`select grupo_raizes() id`))[0].id;
  expect(raizes).toBeTruthy();
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.liderRaizes, raizes]);
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status, entrou_em) values ($1, $2, 'ativo', '2025-01-01')`, [raizes, p.servoRaizes]);
  // um culto de ontem, um culto da semana que vem e um evento comum de ontem
  const ins = async (tipo: string, dias: number) => (await sistema(
    `insert into eventos (titulo, tipo, proposito, inicio, fim)
     values ('Culto teste', $1, 'adoracao', now() + make_interval(days => $2), now() + make_interval(days => $2) + interval '2 hours') returning id`,
    [tipo, dias]))[0].id as string;
  culto = await ins('culto', -1);
  futuro = await ins('culto', 7);
  evento = await ins('evento', -1);
}, 60_000);

describe('Relatório de culto', () => {
  it('preenchem a liderança e o Boas-vindas (Raízes), a partir do dia do culto e só em cultos', async () => {
    await expect(salvar('ana', culto, { adultos: 10 })).rejects.toThrow(/preenchem o relatório/);
    await expect(salvar('liderRaizes', futuro, { adultos: 10 })).rejects.toThrow(/a partir do dia/);
    await expect(salvar('servoRaizes', futuro, { adultos: 10 })).rejects.toThrow(/a partir do dia/);
    await expect(salvar('pastor', evento, { adultos: 10 })).rejects.toThrow(/preenchem o relatório/);
    for (const quem of ['pastor', 'liderRaizes', 'servoRaizes', 'ana']) {
      const pode = (await como(quem, 'select pode_relatar_culto($1) p', [culto])).rows[0].p;
      expect([quem, pode]).toEqual([quem, quem !== 'ana']);
    }
  });

  it('salva números, tema e visitantes; visitantes e decisões entram no Raízes', async () => {
    await salvar('liderRaizes', culto, {
      adultos: 120, criancas: 25, tema: 'Geração cheia do Espírito', ministrou: 'Pr. Mateus',
      aceitaram_jesus: 1, batismos: 2, reconciliacoes: 0,
      visitantes: [
        { nome: 'Carla Nunes', celular: '(49) 99999-1111', primeira_vez: true, quer_gc: true, decisao: 'aceitou_jesus' },
        { nome: 'Rui Prado', primeira_vez: false, decisao: 'reconciliacao' },
        { nome: 'Lia Souza', primeira_vez: true },
      ],
    });
    const r = (await como('pastor', 'select * from culto_relatorios where evento_id = $1', [culto])).rows[0];
    expect([r.adultos, r.criancas, r.tema, r.ministrou]).toEqual([120, 25, 'Geração cheia do Espírito', 'Pr. Mateus']);
    // reconciliação informada como 0, mas há um nome: o número acompanha
    expect([r.aceitaram_jesus, r.batismos, r.reconciliacoes]).toEqual([1, 2, 1]);
    const v = await sistema(`select nome, origem, decisao, quer_gc, evento_id from raizes_visitantes order by nome`);
    expect(v.map((x) => x.nome)).toEqual(['Carla Nunes', 'Lia Souza', 'Rui Prado']);
    expect(v.every((x) => x.origem === 'culto' && x.evento_id === culto)).toBe(true);
    expect(v.find((x) => x.nome === 'Carla Nunes').decisao).toBe('aceitou_jesus');
    // aparecem na lista do Raízes com o culto
    const lista = (await como('servoRaizes', 'select raizes_lista() l')).rows[0].l.visitantes as any[];
    expect(lista.find((x) => x.nome === 'Rui Prado')).toMatchObject({ origem: 'culto', decisao: 'reconciliacao' });
    expect(lista.find((x) => x.nome === 'Rui Prado').culto).toMatch(/^Culto teste · \d\d\/\d\d$/);
  });

  it('o Boas-vindas edita: não duplica visitantes e acrescenta os novos', async () => {
    await salvar('servoRaizes', culto, { adultos: 130, criancas: 25, visitantes: [{ nome: 'carla  nunes' }, { nome: 'Zeca Lima', decisao: 'batismo' }] });
    expect((await sistema(`select count(*)::int n from raizes_visitantes`))[0].n).toBe(4);
    const r = (await sistema(`select adultos, batismos from culto_relatorios where evento_id = $1`, [culto]))[0];
    expect(r).toEqual({ adultos: 130, batismos: 1 });
  });

  it('veem: liderança, pastores e o Boas-vindas; membro não', async () => {
    expect((await como('pastor', 'select relatorio_culto($1) r', [culto])).rows[0].r.relatorio.adultos).toBe(130);
    expect((await como('pastor', 'select relatorio_culto($1) r', [culto])).rows[0].r.pode_preencher).toBe(true);
    expect((await como('liderRaizes', 'select relatorio_culto($1) r', [culto])).rows[0].r.visitantes).toHaveLength(4);
    expect((await como('servoRaizes', 'select relatorio_culto($1) r', [culto])).rows[0].r.pode_preencher).toBe(true);
    expect((await como('ana', 'select relatorio_culto($1) r', [culto])).rows[0].r).toBeNull();
    expect((await como('ana', 'select * from culto_relatorios')).rows).toHaveLength(0);
  });

  it('lista do período mostra cultos com e sem relatório; pendentes para o Raízes', async () => {
    const outro = (await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim)
      values ('Oração', 'culto', 'adoracao', now() - interval '2 days', now() - interval '2 days' + interval '1 hour') returning id`))[0].id;
    const l = (await como('pastor', `select * from relatorios_culto(hoje_local() - 7, hoje_local())`)).rows;
    expect(l.map((x) => x.evento_id)).toEqual(expect.arrayContaining([culto, outro]));
    expect(l.map((x) => x.evento_id)).not.toContain(futuro);
    expect(l.map((x) => x.evento_id)).not.toContain(evento);
    expect(l.find((x) => x.evento_id === culto).visitantes).toBe(4);
    expect(l.find((x) => x.evento_id === outro).relatorio_id).toBeNull();
    // pendentes: só cultos de domingo dos últimos 3 dias (oração de quinta/sexta não cobra)
    const [dom] = await sistema(`insert into eventos (titulo, tipo, proposito, inicio, fim)
      select 'Celebração', 'culto', 'adoracao', instante_local(d, '09:30'), instante_local(d, '11:30')
        from (select hoje_local() - case when extract(dow from hoje_local()) = 0 then 7 else extract(dow from hoje_local())::int end d) x
      returning id, inicio > now() - interval '3 days' recente`);
    const pend = (await como('liderRaizes', 'select evento_id from relatorios_culto_pendentes()')).rows.map((x) => x.evento_id);
    if (dom.recente) expect(pend).toContain(dom.id); else expect(pend).not.toContain(dom.id);
    const pendServo = (await como('servoRaizes', 'select evento_id from relatorios_culto_pendentes()')).rows.map((x) => x.evento_id);
    expect(pendServo).toEqual(pend);
    const ehDomingo = (await sistema(`select extract(dow from inicio at time zone 'America/Sao_Paulo') = 0 d from eventos where id = $1`, [outro]))[0].d;
    if (!ehDomingo) expect(pend).not.toContain(outro);
    expect(pend).not.toContain(culto);
    expect((await como('pastor', 'select * from relatorios_culto_pendentes()')).rows).toHaveLength(0);
  });
});
