// Questionários dos Cursos: montar (professor / quem cuida do curso), responder (aluno, até 3 tentativas,
// vale a maior), corrigir perguntas abertas (professor) e boletim (frequência + nota).
// A regra fica no banco (migração fase2_questionarios); aqui só desenhamos.
import { avisar, h, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';

type Tipo = 'escolha' | 'aberta';
interface Questao { id?: string; tipo: Tipo; enunciado: string; opcoes: string[] | null; correta: number | null; pontos: number }
interface QuestionarioEd { id: string; titulo: string; instrucoes: string | null; apos_aula: number | null; ativo: boolean; tem_respostas: boolean; questoes: Questao[] }
interface Editor { curso: { id: string; nome: string; nota_minima: number | null; frequencia_minima: number }; gere: boolean; questionarios: QuestionarioEd[] }
interface ItemTurma {
  id: string; titulo: string; apos_aula: number | null; aberto: boolean; perguntas: number;
  minhas: number | null; minha_nota: number | null; aguardando: boolean | null; respostas: number | null; para_corrigir: number | null;
}
interface LinhaBoletim { nome: string; status: string; frequencia: number | null; nota: number | null }
interface DaTurma {
  nota_minima: number | null; frequencia_minima: number; edita: boolean; ensino: boolean; questionarios: ItemTurma[];
  meu_boletim: { frequencia: number | null; nota: number | null; status: string } | null; boletim: LinhaBoletim[] | null;
}
interface Tentativa { numero: number; nota: number | null; status: 'aguardando' | 'corrigida'; enviada_em: string; respostas: Record<string, number | string>; resultado: Record<string, boolean | number | null> }
interface Aberto {
  id: string; titulo: string; instrucoes: string | null; pode_responder: boolean; aguardando: boolean; restam: number; melhor: number | null;
  questoes: (Questao & { id: string })[]; tentativas: Tentativa[];
}
interface Respostas {
  id: string; titulo: string; questoes: (Questao & { id: string })[];
  tentativas: { id: string; nome: string; numero: number; nota: number | null; status: 'aguardando' | 'corrigida'; enviada_em: string;
    respostas: Record<string, number | string>; correcoes: Record<string, number> }[];
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const erro = (alvo: HTMLElement, titulo: string, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, titulo), h('p', null, mensagemDeErro(e))));
const ordinal = (n: number) => `${n}ª`;
const pts = (n: number) => `${n} ponto${n === 1 ? '' : 's'}`;
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const selo = (ok: boolean, txt: string) => h('span', { class: `selo ${ok ? 'selo-ok' : 'selo-nao'}` }, txt);

// =====================================================================
// Seção na tela da turma: lista dos questionários e boletim
// =====================================================================
export function secaoQuestionarios(turma: string): HTMLElement {
  const sec = h('div');
  void (async () => {
    let d: DaTurma | null;
    try { d = await rpc<DaTurma | null>('questionarios_turma', { p_turma: turma }); } catch { return; }
    if (!d || (!d.questionarios.length && !d.edita)) return;
    const criterio = d.nota_minima != null
      ? `Para o certificado: frequência de ${d.frequencia_minima}% e nota ${d.nota_minima} ou mais.`
      : 'Os questionários ajudam a fixar o conteúdo; o certificado depende só da frequência.';
    const base = `#/cursos/turma/${turma}`;
    trocar(sec,
      h('section', { class: 'cartao' },
        h('h2', null, 'Questionários'),
        d.questionarios.length ? h('p', { class: 'pequeno' }, criterio) : h('p', { class: 'pequeno' }, 'Este curso ainda não tem questionários.'),
        d.questionarios.length > 0 && h('ul', { class: 'lista-questionarios' }, d.questionarios.map((q) => itemQuestionario(q, d!, base))),
        d.edita && h('a', { class: 'botao botao-secundario', href: `${base}/questionarios` }, d.questionarios.length ? 'Montar questionários' : '+ Criar questionário')),
      d.meu_boletim && d.questionarios.length > 0 && meuBoletim(d),
      d.boletim && d.questionarios.length > 0 && boletimTurma(d));
  })();
  return sec;
}

