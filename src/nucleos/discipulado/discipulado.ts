// Discipulado (N3): quem cuida de quem, encontros privados (discipulador + pastores), árvore,
// painel de cuidado para os pastores e guia de encontros.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nivelPapel } from '../base/sessao';
import { supabase } from '../base/supabase';
import { dataBR, linkWhatsApp } from '../pessoas/dados';
import { secaoMetasDiscipulado } from '../metas/metas';
import { hojeLocal } from '../agenda/agenda';

interface Resumo {
  id: string; pessoa_id: string; nome: string; celular: string | null; desde: string; ultimo_encontro: string | null;
  encontros: number; dias_sem_encontro: number; gc: string | null; faltas_gc: number; proximo_guia: string | null;
}
interface PessoaGC { id: string; nome: string; papel: string; discipulador_id: string | null; discipulador: string | null }
interface Discipulador { id: string; nome: string; motivo: 'pastor' | 'lider_gc' | 'indicado'; n: number }
interface Meu {
  gestor: boolean; posso_discipular: boolean; limite: number; dias_sem_encontro: number; faltas_gc: number;
  meu_discipulador: { nome: string; celular: string | null; desde: string; ultimo_encontro: string | null } | null;
  discipulos: Resumo[]; no_ramo: number;
  meus_gcs: { id: string; nome: string; pessoas: PessoaGC[] }[];
  discipuladores: Discipulador[];
}
interface Encontro { id: string; data: string; guia_id: string | null; guia: string | null; tema: string | null; conversa: string | null; proximos_passos: string | null }
interface Cfg { limite: number; dias_sem_encontro: number; faltas_gc: number }
interface Detalhe extends Resumo { cfg: Cfg; meu: boolean; ativo: boolean; fim: string | null; discipulador: string; encontros_lista: Encontro[]; guia_feito: string[] }
interface ItemGuia { id?: string; ordem?: number; titulo: string; descricao: string | null }
interface No { discipulado_id: string; pessoa_id: string; nome: string; discipulador_id: string; ultimo_encontro: string | null; dias_sem_encontro: number }
interface Arvore { todos: boolean; raiz: string | null; limite: number; dias_sem_encontro: number; nos: No[]; pessoas: Record<string, string> }
interface Cuidado {
  limite: number; dias_sem_encontro: number; faltas_gc: number;
  sem_discipulador: { id: string; nome: string; papel: string; gc: string | null }[];
  sobrecarregados: { id: string; nome: string; n: number }[];
  sem_encontro: { discipulado_id: string; discipulo: string; discipulador: string; dias: number; nunca: boolean }[];
  faltando_gc: { id: string; nome: string; gc: string; faltas: number; discipulador: string | null }[];
  membros: { id: string; nome: string; papel: string; motivo: Discipulador['motivo'] | null }[];
}

const MOTIVO: Record<Discipulador['motivo'], string> = { pastor: 'Pastor(a)', lider_gc: 'Líder de GC', indicado: 'Indicado(a)' };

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
    avisar(mensagemDeErro(e), 'erro');
  }
};
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const souMembro = () => nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('membro');
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const haDias = (dias: number) => (dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`);
const whats = (celular: string | null, nome: string) => celular
  ? h('a', { class: 'botao-icone', href: linkWhatsApp(celular), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${nome}` }, icone('conversa', 20))
  : null;
const atalho = (href: string, ic: string, titulo: string, sub: string) =>
  h('a', { class: 'atalho', href },
    h('span', { class: 'atalho-icone' }, icone(ic, 20)),
    h('span', { class: 'atalho-texto' }, h('strong', null, titulo), h('small', null, sub)),
    icone('seta', 16));

/** Selos de alerta de um discipulado */
function selos(r: { ultimo_encontro: string | null; dias_sem_encontro: number; faltas_gc: number }, dias: number, faltas: number) {
  return h('div', { class: 'selos' },
    r.dias_sem_encontro > dias && h('span', { class: 'selo selo-pendente' },
      r.ultimo_encontro ? `Sem encontro há ${r.dias_sem_encontro} dias` : `Sem encontro (começou há ${r.dias_sem_encontro} dias)`),
    r.faltas_gc >= faltas && h('span', { class: 'selo selo-pendente' }, `Faltou ${r.faltas_gc} encontros do GC`));
}

