// Escalas (N6): minhas escalas (confirmar, não posso, trocas, dias em que não posso), escala do mês de cada
// ministério (gerar automático, ajustar, publicar, funções), roteiro do culto (sequência, responsáveis e músicas)
// e manual do ministério.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nivelPapel } from '../base/sessao';
import { supabase } from '../base/supabase';
import { diaLocal, hojeLocal, horaLocal, quandoEvento, somarDias } from '../agenda/agenda';

type Status = 'pendente' | 'confirmado' | 'recusou';
interface MinhaEscala {
  id: string; funcao: string; grupo: string; grupo_id: string; evento_id: string | null; titulo: string;
  inicio: string | null; data: string; status: Status; instrucoes: string;
  troca: { id: string; status: 'aberta' | 'aceita'; substituto: string | null } | null;
  colegas: { nome: string; funcao: string }[];
}
interface TrocaLista { troca_id: string; funcao: string; grupo: string; quando: string; pedido_por: string; substituto?: string; motivo: string }
interface Minhas {
  escalas: MinhaEscala[]; posso_assumir: TrocaLista[]; aprovar: TrocaLista[];
  ministerios: { id: string; nome: string; gere: boolean }[];
}
interface Funcao {
  id: string; nome: string; atuacao: string | null; quantidade: number; quando: 'cultos' | 'dia'; dias: number[];
  momentos: string[]; define: 'lider' | 'pastores'; instrucoes: string; posso: boolean; monta_repertorio?: boolean;
}
interface PessoaVaga { escala_id: string; pessoa_id: string; nome: string; status: Status; motivo: string | null; publicada: boolean; troca: string | null }
interface Vaga { funcao_id: string; evento_id: string | null; data: string; inicio: string; titulo: string; pessoas: PessoaVaga[] }
interface PessoaEscalavel { id: string; nome: string; funcoes: string[]; vezes: number; indisponivel: { de: string; ate: string; motivo: string }[] }
interface EscalaMes { gere: boolean; pastor: boolean; funcoes: Funcao[]; vagas: Vaga[]; rascunho: number; pessoas: PessoaEscalavel[] | null }

export const MOMENTOS: [string, string][] = [['chegada', 'Chegada'], ['louvor', 'Louvor'], ['palavra', 'Palavra'], ['final', 'Encerramento']];
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const STATUS: Record<Status, [string, string]> = {
  pendente: ['A confirmar', 'selo-pendente'], confirmado: ['Confirmado', 'selo-ok'], recusou: ['Não vai', 'selo-nao'],
};

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const executar = (fn: () => Promise<unknown>, ok: string | null, depois: () => unknown) => async (ev?: Event) => {
  const b = ev?.currentTarget as HTMLButtonElement | undefined;
  if (b) b.disabled = true;
  try {
    await fn();
    if (ok) avisar(ok);
    await depois();
  } catch (e) {
    if (b) b.disabled = false;
    if ((e as { cancelado?: boolean }).cancelado) return;
    avisar(mensagemDeErro(e), 'erro');
  }
};
/** "sáb, 12/12" a partir de AAAA-MM-DD */
const diaCurto = (data: string) => new Date(data.slice(0, 10) + 'T12:00:00Z')
  .toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).replace('.', '');
const quandoEscala = (e: { inicio: string | null; data: string }) =>
  e.inicio ? `${diaCurto(diaLocal(e.inicio))} às ${horaLocal(e.inicio)}` : diaCurto(e.data);
/** "Mateus V.": primeiro nome e a inicial do último sobrenome */
const nomeCurto = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };
const queryMes = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('mes');
const nomeMes = (mes: string) => {
  const t = new Date(mes + '-01T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const somarMes = (mes: string, n: number) => {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const souMembro = () => nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('membro');
const carregando = (alvo: HTMLElement) => trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));

