// Testes da Fase 1A, Etapa 2: Grupos da Casa e Ministérios.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {};
const p: Record<string, string> = {};
let gc: Record<string, string> = {};
let min: Record<string, string> = {};
let rede = '';

async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string, sql: string, params: unknown[] = []) {
  await comoUsuario(db, u[quem]);
  return db.query<T>(sql, params);
}
/** Chama uma RPC que devolve jsonb e retorna o valor. */
async function rpc(quem: string, fn: string, ...args: unknown[]) {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  const r = await como<{ r: any }>(quem, `select ${fn}(${ph}) as r`, args);
  return r.rows[0].r;
}
const vigente = async (pessoa: string) => (await sistema<{ nome: string; status: string }>(
  `select g.nome, gm.status from grupo_membros gm join grupos g on g.id = gm.grupo_id
    where gm.pessoa_id = $1 and gm.saiu_em is null and g.tipo = 'grupo_da_casa'`, [pessoa]));
const temFuncao = async (pessoa: string, grupo: string, funcao: string) => (await sistema(
  `select 1 from funcoes where pessoa_id = $1 and grupo_id = $2 and funcao = $3
     and inicio <= current_date and (fim is null or fim >= current_date)`, [pessoa, grupo, funcao])).length > 0;

beforeAll(async () => {
  db = await criarBanco();
  const nomes = ['adm', 'pastor', 'sup', 'lider', 'lider2', 'ana', 'bruno', 'carla', 'davi', 'eva', 'fabio', 'gil'];
  for (const n of nomes) u[n] = await criarUsuario(db, `${n}@exemplo.com`, n[0].toUpperCase() + n.slice(1));
  for (const n of nomes) p[n] = (await sistema('select id from pessoas where auth_user_id = $1', [u[n]]))[0].id;
  await sistema(`update pessoas set papel = 'adm' where id = $1`, [p.adm]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'lider' where id = any($1)`, [[p.sup, p.lider, p.lider2]]);
  await sistema(`update pessoas set papel = 'membro' where id = any($1)`, [[p.ana, p.bruno, p.carla, p.davi, p.eva, p.fabio, p.gil]]);
  gc = Object.fromEntries((await sistema(`select nome, id from grupos where tipo = 'grupo_da_casa'`)).map((x) => [x.nome, x.id]));
  min = Object.fromEntries((await sistema(`select nome, id from grupos where tipo = 'ministerio'`)).map((x) => [x.nome, x.id]));
  rede = (await sistema(`select id from grupos where tipo = 'rede'`))[0].id;
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor')`, [p.sup, rede]);
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider'), ($3, $4, 'lider')`,
    [p.lider, gc['Alex e Jadhe'], p.lider2, gc['Edina e Josi']]);
  await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status) values ($1, $2, 'ativo'), ($3, $4, 'ativo')`,
    [gc['Alex e Jadhe'], p.lider, gc['Edina e Josi'], p.lider2]);
  await sistema(`update grupos set endereco = 'Rua das Flores, 100', dia_semana = 4, horario = '20:00' where id = $1`, [gc['Alex e Jadhe']]);
}, 60_000);

describe('Estrutura', () => {
  it('existem os ministérios Raízes, Louvor, Kids, Adoração e Limpeza com suas atuações', async () => {
    expect(Object.keys(min).sort()).toEqual(['Adoração', 'Kids', 'Limpeza', 'Louvor', 'Raízes']);
    const l = await sistema(`select atuacoes from grupos where id = $1`, [min.Louvor]);
    expect(l[0].atuacoes).toContain('Violão');
  });
  it('a lista de grupos mostra GCs e ministérios com a liderança', async () => {
    const r = await rpc('ana', 'grupos_lista');
    expect(r).toHaveLength(10); // 5 GCs + 5 ministérios
    const alex = r.find((g: any) => g.nome === 'Alex e Jadhe');
    expect(alex.lideres[0].nome).toBe('Lider');
    expect(alex.horario).toBe('20:00');
    expect(alex.pendentes).toBeNull(); // quem não lidera não vê pendentes
    expect(alex.posso_gerir).toBe(false);
    expect(await rpc('ana', 'grupos_lista', 'ministerio')).toHaveLength(5);
  });
  it('o endereço do GC não pode ser lido direto da tabela', async () => {
    await expect(como('ana', `select endereco from grupos`)).rejects.toThrow(/permission denied/);
    const r = await como('ana', `select nome, horario from grupos where id = $1`, [gc['Alex e Jadhe']]);
    expect(r.rows).toHaveLength(1);
  });
  it('quem não participa vê o grupo, mas não o endereço nem os participantes', async () => {
    const d = await rpc('ana', 'grupo_detalhe', gc['Alex e Jadhe']);
    expect(d.grupo.nome).toBe('Alex e Jadhe');
    expect(d.grupo.endereco).toBeNull();
    expect(d.participantes).toBeNull();
    expect(d.pendentes).toBeNull();
  });
  it('ninguém altera participações direto na tabela', async () => {
    await expect(como('lider', `update grupo_membros set status = 'ativo'`)).rejects.toThrow(/permission denied/);
  });
});

describe('Pedidos de entrada', () => {
  it('a pessoa pede para entrar e fica pendente', async () => {
    await rpc('ana', 'pedir_entrada_grupo', gc['Alex e Jadhe']);
    expect(await vigente(p.ana)).toEqual([{ nome: 'Alex e Jadhe', status: 'pendente' }]);
    const r = await rpc('ana', 'grupos_lista', 'grupo_da_casa');
    expect(r.find((g: any) => g.nome === 'Alex e Jadhe').meu_status).toBe('pendente');
  });
  it('um novo pedido de GC substitui o anterior', async () => {
    await rpc('ana', 'pedir_entrada_grupo', gc['Edina e Josi']);
    expect(await vigente(p.ana)).toEqual([{ nome: 'Edina e Josi', status: 'pendente' }]);
  });
  it('o líder vê e responde os pedidos do seu GC, não de outro', async () => {
    const d = await rpc('lider2', 'grupo_detalhe', gc['Edina e Josi']);
    expect(d.posso_gerir).toBe(true);
    expect(d.pendentes.map((x: any) => x.nome)).toEqual(['Ana']);
    await expect(rpc('lider', 'responder_pedido_grupo', gc['Edina e Josi'], p.ana, true)).rejects.toThrow(/liderança/);
    await rpc('lider2', 'responder_pedido_grupo', gc['Edina e Josi'], p.ana, true);
    expect(await vigente(p.ana)).toEqual([{ nome: 'Edina e Josi', status: 'ativo' }]);
  });
  it('recusar apaga o pedido', async () => {
    await rpc('bruno', 'pedir_entrada_grupo', gc['Edina e Josi']);
    await rpc('lider2', 'responder_pedido_grupo', gc['Edina e Josi'], p.bruno, false);
    expect(await vigente(p.bruno)).toEqual([]);
  });
  it('o supervisor da rede responde pedidos de qualquer GC da rede', async () => {
    await rpc('bruno', 'pedir_entrada_grupo', gc['Alex e Jadhe']);
    const lista = await rpc('sup', 'grupos_lista', 'grupo_da_casa');
    expect(lista.find((g: any) => g.nome === 'Alex e Jadhe').pendentes).toBe(1);
    await rpc('sup', 'responder_pedido_grupo', gc['Alex e Jadhe'], p.bruno, true);
    expect(await vigente(p.bruno)).toEqual([{ nome: 'Alex e Jadhe', status: 'ativo' }]);
  });
  it('entrar em outro GC encerra a participação anterior (histórico mantido)', async () => {
    await rpc('lider2', 'adicionar_ao_grupo', gc['Edina e Josi'], p.bruno);
    expect(await vigente(p.bruno)).toEqual([{ nome: 'Edina e Josi', status: 'ativo' }]);
    const hist = await sistema(`select saiu_em from grupo_membros where pessoa_id = $1 and grupo_id = $2`, [p.bruno, gc['Alex e Jadhe']]);
    expect(hist[0].saiu_em).not.toBeNull();
  });
  it('a pessoa sai do grupo sozinha', async () => {
    await rpc('bruno', 'sair_do_grupo', gc['Edina e Josi']);
    expect(await vigente(p.bruno)).toEqual([]);
  });
  it('crianças não entram em grupos de adultos', async () => {
    const c = (await sistema(`insert into pessoas (nome, crianca) values ('Pequeno', true) returning id`))[0].id;
    await expect(rpc('lider', 'adicionar_ao_grupo', gc['Alex e Jadhe'], c)).rejects.toThrow(/Crianças/);
  });
});

describe('Participantes e privacidade', () => {
  it('participante vê endereço e colegas; o celular só se a pessoa permitir', async () => {
    await rpc('lider', 'adicionar_ao_grupo', gc['Alex e Jadhe'], p.carla);
    await rpc('lider', 'adicionar_ao_grupo', gc['Alex e Jadhe'], p.davi);
    await sistema(`update pessoas set celular = '(49) 99999-1111', privacidade = '{"telefone": false}' where id = $1`, [p.davi]);
    await sistema(`update pessoas set celular = '(49) 99999-2222', privacidade = '{"telefone": true}' where id = $1`, [p.carla]);
    const d = await rpc('carla', 'grupo_detalhe', gc['Alex e Jadhe']);
    expect(d.grupo.endereco).toBe('Rua das Flores, 100');
    const davi = d.participantes.find((x: any) => x.nome === 'Davi');
    expect(davi.telefone).toBeNull();
    const doLider = await rpc('lider', 'grupo_detalhe', gc['Alex e Jadhe']);
    expect(doLider.participantes.find((x: any) => x.nome === 'Davi').telefone).toBe('(49) 99999-1111');
  });
  it('o líder remove um participante', async () => {
    await rpc('lider', 'remover_do_grupo', gc['Alex e Jadhe'], p.davi);
    expect(await vigente(p.davi)).toEqual([]);
    await expect(rpc('carla', 'remover_do_grupo', gc['Alex e Jadhe'], p.lider)).rejects.toThrow(/liderança/);
  });
});

describe('Liderança', () => {
  it('o supervisor define o colíder; ele passa a participar do GC', async () => {
    await rpc('sup', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.eva, 'colider', true);
    expect(await temFuncao(p.eva, gc['Alex e Jadhe'], 'colider')).toBe(true);
    expect(await vigente(p.eva)).toEqual([{ nome: 'Alex e Jadhe', status: 'ativo' }]);
  });
  it('o líder define anfitrião e líder em treinamento, mas não colíder', async () => {
    await rpc('lider', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.carla, 'anfitriao', true);
    expect(await temFuncao(p.carla, gc['Alex e Jadhe'], 'anfitriao')).toBe(true);
    await expect(rpc('lider', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.carla, 'colider', true)).rejects.toThrow(/permissão/);
  });
  it('membro não mexe na liderança', async () => {
    await expect(rpc('carla', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.carla, 'lider', true)).rejects.toThrow(/permissão/);
  });
  it('função inválida para o tipo de grupo é recusada', async () => {
    await expect(rpc('adm', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.carla, 'supervisor', true)).rejects.toThrow(/inválida/);
  });
  it('tirar a função encerra (no mesmo dia, apaga)', async () => {
    await rpc('lider', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.carla, 'anfitriao', false);
    expect(await temFuncao(p.carla, gc['Alex e Jadhe'], 'anfitriao')).toBe(false);
  });
  it('funções antigas recebem data de fim (histórico)', async () => {
    await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao, inicio) values ($1, $2, 'lider_treinamento', current_date - 30)`,
      [p.carla, gc['Alex e Jadhe']]);
    await rpc('lider', 'definir_funcao_grupo', gc['Alex e Jadhe'], p.carla, 'lider_treinamento', false);
    const r = await sistema(`select fim from funcoes where pessoa_id = $1 and funcao = 'lider_treinamento'`, [p.carla]);
    expect(r).toHaveLength(1);
    expect(r[0].fim).not.toBeNull();
  });
  it('quem sai do GC perde as funções que tinha nele', async () => {
    await rpc('sup', 'definir_funcao_grupo', gc['Edina e Josi'], p.fabio, 'anfitriao', true);
    await rpc('fabio', 'sair_do_grupo', gc['Edina e Josi']);
    expect(await temFuncao(p.fabio, gc['Edina e Josi'], 'anfitriao')).toBe(false);
  });
  it('a liderança aparece no detalhe do grupo', async () => {
    const d = await rpc('ana', 'grupo_detalhe', gc['Alex e Jadhe']);
    expect(d.lideranca.map((x: any) => x.funcao)).toEqual(['lider', 'colider']);
  });
});