function itemQuestionario(q: ItemTurma, d: DaTurma, base: string) {
  let info: string; let acao: HTMLElement | null = null;
  if (d.ensino) {
    const n = q.respostas ?? 0;
    info = `${q.perguntas} pergunta${q.perguntas === 1 ? '' : 's'} · ${n === 1 ? '1 respondeu' : `${n} responderam`}${q.aberto ? '' : ` · abre depois da ${ordinal(q.apos_aula ?? 1)} aula`}`;
    acao = h('a', { class: 'botao-link', href: `${base}/respostas/${q.id}` }, q.para_corrigir ? `Corrigir (${q.para_corrigir})` : 'Ver respostas');
  } else if (!q.aberto) {
    info = `Abre depois da ${ordinal(q.apos_aula ?? 1)} aula`;
  } else if (q.aguardando) {
    info = 'Enviado · aguardando a correção do professor';
    acao = h('a', { class: 'botao-link', href: `${base}/questionario/${q.id}` }, 'Ver');
  } else if (q.minha_nota != null) {
    info = `Sua nota: ${q.minha_nota} · ${q.minhas} de 3 tentativas`;
    acao = h('a', { class: 'botao-link', href: `${base}/questionario/${q.id}` }, q.minha_nota < 100 && (q.minhas ?? 0) < 3 ? 'Refazer' : 'Ver');
  } else {
    info = `${q.perguntas} pergunta${q.perguntas === 1 ? '' : 's'}`;
    acao = h('a', { class: 'botao botao-primario botao-pequeno', href: `${base}/questionario/${q.id}` }, 'Responder');
  }
  const pendente = d.ensino ? !!q.para_corrigir : q.aberto && q.minha_nota == null && !q.aguardando;
  return h('li', { class: `questionario${pendente ? ' questionario-pendente' : ''}` },
    h('div', null, h('strong', null, q.titulo), h('small', { class: 'pequeno' }, info)),
    acao);
}

function meuBoletim(d: DaTurma) {
  const b = d.meu_boletim!;
  const okF = (b.frequencia ?? 0) >= d.frequencia_minima;
  const okN = d.nota_minima == null || (b.nota ?? 0) >= d.nota_minima;
  return h('section', { class: 'cartao' },
    h('h2', null, 'Seu boletim'),
    h('div', { class: 'boletim-numeros' },
      h('div', null, h('span', { class: 'boletim-valor' }, `${b.frequencia ?? 0}%`), h('small', null, `Frequência (mínimo ${d.frequencia_minima}%)`), selo(okF, okF ? 'Em dia' : 'Abaixo')),
      h('div', null, h('span', { class: 'boletim-valor' }, b.nota != null ? String(b.nota) : '—'),
        h('small', null, d.nota_minima != null ? `Nota (mínimo ${d.nota_minima})` : 'Nota média'),
        d.nota_minima != null && selo(okN, okN ? 'Em dia' : 'Abaixo'))),
    h('p', { class: 'pequeno' }, 'A nota é a média da melhor tentativa de cada questionário já liberado. Questionário liberado e não respondido conta zero.'));
}

function boletimTurma(d: DaTurma) {
  return h('section', { class: 'cartao' },
    h('h2', null, 'Boletim da turma'),
    h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela-config tabela-boletim' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Aluno'), h('th', { scope: 'col' }, 'Frequência'), h('th', { scope: 'col' }, 'Nota'))),
      h('tbody', null, d.boletim!.map((l) => h('tr', null,
        h('th', { scope: 'row' }, l.nome),
        h('td', { class: (l.frequencia ?? 0) >= d.frequencia_minima ? 'ok' : 'abaixo' }, `${l.frequencia ?? 0}%`),
        h('td', { class: d.nota_minima == null ? '' : (l.nota ?? 0) >= d.nota_minima ? 'ok' : 'abaixo' }, l.nota != null ? String(l.nota) : '—')))))),
    h('p', { class: 'pequeno' }, `Mínimos: frequência ${d.frequencia_minima}%${d.nota_minima != null ? `, nota ${d.nota_minima}` : ''}. Ao encerrar a turma, quem atingir recebe o certificado.`));
}

