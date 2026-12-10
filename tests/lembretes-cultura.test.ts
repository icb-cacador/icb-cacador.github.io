// Fase 2, Etapa 6: Lembretes de cultura.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let valores: { id: string; titulo: string }[] = [];
let frases: { id: string; titulo: string }[] = [];

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}
const um = async (quem: string, sql: string, params: unknown[] = []) => (await como(quem, sql, params)).rows[0];

/** Lembretes de cultura criados para um dia (horário de Caçador) */
const doDia = (dia: string) => sistema(
  `select origem, origem_id, titulo, corpo, url, publico, pessoas, so_lideranca, status,
          to_char(criada_para at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') as quando
     from notificacoes
    where origem like 'cultura_%' and status <> 'cancelada'
      and (criada_para at time zone 'America/Sao_Paulo')::date = $1::date
    order by origem`, [dia]);

const salvar = (quem: string, cfg: object) => como(quem, `select salvar_lembretes_cultura($1::jsonb) r`, [JSON.stringify(cfg)]);

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['adm', 'pastor', 'lider', 'ana', 'visita'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n);
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'membro' where id in ($1, $2)`, [p.lider, p.ana]);
  const gc = (await sistema(`insert into grupos (nome, tipo) values ('GC Teste', 'grupo_da_casa') returning id`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.lider, gc]);
  valores = await sistema(`select id, titulo from cultura_conteudos where tipo = 'valor' and ativo order by ordem, id`);
  frases = await sistema(`select id, titulo from cultura_conteudos where tipo = 'caracteristica' and ativo order by ordem, id`);
}, 60_000);

describe('Lembretes de cultura', () => {
  it('o rodízio é o mesmo do Início: muda no domingo, começa em 04/01/2026', async () => {
    expect(valores).toHaveLength(13);
    const semana = async (tipo: string, dia: string) =>
      (await um('ana', `select cultura_da_semana($1, $2::date) id`, [tipo, dia])).id;
    expect(await semana('valor', '2026-01-04')).toBe(valores[0].id);   // domingo da referência
    expect(await semana('valor', '2026-01-10')).toBe(valores[0].id);   // sábado, mesma semana
    expect(await semana('valor', '2026-01-11')).toBe(valores[1].id);   // domingo seguinte
    expect(await semana('valor', '2025-12-29')).toBe(valores[12].id);  // semana anterior
    expect(await semana('valor', '2026-04-06')).toBe(valores[0].id);   // 13 semanas depois
    expect(await semana('caracteristica', '2026-01-22')).toBe(frases[2].id);
  });

  it('segunda às 07:00 vai o Valor da semana; quinta, a Frase; nos outros dias nada', async () => {
    // 04/01/2027 é segunda; 52 semanas depois da referência → primeiro valor
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-04') n`))[0].n).toBe(1);
    const [seg] = await doDia('2027-01-04');
    expect(seg).toMatchObject({
      origem: 'cultura_valor', origem_id: valores[0].id, titulo: `Valor da semana: ${valores[0].titulo}`,
      url: `#/cultura/card/${valores[0].id}`, publico: 'todos', so_lideranca: false, quando: '2027-01-04 07:00',
    });
    expect(seg.corpo.length).toBeLessThanOrEqual(140);

    // Rodar de novo no mesmo dia não duplica
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-04') n`))[0].n).toBe(0);
    expect(await doDia('2027-01-04')).toHaveLength(1);

    expect((await sistema(`select agendar_lembretes_cultura('2027-01-05') n`))[0].n).toBe(0);
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-07') n`))[0].n).toBe(1);
    const [qui] = await doDia('2027-01-07');
    expect(qui).toMatchObject({ origem: 'cultura_frase', titulo: 'Uma característica da nossa cultura',
                                corpo: `“${frases[0].titulo}”`, quando: '2027-01-07 07:00' });
  });

  it('a pessoa não consegue desligar: chega mesmo com a categoria desligada', async () => {
    await sistema(`insert into preferencias_notificacao (pessoa_id, categorias) values ($1, '{"cultura": false, "avisos": false}')`, [p.ana]);
    const [n] = await sistema(`select id from notificacoes where origem = 'cultura_valor' order by criado_em desc limit 1`);
    const alvo = (await sistema(`select array_agg(x) a from publico_da_notificacao($1) x`, [n.id]))[0].a;
    expect(alvo).toContain(p.ana);
    expect(alvo).toContain(p.visita);
    expect((await sistema(`select categoria_notificacao('cultura_frase') c`))[0].c).toBe('cultura');
  });

  it('só o ADM configura; valida o que recebe', async () => {
    await expect(como('pastor', `select lembretes_cultura()`)).rejects.toThrow(/permissão/);
    await expect(salvar('pastor', { ativo: true })).rejects.toThrow(/permissão/);
    await expect(como('ana', `update configuracoes set valor = '{"ativo": false}' where chave = 'lembretes_cultura' returning chave`))
      .resolves.toMatchObject({ rows: [] });

    await expect(salvar('adm', { publico: 'jovens' })).rejects.toThrow(/Escolha para quem enviar/);
    await expect(salvar('adm', { aniversario_igreja: '2999-01-01' })).rejects.toThrow(/futuro/);
    await expect(salvar('adm', { datas: [{ data: '2027-02-01', titulo: '' }] })).rejects.toThrow(/título/);

    const r = (await salvar('adm', {
      ativo: true, publico: 'todos', aniversario_igreja: '2010-01-07',
      datas: [{ data: '2027-03-01', titulo: 'Começa a campanha Alcançar ' }, { data: '2027-01-05', titulo: 'Semana de oração' }],
    })).rows[0].r;
    expect(r.datas.map((d: any) => d.data)).toEqual(['2027-01-05', '2027-03-01']);
    expect(r.datas[1].titulo).toBe('Começa a campanha Alcançar');

    const tela = (await um('adm', `select lembretes_cultura() r`)).r;
    expect(tela.config.aniversario_igreja).toBe('2010-01-07');
    expect(tela.proximo_valor.titulo).toBeTruthy();
    expect(tela.proxima_frase.titulo).toBeTruthy();
    expect(tela.enviados.length).toBeGreaterThan(0);
  });

  it('visão e missão no aniversário da igreja e nas datas cadastradas, às 08:00', async () => {
    const visao = (await sistema(`select id, texto from cultura_conteudos where tipo = 'visao'`))[0];
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-05') n`))[0].n).toBe(1);
    const [esp] = await doDia('2027-01-05');
    expect(esp).toMatchObject({ origem: 'cultura_visao', origem_id: visao.id, titulo: 'Semana de oração',
                                corpo: `Nossa visão: ${visao.texto}`, quando: '2027-01-05 08:00',
                                url: `#/cultura/card/${visao.id}` });

    // 07/01/2027: quinta (a frase foi refeita ao salvar) + 17 anos da igreja
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-07') n`))[0].n).toBe(2);
    expect((await doDia('2027-01-07')).map((n) => n.origem)).toEqual(['cultura_frase', 'cultura_visao']);
    const aniv = (await doDia('2027-01-07')).find((n) => n.origem === 'cultura_visao');
    expect(aniv).toMatchObject({ titulo: 'A ICB Caçador faz 17 anos hoje! 🎉', quando: '2027-01-07 08:00' });
  });

  it('o ADM escolhe o público: membros ou só a liderança', async () => {
    await salvar('adm', { publico: 'membros' });
    await sistema(`select agendar_lembretes_cultura('2027-01-11')`);
    const [m] = await doDia('2027-01-11');
    expect(m.publico).toBe('pessoas');
    expect(m.pessoas).toEqual(expect.arrayContaining([p.ana, p.lider, p.adm, p.pastor]));
    expect(m.pessoas).not.toContain(p.visita);

    await salvar('adm', { publico: 'lideranca' });
    await sistema(`select agendar_lembretes_cultura('2027-01-14')`);
    const [l] = await doDia('2027-01-14');
    expect(l).toMatchObject({ publico: 'todos', so_lideranca: true });
    const alvo = (await sistema(`select array_agg(x) a from publico_da_notificacao(
      (select id from notificacoes where origem = 'cultura_frase' and status <> 'cancelada' order by criada_para desc limit 1)) x`))[0].a;
    expect(alvo).toEqual(expect.arrayContaining([p.lider, p.pastor, p.adm]));
    expect(alvo).not.toContain(p.ana);
  });

  it('pausar o envio cancela o que ainda não saiu e para de agendar', async () => {
    await sistema(`select agendar_lembretes_cultura('2027-01-18')`);
    expect(await doDia('2027-01-18')).toHaveLength(1);
    await salvar('adm', { ativo: false, publico: 'todos' });
    expect(await doDia('2027-01-18')).toHaveLength(0);
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-25') n`))[0].n).toBe(0);

    await salvar('adm', { ativo: true, publico: 'todos' });
    expect((await sistema(`select agendar_lembretes_cultura('2027-01-18') n`))[0].n).toBe(1);
  });

  it('anônimo não chama nada', async () => {
    await expect(como(null, `select cultura_da_semana('valor')`)).rejects.toThrow(/permission denied/);
    await expect(como(null, `select lembretes_cultura()`)).rejects.toThrow(/permission denied/);
    await expect(como('ana', `select agendar_lembretes_cultura()`)).rejects.toThrow(/permission denied/);
  });
});