describe('Editar e criar', () => {
  it('o líder edita dia, horário e endereço; não o nome', async () => {
    await rpc('lider', 'editar_grupo', gc['Alex e Jadhe'], JSON.stringify({ dia_semana: '5', horario: '19:30', endereco: 'Rua Nova, 2' }));
    const r = await sistema(`select dia_semana, horario::text, endereco from grupos where id = $1`, [gc['Alex e Jadhe']]);
    expect(r[0]).toEqual({ dia_semana: 5, horario: '19:30:00', endereco: 'Rua Nova, 2' });
    await expect(rpc('lider', 'editar_grupo', gc['Alex e Jadhe'], JSON.stringify({ nome: 'Outro' }))).rejects.toThrow(/gestão/);
  });
  it('o supervisor renomeia um GC da rede; membro não edita nada', async () => {
    await rpc('sup', 'editar_grupo', gc['Alex e Jadhe'], JSON.stringify({ nome: 'Alex e Jadhe' }));
    await expect(rpc('carla', 'editar_grupo', gc['Alex e Jadhe'], JSON.stringify({ horario: '18:00' }))).rejects.toThrow(/permissão/);
  });
  it('o supervisor cria um GC na sua rede; ministérios só a gestão', async () => {
    const id = await rpc('sup', 'criar_grupo', 'grupo_da_casa', 'Novo GC', rede, 'jovens');
    expect((await sistema(`select perfil, pai_id from grupos where id = $1`, [id]))[0]).toEqual({ perfil: 'jovens', pai_id: rede });
    await expect(rpc('sup', 'criar_grupo', 'ministerio', 'Mídia', null, null)).rejects.toThrow(/permissão/);
    await expect(rpc('carla', 'criar_grupo', 'grupo_da_casa', 'X', rede, null)).rejects.toThrow(/permissão/);
    const m = await rpc('adm', 'criar_grupo', 'ministerio', 'Mídia', null, null);
    await rpc('adm', 'editar_grupo', m, JSON.stringify({ atuacoes: ['Fotografia', 'Vídeo', ' '] }));
    expect((await sistema(`select atuacoes from grupos where id = $1`, [m]))[0].atuacoes.sort()).toEqual(['Fotografia', 'Vídeo']);
  });
});

