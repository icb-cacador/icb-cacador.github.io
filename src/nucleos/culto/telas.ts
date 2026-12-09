// Ministração do culto de domingo: card no Início, página da mensagem e publicação (pastores/ADM).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { dataBR } from '../pessoas/dados';
import { caixaAnotacaoMinistracao } from '../devocional/devocional';
import { textoComReferencias } from '../biblia/links';

export interface Ministracao {
  id: string; data_culto: string; titulo: string; texto_base: string | null; serie: string | null;
  capa_url: string | null; esboco_url: string | null; publicar_em: string;
  push_status?: 'agendada' | 'enviando' | 'enviada' | 'cancelada' | null; push_enviados?: number | null;
}

const CAMPOS = 'id, data_culto, titulo, texto_base, serie, capa_url, esboco_url, publicar_em';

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
const tipoCulto = (data: string) => (Number(data.slice(8, 10)) <= 7 ? 'Culto de Santa Ceia' : 'Culto de Celebração');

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

/** Card do Início: a mensagem do domingo (da publicação até o domingo seguinte). */
export async function cartaoCultoInicio(): Promise<HTMLElement | null> {
  const { data } = await supabase.from('ministracoes').select(CAMPOS)
    .gte('data_culto', somarDias(hojeISO(), -6)).lte('publicar_em', new Date().toISOString())
    .order('data_culto', { ascending: false }).limit(1);
  const m = (data?.[0] ?? null) as Ministracao | null;
  if (!m) return null;
  const ehHoje = m.data_culto === hojeISO();
  const passou = m.data_culto < hojeISO();
  return h('a', { class: 'cartao cartao-vidro cartao-culto cartao-mensagem', href: '#/culto' },
    capa(m),
    h('div', { class: 'cartao-mensagem-texto' },
      h('p', { class: 'rotulo' }, passou ? 'Última mensagem' : `${tipoCulto(m.data_culto)} · ${ehHoje ? 'hoje' : 'domingo'}, 09:30h`),
      h('strong', { class: 'culto-titulo' }, m.titulo),
      m.texto_base && h('span', { class: 'pequeno' }, m.texto_base),
      h('span', { class: 'link-seta' }, m.esboco_url ? 'Ver o esboço →' : 'Ver a mensagem →')),
  );
}

/** Página "Mensagem de domingo": a mais recente e as anteriores. */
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
  const anotacao = h('div');
  void caixaAnotacaoMinistracao(atual.id).then((a) => anotacao.replaceWith(a));
  trocar(alvo,
    h('article', { class: 'cartao mensagem-atual' },
      capa(atual, 'culto-capa culto-capa-grande'),
      h('p', { class: 'rotulo' }, `${tipoCulto(atual.data_culto)} · ${dataBR(atual.data_culto)}`),
      h('h2', { class: 'frase-grande' }, atual.titulo),
      (atual.texto_base || atual.serie) && h('p', { class: 'pequeno' }, atual.serie && `${atual.serie}${atual.texto_base ? ' · ' : ''}`,
        ...(atual.texto_base ? textoComReferencias(atual.texto_base) : [])),
      botaoEsboco(atual) || h('p', { class: 'ajuda' }, 'O esboço desta mensagem ainda não foi anexado.'),
    ),
    anotacao,
    anteriores.length > 0 && h('h2', { class: 'titulo-secao' }, 'Mensagens anteriores'),
    anteriores.length > 0 && h('ul', { class: 'lista-simples cartao' }, anteriores.map((m) => h('li', null,
      h('span', null, h('strong', null, m.titulo), h('small', { class: 'pequeno' }, [dataBR(m.data_culto), m.texto_base].filter(Boolean).join(' · '))),
      m.esboco_url && h('a', { href: m.esboco_url, target: '_blank', rel: 'noopener', class: 'botao-link' }, 'Esboço')))),
  );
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

  const domingos = Array.from({ length: 6 }, (_, i) => somarDias(proximoDomingo(), 7 * (i - 1)));
  const dataCulto = h('select', null, domingos.map((d) => h('option', { value: d }, `${dataBR(d)} · ${tipoCulto(d)}`)));
  const titulo = h('input', { type: 'text', required: true, placeholder: 'Título da mensagem' });
  const texto = h('input', { type: 'text', placeholder: 'Ex.: Atos 2:1–21' });
  const serie = h('input', { type: 'text', placeholder: 'Se fizer parte de uma série' });
  const capaUrl = h('input', { type: 'url', pattern: 'https://.*', placeholder: 'Link da capa 16:9 no Drive' });
  const esboco = h('input', { type: 'url', pattern: 'https://.*', placeholder: 'Link do esboço (PDF) no Drive' });
  const publicar = h('input', { type: 'datetime-local', required: true });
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
    botao.textContent = editando ? 'Salvar alterações' : 'Agendar';
    atualizarPrevia();
  };
  dataCulto.value = proximoDomingo();
  dataCulto.addEventListener('change', preencher);
  preencher();

  const salvar = async (e: Event) => {
    e.preventDefault();
    const quandoPublicar = new Date(publicar.value);
    const dados = {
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
    h('p', { class: 'ajuda' }, 'A mensagem aparece no app e todos que ativaram as notificações recebem um aviso no horário escolhido (padrão: sábado, 18:00). Os arquivos do Drive precisam estar compartilhados com "qualquer pessoa com o link".'),
    h('form', { class: 'cartao', onsubmit: salvar },
      h('label', { class: 'campo' }, 'Culto', dataCulto),
      h('label', { class: 'campo' }, 'Título da mensagem', titulo),
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Texto-base', texto), h('label', { class: 'campo' }, 'Série', serie)),
      h('label', { class: 'campo' }, 'Capa 16:9', capaUrl),
      previa,
      h('label', { class: 'campo' }, 'Esboço da membresia (PDF)', esboco),
      h('label', { class: 'campo' }, 'Publicar e notificar em', publicar),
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
        h('small', { class: 'pequeno' }, `${dataBR(m.data_culto)} · ${situacaoPush(m)}`)),
      h('button', { class: 'botao-link', type: 'button', onclick: () => {
        if (!domingos.includes(m.data_culto)) dataCulto.append(h('option', { value: m.data_culto }, `${dataBR(m.data_culto)} · ${tipoCulto(m.data_culto)}`));
        dataCulto.value = m.data_culto;
        preencher();
        titulo.focus();
      } }, 'Editar')))),
  );
}
