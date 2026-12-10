// Louvor: banco de músicas com cifra, mudança de tom e modo palco.
// Quem vê: a equipe do Louvor, pastores e ADM. Quem edita: a liderança do Louvor, pastores e ADM.
// A regra fica no banco (migração fase3_louvor); aqui só desenhamos.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { ir } from '../base/roteador';
import { supabase } from '../base/supabase';
import { classificar, distanciaTons, limparCifra, normalizarSemitons, tomValido, transporCifra, transporTom, type Linha } from './cifra';

interface ItemLista { id: string; titulo: string; artista: string; tom: string; bpm: number | null; marcadores: string[]; tem_cifra: boolean; vezes: number; ultima: string | null }
interface CultoLouvor { evento_id: string; titulo: string; inicio: string; publicado: boolean; musicas: number; ministro: string | null; minhas_funcoes: string[]; posso_editar: boolean }
interface Lista { posso_editar: boolean; marcadores: string[]; musicas: ItemLista[] }
interface Musica {
  id: string; titulo: string; artista: string; tom: string; bpm: number | null; link: string; link_cifra: string; marcadores: string[]; cifra: string;
  atualizado_em: string; atualizado_por: string | null; posso_editar: boolean; vezes: number;
  anotacao_equipe: string; posso_anotar: boolean; minha_nota: string;
  historico: { evento_id: string; titulo: string; inicio: string; tom: string }[];
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
export const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
export const erro = (alvo: HTMLElement, titulo: string, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, titulo), h('p', null, mensagemDeErro(e))));
export const diaSemana = (iso: string) => {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).replace('.', '');
  const data = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':00', 'h').replace(':', 'h');
  return [`${dia} ${data}`, hora] as const;
};
export const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit' });

// Preferências deste aparelho: tamanho da letra, só letra, velocidade da rolagem e o tom escolhido em cada música
const CHAVE_PREFS = 'icb.louvor.prefs';
interface PrefsLouvor { fonte: number; soLetra: boolean; velocidade: number; colunas: boolean }
export function lerPrefs(): PrefsLouvor {
  const padrao: PrefsLouvor = { fonte: 1, soLetra: false, velocidade: 3, colunas: false };
  try { return { ...padrao, ...JSON.parse(localStorage.getItem(CHAVE_PREFS) ?? '{}') }; }
  catch { return padrao; }
}
export const salvarPrefs = (p: PrefsLouvor) => localStorage.setItem(CHAVE_PREFS, JSON.stringify(p));
const chaveTom = (id: string) => `icb.louvor.tom.${id}`;
const lerSemitons = (id: string) => normalizarSemitons(Number(localStorage.getItem(chaveTom(id))) || 0);
const salvarSemitons = (id: string, s: number) => (s ? localStorage.setItem(chaveTom(id), String(s)) : localStorage.removeItem(chaveTom(id)));

