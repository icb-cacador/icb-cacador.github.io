// Pedidos de oração: para a igreja toda (membros) ou só para a liderança, com opção de anônimo
// (pastores e ADM sempre veem o nome) e o botão "Orei por você".
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';

interface Pedido {
  id: string; texto: string; visibilidade: 'igreja' | 'lideranca'; anonimo: boolean; autor: string | null; autor_foto: string | null;
  meu: boolean; oculto: boolean; encerrado: boolean; criado_em: string; total: number; orei_hoje: boolean; posso_moderar: boolean;
}

const quando = (iso: string) => {
  const d = new Date(iso);
  const dias = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (dias < 1 && new Date().getDate() === d.getDate()) return `hoje, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  if (dias < 2) return 'ontem';
  if (dias < 7) return `há ${dias} dias`;
  return d.toLocaleDateString('pt-BR');
};
const pessoas = (n: number) => `${n} pessoa${n === 1 ? '' : 's'}`;

async function listar(): Promise<Pedido[]> {
  const { data, error } = await supabase.rpc('pedidos_oracao_lista', { p_limite: 200 });
  if (error) throw error;
  return (data ?? []) as Pedido[];
}

function itemPedido(p: Pedido, aoMudar: () => void, completo = false) {
  const contagem = h('small', { class: 'pequeno' },
    p.total ? `🙏 ${pessoas(p.total)} ${p.total === 1 ? 'orou' : 'oraram'}` : 'Ninguém orou ainda');
  const orar = h('button', { class: `botao ${p.orei_hoje ? 'botao-secundario' : 'botao-primario'} botao-pequeno`, type: 'button',
    disabled: p.orei_hoje || p.encerrado }, p.orei_hoje ? 'Você orou hoje ✓' : '🙏 Orei por você');
  orar.addEventListener('click', async () => {
    orar.disabled = true;
    const { data, error } = await supabase.rpc('orar', { p_pedido: p.id });
    if (error) { orar.disabled = false; return avisar(mensagemDeErro(error), 'erro'); }
    p.orei_hoje = true;
    p.total = data as number;
    orar.textContent = 'Você orou hoje ✓';
    orar.className = 'botao botao-secundario botao-pequeno';
    contagem.textContent = `🙏 ${pessoas(p.total)} ${p.total === 1 ? 'orou' : 'oraram'}`;
    if (!p.meu) avisar('Obrigado por orar! A pessoa vai saber que oraram por ela.');
  });

  const acao = async (texto: string, mudar: Record<string, unknown> | 'apagar', ok: string) => {
    if (!confirm(texto)) return;
    const r = mudar === 'apagar'
      ? await supabase.from('pedidos_oracao').delete().eq('id', p.id)
      : await supabase.from('pedidos_oracao').update(mudar).eq('id', p.id);
    if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
    avisar(ok);
    aoMudar();
  };

  const texto = completo || p.texto.length <= 280 ? p.texto : p.texto.slice(0, 280).trimEnd() + '…';
  return h('article', { class: `cartao pedido-oracao${p.oculto ? ' pedido-oculto' : ''}${p.encerrado ? ' pedido-encerrado' : ''}` },
    h('div', { class: 'pedido-topo' },
      p.autor ? avatar({ nome: p.autor, foto_url: p.autor_foto }, 36) : h('span', { class: 'avatar avatar-iniciais', style: 'width:36px;height:36px' }, '🙏'),
      h('div', null,
        h('strong', null, p.autor ?? 'Pedido anônimo', p.anonimo && p.autor ? h('small', { class: 'pequeno' }, ' (anônimo para os outros)') : null),
        h('small', { class: 'pequeno' }, `${quando(p.criado_em)} · ${p.visibilidade === 'igreja' ? 'Igreja' : 'Só a liderança'}`))),
    p.oculto && h('p', { class: 'selo-aviso' }, 'Oculto pelos pastores: só você e os pastores veem.'),
    p.encerrado && h('p', { class: 'selo-aviso' }, 'Pedido encerrado'),
    h('a', { class: 'pedido-texto', href: `#/oracao/${p.id}` }, texto),
    h('div', { class: 'linha pedido-rodape' },
      contagem,
      !p.meu && !p.encerrado && orar),
    (p.meu || p.posso_moderar) && h('div', { class: 'linha linha-botoes pedido-acoes' },
      p.meu && !p.encerrado && h('button', { class: 'botao-link', type: 'button',
        onclick: () => acao('Encerrar este pedido? Ele deixa de receber orações (você pode contar como Deus respondeu!).', { encerrado_em: new Date().toISOString() }, 'Pedido encerrado.') }, 'Encerrar pedido'),
      p.posso_moderar && !p.meu && h('button', { class: 'botao-link', type: 'button',
        onclick: () => p.oculto
          ? acao('Mostrar este pedido de novo?', { oculto: false }, 'Pedido visível de novo.')
          : acao('Ocultar este pedido? Só o autor e os pastores continuam vendo.', { oculto: true }, 'Pedido ocultado.') },
        p.oculto ? 'Mostrar de novo' : 'Ocultar'),
      (p.meu || p.posso_moderar) && h('button', { class: 'botao-link perigo', type: 'button',
        onclick: () => acao('Apagar este pedido de oração?', 'apagar', 'Pedido apagado.') }, 'Apagar')),
  );
}

