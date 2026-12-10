// Repertório do culto: músicas, tom do dia e observações, montado pela liderança do Louvor
// e por quem está escalado como Ministro(a) de louvor. Publicar avisa a equipe escalada.
// Ao abrir, uma cópia fica salva no aparelho para o palco funcionar sem internet.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { ir } from '../base/roteador';
import { quandoEvento } from '../agenda/agenda';
import { distanciaTons, normalizarSemitons, tomValido } from './cifra';
import { abrirPalco, carregando, erro, rpc, type FaixaPalco } from './louvor';

interface MusicaRep {
  musica_id: string; titulo: string; artista: string; tom_original: string; tom: string; observacao: string;
  bpm: number | null; link: string; cifra: string; anotacao_equipe: string; minha_nota: string;
}
interface Repertorio {
  evento: { id: string; titulo: string; inicio: string; fim: string; cancelado: boolean };
  publicado: boolean; publicado_em: string | null; recado: string; atualizado_em: string | null; atualizado_por: string | null;
  posso_editar: boolean;
  equipe: { nome: string; funcao: string; status: string; eu: boolean }[];
  musicas: MusicaRep[];
}
interface Busca { musicas: { id: string; titulo: string; artista: string; tom: string; tem_cifra: boolean; vezes: number }[] }

// ---------------------------------------------------------------------
// Cópia no aparelho (para usar sem internet)
// ---------------------------------------------------------------------
const PREFIXO = 'icb.louvor.rep.';
interface Copia { salvo_em: string; dados: Repertorio }
function guardarCopia(r: Repertorio) {
  try {
    localStorage.setItem(PREFIXO + r.evento.id, JSON.stringify({ salvo_em: new Date().toISOString(), dados: r } satisfies Copia));
    // Limpa cópias de cultos que já passaram há mais de 2 dias
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREFIXO)) continue;
      try {
        const c = JSON.parse(localStorage.getItem(k) ?? '') as Copia;
        if (new Date(c.dados.evento.fim).getTime() < Date.now() - 2 * 86400000) localStorage.removeItem(k);
      } catch { localStorage.removeItem(k); }
    }
  } catch { /* aparelho sem espaço: segue sem cópia */ }
}
function lerCopia(id: string): Copia | null {
  try { return JSON.parse(localStorage.getItem(PREFIXO + id) ?? 'null') as Copia | null; } catch { return null; }
}

// Tom do dia no palco: parte do tom original; ±½ ajusta só neste aparelho, para este culto
function faixas(r: Repertorio): FaixaPalco[] {
  return r.musicas.map((m) => {
    const padrao = m.tom_original && m.tom ? distanciaTons(m.tom_original, m.tom) ?? 0 : 0;
    const chave = `icb.louvor.tomdia.${r.evento.id}.${m.musica_id}`;
    return {
      titulo: m.titulo, cifra: m.cifra,
      tom: {
        base: m.tom_original || m.tom, padrao: normalizarSemitons(padrao), rotuloPadrao: 'Tom do dia',
        ler: () => { const v = sessionStorage.getItem(chave); return v === null ? normalizarSemitons(padrao) : Number(v); },
        gravar: (s) => sessionStorage.setItem(chave, String(s)),
      },
      notas: [['Hoje', m.observacao], ['Equipe', m.anotacao_equipe], ['Minha nota', m.minha_nota]],
    };
  });
}

