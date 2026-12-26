// Meu perfil (Fase 1A): resumo + seções com salvamento automático.
import { FUNCOES } from '../grupos/dados';
import { avisar, h, hojeCacador, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nomePapel, recarregarPessoa, type PessoaCompleta } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from './telas';
import {
  baixarJSON, buscarCep, carregarBairros, celularValido, consentimentosAtuais, dataBR, ESTADOS_CIVIS,
  itensDoPerfil, mascararCelular, nomeGC, registrarConsentimento, salvarEu, TALENTOS_SUGERIDOS,
  temGrupoDaCasa,
  erroNomeCompleto, formatarNome,
} from './dados';

// ---------------------------------------------------------------------
// Peças reutilizáveis
// ---------------------------------------------------------------------
/** Indicador "Salvando… / Salvo ✓" de uma seção. */
function indicador() {
  const el = h('span', { class: 'status-salvo', 'aria-live': 'polite' });
  let t: ReturnType<typeof setTimeout>;
  return {
    el,
    async salvar(fn: () => Promise<unknown>) {
      el.textContent = 'Salvando…';
      el.classList.remove('erro');
      try {
        await fn();
        el.textContent = 'Salvo ✓';
        clearTimeout(t);
        t = setTimeout(() => (el.textContent = ''), 2500);
        return true;
      } catch (e) {
        el.textContent = '';
        avisar(mensagemDeErro(e), 'erro');
        return false;
      }
    },
  };
}

type Campo = keyof PessoaCompleta;

/** Campo ligado a uma coluna do cadastro, salvo ao sair do campo. */
function campo(rotulo: string, entrada: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, coluna: Campo,
  ind: ReturnType<typeof indicador>, opcoes: { valor?: (v: string) => unknown; validar?: (v: string) => string | null; ajuda?: string } = {}) {
  entrada.addEventListener('change', () => {
    const bruto = entrada.value.trim();
    const erro = opcoes.validar?.(bruto);
    if (erro) return avisar(erro, 'erro');
    const v = opcoes.valor ? opcoes.valor(bruto) : bruto || null;
    void ind.salvar(() => salvarEu({ [coluna]: v } as Partial<PessoaCompleta>));
  });
  return h('label', { class: 'campo' }, rotulo, entrada, opcoes.ajuda && h('small', { class: 'pequeno' }, opcoes.ajuda));
}

const cabecalhoSecao = (titulo: string, ind: ReturnType<typeof indicador>, descricao?: string) =>
  h('header', { class: 'secao-perfil-topo' },
    h('div', null, h('h2', null, titulo), descricao && h('p', { class: 'pequeno' }, descricao)),
    ind.el);

// ---------------------------------------------------------------------
// /perfil — resumo e lista de seções
// ---------------------------------------------------------------------
const SECOES: [id: string, icone: string, titulo: string, descricao: string][] = [
  ['dados', 'pessoas', 'Dados pessoais', 'Nome, celular, nascimento, endereço'],
  ['espiritual', 'crescer', 'Vida espiritual', 'Conversão, batismo, Grupo da Casa'],
  ['familia', 'casa', 'Minha família', 'Cônjuge, filhos e quem pode buscá-los'],
  ['talentos', 'estrela', 'Talentos e trabalho', 'Habilidades, profissão, seu negócio'],
  ['saude', 'coracao', 'Saúde e alimentação', 'Alergias, medicações, contato de emergência'],
  ['privacidade', 'olho', 'Privacidade', 'O que os outros membros veem de você'],
  ['meus-dados', 'escudo', 'Meus dados (LGPD)', 'Baixar, consentimentos, pedir exclusão'],
];

