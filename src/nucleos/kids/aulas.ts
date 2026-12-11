// Aulas do Kids: a liderança cadastra a aula de cada domingo; a equipe vê a da
// semana e o histórico; os pais veem o resumo ("o que aprenderam") das aulas em
// que o filho esteve na sala. O aviso aos pais começa desligado.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { lerReferencia } from '../biblia/biblia';
import { link, paragrafos } from '../biblia/links';

const BUCKET = 'kids';

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const falhou = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Aulas do Kids'), h('p', null, mensagemDeErro(e))));
export const dataAula = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');

export interface Aula {
  id: string; data: string; titulo: string; referencia: string | null; objetivo: string; roteiro?: string; pergunta: string;
  links?: { titulo: string; url: string }[]; arquivo?: string | null; arquivo_nome?: string | null;
  posso_editar?: boolean; equipe?: boolean; filhos?: string[];
}

/** Referência bíblica como link (abre fora do app) */
export const referencia = (r: string | null) => {
  if (!r) return null;
  const ref = lerReferencia(r);
  return ref ? h('a', { class: 'ref-biblia', href: link(ref), target: '_blank', rel: 'noopener' }, r) : h('span', null, r);
};

const itemAula = (a: Aula) => h('li', null,
  h('a', { href: `#/kids/aula/${a.id}`, class: 'culto-louvor' },
    h('span', { class: 'culto-louvor-data' }, dataAula(a.data)),
    h('span', { class: 'culto-louvor-texto' }, h('strong', null, a.titulo), a.referencia && h('small', null, a.referencia)),
    icone('seta', 20)));

// =====================================================================
// #/kids/aulas
// =====================================================================
export async function telaAulasKids(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: { posso_editar: boolean; aviso_pais: boolean; proximas: Aula[]; anteriores: Aula[] };
  try { d = await rpc('kids_aulas', { p_anteriores: 30 }); } catch (e) { return falhou(alvo, e); }

  const aviso = h('input', { type: 'checkbox', role: 'switch', checked: d.aviso_pais, onchange: async (e: Event) => {
    const i = e.target as HTMLInputElement;
    try {
      await rpc('kids_configurar_aviso_pais', { p_ligado: i.checked });
      avisar(i.checked ? 'Os pais vão receber o resumo no dia da aula, às 17h.' : 'Aviso aos pais desligado.');
    } catch (err) { i.checked = !i.checked; avisar(mensagemDeErro(err), 'erro'); }
  } });

  trocar(alvo,
    d.posso_editar && h('a', { class: 'botao botao-primario botao-bloco', href: '#/kids/aula/nova' }, '+ Nova aula'),
    h('section', { class: 'cartao' },
      h('h2', null, 'Próximas aulas'),
      d.proximas.length
        ? h('ul', { class: 'cultos-louvor' }, d.proximas.map(itemAula))
        : h('p', { class: 'pequeno' }, d.posso_editar ? 'Nenhuma aula cadastrada. Cadastre a do próximo domingo.' : 'A liderança ainda não cadastrou a próxima aula.')),
    d.anteriores.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Aulas anteriores'),
      h('p', { class: 'pequeno' }, 'Para não repetir o tema e reaproveitar o material.'),
      h('ul', { class: 'cultos-louvor' }, d.anteriores.map(itemAula))),
    d.posso_editar && h('section', { class: 'cartao' },
      h('h2', null, 'Aviso aos pais'),
      h('label', { class: 'interruptor' },
        h('span', null, h('strong', null, '"O que aprenderam hoje"'),
          h('small', null, 'No dia da aula, às 17h, os pais das crianças que estiveram na sala recebem o título da aula e a pergunta para conversar em casa.')),
        aviso),
      h('p', { class: 'pequeno' }, d.aviso_pais
        ? 'Ligado. Cada pai ou mãe pode desligar nas próprias configurações.'
        : 'Desligado. Mesmo assim, os pais veem o resumo na tela do Kids.')),
  );
}

