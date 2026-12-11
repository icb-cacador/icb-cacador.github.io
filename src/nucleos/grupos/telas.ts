// Telas de Grupos da Casa e Ministérios:
// Meu GC, encontrar um GC, página do grupo (liderança, participantes,
// pedidos), multiplicação, minha rede, pessoas sem GC e ministérios.
import { secaoEncaminhadosGC } from '../raizes/telas';
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, nomePapel, pode, type Papel } from '../base/sessao';
import { avatar } from '../pessoas/telas';
import { carregarBairros, dataBR, linkWhatsApp, PERFIS_GC } from '../pessoas/dados';
import {
  buscarPessoas, detalharGrupo, DIAS, FUNCOES, FUNCOES_AUXILIARES, FUNCOES_GC, haQuanto, listarGrupos,
  quando, rotaGrupo, rpc, STATUS_GRUPO, tituloGrupo,
  type GrupoDetalhe, type GrupoLista, type PessoaDoGrupo,
} from './dados';
import { cartaoEstudoDaSemana, rotuloSemana, situacaoRelatorios, type Situacao } from './relatorio';
import { atalhoMuralGrupo } from '../comunicacao/mural';
import { atalhoChatGrupo } from '../comunicacao/chat';
import { atalhosMinisterio } from '../escalas/escalas';

const SITUACAO: Record<Situacao['situacao'], [string, string]> = {
  enviado: ['Relatório enviado', 'selo-lider'],
  sem_encontro: ['Sem encontro (justificado)', ''],
  pendente: ['Relatório pendente', 'selo-pendente'],
};

// Ao recarregar depois de uma ação, mantém a tela (e a rolagem) até os dados novos chegarem.
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const falha = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));

/** Executa uma ação, avisa e redesenha. */
function acao(fn: () => Promise<unknown>, ok: string | null, depois: () => unknown) {
  return async (e?: Event) => {
    e?.preventDefault();
    const botao = (e?.currentTarget ?? null) as HTMLButtonElement | null;
    if (botao) botao.disabled = true;
    try {
      await fn();
      if (ok) avisar(ok);
      await depois();
    } catch (err) {
      if (botao) botao.disabled = false;
      avisar(mensagemDeErro(err), 'erro');
    }
  };
}

const lideresTexto = (g: GrupoLista) => {
  const nomes = g.lideres.map((l) => l.nome.split(' ')[0]);
  return nomes.length ? `${g.tipo === 'ministerio' ? 'Liderança' : 'Líderes'}: ${nomes.join(', ')}` : 'Liderança a definir';
};

const seloStatus = (status: string) => status !== 'aberto' &&
  h('span', { class: `selo ${status === 'pausado' ? 'selo-pendente' : 'selo-lider'}` }, STATUS_GRUPO[status as keyof typeof STATUS_GRUPO]);

// =====================================================================
// Meu GC (aba)
// =====================================================================
export async function telaMeuGC(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let gcs: GrupoLista[];
  try {
    gcs = await listarGrupos('grupo_da_casa');
  } catch (e) {
    return falha(alvo, e);
  }
  const meu = gcs.find((g) => g.meu_status === 'ativo');
  const pedido = gcs.find((g) => g.meu_status === 'pendente');
  const supervisiono = estado.minhasFuncoes.includes('supervisor') || pode('grupos', 'gerir');
  const pendentesRede = gcs.filter((g) => g.posso_gerir && g.id !== meu?.id).reduce((s, g) => s + (g.pendentes ?? 0), 0);

  const cartaoRede = supervisiono && h('a', { class: 'cartao cartao-link cartao-borda', href: '#/gc/rede' },
    icone('pessoas', 26),
    h('div', null,
      h('strong', null, 'Minha rede'),
      h('p', { class: 'pequeno' }, pendentesRede
        ? `${plural(pendentesRede, 'pedido de entrada esperando', 'pedidos de entrada esperando')} resposta.`
        : 'Todos os Grupos da Casa, pedidos e pessoas sem GC.')),
    icone('seta', 20));

  if (meu) {
    const existente = alvo.querySelector<HTMLElement>(`.grupo-pagina[data-id="${meu.id}"]`);
    const corpo = existente ?? h('div', { class: 'grupo-pagina', dataset: { id: meu.id } });
    if (!existente) {
      trocar(alvo, cartaoRede, corpo,
        h('a', { class: 'botao-link', href: '#/gc/grupos' }, 'Ver todos os Grupos da Casa', icone('seta', 16)));
    }
    return desenharGrupo(corpo, meu.id, () => telaMeuGC(alvo));
  }

  trocar(alvo,
    cartaoRede,
    pedido && h('section', { class: 'cartao cartao-borda' },
      h('p', { class: 'rotulo' }, 'Pedido enviado'),
      h('h2', null, tituloGrupo(pedido)),
      h('p', null, 'A liderança do grupo vai confirmar a sua participação. Enquanto isso, fique à vontade para falar com eles.'),
      h('button', { class: 'botao-link perigo', type: 'button',
        onclick: acao(() => rpc('sair_do_grupo', { p_grupo: pedido.id }), 'Pedido cancelado.', () => telaMeuGC(alvo)) }, 'Cancelar pedido'),
    ),
    !pedido && h('section', { class: 'cartao cartao-azul' },
      h('h2', null, 'Encontre o seu Grupo da Casa'),
      h('p', null, 'Os Grupos da Casa são encontros semanais nas casas, para cuidar, crescer e fazer amigos. Somos uma igreja em grupos!'),
    ),
    listaDeGCs(gcs, () => telaMeuGC(alvo)),
  );
}

