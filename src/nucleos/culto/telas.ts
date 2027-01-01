// Mensagem do culto (domingo ou outro dia): card no Início, página da mensagem e publicação (pastores/ADM).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { dataBR } from '../pessoas/dados';
import { caixaAnotacaoMinistracao } from '../devocional/devocional';
import { textoComReferencias } from '../biblia/links';

export interface Ministracao {
  id: string; data_culto: string; titulo: string; texto_base: string | null; serie: string | null;
  capa_url: string | null; esboco_url: string | null; publicar_em: string;
  push_status?: 'agendada' | 'enviando' | 'enviada' | 'cancelada' | null; push_enviados?: number | null;
  live_url: string | null; live_inicio: string; live_avisos?: number; culto: string;
}

const CAMPOS = 'id, data_culto, titulo, texto_base, serie, capa_url, esboco_url, publicar_em, live_url, live_inicio, culto';

// ---------------------------------------------------------------------
// Transmissão ao vivo (YouTube)
// ---------------------------------------------------------------------
/** Código do vídeo a partir de qualquer link do YouTube (watch, youtu.be, live, embed, shorts). */
export function idYoutube(url: string | null): string | null {
  if (!url) return null;
  return url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})(?![\w-])/)?.[1] ?? null;
}
const idDrive = (url: string | null) =>
  url?.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]{20,})/)?.[1] ?? null;