// =====================================================================
// Lista
// =====================================================================
export async function telaLouvor(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  const busca = h('input', { type: 'search', placeholder: 'Título, artista ou trecho da letra', 'aria-label': 'Buscar música' }) as HTMLInputElement;
  let marcador = '';
  let primeira: Lista;
  let cultos: CultoLouvor[] = [];
  try {
    [primeira, cultos] = await Promise.all([
      rpc<Lista>('musicas_louvor', { p_texto: '', p_marcador: '' }),
      rpc<CultoLouvor[]>('cultos_louvor').catch(() => []),
    ]);
  } catch (e) { return erro(alvo, 'Louvor', e); }

  const lista = h('div', { class: 'lista-musicas' });
  const chips = h('div', { class: 'chips chips-rolagem', role: 'group', 'aria-label': 'Filtrar por marcador' });
  const desenharChips = (todos: string[]) => trocar(chips,
    ['', ...todos].map((m) => h('button', { type: 'button', class: `chip${m === marcador ? ' ativo' : ''}`, 'aria-pressed': String(m === marcador),
      onclick: () => { marcador = m; desenharChips(todos); void buscar(); } }, m || 'Todas')));
  const desenhar = (d: Lista) => trocar(lista,
    d.musicas.length === 0
      ? h('p', { class: 'cartao ajuda' }, busca.value || marcador ? 'Nenhuma música encontrada.' : 'Nenhuma música cadastrada ainda.')
      : d.musicas.map((m) => h('a', { class: 'cartao cartao-link item-musica', href: `#/louvor/${m.id}` },
        h('div', null,
          h('strong', null, m.titulo),
          h('span', { class: 'pequeno' }, [m.artista, m.bpm && `${m.bpm} BPM`].filter(Boolean).join(' · ')),
          h('span', { class: 'pequeno' }, m.vezes ? `Em ${m.vezes} culto${m.vezes === 1 ? '' : 's'}${m.ultima ? ` · última vez em ${dataCurta(m.ultima)}` : ''}` : 'Ainda não entrou em culto',
            !m.tem_cifra && ' · sem cifra')),
        m.tom && h('span', { class: 'tom-selo', 'aria-label': `Tom ${m.tom}` }, m.tom))));
  let espera: number | undefined;
  const buscar = async () => {
    try { desenhar(await rpc<Lista>('musicas_louvor', { p_texto: busca.value, p_marcador: marcador })); }
    catch (e) { avisar(mensagemDeErro(e), 'erro'); }
  };
  busca.addEventListener('input', () => { clearTimeout(espera); espera = window.setTimeout(buscar, 250); });

  desenharChips(primeira.marcadores);
  desenhar(primeira);
  trocar(alvo,
    cultos.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Próximos cultos'),
      h('ul', { class: 'cultos-louvor' }, cultos.map((c, i) => h('li', { hidden: i >= 4 },
        h('a', { href: `#/louvor/culto/${c.evento_id}`, class: 'culto-louvor' },
          h('span', { class: 'culto-louvor-data' }, diaSemana(c.inicio)[0], h('br', null), diaSemana(c.inicio)[1]),
          h('span', { class: 'culto-louvor-texto' },
            h('strong', null, c.titulo),
            h('small', null, [c.musicas ? `${c.musicas} música${c.musicas === 1 ? '' : 's'}` : 'Sem músicas',
              c.ministro && `Ministro(a): ${c.ministro}`].filter(Boolean).join(' · ')),
            c.minhas_funcoes.length > 0 && h('small', { class: 'culto-louvor-eu' }, `Você: ${c.minhas_funcoes.join(', ')}`)),
          h('span', { class: `selo ${c.publicado ? 'selo-ok' : 'selo-claro'}` }, c.publicado ? 'Publicado' : c.posso_editar ? 'Montar' : 'Em montagem'))))),
      cultos.length > 4 && h('button', { type: 'button', class: 'botao-link', style: 'margin-top:0.5rem', onclick: (e: Event) => {
        alvo.querySelectorAll<HTMLElement>('.cultos-louvor li[hidden]').forEach((li) => { li.hidden = false; });
        (e.target as HTMLElement).remove();
      } }, `Ver mais ${cultos.length - 4} cultos`)),
    h('section', { class: 'cartao' },
      h('h2', null, 'Banco de músicas'),
      h('p', { class: 'pequeno' }, `${primeira.musicas.length} música${primeira.musicas.length === 1 ? '' : 's'} · cifra, tom e modo palco`),
      h('div', { class: 'filtros' }, busca),
      primeira.marcadores.length > 0 && chips,
      primeira.posso_editar && h('a', { class: 'botao botao-primario botao-bloco', href: '#/louvor/nova', style: 'margin-top:0.75rem' }, '+ Nova música')),
    lista);
}

// =====================================================================
// Música: cifra com mudança de tom
// =====================================================================
export function desenharCifra(linhas: Linha[], soLetra: boolean) {
  const visiveis = soLetra
    ? linhas.filter((l) => l.tipo !== 'acordes' && l.tipo !== 'tab').filter((l, i, a) => !(l.tipo === 'vazia' && a[i - 1]?.tipo === 'vazia'))
    : linhas;
  const linha = (l: Linha) => {
    if (l.tipo === 'acordes') {
      // [Intro] no começo da linha fica com cara de seção
      const m = l.texto.match(/^(\s*\[[^\]]+\])(.*)$/);
      return m ? h('div', { class: 'cifra-acordes' }, h('span', { class: 'cifra-secao' }, m[1]), m[2]) : h('div', { class: 'cifra-acordes' }, l.texto);
    }
    return h('div', { class: `cifra-${l.tipo}` }, l.texto);
  };
  // A linha de acordes fica junto da letra de baixo: em 2 colunas, os dois nunca se separam
  const saida: HTMLElement[] = [];
  for (let i = 0; i < visiveis.length; i++) {
    const l = visiveis[i];
    if (l.tipo === 'vazia') { saida.push(h('div', { class: 'cifra-vazia' }, ' ')); continue; }
    if (l.tipo === 'acordes' && visiveis[i + 1]?.tipo === 'letra') {
      saida.push(h('div', { class: 'cifra-par' }, linha(l), linha(visiveis[i + 1])));
      i++;
      continue;
    }
    saida.push(linha(l));
  }
  return saida;
}