// =====================================================================
// Responder (aluno)
// =====================================================================
export async function telaQuestionario(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let q: Aberto;
  try { q = await rpc<Aberto>('abrir_questionario', { p_questionario: params.q, p_turma: params.id }); } catch (e) { return erro(alvo, 'Questionário', e); }
  const recarregar = () => telaQuestionario(alvo, params);
  const ultima = q.tentativas[q.tentativas.length - 1];
  const situacao = q.tentativas.length
    ? `Melhor nota: ${q.melhor ?? 'aguardando correção'} · ${q.restam ? `restam ${q.restam} tentativa${q.restam === 1 ? '' : 's'}` : 'sem tentativas restantes'}`
    : 'Você tem 3 tentativas; vale a maior nota.';

  const topo = h('section', { class: 'cartao' },
    h('h2', null, q.titulo),
    q.instrucoes && h('p', null, q.instrucoes),
    h('p', { class: 'pequeno' }, situacao),
    q.tentativas.length > 0 && h('ul', { class: 'lista-tentativas' }, q.tentativas.map((t) => h('li', null,
      `${ordinal(t.numero)} tentativa · ${quando(t.enviada_em)}`,
      t.status === 'aguardando' ? h('span', { class: 'selo selo-pendente' }, 'Aguardando') : h('strong', null, String(t.nota))))));

  const revisao = ultima && h('section', { class: 'cartao' },
    h('details', { open: !q.pode_responder },
      h('summary', null, h('strong', null, `Sua ${ordinal(ultima.numero)} tentativa`)),
      h('ol', { class: 'lista-questoes' }, q.questoes.map((x) => revisarQuestao(x, ultima)))),
    q.aguardando && h('p', { class: 'selo-aviso' }, 'O professor ainda vai corrigir as perguntas abertas. Depois disso você vê a nota e, se quiser, pode refazer.'),
    !q.aguardando && q.pode_responder && q.questoes.some((x) => x.correta == null && x.tipo === 'escolha') &&
      h('p', { class: 'pequeno' }, 'As respostas certas aparecem quando você tirar nota máxima, usar as 3 tentativas ou a turma encerrar.'));

  trocar(alvo, topo, revisao, q.pode_responder && formResponder(q, params.id, recarregar));
}

function revisarQuestao(x: Questao & { id: string }, t: Tentativa) {
  const r = t.respostas[x.id];
  const res = t.resultado?.[x.id];
  if (x.tipo === 'escolha') {
    const certo = res === true;
    return h('li', { class: `questao ${certo ? 'questao-certa' : 'questao-errada'}` },
      h('p', { class: 'questao-enunciado' }, x.enunciado),
      h('p', null, certo ? '✓ ' : '✗ ', x.opcoes?.[Number(r)] ?? '—'),
      !certo && x.correta != null && h('p', { class: 'pequeno' }, `Resposta certa: ${x.opcoes?.[x.correta]}`));
  }
  return h('li', { class: 'questao' },
    h('p', { class: 'questao-enunciado' }, x.enunciado),
    h('p', { class: 'resposta-aberta' }, String(r ?? '')),
    h('p', { class: 'pequeno' }, typeof res === 'number' ? `${res} de ${pts(x.pontos)}` : 'Aguardando correção do professor'));
}