// ---------------------------------------------------------------------
// Ver
// ---------------------------------------------------------------------
export async function telaRepertorio(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let r: Repertorio;
  let offline: string | null = null;
  try {
    r = await rpc<Repertorio>('repertorio', { p_evento: params.id });
    if (r.publicado && r.musicas.length) guardarCopia(r);
  } catch (e) {
    const c = lerCopia(params.id);
    if (!c) return erro(alvo, 'Repertório', e);
    r = c.dados;
    offline = c.salvo_em;
  }
  const quando = quandoEvento(r.evento.inicio, r.evento.fim);
  const statusEquipe = (s: string) => (s === 'pendente' ? '*' : '');
  const tocar = (i: number) => abrirPalco(faixas(r), i);

  trocar(alvo,
    offline && h('p', { class: 'faixa-alerta' }, `Sem internet: mostrando a cópia salva em ${new Date(offline).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.`),
    h('section', { class: 'cartao' },
      h('div', { class: 'musica-topo' },
        h('div', null,
          h('h2', null, r.evento.titulo),
          h('p', { class: 'pequeno' }, quando)),
        r.posso_editar && !offline && h('a', { class: 'botao-icone', href: `#/louvor/culto/${r.evento.id}/editar`, 'aria-label': 'Montar o repertório' }, icone('lapis', 20))),
      r.evento.cancelado && h('p', { class: 'nota' }, 'Este culto foi cancelado.'),
      h('p', { class: 'musica-dados' },
        h('span', { class: `selo ${r.publicado ? 'selo-ok' : 'selo-pendente'}` }, r.publicado ? 'Publicado' : 'Rascunho'),
        !offline && r.publicado && r.musicas.length > 0 && h('span', { class: 'pequeno' }, '✓ Salvo neste aparelho para usar sem internet')),
      r.recado && h('p', { class: 'anotacao-texto' }, r.recado),
      r.equipe.length > 0 && h('details', { class: 'rep-equipe' },
        h('summary', null, `Equipe (${r.equipe.length})`),
        h('ul', { class: 'lista-simples' }, r.equipe.map((p) => h('li', null, h('strong', null, p.nome + statusEquipe(p.status)), ` · ${p.funcao}`)))),
      !r.publicado && r.posso_editar && h('p', { class: 'ajuda' }, 'A equipe só vê depois que você publicar.')),
    r.musicas.length === 0
      ? h('section', { class: 'cartao' },
        h('p', { class: 'ajuda' }, r.posso_editar ? 'Nenhuma música ainda.' : 'O repertório ainda está sendo montado. Você recebe um aviso quando for publicado.'),
        r.posso_editar && !offline && h('a', { class: 'botao botao-primario botao-bloco', href: `#/louvor/culto/${r.evento.id}/editar` }, 'Montar o repertório'))
      : h('section', { class: 'cartao' },
        h('ol', { class: 'rep-lista' }, r.musicas.map((m, i) => h('li', null,
          h('button', { type: 'button', class: 'rep-item', onclick: () => tocar(i), 'aria-label': `Abrir ${m.titulo} no modo palco` },
            h('span', { class: 'rep-numero' }, String(i + 1)),
            h('span', { class: 'rep-texto' },
              h('strong', null, m.titulo),
              h('small', null, [m.artista, m.bpm && `${m.bpm} BPM`, !m.cifra && 'sem cifra'].filter(Boolean).join(' · ')),
              m.observacao && h('small', { class: 'rep-obs' }, m.observacao),
              m.minha_nota && h('small', { class: 'rep-nota' }, `Minha nota: ${m.minha_nota}`)),
            h('span', { class: 'rep-tom' },
              m.tom && h('span', { class: 'tom-selo' }, m.tom),
              m.tom_original && m.tom !== m.tom_original && h('small', null, `orig. ${m.tom_original}`))),
          !offline && h('a', { class: 'botao-link rep-cifra', href: `#/louvor/${m.musica_id}` }, 'Ver música')))),
        h('button', { type: 'button', class: 'botao botao-primario botao-bloco', onclick: () => tocar(0) }, icone('musica', 20), ' Modo palco (todas)')),
    r.atualizado_em && h('p', { class: 'pequeno centro' }, `Atualizado em ${new Date(r.atualizado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${r.atualizado_por ? ` por ${r.atualizado_por}` : ''}.`));
}

