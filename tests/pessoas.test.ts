// Testes da Fase 1A, Etapa 1: cadastro, família, consentimentos, saúde,
// diretório com privacidade, LGPD e pedidos de entrada em Grupo da Casa.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
const u: Record<string, string> = {}; // auth ids
const p: Record<string, string> = {}; // pessoa ids
let gc: Record<string, string> = {};

async function pessoaId(authId: string) {
  await comoSistema(db);
  const r = await db.query<{ id: string }>('select id from pessoas where auth_user_id = $1', [authId]);
  return r.rows[0].id;
}
async function sistema<T = any>(sql: string, params: unknown[] = []) {
  await comoSistema(db);
  return (await db.query<T>(sql, params)).rows;
}
async function como<T = any>(quem: string | null, sql: string, params: unknown[] = []) {
  await comoUsuario(db, quem ? u[quem] : null);
  return db.query<T>(sql, params);
}

beforeAll(async () => {
  db = await criarBanco();
  u.adm = await criarUsuario(db, 'adm.inicial@icbcacador.com.br', 'Mateus');
  u.pastor = await criarUsuario(db, 'pastor@exemplo.com', 'Caroline');
  u.ana = await criarUsuario(db, 'ana@exemplo.com', 'Ana');
  u.bruno = await criarUsuario(db, 'bruno@exemplo.com', 'Bruno');
  u.carla = await criarUsuario(db, 'carla@exemplo.com', 'Carla');
  u.lider = await criarUsuario(db, 'lider@exemplo.com', 'Líder Alex');
  u.visitante = await criarUsuario(db, 'visitante@exemplo.com', 'Vera Visitante');
  for (const k of Object.keys(u)) p[k] = await pessoaId(u[k]);
  await sistema(`update pessoas set papel = 'pastor' where id = $1`, [p.pastor]);
  await sistema(`update pessoas set papel = 'membro' where id = any($1)`, [[p.ana, p.bruno, p.carla]]);
  await sistema(`update pessoas set papel = 'lider' where id = $1`, [p.lider]);
  const g = await sistema<{ nome: string; id: string }>(`select nome, id from grupos where tipo = 'grupo_da_casa'`);
  gc = Object.fromEntries(g.map((x) => [x.nome, x.id]));
  await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'lider')`, [p.lider, gc['Alex e Jadhe']]);
}, 60_000);

describe('Estrutura inicial', () => {
  it('existe uma rede com os 5 Grupos da Casa e seus perfis', async () => {
    const r = await sistema<{ nome: string; perfil: string; rede: string }>(
      `select g.nome, g.perfil, r.nome rede from grupos g join grupos r on r.id = g.pai_id
       where g.tipo = 'grupo_da_casa' order by g.nome`);
    expect(r).toHaveLength(5);
    expect(r.every((x) => x.rede === 'Grupos da Casa')).toBe(true);
    expect(Object.fromEntries(r.map((x) => [x.nome, x.perfil]))).toMatchObject({
      'Alex e Jadhe': 'casais', 'Glacilda e Shirley': 'diamante', 'Altair e Luiz': 'homens',
      'João e Gisele': 'jovens', 'Edina e Josi': 'mulheres',
    });
  });
  it('a lista de bairros é pública (o cartão do visitante usa sem login)', async () => {
    const r = await como(null, 'select nome from bairros where ativo');
    expect(r.rows.length).toBeGreaterThan(20);
    expect(r.rows.map((x: any) => x.nome)).toContain('Centro');
  });
  it('só o ADM edita bairros', async () => {
    const r = await como('pastor', `update bairros set ordem = 1 where nome = 'Centro'`);
    expect(r.affectedRows).toBe(0);
    const r2 = await como('adm', `insert into bairros (nome) values ('Bairro Novo') returning id`);
    expect(r2.rows).toHaveLength(1);
  });
});

describe('Cadastro (primeiro acesso)', () => {
  it('a pessoa preenche os próprios dados', async () => {
    const bairro = (await sistema<{ id: string }>(`select id from bairros where nome = 'Centro'`))[0].id;
    await como('ana', `update pessoas set celular = '49999990001', nascimento = '1990-03-15', sexo = 'feminino',
      bairro_id = $2, como_conheceu = 'Instagram', cadastro_concluido_em = now() where id = $1`, [p.ana, bairro]);
    const r = await sistema(`select celular, como_conheceu, cadastro_concluido_em from pessoas where id = $1`, [p.ana]);
    expect(r[0].celular).toBe('49999990001');
    expect(r[0].cadastro_concluido_em).not.toBeNull();
  });
  it('sexo e estado civil só aceitam valores válidos', async () => {
    await expect(como('ana', `update pessoas set sexo = 'x' where id = $1`, [p.ana])).rejects.toThrow();
    await expect(como('ana', `update pessoas set estado_civil = 'x' where id = $1`, [p.ana])).rejects.toThrow();
  });
  it('ninguém se marca como criança nem marca a própria exclusão direto', async () => {
    await expect(como('ana', `update pessoas set crianca = true where id = $1`, [p.ana])).rejects.toThrow(/não pode/);
    await expect(como('ana', `update pessoas set exclusao_solicitada_em = now() where id = $1`, [p.ana])).rejects.toThrow(/Pedir exclusão/);
  });
  it('registra o aceite dos termos e da privacidade', async () => {
    await como('ana', `insert into consentimentos (pessoa_id, tipo, aceito, versao) values
      ($1, 'termos', true, '2026-12-07'), ($1, 'privacidade', true, '2026-12-07')`, [p.ana]);
    const r = await como('ana', `select tipo, registrado_por from consentimentos where pessoa_id = $1`, [p.ana]);
    expect(r.rows).toHaveLength(2);
    expect((r.rows[0] as any).registrado_por).toBe(p.ana);
  });
  it('ninguém registra consentimento em nome de outra pessoa adulta', async () => {
    await expect(como('bruno', `insert into consentimentos (pessoa_id, tipo, aceito, meio) values ($1, 'imagem', true, 'responsavel')`, [p.ana]))
      .rejects.toThrow(/row-level security/);
  });
  it('consentimento não pode ser alterado nem apagado (fica o histórico)', async () => {
    await expect(como('ana', `update consentimentos set aceito = false where pessoa_id = $1`, [p.ana])).rejects.toThrow();
    await expect(como('ana', `delete from consentimentos where pessoa_id = $1`, [p.ana])).rejects.toThrow();
  });
  it('o pedido para entrar num GC fica pendente', async () => {
    await como('ana', `insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2)`, [gc['Edina e Josi'], p.ana]);
    const r = await sistema(`select status from grupo_membros where pessoa_id = $1`, [p.ana]);
    expect(r[0].status).toBe('pendente');
  });
  it('ninguém se coloca direto como participante ativo', async () => {
    await expect(como('bruno', `insert into grupo_membros (grupo_id, pessoa_id, status) values ($1, $2, 'ativo')`,
      [gc['Altair e Luiz'], p.bruno])).rejects.toThrow(/row-level security/);
  });
  it('ninguém faz pedido em nome de outra pessoa', async () => {
    await expect(como('bruno', `insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2)`,
      [gc['Altair e Luiz'], p.carla])).rejects.toThrow(/row-level security/);
  });
  it('a pessoa cancela o próprio pedido', async () => {
    await como('carla', `insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2)`, [gc['Edina e Josi'], p.carla]);
    const r = await como('carla', `delete from grupo_membros where pessoa_id = $1`, [p.carla]);
    expect(r.affectedRows).toBe(1);
  });
  it('o líder do GC aprova o pedido; líder de outro GC não', async () => {
    await como('bruno', `insert into grupo_membros (grupo_id, pessoa_id) values ($1, $2)`, [gc['Alex e Jadhe'], p.bruno]);
    await expect(como('lider', `select responder_pedido_grupo($1, $2, true)`, [gc['Edina e Josi'], p.ana]))
      .rejects.toThrow(/liderança/);
    await como('lider', `select responder_pedido_grupo($1, $2, true)`, [gc['Alex e Jadhe'], p.bruno]);
    const r = await sistema(`select status, entrou_em from grupo_membros where pessoa_id = $1`, [p.bruno]);
    expect(r[0].status).toBe('ativo');
    expect(r[0].entrou_em).not.toBeNull();
  });
  it('o supervisor da rede vê os pedidos de todos os GCs', async () => {
    const rede = (await sistema<{ id: string }>(`select id from grupos where tipo = 'rede'`))[0].id;
    await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor')`, [p.adm, rede]);
    await sistema(`update pessoas set papel = 'membro' where id = $1`, [p.carla]);
    // ADM já veria tudo; testamos a regra com a Carla como supervisora
    await sistema(`insert into funcoes (pessoa_id, grupo_id, funcao) values ($1, $2, 'supervisor')`, [p.carla, rede]);
    const r = await como('carla', `select pessoa_id from grupo_membros`);
    expect(r.rows.length).toBeGreaterThanOrEqual(2);
    await como('carla', `select responder_pedido_grupo($1, $2, true)`, [gc['Edina e Josi'], p.ana]);
    expect((await sistema(`select status from grupo_membros where pessoa_id = $1`, [p.ana]))[0].status).toBe('ativo');
    await sistema(`delete from funcoes where pessoa_id = $1`, [p.carla]);
  });
  it('quem participa do GC vê os outros participantes; quem é de fora não vê', async () => {
    await sistema(`insert into grupo_membros (grupo_id, pessoa_id, status) values ($1, $2, 'ativo')`, [gc['Edina e Josi'], p.carla]);
    const r = await como('carla', `select pessoa_id from grupo_membros where grupo_id = $1`, [gc['Edina e Josi']]);
    expect(r.rows.map((x: any) => x.pessoa_id)).toContain(p.ana);
    const fora = await como('bruno', `select pessoa_id from grupo_membros where grupo_id = $1`, [gc['Edina e Josi']]);
    expect(fora.rows).toHaveLength(0);
  });
});