// =====================================================================
// Encontrar um Grupo da Casa
// =====================================================================
export async function telaTodosGCs(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  try {
    const gcs = await listarGrupos('grupo_da_casa');
    trocar(alvo, listaDeGCs(gcs, () => telaTodosGCs(alvo)));
  } catch (e) {
    falha(alvo, e);
  }
}

function listaDeGCs(gcs: GrupoLista[], recarregar: () => unknown) {
  const perfis = [...new Set(gcs.map((g) => g.perfil).filter(Boolean))] as string[];
  let filtro = '';
  const lista = h('ul', { class: 'lista-grupos' });
  const temGC = gcs.some((g) => g.meu_status === 'ativo');
  const desenhar = () => trocar(lista, gcs.filter((g) => !filtro || g.perfil === filtro).map((g) =>
    h('li', { class: 'grupo-item' },
      h('a', { class: 'grupo-item-link', href: rotaGrupo(g) },
        h('span', { class: 'rotulo' }, g.perfil ? PERFIS_GC[g.perfil] : 'Grupo da Casa'),
        h('strong', null, g.nome, ' ', seloStatus(g.status)),
        h('span', { class: 'pequeno' }, [quando(g), g.bairro].filter(Boolean).join(' · ') || 'Dia e local a combinar'),
        h('span', { class: 'pequeno' }, lideresTexto(g)),
      ),
      g.meu_status === 'ativo' ? h('span', { class: 'selo selo-lider' }, 'Meu GC')
        : g.meu_status === 'pendente' ? h('span', { class: 'selo selo-pendente' }, 'Pedido enviado')
        : !temGC && g.status !== 'pausado' && h('button', { class: 'botao botao-secundario', type: 'button',
            onclick: acao(() => rpc('pedir_entrada_grupo', { p_grupo: g.id }),
              'Pedido enviado! A liderança do grupo vai confirmar.', recarregar) }, 'Quero participar'),
    )));
  const pilulas = perfis.length > 1 && h('div', { class: 'pilulas', role: 'radiogroup', 'aria-label': 'Filtrar por perfil' },
    [['', 'Todos'], ...perfis.sort().map((p) => [p, PERFIS_GC[p] ?? p])].map(([v, r]) =>
      h('label', { class: 'pilula' },
        h('input', { type: 'radio', name: 'perfil-gc', value: v, checked: v === '',
          onchange: () => { filtro = v; desenhar(); } }), r)));
  desenhar();
  return h('section', { class: 'secao-grupos' },
    h('h2', { class: 'titulo-secao' }, 'Grupos da Casa'),
    pilulas,
    lista,
    temGC && h('p', { class: 'pequeno' }, 'Para mudar de grupo, fale com a liderança do seu GC ou do grupo novo.'),
  );
}

// =====================================================================
// Página do grupo (GC ou ministério)
// =====================================================================
export async function telaGrupo(alvo: HTMLElement, params: Record<string, string>) {
  carregando(alvo);
  await desenharGrupo(alvo, params.id, () => telaGrupo(alvo, params));
}

