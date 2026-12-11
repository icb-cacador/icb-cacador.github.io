// Site público: as páginas já vêm com um texto básico; aqui completamos com os dados
// do banco (textos do site, horários, cultura e Pix) lidos pela função pública site_publico().
import '@fontsource/lora/latin-500.css';
import '@fontsource/lora/latin-500-italic.css';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-600.css';
import './site.css';
import qrcode from 'qrcode-generator';
import { codigoPix } from '../src/nucleos/base/pix';

interface Culto { titulo: string; descricao: string; dia_semana: number; horario: string; regra: string; local: string }
interface Cultura { tipo: string; titulo: string; subtitulo: string | null; texto: string | null; referencia: string | null }
interface Dados {
  igreja: { endereco?: string; mapa?: string; email?: string; whatsapp?: string; instagram?: string; youtube?: string;
    historia?: string; projetos?: { titulo: string; texto: string; link?: string }[] };
  cultura: Cultura[]; cultos: Culto[]; pix: { chave: string; recebedor: string; cidade: string } | null;
}

const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const $ = (nome: string) => [...document.querySelectorAll<HTMLElement>(`[data-site="${nome}"]`)];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...filhos: (Node | string | null)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const f of filhos) if (f != null) e.append(f);
  return e;
}
const hora = (h: string) => h.replace(/^0/, '').replace(':00', 'h').replace(':', 'h');
const paragrafos = (texto: string) => texto.split(/\n{2,}/).filter((p) => p.trim()).map((p) => el('p', {}, p.trim()));

// ---------------------------------------------------------------------
// Menu no celular
// ---------------------------------------------------------------------
const botaoMenu = document.querySelector<HTMLButtonElement>('.menu-botao');
botaoMenu?.addEventListener('click', () => {
  const aberto = botaoMenu.getAttribute('aria-expanded') === 'true';
  botaoMenu.setAttribute('aria-expanded', String(!aberto));
  document.body.classList.toggle('menu-aberto', !aberto);
});
document.querySelectorAll('.menu a').forEach((a) => a.addEventListener('click', () => {
  botaoMenu?.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('menu-aberto');
}));

