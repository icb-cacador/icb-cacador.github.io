// Devocional diário, plano de leitura da igreja e "Minhas anotações" (reflexões e anotações das mensagens).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { ativarPush, situacaoPush } from '../base/push';
import { pode } from '../base/sessao';
import { supabase } from '../base/supabase';
import { hojeLocal } from '../agenda/agenda';
import { dataBR } from '../pessoas/dados';
import { MODELOS_PLANO, gerarPlano, lerLeituras, lerReferencia } from '../biblia/biblia';
import { link, paragrafos, seletorVersao, versaoPreferida } from '../biblia/links';

interface Devocional {
  id: string; data: string; titulo: string; versiculo_ref: string | null; versiculo_texto: string | null; versao: 'NVI' | 'NAA';
  texto: string; pergunta: string | null; oracao: string | null; autor: string | null; meu?: boolean; reflexoes?: number;
}
interface DoDia {
  data: string; devocional: Devocional | null; reflexao: { texto: string; compartilhada: boolean; post_id: string | null } | null;
  pode_compartilhar: boolean; anterior: string | null; proximo: string | null; escreve: boolean;
}
interface LeituraHoje {
  plano: { id: string; nome: string; descricao: string | null; inicio: string }; dia: number | null; total: number; feitos: number;
  sequencia: number; leitura: string | null; li: boolean; atrasadas: number; leituras: number; livre: boolean;
  participa: boolean; participantes: number; lembrete: boolean;
}
interface Plano { plano: LeituraHoje['plano']; dia: number | null; dias: { dia: number; leitura: string; li: boolean; livre: boolean }[] }

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const diaLongo = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const somarDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

/** "Mt 4-5; Mc 1" → links para cada trecho */
const leituraEmLinks = (leitura: string) => h('span', { class: 'leitura-links' }, lerLeituras(leitura).flatMap((x, i) => [i ? ' · ' : '',
  x.ref ? h('a', { class: 'ref-biblia', href: link(x.ref), target: '_blank', rel: 'noopener' }, x.texto) : x.texto]));
/** As leituras do dia, uma por linha, com o nome do livro por extenso */
const leituraEmLista = (leitura: string) => h('ul', { class: 'leitura-trechos' }, lerLeituras(leitura).map((x) => h('li', null,
  x.ref ? h('a', { href: link(x.ref), target: '_blank', rel: 'noopener' }, icone('livro', 20), h('span', null, x.nome), icone('seta', 18)) : x.nome)));
