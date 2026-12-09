// Ministério Raízes: cartão do visitante (sem login), QR Code para o culto
// e a lista de visitantes para acompanhamento.
import qrcode from 'qrcode-generator';
import app from '../../config/app.json';
import { avisar, h, icone, mensagemDeErro, publico, trocar } from '../base/dom';
import { DECISOES } from '../agenda/relatorio';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { carregarBairros, celularValido, dataBR, linkWhatsApp, mascararCelular } from '../pessoas/dados';

/** Endereço público do cartão do visitante. */
export const linkCartaoVisitante = () => `${location.origin}${import.meta.env.BASE_URL}#/visitante`;

// =====================================================================
// Cartão do visitante (público)
// =====================================================================
export async function telaCartaoVisitante(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let bairros: { id: string; nome: string }[] = [];
  let opcoes: string[] = ['Amigo ou família', 'Instagram', 'Passei em frente', 'Evento da igreja', 'Outro'];
  try {
    bairros = await carregarBairros();
    const { data } = await supabase.from('configuracoes').select('valor').eq('chave', 'como_conheceu').maybeSingle();
    if (Array.isArray(data?.valor)) opcoes = data.valor as string[];
  } catch {
    // segue com as opções padrão
  }
  const nome = h('input', { type: 'text', required: true, autocomplete: 'name', maxlength: 120 });
  const celular = h('input', { type: 'tel', required: true, inputmode: 'tel', autocomplete: 'tel', placeholder: '(49) 99999-9999',
    oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } });
  const bairro = h('select', null, h('option', { value: '' }, 'Escolha (opcional)'), bairros.map((b) => h('option', { value: b.id }, b.nome)));
  const pilulas = (nomeCampo: string, itens: [string, string][]) => h('div', { class: 'pilulas' },
    itens.map(([v, r]) => h('label', { class: 'pilula' }, h('input', { type: 'radio', name: nomeCampo, value: v }), r)));
  const querGC = h('input', { type: 'checkbox' });
  const pedido = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Se quiser, conte como podemos orar por você.' });
  const aceite = h('input', { type: 'checkbox', required: true });
  const robo = h('input', { type: 'text', name: 'site', tabindex: -1, autocomplete: 'off', 'aria-hidden': 'true', class: 'campo-robo' });
  const enviar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Enviar');

  const form: HTMLFormElement = h('form', { class: 'cartao visitante-form', onsubmit: async (e: Event) => {
    e.preventDefault();
    if (!celularValido(celular.value)) return avisar('Confira o celular, com DDD.', 'erro');
    if (!aceite.checked) return avisar('Para enviar, é preciso concordar com a Política de Privacidade.', 'erro');
    const fd = new FormData(form);
    const primeira = fd.get('primeira');
    enviar.disabled = true;
    const { error } = await supabase.rpc('registrar_visitante', { p_dados: {
      nome: nome.value.trim(), celular: celular.value, bairro_id: bairro.value || null,
      como_conheceu: fd.get('conheceu') ?? null, primeira_vez: primeira === null ? null : primeira === 'sim',
      quer_gc: querGC.checked, pedido_oracao: pedido.value.trim() || null, aceite: true, site: robo.value,
    } });
    if (error) {
      enviar.disabled = false;
      return avisar(mensagemDeErro(error), 'erro');
    }
    window.scrollTo(0, 0);
    trocar(alvo,
      h('section', { class: 'visitante-obrigado' },
        h('img', { src: publico('simbolo.png'), alt: '', width: 72, height: 59, class: 'simbolo-suave' }),
        h('h1', null, `Obrigado, ${nome.value.trim().split(' ')[0]}!`),
        h('p', null, 'Recebemos o seu contato. Alguém do nosso Ministério Raízes vai falar com você pelo WhatsApp nos próximos dias.'),
        querGC.checked && h('p', null, 'Vamos te ajudar a encontrar um Grupo da Casa perto de você. 🏡'),
        h('p', { class: 'frase' }, 'Que alegria ter você aqui. Volte sempre!'),
        h('a', { class: 'botao botao-secundario', href: '#/cultura' }, 'Conheça a nossa igreja'),
      ),
    );
  } },
    h('label', { class: 'campo' }, 'Seu nome', nome),
    h('label', { class: 'campo' }, 'Celular (WhatsApp)', celular),
    h('fieldset', { class: 'campo' }, h('legend', null, 'É a sua primeira vez na ICB?'), pilulas('primeira', [['sim', 'Sim, primeira vez'], ['nao', 'Já vim antes']])),
    h('label', { class: 'campo' }, 'Bairro onde mora', bairro),
    h('fieldset', { class: 'campo' }, h('legend', null, 'Como conheceu a igreja?'), pilulas('conheceu', opcoes.map((o) => [o, o]))),
    h('label', { class: 'checkbox' }, querGC, h('span', null, 'Quero conhecer um Grupo da Casa (encontros nas casas durante a semana)')),
    h('label', { class: 'campo' }, 'Pedido de oração (opcional)', pedido),
    robo,
    h('label', { class: 'checkbox checkbox-destaque' }, aceite,
      h('span', null, 'Concordo que a ICB Caçador guarde estes dados para entrar em contato comigo, conforme a ',
        h('a', { href: publico('privacidade.html'), target: '_blank' }, 'Política de Privacidade'), '.')),
    enviar,
  );

  trocar(alvo,
    h('section', { class: 'visitante-topo' },
      h('p', { class: 'rotulo' }, app.nome),
      h('h1', null, 'Que bom ter você aqui!'),
      h('p', null, 'Deixe o seu contato para a gente te conhecer melhor. Leva menos de 1 minuto.'),
    ),
    form,
  );
}

