// Card da cultura para compartilhar (Stories 1080×1920): valor, característica ou visão e missão.
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../base/dom';
import { carregarCultura, doTipo, indiceDaSemana, type ConteudoCultura } from './dados';

const L = 1080;
const A = 1920;
const COR_TOPO = '#2F6F73';
const COR_BASE = '#173E40';

interface Bloco { rotulo?: string; titulo?: string; texto?: string; italico?: boolean; tamanho?: number }

/** Quebra um texto em linhas que cabem na largura */
function linhas(ctx: CanvasRenderingContext2D, texto: string, largura: number): string[] {
  const saida: string[] = [];
  for (const paragrafo of texto.split('\n')) {
    let atual = '';
    for (const palavra of paragrafo.split(/\s+/).filter(Boolean)) {
      const teste = atual ? `${atual} ${palavra}` : palavra;
      if (ctx.measureText(teste).width > largura && atual) { saida.push(atual); atual = palavra; }
      else atual = teste;
    }
    if (atual) saida.push(atual);
  }
  return saida;
}

function carregarImagem(src: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });
}

/** Desenha o card e devolve o canvas */
export async function desenharCard(blocos: Bloco[]): Promise<HTMLCanvasElement> {
  await Promise.all([
    document.fonts.load('italic 500 100px Lora'), document.fonts.load('500 100px Lora'),
    document.fonts.load('400 40px "DM Sans"'), document.fonts.load('600 40px "DM Sans"'),
  ]).catch(() => undefined);
  const canvas = document.createElement('canvas');
  canvas.width = L; canvas.height = A;
  const ctx = canvas.getContext('2d')!;

  // Fundo: degradê, luz suave e granulação
  const fundo = ctx.createLinearGradient(0, 0, L * 0.3, A);
  fundo.addColorStop(0, COR_TOPO); fundo.addColorStop(1, COR_BASE);
  ctx.fillStyle = fundo; ctx.fillRect(0, 0, L, A);
  const luz = ctx.createRadialGradient(L * 0.85, A * 0.12, 0, L * 0.85, A * 0.12, L * 0.9);
  luz.addColorStop(0, 'rgba(198, 213, 208, 0.28)'); luz.addColorStop(1, 'rgba(198, 213, 208, 0)');
  ctx.fillStyle = luz; ctx.fillRect(0, 0, L, A);
  const grao = ctx.getImageData(0, 0, L, A);
  for (let i = 0; i < grao.data.length; i += 4) {
    const r = (Math.random() - 0.5) * 22;
    grao.data[i] += r; grao.data[i + 1] += r; grao.data[i + 2] += r;
  }
  ctx.putImageData(grao, 0, 0);

  // Logo no topo
  const logo = await carregarImagem(publico('logo-branco.png'));
  if (logo) {
    const w = 230; const hLogo = (logo.height / logo.width) * w;
    ctx.globalAlpha = 0.95; ctx.drawImage(logo, (L - w) / 2, 150, w, hLogo); ctx.globalAlpha = 1;
  }

  // Mede os blocos para centralizar no meio do card
  const largura = L - 220;
  type Linha = { fonte: string; cor: string; texto: string; altura: number; espaco?: number; espacamento?: string };
  const todas: Linha[] = [];
  blocos.forEach((b, i) => {
    if (i > 0) todas.push({ fonte: '', cor: '', texto: '', altura: 90 });
    if (b.rotulo) {
      todas.push({ fonte: '600 34px "DM Sans"', cor: 'rgba(255,255,255,0.72)', texto: b.rotulo.toUpperCase(), altura: 50, espacamento: '5px' });
      todas.push({ fonte: '', cor: '', texto: '', altura: 34 });
    }
    if (b.titulo) {
      const t = b.tamanho ?? 112;
      const fonte = `${b.italico ? 'italic ' : ''}500 ${t}px Lora`;
      ctx.font = fonte;
      for (const l of linhas(ctx, b.titulo, largura)) todas.push({ fonte, cor: '#FFFFFF', texto: l, altura: Math.round(t * 1.22) });
    }
    if (b.texto) {
      if (b.titulo) todas.push({ fonte: '', cor: '', texto: '', altura: 40 });
      const fonte = '400 44px "DM Sans"';
      ctx.font = fonte;
      for (const l of linhas(ctx, b.texto, largura).slice(0, 10)) todas.push({ fonte, cor: 'rgba(255,255,255,0.9)', texto: l, altura: 66 });
    }
  });
  const total = todas.reduce((s, l) => s + l.altura, 0);
  let y = Math.max(520, (A - total) / 2 + 40);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const l of todas) {
    if (l.texto) {
      ctx.font = l.fonte; ctx.fillStyle = l.cor;
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = l.espacamento ?? '0px';
      ctx.fillText(l.texto, L / 2, y);
    }
    y += l.altura;
  }
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '0px';

  // Rodapé
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(L / 2 - 60, A - 230); ctx.lineTo(L / 2 + 60, A - 230); ctx.stroke();
  ctx.font = '500 36px "DM Sans"'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('ICB Caçador', L / 2, A - 190);
  ctx.font = 'italic 500 36px Lora'; ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText('Uma família para fazer parte', L / 2, A - 140);
  return canvas;
}

