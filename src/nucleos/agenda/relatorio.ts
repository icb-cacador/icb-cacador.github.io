// Relatório de culto: pessoas (adultos e crianças), tema, quem ministrou, decisões e visitantes.
// Preenchem: pastores, ADM, a liderança do Raízes e quem está escalado no Boas-vindas daquele culto
// (culto sem escala do Raízes publicada: quem serve no Raízes). Visitantes e decisões com nome entram no acompanhamento do Raízes.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { diaLocal, hojeLocal, horaLocal, quandoEvento, somarDias } from './agenda';

type Decisao = 'aceitou_jesus' | 'batismo' | 'reconciliacao';
export const DECISOES: Record<Decisao, string> = {
  aceitou_jesus: 'Aceitou Jesus', batismo: 'Quer se batizar', reconciliacao: 'Reconciliação',
};
interface Relatorio {
  id: string; adultos: number; criancas: number; tema: string; ministrou: string;
  aceitaram_jesus: number; batismos: number; reconciliacoes: number; observacoes: string;
  preenchido_por_nome: string | null; atualizado_em: string;
}
interface VisitanteCulto { nome: string; celular: string | null; decisao: Decisao | null; primeira_vez: boolean | null; quer_gc: boolean }
interface DadosRelatorio { pode_preencher: boolean; relatorio: Relatorio | null; visitantes: VisitanteCulto[] }
interface LinhaPeriodo {
  evento_id: string; titulo: string; inicio: string; relatorio_id: string | null; adultos: number | null; criancas: number | null;
  tema: string | null; aceitaram_jesus: number | null; batismos: number | null; reconciliacoes: number | null; visitantes: number;
}

async function buscar(evento: string): Promise<DadosRelatorio | null> {
  const { data } = await supabase.rpc('relatorio_culto', { p_evento: evento });
  return (data as DadosRelatorio | null) ?? null;
}
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const domingo = (iso: string) => new Date(diaLocal(iso) + 'T12:00:00Z').getUTCDay() === 0;
const dataCurta = (iso: string) => new Date(diaLocal(iso) + 'T12:00:00Z')
  .toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).replace('.', '');

function numeros(r: Pick<Relatorio, 'adultos' | 'criancas' | 'aceitaram_jesus' | 'batismos' | 'reconciliacoes'>, visitantes: number) {
  const item = (valor: number, rotulo: string) => h('div', { class: 'rc-numero' }, h('strong', null, String(valor)), h('small', null, rotulo));
  return h('div', { class: 'rc-resumo' },
    h('p', { class: 'rc-pessoas-total' }, h('strong', null, String(r.adultos + r.criancas)), ' pessoas',
      h('small', null, `${r.adultos} adultos · ${r.criancas} crianças`)),
    h('div', { class: 'rc-numeros' },
      item(visitantes, visitantes === 1 ? 'visitante' : 'visitantes'),
      item(r.aceitaram_jesus, 'aceitaram Jesus'),
      item(r.batismos, 'batismos'),
      item(r.reconciliacoes, 'reconciliações')));
}

/** Seção na página do culto: resumo e botão de preencher/editar. Só para quem vê relatórios. */
export async function secaoRelatorioCulto(evento: { id: string; tipo: string; inicio: string; cancelado: boolean }) {
  if (evento.tipo !== 'culto' || evento.cancelado || diaLocal(evento.inicio) > hojeLocal()) return null;
  const d = await buscar(evento.id).catch(() => null);
  if (!d) return null;
  const r = d.relatorio;
  return h('section', { class: 'cartao' },
    h('h2', null, 'Relatório do culto'),
    r ? [
      numeros(r, d.visitantes.length),
      r.tema && h('p', null, h('strong', null, 'Tema: '), r.tema, r.ministrou && ` · ${r.ministrou}`),
      h('p', { class: 'pequeno' }, `Preenchido por ${r.preenchido_por_nome ?? 'alguém'}`),
    ] : h('p', { class: 'pequeno' }, d.pode_preencher ? 'Ainda sem relatório. Leva 2 minutos.' : 'Ainda sem relatório.'),
    h('div', { class: 'linha' },
      d.pode_preencher && h('a', { class: `botao ${r ? 'botao-secundario' : 'botao-primario'}`, href: `#/agenda/${evento.id}/relatorio` },
        icone('lapis', 18), r ? 'Editar relatório' : 'Preencher relatório'),
      r && !d.pode_preencher && h('a', { class: 'botao botao-secundario', href: `#/agenda/${evento.id}/relatorio` }, 'Ver relatório completo')),
  );
}