/** Select com quem pode discipular ("Nome · 3") */
function seletorDiscipulador(lista: Discipulador[], atual: string | null, excluir: string, aoMudar: (id: string | null) => void, rotulo: string) {
  const s = h('select', { 'aria-label': rotulo, class: 'select-discipulador' },
    h('option', { value: '' }, atual ? 'Sem discipulador (encerrar)' : 'Escolher discipulador…'),
    lista.filter((d) => d.id !== excluir).map((d) => h('option', { value: d.id, selected: d.id === atual }, `${d.nome} · ${d.n}`)));
  s.addEventListener('change', () => aoMudar(s.value || null));
  return s;
}

// =====================================================================
// Meu discipulado
// =====================================================================
export async function telaDiscipulado(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let m: Meu;
  try {
    m = await rpc<Meu>('meu_discipulado');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaDiscipulado(alvo);

  const meu = m.meu_discipulador
    ? h('section', { class: 'cartao cartao-azul' },
        h('p', { class: 'rotulo' }, 'Quem caminha com você'),
        h('div', { class: 'linha-pessoa' },
          h('div', null,
            h('strong', null, m.meu_discipulador.nome),
            h('p', { class: 'pequeno' }, [
              `Desde ${dataBR(m.meu_discipulador.desde)}`,
              m.meu_discipulador.ultimo_encontro && `último encontro em ${dataBR(m.meu_discipulador.ultimo_encontro)}`,
            ].filter(Boolean).join(' · '))),
          whats(m.meu_discipulador.celular, m.meu_discipulador.nome)))
    : souMembro() && h('section', { class: 'cartao' },
        h('h2', null, 'Discipulado'),
        h('p', null, 'Discipulado é caminhar junto: alguém mais maduro na fé cuida de você, ora por você e ajuda nos próximos passos.'),
        h('p', { class: 'pequeno' }, 'Você ainda não tem um discipulador. Converse com a liderança do seu Grupo da Casa.'));

  const discipulos = (m.posso_discipular || m.discipulos.length > 0) && h('section', null,
    h('h2', { class: 'titulo-secao' }, `Quem você discipula (${m.discipulos.length})`),
    m.discipulos.length > m.limite && h('p', { class: 'cartao pequeno cartao-borda' },
      `Você está acompanhando mais de ${m.limite} pessoas. Fale com os pastores para dividir o cuidado.`),
    m.discipulos.length
      ? h('ul', { class: 'lista-grupos' }, m.discipulos.map((r) =>
          h('li', null, h('a', { class: 'grupo-item discipulo-item', href: `#/discipulado/${r.id}` },
            h('div', { class: 'discipulo-texto' },
              h('strong', null, r.nome),
              h('span', { class: 'pequeno' }, [
                r.gc ?? 'Sem GC',
                r.ultimo_encontro ? `último encontro ${haDias(r.dias_sem_encontro)}` : 'ainda sem encontro',
              ].join(' · ')),
              r.proximo_guia && h('span', { class: 'pequeno' }, `Próximo do guia: ${r.proximo_guia}`),
              selos(r, m.dias_sem_encontro, m.faltas_gc)),
            icone('seta', 18)))))
      : h('p', { class: 'cartao pequeno' }, 'Ninguém ainda. Quando a liderança do GC ou os pastores ligarem alguém a você, a pessoa aparece aqui.'));

  const atalhos = (m.gestor || m.discipulos.length > 0) && h('section', { class: 'cartao cartao-atalho' },
    atalho('#/discipulado/arvore', 'pessoas', 'Árvore do discipulado', m.gestor ? 'Quem cuida de quem na igreja' : `Você e quem está abaixo (${m.no_ramo})`),
    m.gestor && atalho('#/discipulado/cuidado', 'coracao', 'Cuidado pastoral', 'Alertas, quem está sem discipulador e quem pode discipular'),
    m.gestor && atalho('#/discipulado/guia', 'livro', 'Guia de encontros', 'Os assuntos sugeridos para os encontros'));

  const gcs = m.meus_gcs.map((g) => h('section', { class: 'cartao' },
    h('h2', null, `${g.nome}: quem cuida de quem`),
    h('p', { class: 'pequeno' }, 'Como líder do GC, você liga cada pessoa a um discipulador. O número ao lado do nome é quantas pessoas ele já acompanha.'),
    h('ul', { class: 'lista-simples lista-gc-discipulado' }, g.pessoas.map((p) =>
      h('li', null,
        h('span', null, h('strong', null, p.nome), !p.discipulador_id && h('small', { class: 'texto-alerta' }, 'Sem discipulador')),
        p.id === estado.pessoa?.id
          ? h('small', null, p.discipulador ? `Discipulador: ${p.discipulador}` : 'Os pastores definem o seu discipulador.')
          : seletorDiscipulador(m.discipuladores, p.discipulador_id, p.id, (id) => executar(
          () => rpc('definir_discipulador', { p_discipulo: p.id, p_discipulador: id }),
          id ? 'Discipulador definido. Os dois recebem um aviso.' : 'Discipulado encerrado.', recarregar)(),
        `Discipulador de ${p.nome}`)))),
  ));

  trocar(alvo, meu, discipulos, atalhos, gcs);
}

/** Card do Início: discipulados que precisam de atenção e (pastores) membros sem discipulador */
export async function cartaoDiscipuladoInicio(): Promise<HTMLElement | null> {
  if (!souMembro()) return null;
  const a = await rpc<{ meus: Resumo[]; cfg: Cfg; tenho_discipulos: boolean; sem_discipulador: number | null } | null>('alertas_discipulado');
  if (!a) return null;
  const linhas = [
    ...a.meus.slice(0, 2).map((r) => r.faltas_gc >= a.cfg.faltas_gc && r.dias_sem_encontro <= a.cfg.dias_sem_encontro
      ? `${r.nome}: faltou ${r.faltas_gc} encontros do GC`
      : `${r.nome}: ${r.ultimo_encontro ? `sem encontro há ${r.dias_sem_encontro} dias` : 'ainda sem encontro'}`),
    a.meus.length > 2 && `e mais ${a.meus.length - 2}`,
    a.sem_discipulador ? plural(a.sem_discipulador, 'membro sem discipulador', 'membros sem discipulador') : null,
  ].filter(Boolean) as string[];
  if (!linhas.length) return null;
  const href = a.meus.length ? '#/discipulado' : '#/discipulado/cuidado';
  return h('a', { class: 'cartao cartao-link cartao-borda', href },
    icone('coracao', 26),
    h('div', null, h('strong', null, 'Cuidado no discipulado'), linhas.map((l) => h('p', { class: 'pequeno' }, l))),
    icone('seta', 20));
}

/** Card na aba Crescer */
export function cartaoDiscipuladoCrescer() {
  if (!souMembro()) return null;
  return h('a', { class: 'cartao cartao-link', href: '#/discipulado' },
    icone('coracao', 28),
    h('div', null, h('strong', null, 'Discipulado'), h('p', { class: 'pequeno' }, 'Quem caminha com você e quem você acompanha.')),
    icone('seta', 20));
}

// =====================================================================
// Um discipulado: encontros
// =====================================================================
export async function telaDiscipuladoDetalhe(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let d: Detalhe;
  let guia: ItemGuia[];
  try {
    [d, guia] = await Promise.all([rpc<Detalhe>('discipulado_detalhe', { p_discipulado: params.id }), rpc<ItemGuia[]>('guia_discipulado')]);
  } catch (e) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Discipulado'), h('p', null, mensagemDeErro(e))));
  }
  const recarregar = () => telaDiscipuladoDetalhe(alvo, params);
  const metas = d.meu ? await secaoMetasDiscipulado(d.id, d.nome) : null;
  const feito = new Set(d.guia_feito);

  const cabeca = h('section', { class: 'cartao' },
    h('div', { class: 'linha-pessoa' },
      h('div', null,
        h('h2', null, d.nome),
        h('p', { class: 'pequeno' }, [
          d.meu ? null : `Discipulador: ${d.discipulador}`,
          d.gc ? `GC ${d.gc}` : 'Sem GC',
          `desde ${dataBR(d.desde)}`,
          d.fim && `encerrado em ${dataBR(d.fim)}`,
        ].filter(Boolean).join(' · '))),
      d.meu && whats(d.celular, d.nome)),
    selos(d, d.cfg.dias_sem_encontro, d.cfg.faltas_gc),
    d.meu && h('p', { class: 'pequeno' }, h('a', { href: `#/trilho/pessoa/${d.pessoa_id}` }, `Ver o Trilho de ${d.nome.split(' ')[0]} →`)),
    h('p', { class: 'pequeno nota-privada' }, icone('escudo', 14), ' O que você anota aqui só você e os pastores leem.'));

  const formulario = (e: Encontro | null) => {
    const data = h('input', { type: 'date', required: true, max: hojeLocal(), value: e?.data ?? hojeLocal() });
    const guiaSel = h('select', null,
      h('option', { value: '' }, 'Assunto livre'),
      guia.map((g) => h('option', { value: g.id!, selected: e?.guia_id === g.id }, `${feito.has(g.id!) && e?.guia_id !== g.id ? '✓ ' : ''}${g.ordem}. ${g.titulo}`)));
    if (!e) {
      const proximo = guia.find((g) => g.titulo === d.proximo_guia);
      if (proximo) guiaSel.value = proximo.id!;
    }
    const tema = h('input', { type: 'text', maxlength: 120, placeholder: 'Opcional', value: e?.tema ?? '' });
    const conversa = h('textarea', { rows: 4, maxlength: 4000, placeholder: 'Como a pessoa está, o que conversaram, motivos de oração' }, e?.conversa ?? '');
    const passos = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Ex.: ler o evangelho de Marcos, conversar sobre o batismo' }, e?.proximos_passos ?? '');
    const form = h('form', { class: 'cartao form-encontro' },
      h('h2', null, e ? 'Editar encontro' : 'Registrar encontro'),
      h('label', { class: 'campo' }, 'Data', data),
      h('label', { class: 'campo' }, 'Assunto do guia', guiaSel),
      h('label', { class: 'campo' }, 'Tema', tema),
      h('label', { class: 'campo' }, 'Conversa', conversa),
      h('label', { class: 'campo' }, 'Próximos passos', passos),
      h('div', { class: 'acoes' },
        h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
        h('button', { class: 'botao-link', type: 'button', onclick: recarregar }, 'Cancelar')));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void executar(() => rpc('registrar_encontro_discipulado', {
        p_id: e?.id ?? null, p_discipulado: d.id,
        p_dados: { data: data.value, guia_id: guiaSel.value || null, tema: tema.value, conversa: conversa.value, proximos_passos: passos.value },
      }), 'Encontro salvo.', recarregar)();
    });
    return form;
  };

  const lista = h('section', null,
    h('h2', { class: 'titulo-secao' }, `Encontros (${d.encontros_lista.length})`),
    d.encontros_lista.length
      ? h('ul', { class: 'lista-encontros' }, d.encontros_lista.map((e) => {
          const li = h('li', { class: 'cartao encontro-item' },
            h('div', { class: 'encontro-cabeca' },
              h('strong', null, dataBR(e.data)),
              (e.guia || e.tema) && h('span', null, [e.guia, e.tema].filter(Boolean).join(' · '))),
            e.conversa && h('p', { class: 'texto-quebra' }, e.conversa),
            e.proximos_passos && h('p', { class: 'pequeno' }, h('strong', null, 'Próximos passos: '), e.proximos_passos),
            d.meu && h('div', { class: 'acoes' },
              h('button', { class: 'botao-link', type: 'button', onclick: () => trocar(li, formulario(e)) }, 'Editar'),
              h('button', { class: 'botao-link texto-perigo', type: 'button', onclick: (ev: Event) => {
                if (!confirm('Apagar este encontro?')) return;
                void executar(() => rpc('apagar_encontro_discipulado', { p_id: e.id }), 'Encontro apagado.', recarregar)(ev);
              } }, 'Apagar')));
          return li;
        }))
      : h('p', { class: 'cartao pequeno' }, d.meu ? 'Nenhum encontro registrado ainda.' : 'Nenhum encontro registrado.'));

  const guiaLista = guia.length > 0 && h('section', { class: 'cartao' },
    h('h2', null, 'Guia de encontros'),
    h('ol', { class: 'lista-guia' }, guia.map((g) => h('li', { class: feito.has(g.id!) ? 'feito' : '' },
      h('strong', null, `${feito.has(g.id!) ? '✓ ' : ''}${g.titulo}`), g.descricao && h('small', null, g.descricao)))));

  const novo = d.meu && h('div', null);
  if (novo) trocar(novo, h('button', { class: 'botao botao-primario botao-bloco', type: 'button',
    onclick: () => { trocar(novo, formulario(null)); novo.querySelector('textarea')?.focus(); } }, '+ Registrar encontro'));
  trocar(alvo, cabeca, novo, metas, lista, guiaLista);
}

