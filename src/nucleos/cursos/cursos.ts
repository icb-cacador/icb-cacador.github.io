// Cursos (N8): catálogo, turmas, aulas presenciais (na Agenda) e online (YouTube), chamada,
// frequência mínima, encerramento com certificado (PDF pelo "Imprimir") e verificação pública.
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../base/dom';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { PROPOSITOS } from '../agenda/agenda';
import { dataBR } from '../pessoas/dados';
import { secaoQuestionarios } from './questionarios';

type StatusMatricula = 'ativa' | 'concluida' | 'nao_concluiu' | 'cancelada';
interface TurmaResumo {
  id: string; nome: string; inicio: string | null; local: string; vagas: number | null; status: 'andamento' | 'encerrada';
  inscricoes_abertas: boolean; inscritos: number; aulas: number; proxima_aula: string | null; minha: StatusMatricula | null; ensino: boolean;
}
interface Curso {
  id: string; nome: string; descricao: string | null; proposito: string; frequencia_minima: number; ministerio_id: string | null;
  ministerio: string | null; gere: boolean; no_trilho: string | null; concluido: boolean; turmas: TurmaResumo[];
}
interface Lista {
  pode_criar: boolean; pastor: boolean; ministerios: { id: string; nome: string }[]; cursos: Curso[];
  minhas: { turma_id: string; turma: string; curso: string; status: StatusMatricula; certificado: string | null; frequencia: number | null; frequencia_minima: number; proxima_aula: string | null }[];
}
interface Aula {
  id: string; titulo: string; descricao: string | null; inicio: string | null; duracao_min: number; local: string; local_proprio: string;
  video_url: string | null; tem_video: boolean; conta: boolean; presente: boolean | null; presentes: number | null;
}
interface Aluno { matricula_id: string; pessoa_id: string; nome: string; status: StatusMatricula; certificado: string | null; frequencia: number | null; presencas: Record<string, boolean> }
interface Turma {
  id: string; nome: string; inicio: string | null; local: string; vagas: number | null; status: 'andamento' | 'encerrada';
  inscricoes_abertas: boolean; encerrada_em: string | null; ensino: boolean; gere: boolean; inscritos: number;
  curso: { id: string; nome: string; descricao: string | null; frequencia_minima: number };
  professores: { id: string; nome: string }[];
  minha: { id: string; status: StatusMatricula; certificado: string | null; frequencia: number | null } | null;
  aulas: Aula[]; alunos: Aluno[] | null;
}
interface Certificado { nome: string; curso: string; descricao: string | null; turma: string; inicio: string | null; concluida_em: string; frequencia: number | null; nota?: number | null; codigo: string; professores: string | null }

