// Núcleo Pessoas (Fase 0): meu perfil básico e a gestão de papéis (ADM).
// O cadastro completo (família, contatos, saúde, privacidade) chega na Fase 1A.
import { avisar, h, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { estado, nomePapel, PAPEIS, pode, recarregarPessoa, type Papel, type Pessoa } from '../base/sessao';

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

export function telaPerfil(alvo: HTMLElement) {
  const eu = estado.pessoa;
  if (!eu) return;
  const status = h('span', { class: 'status-salvo', 'aria-live': 'polite' });
  const nome = h('input', {
    type: 'text', value: eu.nome, autocomplete: 'name', required: true,
    onchange: async (ev: Event) => {
      const v = (ev.target as HTMLInputElement).value.trim();
      if (!v) return avisar('Informe seu nome.', 'erro');
      status.textContent = 'Salvando…';
      const { error } = await supabase.from('pessoas').update({ nome: v }).eq('id', eu.id);
      if (error) {
        status.textContent = '';
        return avisar(mensagemDeErro(error), 'erro');
      }
      status.textContent = 'Salvo ✓';
      await recarregarPessoa();
    },
  });
  trocar(alvo, 
    h('section', { class: 'cartao perfil-topo' },
      avatar(eu, 72),
      h('div', null,
        h('h2', null, eu.nome || 'Sem nome'),
        h('p', { class: 'pequeno' }, eu.email ?? ''),
        h('span', { class: `selo selo-${eu.papel}` }, nomePapel(eu.papel)),
      ),
    ),
    h('section', { class: 'cartao' },
      h('label', { class: 'campo' }, 'Como você gosta de ser chamado(a)', nome),
      h('div', { class: 'linha' }, h('span', { class: 'pequeno' }, 'Salvamos automaticamente.'), status),
    ),
    h('section', { class: 'cartao em-breve-cartao' },
      h('h3', null, 'Em breve no seu perfil'),
      h('p', null, 'Família, contatos, data de nascimento, talentos, privacidade e consentimentos (LGPD) chegam na próxima etapa do app.'),
    ),
  );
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
