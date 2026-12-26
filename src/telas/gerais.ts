// Telas gerais do app: login, Início, Mais, Configurações, Instalar e "Em breve".
import { cartaoDevocionalInicio } from '../nucleos/devocional/devocional';
import { aberturasMedidas } from '../nucleos/base/diagnostico';
import app from '../config/app.json';
import { linkCompartilharCard } from '../nucleos/cultura/card';
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../nucleos/base/dom';
import { ESCALAS, lerPreferencias, salvarPreferencias, type Tema } from '../nucleos/base/preferencias';
import { entrarComGoogle, estado, nomePapel, pode, sair } from '../nucleos/base/sessao';
import { modoDemo, supabase, supabaseConfigurado } from '../nucleos/base/supabase';
import { itensDoPerfil, temGrupoDaCasa } from '../nucleos/pessoas/dados';
import { desenharBotaoGoogle } from '../nucleos/base/google';
import { carregarCultura, doTipo, indiceDaSemana } from '../nucleos/cultura/dados';
import { avatar } from '../nucleos/pessoas/telas';
import { avisosLideranca } from '../nucleos/grupos/telas';
import { cartaoCultoInicio } from '../nucleos/culto/telas';
import { cartoesAvisosInicio } from '../nucleos/comunicacao/avisos';
import { cartaoAniversariantesInicio } from '../nucleos/comunicacao/aniversarios';
import { cartaoMuralInicio } from '../nucleos/comunicacao/mural';
import { cartaoConversasInicio, souMembroDoChat } from '../nucleos/comunicacao/chat';
import { cartaoAgendaInicio } from '../nucleos/agenda/agenda';
import { cartaoRelatoriosPendentes } from '../nucleos/agenda/relatorio';
import { cartaoPagamentosInicio } from '../nucleos/agenda/inscricoes';
import { cartaoEscalasInicio } from '../nucleos/escalas/escalas';
import { cartaoDiscipuladoInicio } from '../nucleos/discipulado/discipulado';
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
  const cartaoValor = h('section', { class: 'cartao cartao-vidro cartao-valor' }, h('p', { class: 'rotulo' }, 'Valor da semana'), h('p', null, '…'));
  const frase = h('section', { class: 'cartao cartao-vidro cartao-frase' });
  const avisos = h('div', { class: 'avisos-inicio' });
  const devocional = h('div');
  const cartaoCulto = h('section', { class: 'cartao cartao-vidro cartao-culto' },
    h('p', { class: 'rotulo' }, 'Próximo culto'),
    h('p', { class: 'culto-dia' }, 'Domingo'),
    h('p', { class: 'culto-hora' }, icone('relogio', 18), '09:30h'),
    h('a', { href: '#/culto' }, 'Mensagens de domingo →'),
  );

  trocar(alvo,
    h('section', { class: 'saudacao' },
      h('p', { class: 'saudacao-data' }, hoje),
      h('h1', null, `${saudacao}, `, h('em', null, primeiroNome || 'bem-vindo(a)')),
      h('p', null, `${app.nome}, ${app.slogan.charAt(0).toLowerCase()}${app.slogan.slice(1)}.`),
    ),
    devocional,
    avisos,
    cartaoValor,
    frase,
    cartaoCulto,
    h('div', { class: 'acesso-titulo' }, h('h2', null, 'Acesso rápido')),
    h('nav', { class: 'acesso-rapido', 'aria-label': 'Acesso rápido' },
      atalho('#/gc', 'gc', 'Meu Grupo da Casa', 'Participantes, encontros e materiais'),
      atalho('#/agenda', 'agenda', 'Agenda', 'Cultos, eventos e as suas escalas'),
      atalho('#/crescer', 'crescer', 'Crescer', 'Meu Trilho, cursos e devocional'),
      atalho('#/cultura', 'cultura', 'Nossa Cultura', 'Visão, missão e valores Alicerce Forte'),
    ),
  );

  void desenharAvisos(avisos);
  void cartaoCultoInicio().then((c) => c && cartaoCulto.replaceWith(c)).catch(() => undefined);
  void cartaoDevocionalInicio().then((c) => (c ? devocional.replaceWith(c) : devocional.remove())).catch(() => devocional.remove());

  try {
    const cultura = await carregarCultura();
    const valores = doTipo(cultura, 'valor');
    const frases = doTipo(cultura, 'caracteristica');
    const v = valores[indiceDaSemana(valores.length)];
    const f = frases[indiceDaSemana(frases.length)];
    if (v) {
      trocar(cartaoValor,
        h('p', { class: 'rotulo' }, 'Valor da semana · Alicerce Forte'),
        h('h2', { class: 'frase-grande' }, v.titulo),
        h('p', null, v.texto ?? ''),
        linkCompartilharCard(v.id),
      );
    } else cartaoValor.remove();
    if (f) trocar(frase, h('p', { class: 'rotulo' }, 'Uma característica da nossa cultura para lembrar'), h('p', { class: 'frase-cultura' }, `“${f.titulo}”`), linkCompartilharCard(f.id));
    else frase.remove();
  } catch {
    cartaoValor.remove();
    frase.remove();
  }
}

