// Telas gerais do app: login, Início, Mais, Configurações, Instalar e "Em breve".
import app from '../config/app.json';
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../nucleos/base/dom';
import { ESCALAS, lerPreferencias, salvarPreferencias, type Tema } from '../nucleos/base/preferencias';
import { entrarComGoogle, estado, nomePapel, pode, sair } from '../nucleos/base/sessao';
import { supabaseConfigurado } from '../nucleos/base/supabase';
import { desenharBotaoGoogle } from '../nucleos/base/google';
import { carregarCultura, doTipo, indiceDaSemana } from '../nucleos/cultura/dados';
import { avatar } from '../nucleos/pessoas/telas';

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
  if (supabaseConfigurado) {
    const oficial = h('div', { class: 'login-botao-google' });
    lugarBotao.replaceChildren(oficial);
    void desenharBotaoGoogle(oficial, (e) => avisar(mensagemDeErro(e), 'erro')).then((ok) => {
      if (!ok) lugarBotao.replaceChildren(botao);
    });
  }
  trocar(alvo, 
    h('main', { class: 'login' },
      h('div', { class: 'login-marca' },
        h('img', { src: publico('logo-branco.png'), alt: app.nome, width: 150, height: 157 }),
        h('p', { class: 'slogan' }, app.slogan),
      ),
      h('div', { class: 'login-acoes' },
        lugarBotao,
        h('p', { class: 'pequeno' }, 'Use sua conta Google. Na primeira vez, você entra como Visitante.'),
        h('a', { href: '#/cultura', class: 'link-claro' }, 'Conheça a nossa cultura'),
        h('a', { href: '#/instalar', class: 'link-claro' }, 'Como instalar o app no celular'),
        h('p', { class: 'pequeno login-legal' },
          'Ao entrar, você concorda com os ',
          h('a', { href: publico('termos.html'), class: 'link-claro' }, 'Termos de Uso'),
          ' e a ',
          h('a', { href: publico('privacidade.html'), class: 'link-claro' }, 'Política de Privacidade'),
          '.',
        ),
      ),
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
  const hora = new Date().getHours();
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const cartaoValor = h('section', { class: 'cartao cartao-azul cartao-valor' }, h('p', { class: 'rotulo' }, 'Valor da semana'), h('p', null, '…'));
  const cartaoFrase = h('section', { class: 'cartao' });

  trocar(alvo, 
    h('section', { class: 'saudacao' },
      h('h1', null, `${saudacao}, ${primeiroNome || 'bem-vindo(a)'}!`),
      h('p', null, app.slogan + '.'),
    ),
    cartaoValor,
    cartaoFrase,
    eu.papel === 'visitante' && h('section', { class: 'cartao cartao-borda' },
      h('h2', null, 'Que bom ter você aqui!'),
      h('p', null, 'Você está começando o seu caminho com a gente. Em breve, por aqui, você vai completar seu cadastro, encontrar um Grupo da Casa e acompanhar o seu Trilho de crescimento.'),
    ),
    h('a', { class: 'cartao cartao-link', href: '#/cultura' },
      icone('cultura', 28),
      h('div', null, h('strong', null, 'Nossa Cultura'), h('p', { class: 'pequeno' }, 'Visão, missão, propósitos, valores e o Trilho.')),
      icone('seta', 20),
    ),
    h('section', { class: 'cartao em-breve-cartao' },
      h('h3', null, 'Chegando em breve'),
      h('p', null, 'Devocional do dia, avisos, aniversariantes e o seu próximo compromisso vão aparecer aqui.'),
    ),
  );

  try {
    const cultura = await carregarCultura();
    const valores = doTipo(cultura, 'valor');
    const frases = doTipo(cultura, 'caracteristica');
    const v = valores[indiceDaSemana(valores.length)];
    const f = frases[indiceDaSemana(frases.length)];
    if (v) {
      trocar(cartaoValor, 
        h('p', { class: 'rotulo' }, 'Valor da semana · ALICERCE FORTE'),
        h('h2', { class: 'frase-grande' }, v.titulo),
        h('p', null, v.texto ?? ''),
      );
    } else cartaoValor.remove();
    if (f) {
      trocar(cartaoFrase, h('p', { class: 'rotulo' }, 'Frase da nossa cultura'), h('p', { class: 'frase' }, `“${f.titulo}”`));
    } else cartaoFrase.remove();
  } catch {
    cartaoValor.remove();
    cartaoFrase.remove();
  }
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