export async function telaPerfil(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const barra = h('div', { class: 'progresso', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('span'));
  const textoProgresso = h('p', { class: 'pequeno' }, 'Calculando…');
  const faltam = h('ul', { class: 'faltam' });

  trocar(alvo,
    h('section', { class: 'cartao perfil-topo' },
      avatar(eu, 72),
      h('div', null,
        h('h2', null, eu.nome || 'Sem nome'),
        h('p', { class: 'pequeno' }, eu.email ?? ''),
        h('span', { class: `selo selo-${eu.papel}` }, nomePapel(eu.papel)),
      ),
    ),
    h('section', { class: 'cartao cartao-progresso' }, textoProgresso, barra, faltam),
    h('nav', { class: 'menu', 'aria-label': 'Seções do perfil' },
      SECOES.map(([id, ic, titulo, desc]) => h('a', { class: 'menu-item', href: `#/perfil/${id}` },
        icone(ic, 22), h('span', null, h('strong', null, titulo), h('small', null, desc)), icone('seta', 18)))),
  );

  const itens = itensDoPerfil(eu, await temGrupoDaCasa());
  const pct = Math.round((itens.filter((i) => i.ok).length / itens.length) * 100);
  barra.setAttribute('aria-valuenow', String(pct));
  (barra.firstChild as HTMLElement).style.width = `${pct}%`;
  textoProgresso.replaceChildren(pct === 100 ? 'Seu perfil está completo. Obrigado! 🙌' : h('span', null, 'Seu perfil está ', h('strong', null, `${pct}% completo`)));
  trocar(faltam, itens.filter((i) => !i.ok).map((i) => h('li', null, h('a', { href: i.href }, `Falta: ${i.rotulo}`))));
}

export async function telaPerfilSecao(alvo: HTMLElement, params: Record<string, string>) {
  const mapa: Record<string, (alvo: HTMLElement) => Promise<void> | void> = {
    dados: secaoDados, espiritual: secaoEspiritual, talentos: secaoTalentos, saude: secaoSaude,
    privacidade: secaoPrivacidade, 'meus-dados': secaoMeusDados,
  };
  const fn = mapa[params.secao];
  if (!fn) {
    location.hash = '#/perfil';
    return;
  }
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  await fn(alvo);
}

// ---------------------------------------------------------------------
// Dados pessoais
// ---------------------------------------------------------------------
async function secaoDados(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const ind = indicador();
  const bairros = await carregarBairros();
  const input = (tipo: string, valor: string | null, extra: Record<string, unknown> = {}) =>
    h('input', { type: tipo, value: valor ?? '', ...extra });

  const celular = input('tel', mascararCelular(eu.celular ?? ''), { inputmode: 'tel', autocomplete: 'tel',
    oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } });
  const sexo = h('select', null, h('option', { value: '' }, '—'),
    h('option', { value: 'feminino', selected: eu.sexo === 'feminino' }, 'Feminino'),
    h('option', { value: 'masculino', selected: eu.sexo === 'masculino' }, 'Masculino'));
  const civil = h('select', null, h('option', { value: '' }, '—'),
    ESTADOS_CIVIS.map(([v, r]) => h('option', { value: v, selected: eu.estado_civil === v }, r)));
  const bairro = h('select', null, h('option', { value: '' }, 'Escolha o bairro'),
    bairros.map((b) => h('option', { value: b.id, selected: b.id === eu.bairro_id }, b.nome)));
  const endereco = input('text', eu.endereco, { autocomplete: 'address-line1' });
  const cidade = input('text', eu.cidade ?? 'Caçador', { autocomplete: 'address-level2' });
  const uf = input('text', eu.uf ?? 'SC', { maxlength: 2, autocomplete: 'address-level1', style: 'text-transform:uppercase' });
  const cep = input('text', eu.cep, { inputmode: 'numeric', autocomplete: 'postal-code', placeholder: '89500-000' });

  // CEP → preenche rua, bairro, cidade e UF
  cep.addEventListener('change', async () => {
    const achado = await buscarCep(cep.value);
    if (!achado) return;
    const b = bairros.find((x) => x.nome.toLowerCase() === achado.bairro.toLowerCase());
    endereco.value = achado.logradouro;
    cidade.value = achado.localidade;
    uf.value = achado.uf;
    if (b) bairro.value = b.id;
    await ind.salvar(() => salvarEu({ endereco: achado.logradouro || null, cidade: achado.localidade, uf: achado.uf, ...(b ? { bairro_id: b.id } : {}) }));
  });

  const nomeInput = input('text', eu.nome, { autocomplete: 'name' });
  trocar(alvo,
    h('section', { class: 'cartao' },
      cabecalhoSecao('Dados pessoais', ind, 'Salvamos automaticamente ao sair de cada campo.'),
      campo('Nome completo', nomeInput, 'nome', ind, {
        validar: erroNomeCompleto,
        valor: (v) => (nomeInput.value = formatarNome(v)),
        ajuda: 'Nome e sobrenome, sem abreviar. É assim que você aparece para a igreja.',
      }),
      h('label', { class: 'campo' }, 'E-mail', input('email', eu.email, { disabled: true }),
        h('small', { class: 'pequeno' }, 'É o e-mail da sua conta Google.')),
      h('div', { class: 'grade-2' },
        campo('Celular (WhatsApp)', celular, 'celular', ind, { validar: (v) => (!v || celularValido(v) ? null : 'Confira o celular, com DDD.') }),
        campo('Data de nascimento', input('date', eu.nascimento, { max: hojeCacador() }), 'nascimento', ind),
        campo('Sexo', sexo, 'sexo', ind),
        campo('Estado civil', civil, 'estado_civil', ind),
      ),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Endereço'),
      h('p', { class: 'pequeno' }, 'Só pastores e ADM veem o seu endereço. Ele ajuda a indicar o Grupo da Casa mais perto de você.'),
      h('div', { class: 'grade-2' },
        campo('CEP', cep, 'cep', ind, { ajuda: 'Preenche a rua sozinho.' }),
        campo('Bairro', bairro, 'bairro_id', ind),
      ),
      campo('Rua', endereco, 'endereco', ind),
      h('div', { class: 'grade-3' },
        campo('Número', input('text', eu.numero, { inputmode: 'numeric' }), 'numero', ind),
        campo('Complemento', input('text', eu.complemento), 'complemento', ind),
        campo('Cidade', cidade, 'cidade', ind),
      ),
      campo('UF', uf, 'uf', ind, { valor: (v) => v.toUpperCase() || null }),
    ),
  );
}

