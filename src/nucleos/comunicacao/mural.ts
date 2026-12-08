// Mural: posts da igreja toda e de cada grupo, com até 4 fotos, reações (❤️ 🙏 🙌) e comentários.
// Membros publicam; pastores/ADM (e a liderança, no mural do grupo) ocultam. Visitantes leem e reagem.
// As fotos ficam no Storage privado "mural" e são mostradas com links assinados (só para quem vê o post).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nivelPapel } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';

interface Post {
  id: string; autor_id: string; autor: string; autor_foto: string | null; grupo_id: string | null; grupo: string | null;
  texto: string; fotos: string[]; oculto: boolean; criado_em: string; meu: boolean; posso_moderar: boolean;
  posso_apagar: boolean; posso_comentar: boolean; reacoes: Record<string, number>; minha_reacao: string | null; comentarios: number;
}
interface Comentario {
  id: string; autor: string; autor_foto: string | null; texto: string; oculto: boolean; criado_em: string;
  meu: boolean; posso_moderar: boolean; posso_apagar: boolean;
}

const BUCKET = 'mural';
const MAX_FOTOS = 4;
const POR_PAGINA = 15;
const REACOES: [string, string, string][] = [['amor', '❤️', 'Amei'], ['oracao', '🙏', 'Orando'], ['gloria', '🙌', 'Glória a Deus']];

const quando = (iso: string) => {
  const d = new Date(iso);
  const min = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const hoje = new Date();
  if (min < 24 * 60 && hoje.getDate() === d.getDate()) return `hoje, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  if (min < 48 * 60) return `ontem, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  if (min < 7 * 24 * 60) return d.toLocaleDateString('pt-BR', { weekday: 'long' });
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
};
const souMembro = () => nivelPapel(estado.pessoa?.papel ?? 'visitante') >= nivelPapel('membro');

// ---------------------------------------------------------------------
// Dados
// ---------------------------------------------------------------------
async function listar(filtro: { grupo?: string | null; antes?: string | null; post?: string }): Promise<Post[]> {
  const { data, error } = await supabase.rpc('mural_lista', {
    p_grupo: filtro.grupo ?? null, p_antes: filtro.antes ?? null, p_limite: POR_PAGINA, p_post: filtro.post ?? null,
  });
  if (error) throw error;
  return (data ?? []) as Post[];
}

// Links das fotos (válidos por 1 hora), guardados para não pedir de novo
const links = new Map<string, { url: string; ate: number }>();
async function linksDasFotos(caminhos: string[]): Promise<void> {
  const faltam = [...new Set(caminhos)].filter((c) => (links.get(c)?.ate ?? 0) < Date.now() + 60_000);
  if (!faltam.length) return;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(faltam, 3600);
  for (const d of data ?? []) if (d.signedUrl && d.path) links.set(d.path, { url: d.signedUrl, ate: Date.now() + 3600_000 });
}

/** Reduz a foto no próprio celular (lado maior até 1600 px, JPEG) antes de enviar. */
async function reduzirFoto(arquivo: File): Promise<Blob> {
  const img = await createImageBitmap(arquivo, { imageOrientation: 'from-image' } as ImageBitmapOptions)
    .catch(() => createImageBitmap(arquivo));
  const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * escala);
  canvas.height = Math.round(img.height * escala);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  return new Promise((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error('Não foi possível ler a foto.'))), 'image/jpeg', 0.82));
}

