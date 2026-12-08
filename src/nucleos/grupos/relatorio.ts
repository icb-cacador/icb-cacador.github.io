// Relatório semanal do Grupo da Casa (preenchido em menos de 1 minuto),
// histórico, material da semana e fila para enviar sem internet.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';
import { dataBR, mascararCelular } from '../pessoas/dados';
import { detalharGrupo, rpc, tituloGrupo } from './dados';

interface DadosRelatorio {
  semana: string;
  data_sugerida: string;
  pode_editar: boolean;
  material: { tema: string; referencia: string | null; link: string | null } | null;
  justificativas: string[] | null;
  participantes: { pessoa_id: string; nome: string; foto_url: string | null }[];
  relatorio: null | {
    houve_encontro: boolean; data_encontro: string | null; justificativa: string | null; tema: string | null;
    testemunhos: string | null; cuidado: string | null; enviado_por: string | null; atualizado_em: string;
    presentes: string[]; visitantes: { nome: string; celular: string | null }[];
  };
}

export interface Situacao { grupo_id: string; semana: string; situacao: 'pendente' | 'enviado' | 'sem_encontro'; presentes: number; participantes: number }

export async function situacaoRelatorios(): Promise<Situacao[]> {
  const { data, error } = await supabase.rpc('situacao_relatorios');
  if (error) throw error;
  return (data ?? []) as Situacao[];
}

const somarDias = (iso: string, dias: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
};
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Segunda-feira da semana de uma data AAAA-MM-DD. */
export const segundaDe = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return somarDias(iso, -((d.getDay() + 6) % 7));
};
export const rotuloSemana = (segunda: string) => `${dataBR(segunda).slice(0, 5)} a ${dataBR(somarDias(segunda, 6)).slice(0, 5)}`;

// =====================================================================
// Fila sem internet
// =====================================================================
interface ItemFila { grupo: string; nomeGrupo: string; semana: string; dados: Record<string, unknown>; em: string }
const CHAVE_FILA = 'icb.fila-relatorios';
const lerFila = (): ItemFila[] => {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_FILA) ?? '[]');
  } catch {
    return [];
  }
};
const gravarFila = (f: ItemFila[]) => localStorage.setItem(CHAVE_FILA, JSON.stringify(f));
const ehErroDeRede = (e: unknown) => !navigator.onLine || /fetch|network|Failed to/i.test(String((e as { message?: string })?.message ?? e));

async function enviar(item: ItemFila) {
  await rpc('salvar_relatorio_gc', { p_grupo: item.grupo, p_semana: item.semana, p_dados: item.dados });
}

let enviando = false;
/** Tenta enviar os relatórios guardados no celular. */
export async function enviarFila() {
  if (enviando || !estado.pessoa || !navigator.onLine) return;
  const fila = lerFila();
  if (!fila.length) return;
  enviando = true;
  const resta: ItemFila[] = [];
  let enviados = 0;
  for (const item of fila) {
    try {
      await enviar(item);
      enviados++;
    } catch (e) {
      if (ehErroDeRede(e)) resta.push(item);
      else avisar(`O relatório do GC ${item.nomeGrupo} não foi aceito: ${mensagemDeErro(e)}`, 'erro');
    }
  }
  gravarFila(resta);
  enviando = false;
  if (enviados) avisar(enviados === 1 ? 'O relatório guardado no celular foi enviado ✓' : `${enviados} relatórios guardados no celular foram enviados ✓`);
}
window.addEventListener('online', () => void enviarFila());