const STATUS: Record<StatusMatricula, string> = { ativa: 'Inscrito(a)', concluida: 'Concluído', nao_concluiu: 'Não concluiu', cancelada: 'Cancelada' };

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
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const dataLonga = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: 'numeric', month: 'long', year: 'numeric' });
const paraInput = (iso: string | null) => {
  if (!iso) return ['', ''];
  const d = new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString();
  return [d.slice(0, 10), d.slice(11, 16)];
};
/** Id do vídeo do YouTube (watch?v=, youtu.be/, /live/, /embed/, /shorts/) */
function idYouTube(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1) || null;
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const m = u.pathname.match(/\/(embed|live|shorts)\/([\w-]+)/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

// =====================================================================
// Card na aba Crescer
// =====================================================================
export function cartaoCursosCrescer() {
  if (!estado.pessoa) return null;
  return h('a', { class: 'cartao cartao-link', href: '#/cursos' },
    icone('livro', 28),
    h('div', null, h('strong', null, 'Cursos'), h('p', { class: 'pequeno' }, 'Turmas abertas, as suas aulas e certificados.')),
    icone('seta', 20));
}

// =====================================================================
// Catálogo e as minhas turmas
// =====================================================================
export async function telaCursos(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Lista;
  try {
    d = await rpc<Lista>('cursos_lista');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaCursos(alvo);
  const novoCurso = h('div');

  const minhas = d.minhas.length > 0 && h('section', { class: 'cartao' },
    h('h2', null, 'Minhas turmas'),
    h('ul', { class: 'lista-simples' }, d.minhas.map((m) => h('li', null,
      h('a', { class: 'link-bloco', href: `#/cursos/turma/${m.turma_id}` },
        h('strong', null, m.curso),
        h('small', null, [m.turma, m.status === 'ativa'
          ? `frequência ${m.frequencia ?? 0}% (mínimo ${m.frequencia_minima}%)` : STATUS[m.status],
          m.status === 'ativa' && m.proxima_aula ? `próxima aula ${quando(m.proxima_aula)}` : null].filter(Boolean).join(' · '))),
      m.status === 'concluida' && h('span', { class: 'selo selo-lider' }, '🎓 Certificado')))));

  const aberto = (c: Curso) => (c.turmas.some((t) => t.status === 'andamento') ? 0 : 1);
  const ordemTrilho = (c: Curso) => (c.no_trilho ? Number(c.no_trilho.replace(/\D+/g, ' ').trim().split(' ')[0]) : 99);
  const ordenados = [...d.cursos].sort((a, b) => aberto(a) - aberto(b) || ordemTrilho(a) - ordemTrilho(b) || a.nome.localeCompare(b.nome));
  const catalogo = ordenados.map((c) => {
    const abertas = c.turmas.filter((t) => t.status === 'andamento');
    return h('section', { class: 'cartao curso-cartao' },
      h('div', { class: 'selos' },
        h('span', { class: 'selo' }, PROPOSITOS[c.proposito as keyof typeof PROPOSITOS]?.[0] ?? c.proposito),
        c.no_trilho && h('span', { class: 'selo selo-lider' }, `Trilho · ${c.no_trilho}`),
        c.ministerio && h('span', { class: 'selo' }, c.ministerio),
        c.concluido && h('span', { class: 'selo selo-lider' }, '✓ Você concluiu')),
      h('h2', null, c.nome),
      c.descricao && h('p', { class: 'pequeno' }, c.descricao),
      abertas.length
        ? h('ul', { class: 'lista-simples' }, c.turmas.map((t) => linhaTurma(t, c.concluido)))
        : h('p', { class: 'pequeno' }, 'Nenhuma turma aberta agora. Quando abrir, aparece aqui.'),
      c.gere && h('div', { class: 'acoes' },
        h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
          const alvoForm = (ev.currentTarget as HTMLElement).closest('section')!;
          alvoForm.querySelector('.form-turma')?.remove();
          alvoForm.append(formTurma(null, c.id, recarregar));
        } }, '+ Turma'),
        h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
          const sec = (ev.currentTarget as HTMLElement).closest('section')!;
          sec.querySelector('.form-curso')?.remove();
          sec.append(formCurso(c, d, recarregar));
        } }, 'Editar curso')));
  });

  trocar(alvo,
    minhas,
    d.pode_criar && h('div', { class: 'acoes' }, h('button', { class: 'botao botao-secundario', type: 'button',
      onclick: () => trocar(novoCurso, formCurso(null, d, recarregar)) }, '+ Novo curso')),
    novoCurso,
    catalogo.length ? catalogo : h('p', { class: 'ajuda' }, 'Nenhum curso cadastrado ainda.'));
}