// =====================================================================
// Árvore
// =====================================================================
export async function telaArvoreDiscipulado(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let a: Arvore;
  try {
    a = await rpc<Arvore>('arvore_discipulado');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const eu = estado.pessoa?.id;
  const filhos = new Map<string, No[]>();
  for (const n of a.nos) filhos.set(n.discipulador_id, [...(filhos.get(n.discipulador_id) ?? []), n]);
  const discipulos = new Set(a.nos.map((n) => n.pessoa_id));
  const raizes = a.raiz ? [a.raiz] : Object.keys(a.pessoas).filter((id) => !discipulos.has(id))
    .sort((x, y) => a.pessoas[x].localeCompare(a.pessoas[y]));
  const visto = new Set<string>();

  const ramo = (id: string): HTMLElement | null => {
    const lista = filhos.get(id);
    if (!lista?.length || visto.has(id)) return null;
    visto.add(id);
    return h('ul', { class: 'arvore' }, lista.map((n) => {
      const qtd = filhos.get(n.pessoa_id)?.length ?? 0;
      const podeAbrir = a.todos || n.discipulador_id === eu;
      const rotulo = h('span', { class: 'arvore-nome' },
        h('strong', null, n.nome),
        qtd > 0 && h('small', { class: qtd > a.limite ? 'texto-alerta' : '' }, ` · cuida de ${qtd}`),
        n.dias_sem_encontro > a.dias_sem_encontro && h('small', { class: 'texto-alerta' },
          n.ultimo_encontro ? ` · sem encontro há ${n.dias_sem_encontro} dias` : ' · sem encontro'));
      return h('li', null, podeAbrir ? h('a', { href: `#/discipulado/${n.discipulado_id}` }, rotulo) : rotulo, ramo(n.pessoa_id));
    }));
  };

  const arvores = raizes.map((r) => {
    const qtd = filhos.get(r)?.length ?? 0;
    return h('section', { class: 'cartao arvore-cartao' },
      h('p', { class: 'arvore-raiz' }, h('strong', null, r === eu ? 'Você' : a.pessoas[r]), ` · cuida de ${qtd}`),
      ramo(r) ?? h('p', { class: 'pequeno' }, 'Ninguém ainda.'));
  });
  trocar(alvo,
    h('p', { class: 'pequeno intro' }, a.todos
      ? 'Toda a igreja: cada nome mostra quem a pessoa acompanha. Toque para ver os encontros.'
      : 'Você e quem está abaixo de você. Os encontros de cada discipulado ficam com quem discipula e com os pastores.'),
    arvores.length ? arvores : h('p', { class: 'cartao pequeno' }, 'Nenhum discipulado ainda.'));
}

// =====================================================================
// Cuidado pastoral
// =====================================================================
export async function telaCuidadoDiscipulado(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let c: Cuidado;
  try {
    c = await rpc<Cuidado>('cuidado_discipulado');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaCuidadoDiscipulado(alvo);
  const discipuladores: Discipulador[] = c.membros.filter((m) => m.motivo).map((m) => ({ id: m.id, nome: m.nome, motivo: m.motivo!, n: 0 }));
  // quantos cada um acompanha (a partir dos alertas não dá; contamos pelo resumo do servidor na árvore)
  const arvore = await rpc<Arvore>('arvore_discipulado').catch(() => null);
  for (const d of discipuladores) d.n = arvore?.nos.filter((n) => n.discipulador_id === d.id).length ?? 0;

  const definir = (pessoa: string, nome: string) => seletorDiscipulador(discipuladores, null, pessoa,
    (id) => executar(() => rpc('definir_discipulador', { p_discipulo: pessoa, p_discipulador: id }),
      'Discipulador definido. Os dois recebem um aviso.', recarregar)(), `Discipulador de ${nome}`);

  const bloco = (titulo: string, vazio: string, itens: HTMLElement[], ajuda?: string) => h('section', { class: 'cartao' },
    h('h2', null, `${titulo} (${itens.length})`),
    ajuda && h('p', { class: 'pequeno' }, ajuda),
    itens.length ? h('ul', { class: 'lista-simples lista-cuidado' }, itens) : h('p', { class: 'pequeno' }, vazio));

  const semDisc = bloco('Membros sem discipulador', 'Todos os membros têm discipulador.',
    c.sem_discipulador.map((p) => h('li', null, h('span', null, h('strong', null, p.nome), h('small', null, p.gc ? `GC ${p.gc}` : 'Sem GC')), definir(p.id, p.nome))));
  const semEnc = bloco(`Sem encontro há mais de ${c.dias_sem_encontro} dias`, 'Nenhum discipulado parado.',
    c.sem_encontro.map((x) => h('li', null, h('a', { href: `#/discipulado/${x.discipulado_id}` },
      h('strong', null, x.discipulo), h('small', null, `Com ${x.discipulador} · ${x.nunca ? `nenhum encontro em ${x.dias} dias` : `${x.dias} dias`}`)))));
  const faltas = bloco(`Faltaram ${c.faltas_gc} ou mais encontros seguidos do GC`, 'Ninguém com faltas seguidas.',
    c.faltando_gc.map((x) => h('li', null, h('span', null, h('strong', null, x.nome),
      h('small', null, `GC ${x.gc} · ${x.faltas} faltas · ${x.discipulador ? `discipulador: ${x.discipulador}` : 'sem discipulador'}`)))));
  const sobre = bloco(`Discipuladores com mais de ${c.limite}`, 'Ninguém acima do limite.',
    c.sobrecarregados.map((x) => h('li', null, h('span', null, h('strong', null, x.nome), h('small', null, `${x.n} pessoas`)))));

  const candidatos = c.membros.filter((m) => !m.motivo);
  const novo = h('select', { 'aria-label': 'Indicar alguém para discipular' },
    h('option', { value: '' }, 'Indicar um membro…'), candidatos.map((m) => h('option', { value: m.id }, m.nome)));
  const quem = h('section', { class: 'cartao' },
    h('h2', null, `Quem pode discipular (${discipuladores.length})`),
    h('p', { class: 'pequeno' }, 'Pastores e líderes de GC já podem. Os demais, só quando um pastor indica.'),
    h('ul', { class: 'lista-simples lista-cuidado' }, discipuladores.map((d) => h('li', null,
      h('span', null, h('strong', null, d.nome), h('small', null, `${MOTIVO[d.motivo]} · cuida de ${d.n}`)),
      d.motivo === 'indicado' && h('button', { class: 'botao-link texto-perigo', type: 'button',
        onclick: executar(() => rpc('marcar_discipulador', { p_pessoa: d.id, p_sim: false }), 'Indicação retirada.', recarregar) }, 'Retirar')))),
    h('div', { class: 'linha-form' }, novo,
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: (ev: Event) => {
        if (!novo.value) return avisar('Escolha um membro.', 'erro');
        void executar(() => rpc('marcar_discipulador', { p_pessoa: novo.value, p_sim: true }), 'Pessoa indicada para discipular.', recarregar)(ev);
      } }, 'Indicar')));

  trocar(alvo, semEnc, faltas, semDisc, sobre, quem);
}