/** Avisos pessoais do Início: convite de família e perfil incompleto. */
async function desenharAvisos(lugar: HTMLElement) {
  const eu = estado.pessoa!;
  const [familia, temGC, lideranca, push, avisosOficiais, aniversarios, mural, conversas, agenda, relatorios, pagamentos, escalas, discipulado, trilho] = await Promise.all([
    supabase.rpc('minha_familia').then((r) => r.data as { convites: { familia: string; convidado_por: string | null }[] } | null),
    temGrupoDaCasa(),
    avisosLideranca().catch(() => [] as HTMLElement[]),
    cartaoAtivarPush().catch(() => null),
    cartoesAvisosInicio().catch(() => null),
    cartaoAniversariantesInicio().catch(() => null),
    cartaoMuralInicio().catch(() => null),
    cartaoConversasInicio().catch(() => null),
    cartaoAgendaInicio().catch(() => null),
    estado.veRelatoriosCulto ? cartaoRelatoriosPendentes().catch(() => null) : null,
    cartaoPagamentosInicio().catch(() => null),
    cartaoEscalasInicio().catch(() => null),
    cartaoDiscipuladoInicio().catch(() => null),
    cartaoTrilhoInicio().catch(() => null),
  ]);
  const itens = itensDoPerfil(eu, temGC);
  const pct = Math.round((itens.filter((i) => i.ok).length / itens.length) * 100);
  trocar(lugar,
    ...lideranca,
    relatorios,
    pagamentos,
    escalas,
    discipulado,
    trilho,
    push,
    conversas,
    agenda,
    avisosOficiais,
    aniversarios,
    mural,
    ...(familia?.convites ?? []).map((c) => h('a', { class: 'cartao cartao-borda cartao-link', href: '#/perfil/familia' },
      icone('casa', 26),
      h('div', null, h('strong', null, 'Convite de família'), h('p', { class: 'pequeno' }, `${c.convidado_por ?? 'Alguém'} convidou você para a ${c.familia}.`)),
      icone('seta', 20))),
    pct < 100 && h('a', { class: 'cartao cartao-vidro cartao-link cartao-perfil-inicio', href: '#/perfil' },
      h('div', null,
        h('p', { class: 'rotulo' }, 'Seu cadastro'),
        h('strong', null, `Seu perfil está ${pct}% completo`),
        h('div', { class: 'progresso', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' },
          h('span', { style: `width:${pct}%` })),
        h('p', { class: 'pequeno' }, 'Complete para a liderança conseguir cuidar melhor de você.'),
      ),
      icone('seta', 20)),
  );
  if (!lugar.childElementCount) lugar.remove();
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
    ['mural', 'Mural', 'Reações e comentários nos seus posts e posts nos seus grupos'],
    ['agenda', 'Agenda', 'Eventos novos e cancelamentos para você'],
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

/** Linha de atalho no estilo lista (ícone, título, descrição e seta). */
function atalho(href: string, nomeIcone: string, titulo: string, descricao: string) {
  return h('a', { class: 'atalho', href },
    h('span', { class: 'atalho-icone' }, icone(nomeIcone, 20)),
    h('span', { class: 'atalho-texto' }, h('strong', null, titulo), h('small', null, descricao)),
    icone('seta', 16),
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
  const gestao = [
    pode('painel', 'ver') ? itemMenu('#/painel', 'grafico', 'Painel pastoral', 'Metas, cuidado, crescimento, mapa e propósitos') : null,
    pode('pessoas', 'alterar_papel') || pode('pessoas', 'ver_todas')
      ? itemMenu('#/gestao/pessoas', 'pessoas', 'Pessoas e papéis', 'Quem é Visitante, Membro, Líder, Pastor ou ADM')
      : null,
    estado.atendeRaizes ? itemMenu('#/raizes', 'coracao', 'Raízes · visitantes', 'Acompanhar quem visitou a igreja') : null,
    estado.aprovaTrilho ? itemMenu('#/trilho/aprovacoes', 'crescer', 'Aprovações do Trilho', 'Confirmar passos e aprovar etapas') : null,
    pode('trilho', 'gerir') ? itemMenu('#/trilho/editar', 'lapis', 'Editar o Trilho', 'Etapas, passos e quem aprova') : null,
    pode('financeiro', 'conferir') ? itemMenu('#/financeiro/pagamentos', 'dinheiro', 'Pagamentos a conferir', 'Inscrições pagas por Pix') : null,
    estado.veRelatoriosCulto ? itemMenu('#/cultos/relatorios', 'ficha', 'Relatórios de culto', 'Pessoas, visitantes e decisões') : null,
    estado.atendeRaizes ? itemMenu('#/cartao-visitante', 'ficha', 'QR do cartão do visitante', 'Para o telão e a recepção') : null,
    pode('materiais', 'editar') ? itemMenu('#/gestao/material', 'livro', 'Material da semana', 'Tema e estudo dos Grupos da Casa') : null,
    pode('ministracoes', 'publicar') ? itemMenu('#/gestao/ministracoes', 'sino', 'Mensagem de domingo', 'Publicar o esboço e agendar a notificação') : null,
    pode('devocional', 'publicar') ? itemMenu('#/gestao/devocional', 'biblia', 'Devocional', 'Escrever e agendar o devocional diário') : null,
    pode('configuracoes', 'editar') ? itemMenu('#/gestao/cadastro', 'ficha', 'Cadastro e privacidade', 'O que cada um vê, bairros, opções do cadastro') : null,
    pode('cultura', 'editar') ? itemMenu('#/cultura/editar', 'lapis', 'Editar Nossa Cultura', 'Visão, valores, frases e Trilho') : null,
    pode('cultura', 'lembretes') ? itemMenu('#/gestao/lembretes-cultura', 'sino', 'Lembretes de cultura', 'Valor da semana, frases, visão e missão') : null,
    pode('auditoria', 'ver') ? itemMenu('#/gestao/auditoria', 'escudo', 'Auditoria', 'Quem alterou ou viu o quê') : null,
  ].filter(Boolean) as HTMLElement[];

  trocar(alvo, 
    h('a', { class: 'cartao perfil-resumo', href: '#/perfil' },
      avatar(eu, 56),
      h('div', null, h('strong', null, eu.nome || 'Meu perfil'), h('span', { class: `selo selo-${eu.papel}` }, nomePapel(eu.papel))),
      icone('seta', 20),
    ),
    h('nav', { class: 'menu', 'aria-label': 'Menu' },
      itemMenu('#/avisos', 'sino', 'Avisos', 'Avisos da igreja e dos seus grupos'),
      souMembroDoChat() && itemMenu('#/conversas', 'mensagem', 'Conversas', 'Chat dos seus grupos e conversas diretas'),
      itemMenu('#/mural', 'foto', 'Mural', 'Fotos, testemunhos e recados da igreja e dos grupos'),
      itemMenu('#/oracao', 'coracao', 'Pedidos de oração', 'Peça oração e ore pelos irmãos'),
      itemMenu('#/aniversariantes', 'bolo', 'Aniversariantes', 'Do mês, por grupo, e PDF para imprimir'),
      itemMenu('#/culto', 'biblia', 'Mensagens de domingo', 'Esboço da mensagem e mensagens anteriores'),
      estado.veEstudoGC && itemMenu('#/estudos', 'livro', 'Estudos dos Grupos da Casa', 'Material da liderança para os encontros'),
      souMembroDoChat() && itemMenu('#/escalas', 'agenda', 'Minhas escalas', 'Quando você serve, trocas e dias em que não pode'),
      itemMenu('#/ministerios', 'estrela', 'Ministérios', 'Onde servir e as equipes em que você está'),
      estado.veLouvor && itemMenu('#/louvor', 'musica', 'Louvor', 'Músicas, cifras, tom e modo palco'),
      estado.veKids && itemMenu('#/kids', 'kids', 'Kids', 'Sala do dia, entrada e saída das crianças, aniversariantes'),
      itemMenu('#/pessoas', 'pessoas', 'Pessoas da igreja', 'Encontre os irmãos e os aniversariantes'),
      itemMenu('#/perfil/familia', 'casa', 'Minha família', 'Cônjuge, filhos e quem pode buscá-los'),
      itemMenu('#/cultura', 'cultura', 'Nossa Cultura'),
      itemMenu('#/configuracoes', 'config', 'Configurações', 'Notificações, tema, tamanho da letra'),
      itemMenu('#/instalar', 'instalar', 'Instalar o app'),
      itemMenu(publico('privacidade.html'), 'escudo', 'Privacidade e termos', 'Como cuidamos dos seus dados'),
    ),
    gestao.length > 0 && h('h2', { class: 'titulo-secao' }, 'Gestão'),
    gestao.length > 0 && h('nav', { class: 'menu', 'aria-label': 'Gestão' }, gestao),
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
