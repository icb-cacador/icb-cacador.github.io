// Telas gerais do app: login, Início, Mais, Configurações, Instalar e "Em breve".
import { cartaoDevocionalInicio } from '../nucleos/devocional/devocional';
import { aberturasMedidas } from '../nucleos/base/diagnostico';
import app from '../config/app.json';
import { linkCompartilharCard } from '../nucleos/cultura/card';
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../nucleos/base/dom';
import { ESCALAS, lerPreferencias, salvarPreferencias, type Tema } from '../nucleos/base/preferencias';
import { entrarComGoogle, estado, nivelPapel, nomePapel, sair } from '../nucleos/base/sessao';
import { modoDemo, supabase, supabaseConfigurado } from '../nucleos/base/supabase';
import { itensDoPerfil, temGrupoDaCasa } from '../nucleos/pessoas/dados';
import { desenharBotaoGoogle } from '../nucleos/base/google';
import { carregarCultura, doTipo, indiceDaSemana } from '../nucleos/cultura/dados';
import { gruposDoMenu, type GrupoMenu } from './menu';
import { avatar } from '../nucleos/pessoas/telas';
import { avisosLideranca } from '../nucleos/grupos/telas';
import { cartaoCultoInicio, proximoCulto } from '../nucleos/culto/telas';
import { cartaoAvisosInicio } from '../nucleos/comunicacao/avisos';
import { cartaoAniversariantesInicio } from '../nucleos/comunicacao/aniversarios';
import { cartaoMuralInicio } from '../nucleos/comunicacao/mural';
import { cartaoConversasInicio } from '../nucleos/comunicacao/chat';
import { cartaoAgendaInicio, hojeLocal } from '../nucleos/agenda/agenda';
import { linhasRelatoriosPendentes } from '../nucleos/agenda/relatorio';
import { cartaoPagamentosInicio } from '../nucleos/agenda/inscricoes';
import { cartaoEscalasInicio } from '../nucleos/escalas/escalas';
import { cartaoDiscipuladoInicio } from '../nucleos/discipulado/discipulado';
import { cartaoPlanejamentoInicio } from '../nucleos/planejamento/planejamento';
import { cartaoAconselhamentoInicio } from '../nucleos/aconselhamento/aconselhamento';
import { cartaoTrilhoInicio } from '../nucleos/trilho/trilho';
import { ativarPush, desativarPush, PUSH_AVISO_DISPENSADO, situacaoPush, type SituacaoPush } from '../nucleos/base/push';

// ---------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------
export function telaLogin(alvo: HTMLElement) {
  const botao = h('button', { class: 'botao botao-google', type: 'button' }, logoGoogle(), 'Entrar com Google');
  botao.addEventListener('click', async () => {
    if (!supabaseConfigurado) {
      avisar('O app ainda não foi ligado ao banco de dados (veja o README).', 'erro');
      return;
    }
    botao.disabled = true;
    botao.lastChild!.textContent = 'Abrindo o Google…';
    try {
      await entrarComGoogle();
    } catch (e) {
      botao.disabled = false;
      botao.lastChild!.textContent = 'Entrar com Google';
      avisar(mensagemDeErro(e), 'erro');
    }
  });
  // Botão oficial do Google quando possível; senão, o botão próprio (redirecionamento)
  const lugarBotao = h('div', { class: 'login-botao' }, botao);
  if (modoDemo) {
    lugarBotao.replaceChildren(h('div', { class: 'carregando' }, 'Carregando pessoas de exemplo…'));
    void loginDemo(lugarBotao);
  } else if (supabaseConfigurado) {
    const oficial = h('div', { class: 'login-botao-google' });
    lugarBotao.replaceChildren(oficial);
    void desenharBotaoGoogle(oficial, (e) => avisar(mensagemDeErro(e), 'erro')).then((ok) => {
      if (!ok) lugarBotao.replaceChildren(botao);
    });
  }
  // Entrada: foto (bem transparente sobre o petróleo, com granulação) + painel de login.
  // No computador, tela dividida; no celular, a foto em cima e o login como uma folha branca.
  trocar(alvo,
    h('main', { class: 'login' },
      h('section', { class: 'login-foto' },
        h('img', { class: 'login-foto-img', src: publico('fotos/entrada.jpg'), alt: '', width: 1100, height: 1467 }),
        h('div', { class: 'login-foto-texto' },
          h('p', { class: 'login-igreja' }, 'Igreja Casa da Bênção · Caçador – SC'),
          h('p', { class: 'login-slogan' }, 'Uma família para ', h('em', null, 'fazer parte')),
        ),
      ),
      h('section', { class: 'login-painel' },
        h('div', { class: 'login-cartao' },
          h('img', { class: 'login-simbolo', src: publico('simbolo.png'), alt: app.nome, width: 56, height: 46 }),
          h('h1', null, 'Bem-vindo(a) à ', h('em', null, app.nome)),
          h('p', { class: 'ajuda' }, 'Entre com a sua conta Google. Na primeira vez, você entra como Visitante.'),
          lugarBotao,
          h('nav', { class: 'login-links', 'aria-label': 'Sem entrar' },
            h('a', { href: '#/cultura' }, 'Conheça a nossa cultura →'),
            h('a', { href: '#/instalar' }, 'Como instalar o app no celular →'),
          ),
          h('p', { class: 'pequeno login-legal' },
            'Ao entrar, você concorda com os ',
            h('a', { href: publico('termos.html') }, 'Termos de Uso'),
            ' e a ',
            h('a', { href: publico('privacidade.html') }, 'Política de Privacidade'),
            '.',
          ),
        ),
      ),
    ),
  );
}