describe('Família', () => {
  let familia: string;
  let filho: string;
  it('cria a família e entra como responsável', async () => {
    familia = (await como('ana', `select criar_familia('Família Silva') f`)).rows[0].f as string;
    const r = await como('ana', `select papel, status from familia_membros where familia_id = $1`, [familia]);
    expect(r.rows).toEqual([{ papel: 'responsavel', status: 'ativo' }]);
  });
  it('não cria uma segunda família', async () => {
    await expect(como('ana', `select criar_familia('Outra')`)).rejects.toThrow(/já faz parte/);
  });
  it('convite ao cônjuge por e-mail desconhecido dá aviso claro', async () => {
    await expect(como('ana', `select convidar_conjuge($1, 'ninguem@exemplo.com')`, [familia])).rejects.toThrow(/Não encontramos/);
  });
  it('quem não é da família não consegue convidar', async () => {
    await expect(como('carla', `select convidar_conjuge($1, 'bruno@exemplo.com')`, [familia])).rejects.toThrow(/não é responsável/);
  });
  it('convida o cônjuge; antes de aceitar ele não vê os dados da família', async () => {
    const nome = (await como('ana', `select convidar_conjuge($1, 'BRUNO@exemplo.com') n`, [familia])).rows[0].n;
    expect(nome).toBe('Bruno');
    const antes = await como('bruno', `select id from pessoas where id = $1`, [p.ana]);
    expect(antes.rows).toHaveLength(0);
    const conv = (await como('bruno', `select minha_familia() m`)).rows[0].m as any;
    expect(conv.convites[0].convidado_por).toBe('Ana');
  });
  it('o cônjuge aceita e os dois passam a se ver', async () => {
    await como('bruno', `select responder_convite_familia($1, true)`, [familia]);
    const r = await como('bruno', `select nome from pessoas where id = $1`, [p.ana]);
    expect(r.rows).toEqual([{ nome: 'Ana' }]);
    const r2 = await como('ana', `select nome from pessoas where id = $1`, [p.bruno]);
    expect(r2.rows).toEqual([{ nome: 'Bruno' }]);
  });
  it('não aceita um terceiro responsável', async () => {
    await expect(como('ana', `select convidar_conjuge($1, 'carla@exemplo.com')`, [familia])).rejects.toThrow(/dois responsáveis/);
  });
  it('cadastra um filho (sem login)', async () => {
    filho = (await como('ana', `select adicionar_filho($1, 'Lucas Souza', '2018-05-10', 'masculino') f`, [familia])).rows[0].f as string;
    const r = await sistema(`select crianca, auth_user_id, papel from pessoas where id = $1`, [filho]);
    expect(r[0]).toMatchObject({ crianca: true, auth_user_id: null });
  });
  it('os dois pais veem e editam o filho', async () => {
    const r = await como('bruno', `update pessoas set nome = 'Lucas Silva' where id = $1`, [filho]);
    expect(r.affectedRows).toBe(1);
    const v = await como('ana', `select nome from pessoas where id = $1`, [filho]);
    expect(v.rows).toEqual([{ nome: 'Lucas Silva' }]);
  });
  it('quem é de fora não vê nem edita o filho', async () => {
    const v = await como('carla', `select id from pessoas where id = $1`, [filho]);
    expect(v.rows).toHaveLength(0);
    const r = await como('carla', `update pessoas set nome = 'X' where id = $1`, [filho]);
    expect(r.affectedRows).toBe(0);
  });
  it('o cônjuge não edita o cadastro do outro adulto', async () => {
    const r = await como('bruno', `update pessoas set nome = 'X' where id = $1`, [p.ana]);
    expect(r.affectedRows).toBe(0);
  });
  it('pais não mudam o papel do filho nem o desativam direto', async () => {
    await expect(como('ana', `update pessoas set papel = 'membro' where id = $1`, [filho])).rejects.toThrow(/permissão/);
    await expect(como('ana', `update pessoas set ativo = false where id = $1`, [filho])).rejects.toThrow(/permissão/);
  });
  it('pais registram o uso de imagem do filho como responsáveis', async () => {
    await como('ana', `insert into consentimentos (pessoa_id, tipo, aceito, meio) values ($1, 'imagem', true, 'responsavel')`, [filho]);
    const r = await como('bruno', `select consentiu($1, 'imagem') ok`, [filho]);
    expect(r.rows[0]).toEqual({ ok: true });
  });
  it('responsáveis autorizados: pais gerem; outros não veem', async () => {
    await como('ana', `insert into responsaveis_autorizados (crianca_id, nome, telefone, parentesco) values ($1, 'Vó Maria', '4999', 'avó')`, [filho]);
    const r = await como('bruno', `select nome from responsaveis_autorizados where crianca_id = $1`, [filho]);
    expect(r.rows).toEqual([{ nome: 'Vó Maria' }]);
    const fora = await como('carla', `select nome from responsaveis_autorizados`);
    expect(fora.rows).toHaveLength(0);
    await expect(como('carla', `insert into responsaveis_autorizados (crianca_id, nome) values ($1, 'Estranho')`, [filho]))
      .rejects.toThrow(/row-level security/);
  });
  it('não se pode adicionar a si mesmo como "responsável autorizado" de si', async () => {
    await expect(como('ana', `insert into responsaveis_autorizados (crianca_id, nome) values ($1, 'Eu')`, [p.ana]))
      .rejects.toThrow(/row-level security/);
  });
  it('o único responsável com filhos não pode sair da família', async () => {
    await como('bruno', `select sair_da_familia($1)`, [familia]);
    await expect(como('ana', `select sair_da_familia($1)`, [familia])).rejects.toThrow(/único responsável/);
    // Bruno volta (para os próximos testes)
    await como('ana', `select convidar_conjuge($1, 'bruno@exemplo.com')`, [familia]);
    await como('bruno', `select responder_convite_familia($1, true)`, [familia]);
  });
  it('remover o filho tira o vínculo e desativa o cadastro', async () => {
    const outro = (await como('ana', `select adicionar_filho($1, 'Bebê Souza', '2025-01-01', '') f`, [familia])).rows[0].f as string;
    await como('bruno', `select remover_filho($1)`, [outro]);
    const r = await sistema(`select ativo from pessoas where id = $1`, [outro]);
    expect(r[0].ativo).toBe(false);
    await expect(como('carla', `select remover_filho($1)`, [filho])).rejects.toThrow(/não é responsável/);
  });
  it('minha_familia() traz membros com nomes', async () => {
    const m = (await como('bruno', `select minha_familia() m`)).rows[0].m as any;
    expect(m.familia.nome).toBe('Família Silva');
    expect(m.membros.map((x: any) => x.nome).sort()).toEqual(['Ana', 'Bruno', 'Lucas Silva']);
  });
});

