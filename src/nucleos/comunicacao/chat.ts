// Chat: um só motor para a conversa de cada grupo e para conversas diretas (1:1).
// Grupo: só quem participa do grupo ou tem função nele. Direta: entre membros. Visitantes não têm chat.
// Mensagens chegam em tempo real (Supabase Realtime) e, por garantia, a tela confere de tempos em tempos.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nivelPapel } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';

interface ItemConversa {
  id: string; grupo_id: string | null; grupo_tipo: string | null; outro_id: string | null; titulo: string;
  foto: string | null; ultima_texto: string | null; ultima_autor: string | null; ultima_minha: boolean | null;
  ultima_em: string | null; nao_lidas: number; silenciada: boolean;
}
interface InfoConversa {
  id: string; grupo_id: string | null; grupo_tipo: string | null; outro_id: string | null; titulo: string;
  foto: string | null; silenciada: boolean; pessoas: { id: string; nome: string; foto_url: string | null }[];
}
interface Mensagem {
  id: string; autor_id: string; autor: string; autor_foto: string | null; texto: string; apagada: boolean;
  criado_em: string; minha: boolean; enviando?: boolean;
}

const POR_PAGINA = 50;
export const souMembroDoChat = () => nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('membro');
const primeiroNome = (n: string) => (n || '').trim().split(/\s+/)[0] ?? '';
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const diaDe = (iso: string) => new Date(iso).toDateString();