// ---------------------------------------------------------------------
// Dados do banco
// ---------------------------------------------------------------------
async function carregar(): Promise<Dados | null> {
  const demo = import.meta.env.VITE_DEMO === '1';
  const url = demo ? `${location.origin}/demo` : (import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !chave) return null;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/site_publico`, {
      method: 'POST', headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    return r.ok ? ((await r.json()) as Dados) : null;
  } catch {
    return null;
  }
}

function preencher(d: Dados) {
  const ig = d.igreja ?? {};
  if (ig.endereco) $('endereco').forEach((e) => (e.textContent = ig.endereco!));
  if (ig.mapa) document.querySelectorAll<HTMLAnchorElement>('[data-site-href="mapa"]').forEach((a) => (a.href = ig.mapa!));

  // Contatos (rodapé e página de contato)
  const contatos: [string, string, string][] = [];
  if (ig.whatsapp) contatos.push(['WhatsApp', `https://wa.me/55${ig.whatsapp.replace(/\D/g, '').replace(/^55/, '')}`, ig.whatsapp]);
  if (ig.instagram) contatos.push(['Instagram', `https://instagram.com/${ig.instagram.replace(/^@/, '')}`, `@${ig.instagram.replace(/^@/, '')}`]);
  if (ig.youtube) contatos.push(['YouTube', ig.youtube, 'Canal no YouTube']);
  if (ig.email) contatos.push(['E-mail', `mailto:${ig.email}`, ig.email]);
  $('contatos').forEach((ul) => ul.replaceChildren(...contatos.map(([tipo, href, texto]) =>
    el('li', {}, el('span', { class: 'contato-tipo' }, tipo), el('a', { href, ...(href.startsWith('http') ? { target: '_blank', rel: 'noopener' } : {}) }, texto)))));

  // Horários
  if (d.cultos.length) {
    // Mesmo dia e horário (ex.: Celebração e Santa Ceia) ficam num cartão só
    const grupos = new Map<string, Culto[]>();
    for (const c of d.cultos) {
      const k = `${DIAS[c.dia_semana]} · ${hora(c.horario)}`;
      grupos.set(k, [...(grupos.get(k) ?? []), c]);
    }
    const regra = (c: Culto) => c.regra === 'primeira_do_mes' ? ' (1º domingo do mês)' : c.regra === 'exceto_primeira' ? ' (demais domingos)' : '';
    const linhas = [...grupos].map(([quando, cs]) =>
      el('li', {}, el('strong', {}, quando), ...cs.map((c) => el('span', {}, c.titulo + (cs.length > 1 ? regra(c) : '')))));
    $('cultos').forEach((ul) => ul.replaceChildren(...linhas.map((l) => l.cloneNode(true))));
  }

  // Cultura
  const doTipo = (t: string) => d.cultura.filter((c) => c.tipo === t);
  const visao = doTipo('visao')[0];
  if (visao?.texto) $('visao').forEach((p) => (p.textContent = visao.texto!));
  const vm = $('visao-missao')[0];
  if (vm) {
    vm.replaceChildren(...['visao', 'missao', 'declaracao'].flatMap((t) => doTipo(t)).map((c) =>
      el('article', { class: 'destaque' }, el('h2', {}, c.titulo), c.texto ? el('p', {}, c.texto) : null,
        c.referencia ? el('p', { class: 'pequeno' }, c.referencia) : null)));
  }
  const propositos = doTipo('proposito');
  if (propositos.length) {
    $('propositos').forEach((ul) => ul.replaceChildren(...propositos.map((c) =>
      el('li', {}, el('h3', {}, c.titulo), c.subtitulo ? el('p', {}, c.subtitulo) : null))));
    // No site, só o título e a frase de cada propósito (o texto completo, com público e compromisso, fica no app)
    $('propositos-bloco').forEach((s) => (s.hidden = false));
  }
  const valores = doTipo('valor');
  if (valores.length) {
    $('valores').forEach((ul) => ul.replaceChildren(...valores.map((c) =>
      el('li', {}, el('h3', {}, c.titulo), c.texto ? el('p', {}, c.texto) : null))));
    $('valores-bloco').forEach((s) => (s.hidden = false));
  }
  if (ig.historia?.trim()) {
    $('historia').forEach((s) => { s.replaceChildren(el('h2', {}, 'Nossa história'), ...paragrafos(ig.historia!)); s.hidden = false; });
  }
  if (ig.projetos?.length) {
    $('projetos').forEach((div) => div.replaceChildren(...ig.projetos!.map((p) =>
      el('article', { class: 'cartao' }, el('h3', {}, p.titulo), ...paragrafos(p.texto ?? ''),
        p.link ? el('a', { class: 'mais', href: p.link, target: '_blank', rel: 'noopener' }, 'Saiba mais →') : null))));
    $('projetos-bloco').forEach((s) => (s.hidden = false));
  }

  // Pix
  if (d.pix?.chave) {
    const codigo = codigoPix({ chave: d.pix.chave, recebedor: d.pix.recebedor, cidade: d.pix.cidade, identificador: 'SITE' });
    $('pix-chave').forEach((e) => (e.textContent = d.pix!.chave));
    $('pix-recebedor').forEach((e) => (e.textContent = `Recebedor: ${d.pix!.recebedor}`));
    document.querySelectorAll<HTMLElement>('[data-copiar="pix-codigo"]').forEach((b) => (b.dataset.valor = codigo));
    $('pix-qr').forEach((div) => {
      const qr = qrcode(0, 'M');
      qr.addData(codigo);
      qr.make();
      div.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    });
  }
}

// Copiar chave / Pix copia e cola
document.querySelectorAll<HTMLButtonElement>('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
  const valor = b.dataset.valor ?? $(b.dataset.copiar!)[0]?.textContent ?? '';
  if (!valor) return;
  try {
    await navigator.clipboard.writeText(valor);
    const antes = b.textContent;
    b.textContent = 'Copiado ✓';
    setTimeout(() => (b.textContent = antes), 2000);
  } catch { /* sem permissão: a pessoa copia à mão */ }
}));

void carregar().then((d) => {
  if (d) preencher(d);
  document.querySelectorAll('.carregando').forEach((e) => e.remove());
});