function linhaTurma(t: TurmaResumo, concluido: boolean) {
  const lotada = t.vagas != null && t.inscritos >= t.vagas;
  const info = [t.inicio && `começa ${dataBR(t.inicio)}`, t.local, t.proxima_aula && `próxima aula ${quando(t.proxima_aula)}`,
    `${t.inscritos} inscrito${t.inscritos === 1 ? '' : 's'}${t.vagas ? ` de ${t.vagas}` : ''}`, t.status === 'encerrada' && 'encerrada'].filter(Boolean).join(' · ');
  const acao = t.minha === 'ativa' || t.minha === 'concluida' || t.ensino
    ? h('a', { class: 'botao botao-secundario botao-pequeno', href: `#/cursos/turma/${t.id}` }, t.ensino ? 'Abrir' : 'Ver aulas')
    : concluido ? null
    : t.status === 'andamento' && t.inscricoes_abertas && !lotada
      ? h('button', { class: 'botao botao-primario botao-pequeno', type: 'button',
          onclick: executar(() => rpc('inscrever_turma', { p_turma: t.id }), 'Inscrição feita!', () => { location.hash = `#/cursos/turma/${t.id}`; }) }, 'Inscrever-me')
      : h('span', { class: 'selo selo-apagado' }, lotada ? 'Vagas esgotadas' : 'Inscrições fechadas');
  return h('li', null,
    h('a', { class: 'link-bloco', href: `#/cursos/turma/${t.id}` }, h('strong', null, t.nome), h('small', null, info),
      t.minha && h('small', null, STATUS[t.minha])),
    acao);
}

function formCurso(c: Curso | null, d: Lista, recarregar: () => unknown) {
  const nome = h('input', { type: 'text', maxlength: 80, required: true, value: c?.nome ?? '' });
  const descricao = h('textarea', { rows: 3, maxlength: 2000 }, c?.descricao ?? '');
  const prop = h('select', null, Object.entries(PROPOSITOS).map(([k, [rot]]) => h('option', { value: k, selected: (c?.proposito ?? 'discipulado') === k }, rot)));
  const min = h('select', null,
    d.pastor && h('option', { value: '' }, 'Da igreja toda'),
    d.ministerios.map((m) => h('option', { value: m.id, selected: c?.ministerio_id === m.id }, m.nome)));
  const freq = h('input', { type: 'number', min: 0, max: 100, value: c?.frequencia_minima ?? 75 });
  const form = h('form', { class: 'cartao form-curso' },
    h('h3', null, c ? 'Editar curso' : 'Novo curso'),
    h('label', { class: 'campo' }, 'Nome', nome),
    h('label', { class: 'campo' }, 'Descrição', descricao),
    h('label', { class: 'campo' }, 'Propósito', prop),
    h('label', { class: 'campo' }, 'Ministério', min),
    h('label', { class: 'campo' }, 'Frequência mínima para concluir (%)', freq),
    h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
      c && h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
        if (!confirm(`Tirar "${c.nome}" do catálogo? Turmas e certificados ficam guardados.`)) return;
        void executar(() => rpc('salvar_curso', { p_id: c.id, p_dados: { nome: c.nome, ministerio_id: c.ministerio_id, ativo: false } }), 'Curso tirado do catálogo.', recarregar)(ev);
      } }, 'Tirar do catálogo'),
      h('button', { class: 'botao-link', type: 'button', onclick: () => form.remove() }, 'Cancelar')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void executar(() => rpc('salvar_curso', { p_id: c?.id ?? null, p_dados: { nome: nome.value, descricao: descricao.value, proposito: prop.value,
      ministerio_id: min.value, frequencia_minima: Number(freq.value) } }), 'Curso salvo.', recarregar)();
  });
  return form;
}

let pessoasCache: { id: string; nome: string; papel: string }[] | null = null;
async function pessoas() {
  pessoasCache ??= await rpc<{ id: string; nome: string; papel: string }[]>('pessoas_para_curso');
  return pessoasCache;
}

/** Escolher várias pessoas (professores) */
function escolherPessoas(iniciais: { id: string; nome: string }[]) {
  const escolhidas = new Map(iniciais.map((p) => [p.id, p.nome]));
  const lista = h('ul', { class: 'lista-chips' });
  const sel = h('select', { 'aria-label': 'Adicionar professor' }, h('option', { value: '' }, 'Adicionar professor…'));
  const desenhar = () => trocar(lista, [...escolhidas].map(([id, nome]) => h('li', { class: 'chip' }, nome,
    h('button', { type: 'button', class: 'chip-x', 'aria-label': `Tirar ${nome}`, onclick: () => { escolhidas.delete(id); desenhar(); } }, '×'))));
  void pessoas().then((ps) => ps.forEach((p) => sel.append(h('option', { value: p.id }, p.nome)))).catch(() => null);
  sel.addEventListener('change', () => {
    if (!sel.value) return;
    escolhidas.set(sel.value, sel.selectedOptions[0].text);
    sel.value = '';
    desenhar();
  });
  desenhar();
  return { el: h('div', { class: 'escolher-pessoas' }, lista, sel), ids: () => [...escolhidas.keys()] };
}