// =====================================================================
// QR Code do cartão (para imprimir ou mostrar no telão)
// =====================================================================
export function svgQR(texto: string, tamanho = 280, rotulo = `QR Code para ${texto}`) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  const margem = 2;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n + margem * 2} ${n + margem * 2}`);
  svg.setAttribute('width', String(tamanho));
  svg.setAttribute('height', String(tamanho));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', rotulo);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const fundo = document.createElementNS(ns, 'rect');
  fundo.setAttribute('width', '100%');
  fundo.setAttribute('height', '100%');
  fundo.setAttribute('fill', '#fff');
  svg.appendChild(fundo);
  let d = '';
  for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) if (qr.isDark(l, c)) d += `M${c + margem} ${l + margem}h1v1h-1z`;
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#1d2b2a');
  svg.appendChild(path);
  return svg;
}

export function telaQRVisitante(alvo: HTMLElement) {
  const link = linkCartaoVisitante();
  const qr = svgQR(link, 300);
  trocar(alvo,
    h('p', { class: 'ajuda nao-imprimir' }, 'Mostre no telão ou imprima para a recepção. Quem escanear abre o cartão do visitante, sem precisar de conta. Os contatos chegam para o Ministério Raízes.'),
    h('section', { class: 'cartao cartao-qr' },
      h('img', { src: publico('logo.png'), alt: app.nome, class: 'cartao-qr-logo' }),
      h('h2', null, 'Primeira vez aqui?'),
      h('p', null, 'Aponte a câmera do celular e deixe o seu contato.'),
      qr,
      h('p', { class: 'pequeno cartao-qr-link' }, link.replace(/^https?:\/\//, '')),
    ),
    h('div', { class: 'linha linha-botoes nao-imprimir' },
      h('button', { class: 'botao botao-primario', type: 'button', onclick: () => window.print() }, 'Imprimir'),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: async () => {
        try {
          await navigator.clipboard.writeText(link);
          avisar('Link copiado.');
        } catch {
          avisar(link);
        }
      } }, 'Copiar link'),
      h('a', { class: 'botao botao-secundario', href: '#/visitante' }, 'Ver o cartão'),
    ),
  );
}

// =====================================================================
// Lista do Raízes
// =====================================================================
interface Visitante {
  id: string; nome: string; celular: string | null; bairro: string | null; como_conheceu: string | null;
  primeira_vez: boolean | null; quer_gc: boolean; pedido_oracao: string | null; origem: 'cartao' | 'gc' | 'culto'; gc: string | null; culto: string | null;
  decisao: 'aceitou_jesus' | 'batismo' | 'reconciliacao' | null;
  etapa: string; observacoes: string | null; criado_em: string; contato_em: string | null; contato_por: string | null;
  registrado_por: string | null;
}
export const ETAPAS: Record<string, string> = {
  novo: 'Novo', contato: 'Contato feito', visitou_gc: 'Visitou um GC', discipulado: 'Encaminhado ao Discipulado',
  curso_membresia: 'Curso de Membresia', membro: 'Membro', arquivado: 'Arquivado',
};

export async function telaRaizes(alvo: HTMLElement) {
  if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.rpc('raizes_lista');
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const todos = (data ?? []) as Visitante[];
  let filtro = 'abertos';
  const lista = h('ul', { class: 'lista-grupos lista-raizes' });
  const contagem = h('p', { class: 'pequeno' });
  const horas = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;
  const primeiroNome = (estado.pessoa?.nome ?? '').split(' ')[0];

  const desenhar = () => {
    const vis = todos.filter((v) => filtro === 'abertos' ? !['membro', 'arquivado'].includes(v.etapa)
      : filtro === 'novos' ? v.etapa === 'novo' : v.etapa === filtro);
    contagem.textContent = `${vis.length} visitante${vis.length === 1 ? '' : 's'}`;
    trocar(lista, vis.map((v) => {
      const atrasado = v.etapa === 'novo' && horas(v.criado_em) > 48;
      const mensagem = `Olá, ${v.nome.split(' ')[0]}! Aqui é ${primeiroNome}, da ${app.nome}. Que alegria ter você com a gente!`;
      const etapa = h('select', { 'aria-label': `Etapa de ${v.nome}`, onchange: async () => {
        const { error: e } = await supabase.rpc('atualizar_visitante', { p_id: v.id, p_etapa: etapa.value });
        if (e) return avisar(mensagemDeErro(e), 'erro');
        avisar('Etapa atualizada.');
        await telaRaizes(alvo);
      } }, Object.entries(ETAPAS).map(([k, r]) => h('option', { value: k, selected: v.etapa === k }, r)));
      const obs = h('textarea', { rows: 2, placeholder: 'Anotações do acompanhamento', 'aria-label': `Anotações sobre ${v.nome}` }, v.observacoes ?? '');
      obs.addEventListener('change', async () => {
        const { error: e } = await supabase.rpc('atualizar_visitante', { p_id: v.id, p_observacoes: obs.value });
        if (e) return avisar(mensagemDeErro(e), 'erro');
        avisar('Anotação salva.');
      });
      return h('li', { class: `grupo-item visitante-item${atrasado ? ' visitante-atrasado' : ''}` },
        h('div', { class: 'visitante-cabeca' },
          h('div', null,
            h('strong', null, v.nome),
            h('span', { class: 'pequeno' }, [
              v.origem === 'gc' ? `Visitou o GC ${v.gc ?? ''}${v.registrado_por ? ` (por ${v.registrado_por.split(' ')[0]})` : ''}`
                : v.origem === 'culto' ? `Visitou o ${v.culto ?? 'culto'}` : 'Cartão do visitante',
              v.origem !== 'culto' && dataBR(v.criado_em),
            ].filter(Boolean).join(' · ')),
          ),
          v.celular && h('a', { class: 'botao-icone', href: `${linkWhatsApp(v.celular)}?text=${encodeURIComponent(mensagem)}`, target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${v.nome}` }, icone('conversa', 20)),
        ),
        h('div', { class: 'selos' },
          atrasado && h('span', { class: 'selo selo-pendente' }, `Sem contato há ${Math.floor(horas(v.criado_em) / 24)} dias`),
          v.primeira_vez && h('span', { class: 'selo' }, 'Primeira vez'),
          v.quer_gc && h('span', { class: 'selo selo-lider' }, 'Quer um GC'),
          v.decisao && h('span', { class: 'selo selo-decisao' }, DECISOES[v.decisao]),
        ),
        h('p', { class: 'pequeno' }, [v.celular, v.bairro, v.como_conheceu && `conheceu por: ${v.como_conheceu}`].filter(Boolean).join(' · ')),
        v.pedido_oracao && h('p', { class: 'pedido-oracao' }, '🙏 ', v.pedido_oracao),
        v.contato_em && h('p', { class: 'pequeno' }, `Contato feito em ${dataBR(v.contato_em)}${v.contato_por ? ` por ${v.contato_por}` : ''}`),
        h('label', { class: 'campo' }, 'Etapa', etapa),
        obs,
      );
    }));
  };
  const filtros: [string, string][] = [['abertos', 'Em acompanhamento'], ['novos', 'Novos'], ['contato', 'Contato feito'], ['membro', 'Membros'], ['arquivado', 'Arquivados']];
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'Visitantes do cartão (QR), dos Grupos da Casa e dos relatórios de culto. A meta é fazer o primeiro contato em até 48 horas.'),
    h('div', { class: 'pilulas' }, filtros.map(([v, r]) => h('label', { class: 'pilula' },
      h('input', { type: 'radio', name: 'filtro-raizes', value: v, checked: v === filtro, onchange: () => { filtro = v; desenhar(); } }), r))),
    contagem,
    lista,
    h('a', { class: 'atalho', href: '#/cartao-visitante' },
      h('span', { class: 'atalho-icone' }, icone('ficha', 20)),
      h('span', { class: 'atalho-texto' }, h('strong', null, 'QR Code do cartão do visitante'), h('small', null, 'Para o telão e a recepção')),
      icone('seta', 16)),
  );
  desenhar();
}