// ---------------------------------------------------------------------
// Vida espiritual
// ---------------------------------------------------------------------
async function secaoEspiritual(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const ind = indicador();
  const dataBatismo = h('input', { type: 'date', value: eu.batismo_data ?? '', max: hojeCacador() });
  const linhaData = campo('Data do batismo (se lembrar)', dataBatismo, 'batismo_data', ind);
  linhaData.hidden = eu.batizado !== true;
  const opcaoBatismo = (v: string, r: string) => h('label', { class: 'pilula' },
    h('input', { type: 'radio', name: 'batizado', value: v, checked: String(eu.batizado) === v,
      onchange: () => {
        linhaData.hidden = v !== 'true';
        void ind.salvar(() => salvarEu({ batizado: v === 'true', ...(v !== 'true' ? { batismo_data: null } : {}) }));
      } }), r);

  const { data: grupos } = await supabase.from('grupo_membros').select('grupo_id, status, entrou_em')
    .eq('pessoa_id', eu.id).is('saiu_em', null);
  const { data: gs } = await supabase.from('grupos').select('id, nome, perfil, tipo');
  const porId = new Map(((gs ?? []) as { id: string; nome: string; perfil: string | null; tipo: string }[]).map((g) => [g.id, g]));
  const meus = ((grupos ?? []) as { grupo_id: string; status: string }[]).filter((x) => porId.get(x.grupo_id)?.tipo === 'grupo_da_casa');
  // Quem lidera ou supervisiona GCs
  const hoje = hojeCacador();
  const { data: fs } = await supabase.from('funcoes').select('funcao, grupo_id, inicio, fim').eq('pessoa_id', eu.id);
  const cuidados = ((fs ?? []) as { funcao: string; grupo_id: string | null; inicio: string; fim: string | null }[])
    .filter((f) => f.grupo_id && f.inicio <= hoje && (!f.fim || f.fim >= hoje) && FUNCOES[f.funcao]
      && ['grupo_da_casa', 'rede'].includes(porId.get(f.grupo_id)?.tipo ?? ''))
    .map((f) => {
      const g = porId.get(f.grupo_id!)!;
      return `${FUNCOES[f.funcao]} · ${g.tipo === 'rede' ? `rede ${g.nome}` : nomeGC(g)}`;
    });

  trocar(alvo,
    h('section', { class: 'cartao' },
      cabecalhoSecao('Vida espiritual', ind),
      campo('Data em que aceitou Jesus (se lembrar)', h('input', { type: 'date', value: eu.conversao_data ?? '', max: hojeCacador() }), 'conversao_data', ind),
      h('fieldset', { class: 'campo' }, h('legend', null, 'Você é batizado(a) nas águas?'),
        h('div', { class: 'pilulas' }, opcaoBatismo('true', 'Sim'), opcaoBatismo('false', 'Ainda não'))),
      linhaData,
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Grupo da Casa'),
      meus.length
        ? h('ul', { class: 'lista-simples' }, meus.map((m) => {
          const g = porId.get(m.grupo_id)!;
          return h('li', null, h('strong', null, nomeGC(g)),
            m.status === 'pendente' && h('span', { class: 'selo selo-pendente' }, 'Aguardando o líder'));
        }))
        : !cuidados.length && h('p', { class: 'ajuda' }, 'Você ainda não está em um Grupo da Casa. Em breve, você vai poder procurar um grupo perto de você por aqui.'),
      cuidados.length > 0 && h('ul', { class: 'lista-simples' }, cuidados.map((c) => h('li', null, h('strong', null, c)))),
    ),
    h('a', { class: 'cartao cartao-link', href: '#/trilho' },
      icone('crescer', 26),
      h('div', null, h('strong', null, 'Meu Trilho'), h('p', { class: 'pequeno' }, 'A sua etapa, os passos feitos e o próximo passo.')),
      icone('seta', 20)),
  );
}

