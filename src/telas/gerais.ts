// Telas gerais do app: login, Início, Mais, Configurações, Instalar e "Em breve".
import app from '../config/app.json';
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../nucleos/base/dom';
import { ESCALAS, lerPreferencias, salvarPreferencias, type Tema } from '../nucleos/base/preferencias';
import { entrarComGoogle, estado, nomePapel, pode, sair } from '../nucleos/base/sessao';
import { modoDemo, supabase, supabaseConfigurado } from '../nucleos/base/supabase';
import { itensDoPerfil, temGrupoDaCasa } from '../nucleos/pessoas/dados';
import { desenharBotaoGoogle } from '../nucleos/base/google';
import { carregarCultura, doTipo, indiceDaSemana } from '../nucleos/cultura/dados';
import { avatar } from '../nucleos/pessoas/telas';
import { avisosLideranca } from '../nucleos/grupos/telas';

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
          h('img', { class: 'login-simbolo', src: publico('simbolo.png'), alt: app.nome, width: 56, height: 56 }),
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
  const frase = h('p', { class: 'frase-linha' });
  const avisos = h('div', { class: 'avisos-inicio' });

  trocar(alvo,
    h('section', { class: 'saudacao' },
      h('p', { class: 'saudacao-data' }, hoje),
      h('h1', null, `${saudacao}, `, h('em', null, primeiroNome || 'bem-vindo(a)')),
      h('p', null, app.slogan + '.'),
    ),
    avisos,
    cartaoValor,
    h('section', { class: 'cartao cartao-vidro cartao-culto' },
      h('p', { class: 'rotulo' }, 'Próximo culto'),
      h('p', { class: 'culto-dia' }, 'Domingo'),
      h('p', { class: 'culto-hora' }, icone('relogio', 18), '09:30h'),
      h('a', { href: '#/agenda' }, 'Ver agenda →'),
    ),
    h('div', { class: 'acesso-titulo' }, h('h2', null, 'Acesso rápido'), frase),
    h('nav', { class: 'acesso-rapido', 'aria-label': 'Acesso rápido' },
      atalho('#/gc', 'gc', 'Meu Grupo da Casa', 'Participantes, encontros e materiais'),
      atalho('#/agenda', 'agenda', 'Agenda', 'Cultos, eventos e as suas escalas'),
      atalho('#/crescer', 'crescer', 'Crescer', 'Meu Trilho, cursos e devocional'),
      atalho('#/cultura', 'cultura', 'Nossa Cultura', 'Visão, missão e valores Alicerce Forte'),
    ),
  );

  void desenharAvisos(avisos);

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
      );
    } else cartaoValor.remove();
    if (f) frase.textContent = `“${f.titulo}”`;
    else frase.remove();
  } catch {
    cartaoValor.remove();
    frase.remove();
  }
}

/** Avisos pessoais do Início: convite de família e perfil incompleto. */
async function desenharAvisos(lugar: HTMLElement) {
  const eu = estado.pessoa!;
  const [familia, temGC, lideranca] = await Promise.all([
    supabase.rpc('minha_familia').then((r) => r.data as { convites: { familia: string; convidado_por: string | null }[] } | null),
    temGrupoDaCasa(),
    avisosLideranca().catch(() => [] as HTMLElement[]),
  ]);
  const itens = itensDoPerfil(eu, temGC);
  const pct = Math.round((itens.filter((i) => i.ok).length / itens.length) * 100);
  trocar(lugar,
    ...lideranca,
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
        h('img', { src: publico('simbolo.png'), alt: '', width: 80, height: 80, class: 'simbolo-suave' }),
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
    pode('pessoas', 'alterar_papel') || pode('pessoas', 'ver_todas')
      ? itemMenu('#/gestao/pessoas', 'pessoas', 'Pessoas e papéis', 'Quem é Visitante, Membro, Líder, Pastor ou ADM')
      : null,
    estado.atendeRaizes ? itemMenu('#/raizes', 'coracao', 'Raízes · visitantes', 'Acompanhar quem visitou a igreja') : null,
    estado.atendeRaizes ? itemMenu('#/cartao-visitante', 'ficha', 'QR do cartão do visitante', 'Para o telão e a recepção') : null,
    pode('materiais', 'editar') ? itemMenu('#/gestao/material', 'livro', 'Material da semana', 'Tema e estudo dos Grupos da Casa') : null,
    pode('configuracoes', 'editar') ? itemMenu('#/gestao/cadastro', 'ficha', 'Cadastro e privacidade', 'O que cada um vê, bairros, opções do cadastro') : null,
    pode('cultura', 'editar') ? itemMenu('#/cultura/editar', 'lapis', 'Editar Nossa Cultura', 'Visão, valores, frases e Trilho') : null,
    pode('auditoria', 'ver') ? itemMenu('#/gestao/auditoria', 'escudo', 'Auditoria', 'Quem alterou ou viu o quê') : null,
  ].filter(Boolean) as HTMLElement[];

  trocar(alvo, 
    h('a', { class: 'cartao perfil-resumo', href: '#/perfil' },
      avatar(eu, 56),
      h('div', null, h('strong', null, eu.nome || 'Meu perfil'), h('span', { class: `selo selo-${eu.papel}` }, nomePapel(eu.papel))),
      icone('seta', 20),
    ),
    h('nav', { class: 'menu', 'aria-label': 'Menu' },
      itemMenu('#/ministerios', 'estrela', 'Ministérios', 'Onde servir e as equipes em que você está'),
      itemMenu('#/pessoas', 'pessoas', 'Pessoas da igreja', 'Encontre os irmãos e os aniversariantes'),
      itemMenu('#/perfil/familia', 'casa', 'Minha família', 'Cônjuge, filhos e quem pode buscá-los'),
      itemMenu('#/cultura', 'cultura', 'Nossa Cultura'),
      itemMenu('#/configuracoes', 'config', 'Configurações', 'Tema, tamanho da letra'),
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
    h('section', { class: 'cartao em-breve-cartao' },
      h('h3', null, 'Notificações'),
      h('p', null, 'A escolha de avisos por push e e-mail chega junto com o mural e os avisos.'),
    ),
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