/**
 * Aplica o tamanho da letra. Em 2 colunas (com acordes), diminui o que for preciso para a linha
 * mais comprida caber na coluna sem rolar para o lado, já que os acordes não podem quebrar linha.
 */
export function ajustarEscala(corpo: HTMLElement, escala: number, prefs: PrefsLouvor) {
  corpo.classList.toggle('duas-colunas', prefs.colunas);
  corpo.style.setProperty('--cifra-escala', String(escala));
  if (!prefs.colunas || prefs.soLetra || !corpo.isConnected) return;
  const maior = Math.max(1, ...[...corpo.querySelectorAll('.cifra-acordes, .cifra-letra, .cifra-tab, div.cifra-secao')].map((d) => (d.textContent ?? '').length));
  const sonda = h('span', { style: 'position:absolute;visibility:hidden;white-space:pre' }, '0'.repeat(40));
  corpo.appendChild(sonda);
  const porLetra = sonda.getBoundingClientRect().width / 40 / escala; // largura de uma letra na escala 1
  sonda.remove();
  const estilo = getComputedStyle(corpo);
  const coluna = (corpo.clientWidth - parseFloat(estilo.columnGap || '0')) / 2 - 4;
  if (porLetra > 0 && coluna > 0) {
    const cabe = Math.floor((coluna / (maior * porLetra)) * 100) / 100;
    corpo.style.setProperty('--cifra-escala', String(Math.max(0.45, Math.min(escala, cabe))));
  }
}


/** Tom de uma música na tela: o tom de partida, o deslocamento padrão e onde guardar a escolha. */
export interface TomCifra { base: string; padrao: number; rotuloPadrao: string; ler: () => number; gravar: (s: number) => void }

/** Tom guardado neste aparelho (tela da música): padrão é o tom original. */
const tomDaMusica = (id: string, tom: string): TomCifra =>
  ({ base: tom, padrao: 0, rotuloPadrao: 'Tom original', ler: () => lerSemitons(id), gravar: (s) => salvarSemitons(id, s) });

export function controleTom(t: TomCifra, aoMudar: (s: number) => void) {
  let s = t.ler();
  const rotulo = h('span', { class: 'tom-atual', 'aria-live': 'polite' });
  const voltar = h('button', { type: 'button', class: 'botao-link', onclick: () => mudar(t.padrao - s) }, t.rotuloPadrao);
  const pintar = () => {
    const destino = t.base ? transporTom(t.base, s) : '';
    rotulo.textContent = t.base ? (s ? `${t.base} → ${destino}` : `Tom ${t.base}`) : s ? `${s > 0 ? '+' : ''}${s / 2} tom` : 'Tom original';
    voltar.style.display = s === t.padrao ? 'none' : '';
  };
  const mudar = (d: number) => { s = normalizarSemitons(s + d); t.gravar(s); pintar(); aoMudar(s); };
  pintar();
  return h('div', { class: 'controle-tom', role: 'group', 'aria-label': 'Mudar o tom' },
    h('button', { type: 'button', class: 'botao-tom', 'aria-label': 'Descer meio tom', onclick: () => mudar(-1) }, '−½'),
    rotulo,
    h('button', { type: 'button', class: 'botao-tom', 'aria-label': 'Subir meio tom', onclick: () => mudar(1) }, '+½'),
    voltar);
}

/** Recados que acompanham a cifra (observação do dia, anotação da equipe, nota pessoal). */
export function notasCifra(notas: [string, string][]) {
  const n = notas.filter(([, t]) => t.trim());
  return n.length ? h('div', { class: 'cifra-notas' }, n.map(([rotulo, t]) => h('p', null, h('strong', null, `${rotulo}: `), t))) : null;
}