function formTurma(t: Turma | null, curso: string, depois: () => unknown) {
  const nome = h('input', { type: 'text', maxlength: 80, required: true, value: t?.nome ?? '', placeholder: 'Ex.: Turma de março' });
  const inicio = h('input', { type: 'date', value: t?.inicio ?? '' });
  const local = h('input', { type: 'text', maxlength: 200, value: t?.local ?? '', placeholder: 'Ex.: Salão da igreja' });
  const vagas = h('input', { type: 'number', min: 1, max: 1000, value: t?.vagas ?? '', placeholder: 'Sem limite' });
  const abertas = h('input', { type: 'checkbox', checked: t?.inscricoes_abertas ?? true });
  const profs = escolherPessoas(t?.professores ?? []);
  const form = h('form', { class: 'cartao form-turma' },
    h('h3', null, t ? 'Editar turma' : 'Nova turma'),
    h('label', { class: 'campo' }, 'Nome', nome),
    h('label', { class: 'campo' }, 'Começa em', inicio),
    h('label', { class: 'campo' }, 'Local', local),
    h('label', { class: 'campo' }, 'Vagas', vagas),
    h('label', { class: 'checkbox' }, abertas, 'Inscrições abertas'),
    h('div', { class: 'campo' }, 'Professores', profs.el),
    h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
      h('button', { class: 'botao-link', type: 'button', onclick: () => form.remove() }, 'Cancelar')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void executar(() => rpc('salvar_turma', { p_id: t?.id ?? null, p_curso: curso, p_dados: { nome: nome.value, inicio: inicio.value, local: local.value,
      vagas: vagas.value, inscricoes_abertas: abertas.checked, professores: profs.ids() } }), 'Turma salva.', depois)();
  });
  return form;
}