// =====================================================================
// Minhas escalas
// =====================================================================
export async function telaMinhasEscalas(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let m: Minhas;
  let indisp: { id: string; de: string; ate: string; motivo: string }[];
  try {
    const [a, b] = await Promise.all([
      rpc<Minhas>('minhas_escalas'),
      supabase.from('indisponibilidades').select('id, de, ate, motivo').gte('ate', hojeLocal()).order('de'),
    ]);
    m = a;
    indisp = (b.data ?? []) as typeof indisp;
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaMinhasEscalas(alvo);

  const aprovar = m.aprovar.length > 0 && h('section', { class: 'cartao cartao-borda' },
    h('h2', null, `Trocas para aprovar (${m.aprovar.length})`),
    h('ul', { class: 'lista-simples' }, m.aprovar.map((t) => h('li', null,
      h('span', null, h('strong', null, `${t.substituto} no lugar de ${t.pedido_por}`),
        h('small', { class: 'pequeno' }, `${t.grupo} · ${t.funcao} · ${t.quando}`), t.motivo && h('small', { class: 'pequeno' }, `Motivo: ${t.motivo}`)),
      h('span', { class: 'linha-botoes' },
        h('button', { class: 'botao botao-primario', type: 'button', onclick: executar(() => rpc('decidir_troca', { p_troca: t.troca_id, p_aprovar: true }), 'Troca aprovada. Os dois recebem um aviso.', recarregar) }, 'Aprovar'),
        h('button', { class: 'botao-link perigo', type: 'button', onclick: executar(() => rpc('decidir_troca', { p_troca: t.troca_id, p_aprovar: false }), 'Troca recusada.', recarregar) }, 'Recusar')),
    ))));

  const assumir = m.posso_assumir.length > 0 && h('section', { class: 'cartao cartao-borda' },
    h('h2', null, 'Alguém precisa de troca'),
    h('ul', { class: 'lista-simples' }, m.posso_assumir.map((t) => h('li', null,
      h('span', null, h('strong', null, `${t.funcao} · ${t.quando}`),
        h('small', { class: 'pequeno' }, `${t.pedido_por} (${t.grupo})${t.motivo ? ` · ${t.motivo}` : ''}`)),
      h('button', { class: 'botao botao-secundario', type: 'button',
        onclick: executar(() => rpc('aceitar_troca', { p_troca: t.troca_id }), 'Obrigado! A liderança vai confirmar a troca.', recarregar) }, 'Eu assumo'),
    ))));

  const cartaoEscala = (e: MinhaEscala) => {
    const [rotulo, classe] = STATUS[e.status];
    const naoPosso = executar(async () => {
      const motivo = prompt('Não pode servir nesta data? Conte o motivo para a liderança (opcional):');
      if (motivo === null) throw Object.assign(new Error(''), { cancelado: true });
      await rpc('responder_escala', { p_escala: e.id, p_confirmar: false, p_motivo: motivo });
    }, 'A liderança foi avisada.', recarregar);
    return h('li', { class: `cartao escala-item escala-${e.status}` },
      h('div', { class: 'linha' },
        h('span', null, h('strong', null, e.funcao), h('small', { class: 'pequeno' }, ` · ${e.grupo}`)),
        h('span', { class: `selo ${classe}` }, rotulo)),
      h('p', { class: 'escala-quando' }, icone('relogio', 18), h('span', null, e.evento_id ? `${e.titulo} · ${quandoEscala(e)}` : quandoEscala(e))),
      e.colegas.length > 0 && h('p', { class: 'pequeno' }, 'Com ', e.colegas.map((c) => `${nomeCurto(c.nome)} (${c.funcao})`).join(', ')),
      e.troca && h('p', { class: 'nota' }, e.troca.status === 'aceita'
        ? `${e.troca.substituto} aceitou assumir. Falta a liderança aprovar.`
        : 'Você pediu troca. Falta alguém da mesma função aceitar e a liderança aprovar.',
        ' ', h('button', { class: 'botao-link perigo', type: 'button',
          onclick: executar(() => rpc('cancelar_troca', { p_troca: e.troca!.id }), 'Pedido de troca cancelado.', recarregar) }, 'Cancelar pedido')),
      e.instrucoes && h('details', { class: 'escala-instrucoes' }, h('summary', null, 'Instruções'), h('p', null, e.instrucoes)),
      h('div', { class: 'linha linha-esquerda' },
        e.status === 'pendente' && h('button', { class: 'botao botao-primario', type: 'button',
          onclick: executar(() => rpc('responder_escala', { p_escala: e.id, p_confirmar: true }), 'Confirmado. Obrigado por servir!', recarregar) }, 'Confirmar'),
        e.status === 'recusou' && h('button', { class: 'botao botao-secundario', type: 'button',
          onclick: executar(() => rpc('responder_escala', { p_escala: e.id, p_confirmar: true }), 'Que bom! Confirmado.', recarregar) }, 'Posso, sim'),
        e.status !== 'recusou' && !e.troca && h('button', { class: 'botao botao-secundario', type: 'button',
          onclick: executar(async () => {
            const motivo = prompt('Pedir troca: quem serve na mesma função recebe um aviso (se ninguém estiver livre, a liderança). Motivo (opcional):');
            if (motivo === null) throw Object.assign(new Error(''), { cancelado: true });
            await rpc('pedir_troca', { p_escala: e.id, p_motivo: motivo });
          }, 'Pedido de troca enviado. Você continua na escala até a troca ser aprovada.', recarregar) }, 'Pedir troca'),
        e.evento_id && e.grupo.toLowerCase() === 'louvor' && h('a', { class: 'botao botao-secundario', href: `#/louvor/culto/${e.evento_id}` }, icone('musica', 18), 'Repertório'),
        e.evento_id && h('a', { class: 'botao-link', href: `#/agenda/${e.evento_id}/roteiro` }, 'Roteiro do culto'),
        e.status !== 'recusou' && h('button', { class: 'botao-link perigo', type: 'button', onclick: naoPosso }, 'Não posso')),
    );
  };

  const minhas = h('section', null,
    h('h2', { class: 'titulo-secao' }, 'Próximas escalas'),
    m.escalas.length
      ? h('ul', { class: 'lista-escalas' }, m.escalas.map(cartaoEscala))
      : h('p', { class: 'cartao pequeno' }, 'Você não está em nenhuma escala publicada.'));

  const de = h('input', { type: 'date', min: hojeLocal(), required: true }) as HTMLInputElement;
  const ate = h('input', { type: 'date', min: hojeLocal() }) as HTMLInputElement;
  const motivo = h('input', { type: 'text', maxlength: 200, placeholder: 'Ex.: viagem, plantão' }) as HTMLInputElement;
  de.addEventListener('change', () => { if (!ate.value || ate.value < de.value) ate.value = de.value; ate.min = de.value; });
  const indisponivel = h('section', { class: 'cartao' },
    h('h2', null, 'Dias em que não posso servir'),
    h('p', { class: 'ajuda' }, 'A escala automática não coloca você nesses dias.'),
    indisp.length > 0 && h('ul', { class: 'lista-simples' }, indisp.map((i) => h('li', null,
      h('span', null, h('strong', null, i.de === i.ate ? diaCurto(i.de) : `${diaCurto(i.de)} a ${diaCurto(i.ate)}`), i.motivo && h('small', { class: 'pequeno' }, i.motivo)),
      h('button', { class: 'botao-link perigo', type: 'button',
        onclick: executar(async () => { const r = await supabase.from('indisponibilidades').delete().eq('id', i.id); if (r.error) throw r.error; }, null, recarregar) }, 'Apagar')))),
    h('form', { class: 'form-indisponivel', onsubmit: (ev: Event) => {
      ev.preventDefault();
      void executar(async () => {
        const r = await supabase.from('indisponibilidades').insert({ de: de.value, ate: ate.value || de.value, motivo: motivo.value.trim() });
        if (r.error) throw r.error;
      }, 'Anotado.', recarregar)();
    } },
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'De', de), h('label', { class: 'campo' }, 'Até', ate)),
      h('label', { class: 'campo' }, 'Motivo (opcional)', motivo),
      h('button', { class: 'botao botao-secundario', type: 'submit' }, 'Avisar que não posso')),
  );

  const ministerios = m.ministerios.length > 0 && h('section', { class: 'cartao' },
    h('h2', null, 'Escalas dos ministérios'),
    m.ministerios.map((g) => h('a', { class: 'atalho', href: `#/escalas/${g.id}` },
      h('span', { class: 'atalho-icone' }, icone('agenda', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, g.nome), h('small', null, g.gere ? 'Montar, publicar e ver a escala do mês' : 'Ver a escala do mês')),
      icone('seta', 16))));

  trocar(alvo, aprovar, assumir, minhas, ministerios, indisponivel);
}

/** Card do Início: próxima escala, confirmações e trocas. */
export async function cartaoEscalasInicio(): Promise<HTMLElement | null> {
  if (!souMembro()) return null;
  const m = await rpc<Minhas>('minhas_escalas');
  const pendentes = m.escalas.filter((e) => e.status === 'pendente');
  const proxima = m.escalas.find((e) => e.status !== 'recusou' && e.data <= somarDias(hojeLocal(), 7));
  const trocas = m.posso_assumir.length + m.aprovar.length;
  if (!pendentes.length && !proxima && !trocas) return null;
  const linhas = [
    proxima && `${proxima.data === hojeLocal() ? 'Hoje' : diaCurto(proxima.data)}: ${proxima.funcao}${proxima.evento_id ? ` · ${proxima.titulo}` : ''}`,
    pendentes.length > 0 && `${pendentes.length} ${pendentes.length === 1 ? 'escala para confirmar' : 'escalas para confirmar'}`,
    m.aprovar.length > 0 && `${m.aprovar.length} ${m.aprovar.length === 1 ? 'troca para aprovar' : 'trocas para aprovar'}`,
    m.posso_assumir.length > 0 && `${m.posso_assumir.length} ${m.posso_assumir.length === 1 ? 'pedido de troca' : 'pedidos de troca'} que você pode assumir`,
  ].filter(Boolean) as string[];
  return h('a', { class: `cartao cartao-link${pendentes.length || trocas ? ' cartao-borda' : ''}`, href: '#/escalas' },
    icone('agenda', 26),
    h('div', null, h('strong', null, proxima ? 'Você serve em breve' : 'Suas escalas'), linhas.map((l) => h('p', { class: 'pequeno' }, l))),
    icone('seta', 20));
}

