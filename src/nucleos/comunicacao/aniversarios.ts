// Aniversariantes: card do Início, página do mês (filtro por grupo), PDF para imprimir/compartilhar
// e a configuração de quem recebe a notificação das 08:00 (pastores/ADM).
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../base/dom';
import { estado, pode, recarregarPessoa } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';

interface Aniversariante {
  pessoa_id: string; nome: string; foto_url: string | null; data: string; hoje: boolean; grupos: string | null; celular: string | null;
}
interface GrupoFiltro { id: string; nome: string; tipo: string }

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const TIPOS: Record<string, string> = { rede: 'Rede', supervisao: 'Supervisão', grupo_da_casa: 'GC', ministerio: 'Ministério' };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dataLocal = (s: string) => new Date(`${s}T12:00:00`);
const diaMes = (s: string) => s.slice(8, 10) + '/' + s.slice(5, 7);
const diaSemana = (s: string) => dataLocal(s).toLocaleDateString('pt-BR', { weekday: 'long' });
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

async function buscar(de: Date, dias: number, grupos: string[] = []): Promise<Aniversariante[]> {
  const { data, error } = await supabase.rpc('aniversariantes', { p_de: iso(de), p_dias: dias, p_grupos: grupos.length ? grupos : null });
  if (error) throw error;
  return (data ?? []) as Aniversariante[];
}

/** Link do WhatsApp com uma mensagem pronta (só quando o telefone pode ser visto). */
function whatsapp(a: Aniversariante) {
  const digitos = (a.celular ?? '').replace(/\D/g, '');
  if (digitos.length < 10) return null;
  const numero = digitos.length <= 11 ? '55' + digitos : digitos;
  const texto = `Feliz aniversário, ${a.nome.split(' ')[0]}! 🎉 Que Deus te abençoe muito neste novo ano de vida.`;
  return h('a', { class: 'botao botao-secundario botao-pequeno', href: `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`, target: '_blank', rel: 'noopener' },
    'Mandar parabéns');
}

function itemAniversariante(a: Aniversariante, comData = true) {
  const detalhes = [a.hoje ? 'Hoje! 🎉' : comData ? `${diaMes(a.data)} · ${diaSemana(a.data)}` : '', a.grupos ?? ''].filter(Boolean).join(' · ');
  return h('li', { class: `aniversariante${a.hoje ? ' aniversariante-hoje' : ''}` },
    avatar({ nome: a.nome, foto_url: a.foto_url }, 40),
    h('div', null,
      h('strong', null, a.nome),
      detalhes && h('small', { class: 'pequeno' }, detalhes)),
    a.hoje && whatsapp(a));
}

/** Card do Início: aniversariantes de hoje e dos próximos 7 dias. */
export async function cartaoAniversariantesInicio(): Promise<HTMLElement | null> {
  const lista = await buscar(new Date(), 7);
  if (!lista.length) return null;
  const hoje = lista.filter((a) => a.hoje);
  const proximos = lista.filter((a) => !a.hoje).slice(0, Math.max(0, 4 - hoje.length));
  return h('section', { class: 'cartao cartao-aniversarios' },
    h('div', { class: 'linha' },
      h('h2', { class: 'titulo-secao' }, '🎂 Aniversariantes'),
      h('a', { href: '#/aniversariantes', class: 'pequeno' }, 'Ver o mês →')),
    h('ul', { class: 'lista-aniversariantes' }, [...hoje, ...proximos].map((a) => itemAniversariante(a))),
  );
}

async function gruposParaFiltro(): Promise<GrupoFiltro[]> {
  const { data } = await supabase.from('grupos').select('id, nome, tipo').eq('ativo', true)
    .in('tipo', ['rede', 'supervisao', 'grupo_da_casa', 'ministerio']).order('nome');
  const ordem = ['rede', 'supervisao', 'grupo_da_casa', 'ministerio'];
  return ((data ?? []) as GrupoFiltro[]).sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo) || a.nome.localeCompare(b.nome));
}