describe('Ministérios', () => {
  it('a pessoa participa de um GC e de ministérios ao mesmo tempo', async () => {
    await rpc('carla', 'pedir_entrada_grupo', min.Louvor);
    await rpc('adm', 'responder_pedido_grupo', min.Louvor, p.carla, true);
    expect(await vigente(p.carla)).toEqual([{ nome: 'Alex e Jadhe', status: 'ativo' }]);
    const m = await sistema(`select status from grupo_membros where grupo_id = $1 and pessoa_id = $2`, [min.Louvor, p.carla]);
    expect(m[0].status).toBe('ativo');
  });
  it('o líder do ministério define as atuações, só da lista', async () => {
    await rpc('adm', 'definir_funcao_grupo', min.Louvor, p.gil, 'lider', true);
    await rpc('gil', 'definir_atuacoes', min.Louvor, p.carla, '{Vocal,Violão}');
    const d = await rpc('gil', 'grupo_detalhe', min.Louvor);
    expect(d.participantes.find((x: any) => x.nome === 'Carla').atuacoes).toEqual(['Vocal', 'Violão']);
    await expect(rpc('gil', 'definir_atuacoes', min.Louvor, p.carla, '{Malabarismo}')).rejects.toThrow(/fora da lista/);
    await expect(rpc('carla', 'definir_atuacoes', min.Louvor, p.carla, '{Vocal}')).rejects.toThrow(/liderança/);
  });
});