// ---------------------------------------------------------------------
// Talentos e trabalho
// ---------------------------------------------------------------------
async function secaoTalentos(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const ind = indicador();
  const escolhidos = new Set(eu.talentos ?? []);
  const lista = h('div', { class: 'pilulas' });
  const salvarTalentos = () => ind.salvar(() => salvarEu({ talentos: [...escolhidos] }));
  const desenharTalentos = () => {
    const todos = [...new Set([...TALENTOS_SUGERIDOS, ...escolhidos])];
    trocar(lista, todos.map((t) => h('label', { class: 'pilula' },
      h('input', { type: 'checkbox', checked: escolhidos.has(t), onchange: (e: Event) => {
        if ((e.target as HTMLInputElement).checked) escolhidos.add(t); else escolhidos.delete(t);
        void salvarTalentos();
      } }), t)));
  };
  desenharTalentos();
  const novo = h('input', { type: 'text', placeholder: 'Outro talento', maxlength: 40 });
  const adicionar = h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => {
    const v = novo.value.trim();
    if (!v) return;
    escolhidos.add(v);
    novo.value = '';
    desenharTalentos();
    void salvarTalentos();
  } }, 'Adicionar');

  // Negócio
  const { data: negs } = await supabase.from('negocios').select('*').eq('pessoa_id', eu.id).limit(1);
  const negocio = ((negs ?? [])[0] ?? null) as Record<string, string> | null;
  const caixaNegocio = h('div');
  const formNegocio = (n: Record<string, string> | null) => {
    const f = (nome: string, rotulo: string, extra: Record<string, unknown> = {}) =>
      h('label', { class: 'campo' }, rotulo, h('input', { name: nome, value: n?.[nome] ?? '', ...extra }));
    const form: HTMLFormElement = h('form', { class: 'form-negocio', onsubmit: async (e: Event) => {
      e.preventDefault();
      const dados = Object.fromEntries(new FormData(form)) as Record<string, string>;
      if (!dados.nome?.trim()) return avisar('Informe o nome do negócio.', 'erro');
      await ind.salvar(async () => {
        const r = n
          ? await supabase.from('negocios').update(dados).eq('id', n.id)
          : await supabase.from('negocios').insert({ ...dados, pessoa_id: eu.id });
        if (r.error) throw r.error;
      });
      await secaoTalentos(alvo);
    } },
      f('nome', 'Nome do negócio', { required: true }),
      h('div', { class: 'grade-2' },
        f('categoria', 'Categoria', { placeholder: 'Ex.: Alimentação, Beleza, Reformas' }),
        f('contato', 'Contato (WhatsApp)', { inputmode: 'tel' }),
      ),
      f('instagram', 'Instagram', { placeholder: '@seunegocio' }),
      h('label', { class: 'campo' }, 'O que você oferece', h('textarea', { name: 'descricao', rows: 2 }, n?.descricao ?? '')),
      h('div', { class: 'linha linha-botoes' },
        h('button', { class: 'botao botao-primario', type: 'submit' }, n ? 'Salvar negócio' : 'Cadastrar negócio'),
        n && h('button', { class: 'botao botao-perigo', type: 'button', onclick: async () => {
          if (!confirm('Remover o seu negócio do app?')) return;
          await ind.salvar(async () => { const r = await supabase.from('negocios').delete().eq('id', n.id); if (r.error) throw r.error; });
          await secaoTalentos(alvo);
        } }, 'Remover'),
      ),
    );
    return form;
  };
  const sim = h('input', { type: 'checkbox', checked: Boolean(negocio), onchange: (e: Event) => {
    trocar(caixaNegocio, (e.target as HTMLInputElement).checked ? formNegocio(negocio) : null);
  } });
  if (negocio) trocar(caixaNegocio, formNegocio(negocio));

  trocar(alvo,
    h('section', { class: 'cartao' },
      cabecalhoSecao('Talentos', ind, 'Marque o que você gosta e sabe fazer. Isso ajuda a encontrar o seu lugar para servir.'),
      lista,
      h('div', { class: 'linha linha-adicionar' }, novo, adicionar),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Trabalho'),
      campo('Profissão', h('input', { type: 'text', value: eu.profissao ?? '', autocomplete: 'organization-title' }), 'profissao', ind),
      h('label', { class: 'checkbox' }, sim, h('span', null, 'Sou empreendedor(a) — tenho um negócio')),
      caixaNegocio,
      h('p', { class: 'pequeno' }, 'Na Vitrine de Serviços (em breve), os membros vão poder encontrar os negócios da família da igreja.'),
    ),
  );
}