/** Folha para imprimir ou salvar em PDF (pelo "Imprimir" do celular/computador). */
function imprimir(mesNome: string, ano: number, filtro: string, lista: Aniversariante[]) {
  const porDia = new Map<string, Aniversariante[]>();
  for (const a of lista) porDia.set(a.data, [...(porDia.get(a.data) ?? []), a]);
  const folha = h('div', { class: 'folha-impressao folha-aniversarios' },
    h('header', null,
      h('img', { src: publico('logo.png'), alt: '' }),
      h('div', null,
        h('p', { class: 'folha-rotulo' }, 'Aniversariantes'),
        h('h1', null, `${mesNome} `, h('span', null, String(ano))),
        h('p', { class: 'folha-filtro' }, `${filtro} · ${lista.length} aniversariante${lista.length === 1 ? '' : 's'}`))),
    lista.length
      ? h('div', { class: 'folha-dias' }, [...porDia.entries()].map(([dia, pessoas]) => h('section', { class: 'folha-dia' },
          h('div', { class: 'folha-data' }, h('strong', null, dia.slice(8, 10)), h('small', null, diaSemana(dia).replace('-feira', ''))),
          h('ul', null, pessoas.map((a) => h('li', null, h('span', null, a.nome), a.grupos && h('small', null, a.grupos)))))))
      : h('p', null, 'Nenhum aniversariante neste mês.'),
    h('footer', null, h('span', null, 'Igreja Casa da Bênção Caçador'), h('span', null, `Gerado em ${new Date().toLocaleDateString('pt-BR')}`)),
  );
  document.querySelectorAll('.folha-impressao').forEach((f) => f.remove());
  document.body.appendChild(folha);
  document.documentElement.classList.add('modo-impressao');
  // No celular o "afterprint" chega antes de a impressão ser montada: a folha só sai quando a pessoa muda de tela.
  window.addEventListener('hashchange', () => { folha.remove(); document.documentElement.classList.remove('modo-impressao'); }, { once: true });
  const img = folha.querySelector('img')!;
  const ir = () => setTimeout(() => window.print(), 100);
  if (img.complete) ir(); else { img.onload = ir; img.onerror = ir; }
}

function configuracaoNotificacao() {
  const cfg = (estado.config.aniversarios ?? { publico: 'gc_lideranca', parabens: true }) as { publico: string; parabens: boolean };
  const status = h('small', { class: 'pequeno' });
  const opcoes: [string, string][] = [
    ['gc_lideranca', 'O Grupo da Casa da pessoa e a liderança dela'],
    ['lideranca', 'Só a liderança (líder, colíder, supervisão e pastores)'],
    ['todos', 'A igreja toda (um aviso com todos do dia)'],
    ['ninguem', 'Ninguém'],
  ];
  let publico = cfg.publico;
  const parabens = h('input', { type: 'checkbox', checked: cfg.parabens !== false });
  const salvar = async () => {
    status.textContent = 'Salvando…';
    const { error } = await supabase.rpc('configurar_aniversarios', { p_publico: publico, p_parabens: parabens.checked });
    if (error) { status.textContent = ''; return avisar(mensagemDeErro(error), 'erro'); }
    status.textContent = 'Salvo ✓';
    void recarregarPessoa();
  };
  parabens.addEventListener('change', salvar);
  return h('details', { class: 'cartao config-aniversarios' },
    h('summary', null, 'Notificação de aniversário'),
    h('p', { class: 'ajuda' }, 'Todo dia às 08:00. Cada pessoa ainda pode desligar em Configurações.'),
    h('div', { class: 'opcoes', role: 'radiogroup', 'aria-label': 'Quem recebe' },
      opcoes.map(([valor, rotulo]) => h('label', { class: 'opcao' },
        h('input', { type: 'radio', name: 'aniv-publico', value: valor, checked: publico === valor,
          onchange: () => { publico = valor; void salvar(); } }),
        rotulo))),
    h('label', { class: 'checkbox' }, parabens, 'O aniversariante recebe uma mensagem de parabéns'),
    status,
  );
}