// =====================================================================
// Guia de encontros (pastores)
// =====================================================================
export async function telaGuiaDiscipulado(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let itens: ItemGuia[];
  try {
    itens = await rpc<ItemGuia[]>('guia_discipulado');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const lista = h('ol', { class: 'lista-guia-edicao' });
  const desenhar = () => trocar(lista, itens.map((it, i) => h('li', { class: 'cartao' },
    h('div', { class: 'guia-cabeca' },
      h('input', { type: 'text', maxlength: 80, value: it.titulo, 'aria-label': `Assunto ${i + 1}`,
        oninput: (e: Event) => { it.titulo = (e.target as HTMLInputElement).value; } }),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Subir', disabled: i === 0,
        onclick: () => { [itens[i - 1], itens[i]] = [itens[i], itens[i - 1]]; desenhar(); } }, '↑'),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Descer', disabled: i === itens.length - 1,
        onclick: () => { [itens[i + 1], itens[i]] = [itens[i], itens[i + 1]]; desenhar(); } }, '↓'),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Tirar',
        onclick: () => { itens.splice(i, 1); desenhar(); } }, '×')),
    h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Sugestão para o encontro', 'aria-label': `Descrição do assunto ${i + 1}`,
      oninput: (e: Event) => { it.descricao = (e.target as HTMLTextAreaElement).value; } }, it.descricao ?? ''))));
  desenhar();
  trocar(alvo,
    h('p', { class: 'pequeno intro' }, 'A sequência sugerida para os encontros de discipulado. Quem discipula marca qual assunto conversou, e o app sugere o próximo.'),
    lista,
    h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { itens.push({ titulo: '', descricao: '' }); desenhar(); } }, '+ Novo assunto'),
    h('div', { class: 'barra-salvar' },
      h('button', { class: 'botao botao-primario botao-bloco', type: 'button',
        onclick: executar(() => rpc('salvar_guia_discipulado', { p_itens: itens }), 'Guia salvo.', () => telaGuiaDiscipulado(alvo)) }, 'Salvar guia')));
}