// =====================================================================
// Uma turma
// =====================================================================
export async function telaTurma(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let t: Turma;
  try {
    t = await rpc<Turma>('turma_detalhe', { p_turma: params.id });
  } catch (e) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Turma'), h('p', null, mensagemDeErro(e))));
  }
  const recarregar = () => telaTurma(alvo, params);
  const m = t.minha;
  const aberta = t.status === 'andamento';
  const lotada = t.vagas != null && t.inscritos >= t.vagas;
  const extras = h('div');

  const topo = h('section', { class: 'cartao' },
    h('p', { class: 'rotulo' }, t.curso.nome),
    h('h2', null, t.nome, !aberta && h('span', { class: 'selo selo-apagado' }, ' Encerrada')),
    t.curso.descricao && h('p', { class: 'pequeno' }, t.curso.descricao),
    h('p', { class: 'pequeno' }, [t.inicio && `Começa ${dataBR(t.inicio)}`, t.local, t.professores.length && `Professor${t.professores.length > 1 ? 'es' : ''}: ${t.professores.map((p) => p.nome).join(', ')}`,
      `frequência mínima ${t.curso.frequencia_minima}%`].filter(Boolean).join(' · ')),
    m && m.status !== 'cancelada' && h('div', { class: 'minha-matricula' },
      h('span', { class: `selo${m.status === 'concluida' ? ' selo-lider' : ''}` }, STATUS[m.status]),
      m.status !== 'concluida' && h('span', { class: 'pequeno' }, `Sua frequência: ${m.frequencia ?? 0}%`),
      m.status === 'concluida' && h('button', { class: 'botao botao-primario', type: 'button',
        onclick: executar(async () => imprimirCertificado(await rpc<Certificado>('certificado', { p_turma: t.id })), null, () => null) }, '🎓 Certificado (PDF)')),
    (!m || m.status === 'cancelada') && !t.ensino && (aberta && t.inscricoes_abertas && !lotada
      ? h('button', { class: 'botao botao-primario', type: 'button',
          onclick: executar(() => rpc('inscrever_turma', { p_turma: t.id }), 'Inscrição feita!', recarregar) }, 'Inscrever-me')
      : h('p', { class: 'pequeno' }, lotada ? 'As vagas acabaram.' : 'As inscrições estão fechadas.')),
    m?.status === 'ativa' && h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
      if (!confirm('Cancelar a sua inscrição nesta turma?')) return;
      void executar(() => rpc('inscrever_turma', { p_turma: t.id, p_sim: false }), 'Inscrição cancelada.', recarregar)(ev);
    } }, 'Cancelar inscrição'),
    t.gere && aberta && h('button', { class: 'botao-link', type: 'button', onclick: () => trocar(extras, formTurma(t, t.curso.id, recarregar)) }, 'Editar turma'));

  const podeVer = t.ensino || (m && m.status !== 'cancelada');
  const aulas = h('section', { class: 'cartao' },
    h('h2', null, 'Aulas'),
    t.aulas.length
      ? h('ol', { class: 'lista-aulas' }, t.aulas.map((a) => itemAula(a, t, recarregar)))
      : h('p', { class: 'pequeno' }, 'As aulas ainda não foram marcadas.'),
    t.ensino && aberta && h('button', { class: 'botao botao-secundario', type: 'button', onclick: (ev: Event) => {
      const sec = (ev.currentTarget as HTMLElement).closest('section')!;
      sec.querySelector('.form-aula')?.remove();
      (ev.currentTarget as HTMLElement).before(formAula(null, t, recarregar));
    } }, '+ Aula'),
    !podeVer && t.aulas.some((a) => a.tem_video) && h('p', { class: 'pequeno' }, 'Os vídeos aparecem para quem está inscrito.'));

  trocar(alvo, topo, extras, aulas, podeVer && secaoQuestionarios(t.id), t.ensino && t.alunos && secaoAlunos(t, recarregar));
}

function itemAula(a: Aula, t: Turma, recarregar: () => unknown) {
  const m = t.minha;
  const vid = a.video_url ? idYouTube(a.video_url) : null;
  const local = a.inicio ? [quando(a.inicio), a.local].filter(Boolean).join(' · ') : 'Aula em vídeo';
  const detalhes = h('div', { class: 'aula-corpo' },
    a.descricao && h('p', { class: 'pequeno' }, a.descricao),
    vid && h('div', { class: 'video' }, h('iframe', {
      src: `https://www.youtube-nocookie.com/embed/${vid}`, title: a.titulo, loading: 'lazy', allowfullscreen: true,
      allow: 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen' })),
    a.video_url && !vid && h('a', { href: a.video_url, target: '_blank', rel: 'noopener' }, 'Abrir o vídeo'),
    m?.status === 'ativa' && a.tem_video && h('label', { class: 'checkbox' },
      h('input', { type: 'checkbox', checked: a.presente === true, onchange: (ev: Event) => {
        const sim = (ev.target as HTMLInputElement).checked;
        void executar(() => rpc('assisti_aula', { p_aula: a.id, p_sim: sim }), sim ? 'Marcado como assistido.' : null, recarregar)();
      } }), 'Assisti esta aula'),
    t.ensino && t.status === 'andamento' && h('div', { class: 'acoes' },
      h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
        (ev.currentTarget as HTMLElement).closest('li')!.querySelector('.form-aula')?.remove();
        (ev.currentTarget as HTMLElement).closest('.acoes')!.after(formAula(a, t, recarregar));
      } }, 'Editar'),
      h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
        if (!confirm(`Apagar a aula "${a.titulo}"? As presenças dela somem.`)) return;
        void executar(() => rpc('apagar_aula', { p_id: a.id }), 'Aula apagada.', recarregar)(ev);
      } }, 'Apagar')));
  const marca = a.presente === true ? '✓' : a.presente === false ? '✗' : '';
  return h('li', { class: `aula${a.presente === true ? ' aula-presente' : ''}` },
    h('details', { open: !!vid && m?.status === 'ativa' && !a.presente },
      h('summary', null,
        h('span', { class: 'aula-marca', 'aria-hidden': 'true' }, marca),
        h('span', { class: 'aula-titulo' }, h('strong', null, a.titulo), h('small', { class: 'pequeno' }, local,
          t.ensino && a.presentes != null && a.conta ? ` · ${a.presentes} presente${a.presentes === 1 ? '' : 's'}` : ''))),
      detalhes));
}