// =====================================================================
// Formulário
// =====================================================================
export async function telaRelatorio(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const grupoId = params.id;
  let d: DadosRelatorio;
  let nomeGrupo = '';
  try {
    const [r, g] = await Promise.all([
      rpc<DadosRelatorio>('relatorio_gc', { p_grupo: grupoId, p_semana: params.semana ?? null }),
      detalharGrupo(grupoId),
    ]);
    d = r;
    nomeGrupo = tituloGrupo(g.grupo);
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const rel = d.relatorio;
  const naFila = lerFila().find((x) => x.grupo === grupoId && x.semana === d.semana);

  // Semana: a atual (do último encontro) e as 7 anteriores
  const base = segundaDe(hoje());
  const semanas = Array.from({ length: 8 }, (_, i) => somarDias(base, -7 * i));
  if (!semanas.includes(d.semana)) semanas.push(d.semana);
  const seletorSemana = h('select', { 'aria-label': 'Semana', onchange: (e: Event) => {
    location.hash = `#/gc/${grupoId}/relatorio/${(e.target as HTMLSelectElement).value}`;
  } }, semanas.map((s) => h('option', { value: s, selected: s === d.semana }, `Semana de ${rotuloSemana(s)}`)));

  // --- Teve encontro? ---
  let houve: boolean | null = rel ? rel.houve_encontro : null;
  const blocoSim = h('div', { class: 'relatorio-bloco' });
  const blocoNao = h('div', { class: 'relatorio-bloco' });
  const pilulaHouve = (valor: boolean, rotulo: string) => h('label', { class: 'pilula pilula-grande' },
    h('input', { type: 'radio', name: 'houve', checked: houve === valor, onchange: () => { houve = valor; mostrar(); } }), rotulo);
  const mostrar = () => {
    blocoSim.hidden = houve !== true;
    blocoNao.hidden = houve !== false;
  };

  // --- Presença (toques) ---
  const presentes = new Set<string>(rel?.presentes ?? []);
  const contador = h('span', { class: 'pequeno' });
  const atualizarContador = () => { contador.textContent = `${presentes.size} de ${d.participantes.length} presentes`; };
  const chips = d.participantes.map((p) => {
    const b = h('button', { type: 'button', class: 'chip-presenca', 'aria-pressed': String(presentes.has(p.pessoa_id)),
      onclick: () => {
        if (presentes.has(p.pessoa_id)) presentes.delete(p.pessoa_id);
        else presentes.add(p.pessoa_id);
        b.setAttribute('aria-pressed', String(presentes.has(p.pessoa_id)));
        atualizarContador();
      } }, avatar(p, 32), h('span', null, p.nome.split(' ').slice(0, 2).join(' ')));
    return b;
  });
  const todos = h('button', { type: 'button', class: 'botao-link', onclick: () => {
    const marcar = presentes.size < d.participantes.length;
    d.participantes.forEach((p, i) => {
      if (marcar) presentes.add(p.pessoa_id); else presentes.delete(p.pessoa_id);
      chips[i].setAttribute('aria-pressed', String(marcar));
    });
    atualizarContador();
  } }, 'Marcar todos / nenhum');
  atualizarContador();

  // --- Visitantes ---
  const listaVisitantes = h('div', { class: 'visitantes-lista' });
  const novaLinhaVisitante = (v?: { nome: string; celular: string | null }) => {
    const nome = h('input', { type: 'text', placeholder: 'Nome do visitante', value: v?.nome ?? '', 'aria-label': 'Nome do visitante' });
    const cel = h('input', { type: 'tel', inputmode: 'tel', placeholder: 'Celular (opcional)', value: v?.celular ?? '', 'aria-label': 'Celular do visitante',
      oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } });
    const linha = h('div', { class: 'visitante-linha' }, nome, cel,
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Remover visitante', onclick: () => linha.remove() }, '×'));
    listaVisitantes.appendChild(linha);
    if (!v) nome.focus();
  };
  (rel?.visitantes ?? []).forEach(novaLinhaVisitante);

  // --- Demais campos ---
  const dataEncontro = h('input', { type: 'date', value: rel?.data_encontro ?? d.data_sugerida, min: d.semana,
    max: [somarDias(d.semana, 6), hoje()].sort()[0] });
  const tema = h('input', { type: 'text', value: rel?.tema ?? d.material?.tema ?? '', placeholder: 'Tema do estudo' });
  const testemunhos = h('textarea', { rows: 3, placeholder: 'O que Deus fez, pedidos de oração…' }, rel?.testemunhos ?? '');
  const cuidado = h('textarea', { rows: 3, placeholder: 'Alguém precisando de visita, oração, ajuda?' }, rel?.cuidado ?? '');
  const justificativas = d.justificativas ?? ['Feriado', 'Chuva ou frio', 'Líder indisponível', 'Evento da igreja', 'Outro'];
  const justAtual = rel?.justificativa ?? '';
  const justPadrao = justificativas.find((j) => justAtual === j || justAtual.startsWith(`${j} — `));
  const detalheJust = h('input', { type: 'text', placeholder: 'Conte em poucas palavras (opcional)',
    value: justPadrao ? justAtual.slice(justPadrao.length + 3) : justAtual });
  let motivo = justPadrao ?? (justAtual ? 'Outro' : '');
  const pilulasMotivo = h('div', { class: 'pilulas', role: 'radiogroup', 'aria-label': 'Motivo' },
    justificativas.map((j) => h('label', { class: 'pilula' },
      h('input', { type: 'radio', name: 'motivo', value: j, checked: motivo === j, onchange: () => { motivo = j; } }), j)));
  if (justAtual && !justPadrao) detalheJust.value = justAtual;

  trocar(blocoSim,
    h('label', { class: 'campo' }, 'Data do encontro', dataEncontro),
    h('fieldset', { class: 'campo' },
      h('legend', null, 'Quem estava? ', contador),
      d.participantes.length
        ? h('div', { class: 'chips-presenca' }, chips)
        : h('p', { class: 'pequeno' }, 'O grupo ainda não tem participantes no app.'),
      d.participantes.length > 1 && todos),
    h('fieldset', { class: 'campo' },
      h('legend', null, 'Visitantes'),
      h('p', { class: 'pequeno' }, 'Cada visitante vai para o Ministério Raízes, que fará o acompanhamento.'),
      listaVisitantes,
      h('button', { type: 'button', class: 'botao-link', onclick: () => novaLinhaVisitante() }, '+ Adicionar visitante')),
    h('label', { class: 'campo' }, 'Tema', tema,
      d.material && h('small', { class: 'pequeno' }, `Material da semana${d.material.referencia ? ` · ${d.material.referencia}` : ''}`)),
    h('label', { class: 'campo' }, 'Testemunhos e pedidos de oração', testemunhos),
  );
  trocar(blocoNao,
    h('fieldset', { class: 'campo' }, h('legend', null, 'Por que não teve encontro?'), pilulasMotivo),
    h('label', { class: 'campo' }, 'Detalhe', detalheJust),
  );
  mostrar();

  const botao = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, rel ? 'Salvar correção' : 'Enviar relatório');
  const form = h('form', { class: 'cartao relatorio', onsubmit: async (e: Event) => {
    e.preventDefault();
    if (houve === null) return avisar('Conte se teve encontro nesta semana.', 'erro');
    let dados: Record<string, unknown>;
    if (houve) {
      if (!dataEncontro.value) return avisar('Informe a data do encontro.', 'erro');
      dados = {
        houve_encontro: true, data_encontro: dataEncontro.value, presentes: [...presentes], tema: tema.value,
        testemunhos: testemunhos.value, cuidado: cuidado.value,
        visitantes: [...listaVisitantes.querySelectorAll('.visitante-linha')].map((l) => {
          const [n, c] = l.querySelectorAll('input');
          return { nome: n.value.trim(), celular: c.value.trim() };
        }).filter((v) => v.nome),
      };
    } else {
      const detalhe = detalheJust.value.trim();
      if (!motivo && !detalhe) return avisar('Escolha o motivo de não ter havido encontro.', 'erro');
      dados = {
        houve_encontro: false, cuidado: cuidado.value,
        justificativa: motivo && motivo !== 'Outro' ? (detalhe ? `${motivo} — ${detalhe}` : motivo) : (detalhe || 'Outro'),
      };
    }
    const item: ItemFila = { grupo: grupoId, nomeGrupo, semana: d.semana, dados, em: new Date().toISOString() };
    botao.disabled = true;
    try {
      await enviar(item);
      gravarFila(lerFila().filter((x) => !(x.grupo === grupoId && x.semana === d.semana)));
      avisar(houve ? 'Relatório enviado! Obrigado por cuidar do seu grupo. 🙌' : 'Registrado. Obrigado por avisar!');
      location.hash = `#/gc/${grupoId}`;
    } catch (err) {
      botao.disabled = false;
      if (ehErroDeRede(err)) {
        gravarFila([...lerFila().filter((x) => !(x.grupo === grupoId && x.semana === d.semana)), item]);
        avisar('Sem internet: o relatório ficou guardado no celular e será enviado quando a conexão voltar.');
        location.hash = `#/gc/${grupoId}`;
      } else {
        avisar(mensagemDeErro(err), 'erro');
      }
    }
  } },
    h('fieldset', { class: 'campo' }, h('legend', null, 'Teve encontro nesta semana?'),
      h('div', { class: 'pilulas' }, pilulaHouve(true, 'Sim, teve'), pilulaHouve(false, 'Não teve'))),
    blocoSim,
    blocoNao,
    h('label', { class: 'campo campo-privado' },
      h('span', null, icone('escudo', 16), ' Observações de cuidado'),
      cuidado,
      h('small', { class: 'pequeno' }, 'Privado: só a liderança do grupo, a supervisão e os pastores veem.')),
    d.pode_editar ? botao : h('p', { class: 'nota' }, 'Você pode ver, mas só a liderança do grupo envia o relatório.'),
  );

  trocar(alvo,
    h('div', { class: 'relatorio-topo' },
      h('div', null, h('p', { class: 'rotulo' }, 'Relatório semanal'), h('h2', null, nomeGrupo)),
      seletorSemana),
    naFila && h('p', { class: 'nota' }, 'Há uma versão deste relatório guardada no celular, esperando internet para ser enviada.'),
    rel && h('p', { class: 'nota' }, `Enviado${rel.enviado_por ? ` por ${rel.enviado_por}` : ''} em ${dataBR(rel.atualizado_em)}. Você pode corrigir e salvar de novo.`),
    d.material && !rel && h('section', { class: 'cartao cartao-material' },
      h('p', { class: 'rotulo' }, 'Material da semana'),
      h('strong', null, d.material.tema),
      d.material.referencia && h('span', { class: 'pequeno' }, d.material.referencia),
      d.material.link && h('a', { href: d.material.link, target: '_blank', rel: 'noopener' }, 'Abrir o estudo')),
    form,
    h('a', { class: 'botao-link', href: `#/gc/${grupoId}/relatorios` }, 'Relatórios anteriores', icone('seta', 16)),
  );
}