export async function telaOracao(alvo: HTMLElement) {
  let filtro: 'todos' | 'meus' = 'todos';
  const lugar = h('div', { class: 'lista-pedidos' });
  const chips = h('div', { class: 'chips', role: 'tablist' });
  let pedidos: Pedido[] = [];
  const desenhar = () => {
    trocar(chips,
      (['todos', 'meus'] as const).map((f) => h('button', { class: `chip${filtro === f ? ' ativo' : ''}`, type: 'button', role: 'tab',
        'aria-selected': String(filtro === f), onclick: () => { filtro = f; desenhar(); } },
        f === 'todos' ? 'Pedidos' : `Meus pedidos (${pedidos.filter((p) => p.meu).length})`)));
    const lista = pedidos.filter((p) => filtro === 'todos' || p.meu);
    trocar(lugar, lista.length
      ? lista.map((p) => itemPedido(p, carregar))
      : h('section', { class: 'cartao' }, h('p', null, filtro === 'meus' ? 'Você ainda não fez nenhum pedido.' : 'Nenhum pedido de oração por enquanto.')));
  };
  const carregar = async () => {
    trocar(lugar, h('div', { class: 'carregando' }, 'Carregando…'));
    try {
      pedidos = await listar();
      desenhar();
    } catch (e) {
      trocar(lugar, h('p', { class: 'erro' }, mensagemDeErro(e)));
    }
  };
  trocar(alvo,
    h('a', { class: 'botao botao-primario', href: '#/oracao/novo' }, icone('coracao', 20), 'Pedir oração'),
    chips,
    lugar,
  );
  await carregar();
}

export async function telaPedidoOracao(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const p = (await listar().catch(() => [] as Pedido[])).find((x) => x.id === params.id);
  if (!p) return trocar(alvo, h('section', { class: 'cartao' }, h('p', null, 'Este pedido não existe mais ou não é para você.')));
  trocar(alvo, itemPedido(p, () => { location.hash = '#/oracao'; }, true),
    h('a', { class: 'botao botao-secundario', href: '#/oracao' }, 'Ver todos os pedidos'));
}

export function telaNovoPedidoOracao(alvo: HTMLElement) {
  const texto = h('textarea', { required: true, rows: 5, minlength: 3, maxlength: 1000, placeholder: 'Pelo que você quer que a gente ore?' });
  const contador = h('small', { class: 'pequeno' }, '0/1000');
  texto.addEventListener('input', () => { contador.textContent = `${texto.value.length}/1000`; });
  let visibilidade: 'igreja' | 'lideranca' = 'igreja';
  const anonimo = h('input', { type: 'checkbox' });
  const enviar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Enviar pedido');
  const opcao = (valor: 'igreja' | 'lideranca', titulo: string, descricao: string) =>
    h('label', { class: 'opcao opcao-descrita' },
      h('input', { type: 'radio', name: 'visibilidade', value: valor, checked: visibilidade === valor, onchange: () => { visibilidade = valor; } }),
      h('span', null, h('strong', null, titulo), h('small', null, descricao)));
  trocar(alvo,
    h('form', { class: 'cartao form-oracao', onsubmit: async (e: Event) => {
      e.preventDefault();
      enviar.disabled = true;
      const r = await supabase.from('pedidos_oracao')
        .insert({ texto: texto.value.trim(), visibilidade, anonimo: anonimo.checked }).select('id').single();
      enviar.disabled = false;
      if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
      avisar(visibilidade === 'lideranca' ? 'Pedido enviado. A sua liderança e os pastores vão orar por você.' : 'Pedido enviado. A igreja vai orar por você!');
      location.hash = '#/oracao';
    } },
      h('label', { class: 'campo' }, h('span', { class: 'linha' }, 'Pedido', contador), texto),
      h('fieldset', { class: 'campo' },
        h('legend', null, 'Quem pode ver'),
        h('div', { class: 'opcoes', role: 'radiogroup' },
          opcao('igreja', 'A igreja toda', 'Os membros da igreja veem e podem orar por você.'),
          opcao('lideranca', 'Só a liderança', 'O líder do seu Grupo da Casa, a supervisão e os pastores.'))),
      h('label', { class: 'checkbox' }, anonimo, 'Não mostrar meu nome'),
      h('p', { class: 'ajuda' }, 'Mesmo anônimo, os pastores veem quem pediu, para poderem cuidar de você.'),
      enviar,
    ),
  );
}