async function desenharGrupo(alvo: HTMLElement, id: string, recarregar: () => unknown): Promise<void> {
  let d: GrupoDetalhe;
  try {
    d = await detalharGrupo(id);
  } catch (e) {
    return falha(alvo, e);
  }
  const encaminhados = d.grupo.tipo === 'grupo_da_casa' && d.posso_gerir ? await secaoEncaminhadosGC(id).catch(() => null) : null;
  const g = d.grupo;
  const ehGC = g.tipo === 'grupo_da_casa';
  const feito = (ok: string | null) => (fn: () => Promise<unknown>) => acao(fn, ok, recarregar);

  // --- Cabeçalho ---
  const mapa = g.endereco && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${g.endereco}, Caçador - SC`)}`;
  const topo = h('section', { class: 'cartao grupo-topo' },
    h('p', { class: 'rotulo' }, ehGC ? (g.perfil ? `Grupo da Casa · ${PERFIS_GC[g.perfil]}` : 'Grupo da Casa') : 'Ministério'),
    h('h2', null, g.nome, ' ', seloStatus(g.status), !g.ativo && h('span', { class: 'selo selo-pendente' }, 'Arquivado')),
    (quando(g) || g.bairro) && h('p', { class: 'grupo-quando' }, icone('relogio', 18), [quando(g), g.bairro].filter(Boolean).join(' · ')),
    g.endereco && h('p', { class: 'grupo-quando' }, icone('casa', 18),
      h('span', null, g.endereco, ' · ', h('a', { href: mapa as string, target: '_blank', rel: 'noopener' }, 'Abrir no mapa'))),
    g.descricao && h('p', null, g.descricao),
    g.origem && h('p', { class: 'pequeno' }, `Nasceu da multiplicação do grupo ${g.origem}${g.multiplicado_em ? ` em ${dataBR(g.multiplicado_em)}` : ''}.`),
    g.filhos.length > 0 && h('p', { class: 'pequeno' }, `🌱 Já multiplicou: ${g.filhos.map((f) => f.nome).join(', ')}.`),
    !d.meu_status && g.ativo && g.status !== 'pausado' && h('button', { class: 'botao botao-primario', type: 'button',
      onclick: feito(ehGC ? 'Pedido enviado! A liderança do grupo vai confirmar.' : 'Pedido enviado! A liderança do ministério vai confirmar.')(
        () => rpc('pedir_entrada_grupo', { p_grupo: g.id })) }, ehGC ? 'Quero participar' : 'Quero servir'),
    d.meu_status === 'pendente' && h('p', { class: 'nota' }, 'Seu pedido foi enviado. A liderança vai confirmar.',
      ' ', h('button', { class: 'botao-link perigo', type: 'button',
        onclick: feito('Pedido cancelado.')(() => rpc('sair_do_grupo', { p_grupo: g.id })) }, 'Cancelar pedido')),
  );

  // --- Pedidos de entrada ---
  const pedidos = d.pendentes && d.pendentes.length > 0 && h('section', { class: 'cartao cartao-borda' },
    h('h2', null, `Pedidos de entrada (${d.pendentes.length})`),
    h('ul', { class: 'lista-simples' }, d.pendentes.map((p) => h('li', null,
      h('span', { class: 'pessoa-linha' }, avatar(p, 40),
        h('span', null, h('strong', null, p.nome),
          h('small', { class: 'pequeno' }, [nomePapel(p.papel as Papel), p.pedido_em && `pedido ${haQuanto(p.pedido_em)}`,
            p.gc_atual && `hoje no GC ${p.gc_atual}`].filter(Boolean).join(' · ')))),
      h('span', { class: 'linha-botoes' },
        p.telefone && h('a', { class: 'botao-icone', href: linkWhatsApp(p.telefone), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${p.nome}` }, icone('conversa', 20)),
        h('button', { class: 'botao botao-primario', type: 'button',
          onclick: feito(`${p.nome.split(' ')[0]} agora faz parte do grupo!`)(() => rpc('responder_pedido_grupo', { p_grupo: g.id, p_pessoa: p.pessoa_id, p_aceitar: true })) }, 'Aceitar'),
        h('button', { class: 'botao botao-secundario', type: 'button',
          onclick: feito('Pedido recusado.')(() => rpc('responder_pedido_grupo', { p_grupo: g.id, p_pessoa: p.pessoa_id, p_aceitar: false })) }, 'Recusar'),
      )))),
  );

  // --- Liderança ---
  const funcoesPossiveis = ehGC
    ? FUNCOES_GC.filter((f) => d.posso_definir_lideres || (d.posso_definir_auxiliares && FUNCOES_AUXILIARES.includes(f)))
    : d.posso_definir_lideres ? ['lider', 'colider'] : [];
  const lideranca = h('section', { class: 'cartao' },
    h('h2', null, 'Liderança'),
    d.lideranca.length
      ? h('ul', { class: 'lista-simples' }, d.lideranca.map((l) => h('li', null,
          h('span', { class: 'pessoa-linha' }, avatar(l, 40), h('span', null, h('strong', null, l.nome), h('small', { class: 'pequeno' }, FUNCOES[l.funcao!] ?? l.funcao))),
          funcoesPossiveis.includes(l.funcao!) && h('button', { class: 'botao-link perigo', type: 'button',
            onclick: async (e: Event) => {
              if (!confirm(`Tirar ${l.nome} da função de ${FUNCOES[l.funcao!]}?`)) return;
              await feito('Liderança atualizada.')(() => rpc('definir_funcao_grupo', { p_grupo: g.id, p_pessoa: l.pessoa_id, p_funcao: l.funcao, p_ativa: false }))(e);
            } }, 'Tirar'),
        )))
      : h('p', { class: 'pequeno' }, 'A liderança ainda não foi definida.'),
    funcoesPossiveis.length > 0 && formLideranca(g.id, funcoesPossiveis, d.participantes ?? [], recarregar),
  );

  // --- Participantes ---
  const participantes = d.participantes && h('section', { class: 'cartao' },
    h('h2', null, `Participantes (${d.participantes.length})`),
    h('ul', { class: 'lista-simples lista-participantes' }, d.participantes.map((p) => linhaParticipante(d, p, recarregar))),
    d.posso_gerir && g.ativo && formAdicionar(g.id, recarregar),
  );

  // --- Gestão do grupo ---
  const [situacao, estudo] = await Promise.all([
    d.posso_gerir && ehGC ? situacaoRelatorios().then((l) => l.find((x) => x.grupo_id === g.id)).catch(() => undefined) : undefined,
    ehGC && estado.veEstudoGC ? cartaoEstudoDaSemana().catch(() => null) : null,
  ]);
  const gestao = d.posso_gerir && h('section', { class: 'cartao' },
    h('h2', null, 'Gestão do grupo'),
    ehGC && g.ativo && h('a', { class: `atalho${situacao?.situacao === 'pendente' ? ' atalho-destaque' : ''}`, href: `#/gc/${g.id}/relatorio` },
      h('span', { class: 'atalho-icone' }, icone('ficha', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Relatório semanal'),
        h('small', null, situacao
          ? `Semana de ${rotuloSemana(situacao.semana)}: ${SITUACAO[situacao.situacao][0].toLowerCase()}`
          : 'Presença, visitantes e tema em menos de 1 minuto')),
      icone('seta', 16)),
    ehGC && h('a', { class: 'atalho', href: `#/gc/${g.id}/painel` },
      h('span', { class: 'atalho-icone' }, icone('grafico', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Painel do grupo'), h('small', null, 'Presença, quem está faltando e multiplicação')),
      icone('seta', 16)),
    ehGC && h('a', { class: 'atalho', href: `#/gc/${g.id}/relatorios` },
      h('span', { class: 'atalho-icone' }, icone('agenda', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Relatórios anteriores'), h('small', null, 'Presença ao longo das semanas')),
      icone('seta', 16)),
    d.posso_multiplicar && g.ativo && h('a', { class: 'atalho', href: `#/gc/${g.id}/multiplicar` },
      h('span', { class: 'atalho-icone' }, icone('crescer', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Multiplicar este grupo'), h('small', null, 'Criar um novo GC com parte dos participantes')),
      icone('seta', 16)),
    await formEditarGrupo(d, recarregar),
  );

  trocar(alvo,
    topo,
    estudo,
    d.participantes && g.ativo && h('section', { class: 'cartao cartao-atalho' },
      (d.meu_status === 'ativo' || d.lideranca.some((l) => l.pessoa_id === estado.pessoa?.id && l.funcao !== 'supervisor'))
        && atalhoChatGrupo(g.id, ehGC),
      atalhoMuralGrupo(g.id, ehGC)),
    pedidos,
    encaminhados,
    !ehGC && g.ativo && atalhosMinisterio(g.id, d.meu_status === 'ativo', !!d.posso_gerir || estado.pessoa?.papel === 'pastor' || estado.pessoa?.papel === 'adm'),
    lideranca,
    participantes,
    !d.participantes && h('p', { class: 'pequeno' }, ehGC
      ? 'Os participantes e o endereço aparecem para quem faz parte do grupo.'
      : 'Os participantes aparecem para quem serve no ministério.'),
    gestao,
    d.meu_status === 'ativo' && h('button', { class: 'botao-link perigo', type: 'button', onclick: async (e: Event) => {
      if (!confirm(`Sair ${ehGC ? 'do Grupo da Casa' : 'do ministério'} ${g.nome}?`)) return;
      await feito(ehGC ? 'Você saiu do grupo.' : 'Você saiu do ministério.')(() => rpc('sair_do_grupo', { p_grupo: g.id }))(e);
    } }, ehGC ? 'Sair deste Grupo da Casa' : 'Sair deste ministério'),
  );
}

function linhaParticipante(d: GrupoDetalhe, p: PessoaDoGrupo, recarregar: () => unknown) {
  const g = d.grupo;
  const eu = p.pessoa_id === estado.pessoa?.id;
  const funcoes = (p.funcoes ?? []).map((f) => FUNCOES[f] ?? f);
  const info = [funcoes.join(', '), p.aniversario && `🎂 ${p.aniversario}`, p.atuacoes?.length ? p.atuacoes.join(', ') : '']
    .filter(Boolean).join(' · ');
  const atuacoes = g.tipo === 'ministerio' && d.posso_gerir && g.atuacoes.length > 0 && h('details', { class: 'atuacoes' },
    h('summary', null, 'Atuações'),
    h('div', { class: 'pilulas' }, g.atuacoes.map((a) => h('label', { class: 'pilula' },
      h('input', { type: 'checkbox', value: a, checked: (p.atuacoes ?? []).includes(a), onchange: async (e: Event) => {
        const caixa = (e.target as HTMLInputElement).closest('.pilulas')!;
        const marcadas = [...caixa.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value);
        try {
          await rpc('definir_atuacoes', { p_grupo: g.id, p_pessoa: p.pessoa_id, p_atuacoes: marcadas });
          avisar('Atuações salvas.');
        } catch (err) {
          avisar(mensagemDeErro(err), 'erro');
        }
      } }), a))),
  );
  return h('li', null,
    h('span', { class: 'pessoa-linha' }, avatar(p, 40),
      h('span', null, h('strong', null, p.nome, eu && h('span', { class: 'pequeno' }, ' (você)')),
        info && h('small', { class: 'pequeno' }, info))),
    h('span', { class: 'linha-botoes' },
      p.telefone && !eu && h('a', { class: 'botao-icone', href: linkWhatsApp(p.telefone), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${p.nome}` }, icone('conversa', 20)),
      d.posso_gerir && !eu && h('button', { class: 'botao-link perigo', type: 'button', onclick: async (e: Event) => {
        if (!confirm(`Tirar ${p.nome} do grupo? O histórico de participação fica guardado.`)) return;
        await acao(() => rpc('remover_do_grupo', { p_grupo: g.id, p_pessoa: p.pessoa_id }), 'Participante removido.', recarregar)(e);
      } }, 'Tirar'),
    ),
    atuacoes,
  );
}

/** Campo de busca de pessoas (participantes primeiro; depois a igreja toda). */
function seletorPessoa(aoEscolher: (p: { id: string; nome: string }) => void, sugestoes: PessoaDoGrupo[] = [], rotulo = 'Buscar pessoa pelo nome') {
  const resultados = h('ul', { class: 'lista-busca' });
  let timer = 0;
  const mostrar = (itens: { id: string; nome: string; detalhe?: string | null }[]) => trocar(resultados, itens.map((x) =>
    h('li', null, h('button', { type: 'button', class: 'busca-item', onclick: () => { aoEscolher(x); entrada.value = ''; trocar(resultados); } },
      h('strong', null, x.nome), x.detalhe && h('small', { class: 'pequeno' }, x.detalhe)))));
  const entrada = h('input', { type: 'search', placeholder: rotulo, 'aria-label': rotulo, autocomplete: 'off',
    oninput: () => {
      clearTimeout(timer);
      const t = entrada.value.trim();
      const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const locais = sugestoes.filter((s) => t && norm(s.nome).includes(norm(t))).map((s) => ({ id: s.pessoa_id, nome: s.nome, detalhe: 'Participante' }));
      if (t.length < 2) return mostrar(locais);
      timer = window.setTimeout(async () => {
        try {
          const r = await buscarPessoas(t);
          const ids = new Set(locais.map((l) => l.id));
          mostrar([...locais, ...r.filter((x) => !ids.has(x.id)).map((x) => ({ id: x.id, nome: x.nome, detalhe: x.gc ? `GC ${x.gc}` : 'Sem Grupo da Casa' }))]);
        } catch (e) {
          avisar(mensagemDeErro(e), 'erro');
        }
      }, 250);
    } });
  return h('div', { class: 'seletor-pessoa' }, entrada, resultados);
}

function formLideranca(grupo: string, funcoes: string[], participantes: PessoaDoGrupo[], recarregar: () => unknown) {
  let escolhida: { id: string; nome: string } | null = null;
  const funcao = h('select', { 'aria-label': 'Função' }, funcoes.map((f) => h('option', { value: f }, FUNCOES[f])));
  const nome = h('p', { class: 'pequeno' }, 'Ninguém escolhido ainda.');
  const salvar = h('button', { class: 'botao botao-primario', type: 'button', disabled: true,
    onclick: (e: Event) => escolhida && acao(() => rpc('definir_funcao_grupo', { p_grupo: grupo, p_pessoa: escolhida!.id, p_funcao: funcao.value, p_ativa: true }),
      'Liderança atualizada.', recarregar)(e) }, 'Salvar');
  return h('details', { class: 'form-detalhe' },
    h('summary', null, 'Definir liderança'),
    h('label', { class: 'campo' }, 'Função', funcao),
    seletorPessoa((p) => { escolhida = p; nome.textContent = `Escolhido(a): ${p.nome}`; salvar.disabled = false; }, participantes),
    nome,
    salvar,
  );
}

function formAdicionar(grupo: string, recarregar: () => unknown) {
  return h('details', { class: 'form-detalhe' },
    h('summary', null, 'Adicionar participante'),
    h('p', { class: 'pequeno' }, 'Se a pessoa estiver em outro Grupo da Casa, ela passa para este (o histórico fica guardado).'),
    seletorPessoa(async (p) => {
      if (!confirm(`Adicionar ${p.nome} ao grupo?`)) return;
      await acao(() => rpc('adicionar_ao_grupo', { p_grupo: grupo, p_pessoa: p.id }), `${p.nome.split(' ')[0]} foi adicionado(a).`, recarregar)();
    }),
  );
}

async function formEditarGrupo(d: GrupoDetalhe, recarregar: () => unknown) {
  const g = d.grupo;
  const ehGC = g.tipo === 'grupo_da_casa';
  const tudo = d.posso_editar_tudo;
  const nomeEPerfil = tudo || d.posso_multiplicar; // gestão ou supervisor
  const bairros = await carregarBairros();
  const nome = h('input', { type: 'text', value: g.nome, required: true });
  const perfil = h('select', null, Object.entries(PERFIS_GC).map(([v, r]) => h('option', { value: v, selected: g.perfil === v }, r)));
  const dia = h('select', null, h('option', { value: '' }, 'A definir'), DIAS.map((r, i) => h('option', { value: String(i), selected: g.dia_semana === i }, r)));
  const hora = h('input', { type: 'time', value: g.horario ?? '' });
  const bairro = h('select', null, h('option', { value: '' }, 'A definir'), bairros.map((b) => h('option', { value: b.id, selected: b.id === g.bairro_id }, b.nome)));
  const endereco = h('input', { type: 'text', value: g.endereco ?? '', placeholder: 'Rua e número (só os participantes veem)' });
  const descricao = h('textarea', { rows: 3, placeholder: ehGC ? 'Ex.: para quem é o grupo, o que esperar do encontro' : 'O que o ministério faz' }, g.descricao ?? '');
  const status = h('select', null, Object.entries(STATUS_GRUPO).map(([v, r]) => h('option', { value: v, selected: g.status === v }, r)));
  const atuacoes = h('textarea', { rows: 2, placeholder: 'Separe por vírgula: Vocal, Violão, Som' }, g.atuacoes.join(', '));
  const publico = h('input', { type: 'checkbox', checked: g.publico });

  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar');
  const form = h('form', { onsubmit: (e: Event) => {
    const dados: Record<string, unknown> = {
      dia_semana: dia.value, horario: hora.value, bairro_id: bairro.value, endereco: endereco.value,
      descricao: descricao.value, status: status.value,
    };
    if (nomeEPerfil) { dados.nome = nome.value; if (ehGC) dados.perfil = perfil.value; }
    if (tudo) { dados.publico = publico.checked; if (!ehGC) dados.atuacoes = atuacoes.value.split(',').map((s) => s.trim()).filter(Boolean); }
    return acao(() => rpc('editar_grupo', { p_grupo: g.id, p_dados: dados }), 'Grupo atualizado.', recarregar)(e);
  } },
    nomeEPerfil && h('div', { class: ehGC ? 'grade-2' : '' },
      h('label', { class: 'campo' }, 'Nome', nome),
      ehGC && h('label', { class: 'campo' }, 'Perfil', perfil)),
    h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Dia do encontro', dia), h('label', { class: 'campo' }, 'Horário', hora)),
    h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Bairro', bairro), h('label', { class: 'campo' }, 'Situação', status)),
    h('label', { class: 'campo' }, 'Endereço', endereco),
    h('label', { class: 'campo' }, 'Descrição', descricao),
    tudo && !ehGC && h('label', { class: 'campo' }, 'Atuações do ministério', atuacoes),
    tudo && h('label', { class: 'checkbox' }, publico, h('span', null, 'Aparece no site público (sem o endereço)')),
    salvar,
    tudo && g.ativo && h('button', { class: 'botao-link perigo', type: 'button', onclick: async (e: Event) => {
      if (!confirm(`Arquivar ${g.nome}? Ele deixa de aparecer nas listas; o histórico fica guardado.`)) return;
      await acao(() => rpc('editar_grupo', { p_grupo: g.id, p_dados: { ativo: false } }), 'Grupo arquivado.', recarregar)(e);
    } }, 'Arquivar grupo'),
    tudo && !g.ativo && h('button', { class: 'botao-link', type: 'button',
      onclick: acao(() => rpc('editar_grupo', { p_grupo: g.id, p_dados: { ativo: true } }), 'Grupo reativado.', recarregar) }, 'Reativar grupo'),
  );
  return h('details', { class: 'form-detalhe' }, h('summary', null, 'Editar informações'), form);
}

// =====================================================================
// Multiplicação guiada
// =====================================================================
export async function telaMultiplicar(alvo: HTMLElement, params: Record<string, string>) {
  carregando(alvo);
  let d: GrupoDetalhe;
  try {
    d = await detalharGrupo(params.id);
  } catch (e) {
    return falha(alvo, e);
  }
  if (!d.posso_multiplicar || !d.participantes) {
    return trocar(alvo, h('p', { class: 'erro' }, 'Só o supervisor da rede ou a gestão podem multiplicar um Grupo da Casa.'));
  }
  const g = d.grupo;
  const nome = h('input', { type: 'text', required: true, placeholder: 'Ex.: nomes dos novos líderes' });
  const lider = h('select', { required: true });
  const resumo = h('p', { class: 'nota' });
  const caixas = d.participantes.map((p) => h('input', { type: 'checkbox', value: p.pessoa_id, dataset: { nome: p.nome } }));
  const atualizar = () => {
    const vao = caixas.filter((c) => c.checked);
    const atual = lider.value;
    trocar(lider, h('option', { value: '' }, vao.length ? 'Escolha o líder' : 'Marque primeiro quem vai'),
      vao.map((c) => h('option', { value: c.value, selected: c.value === atual }, c.dataset.nome!)));
    resumo.textContent = `${plural(vao.length, 'pessoa vai', 'pessoas vão')} para o novo grupo · ${plural(d.participantes!.length - vao.length, 'continua', 'continuam')} em ${g.nome}.`;
  };
  caixas.forEach((c) => c.addEventListener('change', atualizar));
  atualizar();
  const confirmar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Multiplicar o grupo');
  trocar(alvo,
    h('section', { class: 'cartao cartao-azul' },
      h('p', { class: 'rotulo' }, 'Multiplicação'),
      h('h2', null, tituloGrupo(g)),
      h('p', null, 'Um grupo que multiplica é um grupo saudável! O novo GC nasce com o mesmo perfil, dia e horário — depois dá para ajustar. A participação de cada um no grupo atual fica no histórico.'),
    ),
    h('form', { class: 'cartao', onsubmit: async (e: Event) => {
      e.preventDefault();
      const pessoas = caixas.filter((c) => c.checked).map((c) => c.value);
      if (!pessoas.length) return avisar('Marque quem vai para o novo grupo.', 'erro');
      if (!lider.value) return avisar('Escolha o líder do novo grupo.', 'erro');
      if (!confirm(`Criar o grupo "${nome.value}" com ${plural(pessoas.length, 'pessoa', 'pessoas')}?`)) return;
      confirmar.disabled = true;
      try {
        const novo = await rpc<string>('multiplicar_grupo', { p_grupo: g.id, p_nome: nome.value, p_pessoas: pessoas, p_lider: lider.value });
        avisar('Grupo multiplicado! 🌱');
        location.hash = `#/gc/${novo}`;
      } catch (err) {
        confirmar.disabled = false;
        avisar(mensagemDeErro(err), 'erro');
      }
    } },
      h('label', { class: 'campo' }, '1. Nome do novo grupo', nome),
      h('fieldset', { class: 'campo' }, h('legend', null, '2. Quem vai para o novo grupo'),
        h('div', { class: 'escolhas' }, d.participantes.map((p, i) => h('label', { class: 'escolha' }, caixas[i],
          h('span', null, h('strong', null, p.nome), p.funcoes?.length ? h('small', null, p.funcoes.map((f) => FUNCOES[f] ?? f).join(', ')) : null))))),
      h('label', { class: 'campo' }, '3. Líder do novo grupo', lider),
      resumo,
      confirmar,
    ),
  );
}

// =====================================================================
// Minha rede (supervisor e gestão)
// =====================================================================
export async function telaRede(alvo: HTMLElement) {
  carregando(alvo);
  let gcs: GrupoLista[];
  let situacoes: Situacao[] = [];
  try {
    [gcs, situacoes] = await Promise.all([listarGrupos('grupo_da_casa'), situacaoRelatorios().catch(() => [])]);
  } catch (e) {
    return falha(alvo, e);
  }
  const sit = new Map(situacoes.map((x) => [x.grupo_id, x]));
  const pendentesRel = situacoes.filter((x) => x.situacao === 'pendente').length;
  const meus = pode('grupos', 'gerir') ? gcs : gcs.filter((g) => g.posso_gerir);
  const podeVerSemGC = pode('grupos', 'ver_sem_gc') || pode('grupos', 'gerir');
  const redes = [...new Map(meus.map((g) => [g.pai_id, g.rede ?? 'Rede'])).entries()];
  const totalPessoas = meus.reduce((s, g) => s + g.participantes, 0);
  const totalPedidos = meus.reduce((s, g) => s + (g.pendentes ?? 0), 0);

  const novoNome = h('input', { type: 'text', required: true, placeholder: 'Ex.: Paulo e Ana' });
  const novoPerfil = h('select', null, Object.entries(PERFIS_GC).map(([v, r]) => h('option', { value: v }, r)));
  const novaRede = h('select', null, redes.map(([id, nome]) => h('option', { value: id ?? '' }, nome)));
  const formNovo = redes.length > 0 && h('details', { class: 'cartao form-detalhe' },
    h('summary', null, 'Novo Grupo da Casa'),
    h('form', { onsubmit: async (e: Event) => {
      e.preventDefault();
      try {
        const id = await rpc<string>('criar_grupo', { p_tipo: 'grupo_da_casa', p_nome: novoNome.value, p_pai: novaRede.value, p_perfil: novoPerfil.value });
        avisar('Grupo criado! Agora defina a liderança.');
        location.hash = `#/gc/${id}`;
      } catch (err) {
        avisar(mensagemDeErro(err), 'erro');
      }
    } },
      h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Nome', novoNome), h('label', { class: 'campo' }, 'Perfil', novoPerfil)),
      redes.length > 1 && h('label', { class: 'campo' }, 'Rede', novaRede),
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Criar grupo'),
    ));

  trocar(alvo,
    h('div', { class: 'numeros' },
      h('div', null, h('strong', null, String(meus.length)), h('span', null, 'Grupos da Casa')),
      h('div', null, h('strong', null, String(totalPessoas)), h('span', null, 'participantes')),
      h('div', { class: totalPedidos ? 'numero-alerta' : '' }, h('strong', null, String(totalPedidos)), h('span', null, 'pedidos esperando')),
      h('div', { class: pendentesRel ? 'numero-alerta' : '' }, h('strong', null, String(pendentesRel)), h('span', null, 'relatórios pendentes')),
    ),
    podeVerSemGC && h('a', { class: 'atalho', href: '#/gc/sem-gc' },
      h('span', { class: 'atalho-icone' }, icone('pessoas', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'Pessoas sem Grupo da Casa'), h('small', null, 'Quem ainda não participa — para convidar e encaminhar')),
      icone('seta', 16)),
    redes.map(([, nomeRede]) => h('section', { class: 'secao-grupos' },
      h('h2', { class: 'titulo-secao' }, nomeRede),
      h('ul', { class: 'lista-grupos' }, meus.filter((g) => (g.rede ?? 'Rede') === nomeRede).map((g) => h('li', { class: 'grupo-item' },
        h('a', { class: 'grupo-item-link', href: rotaGrupo(g) },
          h('span', { class: 'rotulo' }, g.perfil ? PERFIS_GC[g.perfil] : 'Grupo da Casa'),
          h('strong', null, g.nome, ' ', seloStatus(g.status)),
          h('span', { class: 'pequeno' }, `${plural(g.participantes, 'participante', 'participantes')} · ${lideresTexto(g)}`),
          h('span', { class: 'pequeno' }, quando(g) || 'Dia e horário a definir'),
          sit.get(g.id) && h('span', { class: `selo ${SITUACAO[sit.get(g.id)!.situacao][1]}` },
            SITUACAO[sit.get(g.id)!.situacao][0],
            sit.get(g.id)!.situacao === 'enviado' ? ` · ${sit.get(g.id)!.presentes}/${sit.get(g.id)!.participantes}` : ''),
        ),
        g.pendentes ? h('span', { class: 'selo selo-pendente' }, plural(g.pendentes, 'pedido', 'pedidos')) : icone('seta', 18),
      ))),
    )),
    formNovo,
  );
}

// =====================================================================
// Pessoas sem Grupo da Casa
// =====================================================================
interface SemGC { id: string; nome: string; foto_url: string | null; papel: Papel; telefone: string | null; bairro: string | null; cadastro: string; pedido: string | null }

export async function telaSemGC(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let pessoas: SemGC[];
  let gcs: GrupoLista[];
  try {
    [pessoas, gcs] = await Promise.all([rpc<SemGC[]>('pessoas_sem_gc'), listarGrupos('grupo_da_casa')]);
  } catch (e) {
    return falha(alvo, e);
  }
  const gerencio = gcs.filter((g) => g.posso_gerir);
  let filtro = '';
  const lista = h('ul', { class: 'lista-pessoas' });
  const contagem = h('p', { class: 'pequeno' });
  const desenhar = () => {
    const vis = pessoas.filter((p) => !filtro || p.papel === filtro);
    contagem.textContent = plural(vis.length, 'pessoa', 'pessoas');
    trocar(lista, vis.map((p) => {
      const destino = h('select', { 'aria-label': `Colocar ${p.nome} em um Grupo da Casa` },
        h('option', { value: '' }, 'Colocar no GC…'), gerencio.map((g) => h('option', { value: g.id }, tituloGrupo(g))));
      destino.addEventListener('change', async () => {
        const g = gerencio.find((x) => x.id === destino.value);
        if (!g || !confirm(`Colocar ${p.nome} no GC ${g.nome}?`)) { destino.value = ''; return; }
        await acao(() => rpc('adicionar_ao_grupo', { p_grupo: g.id, p_pessoa: p.id }), `${p.nome.split(' ')[0]} agora está no GC ${g.nome}.`,
          () => telaSemGC(alvo))();
      });
      return h('li', { class: 'pessoa-item pessoa-item-quebra' },
        avatar(p, 44),
        h('div', { class: 'pessoa-info' },
          h('strong', null, p.nome),
          h('span', { class: 'pequeno' }, [nomePapel(p.papel), p.bairro, `desde ${dataBR(p.cadastro)}`].filter(Boolean).join(' · ')),
          p.pedido && h('span', { class: 'selo selo-pendente' }, `Pediu para entrar: ${p.pedido}`),
        ),
        p.telefone && h('a', { class: 'botao-icone', href: linkWhatsApp(p.telefone), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${p.nome}` }, icone('conversa', 20)),
        gerencio.length > 0 && destino,
      );
    }));
  };
  const papeis = [...new Set(pessoas.map((p) => p.papel))];
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'Pessoas ativas que ainda não participam de nenhum Grupo da Casa. Um bom lugar para começar o cuidado!'),
    papeis.length > 1 && h('div', { class: 'pilulas', role: 'radiogroup', 'aria-label': 'Filtrar por papel' },
      [['', 'Todos'], ...papeis.map((p) => [p, nomePapel(p)])].map(([v, r]) => h('label', { class: 'pilula' },
        h('input', { type: 'radio', name: 'papel-sem-gc', value: v, checked: v === '', onchange: () => { filtro = v; desenhar(); } }), r))),
    contagem,
    pessoas.length ? lista : h('p', { class: 'vazio' }, 'Todo mundo já está em um Grupo da Casa. Glória a Deus! 🙌'),
  );
  desenhar();
}

// =====================================================================
// Ministérios
// =====================================================================
export async function telaMinisterios(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let ms: GrupoLista[];
  try {
    ms = await listarGrupos('ministerio');
  } catch (e) {
    return falha(alvo, e);
  }
  const recarregar = () => telaMinisterios(alvo);
  const nome = h('input', { type: 'text', required: true, placeholder: 'Ex.: Mídia' });
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'Servir é demonstrar o amor de Deus. Veja onde você pode usar os seus dons.'),
    h('ul', { class: 'lista-grupos' }, ms.map((m) => h('li', { class: 'grupo-item' },
      h('a', { class: 'grupo-item-link', href: rotaGrupo(m) },
        h('strong', null, m.nome),
        m.descricao && h('span', { class: 'pequeno grupo-descricao' }, m.descricao),
        h('span', { class: 'pequeno' }, `${lideresTexto(m)} · ${plural(m.participantes, 'pessoa servindo', 'pessoas servindo')}`),
      ),
      m.meu_status === 'ativo' ? h('span', { class: 'selo selo-lider' }, 'Eu sirvo')
        : m.meu_status === 'pendente' ? h('span', { class: 'selo selo-pendente' }, 'Pedido enviado')
        : m.pendentes ? h('span', { class: 'selo selo-pendente' }, plural(m.pendentes, 'pedido', 'pedidos'))
        : h('button', { class: 'botao botao-secundario', type: 'button',
            onclick: acao(() => rpc('pedir_entrada_grupo', { p_grupo: m.id }), 'Pedido enviado! A liderança do ministério vai confirmar.', recarregar) }, 'Quero servir'),
    ))),
    pode('grupos', 'gerir') && h('details', { class: 'cartao form-detalhe' },
      h('summary', null, 'Novo ministério'),
      h('form', { onsubmit: async (e: Event) => {
        e.preventDefault();
        try {
          const id = await rpc<string>('criar_grupo', { p_tipo: 'ministerio', p_nome: nome.value });
          avisar('Ministério criado! Agora defina a liderança e as atuações.');
          location.hash = `#/ministerios/${id}`;
        } catch (err) {
          avisar(mensagemDeErro(err), 'erro');
        }
      } }, h('label', { class: 'campo' }, 'Nome', nome), h('button', { class: 'botao botao-primario', type: 'submit' }, 'Criar ministério'))),
  );
}

// =====================================================================
// Aviso do Início para quem lidera: pedidos esperando resposta
// =====================================================================
export async function avisosLideranca(): Promise<HTMLElement[]> {
  const lidera = ['lider', 'colider', 'supervisor'].some((f) => estado.minhasFuncoes.includes(f)) || pode('grupos', 'gerir');
  if (!lidera) return [];
  const [gs, situacoes] = await Promise.all([listarGrupos(), situacaoRelatorios().catch(() => [] as Situacao[])]);
  // Relatório pendente: só para quem lidera o próprio GC (o supervisor vê na rede)
  const meusGCs = new Set(gs.filter((g) => g.tipo === 'grupo_da_casa' && g.meu_status === 'ativo' && g.posso_gerir).map((g) => g.id));
  const relatorios = situacoes.filter((x) => x.situacao === 'pendente' && meusGCs.has(x.grupo_id)).map((x) => {
    const g = gs.find((y) => y.id === x.grupo_id)!;
    return h('a', { class: 'cartao cartao-borda cartao-link', href: `#/gc/${g.id}/relatorio` },
      icone('ficha', 26),
      h('div', null, h('strong', null, `Relatório do GC ${g.nome}`),
        h('p', { class: 'pequeno' }, `Semana de ${rotuloSemana(x.semana)} — leva menos de 1 minuto.`)),
      icone('seta', 20));
  });
  return [...relatorios, ...gs.filter((g) => g.posso_gerir && (g.pendentes ?? 0) > 0).slice(0, 3).map((g) =>
    h('a', { class: 'cartao cartao-borda cartao-link', href: rotaGrupo(g) },
      icone('gc', 26),
      h('div', null, h('strong', null, `${plural(g.pendentes!, 'pedido', 'pedidos')} para ${g.tipo === 'ministerio' ? `servir no ${g.nome}` : `entrar no GC ${g.nome}`}`),
        h('p', { class: 'pequeno' }, 'Toque para aceitar ou conversar com a pessoa.')),
      icone('seta', 20)))];
}