const nomeMes = (iso: string) => {
  const t = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Guarda o texto sozinho, um pouco depois que a pessoa para de digitar */
function salvarSozinho(caixa: HTMLTextAreaElement, situacao: HTMLElement, salvar: (t: string) => Promise<unknown>) {
  let espera: number | undefined;
  let ultimo = caixa.value;
  const agora = async () => {
    window.clearTimeout(espera);
    if (caixa.value === ultimo) return;
    const texto = caixa.value;
    situacao.textContent = 'Salvando…';
    try {
      await salvar(texto);
      ultimo = texto;
      situacao.textContent = texto.trim() ? 'Salvo ✓' : '';
    } catch (e) {
      situacao.textContent = '';
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  caixa.addEventListener('input', () => { situacao.textContent = ''; window.clearTimeout(espera); espera = window.setTimeout(agora, 1200); });
  caixa.addEventListener('blur', () => void agora());
  window.addEventListener('hashchange', () => void agora(), { once: true });
}

// =====================================================================
// Cards: Início e Crescer
// =====================================================================
export async function cartaoDevocionalInicio(): Promise<HTMLElement | null> {
  const [d, l] = await Promise.all([
    rpc<DoDia>('devocional_do_dia').catch(() => null),
    rpc<LeituraHoje | null>('leitura_hoje').catch(() => null),
  ]);
  const dev = d?.devocional;
  const temLeitura = l && l.dia != null && l.leitura && !(l.livre && !l.atrasadas);
  const vaiComecar = l && l.dia == null;
  if (!dev && !temLeitura && !vaiComecar) return null;
  const botaoLi = temLeitura && (l.livre
    ? h('a', { class: 'chip chip-li', href: '#/leitura' }, 'Colocar em dia')
    : h('button', {
    class: `chip chip-li${l.li ? ' ativo' : ''}`, type: 'button', 'aria-pressed': l.li,
    onclick: async (ev: Event) => {
      const b = ev.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try {
        await rpc('marcar_leitura', { p_dia: l.dia, p_sim: !l.li });
        l.li = !l.li;
        b.classList.toggle('ativo', l.li);
        b.setAttribute('aria-pressed', String(l.li));
        b.textContent = l.li ? '✓ Li hoje' : 'Li hoje';
        if (l.li) avisar('Leitura de hoje marcada!');
      } catch (e) {
        avisar(mensagemDeErro(e), 'erro');
      }
      b.disabled = false;
    } }, l.li ? '✓ Li hoje' : 'Li hoje'));
  return h('section', { class: 'cartao cartao-vidro cartao-devocional' },
    dev && h('a', { class: 'devocional-resumo', href: '#/devocional' },
      h('p', { class: 'rotulo' }, 'Devocional de hoje'),
      h('strong', { class: 'culto-titulo' }, dev.titulo),
      dev.versiculo_texto && h('span', { class: 'devocional-verso' }, `“${dev.versiculo_texto}”`, dev.versiculo_ref && h('small', null, ` ${dev.versiculo_ref}`)),
      h('span', { class: 'link-seta' }, d!.reflexao ? 'Ver a sua reflexão →' : 'Ler e refletir →')),
    vaiComecar && h('div', { class: 'leitura-hoje' },
      h('span', null, h('small', { class: 'rotulo' }, `Começa em ${dataBR(l.plano.inicio)}`), h('span', { class: 'leitura-links' }, l.plano.nome)),
      h('a', { class: 'chip chip-li', href: '#/leitura' }, l.participa ? '✓ Participando' : 'Participar')),
    temLeitura && h('div', { class: 'leitura-hoje' },
      h('span', null, h('small', { class: 'rotulo' }, `Leitura de hoje · dia ${l.dia}`),
        l.livre ? h('span', { class: 'leitura-links' }, `Dia livre · ${l.atrasadas} para colocar em dia`) : leituraEmLinks(l.leitura!)),
      botaoLi));
}

export function cartoesCrescer() {
  return [
    h('a', { class: 'cartao cartao-link', href: '#/devocional' },
      icone('biblia', 28),
      h('div', null, h('strong', null, 'Devocional'), h('p', { class: 'pequeno' }, 'A palavra de hoje, uma pergunta para refletir e a sua resposta.')),
      icone('seta', 20)),
    h('a', { class: 'cartao cartao-link', href: '#/leitura' },
      icone('livro', 28),
      h('div', null, h('strong', null, 'Plano de leitura'), h('p', { class: 'pequeno' }, 'A leitura bíblica de cada dia, junto com a igreja.')),
      icone('seta', 20)),
    h('a', { class: 'cartao cartao-link', href: '#/culto' },
      icone('sino', 28),
      h('div', null, h('strong', null, 'Mensagens de domingo'), h('p', { class: 'pequeno' }, 'O esboço da mensagem, o culto ao vivo e as mensagens anteriores.')),
      icone('seta', 20)),
    h('a', { class: 'cartao cartao-link', href: '#/anotacoes' },
      icone('lapis', 28),
      h('div', null, h('strong', null, 'Minhas anotações'), h('p', { class: 'pequeno' }, 'Suas reflexões e anotações das mensagens. Só você vê.')),
      icone('seta', 20)),
  ];
}

// =====================================================================
// Devocional do dia
// =====================================================================
export async function telaDevocional(alvo: HTMLElement, params: Record<string, string> = {}): Promise<void> {
  carregando(alvo);
  let d: DoDia;
  try {
    d = await rpc<DoDia>('devocional_do_dia', { p_data: params.data ?? null });
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaDevocional(alvo, params);
  const hoje = hojeLocal();
  const nav = h('nav', { class: 'devocional-nav', 'aria-label': 'Outros dias' },
    d.anterior ? h('a', { href: `#/devocional/${d.anterior}` }, `← ${dataBR(d.anterior).slice(0, 5)}`) : h('span'),
    d.data !== hoje ? h('a', { href: '#/devocional' }, 'Hoje') : h('span'),
    d.proximo ? h('a', { href: `#/devocional/${d.proximo}` }, `${dataBR(d.proximo).slice(0, 5)} →`) : h('span'));
  const outros = h('div');
  const escrever = d.escreve && h('a', { class: 'botao-link', href: '#/gestao/devocional' }, 'Escrever devocionais →');

  if (!d.devocional) {
    trocar(alvo, h('section', { class: 'cartao' },
      h('p', { class: 'rotulo' }, diaLongo(d.data)),
      h('h2', null, d.data === hoje ? 'O devocional de hoje ainda não saiu' : 'Não há devocional neste dia'),
      h('p', { class: 'pequeno' }, 'Enquanto isso, que tal a leitura do plano da igreja?'),
      h('a', { class: 'botao botao-secundario', href: '#/leitura' }, 'Ver o plano de leitura'), escrever),
      nav, outros);
    void listaAnteriores(outros);
    return;
  }
  const v = d.devocional;
  const ref = v.versiculo_ref ? lerReferencia(v.versiculo_ref) : null;
  const versiculo = (v.versiculo_texto || v.versiculo_ref) && h('blockquote', { class: 'versiculo' },
    v.versiculo_texto && h('p', null, `“${v.versiculo_texto}”`),
    v.versiculo_ref && h('cite', null, ref
      ? h('a', { class: 'ref-biblia', href: link(ref, v.versao), target: '_blank', rel: 'noopener' }, `${v.versiculo_ref} (${v.versao})`)
      : `${v.versiculo_ref} (${v.versao})`),
    ref && h('a', { class: 'pequeno', href: link(ref, versaoPreferida()), target: '_blank', rel: 'noopener' }, 'Ler o capítulo inteiro →'));

  // Reflexão pessoal
  const caixa = h('textarea', { rows: 4, maxlength: 4000, placeholder: 'Escreva aqui o que Deus falou com você. Só você vê.' },
    d.reflexao?.texto ?? '') as HTMLTextAreaElement;
  const situacao = h('small', { class: 'pequeno situacao-salvo' }, d.reflexao ? 'Salvo ✓' : '');
  salvarSozinho(caixa, situacao, (t) => rpc('salvar_reflexao', { p_devocional: v.id, p_texto: t }));
  const compartilhar = d.reflexao?.compartilhada
    ? h('p', { class: 'pequeno' }, '✓ Compartilhada no mural do seu GC. ', d.reflexao.post_id && h('a', { href: `#/mural/${d.reflexao.post_id}` }, 'Ver o post'))
    : d.pode_compartilhar && h('button', { class: 'botao botao-secundario', type: 'button', onclick: async (ev: Event) => {
        if (!caixa.value.trim()) return avisar('Escreva a sua reflexão antes de compartilhar.', 'erro');
        if (!confirm('Mandar uma cópia da sua reflexão para o mural do seu Grupo da Casa? O GC vai ver o que você escreveu.')) return;
        const b = ev.currentTarget as HTMLButtonElement;
        b.disabled = true;
        try {
          await rpc('salvar_reflexao', { p_devocional: v.id, p_texto: caixa.value });
          await rpc('compartilhar_reflexao', { p_devocional: v.id });
          avisar('Compartilhada no mural do seu GC.');
          await recarregar();
        } catch (e) {
          b.disabled = false;
          avisar(mensagemDeErro(e), 'erro');
        }
      } }, icone('mensagem', 18), 'Compartilhar no meu GC');

  trocar(alvo,
    h('article', { class: 'cartao devocional' },
      h('p', { class: 'rotulo' }, d.data === hoje ? `Hoje · ${diaLongo(d.data)}` : diaLongo(d.data)),
      h('h2', { class: 'frase-grande' }, v.titulo),
      versiculo,
      h('div', { class: 'devocional-texto' }, paragrafos(v.texto)),
      v.oracao && h('div', { class: 'devocional-oracao' }, h('p', { class: 'rotulo' }, 'Oração'), paragrafos(v.oracao)),
      v.autor && h('p', { class: 'pequeno devocional-autor' }, `— ${v.autor}`),
      seletorVersao(() => void recarregar())),
    h('section', { class: 'cartao reflexao' },
      h('h2', null, 'Minha reflexão'),
      v.pergunta && h('p', { class: 'devocional-pergunta' }, v.pergunta),
      caixa, situacao, compartilhar),
    nav, escrever, outros);
  void listaAnteriores(outros);
}

async function listaAnteriores(alvo: HTMLElement) {
  const lista = await rpc<{ id: string; data: string; titulo: string; versiculo_ref: string | null; refleti: boolean }[]>('devocionais_lista').catch(() => []);
  if (lista.length < 2) return;
  trocar(alvo, h('details', { class: 'cartao devocionais-anteriores' },
    h('summary', null, 'Devocionais anteriores'),
    h('ul', { class: 'lista-simples' }, lista.map((x) => h('li', null,
      h('a', { class: 'link-bloco', href: `#/devocional/${x.data}` }, h('strong', null, x.titulo),
        h('small', null, [dataBR(x.data), x.versiculo_ref, x.refleti && '✓ refleti'].filter(Boolean).join(' · '))))))));
}

// =====================================================================
// Plano de leitura
// =====================================================================
/** Participar do plano: quem participa recebe a leitura do dia às 6h. */
async function secaoParticipar(l: LeituraHoje, recarregar: () => unknown) {
  const acao = (fn: () => Promise<unknown>, ok?: string) => async (ev: Event) => {
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    try {
      await fn();
      if (ok) avisar(ok);
      await recarregar();
    } catch (e) {
      b.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  const quantos = l.participantes > 1 && `${l.participantes} pessoas participam.`;
  if (!l.participa) {
    return h('section', { class: 'cartao cartao-borda' },
      h('h2', null, 'Participe do plano'),
      h('p', null, 'Receba todo dia, às 6h, um aviso com a leitura do dia. ', quantos),
      h('button', { class: 'botao botao-primario', type: 'button',
        onclick: acao(() => rpc('participar_plano_leitura', { p_sim: true }), 'Pronto! Você está participando do plano.') }, 'Quero participar'));
  }
  const push = await situacaoPush().catch(() => 'indisponivel' as const);
  return h('section', { class: 'cartao' },
    h('h2', null, '✓ Você participa do plano'),
    h('p', { class: 'pequeno' }, quantos),
    !l.lembrete
      ? h('p', null, 'O lembrete diário está desligado nas suas preferências. ', h('a', { href: '#/configuracoes' }, 'Mudar'))
      : push === 'ativo'
        ? h('p', null, 'O lembrete chega às 6h, se você ainda não marcou a leitura. ', h('a', { href: '#/configuracoes' }, 'Preferências'))
        : [h('p', null, push === 'bloqueado' ? 'As notificações deste aparelho estão bloqueadas. Libere nas configurações do navegador para receber o lembrete.'
            : push === 'indisponivel' ? 'Este navegador não recebe notificações. Abra o app no celular para receber o lembrete.'
              : 'Falta um passo: ligue as notificações neste aparelho para receber o lembrete das 6h.'),
          push === 'inativo' && h('button', { class: 'botao botao-primario', type: 'button', onclick: acao(ativarPush) }, 'Ativar notificações'),
          push === 'instalar-iphone' && h('a', { class: 'botao botao-primario', href: '#/instalar' }, 'Como instalar no iPhone')],
    h('button', { class: 'botao-link', type: 'button', onclick: (ev: Event) => {
      if (confirm('Sair do plano? O lembrete para de chegar. O que você já leu continua marcado.')) {
        void acao(() => rpc('participar_plano_leitura', { p_sim: false }), 'Você saiu do plano.')(ev);
      }
    } }, 'Sair do plano'));
}

export async function telaLeitura(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let pl: Plano | null;
  let hoje: LeituraHoje | null;
  try {
    [pl, hoje] = await Promise.all([rpc<Plano | null>('plano_leitura'), rpc<LeituraHoje | null>('leitura_hoje')]);
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const gere = pode('leitura', 'gerir');
  const recarregar = () => telaLeitura(alvo);
  if (!pl || !hoje) {
    return trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Plano de leitura'),
      h('p', null, 'A igreja ainda não tem um plano de leitura ativo.'),
      gere && h('a', { class: 'botao botao-primario', href: '#/gestao/leitura' }, 'Cadastrar o plano')));
  }
  const marcar = async (dia: number, sim: boolean, b?: HTMLButtonElement) => {
    if (b) b.disabled = true;
    try {
      await rpc('marcar_leitura', { p_dia: dia, p_sim: sim });
      await recarregar();
    } catch (e) {
      if (b) b.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  const pct = hoje.leituras ? Math.round((hoje.feitos / hoje.leituras) * 100) : 0;
  const passados = pl.dias.filter((x) => pl!.dia != null && x.dia <= pl!.dia!);
  const atrasados = passados.filter((x) => !x.li && !x.livre && x.dia !== pl!.dia);

  const meses: { nome: string; dias: Plano['dias'] }[] = [];
  for (const x of pl.dias) {
    const nome = nomeMes(somarDias(pl.plano.inicio, x.dia - 1));
    if (meses.at(-1)?.nome === nome) meses.at(-1)!.dias.push(x); else meses.push({ nome, dias: [x] });
  }
  const mesAtual = pl.dia == null ? meses[0]?.nome : nomeMes(hojeLocal());

  const linhaDia = (x: Plano['dias'][number], podeMarcar: boolean) => h('li', { class: x.li || x.livre ? 'lido' : '' },
    h('span', { class: 'leitura-dia' }, `Dia ${x.dia}`, h('small', null, dataBR(somarDias(pl!.plano.inicio, x.dia - 1)).slice(0, 5))),
    h('span', { class: 'leitura-texto' }, x.livre ? 'Dia livre' : leituraEmLinks(x.leitura)),
    podeMarcar && !x.livre && h('button', { class: `chip${x.li ? ' ativo' : ''}`, type: 'button', 'aria-pressed': x.li, 'aria-label': `Marcar o dia ${x.dia} como lido`,
      onclick: (ev: Event) => void marcar(x.dia, !x.li, ev.currentTarget as HTMLButtonElement) }, x.li ? '✓' : 'Li'));

  const participar = hoje.dia == null || hoje.dia <= hoje.total ? await secaoParticipar(hoje, recarregar) : null;
  trocar(alvo,
    h('section', { class: 'cartao cartao-leitura' },
      h('p', { class: 'rotulo' }, pl.plano.nome),
      pl.plano.descricao && h('p', { class: 'pequeno' }, pl.plano.descricao),
      hoje.dia == null
        ? [h('h2', { class: 'frase-grande' }, `Começa em ${dataBR(pl.plano.inicio)}`),
           h('p', { class: 'pequeno' }, 'As leituras do primeiro dia:'), leituraEmLista(pl.dias[0]?.leitura ?? '')]
        : hoje.dia > hoje.total
          ? h('p', null, 'O plano terminou. Que bênção ter caminhado junto!')
          : hoje.livre
            ? [h('h2', { class: 'frase-grande' }, 'Hoje é dia livre'),
               h('p', { class: 'pequeno' }, hoje.atrasadas ? `Dia ${hoje.dia} de ${hoje.total}. Aproveite para colocar em dia as leituras abaixo.` : `Dia ${hoje.dia} de ${hoje.total}. Você está em dia. Que tal reler o capítulo de que mais gostou?`)]
            : [h('h2', { class: 'frase-grande' }, `Dia ${hoje.dia} de ${hoje.total}`),
             leituraEmLista(hoje.leitura ?? ''),
             h('button', { class: `botao ${hoje.li ? 'botao-secundario' : 'botao-primario'}`, type: 'button',
               onclick: (ev: Event) => void marcar(hoje!.dia!, !hoje!.li, ev.currentTarget as HTMLButtonElement) }, hoje.li ? '✓ Li hoje (desfazer)' : 'Li hoje')],
      h('div', { class: 'leitura-numeros' },
        h('div', null, h('strong', null, String(hoje.sequencia)), h('small', null, hoje.sequencia === 1 ? 'dia seguido' : 'dias seguidos')),
        h('div', null, h('strong', null, `${pct}%`), h('small', null, `${hoje.feitos} de ${hoje.leituras} leituras`)),
        h('div', null, h('strong', null, String(hoje.atrasadas)), h('small', null, 'para colocar em dia'))),
      h('div', { class: 'barra-progresso', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { style: `width:${pct}%` })),
      seletorVersao(() => void recarregar())),
    participar,
    atrasados.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Para colocar em dia'),
      h('ul', { class: 'lista-leitura' }, atrasados.slice(-14).reverse().map((x) => linhaDia(x, true))),
      atrasados.length > 14 && h('p', { class: 'pequeno' }, `E mais ${atrasados.length - 14} dia(s) antes disso, em "O plano inteiro".`)),
    h('details', { class: 'cartao' },
      h('summary', null, 'O plano inteiro'),
      meses.map((m) => h('details', { class: 'leitura-mes', open: m.nome === mesAtual },
        h('summary', null, m.nome, h('small', null, `${m.dias.filter((x) => x.li).length} de ${m.dias.filter((x) => !x.livre).length}`)),
        h('ul', { class: 'lista-leitura' }, m.dias.map((x) => linhaDia(x, pl!.dia != null && x.dia <= pl!.dia)))))),
    gere && h('a', { class: 'botao-link', href: '#/gestao/leitura' }, 'Editar o plano da igreja →'));
}

// =====================================================================
// Minhas anotações
// =====================================================================
export async function telaAnotacoes(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let a: { mensagens: { id: string; data: string; titulo: string; texto_base: string | null; texto: string }[];
           reflexoes: { id: string; data: string; titulo: string; versiculo_ref: string | null; texto: string; compartilhada: boolean }[] };
  try {
    a = await rpc('minhas_anotacoes');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const busca = h('input', { type: 'search', placeholder: 'Buscar nas anotações', 'aria-label': 'Buscar nas anotações' }) as HTMLInputElement;
  const corpo = h('div');
  const desenhar = () => {
    const f = busca.value.trim().toLowerCase();
    const bate = (...t: (string | null)[]) => !f || t.some((x) => x?.toLowerCase().includes(f));
    const msgs = a.mensagens.filter((m) => bate(m.titulo, m.texto, m.texto_base));
    const refl = a.reflexoes.filter((r) => bate(r.titulo, r.texto, r.versiculo_ref));
    trocar(corpo,
      h('section', { class: 'cartao' },
        h('h2', null, 'Mensagens de domingo'),
        msgs.length ? h('ul', { class: 'lista-anotacoes' }, msgs.map((m) => h('li', null,
          h('details', null, h('summary', null, h('strong', null, m.titulo), h('small', { class: 'pequeno' }, [dataBR(m.data), m.texto_base].filter(Boolean).join(' · '))),
            h('div', { class: 'anotacao-texto' }, paragrafos(m.texto)), h('a', { class: 'pequeno', href: '#/culto' }, 'Abrir a mensagem →')))))
          : h('p', { class: 'pequeno' }, f ? 'Nada encontrado.' : 'Durante o culto, abra a mensagem de domingo no app e anote o que Deus falar com você.')),
      h('section', { class: 'cartao' },
        h('h2', null, 'Reflexões do devocional'),
        refl.length ? h('ul', { class: 'lista-anotacoes' }, refl.map((r) => h('li', null,
          h('details', null, h('summary', null, h('strong', null, r.titulo),
            h('small', { class: 'pequeno' }, [dataBR(r.data), r.versiculo_ref, r.compartilhada && 'compartilhada no GC'].filter(Boolean).join(' · '))),
            h('div', { class: 'anotacao-texto' }, paragrafos(r.texto)), h('a', { class: 'pequeno', href: `#/devocional/${r.data}` }, 'Abrir o devocional →')))))
          : h('p', { class: 'pequeno' }, f ? 'Nada encontrado.' : 'As suas reflexões do devocional aparecem aqui.')));
  };
  busca.addEventListener('input', desenhar);
  trocar(alvo, h('p', { class: 'ajuda' }, '🔒 Só você vê as suas anotações.'), (a.mensagens.length + a.reflexoes.length > 3) && busca, corpo);
  desenhar();
}

/** Caixa de anotações na mensagem de domingo */
export async function caixaAnotacaoMinistracao(ministracao: string): Promise<HTMLElement> {
  const texto = await rpc<string | null>('anotacao_ministracao', { p_ministracao: ministracao }).catch(() => null);
  const caixa = h('textarea', { rows: 5, maxlength: 10000, placeholder: 'Anote durante a mensagem: o que te tocou, versículos, decisões…' }, texto ?? '') as HTMLTextAreaElement;
  const situacao = h('small', { class: 'pequeno situacao-salvo' }, texto ? 'Salvo ✓' : '');
  salvarSozinho(caixa, situacao, (t) => rpc('salvar_anotacao_ministracao', { p_ministracao: ministracao, p_texto: t }));
  return h('section', { class: 'cartao anotacao-culto' },
    h('h2', null, 'Minhas anotações'),
    h('p', { class: 'pequeno' }, '🔒 Só você vê. Salva sozinho. ', h('a', { href: '#/anotacoes' }, 'Ver todas →')),
    caixa, situacao);
}

// =====================================================================
// Escrever devocionais (pastores, ADM e autores autorizados)
// =====================================================================
export async function telaGestaoDevocional(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let g: { devocionais: Devocional[]; pastor: boolean; autores: { id: string; nome: string }[] | null; candidatos: { id: string; nome: string }[] | null; gere_plano: boolean };
  try {
    g = await rpc('devocional_gestao');
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaGestaoDevocional(alvo);
  const hoje = hojeLocal();
  const ocupados = new Set(g.devocionais.map((x) => x.data));
  let livre = hoje;
  while (ocupados.has(livre)) livre = somarDias(livre, 1);
  const area = h('div');
  const futuros = g.devocionais.filter((x) => x.data >= hoje).reverse();
  const passados = g.devocionais.filter((x) => x.data < hoje);
  const item = (x: Devocional) => h('li', null,
    h('span', { class: 'link-bloco' }, h('strong', null, x.titulo),
      h('small', null, [`${diaLongo(x.data)}${x.data === hoje ? ' (hoje)' : ''}`, x.versiculo_ref, x.autor, x.data <= hoje && `${x.reflexoes ?? 0} reflex${x.reflexoes === 1 ? 'ão' : 'ões'}`].filter(Boolean).join(' · '))),
    (x.meu || g.pastor) && h('button', { class: 'botao-link', type: 'button', onclick: () => { trocar(area, formDevocional(x, recarregar)); area.scrollIntoView({ behavior: 'smooth' }); } }, 'Editar'));

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, 'Devocional diário'),
      h('p', { class: 'pequeno' }, 'Escreva e agende com antecedência. No dia, às 06:00, sai a notificação e o devocional aparece no Início. Referências como "Jo 3.16" viram link para a Bíblia (NVI/NAA).'),
      h('button', { class: 'botao botao-primario', type: 'button', onclick: () => trocar(area, formDevocional({ data: livre } as Devocional, recarregar)) }, '+ Novo devocional')),
    area,
    h('section', { class: 'cartao' },
      h('h2', null, 'Agendados'),
      futuros.length ? h('ul', { class: 'lista-simples' }, futuros.map(item)) : h('p', { class: 'pequeno' }, 'Nenhum devocional agendado. Que tal escrever os da semana?')),
    passados.length > 0 && h('details', { class: 'cartao' }, h('summary', null, 'Últimos 30 dias'), h('ul', { class: 'lista-simples' }, passados.map(item))),
    g.pastor && g.autores && secaoAutores(g.autores, g.candidatos ?? [], recarregar),
    g.gere_plano && h('a', { class: 'cartao cartao-link', href: '#/gestao/leitura' }, icone('livro', 24),
      h('div', null, h('strong', null, 'Plano de leitura da igreja'), h('p', { class: 'pequeno' }, 'Cadastrar ou trocar o plano.')), icone('seta', 20)));
}

function secaoAutores(autores: { id: string; nome: string }[], candidatos: { id: string; nome: string }[], recarregar: () => unknown) {
  const sel = h('select', { 'aria-label': 'Autorizar alguém' }, h('option', { value: '' }, 'Autorizar alguém…'),
    candidatos.filter((c) => !autores.some((a) => a.id === c.id)).map((c) => h('option', { value: c.id }, c.nome))) as HTMLSelectElement;
  sel.addEventListener('change', async () => {
    if (!sel.value) return;
    try {
      await rpc('autorizar_autor_devocional', { p_pessoa: sel.value, p_sim: true });
      avisar('Autorizado(a). A pessoa recebe um aviso.');
      await recarregar();
    } catch (e) {
      avisar(mensagemDeErro(e), 'erro');
    }
  });
  return h('section', { class: 'cartao' },
    h('h2', null, 'Quem também escreve'),
    h('p', { class: 'pequeno' }, 'Pastores e ADM já escrevem. Autorize outras pessoas da igreja (membros ou líderes).'),
    autores.length ? h('ul', { class: 'lista-simples' }, autores.map((a) => h('li', null, h('span', null, a.nome),
      h('button', { class: 'botao-link', type: 'button', onclick: async () => {
        if (!confirm(`Tirar ${a.nome} de quem escreve o devocional? Os devocionais já escritos continuam.`)) return;
        try {
          await rpc('autorizar_autor_devocional', { p_pessoa: a.id, p_sim: false });
          await recarregar();
        } catch (e) {
          avisar(mensagemDeErro(e), 'erro');
        }
      } }, 'Tirar')))) : h('p', { class: 'pequeno' }, 'Ninguém além dos pastores.'),
    sel);
}

function formDevocional(v: Partial<Devocional>, recarregar: () => unknown) {
  const data = h('input', { type: 'date', required: true, value: v.data ?? '' }) as HTMLInputElement;
  const titulo = h('input', { type: 'text', required: true, maxlength: 120, value: v.titulo ?? '', placeholder: 'Ex.: O Senhor é o meu pastor' }) as HTMLInputElement;
  const ref = h('input', { type: 'text', maxlength: 60, value: v.versiculo_ref ?? '', placeholder: 'Ex.: Sl 23.1' }) as HTMLInputElement;
  const versao = h('select', null, ['NVI', 'NAA'].map((x) => h('option', { value: x, selected: (v.versao ?? 'NVI') === x }, x))) as HTMLSelectElement;
  const verso = h('textarea', { rows: 2, maxlength: 600, placeholder: 'O trecho citado (curto), como está na versão escolhida' }, v.versiculo_texto ?? '') as HTMLTextAreaElement;
  const texto = h('textarea', { rows: 8, maxlength: 6000, required: true, placeholder: 'A mensagem do dia. Deixe uma linha em branco entre os parágrafos.' }, v.texto ?? '') as HTMLTextAreaElement;
  const pergunta = h('input', { type: 'text', maxlength: 300, value: v.pergunta ?? '', placeholder: 'Ex.: Em que área você precisa confiar mais em Deus?' }) as HTMLInputElement;
  const oracao = h('textarea', { rows: 3, maxlength: 1500, placeholder: 'Uma oração curta (opcional)' }, v.oracao ?? '') as HTMLTextAreaElement;
  const confere = h('small', { class: 'pequeno' });
  const conferir = () => {
    const r = ref.value.trim() ? lerReferencia(ref.value) : null;
    trocar(confere, !ref.value.trim() ? '' : r
      ? h('a', { href: link(r, versao.value as 'NVI' | 'NAA'), target: '_blank', rel: 'noopener' }, `✓ ${r.livro.nome} ${r.cap}${r.v1 ? `:${r.v1}${r.v2 ? `-${r.v2}` : ''}` : ''} — conferir no bible.com`)
      : 'Não reconheci a referência. Use, por exemplo, "Jo 3.16" ou "Salmos 23:1-3".');
  };
  ref.addEventListener('input', conferir);
  versao.addEventListener('change', conferir);
  conferir();
  const form = h('form', { class: 'cartao form-devocional' },
    h('h2', null, v.id ? 'Editar devocional' : 'Novo devocional'),
    h('label', { class: 'campo' }, 'Dia', data),
    h('label', { class: 'campo' }, 'Título', titulo),
    h('div', { class: 'linha-form' }, h('label', { class: 'campo' }, 'Versículo', ref), h('label', { class: 'campo' }, 'Versão', versao)),
    confere,
    h('label', { class: 'campo' }, 'Trecho do versículo', verso),
    h('label', { class: 'campo' }, 'Texto', texto),
    h('label', { class: 'campo' }, 'Pergunta para refletir', pergunta),
    h('label', { class: 'campo' }, 'Oração', oracao),
    h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
      v.id && h('button', { class: 'botao-link', type: 'button', onclick: async () => {
        if (!confirm(`Apagar o devocional "${v.titulo}"? As reflexões das pessoas sobre ele também somem.`)) return;
        try {
          await rpc('apagar_devocional', { p_id: v.id });
          avisar('Devocional apagado.');
          await recarregar();
        } catch (e) {
          avisar(mensagemDeErro(e), 'erro');
        }
      } }, 'Apagar'),
      h('button', { class: 'botao-link', type: 'button', onclick: () => form.remove() }, 'Cancelar')));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = form.querySelector('button[type=submit]') as HTMLButtonElement;
    b.disabled = true;
    try {
      await rpc('salvar_devocional', { p_id: v.id ?? null, p_dados: { data: data.value, titulo: titulo.value, versiculo_ref: ref.value, versao: versao.value,
        versiculo_texto: verso.value, texto: texto.value, pergunta: pergunta.value, oracao: oracao.value } });
      avisar(data.value > hojeLocal() ? `Agendado para ${dataBR(data.value)}.` : 'Devocional salvo.');
      await recarregar();
    } catch (e) {
      b.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  });
  return form;
}

// =====================================================================
// Plano de leitura da igreja (ADM)
// =====================================================================
export async function telaGestaoLeitura(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  const pl = await rpc<Plano | null>('plano_leitura').catch(() => null);
  const nome = h('input', { type: 'text', maxlength: 80, required: true, value: pl?.plano.nome ?? '' }) as HTMLInputElement;
  const descricao = h('input', { type: 'text', maxlength: 500, value: pl?.plano.descricao ?? '', placeholder: 'Ex.: Um capítulo por dia, com dias livres para colocar em dia' }) as HTMLInputElement;
  const inicio = h('input', { type: 'date', required: true, value: pl?.plano.inicio ?? hojeLocal() }) as HTMLInputElement;
  const dias = h('textarea', { rows: 12, class: 'dias-plano', placeholder: 'Um dia por linha; separe as leituras do dia com ";". Ex.:\nMt 1\nMt 2\nGn 1-2; Sl 1; Lc 5:27-39' },
    (pl?.dias ?? []).map((x) => x.leitura).join('\n')) as HTMLTextAreaElement;
  const contagem = h('small', { class: 'pequeno' });
  const contar = () => { contagem.textContent = `${dias.value.split('\n').filter((l) => l.trim()).length} dia(s)`; };
  dias.addEventListener('input', contar);
  contar();
  const modelo = h('select', { 'aria-label': 'Gerar a partir de um modelo' }, h('option', { value: '' }, 'Gerar a partir de um modelo…'),
    MODELOS_PLANO.map((m) => h('option', { value: m.id }, m.nome))) as HTMLSelectElement;
  modelo.addEventListener('change', () => {
    const m = MODELOS_PLANO.find((x) => x.id === modelo.value);
    if (!m) return;
    if (dias.value.trim() && !confirm('Trocar as leituras da caixa pelas do modelo?')) { modelo.value = ''; return; }
    dias.value = gerarPlano(m.id).join('\n');
    if (!nome.value.trim() || !pl) nome.value = m.nome;
    contar();
    modelo.value = '';
  });
  const salvar = async (novo: boolean, ev: Event) => {
    const lista = dias.value.split('\n').map((l) => l.trim()).filter(Boolean);
    if (novo && pl && !confirm('Começar um plano novo? O plano atual sai do ar e as marcações começam do zero.')) return;
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    try {
      await rpc('salvar_plano_leitura', { p_dados: { id: novo ? null : pl?.plano.id ?? null, nome: nome.value, descricao: descricao.value, inicio: inicio.value, dias: lista } });
      avisar('Plano salvo.');
      location.hash = '#/leitura';
    } catch (e) {
      b.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  trocar(alvo, h('section', { class: 'cartao form-curso' },
    h('h2', null, pl ? 'Plano de leitura da igreja' : 'Novo plano de leitura'),
    h('p', { class: 'pequeno' }, 'Um plano para toda a igreja. Cada pessoa marca "Li hoje" e vê a sua sequência. As referências viram link para a Bíblia.'),
    h('label', { class: 'campo' }, 'Nome', nome),
    h('label', { class: 'campo' }, 'Descrição', descricao),
    h('label', { class: 'campo' }, 'Começa em (dia 1)', inicio),
    modelo,
    h('label', { class: 'campo' }, 'Leituras', dias),
    contagem,
    h('div', { class: 'acoes' },
      h('button', { class: 'botao botao-primario', type: 'button', onclick: (ev: Event) => void salvar(false, ev) }, pl ? 'Salvar alterações' : 'Publicar o plano'),
      pl && h('button', { class: 'botao botao-secundario', type: 'button', onclick: (ev: Event) => void salvar(true, ev) }, 'Começar um plano novo'),
      pl && h('button', { class: 'botao-link', type: 'button', onclick: async () => {
        if (!confirm('Tirar o plano do ar? As pessoas deixam de ver a leitura do dia.')) return;
        try {
          await rpc('encerrar_plano_leitura');
          avisar('Plano encerrado.');
          await telaGestaoLeitura(alvo);
        } catch (e) {
          avisar(mensagemDeErro(e), 'erro');
        }
      } }, 'Encerrar o plano'))));
}
