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
  igreja: { endereco?: string; mapa?: string; email?: string; whatsapp?: string; instagram?: string; facebook?: string; youtube?: string;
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
// Chama uma função pública do banco. Erro do banco vira mensagem para a pessoa.
async function rpc<T>(nome: string, corpo: Record<string, unknown> = {}): Promise<T> {
  const demo = import.meta.env.VITE_DEMO === '1';
  const url = demo ? `${location.origin}/demo` : (import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !chave) throw new Error('Site sem conexão com o banco.');
  const r = await fetch(`${url}/rest/v1/rpc/${nome}`, {
    method: 'POST', headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const texto = await r.text();
  if (!r.ok) {
    let msg = 'Não deu certo agora. Tente de novo em instantes.';
    try { const e = JSON.parse(texto) as { message?: string; code?: string }; if (e.message && e.code === 'P0001') msg = e.message; } catch { /* mensagem padrão */ }
    throw new Error(msg);
  }
  return (texto ? JSON.parse(texto) : null) as T;
}

async function carregar(): Promise<Dados | null> {
  try { return await rpc<Dados>('site_publico'); } catch { return null; }
}

function preencher(d: Dados) {
  const ig = d.igreja ?? {};
  if (ig.endereco) $('endereco').forEach((e) => (e.textContent = ig.endereco!));
  if (ig.endereco) $('mapa-embutido').forEach((f) => ((f as HTMLIFrameElement).src =
    `https://www.google.com/maps?q=${encodeURIComponent(ig.endereco!.replace(/\s*·\s*/g, ', ').replace(/\s*–\s*/g, ' - '))}&z=16&output=embed`));
  if (ig.mapa) document.querySelectorAll<HTMLAnchorElement>('[data-site-href="mapa"]').forEach((a) => (a.href = ig.mapa!));

  // Contatos (rodapé e página de contato)
  const contatos: [string, string, string][] = [];
  if (ig.whatsapp) contatos.push(['WhatsApp', `https://wa.me/55${ig.whatsapp.replace(/\D/g, '').replace(/^55/, '')}`, ig.whatsapp]);
  if (ig.instagram) contatos.push(['Instagram', `https://instagram.com/${ig.instagram.replace(/^@/, '')}`, `@${ig.instagram.replace(/^@/, '')}`]);
  if (ig.facebook) contatos.push(['Facebook', `https://facebook.com/${ig.facebook.replace(/^@/, '')}`, `/${ig.facebook.replace(/^@/, '')}`]);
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
      el('li', {}, el('strong', {}, quando), el('span', {}, cs.map((c) => c.titulo + (cs.length > 1 ? regra(c) : '')).join(' · '))));
    $('cultos').forEach((ul) => ul.replaceChildren(...linhas.map((l) => l.cloneNode(true))));
  }

  // Cultura
  const doTipo = (t: string) => d.cultura.filter((c) => c.tipo === t);
  const vm = $('visao-missao')[0];
  if (vm) {
    vm.replaceChildren(...['visao', 'missao'].flatMap((t) => doTipo(t)).map((c) =>
      el('article', { class: 'destaque' }, el('p', { class: 'destaque-rotulo' }, c.titulo), c.texto ? el('p', { class: 'destaque-texto' }, c.texto) : null)));
  }
  const declaracao = doTipo('declaracao')[0];
  if (declaracao?.texto) $('declaracao').forEach((b) => {
    b.replaceChildren(el('p', { class: 'destaque-rotulo' }, declaracao.titulo), el('p', {}, declaracao.texto!));
    b.hidden = false;
  });
  const propositos = doTipo('proposito');
  if (propositos.length) {
    // No site, só o título e a frase de cada propósito (o texto completo, com público e compromisso, fica no app)
    $('propositos').forEach((ol) => ol.replaceChildren(...propositos.map((c, i) =>
      el('li', {}, el('span', { class: 'proposito-num' }, String(i + 1)), el('h3', {}, c.titulo),
        c.subtitulo ? el('p', {}, c.subtitulo.replace(/\p{Lu}{2,}/gu, (m) => m[0] + m.slice(1).toLowerCase())) : null))));
    $('propositos-bloco').forEach((s) => (s.hidden = false));
  }
  const valores = doTipo('valor');
  if (valores.length) {
    // Os valores formam um acróstico (a letra fica no subtítulo)
    const letra = (c: Cultura) => (c.subtitulo?.trim() || c.titulo[0]).slice(0, 1).toUpperCase();
    $('valores').forEach((ul) => ul.replaceChildren(...valores.map((c) =>
      el('li', {}, el('span', { class: 'valor-letra', 'aria-hidden': 'true' }, letra(c)),
        el('div', {}, el('h3', {}, c.titulo), c.texto ? el('p', {}, c.texto) : null)))));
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

// ---------------------------------------------------------------------
// Formulário em janela (inscrição em evento, quero participar de um grupo)
// ---------------------------------------------------------------------
interface Campo { nome: string; rotulo: string; tipo?: string; obrigatorio?: boolean; valor?: string; extra?: Record<string, string>; opcoes?: [string, string][] }
function abrirFormulario(o: { titulo: string; subtitulo?: string; campos: Campo[]; botao: string; enviar: (v: Record<string, string>) => Promise<void>; sucesso: string }) {
  const erro = el('p', { class: 'form-erro', role: 'alert' });
  const campos = o.campos.map((c) => {
    const input = c.opcoes
      ? el('select', { name: c.nome, ...(c.obrigatorio ? { required: '' } : {}) }, ...c.opcoes.map(([v, r]) => el('option', { value: v, ...(v === (c.valor ?? '') ? { selected: '' } : {}) }, r)))
      : el('input', { name: c.nome, type: c.tipo ?? 'text', ...(c.obrigatorio ? { required: '' } : {}), ...(c.valor ? { value: c.valor } : {}), ...(c.extra ?? {}) });
    return el('label', { class: 'form-campo' }, el('span', {}, c.rotulo), input);
  });
  const robo = el('input', { name: 'site', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', class: 'pular' });
  const aceite = el('input', { type: 'checkbox', name: 'aceite', required: '' });
  const enviar = el('button', { class: 'botao', type: 'submit' }, o.botao);
  const form = el('form', { class: 'form-site', method: 'dialog' },
    el('h2', {}, o.titulo), o.subtitulo ? el('p', { class: 'pequeno' }, o.subtitulo) : null,
    ...campos, robo,
    el('label', { class: 'form-aceite' }, aceite, el('span', {}, 'Li e concordo com a ', el('a', { href: '/privacidade.html', target: '_blank' }, 'Política de Privacidade'), '.')),
    erro,
    el('div', { class: 'botoes' }, enviar, el('button', { class: 'botao botao-contorno-escuro', type: 'button', value: 'fechar' }, 'Fechar')));
  const dialogo = el('dialog', { class: 'janela' }, form);
  form.querySelector('[value="fechar"]')!.addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('close', () => dialogo.remove());
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    erro.textContent = '';
    const v = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, String(x)]));
    enviar.setAttribute('disabled', ''); enviar.textContent = 'Enviando…';
    try {
      await o.enviar(v);
      form.replaceChildren(el('h2', {}, 'Pronto! ✓'), el('p', {}, o.sucesso),
        el('div', { class: 'botoes' }, el('button', { class: 'botao', type: 'button', onclick: '' }, 'Fechar')));
      form.querySelector('button')!.addEventListener('click', () => dialogo.close());
    } catch (e) {
      erro.textContent = (e as Error).message;
      enviar.removeAttribute('disabled'); enviar.textContent = o.botao;
    }
  });
  document.body.append(dialogo);
  dialogo.showModal();
  (campos[0]?.querySelector('input, select') as HTMLElement | null)?.focus();
}