// =====================================================================
// Histórico
// =====================================================================
interface ItemHistorico {
  semana: string; houve_encontro: boolean; data_encontro: string | null; justificativa: string | null;
  tema: string | null; testemunhos: string | null; cuidado: string | null; presentes: number; visitantes: number;
  enviado_por: string | null;
}

export async function telaHistoricoRelatorios(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let itens: ItemHistorico[];
  let nome = '';
  let pode = false;
  try {
    const [r, g] = await Promise.all([rpc<ItemHistorico[]>('relatorios_gc', { p_grupo: params.id, p_limite: 26 }), detalharGrupo(params.id)]);
    itens = r;
    nome = tituloGrupo(g.grupo);
    pode = g.posso_gerir;
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const comEncontro = itens.filter((i) => i.houve_encontro);
  const media = comEncontro.length ? Math.round(comEncontro.reduce((s, i) => s + i.presentes, 0) / comEncontro.length) : 0;
  const maxPresentes = Math.max(1, ...itens.map((i) => i.presentes));
  trocar(alvo,
    h('div', { class: 'relatorio-topo' }, h('div', null, h('p', { class: 'rotulo' }, 'Relatórios'), h('h2', null, nome)),
      pode && h('a', { class: 'botao botao-primario', href: `#/gc/${params.id}/relatorio` }, 'Novo relatório')),
    itens.length > 0 && h('div', { class: 'numeros' },
      h('div', null, h('strong', null, String(itens.length)), h('span', null, 'semanas registradas')),
      h('div', null, h('strong', null, String(comEncontro.length)), h('span', null, 'encontros')),
      h('div', null, h('strong', null, String(media)), h('span', null, 'presentes em média')),
    ),
    itens.length > 1 && h('div', { class: 'barras-presenca', role: 'img',
      'aria-label': `Presença nas últimas ${itens.length} semanas: ${[...itens].reverse().map((i) => i.houve_encontro ? i.presentes : 'sem encontro').join(', ')}` },
      [...itens].reverse().map((i) => h('span', { class: i.houve_encontro ? '' : 'sem', style: `height:${i.houve_encontro ? Math.max(6, (i.presentes / maxPresentes) * 100) : 6}%`,
        title: `${rotuloSemana(i.semana)}: ${i.houve_encontro ? `${i.presentes} presentes` : 'sem encontro'}` }))),
    itens.length
      ? h('ul', { class: 'lista-grupos lista-relatorios' }, itens.map((i) => h('li', { class: 'grupo-item relatorio-item' },
          h('details', null,
            h('summary', null,
              h('span', { class: 'rotulo' }, `Semana de ${rotuloSemana(i.semana)}`),
              h('strong', null, i.houve_encontro
                ? `${i.presentes} presente${i.presentes === 1 ? '' : 's'}${i.visitantes ? ` · ${i.visitantes} visitante${i.visitantes === 1 ? '' : 's'}` : ''}`
                : 'Sem encontro'),
              h('span', { class: 'pequeno' }, i.houve_encontro ? (i.tema ?? 'Tema não informado') : (i.justificativa ?? ''))),
            i.testemunhos && h('p', null, h('strong', null, 'Testemunhos e pedidos: '), i.testemunhos),
            i.cuidado && h('p', { class: 'campo-privado' }, icone('escudo', 14), h('strong', null, ' Cuidado (privado): '), i.cuidado),
            h('p', { class: 'pequeno' }, [i.data_encontro && `Encontro em ${dataBR(i.data_encontro)}`, i.enviado_por && `enviado por ${i.enviado_por}`].filter(Boolean).join(' · ')),
            pode && h('a', { class: 'botao-link', href: `#/gc/${params.id}/relatorio/${i.semana}` }, 'Corrigir'),
          ))))
      : h('p', { class: 'vazio' }, 'Nenhum relatório enviado ainda.'),
  );
}

// =====================================================================
// Material da semana (pastores)
// =====================================================================
interface Material { id: string; semana: string; tema: string; referencia: string | null; link: string | null }

export async function telaMaterial(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.from('gc_materiais').select('id, semana, tema, referencia, link').order('semana', { ascending: false }).limit(20);
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const lista = (data ?? []) as Material[];
  const segunda = segundaDe(hoje());
  const semanas = Array.from({ length: 6 }, (_, i) => somarDias(segunda, 7 * (i - 1)));
  const semana = h('select', null, semanas.map((s) => h('option', { value: s, selected: s === segunda }, `Semana de ${rotuloSemana(s)}`)));
  const tema = h('input', { type: 'text', required: true, placeholder: 'Ex.: A videira e os ramos' });
  const referencia = h('input', { type: 'text', placeholder: 'Ex.: Jo 15.1-8' });
  const link = h('input', { type: 'url', placeholder: 'https://drive.google.com/…', pattern: 'https://.*' });
  const preencher = () => {
    const m = lista.find((x) => x.semana === semana.value);
    tema.value = m?.tema ?? '';
    referencia.value = m?.referencia ?? '';
    link.value = m?.link ?? '';
  };
  semana.addEventListener('change', preencher);
  preencher();
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'O tema já vem preenchido no relatório de todos os Grupos da Casa. O estudo fica visível só para líderes, colíderes, supervisores, pastores e ADM, e eles recebem uma notificação quando você publica.'),
    h('form', { class: 'cartao', onsubmit: async (e: Event) => {
      e.preventDefault();
      const r = await supabase.from('gc_materiais').upsert({
        semana: semana.value, tema: tema.value.trim(), referencia: referencia.value.trim() || null, link: link.value.trim() || null,
      }, { onConflict: 'semana' });
      if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
      avisar('Material salvo.');
      await telaMaterial(alvo);
    } },
      h('label', { class: 'campo' }, 'Semana', semana),
      h('label', { class: 'campo' }, 'Tema', tema),
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Texto bíblico', referencia), h('label', { class: 'campo' }, 'Link do estudo (PDF)', link)),
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
    ),
    lista.length > 0 && h('h2', { class: 'titulo-secao' }, 'Semanas cadastradas'),
    lista.length > 0 && h('ul', { class: 'lista-simples cartao' }, lista.map((m) => h('li', null,
      h('span', null, h('strong', null, m.tema), h('small', { class: 'pequeno' }, [`Semana de ${rotuloSemana(m.semana)}`, m.referencia].filter(Boolean).join(' · '))),
      m.link && h('a', { href: m.link, target: '_blank', rel: 'noopener', class: 'botao-link' }, 'Abrir')))),
  );
}