export async function telaMusica(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let m: Musica;
  try { m = await rpc<Musica>('musica', { p_id: params.id }); } catch (e) { return erro(alvo, 'Música', e); }
  const prefs = lerPrefs();
  const corpo = h('div', { class: 'cifra', style: `--cifra-escala:${prefs.fonte}` });
  const pintar = () => {
    corpo.classList.toggle('so-letra', prefs.soLetra);
    trocar(corpo, ...desenharCifra(transporCifra(m.cifra, lerSemitons(m.id), m.tom), prefs.soLetra));
    ajustarEscala(corpo, prefs.fonte, prefs);
  };
  const faixa = (): FaixaPalco => ({ titulo: m.titulo, cifra: m.cifra, tom: tomDaMusica(m.id, m.tom),
    notas: [['Equipe', m.anotacao_equipe], ['Minha nota', m.minha_nota]] });
  const soLetra = h('input', { type: 'checkbox', checked: prefs.soLetra, onchange: (e: Event) => {
    prefs.soLetra = (e.target as HTMLInputElement).checked; salvarPrefs(prefs); pintar();
  } }) as HTMLInputElement;
  const colunas = h('input', { type: 'checkbox', checked: prefs.colunas, onchange: (e: Event) => {
    prefs.colunas = (e.target as HTMLInputElement).checked; salvarPrefs(prefs); pintar();
  } }) as HTMLInputElement;
  const tamanho = (d: number) => () => {
    prefs.fonte = Math.min(2, Math.max(0.7, Math.round((prefs.fonte + d) * 10) / 10)); salvarPrefs(prefs);
    ajustarEscala(corpo, prefs.fonte, prefs);
  };
  pintar();
  new ResizeObserver(() => ajustarEscala(corpo, prefs.fonte, prefs)).observe(corpo);

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('div', { class: 'musica-topo' },
        h('div', null,
          h('h2', null, m.titulo),
          m.artista && h('p', { class: 'pequeno' }, m.artista)),
        m.posso_editar && h('a', { class: 'botao-icone', href: `#/louvor/${m.id}/editar`, 'aria-label': 'Editar música' }, icone('lapis', 20))),
      h('p', { class: 'musica-dados' },
        m.tom && h('span', { class: 'tom-selo' }, m.tom),
        m.bpm && h('span', { class: 'selo' }, `${m.bpm} BPM`),
        m.marcadores.map((x) => h('span', { class: 'selo selo-claro' }, x))),
      (m.link || m.link_cifra) && h('p', { class: 'musica-links' },
        m.link && h('a', { href: m.link, target: '_blank', rel: 'noopener' }, 'Ouvir / vídeo ↗'),
        m.link_cifra && h('a', { href: m.link_cifra, target: '_blank', rel: 'noopener' }, 'Cifra no site ↗'))),
    m.cifra
      ? h('section', { class: 'cartao cartao-cifra' },
        h('div', { class: 'cifra-barra' },
          controleTom(tomDaMusica(m.id, m.tom), pintar),
          h('div', { class: 'cifra-opcoes' },
            h('label', { class: 'troca' }, soLetra, ' Só letra'),
            h('label', { class: 'troca' }, colunas, ' 2 colunas'),
            h('span', { class: 'tamanho-letra', role: 'group', 'aria-label': 'Tamanho da letra' },
              h('button', { type: 'button', class: 'botao-tom', 'aria-label': 'Diminuir letra', onclick: tamanho(-0.1) }, 'A−'),
              h('button', { type: 'button', class: 'botao-tom', 'aria-label': 'Aumentar letra', onclick: tamanho(0.1) }, 'A+')))),
        notasCifra([['Equipe', m.anotacao_equipe], ['Minha nota', m.minha_nota]]),
        corpo,
        h('button', { type: 'button', class: 'botao botao-primario botao-bloco', onclick: () => abrirPalco([faixa()]) }, icone('musica', 20), ' Modo palco'))
      : h('section', { class: 'cartao' }, h('p', { class: 'ajuda' }, 'Esta música ainda não tem cifra.'),
        m.posso_editar && h('a', { class: 'botao botao-secundario', href: `#/louvor/${m.id}/editar` }, 'Colar a cifra')),
    secaoAnotacoes(m),
    h('section', { class: 'cartao' },
      h('h3', null, 'Nos cultos'),
      m.historico.length === 0
        ? h('p', { class: 'ajuda' }, 'Ainda não entrou no repertório de nenhum culto.')
        : h('ul', { class: 'lista-simples' }, m.historico.map((x) =>
          h('li', null, `${dataCurta(x.inicio)} · ${x.titulo}`, x.tom && h('span', { class: 'pequeno' }, ` · tom ${x.tom}`)))),
      m.vezes > m.historico.length && h('p', { class: 'pequeno' }, `Em ${m.vezes} cultos ao todo.`),
      h('p', { class: 'pequeno' }, `Atualizada em ${dataCurta(m.atualizado_em)}${m.atualizado_por ? ` por ${m.atualizado_por}` : ''}.`)));
}