function formResponder(q: Aberto, turma: string, recarregar: () => unknown) {
  const form = h('form', { class: 'cartao form-questionario' },
    h('h2', null, q.tentativas.length ? `${ordinal(q.tentativas.length + 1)} tentativa` : 'Responder'),
    h('ol', { class: 'lista-questoes' }, q.questoes.map((x, i) => h('li', { class: 'questao', dataset: { id: x.id, tipo: x.tipo } },
      h('p', { class: 'questao-enunciado' }, x.enunciado, h('small', { class: 'pequeno' }, ` · ${pts(x.pontos)}`)),
      x.tipo === 'escolha'
        ? h('div', { class: 'opcoes', role: 'radiogroup' }, (x.opcoes ?? []).map((o, k) =>
            h('label', { class: 'opcao opcao-resposta' }, h('input', { type: 'radio', name: `q${i}`, value: k }), h('span', null, o))))
        : h('textarea', { rows: 4, maxlength: 4000, 'aria-label': `Resposta da pergunta ${i + 1}`, placeholder: 'Escreva com suas palavras' })))),
    h('button', { class: 'botao botao-primario', type: 'submit' }, 'Enviar respostas'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const respostas: Record<string, number | string> = {};
    let falta = 0;
    form.querySelectorAll<HTMLElement>('li.questao').forEach((li) => {
      const id = li.dataset.id!;
      if (li.dataset.tipo === 'escolha') {
        const m = li.querySelector<HTMLInputElement>('input:checked');
        if (m) respostas[id] = Number(m.value); else falta++;
      } else {
        const v = li.querySelector('textarea')!.value.trim();
        if (v) respostas[id] = v; else falta++;
      }
      li.classList.toggle('questao-falta', !(id in respostas));
    });
    if (falta) return avisar(`Falta${falta > 1 ? 'm' : ''} ${falta} pergunta${falta > 1 ? 's' : ''} para responder.`, 'erro');
    if (!confirm('Enviar as respostas? Esta tentativa passa a contar.')) return;
    const b = form.querySelector('button[type=submit]') as HTMLButtonElement;
    b.disabled = true;
    try {
      const r = await rpc<{ nota: number | null; aguardando: boolean }>('enviar_respostas', { p_questionario: q.id, p_turma: turma, p_respostas: respostas });
      avisar(r.aguardando ? 'Respostas enviadas! O professor vai corrigir as perguntas abertas.' : `Respostas enviadas! Sua nota: ${r.nota}.`);
      window.scrollTo(0, 0);
      await recarregar();
    } catch (e) {
      b.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  });
  return form;
}

// =====================================================================
// Respostas e correção (professor)
// =====================================================================
export async function telaRespostasQuestionario(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let r: Respostas;
  try { r = await rpc<Respostas>('respostas_questionario', { p_questionario: params.q, p_turma: params.id }); } catch (e) { return erro(alvo, 'Respostas', e); }
  const recarregar = () => telaRespostasQuestionario(alvo, params);
  const aguardando = r.tentativas.filter((t) => t.status === 'aguardando').length;
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, r.titulo),
      h('p', { class: 'pequeno' }, r.tentativas.length
        ? `${r.tentativas.length} envio${r.tentativas.length === 1 ? '' : 's'}${aguardando ? ` · ${aguardando} para corrigir` : ' · tudo corrigido'}`
        : 'Ninguém respondeu ainda.')),
    r.tentativas.map((t) => {
      const abertas = r.questoes.filter((x) => x.tipo === 'aberta');
      const campos = new Map<string, HTMLInputElement>();
      const salvar = async (ev: Event) => {
        ev.preventDefault();
        const pontos: Record<string, number | string> = {};
        campos.forEach((c, id) => { pontos[id] = c.value; });
        const b = (ev.target as HTMLFormElement).querySelector('button') as HTMLButtonElement;
        b.disabled = true;
        try {
          const n = await rpc<number>('corrigir_tentativa', { p_tentativa: t.id, p_pontos: pontos });
          avisar(`Correção salva. Nota ${n}.`);
          await recarregar();
        } catch (e) { b.disabled = false; avisar(mensagemDeErro(e), 'erro'); }
      };
      return h('section', { class: `cartao${t.status === 'aguardando' ? ' cartao-borda' : ''}` },
        h('details', { open: t.status === 'aguardando' },
          h('summary', { class: 'resumo-tentativa' },
            h('span', null, h('strong', null, t.nome), h('small', { class: 'pequeno' }, ` · ${ordinal(t.numero)} tentativa · ${quando(t.enviada_em)}`)),
            t.status === 'aguardando' ? h('span', { class: 'selo selo-pendente' }, 'Corrigir') : h('strong', null, String(t.nota))),
          h('form', { onsubmit: salvar },
            h('ol', { class: 'lista-questoes' }, r.questoes.map((x) => {
              const resp = t.respostas[x.id];
              if (x.tipo === 'escolha') {
                const certo = Number(resp) === x.correta;
                return h('li', { class: `questao ${certo ? 'questao-certa' : 'questao-errada'}` },
                  h('p', { class: 'questao-enunciado' }, x.enunciado),
                  h('p', null, certo ? '✓ ' : '✗ ', x.opcoes?.[Number(resp)] ?? '—'),
                  !certo && h('p', { class: 'pequeno' }, `Certa: ${x.opcoes?.[x.correta ?? 0]}`));
              }
              const campo = h('input', { type: 'number', min: 0, max: x.pontos, step: 0.5, required: true, class: 'campo-pontos',
                value: t.correcoes[x.id] ?? '', 'aria-label': `Pontos (de 0 a ${x.pontos})` });
              campos.set(x.id, campo);
              return h('li', { class: 'questao' },
                h('p', { class: 'questao-enunciado' }, x.enunciado),
                h('p', { class: 'resposta-aberta' }, String(resp ?? '')),
                h('label', { class: 'linha-pontos' }, 'Pontos', campo, h('span', { class: 'pequeno' }, `de ${x.pontos}`)));
            })),
            abertas.length > 0 && h('button', { class: 'botao botao-primario', type: 'submit' }, t.status === 'aguardando' ? 'Salvar correção' : 'Atualizar correção'))));
    }));
}