// ---------------------------------------------------------------------
// Saúde (dados sensíveis, com consentimento próprio)
// ---------------------------------------------------------------------
export async function formularioSaude(pessoaId: string, nome: string | null, aoMudar: () => void): Promise<HTMLElement> {
  const ind = indicador();
  const consent = await consentimentosAtuais(pessoaId);
  const paraFilho = pessoaId !== estado.pessoa!.id;
  if (!consent.saude) {
    return h('section', { class: 'cartao cartao-borda' },
      h('h2', null, paraFilho ? `Saúde de ${nome}` : 'Saúde e alimentação'),
      h('p', null, paraFilho
        ? 'Alergias e cuidados ajudam a equipe do Kids e dos eventos a cuidar bem do seu filho(a).'
        : 'Alergias, medicações e um contato de emergência ajudam a liderança a cuidar de você em eventos, retiros e acampamentos.'),
      h('ul', { class: 'pequeno lista-pontos' },
        h('li', null, 'Fica guardado separado do resto do cadastro.'),
        h('li', null, 'Só você', paraFilho ? ' (e o outro responsável)' : '', ', os pastores e o ADM podem ver — e toda consulta fica registrada.'),
        h('li', null, 'Você pode retirar a autorização a qualquer momento, e os dados são apagados.'),
      ),
      h('button', { class: 'botao botao-primario', type: 'button', onclick: async () => {
        if (await ind.salvar(() => registrarConsentimento('saude', true, pessoaId))) aoMudar();
      } }, paraFilho ? 'Autorizo guardar os dados de saúde' : 'Autorizo guardar meus dados de saúde'),
    );
  }
  const { data } = await supabase.from('pessoa_saude').select('*').eq('pessoa_id', pessoaId).maybeSingle();
  const atual = (data ?? {}) as Record<string, string | null>;
  const salvar = (coluna: string, valor: string) => ind.salvar(async () => {
    const r = await supabase.from('pessoa_saude').upsert({ pessoa_id: pessoaId, [coluna]: valor || null }, { onConflict: 'pessoa_id' });
    if (r.error) throw r.error;
  });
  const area = (coluna: string, rotulo: string, ajuda: string) => h('label', { class: 'campo' }, rotulo,
    h('textarea', { rows: 2, placeholder: ajuda, onchange: (e: Event) => salvar(coluna, (e.target as HTMLTextAreaElement).value.trim()) },
      atual[coluna] ?? ''));
  const texto = (coluna: string, rotulo: string, extra: Record<string, unknown> = {}) => h('label', { class: 'campo' }, rotulo,
    h('input', { type: 'text', value: atual[coluna] ?? '', ...extra, onchange: (e: Event) => salvar(coluna, (e.target as HTMLInputElement).value.trim()) }));
  return h('section', { class: 'cartao' },
    cabecalhoSecao(paraFilho ? `Saúde de ${nome}` : 'Saúde e alimentação', ind, 'Só pastores e ADM podem ver, e cada consulta fica registrada.'),
    area('alergias', 'Alergias', 'Ex.: amendoim, dipirona, picada de abelha'),
    area('restricoes_alimentares', 'Restrições alimentares', 'Ex.: sem lactose, vegetariano, diabetes'),
    area('medicacoes', 'Medicações de uso contínuo', 'Nome e horário, se precisar'),
    area('condicoes', 'Outras condições de saúde', 'Algo que a equipe precise saber'),
    h('div', { class: 'grade-2' },
      texto('emergencia_nome', 'Contato de emergência'),
      texto('emergencia_telefone', 'Telefone de emergência', { inputmode: 'tel' }),
    ),
    h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
      if (!confirm('Retirar a autorização? Os dados de saúde serão apagados.')) return;
      if (await ind.salvar(() => registrarConsentimento('saude', false, pessoaId))) aoMudar();
    } }, 'Retirar autorização e apagar estes dados'),
  );
}

