// Planejamento de eventos: quem cria, prazos, resposta das tarefas, avisos, mudança de data, lista, encerramento e modelos.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';
import { modeloSugerido } from '../src/nucleos/planejamento/regras';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let evento = ''; let plano = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return (await db.query<T>(sql, params)).rows;
}
const rpc = async (quem: string | null, fn: string, ...a: unknown[]) =>
  (await como(quem, `select to_jsonb(${fn}(${a.map((_, i) => `$${i + 1}`).join(', ')})) r`, a.map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : x))))[0].r;
const dia = async (n: number) => (await sistema(`select (hoje_local() + $1::int)::text d`, [n]))[0].d as string;
const novoEvento = async (titulo: string, emDias: number) => (await sistema(`insert into eventos (titulo, proposito, inicio, fim, avisar, criado_por)
  values ($1, 'comunhao', instante_local(hoje_local() + $2::int, '19:30'), instante_local(hoje_local() + $2::int, '21:00'), false, $3) returning id`, [titulo, emDias, p.pastor]))[0].id as string;
const avisos = (pessoa: string, origem = 'planejamento') => sistema(`select titulo, corpo, url from notificacoes where $1::uuid = any (pessoas) and origem = $2 order by criado_em`, [p[pessoa], origem]);
const tarefa = async (titulo: string) => (await rpc('pastor', 'planejamento', plano)).tarefas.find((t: any) => t.titulo === titulo);
const limpar = () => sistema(`delete from notificacoes where origem like 'planejamento%'`);