// =====================================================================
// Montar questionários (vale para todas as turmas do curso)
// =====================================================================
export async function telaMontarQuestionarios(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let ed: Editor; let totalAulas = 0;
  try {
    const t = await rpc<{ curso: { id: string }; aulas: unknown[] }>('turma_detalhe', { p_turma: params.id });
    totalAulas = t.aulas.length;
    ed = await rpc<Editor>('questionarios_curso', { p_curso: t.curso.id });
  } catch (e) { return erro(alvo, 'Questionários', e); }
  const recarregar = () => telaMontarQuestionarios(alvo, params);
  const area = h('div');

  const comNota = h('input', { type: 'checkbox', checked: ed.curso.nota_minima != null });
  const nota = h('input', { type: 'number', min: 1, max: 100, value: ed.curso.nota_minima ?? 70, class: 'campo-meses', 'aria-label': 'Nota mínima' });
  const salvarNota = async (ev: Event) => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true;
    try {
      await rpc('salvar_nota_minima', { p_curso: ed.curso.id, p_nota: comNota.checked ? Number(nota.value) : null });
      avisar('Critério do certificado salvo.');
    } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
    b.disabled = false;
  };

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('p', { class: 'rotulo' }, ed.curso.nome),
      h('h2', null, 'Questionários do curso'),
      h('p', { class: 'pequeno' }, 'Valem para todas as turmas deste curso. Múltipla escolha é corrigida na hora; as perguntas abertas, você corrige. Cada aluno tem até 3 tentativas e vale a maior nota.'),
      ed.gere && h('div', { class: 'acoes-separadas' },
        h('label', { class: 'checkbox' }, comNota, h('span', null, 'Exigir nota mínima para o certificado')),
        h('div', { class: 'linha-form linha-nota' }, h('label', { class: 'campo' }, 'Nota mínima (até 100)', nota),
          h('button', { class: 'botao botao-secundario', type: 'button', onclick: salvarNota }, 'Salvar')),
        h('p', { class: 'pequeno' }, `Sem nota mínima, o certificado depende só da frequência (${ed.curso.frequencia_minima}%).`))),
    area,
    ed.questionarios.map((q) => h('section', { class: 'cartao' },
      h('div', { class: 'cabecalho-questionario' },
        h('div', null, h('h3', null, q.titulo, !q.ativo && h('span', { class: 'selo selo-apagado' }, ' Desativado')),
          h('small', { class: 'pequeno' }, `${q.questoes.length} pergunta${q.questoes.length === 1 ? '' : 's'} · ${q.questoes.reduce((s, x) => s + x.pontos, 0)} pontos · `,
            q.apos_aula ? `abre depois da ${ordinal(q.apos_aula)} aula` : 'aberto desde o início')),
        h('button', { class: 'botao-link', type: 'button', onclick: () => { trocar(area, formQuestionario(q, ed.curso.id, totalAulas, recarregar)); area.scrollIntoView({ behavior: 'smooth' }); } }, 'Editar')))),
    h('button', { class: 'botao botao-primario', type: 'button', onclick: () => { trocar(area, formQuestionario(null, ed.curso.id, totalAulas, recarregar)); area.scrollIntoView({ behavior: 'smooth' }); } }, '+ Novo questionário'));
}