// =====================================================================
// Escala do mês de um ministério
// =====================================================================
export async function telaEscalaMes(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  const mes = queryMes() ?? hojeLocal().slice(0, 7);
  const irPara = (m: string) => { location.hash = `#/escalas/${params.id}?mes=${m}`; };
  let d: EscalaMes;
  let grupo: { nome: string; atuacoes: string[] } | null;
  try {
    const [a, b] = await Promise.all([
      rpc<EscalaMes>('escala_mes', { p_grupo: params.id, p_mes: `${mes}-01` }),
      supabase.from('grupos').select('nome, atuacoes').eq('id', params.id).maybeSingle(),
    ]);
    d = a;
    grupo = b.data as typeof grupo;
  } catch (e) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Escala não disponível'), h('p', null, mensagemDeErro(e)),
      h('a', { class: 'botao botao-secundario', href: '#/escalas' }, 'Minhas escalas')));
  }
  const recarregar = () => telaEscalaMes(alvo, params);
  const hoje = hojeLocal();
  const funcoes = new Map(d.funcoes.map((f) => [f.id, f]));

  const navegacao = h('div', { class: 'mes-nav' },
    h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Mês anterior', onclick: () => irPara(somarMes(mes, -1)) }, '‹'),
    h('h2', null, `${grupo?.nome ?? 'Escala'} · ${nomeMes(mes)}`),
    h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Próximo mês', onclick: () => irPara(somarMes(mes, 1)) }, '›'));

  const acoes = d.gere && d.funcoes.length > 0 && h('section', { class: 'cartao' },
    h('p', { class: 'ajuda' }, d.rascunho > 0
      ? `${d.rascunho} ${d.rascunho === 1 ? 'nome ainda não publicado' : 'nomes ainda não publicados'} (em cinza). A equipe só vê e recebe o aviso depois de publicar.`
      : 'Gere automaticamente (rodízio justo, respeitando quem não pode e os conflitos de horário) e ajuste à mão antes de publicar.'),
    h('div', { class: 'linha linha-esquerda' },
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: executar(async () => {
        const n = await rpc<number>('gerar_escala', { p_grupo: params.id, p_mes: `${mes}-01` });
        avisar(n ? `${n} ${n === 1 ? 'vaga preenchida' : 'vagas preenchidas'}. Confira e publique.` : 'Nenhuma vaga vazia para preencher (ou ninguém disponível).');
      }, null, recarregar) }, 'Preencher vagas automaticamente'),
      d.rascunho > 0 && h('button', { class: 'botao botao-primario', type: 'button', onclick: executar(async () => {
        if (!confirm(`Publicar a escala de ${nomeMes(mes).toLowerCase()}? Cada pessoa recebe um aviso e um lembrete na véspera.`)) return;
        const n = await rpc<number>('publicar_escala', { p_grupo: params.id, p_mes: `${mes}-01` });
        avisar(`Escala publicada (${n}). A equipe foi avisada.`);
      }, null, recarregar) }, `Publicar (${d.rascunho})`)));

  // Vagas agrupadas por culto/dia
  const grupos: { chave: string; vaga: Vaga; itens: Vaga[] }[] = [];
  for (const v of d.vagas) {
    const chave = v.evento_id ?? v.data;
    const g = grupos.find((x) => x.chave === chave);
    if (g) g.itens.push(v); else grupos.push({ chave, vaga: v, itens: [v] });
  }
  const linhaFuncao = (v: Vaga) => {
    const f = funcoes.get(v.funcao_id);
    if (!f) return null;
    const passado = v.data.slice(0, 10) < hoje;
    const ocupadas = v.pessoas.filter((p) => p.status !== 'recusou').length;
    const podeMexer = d.gere && f.posso && !passado;
    const candidatos = (d.pessoas ?? []).filter((p) => p.funcoes.includes(f.id) && !v.pessoas.some((x) => x.pessoa_id === p.id));
    const indisponivel = (p: PessoaEscalavel) => p.indisponivel.some((i) => v.data.slice(0, 10) >= i.de && v.data.slice(0, 10) <= i.ate);
    // já está em outra função deste ministério no mesmo momento do culto (ou no mesmo dia, sem culto)
    const ocupado = (p: PessoaEscalavel) => d.vagas.find((o) => o !== v && o.data === v.data && o.evento_id === v.evento_id
      && o.pessoas.some((x) => x.pessoa_id === p.id && x.status !== 'recusou')
      && (!v.evento_id || (!f.monta_repertorio && !funcoes.get(o.funcao_id)?.monta_repertorio
        && (funcoes.get(o.funcao_id)?.momentos ?? []).some((m) => f.momentos.includes(m)))));
    const motivo = (p: PessoaEscalavel) => (indisponivel(p) ? 'não pode' : ocupado(p) ? `já está em ${funcoes.get(ocupado(p)!.funcao_id)?.nome}` : '');
    const escolher = podeMexer && ocupadas < f.quantidade && candidatos.length > 0 && h('select', {
      class: 'escalar-select', 'aria-label': `Escalar em ${f.nome}`,
      onchange: (ev: Event) => {
        const s = ev.target as HTMLSelectElement;
        if (!s.value) return;
        void executar(() => rpc('escalar', { p_funcao: f.id, p_evento: v.evento_id, p_data: v.data.slice(0, 10), p_pessoa: s.value }), null, recarregar)();
      } },
      h('option', { value: '' }, '+ Escalar…'),
      candidatos.sort((a, b) => Number(!!motivo(a)) - Number(!!motivo(b)) || a.vezes - b.vezes || a.nome.localeCompare(b.nome))
        .map((p) => h('option', { value: p.id, disabled: !!motivo(p) },
          `${p.nome} · ${p.vezes}x no mês${motivo(p) ? ` · ${motivo(p)}` : ''}`)));
    return h('div', { class: 'vaga-funcao' },
      h('span', { class: 'vaga-nome' }, f.nome, h('small', null, `${ocupadas}/${f.quantidade}`)),
      h('span', { class: 'vaga-pessoas' },
        v.pessoas.map((p) => h('span', {
          class: `pessoa-escala status-${p.status}${p.publicada ? '' : ' rascunho'}`,
          title: p.status === 'recusou' ? `Não pode${p.motivo ? `: ${p.motivo}` : ''}` : STATUS[p.status][0] },
          p.status === 'confirmado' && '✓ ', nomeCurto(p.nome),
          p.troca && ' ⇄',
          podeMexer && h('button', { type: 'button', class: 'tirar', 'aria-label': `Tirar ${p.nome}`,
            onclick: executar(async () => {
              if (p.publicada && !confirm(`Tirar ${p.nome} desta escala? A pessoa recebe um aviso.`)) return;
              await rpc('tirar_da_escala', { p_escala: p.escala_id });
            }, null, recarregar) }, '×'))),
        v.pessoas.length === 0 && !escolher && h('span', { class: 'pequeno' }, passado ? '—' : f.define === 'pastores' && !f.posso ? 'pastores definem' : 'ninguém'),
        escolher));
  };
  const lista = grupos.length
    ? grupos.map((g) => h('section', { class: `cartao vaga-dia${g.vaga.data.slice(0, 10) < hoje ? ' passado' : ''}` },
        h('div', { class: 'linha' },
          h('h3', null, g.vaga.evento_id ? g.vaga.titulo : diaCurto(g.vaga.data)),
          h('span', { class: 'pequeno' }, g.vaga.evento_id ? `${diaCurto(g.vaga.data)} · ${horaLocal(g.vaga.inicio)}` : ''),
          g.vaga.evento_id && h('a', { class: 'botao-link', href: `#/agenda/${g.vaga.evento_id}/roteiro` }, 'Roteiro')),
        g.itens.map(linhaFuncao)))
    : h('p', { class: 'cartao pequeno' }, d.funcoes.length
      ? 'Nenhum culto ou dia de escala neste mês.'
      : d.gere ? 'Cadastre as funções deste ministério abaixo para montar a escala.' : 'Este ministério ainda não tem escala.');

  trocar(alvo, navegacao, acoes, lista,
    d.gere && secaoFuncoes(params.id, d, grupo?.atuacoes ?? [], recarregar),
    h('p', { class: 'pequeno legenda-escala' }, '✓ confirmado · ⇄ pediu troca · em cinza: ainda não publicado · riscado: não pode'));
}