describe('Saúde (dados sensíveis)', () => {
  it('sem consentimento de saúde não dá para gravar', async () => {
    await expect(como('carla', `insert into pessoa_saude (pessoa_id, alergias) values ($1, 'amendoim')`, [p.carla]))
      .rejects.toThrow(/row-level security/);
  });
  it('com consentimento grava; a auditoria não copia o conteúdo', async () => {
    await como('carla', `insert into consentimentos (pessoa_id, tipo, aceito, versao) values ($1, 'saude', true, '2026-12-07')`, [p.carla]);
    await como('carla', `insert into pessoa_saude (pessoa_id, alergias) values ($1, 'amendoim')`, [p.carla]);
    const a = await sistema(`select dados_depois, detalhe from auditoria where tabela = 'pessoa_saude' order by id desc limit 1`);
    expect(a[0].dados_depois).toBeNull();
    expect(JSON.stringify(a)).not.toContain('amendoim');
  });
  it('outro membro e o líder não veem a saúde de ninguém', async () => {
    for (const k of ['ana', 'lider']) {
      const r = await como(k, `select * from pessoa_saude where pessoa_id = $1`, [p.carla]);
      expect(r.rows).toHaveLength(0);
      await expect(como(k, `select * from ver_saude($1)`, [p.carla])).rejects.toThrow(/permissão/);
    }
  });
  it('o pastor vê pela função ver_saude(), e isso fica registrado', async () => {
    const direto = await como('pastor', `select * from pessoa_saude`);
    expect(direto.rows).toHaveLength(0);
    const r = await como('pastor', `select alergias from ver_saude($1)`, [p.carla]);
    expect(r.rows).toEqual([{ alergias: 'amendoim' }]);
    const a = await sistema(`select pessoa_id from auditoria where acao = 'ver' and tabela = 'pessoa_saude' and registro_id = $1`, [p.carla]);
    expect(a.map((x) => x.pessoa_id)).toContain(p.pastor);
  });
  it('os pais cuidam da saúde do filho com o consentimento deles', async () => {
    const filho = (await sistema(`select id from pessoas where nome = 'Lucas Silva'`))[0].id;
    await como('ana', `insert into consentimentos (pessoa_id, tipo, aceito, meio) values ($1, 'saude', true, 'responsavel')`, [filho]);
    await como('ana', `insert into pessoa_saude (pessoa_id, alergias) values ($1, 'lactose')`, [filho]);
    const r = await como('bruno', `select alergias from pessoa_saude where pessoa_id = $1`, [filho]);
    expect(r.rows).toEqual([{ alergias: 'lactose' }]);
  });
  it('retirar o consentimento apaga os dados de saúde', async () => {
    await como('carla', `insert into consentimentos (pessoa_id, tipo, aceito) values ($1, 'saude', false)`, [p.carla]);
    const r = await sistema(`select 1 from pessoa_saude where pessoa_id = $1`, [p.carla]);
    expect(r).toHaveLength(0);
    expect((await como('carla', `select consentiu($1, 'saude') ok`, [p.carla])).rows[0]).toEqual({ ok: false });
  });
});