export type EstadoLive = 'antes' | 'em_breve' | 'ao_vivo' | 'gravado';
const MIN = 60_000;
/** antes: até 30 min antes · em_breve: 30 min antes · ao_vivo: do início até 3 h depois · gravado: depois. */
export function estadoLive(m: Pick<Ministracao, 'live_url' | 'live_inicio'>, agora = Date.now()): EstadoLive | null {
  if (!idYoutube(m.live_url) || !m.live_inicio) return null;
  const t = new Date(m.live_inicio).getTime();
  if (agora < t - 30 * MIN) return 'antes';
  if (agora < t) return 'em_breve';
  if (agora < t + 180 * MIN) return 'ao_vivo';
  return 'gravado';
}
const horaLive = (m: Ministracao) =>
  new Date(m.live_inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

function seloLive(m: Ministracao, estado: EstadoLive) {
  if (estado === 'ao_vivo') return h('span', { class: 'selo-ao-vivo' }, 'Ao vivo');
  if (estado === 'em_breve') return h('span', { class: 'selo-ao-vivo selo-em-breve' }, `Ao vivo às ${horaLive(m)}`);
  return null;
}

function playerYoutube(id: string) {
  return h('div', { class: 'culto-video' },
    h('iframe', {
      src: `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0&modestbranding=1`,
      title: 'Transmissão do culto no YouTube', loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin',
      allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
      allowfullscreen: true,
    }));
}

const CHAVE_DIVIDIDO = 'culto.dividido';
/** Vídeo embutido e, se a pessoa quiser, a tela dividida com o esboço e as anotações. */
function blocoAoVivo(m: Ministracao, pagina: HTMLElement, anotacao: () => HTMLElement): HTMLElement {
  const id = idYoutube(m.live_url)!;
  const drive = idDrive(m.esboco_url);
  const material = h('div', { class: 'culto-material' });
  const abas = h('div', { class: 'culto-abas', role: 'tablist' });
  const mostrar = (qual: 'esboco' | 'anotacoes') => {
    abas.querySelectorAll('button').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === qual));
    if (qual === 'anotacoes') return trocar(material, anotacao());
    trocar(material, drive
      ? h('iframe', { class: 'culto-esboco', src: `https://drive.google.com/file/d/${drive}/preview`, title: 'Esboço da mensagem', loading: 'lazy' })
      : m.esboco_url
        ? h('div', { class: 'cartao' }, h('p', null, 'Este esboço abre fora do app.'), botaoEsboco(m))
        : h('p', { class: 'ajuda' }, 'O esboço desta mensagem ainda não foi anexado. Use as anotações enquanto assiste.'));
  };
  abas.append(
    h('button', { type: 'button', 'data-aba': 'esboco', onclick: () => mostrar('esboco') }, icone('livro', 18), 'Esboço'),
    h('button', { type: 'button', 'data-aba': 'anotacoes', onclick: () => mostrar('anotacoes') }, 'Minhas anotações'));
  const lado = h('div', { class: 'culto-lado' }, abas, material);
  const botaoDividir = h('button', { class: 'botao botao-secundario culto-dividir', type: 'button' });
  const aplicar = (dividido: boolean) => {
    pagina.classList.toggle('dividido', dividido);
    botaoDividir.textContent = dividido ? 'Só o vídeo' : 'Ver o esboço junto';
    if (dividido && !material.firstChild) mostrar('esboco');
    if (!dividido) pagina.querySelector('.culto-anotacao-lugar')?.replaceChildren(anotacao());
    try { localStorage.setItem(CHAVE_DIVIDIDO, dividido ? '1' : ''); } catch { /* modo privado */ }
  };
  botaoDividir.addEventListener('click', () => aplicar(!pagina.classList.contains('dividido')));
  queueMicrotask(() => aplicar(localStorage.getItem(CHAVE_DIVIDIDO) === '1'));
  return h('div', { class: 'culto-ao-vivo' },
    playerYoutube(id),
    lado,
    h('div', { class: 'linha linha-botoes culto-acoes' },
      botaoDividir,
      h('a', { class: 'botao-link', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noopener' }, 'Abrir no YouTube')));
}

const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const somarDias = (iso: string, dias: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
};
/** Próximo domingo (ou hoje, se for domingo). */
export const proximoDomingo = (base = hojeISO()) => {
  const d = new Date(`${base}T12:00:00`);
  return somarDias(base, (7 - d.getDay()) % 7);
};
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const diaDaSemana = (data: string) => DIAS[new Date(`${data}T12:00:00`).getDay()];
const ehDomingo = (data: string) => new Date(`${data}T12:00:00`).getDay() === 0;
/** Nome do culto quando ele não está na agenda (a mesma regra do banco, em nome_culto). */
const tipoCulto = (data: string) => (ehDomingo(data) && Number(data.slice(8, 10)) <= 7 ? 'Culto de Santa Ceia' : 'Culto de Celebração');
/** 9h30, 22h */
const horaCurta = (iso: string) => {
  const [hora, min] = new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).split(':');
  return `${Number(hora)}h${min === '00' ? '' : min}`;
};
const diaLocal = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

interface CultoAgenda { titulo: string; inicio: string; fixo_id: string | null }
/** Cultos abertos a todos na agenda, por dia. Dois no mesmo dia: vale o especial (como em culto_do_dia, no banco). */
async function cultosDaAgenda(de: string, ate: string): Promise<Map<string, CultoAgenda>> {
  const { data } = await supabase.from('eventos').select('titulo, inicio, fixo_id')
    .eq('tipo', 'culto').eq('publico', 'todos').eq('cancelado', false)
    .gte('inicio', `${de}T00:00:00-03:00`).lt('inicio', `${somarDias(ate, 1)}T00:00:00-03:00`).order('inicio');
  const mapa = new Map<string, CultoAgenda>();
  for (const c of (data ?? []) as CultoAgenda[]) {
    const atual = mapa.get(diaLocal(c.inicio));
    if (!atual || (atual.fixo_id && !c.fixo_id)) mapa.set(diaLocal(c.inicio), c);
  }
  return mapa;
}

/** Próximo culto da agenda, para o Início enquanto não há mensagem na semana. */
export async function proximoCulto(): Promise<{ titulo: string; dia: string; hora: string } | null> {
  const mapa = await cultosDaAgenda(hojeISO(), somarDias(hojeISO(), 30));
  const agora = Date.now();
  const prox = [...mapa].find(([, c]) => new Date(c.inicio).getTime() > agora - 120 * MIN);
  if (!prox) return null;
  const [data, c] = prox;
  const nome = data === hojeISO() ? 'Hoje' : diaDaSemana(data).replace(/^./, (l) => l.toUpperCase());
  return { titulo: c.titulo, dia: `${nome}, ${data.slice(8, 10)}/${data.slice(5, 7)}`, hora: horaCurta(c.inicio) };
}

/** Link do Google Drive vira uma imagem que o navegador consegue mostrar. */
export function imagemDoLink(url: string | null): string | null {
  if (!url) return null;
  const id = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]{20,})/)?.[1]
    ?? url.match(/drive\.google\.com\/thumbnail\?(?:[^#]*&)?id=([\w-]{20,})/)?.[1];
  return id ? `https://lh3.googleusercontent.com/d/${id}=w1280` : url;
}

function capa(m: Ministracao, classe = 'culto-capa') {
  const src = imagemDoLink(m.capa_url);
  if (!src) return null;
  return h('img', { class: classe, src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer',
    onerror: (e: Event) => (e.target as HTMLElement).remove() });
}

function botaoEsboco(m: Ministracao) {
  return m.esboco_url && h('a', { class: 'botao botao-primario', href: m.esboco_url, target: '_blank', rel: 'noopener' },
    icone('livro', 20), 'Abrir o esboço da mensagem');
}

/** Card do Início: a mensagem do culto (da publicação até 6 dias depois). */
export async function cartaoCultoInicio(): Promise<HTMLElement | null> {
  const { data } = await supabase.from('ministracoes').select(CAMPOS)
    .gte('data_culto', somarDias(hojeISO(), -6)).lte('publicar_em', new Date().toISOString())
    .order('data_culto', { ascending: false }).limit(1);
  const m = (data?.[0] ?? null) as Ministracao | null;
  if (!m) return null;
  const ehHoje = m.data_culto === hojeISO();
  const passou = m.data_culto < hojeISO();
  const live = estadoLive(m);
  const agora = live === 'ao_vivo' || live === 'em_breve';
  return h('a', { class: `cartao cartao-vidro cartao-culto cartao-mensagem${agora ? ' cartao-ao-vivo' : ''}${ehHoje ? ' cartao-culto-hoje' : ''}`, href: '#/culto' },
    capa(m),
    h('div', { class: 'cartao-mensagem-texto' },
      agora ? seloLive(m, live)
        : h('p', { class: 'rotulo' }, passou ? 'Última mensagem' : `${m.culto} · ${ehHoje ? 'hoje' : diaDaSemana(m.data_culto)}, ${horaCurta(m.live_inicio)}`),
      h('strong', { class: 'culto-titulo' }, m.titulo),
      m.texto_base && h('span', { class: 'pequeno' }, m.texto_base),
      h('span', { class: 'link-seta' }, agora ? 'Assistir no app →' : m.esboco_url ? 'Ver o esboço →' : 'Ver a mensagem →')),
  );
}

/** Página "Mensagens": a mais recente e as anteriores. */
export async function telaCulto(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.from('ministracoes').select(CAMPOS)
    .lte('publicar_em', new Date().toISOString()).order('data_culto', { ascending: false }).limit(30);
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const lista = (data ?? []) as Ministracao[];
  if (!lista.length) {
    return trocar(alvo, h('section', { class: 'cartao' },
      h('h2', null, 'Ainda não há mensagens publicadas'),
      h('p', null, 'O esboço da mensagem de domingo aparece aqui no sábado à tarde. Ative as notificações para saber quando chegar.')));
  }
  const [atual, ...anteriores] = lista;
  // A caixa de anotações é uma só: fica embaixo da mensagem ou, na tela dividida, ao lado do vídeo
  let caixa: HTMLElement = h('div', { class: 'carregando' }, 'Carregando…');
  const lugarAnotacao = h('div', { class: 'culto-anotacao-lugar' }, caixa);
  void caixaAnotacaoMinistracao(atual.id).then((a) => { caixa.replaceWith(a); caixa = a; });
  const live = estadoLive(atual);
  const comVideo = live !== null && live !== 'antes';
  const pagina = h('div', { class: 'culto-pagina' });
  const selo = h('span', null, live && seloLive(atual, live));
  trocar(pagina,
    comVideo && blocoAoVivo(atual, pagina, () => caixa),
    h('article', { class: 'cartao mensagem-atual' },
      !comVideo && capa(atual, 'culto-capa culto-capa-grande'),
      selo,
      h('p', { class: 'rotulo' }, `${atual.culto} · ${dataBR(atual.data_culto)}`),
      h('h2', { class: 'frase-grande' }, atual.titulo),
      (atual.texto_base || atual.serie) && h('p', { class: 'pequeno' }, atual.serie && `${atual.serie}${atual.texto_base ? ' · ' : ''}`,
        ...(atual.texto_base ? textoComReferencias(atual.texto_base) : [])),
      live === 'antes' && h('p', { class: 'ajuda' }, `Transmissão ao vivo no YouTube: ${diaDaSemana(atual.data_culto)}, ${dataBR(atual.data_culto)}, às ${horaLive(atual)}. Você recebe um aviso 30 minutos antes.`),
      botaoEsboco(atual) || h('p', { class: 'ajuda' }, 'O esboço desta mensagem ainda não foi anexado.'),
    ),
    lugarAnotacao,
    anteriores.length > 0 && h('h2', { class: 'titulo-secao' }, 'Mensagens anteriores'),
    anteriores.length > 0 && h('ul', { class: 'lista-simples cartao' }, anteriores.map((m) => h('li', null,
      h('span', null, h('strong', null, m.titulo), h('small', { class: 'pequeno' }, [dataBR(m.data_culto), m.texto_base].filter(Boolean).join(' · '))),
      idYoutube(m.live_url) && h('a', { href: `https://www.youtube.com/watch?v=${idYoutube(m.live_url)}`, target: '_blank', rel: 'noopener', class: 'botao-link' }, 'Vídeo'),
      m.esboco_url && h('a', { href: m.esboco_url, target: '_blank', rel: 'noopener', class: 'botao-link' }, 'Esboço')))),
  );
  trocar(alvo, pagina);
  // O selo muda sozinho (em breve → ao vivo) enquanto a página está aberta; chegando a hora, a página monta o vídeo
  if (live === 'antes' || live === 'em_breve' || live === 'ao_vivo') {
    const relogio = setInterval(() => {
      if (!pagina.isConnected) return clearInterval(relogio);
      const novo = estadoLive(atual);
      if (novo === live) return;
      clearInterval(relogio);
      if ((live === 'antes') !== (novo === 'antes')) return void telaCulto(alvo);
      trocar(selo, novo && seloLive(atual, novo));
    }, 30_000);
  }
}

// ---------------------------------------------------------------------
// Publicação (pastores e ADM)
// ---------------------------------------------------------------------
const paraCampoDataHora = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const padraoPublicar = (domingo: string) => `${somarDias(domingo, -1)}T18:00`;
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function situacaoPush(m: Ministracao) {
  const s = m.push_status;
  if (s === 'enviada') return `Notificação enviada (${m.push_enviados ?? 0} aparelho${m.push_enviados === 1 ? '' : 's'})`;
  if (s === 'agendada' || s === 'enviando') return `Notificação agendada para ${quando(m.publicar_em)}`;
  if (s === 'cancelada') return 'Notificação cancelada';
  return 'Sem notificação';
}

export async function telaGestaoMinistracoes(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.rpc('ministracoes_gestao');
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const lista = (data ?? []) as Ministracao[];
  let editando: Ministracao | null = null;

  // Os domingos de sempre e os outros cultos da agenda (Virada, Mulheres…)
  const domingos = Array.from({ length: 6 }, (_, i) => somarDias(proximoDomingo(), 7 * (i - 1)));
  const agenda = await cultosDaAgenda(domingos[0], domingos[domingos.length - 1]);
  const datas = [...new Set([...domingos, ...agenda.keys()])].sort();
  const rotuloCulto = (d: string) => {
    const nome = lista.find((m) => m.data_culto === d)?.culto ?? agenda.get(d)?.titulo ?? tipoCulto(d);
    return `${dataBR(d)} · ${nome}${ehDomingo(d) ? '' : ` (${diaDaSemana(d)})`}`;
  };
  const dataCulto = h('select', null, datas.map((d) => h('option', { value: d }, rotuloCulto(d))));
  const titulo = h('input', { type: 'text', required: true, placeholder: 'Título da mensagem' });
  const texto = h('input', { type: 'text', placeholder: 'Ex.: Atos 2:1–21' });
  const serie = h('input', { type: 'text', placeholder: 'Se fizer parte de uma série' });
  const capaUrl = h('input', { type: 'url', pattern: 'https://.*', placeholder: 'Link da capa 16:9 no Drive' });
  const esboco = h('input', { type: 'url', pattern: 'https://.*', placeholder: 'Link do esboço (PDF) no Drive' });
  const publicar = h('input', { type: 'datetime-local', required: true });
  const liveUrl = h('input', { type: 'url', pattern: 'https://.*', placeholder: 'Link da transmissão no YouTube' });
  const liveInicio = h('input', { type: 'datetime-local' });
  const previa = h('div', { class: 'previa-capa' });
  const botao = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Agendar');
  const atualizarPrevia = () => {
    const src = imagemDoLink(capaUrl.value.trim() || null);
    trocar(previa, src && h('img', { src, alt: 'Prévia da capa', referrerpolicy: 'no-referrer', onerror: () => trocar(previa, h('p', { class: 'pequeno erro' }, 'Não consegui abrir a imagem. O arquivo está compartilhado com "qualquer pessoa com o link"?')) }));
  };
  capaUrl.addEventListener('change', atualizarPrevia);
  const preencher = () => {
    editando = lista.find((m) => m.data_culto === dataCulto.value) ?? null;
    titulo.value = editando?.titulo ?? '';
    texto.value = editando?.texto_base ?? '';
    serie.value = editando?.serie ?? '';
    capaUrl.value = editando?.capa_url ?? '';
    esboco.value = editando?.esboco_url ?? '';
    publicar.value = editando ? paraCampoDataHora(editando.publicar_em) : padraoPublicar(dataCulto.value);
    liveUrl.value = editando?.live_url ?? '';
    liveInicio.value = editando ? paraCampoDataHora(editando.live_inicio) : agenda.has(dataCulto.value) ? paraCampoDataHora(agenda.get(dataCulto.value)!.inicio) : `${dataCulto.value}T09:30`;
    botao.textContent = editando ? 'Salvar alterações' : 'Agendar';
    atualizarPrevia();
  };
  dataCulto.value = datas.find((d) => d >= hojeISO()) ?? proximoDomingo();
  dataCulto.addEventListener('change', preencher);
  preencher();

  const salvar = async (e: Event) => {
    e.preventDefault();
    const quandoPublicar = new Date(publicar.value);
    const link = liveUrl.value.trim() || null;
    if (link && !idYoutube(link)) return avisar('Não reconheci o link do YouTube. Copie o endereço do vídeo ou da live (ex.: youtube.com/live/… ou youtu.be/…).', 'erro');
    const dados = {
      live_url: link, live_inicio: liveInicio.value ? new Date(liveInicio.value).toISOString() : null,
      data_culto: dataCulto.value, titulo: titulo.value.trim(), texto_base: texto.value.trim() || null, serie: serie.value.trim() || null,
      capa_url: capaUrl.value.trim() || null, esboco_url: esboco.value.trim() || null, publicar_em: quandoPublicar.toISOString(),
    };
    const r = editando
      ? await supabase.from('ministracoes').update(dados).eq('id', editando.id)
      : await supabase.from('ministracoes').insert(dados);
    if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
    avisar(quandoPublicar <= new Date() ? 'Publicado! A notificação sai em até 1 minuto.' : `Agendado para ${quando(quandoPublicar.toISOString())}.`);
    await telaGestaoMinistracoes(alvo);
  };

  trocar(alvo,
    h('p', { class: 'ajuda' }, 'A mensagem aparece no app e todos que ativaram as notificações recebem um aviso no horário escolhido (padrão: a véspera do culto, 18h). O nome e o horário do culto vêm da agenda. Os arquivos do Drive precisam estar compartilhados com "qualquer pessoa com o link".'),
    h('form', { class: 'cartao', onsubmit: salvar },
      h('label', { class: 'campo' }, 'Culto', dataCulto),
      h('label', { class: 'campo' }, 'Título da mensagem', titulo),
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Texto-base', texto), h('label', { class: 'campo' }, 'Série', serie)),
      h('label', { class: 'campo' }, 'Capa 16:9', capaUrl),
      previa,
      h('label', { class: 'campo' }, 'Esboço da membresia (PDF)', esboco),
      h('label', { class: 'campo' }, 'Publicar e notificar em', publicar),
      h('h3', null, 'Ao vivo no YouTube'),
      h('p', { class: 'ajuda' }, 'Com o link, o app mostra o vídeo na página da mensagem e avisa todos 30 minutos antes e na hora: "Estamos ao vivo!". Sem link, não sai aviso.'),
      h('div', { class: 'grade-2' },
        h('label', { class: 'campo' }, 'Link da live', liveUrl),
        h('label', { class: 'campo' }, 'Início da transmissão', liveInicio)),
      h('div', { class: 'linha linha-botoes' },
        botao,
        h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
          if (!editando || !confirm('Apagar esta mensagem do app? A notificação agendada é cancelada.')) return;
          const r = await supabase.from('ministracoes').delete().eq('id', editando.id);
          if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
          avisar('Mensagem apagada.');
          await telaGestaoMinistracoes(alvo);
        } }, 'Apagar')),
    ),
    lista.length > 0 && h('h2', { class: 'titulo-secao' }, 'Publicadas e agendadas'),
    lista.length > 0 && h('ul', { class: 'lista-simples cartao' }, lista.map((m) => h('li', null,
      h('span', null, h('strong', null, m.titulo),
        h('small', { class: 'pequeno' }, [dataBR(m.data_culto), situacaoPush(m),
          m.live_url && (m.live_avisos ? `ao vivo às ${horaLive(m)} (avisos ok)` : `ao vivo às ${horaLive(m)}`)].filter(Boolean).join(' · '))),
      h('button', { class: 'botao-link', type: 'button', onclick: () => {
        if (![...dataCulto.options].some((o) => o.value === m.data_culto)) dataCulto.append(h('option', { value: m.data_culto }, rotuloCulto(m.data_culto)));
        dataCulto.value = m.data_culto;
        preencher();
        titulo.focus();
      } }, 'Editar')))),
  );
}