// Anotação da equipe (liderança e quem ministra escrevem) e nota pessoal (só a pessoa vê)
function secaoAnotacoes(m: Musica) {
  const caixa = (texto: string, salvar: (t: string) => Promise<unknown>, placeholder: string, aoSalvar: (t: string) => void) => {
    const area = h('textarea', { rows: 3, maxlength: 2000, placeholder }) as HTMLTextAreaElement;
    area.value = texto;
    const botao = h('button', { type: 'button', class: 'botao botao-secundario', onclick: async () => {
      botao.disabled = true;
      try { await salvar(area.value); aoSalvar(area.value.trim()); avisar('Anotação salva.'); }
      catch (e) { avisar(mensagemDeErro(e), 'erro'); }
      finally { botao.disabled = false; }
    } }, 'Salvar') as HTMLButtonElement;
    return h('div', { class: 'anotacao-editor' }, area, botao);
  };
  const equipe = h('div');
  const pintarEquipe = (editando = false) => trocar(equipe,
    h('div', { class: 'linha' }, h('h3', null, 'Anotação da equipe'),
      m.posso_anotar && !editando && h('button', { type: 'button', class: 'botao-link', onclick: () => pintarEquipe(true) }, m.anotacao_equipe ? 'Editar' : 'Escrever')),
    editando
      ? caixa(m.anotacao_equipe, (t) => rpc('salvar_anotacao_equipe', { p_musica: m.id, p_texto: t }), 'Ex.: a ponte é 2x; final só com teclado',
        (t) => { m.anotacao_equipe = t; pintarEquipe(); })
      : h('p', { class: m.anotacao_equipe ? 'anotacao-texto' : 'ajuda' }, m.anotacao_equipe || 'Nenhuma anotação da equipe.'));
  pintarEquipe();
  return h('section', { class: 'cartao' },
    equipe,
    h('h3', null, 'Minha nota'),
    h('p', { class: 'pequeno' }, 'Só você vê. Aparece na cifra e no modo palco.'),
    caixa(m.minha_nota, (t) => rpc('salvar_nota_pessoal', { p_musica: m.id, p_texto: t }), 'Ex.: capo 2; faço a 2ª voz', (t) => { m.minha_nota = t; }));
}

// =====================================================================
// Modo palco: tela cheia, letra grande, tela acesa e rolagem automática
// =====================================================================
export interface FaixaPalco { titulo: string; cifra: string; tom: TomCifra; notas: [string, string][] }