describe('Pessoas da igreja (diretório)', () => {
  beforeAll(async () => {
    await sistema(`update pessoas set celular = '4911111', nascimento = '1985-07-20',
      privacidade = '{"telefone": true, "aniversario": true, "bairro": true}' where id = $1`, [p.carla]);
    await sistema(`update pessoas set celular = '4922222', privacidade = '{"telefone": false, "aniversario": false, "bairro": false}' where id = $1`, [p.bruno]);
  });
  const linha = async (quem: string, alvo: string) =>
    ((await como(quem, `select * from diretorio()`)).rows as any[]).find((x) => x.id === alvo);

  it('membro vê nome e GC dos outros', async () => {
    const c = await linha('ana', p.carla);
    expect(c.nome).toBe('Carla');
    expect(c.grupos).toBe('Mulheres · Edina e Josi');
  });
  it('telefone e aniversário aparecem só se a pessoa permitiu', async () => {
    const c = await linha('ana', p.carla);
    expect(c.telefone).toBe('4911111');
    expect(c.aniversario).toBe('20/07');
    const b = await linha('carla', p.bruno);
    expect(b.telefone).toBeNull();
  });
  it('bairro: membro não vê (configuração padrão); líder vê se a pessoa permitiu', async () => {
    expect((await linha('ana', p.carla)).bairro).toBeNull();
    await sistema(`update pessoas set bairro_id = (select id from bairros where nome = 'Berger') where id = $1`, [p.carla]);
    expect((await linha('lider', p.carla)).bairro).toBe('Berger');
  });
  it('visitantes não aparecem para membros e não veem a lista', async () => {
    expect(await linha('ana', p.visitante)).toBeUndefined();
    const r = await como('visitante', `select * from diretorio()`);
    expect(r.rows).toHaveLength(0);
  });
  it('crianças nunca aparecem no diretório', async () => {
    const r = (await como('pastor', `select nome from diretorio()`)).rows.map((x: any) => x.nome);
    expect(r).not.toContain('Lucas Silva');
  });
  it('pastor vê tudo, mesmo o que a pessoa escondeu', async () => {
    const b = await linha('pastor', p.bruno);
    expect(b.telefone).toBe('4922222');
    expect(await linha('pastor', p.visitante)).toBeDefined();
  });
  it('o ADM muda o que cada papel vê', async () => {
    await como('adm', `update configuracoes set valor = jsonb_set(valor, '{papeis,membro,campos}', '["gc"]') where chave = 'diretorio'`);
    expect((await linha('ana', p.carla)).telefone).toBeNull();
    await como('adm', `update configuracoes set valor = jsonb_set(valor, '{papeis,visitante,ver}', 'true') where chave = 'diretorio'`);
    expect((await como('visitante', `select * from diretorio()`)).rows.length).toBeGreaterThan(0);
  });
  it('pastor não muda a configuração do diretório', async () => {
    const r = await como('pastor', `update configuracoes set valor = '{}' where chave = 'diretorio'`);
    expect(r.affectedRows).toBe(0);
  });
  it('anônimo não chama o diretório', async () => {
    await expect(como(null, `select * from diretorio()`)).rejects.toThrow();
  });
});