// Modo de demonstração: escolher com quem entrar (dados fictícios)
async function loginDemo(lugar: HTMLElement) {
  const r = await fetch(location.origin + '/demo/pessoas-demo');
  const pessoas = (await r.json()) as { auth_id: string; email: string; nome: string; papel: string; funcoes: string | null }[];
  const entrar = (authId: string, email: string, nome: string) => {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
    const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: authId, email, role: 'authenticated', exp })}.demo`;
    const sessao = {
      access_token: token, token_type: 'bearer', expires_in: 60 * 60 * 24 * 30, expires_at: exp, refresh_token: 'demo',
      user: { id: authId, email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' },
        user_metadata: { full_name: nome }, created_at: new Date().toISOString() },
    };
    localStorage.setItem((supabase.auth as unknown as { storageKey: string }).storageKey, JSON.stringify(sessao));
    location.hash = '#/';
    location.reload();
  };
  const ordem: Record<string, number> = { adm: 0, pastor: 1, lider: 2, membro: 3, visitante: 4 };
  pessoas.sort((a, b) => (ordem[a.papel] - ordem[b.papel]) || a.nome.localeCompare(b.nome));
  const seletor = h('select', { 'aria-label': 'Entrar como' },
    pessoas.map((p) => h('option', { value: p.auth_id }, `${p.nome} — ${nomePapel(p.papel as never)}${p.funcoes ? ` (${p.funcoes})` : ''}`)));
  lugar.replaceChildren(
    h('div', { class: 'demo-login' },
      h('p', { class: 'rotulo' }, 'Modo de demonstração · dados fictícios'),
      seletor,
      h('button', { class: 'botao botao-primario botao-bloco', type: 'button', onclick: () => {
        const p = pessoas.find((x) => x.auth_id === seletor.value)!;
        entrar(p.auth_id, p.email, p.nome);
      } }, 'Entrar'),
      h('button', { class: 'botao botao-secundario botao-bloco', type: 'button', onclick: async () => {
        const nome = prompt('Nome da pessoa nova (vê o cadastro de primeiro acesso)', 'Pessoa Nova');
        if (!nome) return;
        const n = await (await fetch(location.origin + '/demo/nova-pessoa', { method: 'POST', body: JSON.stringify({ nome }) })).json();
        entrar(n.auth_id, n.email, n.nome);
      } }, 'Entrar como uma pessoa nova'),
    ),
  );
}

function logoGoogle() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  const partes: [string, string][] = [
    ['#EA4335', 'M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6C12.3 13.4 17.7 9.5 24 9.5z'],
    ['#4285F4', 'M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z'],
    ['#FBBC05', 'M10.4 28.8c-.5-1.4-.8-3-.8-4.8s.3-3.3.8-4.8l-7.8-6C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6z'],
    ['#34A853', 'M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.7-4.2-13.6-9.9l-7.8 6C6.6 42.6 14.6 48 24 48z'],
  ];
  for (const [cor, d] of partes) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('fill', cor);
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

// ---------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------
export async function telaInicio(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  alvo.classList.add('conteudo-painel');
  const primeiroNome = (eu.nome || '').split(' ')[0];
  const agora = new Date();
  const hora = agora.getHours();
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const hoje = agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const visitante = nivelPapel(eu.papel) < nivelPapel('membro');
  // Cada parte tem o seu lugar fixo; quem não tem o que mostrar some (CSS: .inicio-par:empty)
  const lugar = (classe: string) => h('div', { class: classe });
  const culto = lugar('inicio-culto');
  const devocional = lugar('inicio-devocional');
  const paraVoce = lugar('inicio-bloco');
  const semana = lugar('inicio-par');
  const comunidade = lugar('inicio-par');
  const cultura = lugar('inicio-bloco');
  // Do sábado ao domingo a mensagem vem primeiro; nos outros dias, depois do devocional
  const fimDeSemana = [0, 6].includes(new Date(hojeLocal() + 'T12:00:00Z').getUTCDay());
  const topo = h('div', { class: 'inicio-par inicio-topo' }, fimDeSemana ? [culto, devocional] : [devocional, culto]);
  if (!fimDeSemana) culto.classList.add('inicio-culto-compacto');

  trocar(alvo,
    h('section', { class: 'saudacao' },
      h('p', { class: 'saudacao-data' }, hoje),
      h('h1', null, `${saudacao}, `, h('em', null, primeiroNome || 'bem-vindo(a)')),
      visitante && h('p', null, `${app.nome}, ${app.slogan.charAt(0).toLowerCase()}${app.slogan.slice(1)}.`),
    ),
    topo,
    paraVoce,
    semana,
    comunidade,
    cultura,
  );

  /** Põe os cartões no lugar, na ordem pedida, assim que todos chegarem. */
  const preencher = async (onde: HTMLElement, cartoes: Promise<HTMLElement | null>[]) =>
    onde.replaceChildren(...(await Promise.all(cartoes.map((c) => c.catch(() => null)))).filter((c): c is HTMLElement => c !== null));

  void cartaoCultoInicio().catch(() => null).then(async (c) => {
    culto.replaceChildren(c ?? await cartaoCultoPadrao());
    // Dia de culto ou ao vivo: sempre em primeiro lugar, em qualquer dia da semana
    if (c?.matches('.cartao-ao-vivo, .cartao-culto-hoje')) {
      culto.classList.remove('inicio-culto-compacto');
      topo.prepend(culto);
    }
  });
  void preencher(devocional, [cartaoDevocionalInicio()]).then(() => { if (!devocional.childElementCount) devocional.remove(); });
  void desenharParaVoce(paraVoce, visitante);
  void preencher(semana, [cartaoAgendaInicio(), cartaoAvisosInicio()]);
  void preencher(comunidade, [cartaoAniversariantesInicio(), cartaoMuralInicio()]);
  void preencher(cultura, [cartaoCulturaDaSemana()]);
}

/** Enquanto não há mensagem publicada na semana. */
async function cartaoCultoPadrao() {
  const c = await proximoCulto().catch(() => null);
  return h('section', { class: 'cartao cartao-vidro cartao-culto' },
    h('p', { class: 'rotulo' }, 'Próximo culto'),
    c && c.titulo !== 'Culto de Celebração' && h('p', { class: 'pequeno' }, c.titulo),
    h('p', { class: 'culto-dia' }, c?.dia ?? 'Domingo'),
    h('p', { class: 'culto-hora' }, icone('relogio', 18), c?.hora ?? '9h30'),
    h('a', { href: '#/culto' }, 'Mensagens de domingo →'),
  );
}

/** Valor da semana e a característica da cultura, juntos. */
async function cartaoCulturaDaSemana(): Promise<HTMLElement | null> {
  const cultura = await carregarCultura();
  const valores = doTipo(cultura, 'valor');
  const frases = doTipo(cultura, 'caracteristica');
  const v = valores[indiceDaSemana(valores.length)];
  const f = frases[indiceDaSemana(frases.length)];
  if (!v && !f) return null;
  return h('section', { class: 'cartao cartao-vidro cartao-valor' },
    v && h('div', null,
      h('p', { class: 'rotulo' }, 'Valor da semana · Alicerce Forte'),
      h('h2', { class: 'frase-grande' }, v.titulo),
      h('p', null, v.texto ?? ''),
      linkCompartilharCard(v.id)),
    f && h('div', { class: 'valor-frase' },
      h('p', { class: 'frase-cultura' }, `“${f.titulo}”`),
      linkCompartilharCard(f.id)));
}

const PARA_VOCE_VISIVEIS = 4;

/** Lista em um cartão só: título e uma linha por assunto (as demais atrás de "Ver mais"). */
function cartaoLista(titulo: string, linhas: HTMLElement[]) {
  // Esconder uma linha só para mostrar "ver mais 1" não ajuda ninguém
  const visiveis = linhas.length <= PARA_VOCE_VISIVEIS + 1 ? linhas.length : PARA_VOCE_VISIVEIS;
  const resto = linhas.slice(visiveis);
  resto.forEach((l) => { l.hidden = true; });
  const mais = resto.length > 0 && h('button', { class: 'botao-link para-voce-mais', type: 'button', onclick: (e: Event) => {
    resto.forEach((l) => { l.hidden = false; });
    (e.currentTarget as HTMLElement).remove();
    resto[0].focus();
  } }, `Ver mais ${resto.length}`);
  return h('section', { class: 'cartao para-voce' }, h('h2', null, titulo), linhas, mais);
}

function linhaLista(href: string, nomeIcone: string, titulo: string, texto: string) {
  return h('a', { class: 'cartao-link', href },
    icone(nomeIcone, 26),
    h('div', null, h('strong', null, titulo), h('p', { class: 'pequeno' }, texto)),
    icone('seta', 20));
}

/** "Para você": o que espera uma resposta da pessoa. Para o visitante, "Comece por aqui". */
async function desenharParaVoce(lugar: HTMLElement, visitante: boolean) {
  const eu = estado.pessoa!;
  const [familia, temGC, lideranca, push, conversas, relatorios, pagamentos, escalas, discipulado, trilho, aconselhamento, planejamento] = await Promise.all([
    supabase.rpc('minha_familia').then((r) => r.data as { convites: { familia: string; convidado_por: string | null }[] } | null),
    temGrupoDaCasa(),
    avisosLideranca().catch(() => [] as HTMLElement[]),
    cartaoAtivarPush().catch(() => null),
    cartaoConversasInicio().catch(() => null),
    estado.veRelatoriosCulto ? linhasRelatoriosPendentes().catch(() => [] as HTMLElement[]) : [],
    cartaoPagamentosInicio().catch(() => null),
    cartaoEscalasInicio().catch(() => null),
    cartaoDiscipuladoInicio().catch(() => null),
    cartaoTrilhoInicio().catch(() => null),
    nivelPapel(eu.papel) >= nivelPapel('pastor') ? cartaoAconselhamentoInicio().catch(() => null) : null,
    visitante ? null : cartaoPlanejamentoInicio().catch(() => null),
  ]);
  const itens = itensDoPerfil(eu, temGC);
  const pct = Math.round((itens.filter((i) => i.ok).length / itens.length) * 100);
  const perfil = pct < 100 && linhaLista('#/perfil', 'ficha', `Seu perfil está ${pct}% completo`, 'Complete para a liderança cuidar melhor de você.');
  const linhas = [
    aconselhamento,
    escalas,
    planejamento,
    ...lideranca,
    ...relatorios,
    pagamentos,
    ...(familia?.convites ?? []).map((c) =>
      linhaLista('#/perfil/familia', 'casa', 'Convite de família', `${c.convidado_por ?? 'Alguém'} convidou você para a ${c.familia}.`)),
    discipulado,
    trilho,
    conversas,
    !visitante && perfil,
  ].filter(Boolean) as HTMLElement[];
  trocar(lugar,
    visitante && cartaoLista('Comece por aqui', [
      perfil,
      !temGC && linhaLista('#/gc', 'gc', 'Encontre um Grupo da Casa', 'Um grupo perto de você para caminhar junto.'),
      linhaLista('#/cultura', 'cultura', 'Conheça a nossa igreja', 'Visão, missão e valores Alicerce Forte.'),
    ].filter(Boolean) as HTMLElement[]),
    linhas.length > 0 && cartaoLista('Para você', linhas),
    push,
  );
}

/** Convite para ativar as notificações (some quando ativa ou quando a pessoa dispensa). */
async function cartaoAtivarPush(): Promise<HTMLElement | null> {
  if (localStorage.getItem(PUSH_AVISO_DISPENSADO)) return null;
  const s = await situacaoPush();
  if (s !== 'inativo' && s !== 'instalar-iphone') return null;
  const cartao: HTMLElement = h('section', { class: 'cartao cartao-borda cartao-push' },
    icone('sino', 26),
    h('div', null,
      h('strong', null, 'Receba os avisos da igreja'),
      h('p', { class: 'pequeno' }, s === 'instalar-iphone'
        ? 'No iPhone, as notificações funcionam com o app instalado na tela de início.'
        : estado.veEstudoGC ? 'Saiba na hora quando sair o estudo dos Grupos da Casa e a mensagem de domingo.'
          : 'Saiba quando sair a mensagem de domingo e os avisos da igreja.'),
      h('div', { class: 'linha linha-botoes' },
        s === 'instalar-iphone'
          ? h('a', { class: 'botao botao-primario', href: '#/instalar' }, 'Como instalar')
          : h('button', { class: 'botao botao-primario', type: 'button', onclick: async () => {
            try {
              const r = await ativarPush();
              if (r === 'ativo') { avisar('Pronto! Você vai receber os avisos neste aparelho.'); cartao.remove(); }
              else if (r === 'bloqueado') avisar('As notificações estão bloqueadas. Libere nas configurações do navegador.', 'erro');
            } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
          } }, 'Ativar notificações'),
        h('button', { class: 'botao-link', type: 'button', onclick: () => { localStorage.setItem(PUSH_AVISO_DISPENSADO, '1'); cartao.remove(); } }, 'Agora não'))));
  return cartao;
}

/** Notificações neste aparelho (Configurações). */
function controlePush() {
  const lugar = h('section', { class: 'cartao' }, h('h2', null, 'Notificações'), h('p', { class: 'pequeno' }, 'Verificando…'));
  const textos: Record<SituacaoPush, string> = {
    ativo: 'Ativadas neste aparelho. Você recebe a mensagem de domingo e os avisos da igreja.',
    inativo: 'Desativadas neste aparelho.',
    bloqueado: 'Bloqueadas pelo navegador. Para liberar, abra as configurações do site (o cadeado ao lado do endereço) e permita notificações.',
    'instalar-iphone': 'No iPhone, instale o app na tela de início (iOS 16.4 ou mais novo) para receber notificações.',
    indisponivel: 'Este navegador não recebe notificações.',
  };
  const desenhar = async () => {
    const s = await situacaoPush();
    const executar = (fn: () => Promise<unknown>, ok: string) => async () => {
      try { await fn(); avisar(ok); } catch (e) { avisar(mensagemDeErro(e), 'erro'); }
      await desenhar();
    };
    trocar(lugar,
      h('h2', null, 'Notificações'),
      h('p', null, textos[s]),
      s === 'inativo' && h('button', { class: 'botao botao-primario', type: 'button', onclick: executar(ativarPush, 'Notificações ativadas.') }, icone('sino', 20), 'Ativar notificações'),
      s === 'ativo' && h('button', { class: 'botao botao-secundario', type: 'button', onclick: executar(desativarPush, 'Notificações desativadas neste aparelho.') }, 'Desativar neste aparelho'),
      s === 'instalar-iphone' && h('a', { class: 'botao botao-secundario', href: '#/instalar' }, 'Como instalar'),
    );
    if (s === 'ativo') lugar.append(await preferenciasNotificacao());
  };
  void desenhar();
  return lugar;
}

/** O que receber e horário de silêncio (vale para todos os aparelhos da pessoa). */
async function preferenciasNotificacao(): Promise<HTMLElement> {
  const { data } = await supabase.from('preferencias_notificacao').select('categorias, silencio, silencio_inicio, silencio_fim').maybeSingle();
  const pref = (data ?? { categorias: {}, silencio: true, silencio_inicio: '22:00:00', silencio_fim: '07:00:00' }) as
    { categorias: Record<string, boolean>; silencio: boolean; silencio_inicio: string; silencio_fim: string };
  const status = h('span', { class: 'status-salvo', 'aria-live': 'polite' });
  const salvar = async (mudanca: Partial<typeof pref>) => {
    Object.assign(pref, mudanca);
    status.textContent = 'Salvando…';
    const r = await supabase.from('preferencias_notificacao').upsert({ pessoa_id: estado.pessoa!.id, ...pref });
    if (r.error) { status.textContent = ''; return avisar(mensagemDeErro(r.error), 'erro'); }
    status.textContent = 'Salvo ✓';
  };
  const categorias: [string, string, string][] = [
    ['avisos', 'Avisos', 'Da igreja e dos grupos de que você participa'],
    ['culto', 'Mensagem de domingo', 'Quando sai o esboço e quando o culto entra ao vivo'],
    ['devocional', 'Devocional', 'O devocional do dia, às 6h da manhã'],
    ['leitura', 'Plano de leitura', 'A leitura do dia, às 6h, para quem participa do plano'],
    ['metas', 'Minhas metas', 'Um lembrete por mês e a conversa com o discipulador sobre uma meta'],
    ...(estado.veEstudoGC ? [['estudo_gc', 'Estudo dos Grupos da Casa', 'Para a liderança dos GCs'] as [string, string, string]] : []),
    ['aniversarios', 'Aniversários', 'No dia do aniversário de quem é do seu GC ou que você lidera'],
    ['oracao', 'Pedidos de oração', 'Quando oram por você e pedidos para a liderança'],
    ['aconselhamento', 'Aconselhamento', 'Resposta do seu pedido e lembretes do horário'],
    ['mural', 'Mural', 'Reações e comentários nos seus posts e posts nos seus grupos'],
    ['agenda', 'Agenda', 'Eventos novos e cancelamentos para você'],
    ['planejamento', 'Tarefas dos eventos', 'Tarefa nova, lembrete 2 dias antes e no dia'],
    ['escalas', 'Escalas', 'Quando você é escalado, lembrete na véspera e trocas'],
    ...(estado.atendeRaizes || estado.veEstudoGC ? [['raizes', 'Raízes', 'Visitantes novos, lembrete do contato e visitantes encaminhados ao seu GC'] as [string, string, string]] : []),
    ['discipulado', 'Discipulado', 'Quem cuida de você e lembretes dos encontros de quem você acompanha'],
    ['cursos', 'Cursos', 'Matrícula, aulas novas e certificado'],
    ['trilho', 'Trilho', 'Etapas aprovadas, passos confirmados e, para quem aprova, as pendências'],
    ['chat', 'Conversas', 'Mensagens novas nas suas conversas (dá para silenciar cada uma)'],
    ['familia', 'Família', 'Convites para fazer parte de uma família'],
    ...(estado.veKids ? [['kids_aulas', 'Aulas do Kids', 'O que seu filho aprendeu no domingo (quando a liderança do Kids ligar)'] as [string, string, string]] : []),
  ];
  const interruptor = (titulo: string, descricao: string, ligado: boolean, mudar: (v: boolean) => void) =>
    h('label', { class: 'interruptor' },
      h('span', null, h('strong', null, titulo), h('small', null, descricao)),
      h('input', { type: 'checkbox', role: 'switch', checked: ligado, onchange: (e: Event) => mudar((e.target as HTMLInputElement).checked) }));
  const hora = (v: string) => v.slice(0, 5);
  const inicio = h('input', { type: 'time', value: hora(pref.silencio_inicio), onchange: (e: Event) => salvar({ silencio_inicio: (e.target as HTMLInputElement).value }) });
  const fim = h('input', { type: 'time', value: hora(pref.silencio_fim), onchange: (e: Event) => salvar({ silencio_fim: (e.target as HTMLInputElement).value }) });
  const horas = h('div', { class: 'grade-2', hidden: !pref.silencio }, h('label', { class: 'campo' }, 'Das', inicio), h('label', { class: 'campo' }, 'Até', fim));
  return h('div', { class: 'preferencias-push' },
    h('div', { class: 'linha' }, h('h3', null, 'O que receber'), status),
    ...categorias.map(([chave, titulo, descricao]) => interruptor(titulo, descricao, pref.categorias[chave] !== false,
      (v) => salvar({ categorias: { ...pref.categorias, [chave]: v } }))),
    h('h3', null, 'Horário de silêncio'),
    interruptor('Não incomodar à noite', 'Os avisos chegam quando o silêncio acabar', pref.silencio,
      (v) => { horas.hidden = !v; void salvar({ silencio: v }); }),
    horas,
  );
}

// ---------------------------------------------------------------------
// Em breve (abas ainda não construídas)
// ---------------------------------------------------------------------
export function telaEmBreve(descricao: string) {
  return (alvo: HTMLElement) => {
    trocar(alvo, 
      h('section', { class: 'em-breve' },
        h('img', { src: publico('simbolo.png'), alt: '', width: 80, height: 65, class: 'simbolo-suave' }),
        h('h2', null, 'Em construção'),
        h('p', null, descricao),
      ),
    );
  };
}

// ---------------------------------------------------------------------
// Mais
// ---------------------------------------------------------------------
function itemMenu(href: string, nomeIcone: string, titulo: string, descricao?: string) {
  return h('a', { class: 'menu-item', href },
    icone(nomeIcone, 22),
    h('span', null, h('strong', null, titulo), descricao && h('small', null, descricao)),
    icone('seta', 18),
  );
}

export function telaMais(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const grupos = gruposDoMenu();
  const desenharGrupo = (g: GrupoMenu) => h('section', { class: 'menu-grupo' },
    h('h2', { class: 'titulo-secao' }, g.gestao ? `Gestão · ${g.titulo}` : g.titulo),
    h('nav', { class: 'menu', 'aria-label': g.titulo }, g.itens.map((i) => itemMenu(i.href, i.icone, i.titulo, i.descricao))));

  trocar(alvo,
    h('a', { class: 'cartao perfil-resumo', href: '#/perfil' },
      avatar(eu, 56),
      h('div', null, h('strong', null, eu.nome || 'Meu perfil'), h('span', { class: `selo selo-${eu.papel}` }, nomePapel(eu.papel))),
      icone('seta', 20),
    ),
    ...grupos.map(desenharGrupo),
    h('button', { class: 'botao botao-secundario botao-bloco', type: 'button', onclick: () => sair() }, icone('sair', 20), 'Sair da conta'),
    h('p', { class: 'versao pequeno' }, `${app.nome} · versão ${__VERSAO__}`),
  );
}

// ---------------------------------------------------------------------
// Configurações (preferências deste aparelho)
// ---------------------------------------------------------------------
export function telaConfiguracoes(alvo: HTMLElement) {
  const prefs = lerPreferencias();
  const opcaoTema = (valor: Tema, rotulo: string) =>
    h('label', { class: 'opcao' },
      h('input', { type: 'radio', name: 'tema', value: valor, checked: prefs.tema === valor, onchange: () => salvarPreferencias({ tema: valor }) }),
      rotulo,
    );
  const exemplo = h('p', { class: 'exemplo-fonte' }, 'Somos uma família para fazer parte e crescer.');
  const idx = () => ESCALAS.indexOf(lerPreferencias().escala as (typeof ESCALAS)[number]);
  const mudarFonte = (delta: number) => {
    const i = Math.min(ESCALAS.length - 1, Math.max(0, idx() + delta));
    salvarPreferencias({ escala: ESCALAS[i] });
  };
  trocar(alvo, 
    h('section', { class: 'cartao' },
      h('h2', null, 'Tamanho da letra'),
      exemplo,
      h('div', { class: 'linha linha-botoes' },
        h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => mudarFonte(-1), 'aria-label': 'Diminuir letra' }, 'A−'),
        h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => salvarPreferencias({ escala: 1 }) }, 'Padrão'),
        h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => mudarFonte(1), 'aria-label': 'Aumentar letra' }, 'A+'),
      ),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Aparência'),
      h('div', { class: 'opcoes', role: 'radiogroup', 'aria-label': 'Tema' },
        opcaoTema('auto', 'Igual ao celular'),
        opcaoTema('claro', 'Claro'),
        opcaoTema('escuro', 'Escuro'),
      ),
    ),
    estado.pessoa ? controlePush() : h('section', { class: 'cartao' }, h('h2', null, 'Notificações'), h('p', null, 'Entre no app para ativar as notificações.')),
    diagnosticoAbertura(),
    estado.pessoa && h('section', { class: 'cartao' },
      h('h2', null, 'Conta'),
      h('p', { class: 'pequeno' }, `Você entrou como ${estado.pessoa.nome}.`),
      h('button', { class: 'botao botao-secundario botao-bloco', type: 'button', onclick: () => sair() }, icone('sair', 20), 'Sair da conta')),
  );
}

/** Tempos das últimas aberturas do app neste aparelho (para investigar lentidão). */
function diagnosticoAbertura() {
  const lista = aberturasMedidas();
  const hora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const seg = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  return h('details', { class: 'cartao diagnostico' },
    h('summary', null, 'Diagnóstico de abertura'),
    h('p', { class: 'ajuda' }, 'Tempo de cada etapa ao abrir o app, contado desde que a página começou a abrir. Serve para investigar lentidão.'),
    lista.length
      ? lista.map((a) => h('div', { class: 'diagnostico-abertura' },
        h('p', null, h('strong', null, `${hora(a.quando)} · ${a.origem}`)),
        h('ol', null, a.marcas.map(([nome, ms]) => h('li', null, `${seg(ms)} — ${nome}`))),
      ))
      : h('p', null, 'Nenhuma abertura medida ainda.'),
  );
}

// ---------------------------------------------------------------------
// Instalar o app (Android e iPhone)
// ---------------------------------------------------------------------
let eventoInstalar: (Event & { prompt: () => Promise<void> }) | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  eventoInstalar = e as typeof eventoInstalar;
});

export function telaInstalar(alvo: HTMLElement) {
  const instalado = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  const ehIphone = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const botao = eventoInstalar && h('button', { class: 'botao botao-primario botao-bloco', type: 'button' }, icone('instalar', 20), 'Instalar agora');
  botao?.addEventListener('click', async () => {
    await eventoInstalar?.prompt();
    eventoInstalar = null;
    botao.remove();
  });
  const passosAndroid = h('section', { class: 'cartao' },
    h('h2', null, 'Android (Chrome)'),
    h('ol', { class: 'passos' },
      h('li', null, 'Abra este endereço no Chrome.'),
      h('li', null, 'Toque nos três pontinhos (⋮) no canto de cima.'),
      h('li', null, 'Toque em “Instalar app” ou “Adicionar à tela inicial”.'),
      h('li', null, 'Pronto! O ícone da ICB Caçador aparece junto dos seus apps.'),
    ),
  );
  const passosIphone = h('section', { class: 'cartao' },
    h('h2', null, 'iPhone (Safari)'),
    h('ol', { class: 'passos' },
      h('li', null, 'Abra este endereço no Safari (não funciona em outros navegadores no iPhone).'),
      h('li', null, 'Toque no botão Compartilhar (quadrado com seta para cima).'),
      h('li', null, 'Role e toque em “Adicionar à Tela de Início”.'),
      h('li', null, 'Toque em “Adicionar”.'),
    ),
    h('p', { class: 'nota' }, 'Importante: no iPhone, as notificações só funcionam com o app adicionado à Tela de Início (iOS 16.4 ou mais novo).'),
  );
  trocar(alvo, 
    instalado
      ? h('section', { class: 'cartao cartao-azul' }, h('h2', null, 'O app já está instalado 🙌'), h('p', null, 'Você está usando o ICB Caçador como aplicativo.'))
      : h('p', { class: 'ajuda' }, 'Instale o app para abrir com um toque, usar sem internet (para leitura) e receber avisos.'),
    botao || null,
    ehIphone ? passosIphone : passosAndroid,
    ehIphone ? passosAndroid : passosIphone,
  );
}