/** Estudos dos Grupos da Casa (só a liderança vê). */
export async function telaEstudos(alvo: HTMLElement) {
  if (!estado.veEstudoGC) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Material da liderança'),
      h('p', null, 'O estudo dos Grupos da Casa fica com quem conduz os encontros: líderes, colíderes, supervisores e pastores.')));
  }
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.from('gc_materiais').select('id, semana, tema, referencia, link').order('semana', { ascending: false }).limit(30);
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const lista = (data ?? []) as Material[];
  const segunda = segundaDe(hoje());
  const atual = lista.find((m) => m.semana === segunda) ?? lista.find((m) => m.semana > segunda);
  const resto = lista.filter((m) => m !== atual);
  const linha = (m: Material) => h('li', null,
    h('span', null, h('strong', null, m.tema), h('small', { class: 'pequeno' }, [`Semana de ${rotuloSemana(m.semana)}`, m.referencia].filter(Boolean).join(' · '))),
    m.link && h('a', { href: m.link, target: '_blank', rel: 'noopener', class: 'botao-link' }, 'Abrir'));
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'Material para quem conduz e acompanha os encontros. Ele é só da liderança: não encaminhe o link para os participantes.'),
    atual
      ? h('section', { class: 'cartao cartao-material' },
        h('p', { class: 'rotulo' }, atual.semana === segunda ? 'Estudo desta semana' : `Próximo estudo · semana de ${rotuloSemana(atual.semana)}`),
        h('h2', { class: 'frase-grande' }, atual.tema),
        atual.referencia && h('p', { class: 'pequeno' }, atual.referencia),
        atual.link ? h('a', { class: 'botao botao-primario', href: atual.link, target: '_blank', rel: 'noopener' }, 'Abrir o estudo (PDF)')
          : h('p', { class: 'ajuda' }, 'O PDF do estudo ainda não foi anexado.'))
      : h('section', { class: 'cartao' }, h('p', null, 'O estudo desta semana ainda não foi publicado.')),
    resto.length > 0 && h('h2', { class: 'titulo-secao' }, 'Outras semanas'),
    resto.length > 0 && h('ul', { class: 'lista-simples cartao' }, resto.map(linha)),
  );
}

/** Cartão "Estudo desta semana" para a página do grupo (só a liderança recebe o material). */
export async function cartaoEstudoDaSemana(): Promise<HTMLElement | null> {
  const { data } = await supabase.rpc('material_da_semana');
  const m = data as { tema: string; referencia: string | null; link: string | null } | null;
  if (!m) return null;
  return h('section', { class: 'cartao cartao-material' },
    h('p', { class: 'rotulo' }, 'Estudo desta semana'),
    h('strong', null, m.tema),
    m.referencia && h('span', { class: 'pequeno' }, m.referencia),
    m.link && h('a', { href: m.link, target: '_blank', rel: 'noopener' }, 'Abrir o estudo'),
    h('a', { href: '#/estudos', class: 'pequeno' }, 'Outras semanas'));
}