function secaoFuncoes(grupo: string, d: EscalaMes, atuacoes: string[], recarregar: () => unknown) {
  const form = (f: Funcao | null) => {
    const nome = h('input', { type: 'text', required: true, maxlength: 60, value: f?.nome ?? '' }) as HTMLInputElement;
    const atuacao = h('select', null, h('option', { value: '' }, 'Qualquer participante'),
      [...new Set([...atuacoes, ...(f?.atuacao ? [f.atuacao] : [])])].map((a) => h('option', { value: a, selected: a === f?.atuacao }, a))) as HTMLSelectElement;
    const qtd = h('input', { type: 'number', min: 1, max: 20, value: String(f?.quantidade ?? 1) }) as HTMLInputElement;
    const quando = h('select', null,
      h('option', { value: 'cultos', selected: f?.quando !== 'dia' }, 'Nos cultos destes dias'),
      h('option', { value: 'dia', selected: f?.quando === 'dia' }, 'Neste dia, sem culto (ex.: limpeza)')) as HTMLSelectElement;
    const dias = new Set(f?.dias ?? [0]);
    const momentos = new Set(f?.momentos ?? MOMENTOS.map(([m]) => m));
    const chipsDias = h('div', { class: 'chips chips-quebra' }, DIAS.map((n, i) => h('button', {
      type: 'button', class: `chip${dias.has(i) ? ' ativo' : ''}`,
      onclick: (e: Event) => { dias.has(i) ? dias.delete(i) : dias.add(i); (e.currentTarget as HTMLElement).classList.toggle('ativo'); } }, n)));
    const chipsMomentos = h('div', { class: 'chips chips-quebra' }, MOMENTOS.map(([m, n]) => h('button', {
      type: 'button', class: `chip${momentos.has(m) ? ' ativo' : ''}`,
      onclick: (e: Event) => { momentos.has(m) ? momentos.delete(m) : momentos.add(m); (e.currentTarget as HTMLElement).classList.toggle('ativo'); } }, n)));
    const blocoMomentos = h('div', { hidden: f?.quando === 'dia' },
      h('p', { class: 'rotulo' }, 'Em que momentos do culto'),
      h('p', { class: 'ajuda' }, 'A mesma pessoa pode ter duas funções no mesmo culto se os momentos não se cruzam (ex.: louvor no início e Kids na Palavra).'),
      chipsMomentos);
    quando.addEventListener('change', () => { blocoMomentos.hidden = quando.value === 'dia'; });
    const instrucoes = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Vai no aviso e no lembrete da véspera. Ex.: chegue 30 minutos antes.' }, f?.instrucoes ?? '') as HTMLTextAreaElement;
    const define = d.pastor && h('select', null,
      h('option', { value: 'lider', selected: f?.define !== 'pastores' }, 'A liderança do ministério'),
      h('option', { value: 'pastores', selected: f?.define === 'pastores' }, 'Só os pastores')) as HTMLSelectElement | false;
    return h('form', { class: 'form-funcao', onsubmit: (ev: Event) => {
      ev.preventDefault();
      if (!dias.size) return avisar('Escolha pelo menos um dia.', 'erro');
      if (quando.value === 'cultos' && !momentos.size) return avisar('Escolha pelo menos um momento do culto.', 'erro');
      void executar(() => rpc('salvar_funcao_escala', { p_id: f?.id ?? null, p_grupo: grupo, p_dados: {
        nome: nome.value.trim(), atuacao: atuacao.value, quantidade: Number(qtd.value) || 1, quando: quando.value,
        dias: [...dias].sort(), momentos: quando.value === 'dia' ? MOMENTOS.map(([m]) => m) : [...momentos],
        instrucoes: instrucoes.value.trim(), ...(define ? { define: define.value } : {}),
      } }), 'Função salva.', recarregar)();
    } },
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Nome', nome), h('label', { class: 'campo' }, 'Pessoas', qtd)),
      h('label', { class: 'campo' }, 'Quem pode servir', atuacao),
      h('label', { class: 'campo' }, 'Quando', quando),
      chipsDias,
      blocoMomentos,
      h('label', { class: 'campo' }, 'Instruções', instrucoes),
      define && h('label', { class: 'campo' }, 'Quem escala', define),
      h('div', { class: 'linha linha-esquerda' },
        h('button', { class: 'botao botao-primario', type: 'submit' }, f ? 'Salvar' : 'Criar função'),
        f && h('button', { class: 'botao-link perigo', type: 'button', onclick: executar(async () => {
          if (!confirm(`Apagar a função ${f.nome}? Os nomes ainda não publicados saem; o histórico fica.`)) return;
          await rpc('apagar_funcao_escala', { p_id: f.id });
        }, 'Função apagada.', recarregar) }, 'Apagar')));
  };
  const resumo = (f: Funcao) => [
    `${f.quantidade} ${f.quantidade === 1 ? 'pessoa' : 'pessoas'}`,
    f.quando === 'dia' ? f.dias.map((x) => DIAS[x]).join(', ') : `cultos de ${f.dias.map((x) => DIAS[x].toLowerCase()).join(', ')}`,
    f.atuacao ? `quem marcou ${f.atuacao}` : f.define === 'pastores' ? 'pastores escalam' : 'qualquer participante',
  ].join(' · ');
  return h('section', { class: 'cartao' },
    h('h2', null, 'Funções da escala'),
    h('p', { class: 'ajuda' }, 'Quem pode servir: participantes do ministério com a função marcada no perfil do ministério.'),
    d.funcoes.map((f) => h('details', { class: 'funcao-escala' },
      h('summary', null, h('strong', null, f.nome), h('small', null, resumo(f))),
      f.posso || d.pastor ? form(f) : h('p', { class: 'pequeno' }, 'Esta função é definida pelos pastores.'))),
    h('details', { class: 'funcao-escala' }, h('summary', null, h('strong', null, '+ Nova função')), form(null)));
}