function formAula(a: Aula | null, t: Turma, recarregar: () => unknown) {
  const [d0, h0] = paraInput(a?.inicio ?? null);
  const titulo = h('input', { type: 'text', maxlength: 120, required: true, value: a?.titulo ?? '', placeholder: `Aula ${t.aulas.length + 1}` });
  const data = h('input', { type: 'date', value: d0 });
  const hora = h('input', { type: 'time', value: h0 || '19:30' });
  const duracao = h('input', { type: 'number', min: 15, max: 600, value: a?.duracao_min ?? 90 });
  const local = h('input', { type: 'text', maxlength: 200, value: a?.local_proprio ?? '', placeholder: t.local || 'Local da turma' });
  const video = h('input', { type: 'url', value: a?.video_url ?? '', placeholder: 'https://youtube.com/…' });
  const descricao = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'Assunto, material, leitura' }, a?.descricao ?? '');
  const form = h('form', { class: 'form-aula' },
    h('label', { class: 'campo' }, 'Título', titulo),
    h('div', { class: 'linha-form' }, h('label', { class: 'campo' }, 'Data', data), h('label', { class: 'campo' }, 'Hora', hora), h('label', { class: 'campo' }, 'Minutos', duracao)),
    h('label', { class: 'campo' }, 'Local (se for diferente)', local),
    h('label', { class: 'campo' }, 'Vídeo do YouTube (aula online ou gravação)', video),
    h('label', { class: 'campo' }, 'Descrição', descricao),
    h('p', { class: 'pequeno' }, 'Com data, a aula entra na Agenda. Só com vídeo, é uma aula online: o aluno marca "Assisti".'),
    h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar aula'),
      h('button', { class: 'botao-link', type: 'button', onclick: () => form.remove() }, 'Cancelar')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const inicio = data.value ? new Date(`${data.value}T${hora.value || '19:30'}:00-03:00`).toISOString() : '';
    void executar(() => rpc('salvar_aula', { p_id: a?.id ?? null, p_turma: t.id, p_dados: { titulo: titulo.value, inicio, duracao_min: Number(duracao.value),
      local: local.value, video_url: video.value, descricao: descricao.value } }), a ? 'Aula salva.' : 'Aula criada. Os inscritos recebem um aviso.', recarregar)();
  });
  return form;
}