describe('LGPD', () => {
  it('a pessoa baixa todos os seus dados', async () => {
    const d = (await como('ana', `select meus_dados() d`)).rows[0].d as any;
    expect(d.cadastro.nome).toBe('Ana');
    expect(d.cadastro.auth_user_id).toBeUndefined();
    expect(d.consentimentos.length).toBeGreaterThanOrEqual(2);
    expect(d.familia.length).toBe(3);
    expect(d.grupos[0].grupo).toBe('Edina e Josi');
  });
  it('a pessoa pede (e cancela) a exclusão', async () => {
    await como('carla', `select pedir_exclusao()`);
    expect((await sistema(`select exclusao_solicitada_em from pessoas where id = $1`, [p.carla]))[0].exclusao_solicitada_em).not.toBeNull();
    await como('carla', `select pedir_exclusao(true)`);
    expect((await sistema(`select exclusao_solicitada_em from pessoas where id = $1`, [p.carla]))[0].exclusao_solicitada_em).toBeNull();
  });
  it('pastor não anonimiza; ADM anonimiza e os dados somem', async () => {
    await como('carla', `select pedir_exclusao()`);
    await expect(como('pastor', `select anonimizar_pessoa($1)`, [p.carla])).rejects.toThrow(/permissão/);
    await como('adm', `select anonimizar_pessoa($1)`, [p.carla]);
    const r = await sistema(`select nome, email, celular, ativo, auth_user_id from pessoas where id = $1`, [p.carla]);
    expect(r[0]).toEqual({ nome: 'Cadastro removido', email: null, celular: null, ativo: false, auth_user_id: null });
    expect(await sistema(`select 1 from auth.users where id = $1`, [u.carla])).toHaveLength(0);
    expect(await sistema(`select 1 from grupo_membros where pessoa_id = $1 and saiu_em is null`, [p.carla])).toHaveLength(0);
    const a = await sistema(`select 1 from auditoria where tabela = 'pessoas' and registro_id = $1 and dados_depois::text ilike '%carla%'`, [p.carla]);
    expect(a).toHaveLength(0);
  });
  it('o ADM não anonimiza a si mesmo', async () => {
    await expect(como('adm', `select anonimizar_pessoa($1)`, [p.adm])).rejects.toThrow(/próprio/);
  });
  it('a marca de "modo sistema" não pode ser usada pelo app', async () => {
    await expect(como('ana', `select modo_sistema()`)).rejects.toThrow(/permission denied/);
  });
});