// ---------------------------------------------------------------------
// Montar
// ---------------------------------------------------------------------
export async function telaEditarRepertorio(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let r: Repertorio;
  try {
    r = await rpc<Repertorio>('repertorio', { p_evento: params.id });
    if (!r.posso_editar) throw new Error('Só a liderança do Louvor e quem ministra neste culto montam o repertório.');
  } catch (e) { return erro(alvo, 'Montar repertório', e); }

  const itens = r.musicas.map((m) => ({ ...m }));
  const lista = h('div', { class: 'rep-editor' });
  const recado = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Recado para a equipe (opcional). Ex.: ensaio sábado às 16h' }) as HTMLTextAreaElement;
  recado.value = r.recado;

  const desenhar = () => trocar(lista,
    itens.length === 0 && h('p', { class: 'ajuda' }, 'Busque as músicas abaixo para adicionar.'),
    itens.map((m, i) => {
      const tom = h('input', { type: 'text', class: 'tom-input', maxlength: 4, value: m.tom, placeholder: 'Tom', 'aria-label': `Tom do dia de ${m.titulo}`,
        autocapitalize: 'characters', oninput: (e: Event) => { m.tom = (e.target as HTMLInputElement).value.trim().replace(/^([a-g])/, (x) => x.toUpperCase()); } });
      const obs = h('input', { type: 'text', maxlength: 300, value: m.observacao, placeholder: 'Observação (ex.: começa só voz e violão)',
        'aria-label': `Observação de ${m.titulo}`, oninput: (e: Event) => { m.observacao = (e.target as HTMLInputElement).value; } });
      return h('section', { class: 'cartao rep-item-editor' },
        h('div', { class: 'linha' },
          h('span', { class: 'rep-editor-titulo' }, h('span', { class: 'rep-numero' }, String(i + 1)),
            h('span', null, h('strong', null, m.titulo), h('small', null, [m.artista, m.tom_original && `original ${m.tom_original}`].filter(Boolean).join(' · ')))),
          h('span', { class: 'linha-botoes' },
            h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Subir', disabled: i === 0, onclick: () => mover(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Descer', disabled: i === itens.length - 1, onclick: () => mover(i, 1) }, '↓'),
            h('button', { type: 'button', class: 'botao-icone', 'aria-label': `Tirar ${m.titulo}`, onclick: () => { itens.splice(i, 1); desenhar(); void buscar(); } }, '×'))),
        h('div', { class: 'rep-campos' }, h('label', { class: 'campo campo-tom' }, 'Tom do dia', tom), h('label', { class: 'campo' }, 'Observação', obs)));
    }));
  const mover = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= itens.length) return;
    [itens[i], itens[j]] = [itens[j], itens[i]];
    desenhar();
  };
  const adicionar = (m: { id: string; titulo: string; artista: string; tom: string }) => {
    if (itens.some((x) => x.musica_id === m.id)) return avisar('Essa música já está no repertório.', 'erro');
    itens.push({ musica_id: m.id, titulo: m.titulo, artista: m.artista, tom_original: m.tom, tom: m.tom, observacao: '',
      bpm: null, link: '', cifra: '', anotacao_equipe: '', minha_nota: '' });
    desenhar();
    void buscar();
  };

  // Busca no banco de músicas
  const busca = h('input', { type: 'search', placeholder: 'Buscar no banco de músicas', 'aria-label': 'Buscar música' }) as HTMLInputElement;
  const resultados = h('div', { class: 'musica-resultados' });
  let espera: number | undefined;
  const buscar = async () => {
    const d = await rpc<Busca>('musicas_louvor', { p_texto: busca.value, p_marcador: '' }).catch(() => ({ musicas: [] }) as Busca);
    const livres = d.musicas.filter((m) => !itens.some((x) => x.musica_id === m.id)).slice(0, 8);
    trocar(resultados,
      livres.map((m) => h('button', { type: 'button', class: 'musica-opcao', onclick: () => adicionar(m) },
        h('strong', null, `+ ${m.titulo}`),
        h('small', null, [m.artista, m.tom && `tom ${m.tom}`, m.vezes ? `tocada ${m.vezes}x` : 'nunca tocada', !m.tem_cifra && 'sem cifra'].filter(Boolean).join(' · ')))),
      !livres.length && h('p', { class: 'pequeno' }, busca.value ? 'Nenhuma música encontrada.' : 'Todas as músicas já estão no repertório.'));
  };
  busca.addEventListener('input', () => { clearTimeout(espera); espera = window.setTimeout(buscar, 250); });

  // Música que ainda não está no banco
  const novoTitulo = h('input', { type: 'text', maxlength: 120, placeholder: 'Título' }) as HTMLInputElement;
  const novoArtista = h('input', { type: 'text', maxlength: 120, placeholder: 'Artista' }) as HTMLInputElement;
  const novoTom = h('input', { type: 'text', maxlength: 4, placeholder: 'Tom (ex.: G)' }) as HTMLInputElement;
  const cadastrar = async () => {
    try {
      const t = novoTom.value.trim().replace(/^([a-g])/, (x) => x.toUpperCase());
      if (!novoTitulo.value.trim()) throw new Error('Escreva o título da música.');
      if (t && !tomValido(t)) throw new Error('Tom não reconhecido. Use, por exemplo: G, Bb, F#m.');
      const dados = { titulo: novoTitulo.value.trim(), artista: novoArtista.value.trim(), tom: t };
      const id = await rpc<string>('salvar_musica', { p_id: null, p_dados: dados });
      adicionar({ id, ...dados });
      novoTitulo.value = ''; novoArtista.value = ''; novoTom.value = '';
    } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
  };

  const salvar = async (publicar: boolean, botao: HTMLButtonElement) => {
    try {
      const ruim = itens.find((m) => m.tom && !tomValido(m.tom));
      if (ruim) throw new Error(`Tom não reconhecido em "${ruim.titulo}". Use, por exemplo: G, Bb, F#m.`);
      botao.disabled = true;
      await rpc('salvar_repertorio', { p_evento: r.evento.id, p_dados: {
        recado: recado.value, publicar,
        musicas: itens.map((m) => ({ musica_id: m.musica_id, tom: m.tom === m.tom_original ? '' : m.tom, observacao: m.observacao.trim() })),
      } });
      avisar(publicar ? 'Repertório publicado. A equipe foi avisada.' : r.publicado ? 'Repertório salvo. A equipe recebe um aviso da mudança.' : 'Rascunho salvo.');
      ir(`/louvor/culto/${r.evento.id}`);
    } catch (e) {
      botao.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  const botaoSalvar = h('button', { type: 'button', class: `botao ${r.publicado ? 'botao-primario' : 'botao-secundario'}`,
    onclick: () => salvar(false, botaoSalvar) }, r.publicado ? 'Salvar' : 'Salvar rascunho') as HTMLButtonElement;
  const botaoPublicar = h('button', { type: 'button', class: 'botao botao-primario', onclick: () => salvar(true, botaoPublicar) }, 'Publicar') as HTMLButtonElement;

  desenhar();
  void buscar();
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, 'Repertório'),
      h('p', { class: 'pequeno' }, `${r.evento.titulo} · ${quandoEvento(r.evento.inicio, r.evento.fim)}`),
      h('label', { class: 'campo' }, 'Recado', recado),
      !r.publicado && h('p', { class: 'ajuda' }, 'Salve como rascunho enquanto monta. Ao publicar, quem está escalado no Louvor recebe um aviso.')),
    lista,
    h('section', { class: 'cartao' },
      h('h3', null, 'Adicionar música'),
      busca,
      resultados,
      h('details', { class: 'musica-nova' }, h('summary', null, 'Não está no banco? Cadastrar'),
        h('div', { class: 'form-musica' }, novoTitulo, h('div', { class: 'grade-2' }, novoArtista, novoTom),
          h('p', { class: 'pequeno' }, 'A liderança do Louvor completa a cifra depois.'),
          h('button', { type: 'button', class: 'botao botao-secundario', onclick: cadastrar }, 'Cadastrar e adicionar')))),
    h('div', { class: 'barra-salvar' },
      !r.publicado && botaoPublicar,
      botaoSalvar,
      h('a', { class: 'botao-link', href: `#/louvor/culto/${r.evento.id}` }, 'Cancelar')));
}