// =====================================================================
// #/kids/aula/:id
// =====================================================================
export async function telaAulaKids(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let a: Aula;
  try { a = await rpc<Aula>('kids_aula', { p_aula: params.id }); } catch (e) { return falhou(alvo, e); }

  const abrirPdf = async () => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.arquivo!, 600);
    if (error || !data) return avisar('Não foi possível abrir o arquivo.', 'erro');
    window.open(data.signedUrl, '_blank', 'noopener');
  };

  if (!a.equipe) {
    // Pais: só o resumo
    return trocar(alvo, h('section', { class: 'cartao kids-aula' },
      h('p', { class: 'pequeno' }, `${dataAula(a.data)} · ${a.filhos?.join(' e ') ?? ''} ${(a.filhos?.length ?? 0) > 1 ? 'estiveram' : 'esteve'} na sala`),
      h('h2', null, a.titulo),
      a.referencia && h('p', null, 'Texto bíblico: ', referencia(a.referencia)),
      a.objetivo && h('p', null, a.objetivo),
      a.pergunta && h('div', { class: 'kids-pergunta' }, h('strong', null, 'Para conversar em casa'), h('p', null, a.pergunta))));
  }

  trocar(alvo,
    h('section', { class: 'cartao kids-aula' },
      h('p', { class: 'pequeno' }, dataAula(a.data)),
      h('h2', null, a.titulo),
      a.referencia && h('p', null, 'Texto bíblico: ', referencia(a.referencia)),
      a.objetivo && h('div', null, h('h3', null, 'Objetivo'), h('p', null, a.objetivo)),
      a.roteiro && h('div', null, h('h3', null, 'Roteiro e atividades'), ...paragrafos(a.roteiro)),
      a.pergunta && h('div', { class: 'kids-pergunta' }, h('strong', null, 'Para conversar em casa'), h('p', null, a.pergunta)),
      (a.links?.length || a.arquivo) && h('div', null,
        h('h3', null, 'Material'),
        h('ul', { class: 'kids-material' },
          a.arquivo && h('li', null, h('button', { class: 'botao-link', type: 'button', onclick: abrirPdf }, `📄 ${a.arquivo_nome ?? 'Arquivo da aula'}`)),
          (a.links ?? []).map((l) => h('li', null, h('a', { href: l.url, target: '_blank', rel: 'noopener' }, `🔗 ${l.titulo || l.url}`)))))),
    a.posso_editar && h('a', { class: 'botao botao-secundario botao-bloco', href: `#/kids/aula/${a.id}/editar` }, icone('lapis', 20), 'Editar a aula'),
  );
}

// =====================================================================
// #/kids/aula/nova e #/kids/aula/:id/editar
// =====================================================================
function proximoDomingo() {
  const d = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }) + 'T12:00:00');
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return d.toLocaleDateString('sv-SE');
}