beforeAll(async () => {
  db = await criarBanco();
  for (const n of ['pastor', 'lider', 'ana', 'beto', 'jovem', 'fora', 'visita']) {
    u[n] = await criarUsuario(db, `${n}@exemplo.com`, `${n[0].toUpperCase()}${n.slice(1)} Teste`);
    p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  }
  await sistema(`update pessoas set nascimento = '1990-01-01', papel = 'membro' where id <> $1`, [p.visita]);
  await sistema(`update pessoas set nascimento = hoje_local() - 16 * 365 where id = $1`, [p.jovem]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) select $1, id, 'lider' from grupos where nome = 'Louvor'`, [p.lider]);
  evento = await novoEvento('Culto da Amizade', 20);
}, 60_000);

describe('Modelos e áreas', () => {
  it('sugere o modelo pelo nome do evento', () => {
    const nomes = ['Culto da Amizade', 'Mutirão', 'Batismo', 'Culto especial', 'Café dos visitantes', 'Dia das Mães ou dos Pais', 'Encontro de fim de semana', 'Encontro de mulheres ou de homens'];
    expect(['Culto da Amizade', 'Mutirão de obras e limpeza', 'Batismo (casa do Luiz)', 'Culto de Páscoa e envio', 'Café dos visitantes', 'Culto do Dia dos Pais', 'Encontro com Deus', 'Culto das Mulheres', 'Reunião de líderes']
      .map((t) => modeloSugerido(t, nomes))).toEqual(['Culto da Amizade', 'Mutirão', 'Batismo', 'Culto especial', 'Café dos visitantes', 'Dia das Mães ou dos Pais', 'Encontro de fim de semana', 'Encontro de mulheres ou de homens', null]);
  });
  it('só pastor muda; menor de idade não é responsável de área', async () => {
    const a = await rpc('pastor', 'ajustes_planejamento');
    expect(a.modelos).toHaveLength(15);
    // Toda área usada nos modelos existe na lista (ou é quem coordena)
    const areas = new Set([...a.areas.map((x: any) => x.nome), 'Responsável do evento']);
    expect(a.modelos.flatMap((m: any) => m.tarefas).filter((t: any) => !areas.has(t.area))).toEqual([]);
    await expect(rpc('lider', 'salvar_areas_planejamento', [])).rejects.toThrow(/Você não pode/);
    await expect(rpc('fora', 'ajustes_planejamento')).rejects.toThrow(/Você não pode/);
    await expect(rpc('pastor', 'salvar_areas_planejamento', [{ nome: 'Mídia', pessoa_id: p.jovem }])).rejects.toThrow(/menos de 18/);
    await rpc('pastor', 'salvar_areas_planejamento', a.areas.map((x: any) => ({ nome: x.nome, pessoa_id: x.nome === 'Recepção' ? p.ana : x.nome === 'Raízes' ? p.beto : null, pessoa_nome: x.nome === 'Estrutura' ? 'Seu Luiz' : null })));
  });
});

describe('Criar', () => {
  it('membro comum e anônimo não criam nem veem', async () => {
    await expect(rpc('ana', 'eventos_para_planejar')).rejects.toThrow(/Você não pode criar/);
    await expect(rpc(null, 'planejamentos')).rejects.toThrow();
    await expect(como('ana', 'select * from planejamento_tarefas')).rejects.toThrow(/permission denied/);
  });
  it('a busca de pessoas traz só adultos e adolescentes membros, e só para quem planeja', async () => {
    const busca = async (quem: string | null, t: string) => (await como(quem, 'select nome from pessoas_para_tarefa($1)', [t])).map((x: any) => x.nome);
    expect(await busca('lider', 'teste')).toEqual(['Ana Teste', 'Beto Teste', 'Fora Teste', 'Jovem Teste', 'Lider Teste', 'Pastor Teste']);
    expect(await busca('lider', 'a')).toEqual([]);
    expect(await busca('ana', 'teste')).toEqual([]);
    await expect(busca(null, 'teste')).rejects.toThrow(/permission denied/);
  });
  it('o modelo traz os prazos, quem cuida de cada área e o que já passou', async () => {
    const { eventos, modelos } = await rpc('lider', 'eventos_para_planejar');
    expect(eventos.find((e: any) => e.id === evento).comum).toBe(false);
    const m = modelos.find((x: any) => x.nome === 'Culto da Amizade');
    const pr = await rpc('lider', 'preparar_planejamento', evento, m.id);
    expect(pr.tarefas).toHaveLength(13);
    expect(pr.tarefas.filter((t: any) => t.passou)).toHaveLength(3); // 45, 30 e 21 dias antes
    const compras = pr.tarefas.find((t: any) => t.titulo === 'Fazer as compras');
    expect([compras.prazo, compras.responsavel.nome]).toEqual([await dia(18), 'Ana Teste']);
    expect(pr.tarefas.find((t: any) => t.area === 'Estrutura').responsavel_nome).toBe('Seu Luiz');
    plano = await rpc('lider', 'criar_planejamento', evento, m.id, p.lider, pr.tarefas.filter((t: any) => !t.passou)
      .map((t: any) => ({ ...t, responsavel_id: t.area === 'Responsável do evento' ? p.lider : t.responsavel?.id })));
    await expect(rpc('pastor', 'criar_planejamento', evento, m.id, p.lider, [])).rejects.toThrow(/já tem um planejamento/);
    const d = await rpc('lider', 'planejamento', plano);
    expect([d.rascunho, d.gere, d.tarefas.length, d.itens.length]).toEqual([true, true, 10, 7]);
    // O que quem cria assume e quem não tem conta já entram como aceitos
    expect(d.tarefas.filter((t: any) => t.aceite === 'aceita').every((t: any) => t.minha || t.responsavel_nome === 'Seu Luiz')).toBe(true);
  });
  it('rascunho: ninguém é avisado nem vê; ao avisar, um aviso por pessoa', async () => {
    expect(await avisos('ana')).toEqual([]);
    expect((await rpc('ana', 'planejamentos')).minhas).toEqual([]);
    await expect(rpc('ana', 'planejamento', plano)).rejects.toThrow(/sendo montado/);
    await expect(rpc('fora', 'planejamento', plano)).rejects.toThrow(/não encontrado/);
    expect(await rpc('lider', 'avisar_equipe_planejamento', plano)).toBe(2);
    expect(await rpc('lider', 'avisar_equipe_planejamento', plano)).toBe(0);
    const a = await avisos('ana');
    expect(a).toHaveLength(1);
    expect(a[0].titulo).toBe('4 tarefas para você');
    expect(a[0].corpo).toMatch(/^Culto da Amizade, \d\d\/\d\d\. Abra/);
    expect(await avisos('lider')).toEqual([]);
    const d = await rpc('ana', 'planejamento', plano); // a equipe vê tudo, mas não muda
    expect([d.gere, d.tarefas.length]).toEqual([false, 10]);
    await expect(rpc('ana', 'apagar_tarefa_planejamento', d.tarefas[0].id)).rejects.toThrow(/Você não pode mudar/);
  });
});

describe('Tarefas', () => {
  it('aceitar, recusar com recado e passar para outra pessoa', async () => {
    const compras = await tarefa('Fazer as compras');
    await expect(rpc('beto', 'responder_tarefa_planejamento', compras.id, true, null)).rejects.toThrow(/não está mais com você/);
    expect((await rpc('ana', 'planejamento_pendentes')).responder).toBe(4);
    await rpc('ana', 'responder_tarefa_planejamento', compras.id, false, 'Vou viajar');
    expect((await avisos('lider')).map((x) => x.titulo)).toEqual(['Ana não consegue fazer uma tarefa']);
    expect((await rpc('lider', 'planejamento_pendentes')).recusadas).toBe(1);
    expect((await rpc('beto', 'planejamento', plano)).tarefas.find((t: any) => t.id === compras.id).recusa).toBeNull();
    expect((await tarefa('Fazer as compras')).recusa).toBe('Vou viajar');
    await expect(rpc('lider', 'salvar_tarefa_planejamento', plano, compras.id, { ...compras, responsavel_id: p.jovem })).rejects.toThrow(/menos de 18/);
    await expect(rpc('lider', 'salvar_tarefa_planejamento', plano, compras.id, { ...compras, responsavel_id: p.visita })).rejects.toThrow(/membro da igreja/);
    await limpar();
    await rpc('lider', 'salvar_tarefa_planejamento', plano, compras.id, { ...compras, responsavel_id: p.beto, ajudantes: [p.jovem, p.beto] });
    expect((await avisos('beto')).map((x) => x.titulo)).toEqual(['Uma tarefa para você']);
    expect((await avisos('jovem')).map((x) => x.titulo)).toEqual(['Contamos com a sua ajuda']);
    const t = await tarefa('Fazer as compras');
    expect([t.aceite, t.recusa, t.ajudantes.map((x: any) => x.nome)]).toEqual(['pendente', null, ['Jovem Teste']]);
    // Mudar só o texto não avisa de novo
    await rpc('lider', 'salvar_tarefa_planejamento', plano, t.id, { ...t, titulo: 'Fazer as compras', detalhe: 'No mercado', responsavel_id: p.beto, ajudantes: [p.jovem] });
    expect(await avisos('beto')).toHaveLength(1);
  });
  it('conclui quem faz, quem ajuda ou quem coordena', async () => {
    const t = await tarefa('Fazer as compras');
    await expect(rpc('ana', 'concluir_tarefa_planejamento', t.id, true)).rejects.toThrow(/Você só pode concluir/);
    await rpc('jovem', 'concluir_tarefa_planejamento', t.id, true);
    expect((await tarefa('Fazer as compras')).feita_por).toBe('Jovem Teste');
    await rpc('beto', 'concluir_tarefa_planejamento', t.id, false);
    expect((await tarefa('Fazer as compras')).feita).toBe(false);
  });
  it('lista de materiais: a equipe inclui e marca; quem é de fora não', async () => {
    await rpc('ana', 'salvar_item_planejamento', plano, null, { nome: 'Toalha de mesa', origem: 'emprestar', quem: 'Josi' });
    const i = (await rpc('ana', 'planejamento', plano)).itens.find((x: any) => x.nome === 'Toalha de mesa');
    await rpc('beto', 'marcar_item_planejamento', i.id, true);
    await expect(rpc('fora', 'marcar_item_planejamento', i.id, false)).rejects.toThrow(/não encontrado/);
    expect((await rpc('ana', 'planejamento', plano)).itens.find((x: any) => x.id === i.id).pronto).toBe(true);
  });
  it('programação do dia em ordem de horário', async () => {
    await rpc('lider', 'salvar_programa_planejamento', plano, [{ hora: '10:00', titulo: 'Café' }, { hora: '08:30', titulo: 'Montar a mesa', quem: 'Ana' }, { hora: '', titulo: 'x' }]);
    expect((await rpc('ana', 'planejamento', plano)).programa.map((x: any) => x.hora)).toEqual(['08:30', '10:00']);
  });
});

describe('Avisos do dia e mudança de data', () => {
  it('2 dias antes, no dia e uma vez só no atraso', async () => {
    await limpar();
    const t = await tarefa('Fazer as compras');
    const por = async (n: number) => {
      await sistema(`update planejamento_tarefas set prazo = hoje_local() + 15 where planejamento_id = $1`, [plano]);
      await sistema(`update planejamento_tarefas set prazo = hoje_local() + $2::int where id = $1`, [t.id, n]);
      await sistema(`delete from notificacoes where origem = 'planejamento_lembrete'`);
      await sistema('select avisos_planejamento()');
      return [await avisos('beto', 'planejamento_lembrete'), await avisos('jovem', 'planejamento_lembrete')].map((x) => x.map((y) => y.titulo));
    };
    await sistema(`update planejamentos set coordenador_id = null`); // sem o resumo de segunda
    expect(await por(2)).toEqual([['Faltam 2 dias: Fazer as compras'], ['Faltam 2 dias: Fazer as compras']]);
    expect(await por(0)).toEqual([['É hoje: Fazer as compras'], ['É hoje: Fazer as compras']]);
    expect(await por(1)).toEqual([[], []]);
    expect(await por(-1)).toEqual([['Passou do prazo: Fazer as compras'], []]);
    expect(await por(-1)).toEqual([[], []]); // já avisou uma vez
    await sistema(`update planejamentos set coordenador_id = $1`, [p.lider]);
    await sistema(`update planejamento_tarefas set atraso_avisado = false, prazo = hoje_local() where planejamento_id = $1`, [plano]);
    await sistema(`delete from notificacoes where origem = 'planejamento_lembrete'`);
    await sistema('select avisos_planejamento()');
    const n = (await sistema(`select count(*)::int n from notificacoes where origem = 'planejamento_lembrete'`))[0].n;
    expect((await avisos('ana', 'planejamento_lembrete'))[0]).toMatchObject({ titulo: 'Suas tarefas dos eventos', corpo: '3 para hoje.' });
    await sistema('select avisos_planejamento()'); // rodar duas vezes no mesmo dia não repete
    expect((await sistema(`select count(*)::int n from notificacoes where origem = 'planejamento_lembrete'`))[0].n).toBe(n);
  });
  it('a data do evento mudou: mover ou manter', async () => {
    await limpar();
    const antes = (await tarefa('Fazer as compras')).prazo;
    await sistema(`update eventos set inicio = inicio + interval '7 days', fim = fim + interval '7 days' where id = $1`, [evento]);
    let d = await rpc('lider', 'planejamento', plano);
    expect(d.data_base).not.toBe(d.data_evento);
    expect((await tarefa('Fazer as compras')).prazo).toBe(antes); // nada muda sozinho
    await rpc('lider', 'ajustar_prazos_planejamento', plano, true);
    expect((await tarefa('Fazer as compras')).prazo).toBe((await sistema(`select ($1::date + 7)::text d`, [antes]))[0].d);
    expect((await avisos('beto')).map((x) => x.titulo)).toEqual(['Os prazos mudaram']);
    await sistema(`update eventos set inicio = inicio - interval '1 day', fim = fim - interval '1 day' where id = $1`, [evento]);
    const depois = (await tarefa('Fazer as compras')).prazo;
    await rpc('lider', 'ajustar_prazos_planejamento', plano, false);
    d = await rpc('lider', 'planejamento', plano);
    expect(d.data_base).toBe(d.data_evento);
    expect((await tarefa('Fazer as compras')).prazo).toBe(depois);
  });
  it('evento cancelado: para de avisar e sai das minhas tarefas', async () => {
    await sistema(`update eventos set cancelado = true where id = $1`, [evento]);
    await sistema(`delete from notificacoes where origem = 'planejamento_lembrete'`);
    await sistema(`update planejamento_tarefas set prazo = hoje_local() where planejamento_id = $1`, [plano]);
    expect((await sistema('select avisos_planejamento() n'))[0].n).toBe(0);
    expect((await rpc('ana', 'planejamentos')).minhas).toEqual([]);
    await sistema(`update eventos set cancelado = false where id = $1`, [evento]);
  });
});

describe('Encerrar e repetir', () => {
  it('só encerra depois do evento; a avaliação aparece na próxima vez', async () => {
    await expect(rpc('lider', 'encerrar_planejamento', plano, true, 'Bom', '')).rejects.toThrow(/ainda não aconteceu/);
    await sistema(`update eventos set inicio = now() - interval '1 day', fim = now() - interval '20 hours' where id = $1`, [evento]);
    await rpc('lider', 'encerrar_planejamento', plano, true, 'A mesa do café', 'Testar o som antes');
    const outro = await novoEvento('Culto da Amizade de setembro', 60);
    const m = (await rpc('lider', 'eventos_para_planejar')).modelos.find((x: any) => x.nome === 'Culto da Amizade');
    expect((await rpc('lider', 'preparar_planejamento', outro, m.id)).ultima.melhorar).toBe('Testar o som antes');
  });
  it('guardar como modelo mantém os dias e a lista', async () => {
    await expect(rpc('lider', 'planejamento_como_modelo', plano, 'Meu modelo')).rejects.toThrow(/Você não pode mudar os modelos/);
    await sistema(`update planejamento_tarefas t set prazo = pl.data_base - 3 from planejamentos pl where pl.id = t.planejamento_id`);
    await rpc('pastor', 'planejamento_como_modelo', plano, 'culto da amizade');
    const m = (await rpc('pastor', 'ajustes_planejamento')).modelos;
    expect(m).toHaveLength(15); // substituiu o de mesmo nome
    const novo = m.find((x: any) => x.nome === 'culto da amizade');
    expect([novo.tarefas.every((t: any) => t.dias === -3), novo.itens.length, novo.programa.length, novo.programa[0].quem]).toEqual([true, 8, 2, undefined]);
  });
  it('dados da pessoa: aparecem na cópia e saem na exclusão', async () => {
    const d = await rpc('beto', 'meus_dados');
    expect(d.tarefas_eventos.length).toBeGreaterThan(0);
    await sistema(`select apagar_dados_pessoa($1, 'Beto Teste')`, [p.beto]);
    expect((await sistema(`select count(*)::int n from planejamento_tarefas where responsavel_id = $1 or $1 = any (ajudantes)`, [p.beto]))[0].n).toBe(0);
    expect((await rpc('pastor', 'ajustes_planejamento')).areas.find((a: any) => a.nome === 'Raízes').pessoa).toBeNull();
  });
  it('apagar leva as tarefas junto; ninguém de fora apaga', async () => {
    await expect(rpc('ana', 'apagar_planejamento', plano)).rejects.toThrow(/Você não pode mudar/);
    await rpc('lider', 'apagar_planejamento', plano);
    expect((await sistema('select count(*)::int n from planejamento_tarefas'))[0].n).toBe(0);
  });
});
