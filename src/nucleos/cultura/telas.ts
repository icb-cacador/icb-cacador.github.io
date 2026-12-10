// Telas do núcleo Cultura: "Nossa Cultura" e o editor de textos (Pastor/ADM).
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../base/dom';
import { pode } from '../base/sessao';
import { linkCompartilharCard } from './card';
import { carregarCultura, doTipo, salvarConteudo, type ConteudoCultura } from './dados';

function carregando(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando', role: 'status' }, 'Carregando…'));
}

export async function telaNossaCultura(alvo: HTMLElement) {
  carregando(alvo);
  let itens: ConteudoCultura[];
  try {
    itens = await carregarCultura();
  } catch (e) {
    trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
    return;
  }
  const um = (t: ConteudoCultura['tipo']) => doTipo(itens, t)[0];
  const visao = um('visao');
  const missao = um('missao');
  const declaracao = um('declaracao');

  trocar(alvo, 
    h('section', { class: 'cultura-topo' },
      h('img', { src: publico('logo.png'), alt: 'ICB Caçador', width: 96, height: 100 }),
      h('p', { class: 'slogan' }, 'Somos uma família para fazer parte e crescer'),
    ),

    pode('cultura', 'editar') &&
      h('a', { class: 'botao botao-secundario botao-bloco', href: '#/cultura/editar' }, icone('lapis', 18), 'Editar textos da cultura'),

    h('div', { class: 'grade-2' },
      visao && cartaoDestaque('Visão', visao.texto),
      missao && cartaoDestaque('Missão', missao.texto),
    ),
    visao && linkCompartilharCard(visao.id, 'Compartilhar visão e missão'),

    declaracao && h('section', { class: 'cartao' },
      h('h2', null, declaracao.titulo),
      h('p', { class: 'declaracao' }, destacarPalavras(declaracao.texto ?? '',
        ['Alcançar', 'conectá-las', 'crescer', 'ministério', 'missão', 'honrar'])),
    ),

    secao('Os cinco propósitos', 'A igreja existe para…',
      h('div', { class: 'propositos' },
        doTipo(itens, 'proposito').map((p) =>
          h('article', { class: 'proposito', style: `--cor:${p.cor ?? 'var(--destaque)'}` },
            h('h3', null, p.titulo),
            p.subtitulo && h('p', { class: 'proposito-sub' }, p.subtitulo),
            p.texto && h('p', null, p.texto),
            p.referencia && h('p', { class: 'referencia' }, p.referencia),
          ),
        ),
      ),
    ),

    secao('Seu crescimento pessoal', 'O Trilho',
      trilho(doTipo(itens, 'trilho_etapa')),
    ),

    secao('Valores inegociáveis', 'ALICERCE FORTE',
      acrostico(doTipo(itens, 'valor')),
      h('div', { class: 'lista-valores' },
        doTipo(itens, 'valor').map((v, i) =>
          h('details', { class: 'valor' },
            h('summary', null,
              h('span', { class: 'valor-num' }, String(i + 1)),
              h('span', { class: 'valor-titulo' }, v.titulo),
            ),
            h('p', null, v.texto ?? ''),
          ),
        ),
      ),
    ),

    secao('Características da nossa cultura', null,
      h('ol', { class: 'caracteristicas' },
        doTipo(itens, 'caracteristica').map((c) => h('li', null, c.titulo)),
      ),
    ),

    doTipo(itens, 'texto').length > 0 && secao('Nossa visão', null,
      doTipo(itens, 'texto').map((t) =>
        h('blockquote', { class: 'citacao' },
          h('strong', null, t.titulo),
          h('p', null, t.texto ?? ''),
          t.referencia && h('cite', null, t.referencia),
        ),
      ),
    ),

    doTipo(itens, 'prioridade').length > 0 && secao('Prioridades', null,
      h('ul', { class: 'prioridades' },
        doTipo(itens, 'prioridade').map((p) => h('li', null, h('strong', null, p.titulo), ' — ', p.texto ?? '')),
      ),
    ),
  );
}

/** Letras iniciais dos valores, em duas palavras: ALICERCE (8) + FORTE (5). */
function acrostico(valores: ConteudoCultura[]) {
  const letras = valores.map((v) => (v.subtitulo || v.titulo[0]).toUpperCase());
  const palavra = (ls: string[]) => h('div', { class: 'acrostico-palavra' }, ls.map((l) => h('span', null, l)));
  return h('div', { class: 'acrostico', 'aria-hidden': 'true' }, palavra(letras.slice(0, 8)), palavra(letras.slice(8)));
}

function cartaoDestaque(rotulo: string, texto: string | null) {
  return h('section', { class: 'cartao cartao-azul' },
    h('p', { class: 'rotulo' }, rotulo),
    h('p', { class: 'frase-grande' }, texto ?? ''),
  );
}

function secao(titulo: string, subtitulo: string | null, ...conteudo: (Node | Node[] | false | null)[]) {
  return h('section', { class: 'secao' },
    h('header', null,
      subtitulo && h('p', { class: 'rotulo' }, subtitulo),
      h('h2', null, titulo),
    ),
    ...conteudo,
  );
}