// ---------------------------------------------------------------------
// Agenda: próximos eventos (página inicial e /agenda/)
// ---------------------------------------------------------------------
interface Evento { id: string; titulo: string; descricao: string; local: string; inicio: string; fim: string; inscricoes: boolean;
  inscricao_aberta: boolean; pelo_site: boolean; esgotado: boolean; vagas_restantes: number | null; inscricao_ate: string | null }
const FUSO = 'America/Sao_Paulo';
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, ...o }).format(new Date(iso));
const diaDe = (iso: string) => fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' });
const horaDe = (iso: string) => hora(fmt(iso, { hour: '2-digit', minute: '2-digit' }));

function quandoEvento(e: Evento) {
  const mesmoDia = diaDe(e.inicio) === diaDe(e.fim);
  const dia = fmt(e.inicio, { weekday: 'long', day: 'numeric', month: 'long' });
  return mesmoDia
    ? `${dia[0].toUpperCase()}${dia.slice(1)} · ${horaDe(e.inicio)} às ${horaDe(e.fim)}`
    : `De ${fmt(e.inicio, { day: 'numeric', month: 'long' })}, ${horaDe(e.inicio)}, a ${fmt(e.fim, { day: 'numeric', month: 'long' })}, ${horaDe(e.fim)}`;
}

