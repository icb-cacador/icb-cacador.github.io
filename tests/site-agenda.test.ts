// Fase 5, Etapa 2: agenda, inscrição pelo site e Grupos da Casa no site público.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { comoSistema, comoUsuario, criarBanco, criarUsuario } from './banco';

let db: PGlite;
let adm: string;
let gestorPessoa: string;
let evGratis: string;
let evPago: string;
let evInterno: string;

const dados = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ nome: 'Ana Souza', celular: '(49) 98888-7777', email: 'ana@exemplo.com', quantidade: 2, aceite: true, ...extra });

beforeAll(async () => {
  db = await criarBanco();
  adm = await criarUsuario(db, 'adm.inicial@icbcacador.com.br', 'ADM Inicial');
  await comoSistema(db);
  gestorPessoa = (await db.query<{ id: string }>(`select id from pessoas where auth_user_id = $1`, [adm])).rows[0].id;
  const novo = async (extra: string) => (await db.query<{ id: string }>(
    `insert into eventos (titulo, proposito, inicio, fim, publico, criado_por, responsavel_id, inscricoes, vagas, no_site ${extra ? ', ' + extra.split('=')[0] : ''})
     values ('Ev', 'comunhao', now() + interval '3 days', now() + interval '3 days 2 hours', 'todos', $1, $1, true, 3, true ${extra ? ', ' + extra.split('=')[1] : ''})
     returning id`, [gestorPessoa])).rows[0].id;
  evGratis = await novo('');
  evPago = await novo('valor_adulto=50');
  evInterno = (await db.query<{ id: string }>(
    `insert into eventos (titulo, proposito, inicio, fim, publico, no_site) values ('Interno', 'comunhao', now() + interval '1 day', now() + interval '1 day 1 hour', 'lideranca', true) returning id`)).rows[0].id;
}, 60_000);

describe('Agenda no site', () => {
  it('mostra só eventos marcados para o site e abertos à igreja toda', async () => {
    await comoUsuario(db, null);
    const a = (await db.query<{ a: any[] }>('select site_agenda() a')).rows[0].a;
    const ids = a.map((e) => e.id);
    expect(ids).toContain(evGratis);
    expect(ids).toContain(evPago);
    expect(ids).not.toContain(evInterno);
    expect(a.find((e) => e.id === evGratis)).toMatchObject({ pelo_site: true, inscricao_aberta: true, vagas_restantes: 3 });
    expect(a.find((e) => e.id === evPago)).toMatchObject({ pelo_site: false });
  });

  it('inscreve pelo site, avisa quem gere e conta nas vagas', async () => {
    await comoUsuario(db, null);
    await db.query('select inscrever_site($1, $2)', [evGratis, dados()]);
    const a = (await db.query<{ a: any[] }>('select site_agenda() a')).rows[0].a;
    expect(a.find((e) => e.id === evGratis).vagas_restantes).toBe(1);
    await comoSistema(db);
    const n = (await db.query<{ n: number }>(`select count(*)::int n from notificacoes where origem = 'inscricao' and $1 = any(pessoas)`, [gestorPessoa])).rows[0].n;
    expect(n).toBe(1);
    await comoUsuario(db, adm);
    const l = (await db.query<{ l: any[] }>('select inscritos_evento($1) l', [evGratis])).rows[0].l;
    expect(l[0]).toMatchObject({ responsavel: 'Ana Souza', celular: '(49) 98888-7777', email: 'ana@exemplo.com', origem: 'site', pagamento: 'gratis' });
    expect(l[0].pessoas).toHaveLength(2);
  });

  it('recusa repetido, sem vaga, sem e-mail, pago e robô', async () => {
    await comoUsuario(db, null);
    await expect(db.query('select inscrever_site($1, $2)', [evGratis, dados({ quantidade: 1 })])).rejects.toThrow(/já está inscrito/);
    await expect(db.query('select inscrever_site($1, $2)', [evGratis, dados({ celular: '49977776666' })])).rejects.toThrow(/vagas/);
    await expect(db.query('select inscrever_site($1, $2)', [evGratis, dados({ celular: '49977776666', email: '' })])).rejects.toThrow(/e-mail/);
    await expect(db.query('select inscrever_site($1, $2)', [evGratis, dados({ nome: 'Ana' })])).rejects.toThrow(/nome completo/);
    await expect(db.query('select inscrever_site($1, $2)', [evPago, dados()])).rejects.toThrow(/pelo app/);
    await expect(db.query('select inscrever_site($1, $2)', [evInterno, dados()])).rejects.toThrow(/não encontrado/);
    await db.query('select inscrever_site($1, $2)', [evGratis, dados({ celular: '49911112222', site: 'robô' })]);
    await comoSistema(db);
    const n = (await db.query<{ n: number }>(`select count(*)::int n from inscricoes where evento_id = $1`, [evGratis])).rows[0].n;
    expect(n).toBe(1);
  });

  it('quem não gere não cancela a inscrição do site', async () => {
    const outro = await criarUsuario(db, 'outra@exemplo.com', 'Outra Pessoa');
    await comoSistema(db);
    const id = (await db.query<{ id: string }>(`select id from inscricoes where evento_id = $1`, [evGratis])).rows[0].id;
    await comoUsuario(db, outro);
    await expect(db.query('select cancelar_inscricao($1)', [id])).rejects.toThrow(/permissão/);
  });

  it('apaga os dados de contato 90 dias depois do evento', async () => {
    await comoSistema(db);
    await db.query(`update eventos set inicio = now() - interval '100 days', fim = now() - interval '100 days' where id = $1`, [evGratis]);
    await db.query('select limpar_inscricoes_site()');
    const r = (await db.query<{ contato_celular: string | null; contato_email: string | null; contato_nome: string }>(
      `select contato_nome, contato_celular, contato_email from inscricoes where evento_id = $1`, [evGratis])).rows[0];
    expect(r).toEqual({ contato_nome: 'Inscrição pelo site', contato_celular: null, contato_email: null });
    const nomes = (await db.query<{ nome: string }>(
      `select distinct ip.nome from inscricao_pessoas ip join inscricoes i on i.id = ip.inscricao_id where i.evento_id = $1`, [evGratis])).rows;
    expect(nomes).toEqual([{ nome: 'Inscrição pelo site' }]);
  });
});

describe('Grupos da Casa no site', () => {
  it('mostra bairro, perfil, dia e horário, sem endereço nem líder; pausados ficam de fora', async () => {
    await comoSistema(db);
    await db.query(`update grupos set bairro_id = (select id from bairros where nome = 'Centro'), dia_semana = 3, horario = '20:00', endereco = 'Rua Secreta, 1'
                     where tipo = 'grupo_da_casa' and nome = 'Alex e Jadhe'`);
    await db.query(`update grupos set status = 'pausado' where tipo = 'grupo_da_casa' and nome = 'Altair e Luiz'`);
    await comoUsuario(db, null);
    const g = (await db.query<{ g: any[] }>('select site_grupos() g')).rows[0].g;
    expect(g).toHaveLength(4);
    expect(g[0]).toMatchObject({ bairro: 'Centro', perfil: 'casais', dia_semana: 3, horario: '20:00', lat: -26.7754 });
    const texto = JSON.stringify(g);
    expect(texto).not.toContain('Secreta');
    expect(texto).not.toContain('Alex');
  });
});
