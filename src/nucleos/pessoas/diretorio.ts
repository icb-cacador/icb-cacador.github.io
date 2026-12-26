// "Pessoas da igreja" (diretório) e as telas de gestão do cadastro.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { botaoConversar } from '../comunicacao/chat';
import { estado, nomePapel, pode, recarregarPessoa, type Papel } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from './telas';
import { carregarBairros, dataBR, erroNomeCompleto, formatarNome, limparCacheBairros, linkWhatsApp } from './dados';
import { cartaoSite } from '../site/configurar';

interface Linha {
  id: string; nome: string; foto_url: string | null; papel: Papel;
  grupos: string | null; telefone: string | null; aniversario: string | null; bairro: string | null;
}

export async function telaDiretorio(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.rpc('diretorio');
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const pessoas = (data ?? []) as Linha[];
  if (!pessoas.length) {
    return trocar(alvo, h('section', { class: 'em-breve' },
      h('h2', null, 'Lista indisponível'),
      h('p', null, 'A lista de pessoas da igreja fica disponível depois que você se torna membro.')));
  }
  const gcs = [...new Set(pessoas.flatMap((p) => (p.grupos ?? '').split(', ').filter(Boolean)))].sort();
  const lista = h('ul', { class: 'lista-pessoas lista-diretorio' });
  const contagem = h('p', { class: 'pequeno' });
  const busca = h('input', { type: 'search', placeholder: 'Buscar pelo nome', 'aria-label': 'Buscar pessoas' });
  const filtroGC = h('select', { 'aria-label': 'Filtrar por Grupo da Casa' },
    h('option', { value: '' }, 'Todos os Grupos da Casa'),
    gcs.map((g) => h('option', { value: g }, g)),
    h('option', { value: '-' }, 'Sem Grupo da Casa'));
  const mesAtual = String(new Date().getMonth() + 1).padStart(2, '0');
  const podeCorrigir = pode('pessoas', 'editar_todas');
  const corrigirNome = (p: Linha, li: HTMLElement) => {
    const campo = h('input', { type: 'text', value: p.nome, autocomplete: 'off', 'aria-label': `Nome completo de ${p.nome}` });
    const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar');
    const form: HTMLFormElement = h('form', { class: 'corrigir-nome', onsubmit: async (e: Event) => {
      e.preventDefault();
      const novo = formatarNome(campo.value);
      campo.value = novo;
      if (novo === p.nome) return desenhar();
      const erro = erroNomeCompleto(novo);
      if (erro) return avisar(erro, 'erro');
      salvar.disabled = true;
      const { error } = await supabase.from('pessoas').update({ nome: novo }).eq('id', p.id);
      salvar.disabled = false;
      if (error) return avisar(mensagemDeErro(error), 'erro');
      p.nome = novo;
      if (p.id === estado.pessoa?.id) await recarregarPessoa();
      avisar('Nome corrigido.');
      desenhar();
    } },
      h('label', { class: 'campo' }, 'Nome completo', campo,
        h('small', { class: 'pequeno' }, 'Nome e sobrenome, sem abreviar.')),
      h('div', { class: 'linha-botoes' }, salvar,
        h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => desenhar() }, 'Cancelar')));
    li.append(form);
    campo.focus();
  };
  const aniversariantes = h('label', { class: 'checkbox' }, h('input', { type: 'checkbox' }), 'Aniversariantes do mês');

  const desenhar = () => {
    const f = busca.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const g = filtroGC.value;
    const soAniv = (aniversariantes.firstChild as HTMLInputElement).checked;
    const visiveis = pessoas.filter((p) =>
      (!f || p.nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(f)) &&
      (!g || (g === '-' ? !p.grupos : (p.grupos ?? '').split(', ').includes(g))) &&
      (!soAniv || p.aniversario?.endsWith(`/${mesAtual}`)));
    contagem.textContent = `${visiveis.length} pessoa(s)`;
    trocar(lista, visiveis.map((p) => { const li = h('li', { class: 'pessoa-item' },
      avatar(p, 44),
      h('div', { class: 'pessoa-info' },
        h('strong', null, p.nome, p.id === estado.pessoa?.id && h('span', { class: 'pequeno' }, ' (você)')),
        h('span', { class: 'pequeno' }, [p.grupos, p.bairro].filter(Boolean).join(' · ') || (p.papel === 'visitante' ? 'Visitante' : '')),
        p.aniversario && h('span', { class: 'pequeno' }, '🎂 ', p.aniversario),
      ),
      podeCorrigir && h('button', { class: 'botao-icone', type: 'button', 'aria-label': `Corrigir o nome de ${p.nome}`, title: 'Corrigir nome',
        onclick: () => { if (!li.querySelector('.corrigir-nome')) corrigirNome(p, li); } }, icone('lapis', 20)),
      botaoConversar(p),
      p.telefone && h('a', { class: 'botao-icone', href: linkWhatsApp(p.telefone), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${p.nome}` }, icone('conversa', 20)),
    ); return li; }));
  };
  busca.addEventListener('input', desenhar);
  filtroGC.addEventListener('change', desenhar);
  aniversariantes.addEventListener('change', desenhar);
  trocar(alvo,
    h('div', { class: 'filtros' }, busca, filtroGC),
    h('div', { class: 'linha' }, contagem, aniversariantes),
    lista,
    h('p', { class: 'pequeno' }, 'Cada pessoa escolhe, em Meu perfil › Privacidade, se mostra o celular, o aniversário e o bairro.'),
  );
  desenhar();
}

// ---------------------------------------------------------------------
// Gestão: o que cada papel vê, bairros e "como conheceu"
// ---------------------------------------------------------------------
const CAMPOS_DIRETORIO: [string, string][] = [
  ['gc', 'Grupo da Casa'], ['telefone', 'Celular'], ['aniversario', 'Aniversário'], ['bairro', 'Bairro'],
];
const PAPEIS_CONFIG: Papel[] = ['visitante', 'membro', 'lider'];

export async function telaGestaoCadastro(alvo: HTMLElement) {
  const podeEditar = pode('configuracoes', 'editar');
  const status = h('span', { class: 'status-salvo', 'aria-live': 'polite' });
  const salvarConfig = async (chave: string, valor: unknown) => {
    status.textContent = 'Salvando…';
    const { error } = await supabase.from('configuracoes').update({ valor }).eq('chave', chave);
    if (error) { status.textContent = ''; return avisar(mensagemDeErro(error), 'erro'); }
    estado.config[chave] = valor;
    status.textContent = 'Salvo ✓';
  };

  // --- Diretório ---
  const cfg = structuredClone(estado.config.diretorio ?? { papeis: {}, mostrar_visitantes: false }) as {
    papeis: Record<string, { ver: boolean; campos: string[] }>; mostrar_visitantes: boolean;
  };
  for (const p of PAPEIS_CONFIG) cfg.papeis[p] ??= { ver: false, campos: [] };
  const caixa = (marcado: boolean, aoMudar: (v: boolean) => void, rotulo: string) =>
    h('input', { type: 'checkbox', checked: marcado, disabled: !podeEditar, 'aria-label': rotulo,
      onchange: (e: Event) => { aoMudar((e.target as HTMLInputElement).checked); void salvarConfig('diretorio', cfg); } });
  const tabela = h('table', { class: 'tabela-config' },
    h('thead', null, h('tr', null, h('th', null, 'Quem está vendo'), h('th', null, 'Vê a lista'),
      CAMPOS_DIRETORIO.map(([, r]) => h('th', null, r)))),
    h('tbody', null, PAPEIS_CONFIG.map((papel) => {
      const regra = cfg.papeis[papel];
      return h('tr', null,
        h('th', { scope: 'row' }, nomePapel(papel)),
        h('td', null, caixa(regra.ver, (v) => (regra.ver = v), `${nomePapel(papel)} vê a lista`)),
        CAMPOS_DIRETORIO.map(([c, r]) => h('td', null, caixa(regra.campos.includes(c), (v) => {
          regra.campos = v ? [...new Set([...regra.campos, c])] : regra.campos.filter((x) => x !== c);
        }, `${nomePapel(papel)} vê ${r}`))));
    }),
    h('tr', { class: 'tabela-fixa' }, h('th', { scope: 'row' }, 'Pastor e ADM'), h('td', { colspan: 5 }, 'Sempre veem tudo')),
    ),
  );

  // --- Bairros ---
  const listaBairros = h('ul', { class: 'lista-simples lista-bairros' });
  const desenharBairros = async () => {
    limparCacheBairros();
    const bs = await carregarBairros(true);
    trocar(listaBairros, bs.map((b) => h('li', { class: b.ativo ? '' : 'inativo' },
      h('span', null, b.nome, !b.ativo && h('small', { class: 'pequeno' }, ' (oculto)')),
      podeEditar && h('span', { class: 'linha-botoes' },
        h('button', { class: 'botao-link', type: 'button', onclick: async () => {
          const novo = prompt('Nome do bairro', b.nome);
          if (!novo?.trim() || novo.trim() === b.nome) return;
          const r = await supabase.from('bairros').update({ nome: novo.trim() }).eq('id', b.id);
          if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
          await desenharBairros();
        } }, 'Renomear'),
        h('button', { class: 'botao-link', type: 'button', onclick: async () => {
          const r = await supabase.from('bairros').update({ ativo: !b.ativo }).eq('id', b.id);
          if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
          await desenharBairros();
        } }, b.ativo ? 'Ocultar' : 'Mostrar'),
      ))));
  };
  const novoBairro = h('input', { type: 'text', placeholder: 'Novo bairro', maxlength: 60 });

  // --- Como conheceu ---
  const opcoes = [...((estado.config.como_conheceu as string[]) ?? [])];
  const textoOpcoes = h('textarea', { rows: 5, disabled: !podeEditar }, opcoes.join('\n'));

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' }, h('h2', null, 'Pessoas da igreja: quem vê o quê'), status),
      h('p', { class: 'pequeno' }, 'Nome e foto aparecem para quem vê a lista. Celular, aniversário e bairro só aparecem se a própria pessoa permitir (em Meu perfil › Privacidade). Crianças nunca aparecem.'),
      h('div', { class: 'tabela-rolagem' }, tabela),
      h('label', { class: 'checkbox' }, caixa(cfg.mostrar_visitantes, (v) => (cfg.mostrar_visitantes = v), 'Mostrar visitantes'),
        h('span', null, 'Visitantes também aparecem na lista')),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Bairros'),
      h('p', { class: 'pequeno' }, 'Lista usada no cadastro, nos Grupos da Casa e no cartão do visitante. Bairros ocultos continuam nos cadastros antigos.'),
      listaBairros,
      podeEditar && h('form', { class: 'form-linha', onsubmit: async (e: Event) => {
        e.preventDefault();
        if (!novoBairro.value.trim()) return;
        const r = await supabase.from('bairros').insert({ nome: novoBairro.value.trim() });
        if (r.error) return avisar(/duplicate|unique/i.test(r.error.message) ? 'Esse bairro já existe.' : mensagemDeErro(r.error), 'erro');
        novoBairro.value = '';
        await desenharBairros();
      } }, novoBairro, h('button', { class: 'botao botao-secundario', type: 'submit' }, 'Adicionar')),
    ),
    cartaoPix(podeEditar, salvarConfig),
    cartaoSite(podeEditar, salvarConfig),
    h('section', { class: 'cartao' },
      h('h2', null, '"Como conheceu a igreja"'),
      h('p', { class: 'pequeno' }, 'Uma opção por linha.'),
      textoOpcoes,
      podeEditar && h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => {
        const lista = textoOpcoes.value.split('\n').map((x) => x.trim()).filter(Boolean);
        if (lista.length) void salvarConfig('como_conheceu', lista);
      } }, 'Salvar opções'),
    ),
  );
  await desenharBairros();
}

// ---------------------------------------------------------------------
// Pix da igreja (QR Code das inscrições)
// ---------------------------------------------------------------------
function cartaoPix(podeEditar: boolean, salvarConfig: (chave: string, valor: unknown) => Promise<void>) {
  const pix = { chave: '', recebedor: '', cidade: 'CACADOR', ...(estado.config.pix ?? {}) } as { chave: string; recebedor: string; cidade: string };
  const chave = h('input', { type: 'text', maxlength: 77, value: pix.chave, disabled: !podeEditar }) as HTMLInputElement;
  const recebedor = h('input', { type: 'text', maxlength: 60, value: pix.recebedor, disabled: !podeEditar }) as HTMLInputElement;
  const cidade = h('input', { type: 'text', maxlength: 15, value: pix.cidade, disabled: !podeEditar }) as HTMLInputElement;
  return h('section', { class: 'cartao' },
    h('h2', null, 'Pix da igreja'),
    h('p', { class: 'pequeno' }, 'Usado no QR Code das inscrições pagas. O nome do recebedor deve ser igual ao cadastrado no banco (o Pix usa só as primeiras 25 letras, sem acento).'),
    h('label', { class: 'campo' }, 'Chave Pix', chave),
    h('label', { class: 'campo' }, 'Nome do recebedor', recebedor),
    h('label', { class: 'campo' }, 'Cidade', cidade),
    podeEditar && h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => {
      if (!chave.value.trim() || !recebedor.value.trim() || !cidade.value.trim()) return avisar('Preencha chave, recebedor e cidade.', 'erro');
      void salvarConfig('pix', { chave: chave.value.trim(), recebedor: recebedor.value.trim(), cidade: cidade.value.trim().toUpperCase() });
    } }, 'Salvar Pix'));
}

// ---------------------------------------------------------------------
// Pedidos de exclusão (LGPD) — aparece na tela "Pessoas e papéis"
// ---------------------------------------------------------------------
export async function cartaoPedidosExclusao(): Promise<HTMLElement | null> {
  if (!pode('pessoas', 'anonimizar')) return null;
  const { data } = await supabase.from('pessoas').select('id, nome, email, foto_url, exclusao_solicitada_em')
    .not('exclusao_solicitada_em', 'is', null).order('exclusao_solicitada_em');
  const pedidos = (data ?? []) as { id: string; nome: string; email: string | null; foto_url: string | null; exclusao_solicitada_em: string }[];
  if (!pedidos.length) return null;
  return h('section', { class: 'cartao cartao-perigo' },
    h('h2', null, `Pedidos de exclusão (${pedidos.length})`),
    h('p', { class: 'pequeno' }, 'A LGPD pede que o pedido seja atendido sem demora. Excluir apaga os dados pessoais, o que a pessoa escreveu no app e a conta de login; ficam só registros sem identificação e os comprovantes de pagamento.'),
    h('ul', { class: 'lista-pessoas' }, pedidos.map((p) => h('li', { class: 'pessoa-item' },
      avatar(p, 40),
      h('div', { class: 'pessoa-info' }, h('strong', null, p.nome), h('span', { class: 'pequeno' }, `Pediu em ${dataBR(p.exclusao_solicitada_em)} · ${p.email ?? ''}`)),
      h('button', { class: 'botao botao-perigo', type: 'button', onclick: async () => {
        if (!confirm(`Excluir os dados pessoais de ${p.nome}? Isso não pode ser desfeito.`)) return;
        // As fotos do mural saem primeiro: depois da exclusão, ninguém mais sabe de quem eram
        const { data: fotos, error: erroFotos } = await supabase.rpc('fotos_da_pessoa', { p_pessoa: p.id });
        if (erroFotos) return avisar(mensagemDeErro(erroFotos), 'erro');
        if ((fotos as string[]).length) {
          const r = await supabase.storage.from('mural').remove(fotos as string[]);
          if (r.error) return avisar('Não foi possível apagar as fotos do mural. Nada foi excluído do cadastro; tente de novo.', 'erro');
        }
        const { error } = await supabase.rpc('anonimizar_pessoa', { p_pessoa: p.id });
        if (error) return avisar(mensagemDeErro(error), 'erro');
        avisar('Dados excluídos.');
        await recarregarPessoa();
      } }, 'Excluir dados'),
    ))),
  );
}