function formQuestionario(q: QuestionarioEd | null, curso: string, totalAulas: number, recarregar: () => unknown) {
  const travado = !!q?.tem_respostas;
  const titulo = h('input', { type: 'text', maxlength: 120, required: true, value: q?.titulo ?? '', placeholder: 'Ex.: Revisão da aula 1' });
  const instrucoes = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Opcional' }, q?.instrucoes ?? '');
  const ate = Math.max(totalAulas, q?.apos_aula ?? 0, 6);
  const apos = h('select', null,
    h('option', { value: '', selected: !q?.apos_aula }, 'Desde o início'),
    Array.from({ length: ate }, (_, i) => h('option', { value: i + 1, selected: q?.apos_aula === i + 1 }, `Depois da ${ordinal(i + 1)} aula`)));
  const ativo = h('input', { type: 'checkbox', checked: q ? q.ativo : true });
  const lista = h('ol', { class: 'lista-editor' });
  const questoes: Questao[] = q ? q.questoes.map((x) => ({ ...x, opcoes: x.opcoes ? [...x.opcoes] : null })) : [];

  const desenhar = () => trocar(lista, questoes.map((x, i) => travado ? questaoFixa(x) : editorQuestao(x, i)));
  const editorQuestao = (x: Questao, i: number) => {
    const remover = () => { questoes.splice(i, 1); desenhar(); };
    return h('li', { class: 'editor-questao' },
      h('div', { class: 'editor-topo' },
        h('strong', null, `Pergunta ${i + 1}`),
        h('button', { class: 'chip-x', type: 'button', 'aria-label': 'Remover pergunta', onclick: remover }, '×')),
      h('div', { class: 'editor-config' },
        h('select', { 'aria-label': 'Tipo', onchange: (ev: Event) => {
          x.tipo = (ev.target as HTMLSelectElement).value as Tipo;
          if (x.tipo === 'escolha' && !x.opcoes) { x.opcoes = ['', '']; x.correta = null; }
          desenhar();
        } },
          h('option', { value: 'escolha', selected: x.tipo === 'escolha' }, 'Múltipla escolha'),
          h('option', { value: 'aberta', selected: x.tipo === 'aberta' }, 'Aberta')),
        h('label', { class: 'campo-inline' }, h('input', { type: 'number', min: 1, max: 10, value: x.pontos, class: 'campo-pontos', 'aria-label': 'Pontos',
          oninput: (ev: Event) => { x.pontos = Number((ev.target as HTMLInputElement).value) || 1; } }), 'pontos')),
      h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Escreva a pergunta', 'aria-label': 'Pergunta',
        oninput: (ev: Event) => { x.enunciado = (ev.target as HTMLTextAreaElement).value; } }, x.enunciado),
      x.tipo === 'escolha' && h('div', { class: 'editor-opcoes' },
        h('small', { class: 'pequeno' }, 'Marque a resposta certa:'),
        (x.opcoes ?? []).map((o, k) => h('div', { class: 'editor-opcao' },
          h('input', { type: 'radio', name: `certa${i}`, checked: x.correta === k, 'aria-label': `Opção ${k + 1} é a certa`,
            onchange: () => { x.correta = k; } }),
          h('input', { type: 'text', maxlength: 300, value: o, placeholder: `Opção ${k + 1}`,
            oninput: (ev: Event) => { x.opcoes![k] = (ev.target as HTMLInputElement).value; } }),
          (x.opcoes?.length ?? 0) > 2 && h('button', { class: 'chip-x', type: 'button', 'aria-label': 'Remover opção', onclick: () => {
            x.opcoes!.splice(k, 1);
            if (x.correta === k) x.correta = null; else if (x.correta != null && x.correta > k) x.correta--;
            desenhar();
          } }, '×'))),
        (x.opcoes?.length ?? 0) < 6 && h('button', { class: 'botao-link', type: 'button', onclick: () => { x.opcoes!.push(''); desenhar(); } }, '+ Opção')),
      x.tipo === 'aberta' && h('p', { class: 'pequeno' }, 'O aluno escreve a resposta e você dá os pontos depois.'));
  };

  const form = h('form', { class: 'cartao form-questionario-editor' },
    h('h2', null, q ? 'Editar questionário' : 'Novo questionário'),
    h('label', { class: 'campo' }, 'Título', titulo),
    h('label', { class: 'campo' }, 'Instruções', instrucoes),
    h('label', { class: 'campo' }, 'Quando abre para a turma', apos),
    q && h('label', { class: 'checkbox' }, ativo, h('span', null, 'Ativo (desative para tirar da turma e da nota)')),
    h('h3', null, 'Perguntas'),
    travado && h('p', { class: 'selo-aviso' }, 'Este questionário já tem respostas: as perguntas não podem mudar, para não alterar notas já dadas. Título, instruções e liberação podem.'),
    lista,
    !travado && h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { questoes.push({ tipo: 'escolha', enunciado: '', opcoes: ['', '', ''], correta: null, pontos: 1 }); desenhar(); } }, '+ Múltipla escolha'),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { questoes.push({ tipo: 'escolha', enunciado: '', opcoes: ['Verdadeiro', 'Falso'], correta: null, pontos: 1 }); desenhar(); } }, '+ V ou F'),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { questoes.push({ tipo: 'aberta', enunciado: '', opcoes: null, correta: null, pontos: 2 }); desenhar(); } }, '+ Aberta')),
    h('div', { class: 'acoes acoes-separadas' },
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar questionário'),
      h('button', { class: 'botao-link', type: 'button', onclick: () => form.remove() }, 'Cancelar'),
      q && !travado && h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
        if (!confirm(`Apagar o questionário "${q.titulo}"?`)) return;
        try { await rpc('apagar_questionario', { p_id: q.id }); avisar('Questionário apagado.'); await recarregar(); } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
      } }, 'Apagar')));
  if (!q) questoes.push({ tipo: 'escolha', enunciado: '', opcoes: ['', '', ''], correta: null, pontos: 1 });
  desenhar();

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const dados: Record<string, unknown> = { titulo: titulo.value, instrucoes: instrucoes.value, apos_aula: apos.value, ativo: ativo.checked };
    if (!travado) dados.questoes = questoes.map((x) => ({ tipo: x.tipo, enunciado: x.enunciado, opcoes: x.opcoes, correta: x.correta, pontos: x.pontos }));
    const b = form.querySelector('button[type=submit]') as HTMLButtonElement;
    b.disabled = true;
    try {
      await rpc('salvar_questionario', { p_id: q?.id ?? null, p_curso: curso, p_dados: dados });
      avisar('Questionário salvo.');
      await recarregar();
    } catch (e) { b.disabled = false; avisar(mensagemDeErro(e), 'erro'); }
  });
  return form;
}

function questaoFixa(x: Questao) {
  return h('li', { class: 'questao' },
    h('p', { class: 'questao-enunciado' }, x.enunciado, h('small', { class: 'pequeno' }, ` · ${pts(x.pontos)}`)),
    x.tipo === 'escolha'
      ? h('ul', { class: 'opcoes-fixas' }, (x.opcoes ?? []).map((o, k) => h('li', { class: k === x.correta ? 'opcao-certa' : '' }, k === x.correta ? `✓ ${o}` : o)))
      : h('p', { class: 'pequeno' }, 'Pergunta aberta'));
}