// ---------------------------------------------------------------------
// Formulário (e leitura, para quem só vê)
// ---------------------------------------------------------------------
export async function telaRelatorioCulto(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const [{ data: evs }, d] = await Promise.all([supabase.rpc('evento_detalhe', { p_evento: params.id }), buscar(params.id)]);
  const ev = ((evs ?? []) as { id: string; titulo: string; inicio: string; fim: string; tipo: string }[])[0];
  if (!ev || !d || ev.tipo !== 'culto') {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Relatório não disponível'),
      h('p', null, 'Os relatórios de culto são da liderança e do Boas-vindas (Raízes).'),
      h('a', { class: 'botao botao-secundario', href: '#/agenda' }, 'Ver a agenda')));
  }
  const r = d.relatorio;
  const cabeca = h('div', { class: 'cartao' }, h('h2', null, ev.titulo), h('p', { class: 'pequeno' }, quandoEvento(ev.inicio, ev.fim)));

  if (!d.pode_preencher) {
    return trocar(alvo, cabeca, r
      ? h('section', { class: 'cartao' },
        numeros(r, d.visitantes.length),
        r.tema && h('p', null, h('strong', null, 'Tema: '), r.tema),
        r.ministrou && h('p', null, h('strong', null, 'Ministrou: '), r.ministrou),
        r.observacoes && h('p', { class: 'evento-descricao' }, r.observacoes),
        h('p', { class: 'pequeno' }, `Preenchido por ${r.preenchido_por_nome ?? 'alguém'}`))
      : h('p', { class: 'vazio' }, 'Este culto ainda não tem relatório.'),
      listaVisitantes(d.visitantes));
  }

  const num = (valor: number | undefined, rotulo: string) => {
    const i = h('input', { type: 'number', min: 0, max: 100000, inputmode: 'numeric', value: String(valor ?? 0) }) as HTMLInputElement;
    i.addEventListener('focus', () => i.select());
    return [i, h('label', { class: 'campo' }, rotulo, i)] as const;
  };
  const [adultos, cAdultos] = num(r?.adultos, 'Adultos');
  const [criancas, cCriancas] = num(r?.criancas, 'Crianças');
  const total = h('p', { class: 'rc-total' });
  const somar = () => { total.textContent = `Total: ${plural((+adultos.value || 0) + (+criancas.value || 0), 'pessoa', 'pessoas')}`; };
  adultos.addEventListener('input', somar); criancas.addEventListener('input', somar); somar();
  const tema = h('input', { type: 'text', maxlength: 200, value: r?.tema ?? '', placeholder: 'Ex.: Geração cheia do Espírito' }) as HTMLInputElement;
  const ministrou = h('input', { type: 'text', maxlength: 120, value: r?.ministrou ?? '', placeholder: 'Quem trouxe a Palavra' }) as HTMLInputElement;
  const [aceitaram, cAceitaram] = num(r?.aceitaram_jesus, 'Aceitaram Jesus');
  const [batismos, cBatismos] = num(r?.batismos, 'Batismo');
  const [reconciliacoes, cReconc] = num(r?.reconciliacoes, 'Reconciliações');
  const obs = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Algo que a liderança precisa saber (opcional)' }, r?.observacoes ?? '') as HTMLTextAreaElement;

  // Visitantes novos deste preenchimento (os já salvos estão no Raízes e aparecem abaixo).
  const linhas = h('div', { class: 'rc-visitantes' });
  const novaLinha = () => {
    const nome = h('input', { type: 'text', maxlength: 120, placeholder: 'Nome', 'aria-label': 'Nome do visitante' }) as HTMLInputElement;
    const cel = h('input', { type: 'tel', inputmode: 'tel', maxlength: 20, placeholder: 'Celular (opcional)', 'aria-label': 'Celular' }) as HTMLInputElement;
    const primeira = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
    const querGC = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const decisao = h('select', { 'aria-label': 'Decisão' }, h('option', { value: '' }, 'Sem decisão'),
      Object.entries(DECISOES).map(([k, v]) => h('option', { value: k }, v))) as HTMLSelectElement;
    const linha = h('div', { class: 'rc-visitante' },
      h('div', { class: 'rc-visitante-campos' }, nome, cel),
      h('div', { class: 'linha' },
        h('label', { class: 'checkbox' }, primeira, 'Primeira vez'),
        h('label', { class: 'checkbox' }, querGC, 'Quer um GC'),
        decisao,
        h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Tirar esta linha', onclick: () => linha.remove() }, '✕')));
    (linha as any).dados = () => ({ nome: nome.value.trim(), celular: cel.value.trim(), primeira_vez: primeira.checked,
      quer_gc: querGC.checked, decisao: decisao.value || null });
    linhas.append(linha);
    nome.focus();
  };

  const botao = h('button', { type: 'submit', class: 'botao botao-primario' }, r ? 'Salvar alterações' : 'Salvar relatório') as HTMLButtonElement;
  const form = h('form', { class: 'cartao form-relatorio-culto', onsubmit: async (ev2: Event) => {
    ev2.preventDefault();
    const visitantes = [...linhas.children].map((l) => (l as any).dados()).filter((v) => v.nome);
    botao.disabled = true;
    const { error } = await supabase.rpc('salvar_relatorio_culto', { p_evento: ev.id, p_dados: {
      adultos: +adultos.value || 0, criancas: +criancas.value || 0, tema: tema.value, ministrou: ministrou.value,
      aceitaram_jesus: +aceitaram.value || 0, batismos: +batismos.value || 0, reconciliacoes: +reconciliacoes.value || 0,
      observacoes: obs.value, visitantes,
    } });
    botao.disabled = false;
    if (error) return avisar(mensagemDeErro(error), 'erro');
    avisar(visitantes.length ? `Relatório salvo. ${plural(visitantes.length, 'visitante foi', 'visitantes foram')} para o Raízes.` : 'Relatório salvo.');
    location.hash = `#/agenda/${ev.id}`;
  } },
    h('h2', null, 'Pessoas'),
    h('div', { class: 'grade-2 rc-pessoas' }, cAdultos, cCriancas),
    total,
    h('h2', null, 'Palavra'),
    h('label', { class: 'campo' }, 'Tema', tema),
    h('label', { class: 'campo' }, 'Quem ministrou', ministrou),
    h('h2', null, 'Decisões'),
    h('div', { class: 'grade-3 rc-decisoes' }, cAceitaram, cBatismos, cReconc),
    h('p', { class: 'ajuda' }, 'Se souber o nome, coloque nos visitantes com a decisão: o Raízes acompanha. Quem tem nome já entra na contagem.'),
    h('h2', null, 'Visitantes'),
    h('p', { class: 'ajuda' }, 'Quem preencheu o cartão (QR) já está no Raízes. Aqui vão os que não preencheram.'),
    linhas,
    h('button', { type: 'button', class: 'botao botao-secundario', onclick: novaLinha }, '+ Adicionar visitante'),
    h('label', { class: 'campo' }, 'Observações', obs),
    botao,
  );
  trocar(alvo, cabeca, form, d.visitantes.length ? listaVisitantes(d.visitantes, 'Já registrados neste culto') : null);
}

function listaVisitantes(vs: VisitanteCulto[], titulo = 'Visitantes') {
  if (!vs.length) return null;
  return h('section', { class: 'cartao' },
    h('h2', null, titulo),
    h('ul', { class: 'rc-lista-visitantes' }, vs.map((v) => h('li', null,
      h('strong', null, v.nome),
      h('div', { class: 'selos' },
        v.primeira_vez && h('span', { class: 'selo' }, 'Primeira vez'),
        v.quer_gc && h('span', { class: 'selo selo-lider' }, 'Quer um GC'),
        v.decisao && h('span', { class: 'selo selo-decisao' }, DECISOES[v.decisao]))))),
    h('a', { class: 'pequeno', href: '#/raizes' }, 'Acompanhar no Raízes →'));
}

// ---------------------------------------------------------------------
// Lista e totais do período
// ---------------------------------------------------------------------
const PERIODOS: [string, string, number][] = [['30', '30 dias', 30], ['90', '3 meses', 90], ['365', '12 meses', 365]];

export async function telaRelatoriosCulto(alvo: HTMLElement) {
  if (!estado.veRelatoriosCulto) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Só para a liderança'),
      h('p', null, 'Os relatórios de culto são da liderança e do Boas-vindas (Raízes).')));
  }
  let periodo = '30';
  const corpo = h('div');
  const chips = h('div', { class: 'chips' });
  const desenhar = async () => {
    trocar(chips, PERIODOS.map(([v, r]) => h('button', { type: 'button', class: `chip${v === periodo ? ' ativo' : ''}`,
      onclick: () => { periodo = v; desenhar(); } }, r)));
    trocar(corpo, h('div', { class: 'carregando' }, 'Carregando…'));
    const dias = PERIODOS.find((p) => p[0] === periodo)![2];
    const { data, error } = await supabase.rpc('relatorios_culto', { p_de: somarDias(hojeLocal(), -dias), p_ate: hojeLocal() });
    if (error) return trocar(corpo, h('p', { class: 'erro' }, mensagemDeErro(error)));
    const linhas = (data ?? []) as LinhaPeriodo[];
    const feitos = linhas.filter((l) => l.relatorio_id);
    const soma = (k: keyof LinhaPeriodo) => feitos.reduce((t, l) => t + ((l[k] as number) ?? 0), 0);
    const celebracoes = feitos.filter((l) => /celebra|ceia/i.test(l.titulo));
    const media = celebracoes.length
      ? Math.round(celebracoes.reduce((t, l) => t + (l.adultos ?? 0) + (l.criancas ?? 0), 0) / celebracoes.length) : null;
    trocar(corpo,
      h('section', { class: 'cartao' },
        h('h2', null, 'No período'),
        h('div', { class: 'rc-numeros' },
          media !== null && h('div', { class: 'rc-numero' }, h('strong', null, String(media)), h('small', null, 'média aos domingos')),
          h('div', { class: 'rc-numero' }, h('strong', null, String(soma('visitantes'))), h('small', null, 'visitantes')),
          h('div', { class: 'rc-numero' }, h('strong', null, String(soma('aceitaram_jesus'))), h('small', null, 'aceitaram Jesus')),
          h('div', { class: 'rc-numero' }, h('strong', null, String(soma('batismos'))), h('small', null, 'batismos')),
          h('div', { class: 'rc-numero' }, h('strong', null, String(soma('reconciliacoes'))), h('small', null, 'reconciliações'))),
        h('p', { class: 'pequeno' }, `${plural(feitos.length, 'culto com relatório', 'cultos com relatório')} de ${linhas.length}.`)),
      linhas.length
        ? h('ul', { class: 'cartao rc-periodo' }, linhas.map((l) => h('li', null,
          h('a', { href: `#/agenda/${l.evento_id}/relatorio` },
            h('span', { class: 'rc-data' }, dataCurta(l.inicio), h('small', null, horaLocal(l.inicio))),
            h('span', { class: 'rc-texto' }, h('strong', null, l.titulo),
              h('small', null, l.relatorio_id
                ? [plural((l.adultos ?? 0) + (l.criancas ?? 0), 'pessoa', 'pessoas'), l.visitantes && plural(l.visitantes, 'visitante', 'visitantes'),
                  l.aceitaram_jesus && plural(l.aceitaram_jesus, 'aceitou Jesus', 'aceitaram Jesus'), l.tema].filter(Boolean).join(' · ')
                : 'Sem relatório')),
            !l.relatorio_id && domingo(l.inicio) && h('span', { class: 'selo selo-pendente' }, 'Pendente'),
            icone('seta', 16)))))
        : h('p', { class: 'vazio' }, 'Nenhum culto no período.'),
    );
  };
  trocar(alvo, h('p', { class: 'ajuda' }, 'Números dos cultos, preenchidos pela liderança e pelo Boas-vindas. Toque num culto para ver ou preencher.'), chips, corpo);
  await desenhar();
}

/** Início de quem é do Raízes (liderança e Boas-vindas): cultos recentes ainda sem relatório. */
export async function cartaoRelatoriosPendentes(): Promise<HTMLElement | null> {
  const { data } = await supabase.rpc('relatorios_culto_pendentes');
  const pend = (data ?? []) as { evento_id: string; titulo: string; inicio: string }[];
  if (!pend.length) return null;
  return h('section', { class: 'cartao cartao-borda' },
    h('h2', null, 'Relatório de culto'),
    h('p', { class: 'pequeno' }, pend.length === 1 ? 'Falta o relatório deste culto:' : 'Faltam os relatórios destes cultos:'),
    pend.map((p) => h('a', { class: 'atalho', href: `#/agenda/${p.evento_id}/relatorio` },
      h('span', { class: 'atalho-icone' }, icone('ficha', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, p.titulo), h('small', null, `${dataCurta(p.inicio)} · ${horaLocal(p.inicio)}`)),
      icone('seta', 16))));
}