function cartaoEvento(e: Evento) {
  let acao: HTMLElement | null = null;
  if (e.inscricoes) {
    if (e.esgotado) acao = el('span', { class: 'selo-site' }, 'Vagas esgotadas');
    else if (!e.inscricao_aberta) acao = el('span', { class: 'selo-site' }, 'Inscrições encerradas');
    else if (e.pelo_site) {
      acao = el('button', { class: 'botao', type: 'button' }, 'Quero me inscrever');
      acao.addEventListener('click', () => abrirFormulario({
        titulo: e.titulo, subtitulo: quandoEvento(e), botao: 'Confirmar inscrição',
        sucesso: `Sua inscrição em ${e.titulo} está feita. Te esperamos lá!`,
        campos: [
          { nome: 'nome', rotulo: 'Nome completo', obrigatorio: true, extra: { autocomplete: 'name', maxlength: '120' } },
          { nome: 'celular', rotulo: 'Celular (WhatsApp)', tipo: 'tel', obrigatorio: true, extra: { autocomplete: 'tel', placeholder: '(49) 99999-9999' } },
          { nome: 'email', rotulo: 'E-mail', tipo: 'email', obrigatorio: true, extra: { autocomplete: 'email' } },
          { nome: 'quantidade', rotulo: 'Quantas pessoas vão (contando você)', obrigatorio: true, valor: '1',
            opcoes: Array.from({ length: Math.min(10, e.vagas_restantes ?? 10) }, (_, i) => [String(i + 1), String(i + 1)] as [string, string]) },
        ],
        enviar: async (v) => {
          await rpc('inscrever_site', { p_evento: e.id, p_dados: { ...v, aceite: v.aceite === 'on' } });
          carregarEventos();
        },
      }));
    } else {
      acao = el('a', { class: 'botao', href: `https://app.icbcacador.com.br/#/agenda/${e.id}` }, 'Inscrever-se pelo app');
    }
  }
  return el('article', { class: 'evento' },
    el('div', { class: 'evento-data', 'aria-hidden': 'true' },
      el('span', { class: 'evento-dia' }, fmt(e.inicio, { day: 'numeric' })),
      el('span', { class: 'evento-mes' }, fmt(e.inicio, { month: 'short' }).replace('.', ''))),
    el('div', { class: 'evento-corpo' },
      el('h3', {}, e.titulo),
      el('p', { class: 'evento-quando' }, quandoEvento(e)),
      e.local ? el('p', { class: 'evento-local' }, e.local) : null,
      ...paragrafos(e.descricao ?? ''),
      e.inscricoes && e.vagas_restantes != null && e.inscricao_aberta && !e.esgotado
        ? el('p', { class: 'pequeno' }, `Restam ${e.vagas_restantes} vaga${e.vagas_restantes === 1 ? '' : 's'}.`) : null,
      acao ? el('div', { class: 'botoes' }, acao) : null));
}

async function carregarEventos() {
  const alvos = $('eventos');
  if (!alvos.length) return;
  let eventos: Evento[] = [];
  try { eventos = await rpc<Evento[]>('site_agenda'); } catch { /* sem eventos */ }
  alvos.forEach((div) => {
    const limite = Number(div.dataset.limite ?? 0) || eventos.length;
    div.replaceChildren(...(eventos.length
      ? eventos.slice(0, limite).map(cartaoEvento)
      : [el('p', { class: 'vazio' }, 'Nenhum evento especial nas próximas semanas. Os cultos e encontros semanais estão acima — venha!')]));
  });
  $('eventos-bloco').forEach((s) => (s.hidden = eventos.length === 0));
}

// ---------------------------------------------------------------------
// Grupos da Casa: lista por bairro e mapa aproximado (um círculo por bairro)
// ---------------------------------------------------------------------
interface Grupo { id: string; perfil: string | null; dia_semana: number | null; horario: string | null; status: string; bairro_id: string | null; bairro: string | null; lat: number | null; lng: number | null }
const PERFIS: Record<string, string> = { homens: 'Homens', mulheres: 'Mulheres', jovens: 'Jovens', casais: 'Casais', diamante: 'Diamante (60+)', misto: 'Para todos' };