/** Abre o palco com uma ou mais músicas (repertório: anterior/próxima). */
export function abrirPalco(faixas: FaixaPalco[], inicio = 0) {
  const prefs = lerPrefs();
  let atual = Math.min(Math.max(0, inicio), faixas.length - 1);
  const fontePalco = () => prefs.fonte * 1.25;
  const corpo = h('div', { class: 'cifra cifra-palco', style: `--cifra-escala:${fontePalco()}` });
  const titulo = h('h2', { class: 'palco-titulo' });
  const notas = h('div');
  const fim = h('div', { class: 'palco-fim' });
  const rolagem = h('div', { class: 'palco-rolagem' }, titulo, notas, corpo, fim);
  const lugarTom = h('span', { class: 'palco-tom' });
  const f = () => faixas[atual];
  const pintar = () => {
    corpo.classList.toggle('so-letra', prefs.soLetra);
    trocar(corpo, ...(f().cifra
      ? desenharCifra(transporCifra(f().cifra, f().tom.ler(), f().tom.base), prefs.soLetra)
      : [h('p', { class: 'palco-sem-cifra' }, 'Esta música ainda não tem cifra no app.')]));
    ajustarEscala(corpo, fontePalco(), prefs);
  };

  // Tela acesa enquanto o palco estiver aberto
  let trava: { release: () => Promise<void> } | null = null;
  const pedirTrava = async () => {
    try { trava = await (navigator as any).wakeLock?.request('screen') ?? null; } catch { trava = null; }
  };
  const aoVoltar = () => { if (document.visibilityState === 'visible') void pedirTrava(); };

  // Rolagem automática
  let rolando = false;
  let anterior = 0;
  let resto = 0;
  const velocidade = h('span', { class: 'palco-velocidade', 'aria-live': 'polite' });
  const play = h('button', { type: 'button', class: 'botao-palco', 'aria-label': 'Rolar sozinho' }) as HTMLButtonElement;
  const pintarPlay = () => { play.textContent = rolando ? '❚❚' : '▶'; play.setAttribute('aria-label', rolando ? 'Parar a rolagem' : 'Rolar sozinho'); velocidade.textContent = `${prefs.velocidade}`; };
  const passo = (t: number) => {
    if (!rolando) return;
    const dt = anterior ? Math.min(100, t - anterior) : 16;
    anterior = t;
    resto += (dt / 1000) * prefs.velocidade * 9; // nível 1 ≈ 9 px/s
    const px = Math.floor(resto);
    if (px) { rolagem.scrollTop += px; resto -= px; }
    if (rolagem.scrollTop + rolagem.clientHeight >= rolagem.scrollHeight - 1) { rolando = false; pintarPlay(); return; }
    requestAnimationFrame(passo);
  };
  play.addEventListener('click', () => { rolando = !rolando; anterior = 0; pintarPlay(); if (rolando) requestAnimationFrame(passo); });
  const mudarVelocidade = (d: number) => () => { prefs.velocidade = Math.min(10, Math.max(1, prefs.velocidade + d)); salvarPrefs(prefs); pintarPlay(); };

  const tamanho = (d: number) => () => {
    prefs.fonte = Math.min(2, Math.max(0.7, Math.round((prefs.fonte + d) * 10) / 10)); salvarPrefs(prefs);
    ajustarEscala(corpo, fontePalco(), prefs);
  };
  const colunas = h('button', { type: 'button', class: 'botao-palco', 'aria-pressed': String(prefs.colunas), onclick: () => {
    prefs.colunas = !prefs.colunas; salvarPrefs(prefs); colunas.setAttribute('aria-pressed', String(prefs.colunas)); pintar();
  } }, '2 colunas');
  const soLetra = h('button', { type: 'button', class: 'botao-palco', 'aria-pressed': String(prefs.soLetra), onclick: () => {
    prefs.soLetra = !prefs.soLetra; salvarPrefs(prefs); soLetra.setAttribute('aria-pressed', String(prefs.soLetra)); pintar();
  } }, 'Só letra');

  // Repertório: anterior / próxima
  const voltarFaixa = h('button', { type: 'button', class: 'botao-palco', onclick: () => irPara(atual - 1) }, '‹ Anterior') as HTMLButtonElement;
  const proxima = h('button', { type: 'button', class: 'botao-palco palco-proxima', onclick: () => irPara(atual + 1) }) as HTMLButtonElement;
  const posicao = h('span', { class: 'palco-posicao' });
  const navegacao = faixas.length > 1 ? h('div', { class: 'palco-navegacao' }, voltarFaixa, posicao, proxima) : null;
  const mostrarFaixa = () => {
    titulo.textContent = faixas.length > 1 ? `${atual + 1}. ${f().titulo}` : f().titulo;
    trocar(notas, notasCifra(f().notas));
    trocar(lugarTom, controleTom(f().tom, pintar));
    const depois = faixas[atual + 1];
    fim.textContent = depois ? `Próxima: ${depois.titulo}` : '· fim ·';
    if (navegacao) {
      voltarFaixa.disabled = atual === 0;
      proxima.disabled = !depois;
      proxima.textContent = depois ? `${depois.titulo} ›` : 'Fim';
      posicao.textContent = `${atual + 1}/${faixas.length}`;
    }
    pintar();
    rolagem.scrollTop = 0;
  };
  const irPara = (i: number) => {
    if (i < 0 || i >= faixas.length) return;
    atual = i; rolando = false; pintarPlay(); mostrarFaixa();
  };

  const fechar = () => {
    rolando = false;
    void trava?.release().catch(() => null);
    document.removeEventListener('visibilitychange', aoVoltar);
    document.removeEventListener('keydown', teclas);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
    palco.remove();
    document.body.classList.remove('palco-aberto');
    void telaMusicaAtualizar();
  };
  const teclas = (e: KeyboardEvent) => {
    if (e.key === 'Escape') fechar();
    if (e.key === ' ') { e.preventDefault(); play.click(); }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') irPara(atual + 1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') irPara(atual - 1);
  };
  const palco = h('div', { class: 'palco', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Modo palco' },
    h('div', { class: 'palco-barra' },
      h('button', { type: 'button', class: 'botao-palco', 'aria-label': 'Sair do modo palco', onclick: fechar }, '✕'),
      lugarTom,
      soLetra,
      colunas,
      h('span', { class: 'palco-grupo' },
        h('button', { type: 'button', class: 'botao-palco', 'aria-label': 'Diminuir letra', onclick: tamanho(-0.1) }, 'A−'),
        h('button', { type: 'button', class: 'botao-palco', 'aria-label': 'Aumentar letra', onclick: tamanho(0.1) }, 'A+')),
      h('span', { class: 'palco-grupo' },
        h('button', { type: 'button', class: 'botao-palco', 'aria-label': 'Rolar mais devagar', onclick: mudarVelocidade(-1) }, '−'),
        play, velocidade,
        h('button', { type: 'button', class: 'botao-palco', 'aria-label': 'Rolar mais rápido', onclick: mudarVelocidade(1) }, '+'))),
    rolagem,
    navegacao);
  // Tocar na letra pausa/continua a rolagem
  rolagem.addEventListener('click', () => { if (rolando) play.click(); });

  pintarPlay();
  document.body.appendChild(palco);
  mostrarFaixa();
  new ResizeObserver(() => ajustarEscala(corpo, fontePalco(), prefs)).observe(corpo);
  document.body.classList.add('palco-aberto');
  document.addEventListener('visibilitychange', aoVoltar);
  document.addEventListener('keydown', teclas);
  void pedirTrava();
  void document.documentElement.requestFullscreen?.().catch(() => null);
  (palco.querySelector('.botao-palco') as HTMLButtonElement).focus();
}