// =====================================================================
// Escala e roteiro na página do culto
// =====================================================================
interface EscalaCulto {
  grupo: string; grupo_id: string; gere: boolean; funcao: string; funcao_id: string;
  pessoas: { nome: string; status: Status; eu: boolean }[];
}

/** Atalhos "Escala do Louvor", "Escala do Kids"… para quem gere a escala desses ministérios, no mês do culto. */
function atalhosEscala(escala: EscalaCulto[], inicio: string) {
  const mes = diaLocal(inicio).slice(0, 7);
  const meus = [...new Map(escala.filter((x) => x.gere).map((x) => [x.grupo_id, x.grupo])).entries()];
  if (!meus.length) return null;
  return h('div', { class: 'atalhos-escala' },
    h('p', { class: 'rotulo' }, 'Ajustar a escala'),
    h('div', { class: 'chips chips-quebra' }, meus.map(([id, nome]) =>
      h('a', { class: 'chip', href: `#/escalas/${id}?mes=${mes}` }, icone('agenda', 16), ` ${nome}`))));
}

export async function secaoEscalaCulto(evento: { id: string; tipo: string; cancelado: boolean; inicio: string }) {
  if (evento.tipo !== 'culto' || evento.cancelado) return null;
  const escala = await rpc<EscalaCulto[] | null>('escala_do_culto', { p_evento: evento.id }).catch(() => null);
  if (!escala) return null;
  const preenchidas = escala.filter((x) => x.pessoas.length);
  return h('section', { class: 'cartao' },
    h('h2', null, 'Escala e roteiro'),
    preenchidas.length
      ? h('ul', { class: 'escala-culto' }, preenchidas.map((x) => h('li', null,
          h('span', null, x.funcao, h('small', null, x.grupo)),
          h('strong', null, x.pessoas.map((p) => nomeCurto(p.nome) + (p.status === 'pendente' ? '*' : '')).join(', ')))))
      : h('p', { class: 'pequeno' }, 'A escala deste culto ainda não foi publicada.'),
    preenchidas.some((x) => x.pessoas.some((p) => p.status === 'pendente')) && h('p', { class: 'pequeno' }, '* ainda não confirmou'),
    atalhosEscala(escala, evento.inicio),
    h('a', { class: 'botao botao-secundario', href: `#/agenda/${evento.id}/roteiro` }, icone('ficha', 18), 'Roteiro do culto'));
}

// =====================================================================
// Roteiro do culto
// =====================================================================
interface MusicaRoteiro { musica_id: string; titulo: string; artista: string; tom: string; link: string }
interface ItemRoteiro {
  id?: string; titulo: string; duracao_min: number | null; observacao: string; funcao_id: string | null; funcao?: string | null;
  responsavel_texto: string; responsaveis?: string[]; musicas: MusicaRoteiro[]; louvor?: boolean;
  /** a pessoa mexeu na caixa "momento do louvor": o nome deixa de decidir */
  louvorManual?: boolean;
}
const ehLouvor = (it: ItemRoteiro) => it.louvor ?? /louvor/i.test(it.titulo);
interface Roteiro {
  posso_editar: boolean; escala: EscalaCulto[]; itens: ItemRoteiro[];
  funcoes: { id: string; nome: string; grupo: string }[] | null;
  modelos: { id: string; nome: string; itens: ItemRoteiro[] }[] | null;
  anterior: { evento_id: string; titulo: string; inicio: string } | null;
  ve_repertorio?: boolean; repertorio?: { existe: boolean; publicado: boolean };
}
interface MusicaBusca { id: string; titulo: string; artista: string; tom: string; link: string; vezes: number; ultima: string | null }

const MODELO: [string, number, string | null][] = [
  ['Abertura e oração', 5, null], ['Louvor', 25, 'Vocal'], ['Avisos', 5, null],
  ['Dízimos e ofertas', 5, 'Dízimos e ofertas'], ['Palavra', 40, 'Ministrar a Palavra'], ['Oração e encerramento', 10, null],
];

export async function telaRoteiro(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  const [{ data: evs }, r] = await Promise.all([
    supabase.rpc('evento_detalhe', { p_evento: params.id }),
    rpc<Roteiro>('roteiro', { p_evento: params.id }).catch(() => null),
  ]);
  const ev = ((evs ?? []) as { id: string; titulo: string; inicio: string; fim: string }[])[0];
  if (!ev || !r) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Roteiro não disponível'),
      h('p', null, 'O roteiro do culto aparece para quem está escalado nele e para a liderança.'),
      h('a', { class: 'botao botao-secundario', href: '#/escalas' }, 'Minhas escalas')));
  }
  desenharRoteiro(alvo, ev, r, () => telaRoteiro(alvo, params));
}