/** Coloca em negrito as palavras-chave da declaração de propósitos. */
function destacarPalavras(texto: string, palavras: string[]): Node[] {
  const re = new RegExp(`(${palavras.join('|')})`, 'gi');
  return texto.split(re).map((parte) =>
    palavras.some((p) => p.toLowerCase() === parte.toLowerCase())
      ? h('strong', null, parte)
      : document.createTextNode(parte),
  );
}

/** Mapa visual do Trilho: 4 etapas + centro "Adorar a Deus". */
function trilho(etapas: ConteudoCultura[]) {
  const centro = etapas.find((e) => e.ordem === 5) ?? etapas[etapas.length - 1];
  const passos = etapas.filter((e) => e !== centro);
  return h('div', { class: 'trilho' },
    h('ol', { class: 'trilho-passos' },
      passos.map((e, i) =>
        h('li', { class: 'trilho-passo', style: `--cor:${e.cor ?? 'var(--destaque)'}` },
          h('span', { class: 'trilho-numero' }, String(i + 1)),
          h('div', null,
            h('h3', null, e.titulo),
            e.subtitulo && h('p', { class: 'proposito-sub' }, e.subtitulo),
            e.texto && h('p', { class: 'pequeno' }, e.texto),
          ),
        ),
      ),
    ),
    centro && h('div', { class: 'trilho-centro', style: `--cor:${centro.cor ?? 'var(--destaque)'}` },
      h('strong', null, centro.titulo),
      centro.texto && h('p', { class: 'pequeno' }, centro.texto),
    ),
  );
}

// ---------------------------------------------------------------------
// Editor (Pastor/ADM): salva automaticamente ao sair de cada campo
// ---------------------------------------------------------------------
const NOMES_TIPO: Record<ConteudoCultura['tipo'], string> = {
  visao: 'Visão',
  missao: 'Missão',
  declaracao: 'Declaração de propósitos',
  proposito: 'Os cinco propósitos',
  trilho_etapa: 'Trilho (texto da tela)',
  valor: 'Valores — ALICERCE FORTE',
  caracteristica: 'Características da cultura',
  texto: 'Textos bíblicos da visão',
  prioridade: 'Prioridades',
};

export async function telaEditarCultura(alvo: HTMLElement) {
  carregando(alvo);
  let itens: ConteudoCultura[];
  try {
    itens = await carregarCultura(true);
  } catch (e) {
    trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
    return;
  }
  const tipos = Object.keys(NOMES_TIPO) as ConteudoCultura['tipo'][];
  trocar(alvo, 
    h('p', { class: 'ajuda' }, 'As alterações são salvas automaticamente quando você sai do campo. Tudo fica registrado na auditoria.'),
    ...tipos.map((tipo) =>
      h('details', { class: 'cartao editor-grupo' },
        h('summary', null, h('strong', null, NOMES_TIPO[tipo]), ` (${doTipo(itens, tipo).length})`),
        ...doTipo(itens, tipo).map(editorItem),
      ),
    ),
  );
}

function editorItem(item: ConteudoCultura) {
  const status = h('span', { class: 'status-salvo', 'aria-live': 'polite' });
  const salvar = async (campo: keyof ConteudoCultura, valor: unknown) => {
    if ((item as unknown as Record<string, unknown>)[campo] === valor) return;
    status.textContent = 'Salvando…';
    try {
      await salvarConteudo(item.id, { [campo]: valor } as Partial<ConteudoCultura>);
      (item as unknown as Record<string, unknown>)[campo] = valor;
      status.textContent = 'Salvo ✓';
    } catch (e) {
      status.textContent = '';
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  const campoTexto = (rotulo: string, campo: 'titulo' | 'subtitulo' | 'referencia', obrigatorio = false) =>
    h('label', { class: 'campo' }, rotulo,
      h('input', {
        type: 'text',
        value: item[campo] ?? '',
        required: obrigatorio,
        onchange: (ev: Event) => {
          const v = (ev.target as HTMLInputElement).value.trim();
          if (obrigatorio && !v) return avisar('Este campo não pode ficar vazio.', 'erro');
          salvar(campo, v || null);
        },
      }),
    );
  const area = h('textarea', {
    rows: 3,
    onchange: (ev: Event) => salvar('texto', (ev.target as HTMLTextAreaElement).value.trim() || null),
  });
  area.value = item.texto ?? '';
  return h('div', { class: 'editor-item' },
    campoTexto('Título', 'titulo', true),
    !['caracteristica', 'visao', 'missao', 'declaracao'].includes(item.tipo) && campoTexto('Subtítulo', 'subtitulo'),
    item.tipo !== 'caracteristica' && h('label', { class: 'campo' }, 'Texto', area),
    ['texto', 'proposito'].includes(item.tipo) && campoTexto('Referência bíblica', 'referencia'),
    h('div', { class: 'linha' },
      h('label', { class: 'checkbox' },
        h('input', {
          type: 'checkbox',
          checked: item.ativo,
          onchange: (ev: Event) => salvar('ativo', (ev.target as HTMLInputElement).checked),
        }),
        'Visível no app',
      ),
      status,
    ),
  );
}