async function secaoSaude(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const redesenhar = async () => trocar(alvo, await formularioSaude(eu.id, eu.nome, redesenhar));
  await redesenhar();
}

// ---------------------------------------------------------------------
// Privacidade
// ---------------------------------------------------------------------
async function secaoPrivacidade(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const ind = indicador();
  const consent = await consentimentosAtuais();
  const priv = { telefone: false, aniversario: true, bairro: false, ...(eu.privacidade ?? {}) };
  const chave = (k: keyof typeof priv, titulo: string, desc: string) => h('label', { class: 'interruptor' },
    h('span', null, h('strong', null, titulo), h('small', null, desc)),
    h('input', { type: 'checkbox', role: 'switch', checked: priv[k], onchange: (e: Event) => {
      priv[k] = (e.target as HTMLInputElement).checked;
      void ind.salvar(() => salvarEu({ privacidade: { ...priv } }));
    } }));
  const consentimento = (tipo: string, titulo: string, desc: string) => h('label', { class: 'interruptor' },
    h('span', null, h('strong', null, titulo), h('small', null, desc)),
    h('input', { type: 'checkbox', role: 'switch', checked: Boolean(consent[tipo]), onchange: (e: Event) =>
      void ind.salvar(() => registrarConsentimento(tipo, (e.target as HTMLInputElement).checked)) }));

  trocar(alvo,
    h('section', { class: 'cartao' },
      cabecalhoSecao('O que os membros veem', ind, 'Na lista "Pessoas da igreja", todos veem seu nome, foto e Grupo da Casa. Você escolhe o resto.'),
      chave('telefone', 'Meu celular', 'Para os irmãos poderem te chamar no WhatsApp'),
      chave('aniversario', 'Meu aniversário', 'Só o dia e o mês, nunca o ano'),
      chave('bairro', 'Meu bairro', 'Ajuda a encontrar quem mora perto'),
      h('p', { class: 'pequeno' }, 'Pastores e o ADM sempre veem o seu cadastro completo, para cuidar de você. Os líderes do seu Grupo da Casa veem o seu contato.'),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Autorizações'),
      consentimento('imagem', 'Uso da minha imagem', 'Fotos e vídeos de cultos e eventos nas redes da igreja'),
      consentimento('email', 'Comunicados por e-mail', 'Avisos e novidades da igreja'),
    ),
  );
}