function desenharRoteiro(alvo: HTMLElement, ev: { id: string; titulo: string; inicio: string; fim: string }, r: Roteiro, recarregar: () => unknown) {
  const cabeca = h('section', { class: 'cartao' }, h('h2', null, ev.titulo), h('p', { class: 'pequeno' }, quandoEvento(ev.inicio, ev.fim)));
  let minutos = 0;
  const inicio = new Date(ev.inicio).getTime();
  const itens = r.itens.length
    ? h('ol', { class: 'roteiro' }, r.itens.map((i) => {
        const hora = horaLocal(new Date(inicio + minutos * 60000).toISOString()).replace(/h$/, 'h00');
        minutos += i.duracao_min ?? 0;
        const quem = i.responsaveis?.length ? i.responsaveis.join(', ') : i.responsavel_texto;
        return h('li', null,
          h('span', { class: 'roteiro-hora' }, hora),
          h('div', { class: 'roteiro-corpo' },
            h('div', { class: 'linha' }, h('strong', null, i.titulo), i.duracao_min && h('small', { class: 'pequeno' }, `${i.duracao_min} min`)),
            (quem || i.funcao) && h('p', { class: 'roteiro-quem' }, icone('pessoas', 16), h('span', null, quem || 'a definir', i.funcao && h('small', null, ` · ${i.funcao}`))),
            i.observacao && h('p', { class: 'pequeno roteiro-obs' }, i.observacao),
            i.musicas.length > 0 && h('ol', { class: 'roteiro-musicas' }, i.musicas.map((m) => h('li', null,
              icone('musica', 16),
              h('span', null, h('strong', null, m.titulo), m.artista && h('small', null, m.artista)),
              m.tom && h('span', { class: 'tom' }, m.tom),
              m.link && h('a', { href: m.link, target: '_blank', rel: 'noopener', class: 'botao-link' }, 'Abrir')))),
            i.louvor && r.ve_repertorio && h('a', { class: 'botao-link', href: `#/louvor/culto/${ev.id}` }, icone('musica', 16), ' Repertório e cifras')));
      }))
    : h('p', { class: 'pequeno' }, r.posso_editar ? 'O roteiro ainda não foi montado.' : 'O roteiro ainda não foi montado pela liderança.');

  const escala = r.escala.filter((x) => x.pessoas.length);
  const secaoEscala = h('section', { class: 'cartao' },
    h('h2', null, 'Escala'),
    escala.length
      ? h('ul', { class: 'escala-culto' }, escala.map((x) => h('li', null,
          h('span', null, x.funcao, h('small', null, x.grupo)),
          h('strong', null, x.pessoas.map((p) => p.nome + (p.status === 'pendente' ? '*' : '')).join(', ')))))
      : h('p', { class: 'pequeno' }, 'A escala ainda não foi publicada.'),
    escala.some((x) => x.pessoas.some((p) => p.status === 'pendente')) && h('p', { class: 'pequeno' }, '* ainda não confirmou'),
    atalhosEscala(r.escala, ev.inicio));

  trocar(alvo, cabeca,
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' }, h('h2', null, 'Roteiro'),
        r.posso_editar && h('button', { class: 'botao botao-secundario', type: 'button',
          onclick: () => editarRoteiro(alvo, ev, r, recarregar) }, icone('lapis', 18), r.itens.length ? 'Editar' : 'Montar')),
      itens),
    secaoEscala);
}

