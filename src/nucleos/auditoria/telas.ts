// Auditoria (ADM): quem alterou ou viu o quê, e quando.
import { h, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';

interface Registro {
  id: number;
  acao: string;
  tabela: string | null;
  registro_id: string | null;
  dados_antes: Record<string, unknown> | null;
  dados_depois: Record<string, unknown> | null;
  detalhe: string | null;
  criado_em: string;
  pessoa: { nome: string } | null;
}

const NOMES_TABELA: Record<string, string> = {
  pessoas: 'Pessoas',
  funcoes: 'Funções',
  permissoes: 'Permissões',
  configuracoes: 'Configurações',
  cultura_conteudos: 'Nossa Cultura',
  grupos: 'Grupos',
};
const NOMES_ACAO: Record<string, string> = { inserir: 'criou', alterar: 'alterou', excluir: 'excluiu', ver: 'viu' };

const POR_PAGINA = 50;

/** Lista só os campos que mudaram entre "antes" e "depois". */
export function camposAlterados(antes: Record<string, unknown> | null, depois: Record<string, unknown> | null) {
  if (!antes || !depois) return [];
  return Object.keys(depois)
    .filter((k) => k !== 'atualizado_em' && JSON.stringify(antes[k]) !== JSON.stringify(depois[k]))
    .map((k) => ({ campo: k, de: antes[k], para: depois[k] }));
}

export async function telaAuditoria(alvo: HTMLElement) {
  let pagina = 0;
  const lista = h('ol', { class: 'auditoria' });
  const mais = h('button', { class: 'botao botao-secundario botao-bloco', type: 'button' }, 'Carregar mais');
  const filtro = h('select', { 'aria-label': 'Filtrar por área' },
    h('option', { value: '' }, 'Todas as áreas'),
    Object.entries(NOMES_TABELA).map(([v, n]) => h('option', { value: v }, n)),
  );

  async function carregar(reiniciar = false) {
    if (reiniciar) {
      pagina = 0;
      trocar(lista);
    }
    mais.disabled = true;
    let q = supabase
      .from('auditoria')
      .select('id, acao, tabela, registro_id, dados_antes, dados_depois, detalhe, criado_em, pessoa:pessoas(nome)')
      .order('id', { ascending: false })
      .range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1);
    if (filtro.value) q = q.eq('tabela', filtro.value);
    const { data, error } = await q;
    mais.disabled = false;
    if (error) {
      lista.append(h('li', { class: 'erro' }, mensagemDeErro(error)));
      return;
    }
    const regs = (data ?? []) as unknown as Registro[];
    lista.append(...regs.map(itemAuditoria));
    if (!regs.length && pagina === 0) lista.append(h('li', { class: 'vazio' }, 'Nenhum registro.'));
    mais.hidden = regs.length < POR_PAGINA;
    pagina++;
  }

  filtro.addEventListener('change', () => carregar(true));
  mais.addEventListener('click', () => carregar());
  trocar(alvo, h('div', { class: 'filtros' }, filtro), lista, mais);
  await carregar(true);
}

function itemAuditoria(r: Registro) {
  const quando = new Date(r.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const quem = r.pessoa?.nome ?? 'Sistema';
  const alvoNome =
    (r.dados_depois?.nome as string) || (r.dados_depois?.titulo as string) ||
    (r.dados_antes?.nome as string) || (r.dados_antes?.titulo as string) || r.registro_id || '';
  const mudancas = camposAlterados(r.dados_antes, r.dados_depois);
  return h('li', { class: 'auditoria-item' },
    h('div', { class: 'linha' },
      h('strong', null, quem),
      h('time', { class: 'pequeno', datetime: r.criado_em }, quando),
    ),
    h('p', null,
      `${NOMES_ACAO[r.acao] ?? r.acao} · ${NOMES_TABELA[r.tabela ?? ''] ?? r.tabela ?? ''}`,
      alvoNome && h('span', { class: 'pequeno' }, ` — ${String(alvoNome).slice(0, 60)}`),
    ),
    r.detalhe && h('p', { class: 'pequeno' }, r.detalhe),
    mudancas.length > 0 && h('ul', { class: 'mudancas' },
      mudancas.map((m) => h('li', null, h('code', null, m.campo), ': ', fmt(m.de), ' → ', fmt(m.para))),
    ),
  );
}

const fmt = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return (s ?? '—').length > 80 ? s.slice(0, 80) + '…' : (s ?? '—');
};