export async function telaEditarAulaKids(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let a: Partial<Aula> = { data: proximoDomingo(), links: [] };
  if (params.id) {
    try { a = await rpc<Aula>('kids_aula', { p_aula: params.id }); } catch (e) { return falhou(alvo, e); }
    if (!a.posso_editar) return trocar(alvo, h('p', { class: 'cartao ajuda' }, 'Só a liderança do Kids edita as aulas.'));
  }
  const campo = (rotulo: string, el: HTMLElement, ajuda?: string) => h('label', { class: 'campo' }, rotulo, el, ajuda && h('small', { class: 'ajuda' }, ajuda));
  const data = h('input', { type: 'date', required: true, value: a.data ?? '' }) as HTMLInputElement;
  const titulo = h('input', { type: 'text', required: true, maxlength: 120, value: a.titulo ?? '', placeholder: 'Ex.: Davi e Golias' }) as HTMLInputElement;
  const ref = h('input', { type: 'text', maxlength: 80, value: a.referencia ?? '', placeholder: 'Ex.: 1Sm 17' }) as HTMLInputElement;
  const objetivo = h('textarea', { rows: 2, maxlength: 600 }, a.objetivo ?? '') as HTMLTextAreaElement;
  const roteiro = h('textarea', { rows: 8, maxlength: 8000, placeholder: 'Abertura, história, atividade, oração…' }, a.roteiro ?? '') as HTMLTextAreaElement;
  const pergunta = h('textarea', { rows: 2, maxlength: 300, placeholder: 'Ex.: Qual é o gigante que você enfrenta?' }, a.pergunta ?? '') as HTMLTextAreaElement;

  // Links (até 5)
  const linksEl = h('div', { class: 'kids-links' });
  const linhas: { t: HTMLInputElement; u: HTMLInputElement; el: HTMLElement }[] = [];
  const maisLink = h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => novoLink() }, '+ Link');
  const novoLink = (l?: { titulo: string; url: string }) => {
    if (linhas.length >= 5) return avisar('Até 5 links por aula.', 'erro');
    const t = h('input', { type: 'text', maxlength: 80, value: l?.titulo ?? '', placeholder: 'Nome (ex.: Vídeo da história)', 'aria-label': 'Nome do link' }) as HTMLInputElement;
    const u = h('input', { type: 'url', value: l?.url ?? '', placeholder: 'https://…', 'aria-label': 'Endereço do link' }) as HTMLInputElement;
    const linha = { t, u, el: h('div') };
    linha.el = h('div', { class: 'kids-link-linha' }, t, u,
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Tirar este link', onclick: () => { linhas.splice(linhas.indexOf(linha), 1); linha.el.remove(); } }, '×'));
    linhas.push(linha);
    linksEl.append(linha.el);
  };
  (a.links ?? []).forEach(novoLink);

  // PDF
  let arquivo = a.arquivo ?? null;
  let arquivoNome = a.arquivo_nome ?? null;
  let novoPdf: File | null = null;
  const nomePdf = h('small', { class: 'pequeno' });
  const tirarPdf = h('button', { class: 'botao-link', type: 'button', onclick: () => { arquivo = null; arquivoNome = null; novoPdf = null; mostrarPdf(); } }, 'Tirar o arquivo');
  const mostrarPdf = () => {
    nomePdf.textContent = novoPdf ? novoPdf.name : arquivoNome ?? 'Nenhum arquivo.';
    tirarPdf.hidden = !novoPdf && !arquivo;
  };
  const pdf = h('input', { type: 'file', accept: 'application/pdf', onchange: (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { (e.target as HTMLInputElement).value = ''; return avisar('O PDF pode ter até 10 MB.', 'erro'); }
    novoPdf = f; mostrarPdf();
  } }) as HTMLInputElement;
  mostrarPdf();
  const arquivoAntigo = a.arquivo ?? null;

  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar aula');
  const form = h('form', { class: 'cartao', onsubmit: async (e: Event) => {
    e.preventDefault();
    salvar.disabled = true;
    try {
      if (novoPdf) {
        const caminho = `aulas/${crypto.randomUUID()}.pdf`;
        const up = await supabase.storage.from(BUCKET).upload(caminho, novoPdf, { contentType: 'application/pdf' });
        if (up.error) throw up.error;
        arquivo = caminho; arquivoNome = novoPdf.name.slice(0, 120);
      }
      const id = await rpc<string>('salvar_kids_aula', { p_aula: params.id ?? null, d: {
        data: data.value, titulo: titulo.value, referencia: ref.value, objetivo: objetivo.value, roteiro: roteiro.value, pergunta: pergunta.value,
        links: linhas.filter((l) => l.u.value.trim()).map((l) => ({ titulo: l.t.value.trim(), url: l.u.value.trim() })),
        arquivo, arquivo_nome: arquivoNome } });
      if (arquivoAntigo && arquivoAntigo !== arquivo) await supabase.storage.from(BUCKET).remove([arquivoAntigo]).catch(() => undefined);
      avisar('Aula salva.');
      location.hash = `#/kids/aula/${id}`;
    } catch (err) { salvar.disabled = false; avisar(mensagemDeErro(err), 'erro'); }
  } },
    campo('Data', data, 'O domingo (ou o dia do evento) em que a aula acontece.'),
    campo('Título', titulo),
    campo('Texto bíblico', ref, 'Vira link para abrir a Bíblia.'),
    campo('Objetivo', objetivo, 'O que as crianças devem levar para casa. Os pais também veem.'),
    campo('Roteiro e atividades', roteiro, 'Só a equipe vê.'),
    campo('Pergunta para conversar em casa', pergunta, 'Vai para os pais no resumo da aula.'),
    h('div', { class: 'campo' }, 'Links (vídeo, Drive…)', linksEl, maisLink),
    h('div', { class: 'campo' }, 'Arquivo PDF (até 10 MB)', pdf, h('div', { class: 'linha-botoes' }, nomePdf, tirarPdf)),
    h('div', { class: 'linha-botoes' }, salvar,
      params.id && h('button', { class: 'botao botao-perigo', type: 'button', onclick: async (ev: Event) => {
        const b = ev.currentTarget as HTMLButtonElement;
        if (b.dataset.confirmar !== '1') { b.dataset.confirmar = '1'; b.textContent = 'Toque de novo para apagar'; return; }
        try {
          const caminho = await rpc<string | null>('apagar_kids_aula', { p_aula: params.id });
          if (caminho) await supabase.storage.from(BUCKET).remove([caminho]).catch(() => undefined);
          avisar('Aula apagada.');
          location.hash = '#/kids/aulas';
        } catch (err) { avisar(mensagemDeErro(err), 'erro'); }
      } }, 'Apagar')),
  );
  trocar(alvo, form);
}