function secaoAlunos(t: Turma, recarregar: () => unknown) {
  const alunos = t.alunos ?? [];
  const aberta = t.status === 'andamento';
  const aulasChamada = t.aulas.filter((a) => a.inicio);
  const aulaSel = h('select', { 'aria-label': 'Aula da chamada' },
    aulasChamada.map((a, i) => h('option', { value: a.id, selected: i === Math.max(0, aulasChamada.filter((x) => x.conta).length - 1) }, `${a.titulo} · ${quando(a.inicio!)}`)));
  const chamada = h('ul', { class: 'lista-chamada' });
  const desenharChamada = () => {
    const aula = aulaSel.value;
    trocar(chamada, alunos.filter((x) => x.status === 'ativa').map((al) => {
      const v = al.presencas[aula];
      const botao = (presente: boolean, rot: string) => h('button', {
        class: `chip${v === presente ? ' ativo' : ''}`, type: 'button', 'aria-pressed': v === presente,
        onclick: async (ev: Event) => {
          (ev.currentTarget as HTMLButtonElement).disabled = true;
          try {
            await rpc('marcar_presenca', { p_aula: aula, p_pessoa: al.pessoa_id, p_presente: presente });
            al.presencas[aula] = presente;
            desenharChamada();
          } catch (e) {
            avisar(mensagemDeErro(e), 'erro');
          }
        } }, rot);
      return h('li', null, h('span', null, al.nome), h('span', { class: 'linha-botoes' }, botao(true, 'Presente'), botao(false, 'Faltou')));
    }));
  };
  aulaSel.addEventListener('change', desenharChamada);
  if (aulasChamada.length) desenharChamada();

  const matricular = h('select', { 'aria-label': 'Matricular alguém' }, h('option', { value: '' }, 'Matricular alguém…'));
  void pessoas().then((ps) => ps.filter((p) => !alunos.some((a) => a.pessoa_id === p.id && a.status === 'ativa'))
    .forEach((p) => matricular.append(h('option', { value: p.id }, p.nome)))).catch(() => null);
  matricular.addEventListener('change', () => {
    if (!matricular.value) return;
    void executar(() => rpc('matricular', { p_turma: t.id, p_pessoa: matricular.value }), 'Matriculado(a). A pessoa recebe um aviso.', recarregar)();
  });

  return h('section', { class: 'cartao' },
    h('h2', null, `Alunos (${alunos.length})`),
    aberta && aulasChamada.length > 0 && h('div', { class: 'chamada' }, h('h3', null, 'Chamada'), aulaSel, chamada),
    h('h3', null, 'Frequência'),
    alunos.length ? h('ul', { class: 'lista-simples' }, alunos.map((al) => h('li', null,
      h('span', null, h('strong', null, al.nome),
        h('small', null, `${al.frequencia ?? 0}%${al.status !== 'ativa' ? ` · ${STATUS[al.status]}` : (al.frequencia ?? 0) < t.curso.frequencia_minima ? ' · abaixo do mínimo' : ''}`)),
      h('span', { class: 'linha-botoes' },
        !aberta && al.status === 'concluida' && h('button', { class: 'botao-link', type: 'button',
          onclick: executar(async () => imprimirCertificado(await rpc<Certificado>('certificado', { p_turma: t.id, p_pessoa: al.pessoa_id })), null, () => null) }, 'Certificado'),
        !aberta && h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
          const sim = al.status !== 'concluida';
          if (!confirm(sim ? `Concluir o curso para ${al.nome} mesmo com ${al.frequencia ?? 0}% de frequência?` : `Desfazer a conclusão de ${al.nome}? O certificado deixa de valer.`)) return;
          void executar(() => rpc('concluir_matricula', { p_matricula: al.matricula_id, p_sim: sim }), sim ? 'Concluído.' : 'Desfeito.', recarregar)(ev);
        } }, al.status === 'concluida' ? 'Desfazer' : 'Concluir'),
        aberta && al.status === 'ativa' && h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
          if (!confirm(`Tirar ${al.nome} da turma?`)) return;
          void executar(() => rpc('matricular', { p_turma: t.id, p_pessoa: al.pessoa_id, p_sim: false }), 'Tirado(a) da turma.', recarregar)(ev);
        } }, 'Tirar'))))) : h('p', { class: 'pequeno' }, 'Ninguém inscrito ainda.'),
    aberta && matricular,
    aberta && h('div', { class: 'acoes acoes-separadas' }, h('button', { class: 'botao botao-secundario', type: 'button', onclick: (ev: Event) => {
      if (!confirm(`Encerrar a turma? Quem tem ${t.curso.frequencia_minima}% de frequência ou mais conclui o curso e recebe o certificado.`)) return;
      void executar(async () => {
        const r = await rpc<{ concluiram: number; nao_concluiram: number }>('encerrar_turma', { p_turma: t.id });
        avisar(`Turma encerrada: ${r.concluiram} concluíram${r.nao_concluiram ? `, ${r.nao_concluiram} não` : ''}.`);
      }, null, recarregar)(ev);
    } }, 'Encerrar turma')));
}