/** Monta os blocos do card a partir do conteúdo */
export function blocosDoCard(c: ConteudoCultura, todos: ConteudoCultura[]): { blocos: Bloco[]; nome: string; titulo: string } {
  if (c.tipo === 'valor') {
    const valores = doTipo(todos, 'valor');
    const daSemana = valores[indiceDaSemana(valores.length)]?.id === c.id;
    return {
      nome: 'icb-valor', titulo: `${daSemana ? 'Valor da semana' : 'Nossos valores'}: ${c.titulo}`,
      blocos: [{ rotulo: `${daSemana ? 'Valor da semana' : 'Nossos valores'} · Alicerce Forte`, titulo: c.titulo, italico: true, texto: c.texto ?? '' }],
    };
  }
  if (c.tipo === 'caracteristica') {
    const t = c.titulo.length;
    return {
      nome: 'icb-cultura', titulo: 'Uma característica da nossa cultura',
      blocos: [{ rotulo: 'Uma característica da nossa cultura', titulo: `“${c.titulo}”`, italico: true, tamanho: t > 60 ? 70 : t > 40 ? 82 : 96 }],
    };
  }
  const visao = doTipo(todos, 'visao')[0];
  const missao = doTipo(todos, 'missao')[0];
  return {
    nome: 'icb-visao-missao', titulo: 'Nossa visão e missão',
    blocos: [
      visao && { rotulo: 'Nossa visão', titulo: visao.texto ?? '', italico: true, tamanho: 76 },
      missao && { rotulo: 'Nossa missão', titulo: missao.texto ?? '', italico: true, tamanho: 76 },
    ].filter(Boolean) as Bloco[],
  };
}

/** Tela pública #/cultura/card/:id: mostra o card e compartilha */
export async function telaCardCultura(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando', role: 'status' }, 'Preparando o card…'));
  let canvas: HTMLCanvasElement;
  let info: ReturnType<typeof blocosDoCard>;
  try {
    const todos = await carregarCultura();
    const c = todos.find((x) => x.id === params.id);
    if (!c) throw new Error('Não encontramos esse conteúdo da cultura.');
    info = blocosDoCard(c, todos);
    canvas = await desenharCard(info.blocos);
  } catch (e) {
    trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
    return;
  }
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
  if (!blob) { trocar(alvo, h('p', { class: 'erro' }, 'Não foi possível gerar a imagem.')); return; }
  const arquivo = new File([blob], `${info.nome}.png`, { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const podeCompartilhar = typeof navigator.canShare === 'function' && navigator.canShare({ files: [arquivo] });

  const baixar = () => {
    const a = h('a', { href: url, download: arquivo.name }) as HTMLAnchorElement;
    document.body.append(a); a.click(); a.remove();
  };
  const compartilhar = async () => {
    try {
      await navigator.share({ files: [arquivo], title: info.titulo, text: `${info.titulo} · ICB Caçador` });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { avisar('Não deu para compartilhar. Baixe a imagem.', 'erro'); baixar(); }
    }
  };

  trocar(alvo,
    h('div', { class: 'card-cultura' },
      h('img', { class: 'card-cultura-imagem', src: url, alt: info.titulo, width: 1080, height: 1920 }),
      h('div', { class: 'card-cultura-acoes' },
        podeCompartilhar && h('button', { class: 'botao botao-primario botao-bloco', type: 'button', onclick: compartilhar },
          icone('compartilhar', 20), 'Compartilhar'),
        h('button', { class: `botao ${podeCompartilhar ? 'botao-secundario' : 'botao-primario'} botao-bloco`, type: 'button', onclick: baixar },
          icone('instalar', 20), 'Baixar imagem'),
        h('p', { class: 'pequeno' }, 'No formato de Status do WhatsApp e Stories do Instagram.'),
      ),
    ),
  );
}

/** Link "Compartilhar" para pôr nos cartões */
export const linkCompartilharCard = (id: string, texto = 'Compartilhar') =>
  h('a', { class: 'link-compartilhar', href: `#/cultura/card/${id}` }, icone('compartilhar', 18), texto);