// ---------------------------------------------------------------------
// Peças
// ---------------------------------------------------------------------
function abrirFoto(url: string) {
  const fechar = () => { fundo.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  const fundo = h('div', { class: 'foto-cheia', role: 'dialog', 'aria-label': 'Foto', onclick: fechar },
    h('img', { src: url, alt: '' }),
    h('button', { class: 'foto-fechar', type: 'button', 'aria-label': 'Fechar' }, '✕'));
  document.addEventListener('keydown', tecla);
  document.body.append(fundo);
}

function gradeFotos(fotos: string[]) {
  if (!fotos.length) return null;
  return h('div', { class: `post-fotos fotos-${Math.min(fotos.length, 4)}` }, fotos.map((c) => {
    const url = links.get(c)?.url;
    return url
      ? h('button', { class: 'post-foto', type: 'button', 'aria-label': 'Ver foto', onclick: () => abrirFoto(url) },
          h('img', { src: url, alt: '', loading: 'lazy' }))
      : h('span', { class: 'post-foto post-foto-indisponivel' }, 'Foto indisponível');
  }));
}

function barraReacoes(p: Post) {
  const barra = h('div', { class: 'post-reacoes', role: 'group', 'aria-label': 'Reações' });
  const desenhar = () => trocar(barra, REACOES.map(([tipo, emoji, nome]) => {
    const n = p.reacoes[tipo] ?? 0;
    const minha = p.minha_reacao === tipo;
    return h('button', { class: `reacao${minha ? ' ativa' : ''}`, type: 'button', 'aria-pressed': String(minha),
      title: nome, 'aria-label': `${nome}${n ? ` (${n})` : ''}`, disabled: p.oculto, onclick: async () => {
        const antes = { reacoes: { ...p.reacoes }, minha: p.minha_reacao };
        // muda na hora e confirma depois
        if (p.minha_reacao) p.reacoes[p.minha_reacao] = Math.max(0, (p.reacoes[p.minha_reacao] ?? 1) - 1);
        p.minha_reacao = minha ? null : tipo;
        if (p.minha_reacao) p.reacoes[tipo] = (p.reacoes[tipo] ?? 0) + 1;
        desenhar();
        const { error } = await supabase.rpc('reagir', { p_post: p.id, p_tipo: tipo });
        if (error) {
          p.reacoes = antes.reacoes;
          p.minha_reacao = antes.minha;
          desenhar();
          avisar(mensagemDeErro(error), 'erro');
        }
      } }, emoji, n ? h('span', null, String(n)) : null);
  }));
  desenhar();
  return barra;
}

async function apagarPost(p: Post) {
  const r = await supabase.from('posts').delete().eq('id', p.id);
  if (r.error) throw r.error;
  if (p.fotos.length) await supabase.storage.from(BUCKET).remove(p.fotos).catch(() => undefined);
}

function cartaoPost(p: Post, aoMudar: (oque: 'apagado' | 'mudou') => void, completo = false) {
  const acao = async (pergunta: string, fazer: () => Promise<unknown>, ok: string, oque: 'apagado' | 'mudou') => {
    if (!confirm(pergunta)) return;
    try {
      await fazer();
      avisar(ok);
      aoMudar(oque);
    } catch (e) {
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  const ocultar = async (oculto: boolean) => {
    const r = await supabase.from('posts').update({ oculto }).eq('id', p.id);
    if (r.error) throw r.error;
  };
  const longo = !completo && p.texto.length > 400;
  const texto = p.texto && h('p', { class: 'post-texto' }, longo ? p.texto.slice(0, 400).trimEnd() + '… ' : p.texto,
    longo && h('a', { href: `#/mural/${p.id}` }, 'ver mais'));

  return h('article', { class: `cartao post${p.oculto ? ' post-oculto' : ''}` },
    h('header', { class: 'post-topo' },
      avatar({ nome: p.autor, foto_url: p.autor_foto }, 40),
      h('div', null,
        h('strong', null, p.autor),
        h('small', { class: 'pequeno' }, h('a', { href: `#/mural/${p.id}` }, quando(p.criado_em)),
          p.grupo ? ` · ${p.grupo}` : ' · Igreja toda'))),
    p.oculto && h('p', { class: 'selo-aviso' }, p.meu && !p.posso_moderar
      ? 'Este post foi ocultado pela liderança: só você e quem modera o mural veem.'
      : 'Oculto: só o autor e quem modera o mural veem.'),
    texto,
    gradeFotos(p.fotos),
    h('footer', { class: 'post-rodape' },
      barraReacoes(p),
      !completo && h('a', { class: 'post-comentarios-link', href: `#/mural/${p.id}` }, icone('conversa', 18),
        p.comentarios ? `${p.comentarios} comentário${p.comentarios === 1 ? '' : 's'}` : p.posso_comentar ? 'Comentar' : '')),
    (p.posso_moderar || p.posso_apagar) && h('div', { class: 'linha linha-botoes post-acoes' },
      p.posso_moderar && !p.meu && h('button', { class: 'botao-link', type: 'button',
        onclick: () => p.oculto
          ? acao('Mostrar este post de novo para todos?', () => ocultar(false), 'Post visível de novo.', 'mudou')
          : acao('Ocultar este post? Só o autor e quem modera o mural continuam vendo.', () => ocultar(true), 'Post ocultado.', 'mudou') },
        p.oculto ? 'Mostrar de novo' : 'Ocultar'),
      p.posso_apagar && h('button', { class: 'botao-link perigo', type: 'button',
        onclick: () => acao(p.meu ? 'Apagar o seu post? As fotos e os comentários também são apagados.' : 'Apagar este post de vez?',
          () => apagarPost(p), 'Post apagado.', 'apagado') }, 'Apagar')),
  );
}

// ---------------------------------------------------------------------
// Feed (igreja toda + meus grupos, ou só um grupo)
// ---------------------------------------------------------------------
async function desenharFeed(alvo: HTMLElement, grupo: string | null, topo: HTMLElement | null) {
  const lista = h('div', { class: 'lista-posts' });
  const mais = h('button', { class: 'botao botao-secundario', type: 'button', hidden: true }, 'Ver posts anteriores');
  let ultimo: string | null = null;
  const montar = (p: Post): HTMLElement => {
    const el = cartaoPost(p, (oque) => {
      if (oque === 'apagado') return el.remove();
      void listar({ post: p.id }).then(([n]) => (n ? el.replaceWith(montar(n)) : el.remove())).catch(() => undefined);
    });
    return el;
  };

  const anexarPagina = async (inicio: boolean) => {
    mais.disabled = true;
    try {
      const posts = await listar({ grupo, antes: ultimo });
      await linksDasFotos(posts.flatMap((p) => p.fotos));
      if (inicio) trocar(lista);
      if (inicio && !posts.length) {
        lista.append(h('section', { class: 'cartao vazio' },
          h('p', null, grupo ? 'Ainda não há nada no mural deste grupo.' : 'Ainda não há nada no mural.'),
          souMembro() && h('p', { class: 'pequeno' }, 'Que tal começar? Conte o que Deus tem feito, compartilhe uma foto do culto ou do seu Grupo da Casa.')));
      }
      for (const p of posts) lista.append(montar(p));
      if (posts.length) ultimo = posts[posts.length - 1].criado_em;
      mais.hidden = posts.length < POR_PAGINA;
    } catch (e) {
      if (inicio) trocar(lista, h('p', { class: 'erro' }, mensagemDeErro(e)));
      else avisar(mensagemDeErro(e), 'erro');
    } finally {
      mais.disabled = false;
    }
  };
  mais.addEventListener('click', () => void anexarPagina(false));

  trocar(alvo,
    topo,
    souMembro() && h('a', { class: 'botao botao-primario', href: grupo ? `#/mural/novo?grupo=${grupo}` : '#/mural/novo' },
      icone('lapis', 20), 'Publicar no mural'),
    lista, mais);
  lista.append(h('div', { class: 'carregando' }, 'Carregando…'));
  await anexarPagina(true);
}

export async function telaMural(alvo: HTMLElement) {
  await desenharFeed(alvo, null, null);
}

export async function telaMuralGrupo(alvo: HTMLElement, params: Record<string, string>) {
  const { data } = await supabase.from('grupos').select('nome, tipo').eq('id', params.id).maybeSingle();
  const g = data as { nome: string; tipo: string } | null;
  await desenharFeed(alvo, params.id, g && h('p', { class: 'rotulo' },
    `Mural · ${g.tipo === 'grupo_da_casa' ? 'Grupo da Casa' : 'Grupo'} ${g.nome}`));
}

/** Atalho para a tela do grupo (só para quem participa ou lidera). */
export function atalhoMuralGrupo(grupoId: string, ehGC: boolean) {
  return h('a', { class: 'atalho', href: `#/gc/${grupoId}/mural` },
    h('span', { class: 'atalho-icone' }, icone('foto', 20)),
    h('span', { class: 'atalho-texto' }, h('strong', null, 'Mural do grupo'),
      h('small', null, ehGC ? 'Fotos e recados só para quem é do GC' : 'Fotos e recados só para a equipe')),
    icone('seta', 16));
}

/** Card do Início: o post mais recente. */
export async function cartaoMuralInicio(): Promise<HTMLElement | null> {
  const [p] = await listar({});
  if (!p) return null;
  await linksDasFotos(p.fotos.slice(0, 1));
  const capa = p.fotos[0] && links.get(p.fotos[0])?.url;
  return h('a', { class: 'cartao cartao-link cartao-mural-inicio', href: `#/mural/${p.id}` },
    capa ? h('img', { class: 'mural-inicio-foto', src: capa, alt: '' }) : avatar({ nome: p.autor, foto_url: p.autor_foto }, 44),
    h('div', null,
      h('p', { class: 'rotulo' }, `Mural · ${p.grupo ?? 'Igreja toda'}`),
      h('strong', null, p.autor),
      h('p', { class: 'pequeno mural-inicio-texto' }, p.texto
        ? (p.texto.length > 110 ? p.texto.slice(0, 110).trimEnd() + '…' : p.texto)
        : p.fotos.length === 1 ? 'Publicou uma foto' : `Publicou ${p.fotos.length} fotos`)),
    icone('seta', 20));
}

// ---------------------------------------------------------------------
// Um post, com os comentários
// ---------------------------------------------------------------------
export async function telaPost(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let p: Post | undefined;
  try {
    [p] = await listar({ post: params.id });
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  if (!p) return trocar(alvo, h('section', { class: 'cartao' }, h('p', null, 'Este post não existe mais ou não é para você.')),
    h('a', { class: 'botao botao-secundario', href: '#/mural' }, 'Ir para o mural'));
  await linksDasFotos(p.fotos);

  const lista = h('ul', { class: 'lista-comentarios' });
  const titulo = h('h2', { class: 'titulo-secao' }, 'Comentários');
  const carregarComentarios = async () => {
    const { data, error } = await supabase.rpc('mural_comentarios', { p_post: p!.id });
    if (error) return trocar(lista, h('li', { class: 'erro' }, mensagemDeErro(error)));
    const cs = (data ?? []) as Comentario[];
    titulo.textContent = cs.length ? `Comentários (${cs.length})` : 'Comentários';
    trocar(lista, cs.length ? cs.map((c) => itemComentario(c, carregarComentarios))
      : h('li', { class: 'pequeno' }, p!.posso_comentar ? 'Seja a primeira pessoa a comentar.' : 'Nenhum comentário.'));
  };

  const campo = h('textarea', { rows: 2, maxlength: 1000, required: true, placeholder: 'Escreva um comentário…', 'aria-label': 'Comentário' });
  const enviar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Comentar');
  const form = p.posso_comentar && h('form', { class: 'form-comentario', onsubmit: async (e: Event) => {
    e.preventDefault();
    const texto = campo.value.trim();
    if (!texto) return;
    enviar.disabled = true;
    const r = await supabase.from('post_comentarios').insert({ post_id: p!.id, texto });
    enviar.disabled = false;
    if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
    campo.value = '';
    await carregarComentarios();
  } }, campo, enviar);

  const voltar = p.grupo_id ? `#/gc/${p.grupo_id}/mural` : '#/mural';
  trocar(alvo,
    cartaoPost(p, (oque) => (oque === 'apagado' ? (location.hash = voltar) : telaPost(alvo, params)), true),
    h('section', { class: 'cartao' }, titulo, lista, form,
      !p.posso_comentar && !p.oculto && h('p', { class: 'pequeno' }, 'Os comentários são para os membros da igreja. Você pode reagir ao post.')),
    h('a', { class: 'botao botao-secundario', href: voltar }, p.grupo ? `Ver o mural de ${p.grupo}` : 'Ver o mural'),
  );
  await carregarComentarios();
}

function itemComentario(c: Comentario, aoMudar: () => void) {
  const acao = async (pergunta: string, fazer: () => PromiseLike<{ error: unknown }>, ok: string) => {
    if (!confirm(pergunta)) return;
    const r = await fazer();
    if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
    avisar(ok);
    aoMudar();
  };
  return h('li', { class: `comentario${c.oculto ? ' comentario-oculto' : ''}` },
    avatar({ nome: c.autor, foto_url: c.autor_foto }, 32),
    h('div', { class: 'comentario-corpo' },
      h('div', { class: 'comentario-balao' }, h('strong', null, c.autor), h('p', null, c.texto)),
      h('small', { class: 'pequeno' }, quando(c.criado_em), c.oculto ? ' · oculto' : '',
        c.posso_moderar && !c.meu && h('button', { class: 'botao-link', type: 'button',
          onclick: () => acao(c.oculto ? 'Mostrar este comentário de novo?' : 'Ocultar este comentário?',
            () => supabase.from('post_comentarios').update({ oculto: !c.oculto }).eq('id', c.id),
            c.oculto ? 'Comentário visível de novo.' : 'Comentário ocultado.') }, c.oculto ? 'Mostrar' : 'Ocultar'),
        c.posso_apagar && h('button', { class: 'botao-link perigo', type: 'button',
          onclick: () => acao('Apagar este comentário?', () => supabase.from('post_comentarios').delete().eq('id', c.id), 'Comentário apagado.') },
          'Apagar'))),
  );
}

// ---------------------------------------------------------------------
// Novo post
// ---------------------------------------------------------------------
export async function telaNovoPost(alvo: HTMLElement) {
  if (!souMembro()) {
    return trocar(alvo, h('section', { class: 'cartao' },
      h('p', null, 'Publicar no mural é para os membros da igreja. Você pode ver os posts e reagir.'),
      h('a', { class: 'botao botao-secundario', href: '#/mural' }, 'Ver o mural')));
  }
  const grupoInicial = new URLSearchParams(location.hash.split('?')[1] ?? '').get('grupo');
  const { data } = await supabase.rpc('grupos_do_mural');
  const grupos = (data ?? []) as { id: string; nome: string; tipo: string }[];

  const destino = h('select', { 'aria-label': 'Onde publicar' },
    h('option', { value: '' }, 'Igreja toda'),
    grupos.map((g) => h('option', { value: g.id, selected: g.id === grupoInicial },
      `${g.tipo === 'grupo_da_casa' ? 'Grupo da Casa' : g.tipo === 'ministerio' ? 'Ministério' : 'Grupo'} ${g.nome}`)));
  const ajudaDestino = h('small', { class: 'pequeno' });
  const atualizarAjuda = () => {
    ajudaDestino.textContent = destino.value
      ? 'Só quem participa do grupo (e a liderança) vê. Eles recebem uma notificação.'
      : 'Todos que usam o app veem, inclusive visitantes.';
  };
  destino.addEventListener('change', atualizarAjuda);
  atualizarAjuda();

  const texto = h('textarea', { rows: 5, maxlength: 2000, placeholder: 'Compartilhe um testemunho, uma foto, um recado…' });
  const contador = h('small', { class: 'pequeno' }, '0/2000');
  texto.addEventListener('input', () => { contador.textContent = `${texto.value.length}/2000`; });

  const fotos: { blob: Blob; url: string }[] = [];
  const previa = h('div', { class: 'fotos-previa' });
  const escolher = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const botaoFotos = h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => escolher.click() },
    icone('foto', 20), 'Adicionar fotos');
  const desenharPrevia = () => {
    trocar(previa, fotos.map((f, i) => h('div', { class: 'foto-previa' },
      h('img', { src: f.url, alt: `Foto ${i + 1}` }),
      h('button', { class: 'foto-tirar', type: 'button', 'aria-label': `Tirar a foto ${i + 1}`, onclick: () => {
        URL.revokeObjectURL(f.url);
        fotos.splice(i, 1);
        desenharPrevia();
      } }, '✕'))));
    botaoFotos.hidden = fotos.length >= MAX_FOTOS;
    botaoFotos.lastChild!.textContent = fotos.length ? `Mais fotos (${fotos.length}/${MAX_FOTOS})` : 'Adicionar fotos';
  };
  escolher.addEventListener('change', async () => {
    const arquivos = [...(escolher.files ?? [])];
    escolher.value = '';
    if (fotos.length + arquivos.length > MAX_FOTOS) avisar(`No máximo ${MAX_FOTOS} fotos por post.`, 'erro');
    botaoFotos.disabled = true;
    for (const a of arquivos.slice(0, MAX_FOTOS - fotos.length)) {
      try {
        const blob = await reduzirFoto(a);
        fotos.push({ blob, url: URL.createObjectURL(blob) });
      } catch {
        avisar(`Não foi possível usar "${a.name}". Tente outra foto.`, 'erro');
      }
    }
    botaoFotos.disabled = false;
    desenharPrevia();
  });

  const publicar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Publicar');
  trocar(alvo,
    h('form', { class: 'cartao form-post', onsubmit: async (e: Event) => {
      e.preventDefault();
      if (!texto.value.trim() && !fotos.length) return avisar('Escreva algo ou escolha uma foto.', 'erro');
      publicar.disabled = true;
      publicar.textContent = fotos.length ? 'Enviando fotos…' : 'Publicando…';
      const enviadas: string[] = [];
      try {
        for (const f of fotos) {
          const caminho = `${estado.pessoa!.id}/${crypto.randomUUID()}.jpg`;
          const r = await supabase.storage.from(BUCKET).upload(caminho, f.blob, { contentType: 'image/jpeg' });
          if (r.error) throw r.error;
          enviadas.push(caminho);
        }
        publicar.textContent = 'Publicando…';
        const r = await supabase.from('posts')
          .insert({ texto: texto.value.trim(), grupo_id: destino.value || null, fotos: enviadas }).select('id').single();
        if (r.error) throw r.error;
        fotos.forEach((f) => URL.revokeObjectURL(f.url));
        avisar('Publicado no mural!');
        location.hash = destino.value ? `#/gc/${destino.value}/mural` : '#/mural';
      } catch (erro) {
        if (enviadas.length) await supabase.storage.from(BUCKET).remove(enviadas).catch(() => undefined);
        avisar(mensagemDeErro(erro), 'erro');
        publicar.disabled = false;
        publicar.textContent = 'Publicar';
      }
    } },
      h('label', { class: 'campo' }, h('span', null, 'Onde publicar'), destino, ajudaDestino),
      h('label', { class: 'campo' }, h('span', { class: 'linha' }, 'Texto', contador), texto),
      h('div', { class: 'campo' }, previa, escolher, botaoFotos,
        h('small', { class: 'pequeno' }, `Até ${MAX_FOTOS} fotos. Elas são reduzidas no celular antes de enviar.`)),
      publicar,
    ),
  );
}
