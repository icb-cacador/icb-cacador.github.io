// Núcleo Pessoas: avatar e a gestão de papéis (ADM).
// O perfil completo está em perfil.ts; família em familia.ts; diretório em diretorio.ts.
import { avisar, h, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { estado, nomePapel, PAPEIS, pode, type Papel, type Pessoa } from '../base/sessao';
import { cartaoPedidosExclusao } from './diretorio';

export function avatar(p: Pick<Pessoa, 'nome' | 'foto_url'>, tamanho = 48) {
  const iniciais = (p.nome || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  if (p.foto_url) {
    return h('img', {
      class: 'avatar', src: p.foto_url, alt: '', width: tamanho, height: tamanho,
      referrerpolicy: 'no-referrer', loading: 'lazy',
    });
  }
  return h('span', { class: 'avatar avatar-iniciais', style: `width:${tamanho}px;height:${tamanho}px`, 'aria-hidden': 'true' }, iniciais);
}

// ---------------------------------------------------------------------
// Gestão de pessoas e papéis (ADM)
// ---------------------------------------------------------------------
export async function telaGerirPessoas(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase
    .from('pessoas')
    .select('id, nome, email, foto_url, papel')
    .eq('ativo', true)
    .eq('crianca', false)
    .order('nome');
  if (error) {
    trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
    return;
  }
  const pessoas = (data ?? []) as Pessoa[];
  const lista = h('ul', { class: 'lista-pessoas' });
  const podeMudar = pode('pessoas', 'alterar_papel');

  const contagem = h('p', { class: 'pequeno' });
  const desenhar = (filtro: string, papel: string) => {
    const f = filtro.trim().toLowerCase();
    const visiveis = pessoas.filter((p) =>
      (!f || p.nome.toLowerCase().includes(f) || (p.email ?? '').toLowerCase().includes(f)) &&
      (!papel || p.papel === papel));
    contagem.textContent = `${visiveis.length} de ${pessoas.length} pessoa(s)`;
    trocar(lista, ...visiveis.map((p) => itemPessoa(p, podeMudar)));
  };

  const busca = h('input', { type: 'search', placeholder: 'Buscar por nome ou e-mail', 'aria-label': 'Buscar pessoas' });
  const filtroPapel = h('select', { 'aria-label': 'Filtrar por papel' },
    h('option', { value: '' }, 'Todos os papéis'),
    PAPEIS.map((p) => h('option', { value: p.valor }, p.nome)),
  );
  const atualizar = () => desenhar(busca.value, filtroPapel.value);
  busca.addEventListener('input', atualizar);
  filtroPapel.addEventListener('change', atualizar);

  trocar(alvo, 
    await cartaoPedidosExclusao(),
    h('div', { class: 'filtros' }, busca, filtroPapel),
    contagem,
    lista,
    h('details', { class: 'cartao ajuda-papeis' },
      h('summary', null, 'O que cada papel pode fazer?'),
      h('ul', null, PAPEIS.map((p) => h('li', null, h('strong', null, p.nome), ' — ', p.descricao))),
      h('p', { class: 'pequeno' }, 'Toda mudança de papel fica registrada na auditoria. Ninguém pode mudar o próprio papel, e sempre precisa existir pelo menos um ADM.'),
    ),
  );
  atualizar();
}

function itemPessoa(p: Pessoa, podeMudar: boolean) {
  const souEu = p.id === estado.pessoa?.id;
  const seletor = h('select', {
    'aria-label': `Papel de ${p.nome}`,
    disabled: !podeMudar || souEu,
    title: souEu ? 'Você não pode mudar o seu próprio papel' : undefined,
  }, PAPEIS.map((x) => h('option', { value: x.valor, selected: x.valor === p.papel }, x.nome)));

  seletor.addEventListener('change', async () => {
    const novo = seletor.value as Papel;
    const ok = confirm(`Mudar o papel de ${p.nome} de ${nomePapel(p.papel)} para ${nomePapel(novo)}?`);
    if (!ok) {
      seletor.value = p.papel;
      return;
    }
    seletor.disabled = true;
    const { error } = await supabase.rpc('alterar_papel', { p_pessoa: p.id, p_papel: novo });
    seletor.disabled = false;
    if (error) {
      seletor.value = p.papel;
      return avisar(mensagemDeErro(error), 'erro');
    }
    p.papel = novo;
    avisar(`${p.nome} agora é ${nomePapel(novo)}.`);
  });

  return h('li', { class: 'pessoa-item' },
    avatar(p, 40),
    h('div', { class: 'pessoa-info' },
      h('strong', null, p.nome || 'Sem nome', souEu && h('span', { class: 'pequeno' }, ' (você)')),
      h('span', { class: 'pequeno' }, p.email ?? ''),
    ),
    seletor,
  );
}