describe('Multiplicação', () => {
  it('só o supervisor ou a gestão multiplicam', async () => {
    await expect(rpc('lider', 'multiplicar_grupo', gc['Alex e Jadhe'], 'Novo', `{${p.carla}}`, p.carla)).rejects.toThrow(/supervisor/);
  });
  it('valida líder, participantes e que alguém fique', async () => {
    await expect(rpc('sup', 'multiplicar_grupo', gc['Alex e Jadhe'], 'Novo', `{${p.carla}}`, p.eva)).rejects.toThrow(/líder do novo grupo/);
    await expect(rpc('sup', 'multiplicar_grupo', gc['Alex e Jadhe'], 'Novo', `{${p.ana}}`, p.ana)).rejects.toThrow(/Só participantes/);
  });
  it('cria o novo GC, leva as pessoas e mantém o histórico', async () => {
    await rpc('lider', 'editar_grupo', gc['Alex e Jadhe'], JSON.stringify({ status: 'multiplicando' }));
    const novo = await rpc('sup', 'multiplicar_grupo', gc['Alex e Jadhe'], 'Eva e Carla', `{${p.carla},${p.eva}}`, p.eva);
    const g = (await sistema(`select nome, perfil, origem_id, pai_id, dia_semana from grupos where id = $1`, [novo]))[0];
    expect(g).toMatchObject({ nome: 'Eva e Carla', perfil: 'casais', origem_id: gc['Alex e Jadhe'], pai_id: rede, dia_semana: 5 });
    expect(await vigente(p.carla)).toEqual([{ nome: 'Eva e Carla', status: 'ativo' }]);
    expect(await temFuncao(p.eva, novo, 'lider')).toBe(true);
    expect(await temFuncao(p.eva, gc['Alex e Jadhe'], 'colider')).toBe(false); // deixou a função no grupo de origem
    const antigo = await sistema(`select status from grupos where id = $1`, [gc['Alex e Jadhe']]);
    expect(antigo[0].status).toBe('aberto');
    const d = await rpc('lider', 'grupo_detalhe', gc['Alex e Jadhe']);
    expect(d.grupo.filhos.map((x: any) => x.nome)).toEqual(['Eva e Carla']);
    // Carla continua no Louvor
    expect((await sistema(`select 1 from grupo_membros where grupo_id = $1 and pessoa_id = $2 and saiu_em is null`, [min.Louvor, p.carla]))).toHaveLength(1);
  });
});