export async function telaAniversariantes(alvo: HTMLElement) {
  const agora = new Date();
  let mes = agora.getMonth();
  let ano = agora.getFullYear();
  const escolhidos = new Set<string>();
  const titulo = h('h2', { class: 'mes-titulo' });
  const lista = h('div', { class: 'aniversarios-mes' });
  const filtroResumo = h('small', { class: 'pequeno' });
  const grupos = await gruposParaFiltro().catch(() => [] as GrupoFiltro[]);
  let atual: Aniversariante[] = [];

  const descricaoFiltro = () => escolhidos.size
    ? grupos.filter((g) => escolhidos.has(g.id)).map((g) => g.nome).join(', ')
    : 'Todos os grupos';
  const desenhar = async () => {
    titulo.textContent = `${MESES[mes]} de ${ano}`;
    filtroResumo.textContent = descricaoFiltro();
    trocar(lista, h('div', { class: 'carregando' }, 'Carregando…'));
    try {
      const inicio = new Date(ano, mes, 1);
      const dias = new Date(ano, mes + 1, 0).getDate() - 1;
      atual = await buscar(inicio, dias, [...escolhidos]);
      if (!atual.length) return trocar(lista, h('section', { class: 'cartao' }, h('p', null, 'Nenhum aniversariante neste mês.')));
      const porDia = new Map<string, Aniversariante[]>();
      for (const a of atual) porDia.set(a.data, [...(porDia.get(a.data) ?? []), a]);
      trocar(lista, h('section', { class: 'cartao' },
        h('p', { class: 'pequeno' }, `${atual.length} aniversariante${atual.length === 1 ? '' : 's'}`),
        [...porDia.entries()].map(([dia, pessoas]) => h('div', { class: 'aniversario-dia' },
          h('p', { class: 'rotulo' }, `${diaMes(dia)} · ${maiuscula(diaSemana(dia))}`),
          h('ul', { class: 'lista-aniversariantes' }, pessoas.map((a) => itemAniversariante(a, false)))))));
    } catch (e) {
      trocar(lista, h('p', { class: 'erro' }, mensagemDeErro(e)));
    }
  };
  const mudarMes = (delta: number) => {
    mes += delta;
    if (mes < 0) { mes = 11; ano--; }
    if (mes > 11) { mes = 0; ano++; }
    void desenhar();
  };

  const filtro = grupos.length > 0 && h('details', { class: 'cartao filtro-grupos' },
    h('summary', null, 'Filtrar por grupo · ', filtroResumo),
    h('div', { class: 'opcoes-grupos' }, grupos.map((g) => h('label', { class: 'checkbox' },
      h('input', { type: 'checkbox', onchange: (e: Event) => {
        if ((e.target as HTMLInputElement).checked) escolhidos.add(g.id); else escolhidos.delete(g.id);
        void desenhar();
      } }),
      `${TIPOS[g.tipo] ?? ''} · ${g.nome}`))));

  trocar(alvo,
    h('div', { class: 'linha navegar-mes' },
      h('button', { class: 'botao botao-secundario botao-icone', type: 'button', 'aria-label': 'Mês anterior', onclick: () => mudarMes(-1) }, '‹'),
      titulo,
      h('button', { class: 'botao botao-secundario botao-icone', type: 'button', 'aria-label': 'Próximo mês', onclick: () => mudarMes(1) }, '›')),
    filtro,
    h('button', { class: 'botao botao-secundario', type: 'button',
      onclick: () => imprimir(MESES[mes], ano, descricaoFiltro(), atual) },
      icone('ficha', 18), 'Gerar PDF'),
    h('p', { class: 'ajuda' }, 'Abre a impressão: escolha "Salvar como PDF" para guardar ou compartilhar.'),
    lista,
    pode('aniversarios', 'configurar') && configuracaoNotificacao(),
  );
  await desenhar();
}