function quandoCurto(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return hora(iso);
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === ontem.toDateString()) return 'ontem';
  if (hoje.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
function rotuloDia(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long',
    year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
}

function iconeConversa(c: { grupo_id: string | null; titulo: string; foto: string | null }, tamanho = 44) {
  if (c.grupo_id) return h('span', { class: 'chat-grupo-icone', style: `width:${tamanho}px;height:${tamanho}px` }, icone('gc', 22));
  return avatar({ nome: c.titulo, foto_url: c.foto }, tamanho);
}

/** Repete enquanto o elemento estiver na tela; para sozinho quando a pessoa sai dela. */
function enquantoNaTela(el: HTMLElement, ms: number, fn: () => void, aoSair: () => void) {
  const t = window.setInterval(() => {
    if (!el.isConnected) { window.clearInterval(t); aoSair(); return; }
    if (document.visibilityState === 'visible') fn();
  }, ms);
}

// ---------------------------------------------------------------------
// Lista de conversas
// ---------------------------------------------------------------------
export async function telaConversas(alvo: HTMLElement) {
  if (!souMembroDoChat()) {
    return trocar(alvo, h('section', { class: 'em-breve' },
      h('h2', null, 'Conversas'),
      h('p', null, 'O chat fica disponível depois que você se torna membro da igreja.')));
  }
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const lista = h('ul', { class: 'lista-conversas' });
  const desenhar = async () => {
    const { data, error } = await supabase.rpc('conversas_lista');
    if (error) { trocar(lista, h('li', { class: 'erro' }, mensagemDeErro(error))); return; }
    const itens = (data ?? []) as ItemConversa[];
    if (!itens.length) {
      trocar(lista, h('li', { class: 'vazio' }, 'Você ainda não tem conversas. Quando entrar num Grupo da Casa, a conversa do grupo aparece aqui.'));
      return;
    }
    trocar(lista, itens.map((c) => h('li', null,
      h('a', { class: 'conversa-item' + (c.nao_lidas > 0 ? ' nao-lida' : ''), href: `#/conversas/${c.id}` },
        iconeConversa(c),
        h('div', { class: 'conversa-texto' },
          h('div', { class: 'conversa-linha' },
            h('strong', null, c.titulo),
            h('small', null, quandoCurto(c.ultima_em))),
          h('div', { class: 'conversa-linha' },
            h('span', { class: 'pequeno conversa-previa' },
              c.ultima_em == null ? (c.grupo_id ? 'Conversa do grupo · ainda sem mensagens' : '')
                : c.ultima_texto === '' ? 'Mensagem apagada'
                : `${c.ultima_minha ? 'Você' : c.grupo_id ? c.ultima_autor : ''}${c.ultima_minha || c.grupo_id ? ': ' : ''}${c.ultima_texto ?? ''}`),
            c.silenciada && h('span', { class: 'conversa-mudo', title: 'Silenciada', 'aria-label': 'Silenciada' }, icone('mudo', 16)),
            c.nao_lidas > 0 && h('span', { class: 'selo', 'aria-label': `${c.nao_lidas} não lidas` }, c.nao_lidas > 99 ? '99+' : String(c.nao_lidas)))),
      ))));
  };
  await desenhar();
  trocar(alvo,
    h('div', { class: 'linha' },
      h('p', { class: 'pequeno' }, 'Conversas dos seus grupos e conversas diretas.'),
      h('a', { class: 'botao botao-primario', href: '#/conversas/nova' }, icone('lapis', 18), 'Nova conversa')),
    h('section', { class: 'cartao' }, lista));

  // Atualiza quando chega mensagem (tempo real) e, por garantia, a cada 30 s
  const canal = supabase.channel('lista-conversas')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens' }, () => void desenhar())
    .subscribe();
  enquantoNaTela(lista, 30_000, () => void desenhar(), () => void supabase.removeChannel(canal));
}

// ---------------------------------------------------------------------
// Nova conversa direta
// ---------------------------------------------------------------------
export async function telaNovaConversa(alvo: HTMLElement) {
  if (!souMembroDoChat()) { location.hash = '#/conversas'; return; }
  const busca = h('input', { type: 'search', placeholder: 'Buscar pelo nome', 'aria-label': 'Buscar pessoa', autofocus: true }) as HTMLInputElement;
  const lista = h('ul', { class: 'lista-pessoas' });
  let pedido = 0;
  const buscar = async () => {
    const meu = ++pedido;
    const { data, error } = await supabase.rpc('pessoas_para_conversar', { p_termo: busca.value.trim() || null });
    if (meu !== pedido) return;
    if (error) { trocar(lista, h('li', { class: 'erro' }, mensagemDeErro(error))); return; }
    const pessoas = (data ?? []) as { id: string; nome: string; foto_url: string | null }[];
    trocar(lista, pessoas.length ? pessoas.map((p) => h('li', null,
      h('button', { type: 'button', class: 'pessoa-item pessoa-botao', onclick: () => void abrirDireta(p.id) },
        avatar(p, 40), h('strong', null, p.nome), icone('seta', 16)))) : h('li', { class: 'vazio' }, 'Ninguém encontrado.'));
  };
  let espera = 0;
  busca.addEventListener('input', () => { window.clearTimeout(espera); espera = window.setTimeout(() => void buscar(), 250); });
  trocar(alvo,
    h('p', { class: 'pequeno' }, 'Escolha um membro da igreja para conversar. Só vocês dois veem a conversa.'),
    h('div', { class: 'filtros' }, busca),
    h('section', { class: 'cartao' }, lista));
  await buscar();
}

export async function abrirDireta(pessoaId: string) {
  const { data, error } = await supabase.rpc('abrir_conversa_direta', { p_pessoa: pessoaId });
  if (error) return avisar(mensagemDeErro(error), 'erro');
  location.hash = `#/conversas/${data}`;
}

async function abrirDoGrupo(grupoId: string) {
  const { data, error } = await supabase.rpc('abrir_conversa_grupo', { p_grupo: grupoId });
  if (error) return avisar(mensagemDeErro(error), 'erro');
  location.hash = `#/conversas/${data}`;
}

// ---------------------------------------------------------------------
// Uma conversa
// ---------------------------------------------------------------------
export async function telaConversa(alvo: HTMLElement, params: Record<string, string>) {
  const id = params.id;
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data: infoData, error: infoErro } = await supabase.rpc('conversa_info', { p_conversa: id });
  const info = ((infoData ?? []) as InfoConversa[])[0];
  if (infoErro || !info) {
    return trocar(alvo, h('section', { class: 'em-breve' },
      h('h2', null, 'Conversa não encontrada'),
      h('p', null, infoErro ? mensagemDeErro(infoErro) : 'Ela pode ser de um grupo do qual você não participa mais.'),
      h('a', { class: 'botao botao-secundario', href: '#/conversas' }, 'Ver minhas conversas')));
  }
  const tituloTopo = document.querySelector('.topo-titulo');
  if (tituloTopo) tituloTopo.textContent = info.titulo;
  document.title = `${info.titulo} · Conversas`;
  const ehGrupo = Boolean(info.grupo_id);
  const pessoas = new Map(info.pessoas.map((p) => [p.id, p]));

  const mensagens = new Map<string, Mensagem>();
  let maisAntigas = false;
  const caixa = h('div', { class: 'chat-mensagens', role: 'log', 'aria-live': 'polite' });
  const botaoAntigas = h('button', { type: 'button', class: 'botao-link chat-antigas', hidden: true,
    onclick: () => void carregarAntigas() }, 'Ver mensagens anteriores');

  const ordenadas = () => [...mensagens.values()].sort((a, b) => a.criado_em.localeCompare(b.criado_em));
  const pertoDoFim = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
  const irProFim = () => window.scrollTo(0, document.documentElement.scrollHeight);

  function bolha(m: Mensagem, anterior: Mensagem | undefined) {
    const mesmoAutor = anterior && anterior.autor_id === m.autor_id && diaDe(anterior.criado_em) === diaDe(m.criado_em)
      && new Date(m.criado_em).getTime() - new Date(anterior.criado_em).getTime() < 10 * 60_000;
    const acoes = h('div', { class: 'chat-acoes', hidden: true },
      h('button', { type: 'button', class: 'botao-link perigo', onclick: () => void apagar(m) }, 'Apagar mensagem'));
    const corpo = h('div', {
      class: 'chat-bolha' + (m.apagada ? ' apagada' : ''),
      ...(m.minha && !m.apagada && !m.enviando ? { role: 'button', tabindex: '0', title: 'Toque para apagar',
        onclick: () => { acoes.hidden = !acoes.hidden; } } : {}),
    },
      ehGrupo && !m.minha && !mesmoAutor && h('span', { class: 'chat-autor' }, primeiroNome(m.autor) || m.autor),
      m.apagada ? h('em', null, 'Mensagem apagada') : h('span', { class: 'chat-texto' }, m.texto),
      h('small', { class: 'chat-hora' }, m.enviando ? 'enviando…' : hora(m.criado_em)));
    return h('div', { class: 'chat-msg' + (m.minha ? ' minha' : '') + (mesmoAutor ? ' seguida' : '') },
      ehGrupo && !m.minha && (mesmoAutor ? h('span', { class: 'chat-avatar-vazio' })
        : avatar({ nome: m.autor, foto_url: m.autor_foto }, 30)),
      h('div', { class: 'chat-coluna' }, corpo, acoes));
  }

  function desenhar(rolar: 'fim' | 'manter' | 'auto' = 'auto') {
    const estavaNoFim = pertoDoFim();
    const alturaAntes = document.documentElement.scrollHeight;
    const lista = ordenadas();
    const filhos: Node[] = [];
    let dia = '';
    lista.forEach((m, i) => {
      if (diaDe(m.criado_em) !== dia) {
        dia = diaDe(m.criado_em);
        filhos.push(h('p', { class: 'chat-dia' }, rotuloDia(m.criado_em)));
      }
      filhos.push(bolha(m, i > 0 && diaDe(lista[i - 1].criado_em) === dia ? lista[i - 1] : undefined));
    });
    if (!lista.length) {
      filhos.push(h('p', { class: 'chat-vazio pequeno' },
        ehGrupo ? 'Ainda não há mensagens. Comece a conversa do grupo!' : `Comece a conversa com ${primeiroNome(info.titulo)}.`));
    }
    trocar(caixa, ...filhos);
    botaoAntigas.hidden = !maisAntigas;
    if (rolar === 'fim' || (rolar === 'auto' && estavaNoFim)) irProFim();
    else if (rolar === 'manter') window.scrollTo(0, window.scrollY + document.documentElement.scrollHeight - alturaAntes);
  }

  const guardar = (lista: Mensagem[]) => {
    for (const m of lista) {
      // a mensagem que eu mandei (provisória) é trocada pela de verdade
      mensagens.set(m.id, { ...m, minha: m.autor_id === estado.pessoa?.id });
    }
  };

  async function buscarRecentes(rolar: 'fim' | 'auto' = 'auto') {
    const { data, error } = await supabase.rpc('mensagens_lista', { p_conversa: id, p_limite: POR_PAGINA });
    if (error) { if (rolar === 'fim') avisar(mensagemDeErro(error), 'erro'); return; }
    const lista = (data ?? []) as Mensagem[];
    if (rolar === 'fim') maisAntigas = lista.length === POR_PAGINA;
    const antes = mensagens.size;
    const mudou = lista.some((m) => { const x = mensagens.get(m.id); return !x || x.apagada !== m.apagada; });
    guardar(lista);
    if (rolar === 'fim' || mudou || mensagens.size !== antes) desenhar(rolar);
    if (mudou) void marcarLida();
  }

  async function carregarAntigas() {
    const primeira = ordenadas().find((m) => !m.enviando);
    if (!primeira) return;
    botaoAntigas.setAttribute('disabled', '');
    const { data, error } = await supabase.rpc('mensagens_lista', { p_conversa: id, p_antes: primeira.criado_em, p_limite: POR_PAGINA });
    botaoAntigas.removeAttribute('disabled');
    if (error) return avisar(mensagemDeErro(error), 'erro');
    const lista = (data ?? []) as Mensagem[];
    maisAntigas = lista.length === POR_PAGINA;
    guardar(lista);
    desenhar('manter');
  }

  let lendo = 0;
  function marcarLida() {
    if (document.visibilityState !== 'visible') return;
    window.clearTimeout(lendo);
    lendo = window.setTimeout(() => void supabase.rpc('marcar_lida', { p_conversa: id }), 600);
  }

  async function apagar(m: Mensagem) {
    if (!confirm('Apagar esta mensagem para todos?')) return;
    const { error } = await supabase.rpc('apagar_mensagem', { p_mensagem: m.id });
    if (error) return avisar(mensagemDeErro(error), 'erro');
    mensagens.set(m.id, { ...m, apagada: true, texto: '' });
    desenhar('manter');
  }

  // Escrever
  const campo = h('textarea', { rows: 1, maxlength: 2000, placeholder: 'Escreva uma mensagem', 'aria-label': 'Mensagem' }) as HTMLTextAreaElement;
  const botaoEnviar = h('button', { type: 'submit', class: 'chat-enviar', 'aria-label': 'Enviar', disabled: true }, icone('enviar', 22));
  const ajustar = () => {
    campo.style.height = 'auto';
    campo.style.height = Math.min(campo.scrollHeight, 160) + 'px';
    botaoEnviar.toggleAttribute('disabled', !campo.value.trim());
  };
  campo.addEventListener('input', ajustar);
  // No computador, Enter envia (Shift+Enter quebra a linha); no celular, Enter quebra a linha
  const tecladoFisico = window.matchMedia('(pointer: fine)').matches;
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey || (tecladoFisico && !e.shiftKey))) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  const form = h('form', { class: 'chat-escrever', onsubmit: (e: Event) => { e.preventDefault(); void enviar(); } },
    campo, botaoEnviar) as HTMLFormElement;

  async function enviar() {
    const texto = campo.value.trim();
    if (!texto || !estado.pessoa) return;
    const provisoria: Mensagem = { id: 'tmp-' + Math.random().toString(36).slice(2), autor_id: estado.pessoa.id,
      autor: estado.pessoa.nome, autor_foto: estado.pessoa.foto_url ?? null, texto, apagada: false,
      criado_em: new Date().toISOString(), minha: true, enviando: true };
    mensagens.set(provisoria.id, provisoria);
    campo.value = '';
    ajustar();
    desenhar('fim');
    campo.focus();
    const { data, error } = await supabase.from('mensagens').insert({ conversa_id: id, texto })
      .select('id, autor_id, texto, apagada, criado_em').single();
    mensagens.delete(provisoria.id);
    if (error) {
      campo.value = texto;
      ajustar();
      desenhar('auto');
      return avisar(mensagemDeErro(error), 'erro');
    }
    const r = data as { id: string; autor_id: string; texto: string; apagada: boolean; criado_em: string };
    mensagens.set(r.id, { ...provisoria, ...r, enviando: false, minha: true });
    desenhar('fim');
  }

  // Silenciar
  let silenciada = info.silenciada;
  const botaoMudo = h('button', { type: 'button', class: 'botao-link chat-mudo' });
  const desenharMudo = () => trocar(botaoMudo, icone(silenciada ? 'sino' : 'mudo', 18),
    silenciada ? 'Reativar notificações' : 'Silenciar');
  desenharMudo();
  botaoMudo.addEventListener('click', async () => {
    const { error } = await supabase.rpc('silenciar_conversa', { p_conversa: id, p_silenciar: !silenciada });
    if (error) return avisar(mensagemDeErro(error), 'erro');
    silenciada = !silenciada;
    desenharMudo();
    avisar(silenciada ? 'Conversa silenciada: você não recebe notificações dela.' : 'Notificações reativadas.');
  });

  const cabecalho = h('div', { class: 'chat-cabecalho' },
    iconeConversa(info, 36),
    h('div', { class: 'chat-cabecalho-texto' },
      h('strong', null, info.titulo),
      h('small', null, ehGrupo
        ? `${info.pessoas.length} ${info.pessoas.length === 1 ? 'pessoa' : 'pessoas'} · só quem é do grupo`
        : 'Conversa direta · só vocês dois')),
    botaoMudo);

  await buscarRecentes('fim');
  trocar(alvo, cabecalho, botaoAntigas, caixa, form);
  irProFim();
  void marcarLida();

  // Tempo real: mensagens novas e apagadas
  const canal = supabase.channel(`conversa-${id}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mensagens', filter: `conversa_id=eq.${id}` },
      (ev: { new?: Record<string, unknown> }) => {
        const n = ev.new as { id?: string; autor_id?: string; texto?: string; apagada?: boolean; criado_em?: string } | undefined;
        if (!n?.id || !n.autor_id || !n.criado_em) return;
        const quem = pessoas.get(n.autor_id);
        if (!quem && !mensagens.has(n.id)) { void buscarRecentes(); return; }
        const anterior = mensagens.get(n.id);
        mensagens.set(n.id, {
          id: n.id, autor_id: n.autor_id, autor: anterior?.autor ?? quem?.nome ?? '', autor_foto: anterior?.autor_foto ?? quem?.foto_url ?? null,
          texto: n.texto ?? '', apagada: Boolean(n.apagada), criado_em: n.criado_em, minha: n.autor_id === estado.pessoa?.id,
        });
        desenhar('auto');
        if (n.autor_id !== estado.pessoa?.id) marcarLida();
      })
    .subscribe();
  // Garantia (e modo de demonstração, sem tempo real): confere a cada 8 s
  enquantoNaTela(caixa, 8_000, () => void buscarRecentes(), () => void supabase.removeChannel(canal));
  const aoVoltar = () => {
    if (!caixa.isConnected) { document.removeEventListener('visibilitychange', aoVoltar); return; }
    if (document.visibilityState === 'visible') { void buscarRecentes(); marcarLida(); }
  };
  document.addEventListener('visibilitychange', aoVoltar);
}

// ---------------------------------------------------------------------
// Atalhos em outras telas
// ---------------------------------------------------------------------
/** Na página do grupo: abre a conversa do grupo (só para quem participa). */
export function atalhoChatGrupo(grupoId: string, ehGC: boolean) {
  if (!souMembroDoChat()) return null;
  return h('a', { class: 'atalho', href: '#/conversas', onclick: (e: Event) => { e.preventDefault(); void abrirDoGrupo(grupoId); } },
    h('span', { class: 'atalho-icone' }, icone('mensagem', 20)),
    h('span', { class: 'atalho-texto' }, h('strong', null, 'Conversa do grupo'),
      h('small', null, ehGC ? 'Chat só para quem é do GC' : 'Chat só para a equipe')),
    icone('seta', 16));
}

/** Botão para conversar com alguém (diretório, perfil). */
export function botaoConversar(pessoa: { id: string; nome: string; papel?: string }) {
  if (!souMembroDoChat() || pessoa.id === estado.pessoa?.id) return null;
  if (pessoa.papel && nivelPapel(pessoa.papel as never) < nivelPapel('membro')) return null;
  return h('button', { type: 'button', class: 'botao-icone', 'aria-label': `Conversar com ${pessoa.nome}`, title: 'Conversar no app',
    onclick: () => void abrirDireta(pessoa.id) }, icone('mensagem', 20));
}

/** Card do Início: aparece quando há mensagens não lidas. */
export async function cartaoConversasInicio(): Promise<HTMLElement | null> {
  if (!souMembroDoChat()) return null;
  const { data } = await supabase.rpc('conversas_nao_lidas');
  const n = Number(data ?? 0);
  if (!n) return null;
  return h('a', { class: 'cartao cartao-link cartao-conversas', href: '#/conversas' },
    h('span', { class: 'atalho-icone' }, icone('mensagem', 22)),
    h('div', null, h('strong', null, 'Conversas'),
      h('p', { class: 'pequeno' }, n === 1 ? '1 mensagem não lida' : `${n > 99 ? '99+' : n} mensagens não lidas`)),
    h('span', { class: 'selo' }, n > 99 ? '99+' : String(n)));
}