// ---------------------------------------------------------------------
// Meus dados (LGPD)
// ---------------------------------------------------------------------
const NOMES_CONSENTIMENTO: Record<string, string> = {
  termos: 'Termos de Uso', privacidade: 'Política de Privacidade', saude: 'Dados de saúde',
  imagem: 'Uso de imagem', email: 'Comunicados por e-mail',
};

async function secaoMeusDados(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const { data } = await supabase.from('consentimentos').select('tipo, aceito, versao, criado_em, meio')
    .eq('pessoa_id', eu.id).order('criado_em', { ascending: false });
  const historico = (data ?? []) as { tipo: string; aceito: boolean; versao: string | null; criado_em: string }[];
  const pedido = eu.exclusao_solicitada_em;

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, 'Baixar meus dados'),
      h('p', null, 'Um arquivo com o que a igreja guarda sobre você no app: cadastro, família, grupos, saúde e consentimentos, e também o que você escreveu, como reflexões, anotações, metas, pedidos de oração, mural e mensagens.'),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: async (e: Event) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        const { data: dados, error } = await supabase.rpc('meus_dados');
        b.disabled = false;
        if (error) return avisar(mensagemDeErro(error), 'erro');
        baixarJSON(`meus-dados-icb-${hojeCacador()}.json`, dados);
      } }, icone('instalar', 18), 'Baixar meus dados'),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Histórico de consentimentos'),
      historico.length
        ? h('ul', { class: 'lista-simples' }, historico.map((c) => h('li', null,
          h('span', null, h('strong', null, NOMES_CONSENTIMENTO[c.tipo] ?? c.tipo), ' — ', c.aceito ? 'autorizado' : 'não autorizado / retirado'),
          h('small', { class: 'pequeno' }, `${dataBR(c.criado_em)}${c.versao ? ` · versão ${dataBR(c.versao)}` : ''}`))))
        : h('p', { class: 'ajuda' }, 'Nenhum registro.'),
      h('p', { class: 'pequeno' }, 'Para mudar uma autorização, use a seção Privacidade ou Saúde.'),
    ),
    h('section', { class: 'cartao cartao-perigo' },
      h('h2', null, 'Excluir minha conta'),
      pedido
        ? h('div', null,
          h('p', null, `Você pediu a exclusão em ${dataBR(pedido)}. O ADM da igreja vai apagar os seus dados pessoais em breve.`),
          h('button', { class: 'botao botao-secundario', type: 'button', onclick: async () => {
            const { error } = await supabase.rpc('pedir_exclusao', { p_cancelar: true });
            if (error) return avisar(mensagemDeErro(error), 'erro');
            await recarregarPessoa();
            avisar('Pedido de exclusão cancelado.');
          } }, 'Cancelar o pedido'))
        : h('div', null,
          h('p', null, 'Seus dados pessoais serão apagados, junto com o que você escreveu no app: reflexões, anotações, metas, pedidos de oração, mural e mensagens. Ficam só registros sem identificação (por exemplo, a contagem de presença), os comprovantes de pagamento e o histórico de consentimentos, que a lei pede para guardar.'),
          h('button', { class: 'botao botao-perigo', type: 'button', onclick: async () => {
            if (!confirm('Pedir a exclusão da sua conta e dos seus dados pessoais?')) return;
            const { error } = await supabase.rpc('pedir_exclusao');
            if (error) return avisar(mensagemDeErro(error), 'erro');
            await recarregarPessoa();
            avisar('Pedido enviado. O ADM vai concluir a exclusão.');
          } }, 'Pedir exclusão')),
    ),
  );
}