// =====================================================================
// Certificado (folha A4 deitada) e verificação pública
// =====================================================================
function imprimirCertificado(c: Certificado) {
  const link = `${location.origin}${location.pathname}#/certificado/${c.codigo}`;
  const folha = h('div', { class: 'folha-impressao folha-certificado' },
    h('div', { class: 'cert-moldura' },
      h('img', { src: publico('logo.png'), alt: '', class: 'cert-logo' }),
      h('p', { class: 'cert-rotulo' }, 'Certificado'),
      h('p', { class: 'cert-texto' }, 'Certificamos que'),
      h('p', { class: 'cert-nome' }, c.nome),
      h('p', { class: 'cert-texto' }, 'concluiu o ', h('strong', null, c.curso),
        `, na ${c.turma}${c.frequencia != null ? `, com ${c.frequencia}% de frequência` : ''}${c.nota != null ? ` e nota ${c.nota}` : ''}.`),
      h('p', { class: 'cert-data' }, `Caçador, ${dataLonga(c.concluida_em)}.`),
      h('div', { class: 'cert-assinaturas' },
        h('div', null, h('span', null), h('small', null, c.professores ? `${c.professores.includes(',') ? 'Professores' : 'Professor(a)'}: ${c.professores}` : 'Professor(a)')),
        h('div', null, h('span', null), h('small', null, 'Igreja Casa da Bênção Caçador'))),
      h('p', { class: 'cert-codigo' }, `Código de verificação: ${c.codigo} · ${link}`)));
  document.querySelectorAll('.folha-impressao').forEach((f) => f.remove());
  document.body.appendChild(folha);
  document.documentElement.classList.add('modo-impressao', 'imprimir-paisagem');
  window.addEventListener('hashchange', () => { folha.remove(); document.documentElement.classList.remove('modo-impressao', 'imprimir-paisagem'); }, { once: true });
  const img = folha.querySelector('img')!;
  const ir = () => setTimeout(() => window.print(), 100);
  if (img.complete) ir(); else { img.onload = ir; img.onerror = ir; }
}

export async function telaVerificarCertificado(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  const campo = h('input', { type: 'text', maxlength: 11, placeholder: 'XXXXX-XXXXX', value: params.codigo ?? '', class: 'campo-codigo', 'aria-label': 'Código' });
  const resultado = h('div');
  const verificar = async () => {
    const codigo = campo.value.trim();
    if (!codigo) return;
    trocar(resultado, h('div', { class: 'carregando' }, 'Conferindo…'));
    const { data, error } = await supabase.rpc('verificar_certificado', { p_codigo: codigo });
    if (error) return trocar(resultado, h('p', { class: 'erro' }, mensagemDeErro(error)));
    const v = data as { nome: string; curso: string; turma: string; concluida_em: string; frequencia: number | null } | null;
    trocar(resultado, v
      ? h('section', { class: 'cartao cartao-borda' },
          h('p', { class: 'rotulo' }, '✓ Certificado válido'),
          h('h2', null, v.nome),
          h('p', null, `Concluiu ${v.curso} (${v.turma}) em ${dataLonga(v.concluida_em)}${v.frequencia != null ? `, com ${v.frequencia}% de frequência` : ''}.`))
      : h('section', { class: 'cartao' }, h('p', null, 'Não encontramos um certificado com este código.')));
  };
  const form = h('form', { class: 'cartao' },
    h('h2', null, 'Verificar certificado'),
    h('p', { class: 'pequeno' }, 'Digite o código que aparece no certificado da Igreja Casa da Bênção Caçador.'),
    h('div', { class: 'linha-form' }, campo, h('button', { class: 'botao botao-primario', type: 'submit' }, 'Verificar')));
  form.addEventListener('submit', (ev) => { ev.preventDefault(); void verificar(); });
  trocar(alvo, form, resultado);
  if (params.codigo) void verificar();
}