describe('Pessoas sem Grupo da Casa', () => {
  it('o supervisor e a pastora veem a lista; membro e líder de GC não', async () => {
    const r = await como('sup', `select nome, pedido from pessoas_sem_gc()`);
    const nomes = r.rows.map((x: any) => x.nome);
    expect(nomes).toContain('Bruno');
    expect(nomes).not.toContain('Ana');
    await como('pastor', `select * from pessoas_sem_gc()`);
    await expect(como('carla', `select * from pessoas_sem_gc()`)).rejects.toThrow(/permissão/);
    await expect(como('lider', `select * from pessoas_sem_gc()`)).rejects.toThrow(/permissão/);
  });
  it('mostra o pedido pendente, quando houver', async () => {
    await rpc('bruno', 'pedir_entrada_grupo', gc['Altair e Luiz']);
    const r = await como('sup', `select pedido from pessoas_sem_gc() where nome = 'Bruno'`);
    expect(r.rows[0].pedido).toBe('Altair e Luiz');
  });
  it('buscar pessoas: liderança sim, membro não', async () => {
    const r = await como('lider', `select nome, gc from buscar_pessoas('an')`);
    expect(r.rows.find((x: any) => x.nome === 'Ana').gc).toBe('Edina e Josi');
    await expect(como('ana', `select * from buscar_pessoas('br')`)).rejects.toThrow(/permissão/);
  });
});