function editarRoteiro(alvo: HTMLElement, ev: { id: string; titulo: string; inicio: string; fim: string }, r: Roteiro, recarregar: () => unknown) {
  const funcoes = r.funcoes ?? [];
  let itens: ItemRoteiro[] = r.itens.map((i) => ({ ...i, musicas: [...i.musicas], louvorManual: true }));
  let modelos = r.modelos ?? [];
  const deModelo = (lista: ItemRoteiro[]) => lista.map((i) => ({ titulo: i.titulo, duracao_min: i.duracao_min,
    funcao_id: funcoes.some((f) => f.id === i.funcao_id) ? i.funcao_id : null, responsavel_texto: i.responsavel_texto ?? '',
    observacao: i.observacao ?? '', louvor: i.louvor, louvorManual: true, musicas: [] as MusicaRoteiro[] }));
  const aplicar = (lista: ItemRoteiro[], nome: string) => {
    if (itens.length && !confirm(`Trocar os momentos atuais pelo modelo "${nome}"?`)) return;
    itens = deModelo(lista);
    desenhar();
  };
  const barraModelos = h('section', { class: 'cartao roteiro-modelos' });
  const desenharModelos = () => trocar(barraModelos,
    h('div', { class: 'linha' },
      h('h3', null, 'Modelos'),
      h('button', { class: 'botao-link', type: 'button', onclick: executar(async () => {
        if (!itens.length) throw new Error('Monte pelo menos um momento antes de salvar o modelo.');
        if (itens.some((i) => !i.titulo.trim())) throw new Error('Dê um nome a cada momento do roteiro.');
        const nome = prompt('Nome do modelo (ex.: Culto de Celebração, Santa Ceia):', ev.titulo)?.trim();
        if (!nome) return;
        if (modelos.some((m) => m.nome.toLowerCase() === nome.toLowerCase()) && !confirm(`Já existe o modelo "${nome}". Substituir?`)) return;
        await rpc('salvar_roteiro_modelo', { p_nome: nome, p_itens: itens.map((i) => ({ titulo: i.titulo.trim(), duracao_min: i.duracao_min,
          funcao_id: i.funcao_id, responsavel_texto: i.funcao_id ? '' : i.responsavel_texto.trim(), observacao: i.observacao.trim(), louvor: ehLouvor(i) })) });
        modelos = (await rpc<Roteiro>('roteiro', { p_evento: ev.id })).modelos ?? modelos;
        avisar(`Modelo "${nome}" salvo.`);
        desenharModelos();
      }, null, () => null) }, '+ Salvar como modelo')),
    modelos.length
      ? h('ul', { class: 'lista-modelos' }, modelos.map((m) => h('li', null,
          h('button', { class: 'botao-link', type: 'button', onclick: () => aplicar(m.itens, m.nome) },
            m.nome, h('small', null, ` · ${m.itens.length} ${m.itens.length === 1 ? 'momento' : 'momentos'}`)),
          h('button', { class: 'botao-icone', type: 'button', 'aria-label': `Apagar o modelo ${m.nome}`, onclick: executar(async () => {
            if (!confirm(`Apagar o modelo "${m.nome}"? Os roteiros já montados não mudam.`)) return;
            await rpc('apagar_roteiro_modelo', { p_id: m.id });
            modelos = modelos.filter((x) => x.id !== m.id);
            desenharModelos();
          }, null, () => null) }, '×'))))
      : h('p', { class: 'ajuda' }, 'Salve este roteiro como modelo para usar de novo em outros cultos.'));
  const lista = h('div', { class: 'roteiro-editor' });
  const porNome = (n: string | null) => (n ? funcoes.find((f) => f.nome === n)?.id ?? null : null);

  const desenhar = () => {
    trocar(lista,
      !itens.length && h('div', { class: 'cartao roteiro-vazio' },
        h('p', null, 'Comece com um modelo e ajuste:'),
        h('div', { class: 'linha linha-esquerda' },
          modelos.map((m) => h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => aplicar(m.itens, m.nome) }, m.nome)),
          !modelos.length && h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => {
            itens = MODELO.map(([titulo, min, f]) => ({ titulo, duracao_min: min, funcao_id: porNome(f), responsavel_texto: '', observacao: '', musicas: [] }));
            desenhar();
          } }, 'Modelo básico'),
          r.anterior && h('button', { class: 'botao botao-secundario', type: 'button', onclick: executar(async () => {
            const ant = await rpc<Roteiro>('roteiro', { p_evento: r.anterior!.evento_id });
            itens = ant.itens.map((i) => ({ titulo: i.titulo, duracao_min: i.duracao_min, funcao_id: i.funcao_id,
              responsavel_texto: i.responsavel_texto, observacao: i.observacao, louvor: i.louvor, louvorManual: true, musicas: [] }));
            desenhar();
          }, null, () => null) }, `Copiar de ${diaCurto(diaLocal(r.anterior.inicio))}`))),
      itens.map((it, idx) => itemEditor(it, idx)),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => {
        itens.push({ titulo: '', duracao_min: null, funcao_id: null, responsavel_texto: '', observacao: '', musicas: [] });
        desenhar();
        (lista.querySelectorAll<HTMLInputElement>('.item-titulo')[itens.length - 1])?.focus();
      } }, '+ Adicionar momento'));
  };

  const mover = (idx: number, d: number) => {
    const j = idx + d;
    if (j < 0 || j >= itens.length) return;
    [itens[idx], itens[j]] = [itens[j], itens[idx]];
    desenhar();
  };

  const itemEditor = (it: ItemRoteiro, idx: number) => {
    const mostrado = ehLouvor(it);
    const marcaLouvor = h('input', { type: 'checkbox', checked: mostrado, onchange: (e: Event) => {
      it.louvor = (e.target as HTMLInputElement).checked; it.louvorManual = true; desenhar();
    } }) as HTMLInputElement;
    const titulo = h('input', { type: 'text', class: 'item-titulo', maxlength: 120, value: it.titulo, placeholder: 'Ex.: Louvor',
      oninput: (e: Event) => {
        it.titulo = (e.target as HTMLInputElement).value;
        // enquanto a pessoa não mexe na caixa, "louvor" no nome marca o momento do louvor
        if (!it.louvorManual) { it.louvor = undefined; marcaLouvor.checked = ehLouvor(it); }
      },
      onchange: () => { if (ehLouvor(it) !== mostrado) desenhar(); } });
    const duracao = h('input', { type: 'number', min: 1, max: 240, value: it.duracao_min ?? '', placeholder: 'min',
      oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value; it.duracao_min = v ? Number(v) : null; } });
    const texto = h('input', { type: 'text', maxlength: 120, value: it.responsavel_texto, placeholder: 'Nome de quem conduz', hidden: !!it.funcao_id,
      oninput: (e: Event) => { it.responsavel_texto = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
    const funcao = h('select', { onchange: (e: Event) => {
      it.funcao_id = (e.target as HTMLSelectElement).value || null;
      texto.hidden = !!it.funcao_id;
    } },
      h('option', { value: '' }, 'Escrever o nome'),
      funcoes.map((f) => h('option', { value: f.id, selected: f.id === it.funcao_id }, `Quem está escalado: ${f.grupo} · ${f.nome}`)));
    const obs = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Observação (opcional)',
      oninput: (e: Event) => { it.observacao = (e.target as HTMLTextAreaElement).value; } }, it.observacao);
    return h('section', { class: 'cartao roteiro-item-editor' },
      h('div', { class: 'linha' },
        h('span', { class: 'rotulo' }, `${idx + 1}º momento`),
        h('span', { class: 'linha-botoes' },
          h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Subir', disabled: idx === 0, onclick: () => mover(idx, -1) }, '↑'),
          h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Descer', disabled: idx === itens.length - 1, onclick: () => mover(idx, 1) }, '↓'),
          h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Tirar', onclick: () => { itens.splice(idx, 1); desenhar(); } }, '×'))),
      h('div', { class: 'grade-roteiro' }, h('label', { class: 'campo' }, 'O quê', titulo), h('label', { class: 'campo' }, 'Minutos', duracao)),
      h('label', { class: 'campo' }, 'Responsável', funcao, texto),
      obs,
      h('label', { class: 'checkbox checkbox-pequeno' }, marcaLouvor, h('span', null, 'Momento do louvor (mostra o repertório e as cifras)')),
      ehLouvor(it)
        ? h('p', { class: 'pequeno' }, icone('musica', 16), ' As músicas vêm do repertório do Louvor. ',
          h('a', { class: 'botao-link', href: `#/louvor/culto/${ev.id}` }, 'Abrir repertório'))
        : editorMusicas(it, desenhar));
  };

  const salvar = executar(async () => {
    if (itens.some((i) => !i.titulo.trim())) throw new Error('Dê um nome a cada momento do roteiro.');
    await rpc('salvar_roteiro', { p_evento: ev.id, p_itens: itens.map((i) => ({
      titulo: i.titulo.trim(), duracao_min: i.duracao_min, funcao_id: i.funcao_id,
      responsavel_texto: i.funcao_id ? '' : i.responsavel_texto.trim(), observacao: i.observacao.trim(),
      // No momento do louvor as músicas são do repertório; só guarda as antigas do roteiro se ainda não há repertório
      louvor: ehLouvor(i),
      musicas: ehLouvor(i) && r.repertorio?.existe ? [] : i.musicas.map((m) => ({ musica_id: m.musica_id, tom: m.tom })),
    })) });
  }, 'Roteiro salvo.', recarregar);

  desenhar();
  desenharModelos();
  trocar(alvo,
    h('section', { class: 'cartao' }, h('h2', null, ev.titulo), h('p', { class: 'pequeno' }, quandoEvento(ev.inicio, ev.fim)),
      h('p', { class: 'ajuda' }, 'Ligue o momento a uma função da escala para o nome de quem está escalado aparecer sozinho.')),
    barraModelos,
    lista,
    h('div', { class: 'barra-salvar' },
      h('button', { class: 'botao botao-primario', type: 'button', onclick: salvar }, 'Salvar roteiro'),
      h('button', { class: 'botao-link', type: 'button', onclick: () => recarregar() }, 'Cancelar')));
}

function editorMusicas(it: ItemRoteiro, redesenhar: () => void) {
  const resultados = h('div', { class: 'musica-resultados' });
  const busca = h('input', { type: 'search', placeholder: 'Buscar música já cadastrada', 'aria-label': 'Buscar música' }) as HTMLInputElement;
  let espera: number | undefined;
  const adicionar = (m: MusicaRoteiro) => { it.musicas.push(m); redesenhar(); };
  const buscar = async () => {
    const lista = await rpc<MusicaBusca[]>('buscar_musicas', { p_texto: busca.value }).catch(() => []);
    trocar(resultados, (lista ?? []).filter((m) => !it.musicas.some((x) => x.musica_id === m.id)).slice(0, 8).map((m) =>
      h('button', { type: 'button', class: 'musica-opcao', onclick: () => adicionar({ musica_id: m.id, titulo: m.titulo, artista: m.artista, tom: m.tom, link: m.link }) },
        h('strong', null, m.titulo), h('small', null, [m.artista, m.tom && `tom ${m.tom}`, m.vezes ? `tocada ${m.vezes}x` : 'nova'].filter(Boolean).join(' · ')))),
      h('details', { class: 'musica-nova' }, h('summary', null, 'Cadastrar música nova'), formMusicaNova(adicionar, busca.value)));
  };
  busca.addEventListener('input', () => { clearTimeout(espera); espera = window.setTimeout(buscar, 250); });
  busca.addEventListener('focus', () => { if (!resultados.childElementCount) void buscar(); });
  return h('div', { class: 'roteiro-musicas-editor' },
    it.musicas.length > 0 && h('ol', { class: 'roteiro-musicas' }, it.musicas.map((m, i) => h('li', null,
      icone('musica', 16),
      h('span', null, h('strong', null, m.titulo), m.artista && h('small', null, m.artista)),
      h('input', { type: 'text', class: 'tom-input', maxlength: 8, value: m.tom, 'aria-label': `Tom de ${m.titulo}`, placeholder: 'Tom',
        oninput: (e: Event) => { m.tom = (e.target as HTMLInputElement).value; } }),
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': `Tirar ${m.titulo}`, onclick: () => { it.musicas.splice(i, 1); redesenhar(); } }, '×')))),
    h('details', { class: 'musica-adicionar', open: false }, h('summary', null, icone('musica', 16), ' Adicionar música'), busca, resultados));
}

function formMusicaNova(adicionar: (m: MusicaRoteiro) => void, sugestao: string) {
  const titulo = h('input', { type: 'text', required: true, maxlength: 120, value: sugestao, placeholder: 'Título' }) as HTMLInputElement;
  const artista = h('input', { type: 'text', maxlength: 120, placeholder: 'Artista / ministério' }) as HTMLInputElement;
  const tom = h('input', { type: 'text', maxlength: 8, placeholder: 'Tom (ex.: G)' }) as HTMLInputElement;
  const link = h('input', { type: 'url', maxlength: 500, placeholder: 'Link do YouTube ou da cifra (opcional)' }) as HTMLInputElement;
  return h('div', { class: 'form-musica' },
    titulo, h('div', { class: 'grade-2' }, artista, tom), link,
    h('button', { type: 'button', class: 'botao botao-secundario', onclick: executar(async () => {
      if (!titulo.value.trim()) throw new Error('Escreva o título da música.');
      const dados = { titulo: titulo.value.trim(), artista: artista.value.trim(), tom: tom.value.trim(), link: link.value.trim() };
      const id = await rpc<string>('salvar_musica', { p_id: null, p_dados: dados });
      adicionar({ musica_id: id, ...dados });
    }, null, () => null) }, 'Cadastrar e adicionar'));
}

// =====================================================================
// Manual do ministério
// =====================================================================
interface Manual { texto: string; atualizado_em: string | null; atualizado_por: string | null; posso_editar: boolean; funcoes: { nome: string; instrucoes: string }[] }

/** Texto simples: "# " vira título, "- " vira item de lista, linha em branco separa parágrafos. */
function textoFormatado(texto: string) {
  const blocos: HTMLElement[] = [];
  let lista: HTMLElement | null = null;
  for (const linha of texto.split('\n')) {
    const t = linha.trim();
    if (t.startsWith('- ')) {
      if (!lista) { lista = h('ul', null); blocos.push(lista); }
      lista.append(h('li', null, t.slice(2)));
      continue;
    }
    lista = null;
    if (!t) continue;
    blocos.push(t.startsWith('# ') ? h('h3', null, t.slice(2)) : h('p', null, t));
  }
  return h('div', { class: 'manual-texto' }, blocos);
}

export async function telaManualMinisterio(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  const [m, g] = await Promise.all([
    rpc<Manual | null>('manual_ministerio', { p_grupo: params.id }).catch(() => null),
    supabase.from('grupos').select('nome').eq('id', params.id).maybeSingle(),
  ]);
  const nome = (g.data as { nome: string } | null)?.nome ?? 'Ministério';
  if (!m) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Manual não disponível'),
      h('p', null, 'O manual aparece para quem serve no ministério.'), h('a', { class: 'botao botao-secundario', href: `#/ministerios/${params.id}` }, 'Voltar')));
  }
  const recarregar = () => telaManualMinisterio(alvo, params);
  const editar = () => {
    const area = h('textarea', { rows: 18, maxlength: 30000, class: 'manual-editor',
      placeholder: '# Antes do culto\n- Chegar 30 minutos antes\n- Orar com a equipe\n\n# Durante\nComo cada função atua…' }, m.texto) as HTMLTextAreaElement;
    trocar(alvo,
      h('section', { class: 'cartao' }, h('h2', null, `Manual · ${nome}`),
        h('p', { class: 'ajuda' }, 'Use "# " no começo da linha para um título e "- " para itens de lista. As instruções de cada função ficam na escala.'),
        area,
        h('div', { class: 'linha linha-esquerda' },
          h('button', { class: 'botao botao-primario', type: 'button',
            onclick: executar(() => rpc('salvar_manual_ministerio', { p_grupo: params.id, p_texto: area.value }), 'Manual salvo.', recarregar) }, 'Salvar'),
          h('button', { class: 'botao-link', type: 'button', onclick: recarregar }, 'Cancelar'))));
    area.focus();
  };
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' }, h('h2', null, `Manual · ${nome}`),
        m.posso_editar && h('button', { class: 'botao botao-secundario', type: 'button', onclick: editar }, icone('lapis', 18), m.texto ? 'Editar' : 'Escrever')),
      m.texto ? textoFormatado(m.texto) : h('p', { class: 'pequeno' }, m.posso_editar
        ? 'Escreva aqui como o ministério funciona: horários, cuidados, passo a passo de cada função.'
        : 'A liderança ainda não escreveu o manual.'),
      m.atualizado_em && h('p', { class: 'pequeno' }, `Atualizado por ${m.atualizado_por ?? 'alguém'} em ${new Date(m.atualizado_em).toLocaleDateString('pt-BR')}`)),
    m.funcoes.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Instruções de cada função'),
      m.funcoes.map((f) => h('div', { class: 'manual-funcao' }, h('h3', null, f.nome), h('p', null, f.instrucoes)))));
}

/** Atalhos na página do ministério. */
export function atalhosMinisterio(grupo: string, sirvo: boolean, gere: boolean) {
  if (!sirvo && !gere) return null;
  return h('section', { class: 'cartao cartao-atalho' },
    h('a', { class: 'atalho', href: `#/escalas/${grupo}` },
      h('span', { class: 'atalho-icone' }, icone('agenda', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Escala do mês'), h('small', null, gere ? 'Montar, publicar e funções' : 'Quem serve em cada culto')),
      icone('seta', 16)),
    h('a', { class: 'atalho', href: `#/ministerios/${grupo}/manual` },
      h('span', { class: 'atalho-icone' }, icone('livro', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Manual do ministério'), h('small', null, 'Como servir em cada função')),
      icone('seta', 16)));
}