// Ao sair do palco, a tela da música redesenha para refletir o tom escolhido lá
async function telaMusicaAtualizar() {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

// =====================================================================
// Cadastro e edição
// =====================================================================
export async function telaEditarMusica(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  const nova = !params.id;
  let m: Partial<Musica> = { titulo: '', artista: '', tom: '', bpm: null, link: '', link_cifra: '', marcadores: [], cifra: '' };
  let sugestoes: string[] = [];
  try {
    const [d, lista] = await Promise.all([
      nova ? Promise.resolve(null) : rpc<Musica>('musica', { p_id: params.id }),
      rpc<Lista>('musicas_louvor', { p_texto: '', p_marcador: '' }),
    ]);
    if (d) m = d;
    sugestoes = lista.marcadores;
    if (!lista.posso_editar) throw new Error('Só a liderança do Louvor altera o banco de músicas.');
  } catch (e) { return erro(alvo, nova ? 'Nova música' : 'Editar música', e); }

  const campo = (rotulo: string, el: HTMLElement, ajuda?: string) => h('label', { class: 'campo' }, rotulo, el, ajuda && h('small', { class: 'ajuda' }, ajuda));
  const titulo = h('input', { type: 'text', required: true, maxlength: 120, value: m.titulo }) as HTMLInputElement;
  const artista = h('input', { type: 'text', maxlength: 120, value: m.artista, placeholder: 'Artista ou ministério' }) as HTMLInputElement;
  const tom = h('input', { type: 'text', maxlength: 4, value: m.tom, placeholder: 'Ex.: G, Bb, F#m', autocapitalize: 'characters', class: 'campo-curto' }) as HTMLInputElement;
  const bpm = h('input', { type: 'number', min: 30, max: 300, inputmode: 'numeric', value: m.bpm ?? '', placeholder: 'Ex.: 72', class: 'campo-curto' }) as HTMLInputElement;
  const link = h('input', { type: 'url', maxlength: 500, value: m.link, placeholder: 'https://youtube.com/…' }) as HTMLInputElement;
  const linkCifra = h('input', { type: 'url', maxlength: 500, value: m.link_cifra, placeholder: 'https://www.cifraclub.com.br/…' }) as HTMLInputElement;
  const marcadores = h('input', { type: 'text', maxlength: 200, value: (m.marcadores ?? []).join(', '), placeholder: 'Ex.: Adoração, Santa Ceia' }) as HTMLInputElement;
  const cifra = h('textarea', { rows: 14, maxlength: 20000, class: 'cifra-entrada', spellcheck: 'false', autocapitalize: 'off',
    placeholder: 'G           D\nGrande é o Senhor\nEm          C\nE mui digno de louvor' }) as HTMLTextAreaElement;
  cifra.value = m.cifra ?? '';

  const lerMarcadores = () => marcadores.value.split(',').map((x) => x.trim()).filter(Boolean);
  const chipsSugestao = h('div', { class: 'chips chips-pequenos' });
  const pintarSugestoes = () => trocar(chipsSugestao, sugestoes.filter((s) => !lerMarcadores().some((x) => x.toLowerCase() === s.toLowerCase()))
    .map((s) => h('button', { type: 'button', class: 'chip', onclick: () => { marcadores.value = [...lerMarcadores(), s].join(', '); pintarSugestoes(); } }, `+ ${s}`)));
  marcadores.addEventListener('input', pintarSugestoes);
  pintarSugestoes();

  // Prévia: mostra como o app entendeu (acordes em destaque)
  const previa = h('div', { class: 'cifra cifra-previa' });
  const resumo = h('small', { class: 'ajuda' });
  const pintarPrevia = () => {
    const linhas = classificar(cifra.value);
    const n = linhas.filter((l) => l.tipo === 'acordes').length;
    resumo.textContent = cifra.value.trim() ? `${n} linha${n === 1 ? '' : 's'} de acordes reconhecida${n === 1 ? '' : 's'}.` : '';
    trocar(previa, ...desenharCifra(linhas, false));
  };
  let espera: number | undefined;
  cifra.addEventListener('input', () => { clearTimeout(espera); espera = window.setTimeout(pintarPrevia, 300); });
  pintarPrevia();

  const buscarCifra = () => {
    const q = [titulo.value, artista.value].filter((x) => x.trim()).join(' ');
    if (!q) return avisar('Escreva o título primeiro.', 'erro');
    window.open(`https://www.google.com/search?q=${encodeURIComponent(`cifra club ${q}`)}`, '_blank', 'noopener');
  };

  const salvar = async (e: Event) => {
    e.preventDefault();
    const botao = (e.target as HTMLFormElement).querySelector('button[type=submit]') as HTMLButtonElement;
    try {
      if (!titulo.value.trim()) throw new Error('Escreva o título da música.');
      const t = tom.value.trim().replace(/^([a-g])/, (x) => x.toUpperCase());
      if (t && !tomValido(t)) throw new Error('Tom não reconhecido. Use, por exemplo: G, Bb, F#m.');
      if (bpm.value && (Number(bpm.value) < 30 || Number(bpm.value) > 300)) throw new Error('O BPM fica entre 30 e 300.');
      botao.disabled = true;
      const id = await rpc<string>('salvar_musica', { p_id: nova ? null : params.id, p_dados: {
        titulo: titulo.value.trim(), artista: artista.value.trim(), tom: t, bpm: bpm.value, link: link.value.trim(),
        link_cifra: linkCifra.value.trim(), marcadores: lerMarcadores(), cifra: limparCifra(cifra.value), novo: nova,
      } });
      // Mudou o tom original: a escolha guardada neste aparelho passa a valer a partir do novo tom
      if (!nova && m.tom && t && m.tom !== t) {
        const antes = lerSemitons(id);
        const d = distanciaTons(m.tom, t);
        if (antes && d !== null) salvarSemitons(id, normalizarSemitons(antes - d));
      }
      avisar(nova ? 'Música cadastrada.' : 'Música salva.');
      ir(`/louvor/${id}`);
    } catch (err) {
      botao.disabled = false;
      avisar(mensagemDeErro(err), 'erro');
    }
  };
  const apagar = async () => {
    if (!confirm(`Apagar "${m.titulo}" do banco de músicas?`)) return;
    try { await rpc('apagar_musica', { p_id: params.id }); avisar('Música apagada.'); ir('/louvor'); }
    catch (err) { avisar(mensagemDeErro(err), 'erro'); }
  };

  trocar(alvo,
    h('form', { class: 'cartao', onsubmit: salvar },
      h('h2', null, nova ? 'Nova música' : 'Editar música'),
      campo('Título', titulo),
      campo('Artista', artista),
      h('div', { class: 'grade-2' }, campo('Tom original', tom), campo('BPM', bpm)),
      campo('Marcadores', marcadores, 'Separe por vírgula. Servem para filtrar a lista.'),
      sugestoes.length > 0 && chipsSugestao,
      campo('Vídeo ou áudio', link),
      h('h3', null, 'Cifra'),
      h('p', { class: 'ajuda' }, 'Abra a cifra no Cifra Club, selecione o texto da música (dos acordes do começo até o fim) e cole aqui. Os acordes ficam na linha de cima da letra, como no site; o app reconhece sozinho.'),
      h('button', { type: 'button', class: 'botao botao-secundario', style: 'margin-bottom:1rem', onclick: buscarCifra }, 'Procurar a cifra na internet ↗'),
      campo('Link da cifra (opcional)', linkCifra, 'Guarde o endereço da página para conferir depois.'),
      h('label', { class: 'campo' }, 'Letra com cifra', cifra, resumo),
      h('details', { class: 'previa-cifra' }, h('summary', null, 'Ver como fica'), previa),
      h('div', { class: 'barra-salvar' },
        h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
        h('a', { class: 'botao-link', href: nova ? '#/louvor' : `#/louvor/${params.id}` }, 'Cancelar'))),
    !nova && h('section', { class: 'cartao' },
      h('button', { type: 'button', class: 'botao-link perigo', onclick: apagar }, 'Apagar música'),
      h('p', { class: 'pequeno' }, 'Só dá para apagar se a música nunca entrou no repertório de um culto.')));
}