function queroGrupo(bairroId = '', bairro = '') {
  abrirFormulario({
    titulo: 'Quero participar de um Grupo da Casa', botao: 'Enviar',
    subtitulo: bairro ? `Bairro ${bairro}. Alguém do Ministério Raízes vai falar com você pelo WhatsApp.` : 'Alguém do Ministério Raízes vai falar com você pelo WhatsApp.',
    sucesso: 'Recebemos o seu contato. Em breve alguém da igreja vai te chamar pelo WhatsApp.',
    campos: [
      { nome: 'nome', rotulo: 'Nome', obrigatorio: true, extra: { autocomplete: 'name', maxlength: '120' } },
      { nome: 'celular', rotulo: 'Celular (WhatsApp)', tipo: 'tel', obrigatorio: true, extra: { autocomplete: 'tel', placeholder: '(49) 99999-9999' } },
      { nome: 'bairro_id', rotulo: 'Bairro onde você mora', valor: bairroId, opcoes: [['', 'Escolha o bairro'], ...bairros] },
    ],
    enviar: (v) => rpc('registrar_visitante', { p_dados: { ...v, quer_gc: true, aceite: v.aceite === 'on', como_conheceu: 'Site da igreja' } }),
  });
}
let bairros: [string, string][] = [];

async function carregarGrupos() {
  const lista = $('grupos')[0];
  document.querySelectorAll<HTMLElement>('[data-quero-grupo]').forEach((b) => b.addEventListener('click', () => queroGrupo()));
  if (!lista) return;
  let grupos: Grupo[] = [];
  try {
    [grupos, bairros] = await Promise.all([
      rpc<Grupo[]>('site_grupos'),
      rpc<{ id: string; nome: string }[]>('site_bairros').then((b) => b.map((x) => [x.id, x.nome] as [string, string])),
    ]);
  } catch { /* sem grupos */ }
  const comBairro = grupos.filter((g) => g.bairro);
  if (!comBairro.length) {
    lista.replaceChildren(el('li', { class: 'vazio' }, 'Em breve os grupos aparecem aqui, por bairro. Enquanto isso, deixe seu contato que a gente te indica um grupo.'));
  } else {
    const porBairro = new Map<string, Grupo[]>();
    for (const g of comBairro) porBairro.set(g.bairro!, [...(porBairro.get(g.bairro!) ?? []), g]);
    lista.replaceChildren(...[...porBairro].map(([bairro, gs]) => el('li', { class: 'grupo-bairro', id: `bairro-${gs[0].bairro_id}` },
      el('h3', {}, bairro),
      ...gs.map((g) => el('p', { class: 'grupo-linha' },
        el('strong', {}, g.perfil ? PERFIS[g.perfil] ?? 'Para todos' : 'Para todos'),
        el('span', {}, [g.dia_semana != null ? DIAS[g.dia_semana] : null, g.horario ? hora(g.horario) : null].filter(Boolean).join(' · ') || 'Dia a combinar'),
        g.status === 'multiplicando' ? el('span', { class: 'selo-site' }, 'Multiplicando') : null)),
      (() => { const b = el('button', { class: 'botao-texto', type: 'button' }, 'Quero participar →'); b.addEventListener('click', () => queroGrupo(gs[0].bairro_id ?? '', bairro)); return b; })())));
  }
  // Mapa (carrega a biblioteca só nesta página)
  const caixa = $('mapa-grupos')[0];
  if (!caixa) return;
  const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  const mapa = L.map(caixa, { scrollWheelZoom: false, attributionControl: true }).setView([-26.778, -51.008], 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mapa);
  const pontos: [number, number][] = [];
  const vistos = new Set<string>();
  for (const g of comBairro) {
    if (g.lat == null || g.lng == null || vistos.has(g.bairro!)) continue;
    vistos.add(g.bairro!);
    const n = comBairro.filter((x) => x.bairro === g.bairro).length;
    pontos.push([g.lat, g.lng]);
    L.circle([g.lat, g.lng], { radius: 450, color: '#1f4f52', weight: 2, fillColor: '#2f6f73', fillOpacity: 0.3 })
      .addTo(mapa)
      .bindTooltip(`${g.bairro} · ${n} grupo${n > 1 ? 's' : ''}`)
      .on('click', () => document.getElementById(`bairro-${g.bairro_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }
  if (pontos.length > 1) mapa.fitBounds(L.latLngBounds(pontos).pad(0.3), { maxZoom: 14 });
  else if (pontos.length === 1) mapa.setView(pontos[0], 14);
}

void carregar().then((d) => {
  if (d) preencher(d);
  document.querySelectorAll('.carregando').forEach((e) => e.remove());
});
void carregarEventos();
void carregarGrupos();
