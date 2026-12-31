// Aconselhamento: a pessoa pede um horário aberto pelos pastores; o pastor confirma ou não.
// O pedido só aparece para a pessoa e para quem vai atender. As regras ficam no banco.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { ir } from '../base/roteador';
import { supabase } from '../base/supabase';
import { diaLocal, hojeLocal, horaLocal, somarDias } from '../agenda/agenda';
import { linkWhatsApp } from '../pessoas/dados';
import { avatar } from '../pessoas/telas';

interface Conselheiro { id: string; nome: string; foto_url: string | null }
type Situacao = 'pedido' | 'confirmado' | 'recusado' | 'cancelado' | 'realizado' | 'faltou';
interface Pedido {
  id: string; inicio: string; fim: string; motivo: string | null; status: Situacao; resposta: string | null;
  cancelado_por: 'pessoa' | 'conselheiro' | null; passou: boolean; conselheiros: Conselheiro[];
}
interface Aconselhamento { conselheiros: Conselheiro[]; atendo: boolean; impedimento: string | null; atual: Pedido | null; anteriores: Pedido[] }
interface PedidoAgenda extends Pedido { pessoa: { nome: string; foto_url: string | null; celular: string | null }; com: string | null }
interface Vaga { dia: number; hora: string }
interface DataAgenda { id: string; de: string; ate: string; hora: string | null }
interface Agenda { ativo: boolean; a_partir: string | null; semana: Vaga[]; datas: DataAgenda[]; livres: number; pedidos: PedidoAgenda[] }

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const LOCAL = 'Na igreja: Rua Coronel Vidal Ramos, 386, Centro';

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const falhou = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('p', null, mensagemDeErro(e)), h('a', { href: '#/mais' }, 'Voltar ao menu')));
const primeiroNome = (n: string) => n.split(' ')[0];
const nomes = (cs: Conselheiro[]) => cs.map((c) => primeiroNome(c.nome)).join(' e ');
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const diaPorExtenso = (data: string, opcoes: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  maiuscula(new Date(data + 'T12:00:00Z').toLocaleDateString('pt-BR', { ...opcoes, timeZone: 'UTC' }));
const horaTexto = (hora: string) => hora.replace(/^0/, '').replace(':00', 'h').replace(':', 'h');
const quando = (p: Pedido) => h('p', { class: 'acons-quando' }, h('strong', null, diaPorExtenso(diaLocal(p.inicio))), h('span', null, `${horaLocal(p.inicio)} às ${horaLocal(p.fim)}`));

/** Faz a ação, avisa e redesenha; em erro, devolve o botão */
async function executar(botao: HTMLButtonElement, acao: () => Promise<unknown>, ok: string, depois: () => unknown) {
  botao.disabled = true;
  try {
    await acao();
    avisar(ok);
    await depois();
  } catch (e) {
    botao.disabled = false;
    avisar(mensagemDeErro(e), 'erro');
  }
}

function selo(p: Pedido) {
  if (p.status === 'pedido') return p.passou ? h('span', { class: 'selo selo-apagado' }, 'Sem resposta') : h('span', { class: 'selo selo-pendente' }, 'Aguardando confirmação');
  const [classe, texto] = ({
    confirmado: ['selo-ok', 'Confirmado'], realizado: ['selo-ok', 'Realizado'], recusado: ['selo-nao', 'Não confirmado'],
    cancelado: ['selo-apagado', 'Cancelado'], faltou: ['selo-apagado', 'Não aconteceu'],
  } as const)[p.status];
  return h('span', { class: `selo ${classe}` }, texto);
}
const observacao = (p: Pedido) => p.resposta && h('blockquote', { class: 'acons-obs' }, h('small', null, `Recado de ${nomes(p.conselheiros)}`), p.resposta);

// =====================================================================
// Para quem pede
// =====================================================================
export async function telaAconselhamento(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Aconselhamento;
  try { d = await rpc<Aconselhamento>('aconselhamento'); } catch (e) { return void falhou(alvo, e); }
  const recarregar = () => telaAconselhamento(alvo);
  const ultimo = d.anteriores[0];
  // A resposta negativa fica em destaque enquanto a pessoa não pede outro horário
  const negativa = !d.atual && ultimo && !ultimo.passou && (ultimo.status === 'recusado' || (ultimo.status === 'cancelado' && ultimo.cancelado_por === 'conselheiro')) ? ultimo : null;
  const historico = d.anteriores.filter((p) => p !== negativa);

  trocar(alvo,
    h('section', { class: 'cartao cartao-azul' },
      h('span', { class: 'rotulo' }, 'Uma conversa com os pastores'),
      h('h2', null, 'Ninguém precisa caminhar sozinho'),
      h('p', null, 'Escolha com quem quer conversar e um horário. Assim que o pedido for respondido, você recebe um aviso.'),
      h('p', { class: 'pequeno meta-privada' }, icone('escudo', 16), ' Só você e quem vai atender veem o seu pedido.')),
    d.atendo && h('a', { class: 'cartao cartao-link', href: '#/aconselhamento/agenda' }, icone('agenda', 26),
      h('div', null, h('strong', null, 'Minha agenda de aconselhamento'), h('p', { class: 'pequeno' }, 'Abrir horários e responder aos pedidos')), icone('seta', 20)),
    d.atual && cartaoAtual(d.atual, recarregar),
    negativa && h('section', { class: 'cartao cartao-borda' },
      h('div', { class: 'linha' }, h('h2', null, 'Vamos achar outro horário?'), selo(negativa)),
      h('p', { class: 'acons-quando' }, `${nomes(negativa.conselheiros)} não ${negativa.conselheiros.length > 1 ? 'poderão' : 'poderá'} atender em ${diaPorExtenso(diaLocal(negativa.inicio)).toLowerCase()}, às ${horaLocal(negativa.inicio)}.`),
      observacao(negativa)),
    !d.atual && (d.impedimento
      ? h('section', { class: 'cartao' }, h('p', null, d.impedimento), d.impedimento.includes('perfil') && h('a', { class: 'botao botao-primario', href: '#/perfil/dados' }, 'Completar o perfil'))
      : d.conselheiros.length
        ? h('a', { class: 'botao botao-primario botao-bloco', href: '#/aconselhamento/pedir' }, negativa ? 'Escolher outro horário' : 'Pedir um horário')
        : h('section', { class: 'cartao' }, h('p', null, 'No momento não há horários abertos. Se for urgente, fale com um pastor ou com alguém da liderança.'))),
    historico.length > 0 && h('section', { class: 'cartao' }, h('h2', null, 'Anteriores'),
      h('ul', { class: 'lista-historico' }, historico.map((p) => h('li', null,
        h('div', { class: 'linha' }, h('strong', null, `${diaPorExtenso(diaLocal(p.inicio), { day: 'numeric', month: 'long' })}, ${horaLocal(p.inicio)}`), selo(p)),
        h('small', null, `Com ${nomes(p.conselheiros)}`), observacao(p))))));
}

function cartaoAtual(p: Pedido, recarregar: () => unknown) {
  const confirmado = p.status === 'confirmado';
  return h('section', { class: 'cartao cartao-borda' },
    h('div', { class: 'linha' }, h('h2', null, confirmado ? 'Seu horário' : 'Seu pedido'), selo(p)),
    quando(p),
    h('div', { class: 'acons-com' }, p.conselheiros.map((c) => avatar(c, 36)), h('span', null, `Com ${nomes(p.conselheiros)}`)),
    confirmado && h('p', { class: 'pequeno' }, LOCAL),
    observacao(p),
    p.motivo && h('p', { class: 'pequeno' }, h('strong', null, 'Assunto: '), p.motivo),
    !confirmado && h('p', { class: 'pequeno' }, 'O horário está reservado para você até a resposta.'),
    h('div', { class: 'linha linha-botoes' },
      h('a', { class: 'botao botao-secundario', href: `#/aconselhamento/alterar/${p.id}` }, 'Alterar'),
      h('button', { class: 'botao-link perigo', type: 'button', onclick: (e: Event) => {
        if (!confirm(confirmado ? 'Cancelar este horário?' : 'Cancelar este pedido?')) return;
        void executar(e.currentTarget as HTMLButtonElement, () => rpc('cancelar_aconselhamento', { p_id: p.id }), 'Cancelado. O horário ficou livre.', recarregar);
      } }, confirmado ? 'Cancelar horário' : 'Cancelar pedido')));
}

export async function telaPedirAconselhamento(alvo: HTMLElement, params: Record<string, string>): Promise<void> {
  carregando(alvo);
  let d: Aconselhamento;
  try { d = await rpc<Aconselhamento>('aconselhamento'); } catch (e) { return void falhou(alvo, e); }
  const atual = params.id ? d.atual : null;
  if ((params.id && atual?.id !== params.id) || (!params.id && d.atual) || d.impedimento || !d.conselheiros.length) return void ir('/aconselhamento');

  // Com quem: cada pastor e, quando são dois, os dois juntos
  const opcoes: Conselheiro[][] = [...d.conselheiros.map((c) => [c]), ...(d.conselheiros.length === 2 ? [d.conselheiros] : [])];
  const chave = (cs: { id: string }[]) => cs.map((c) => c.id).sort().join();
  let escolha = opcoes.find((o) => atual && chave(o) === chave(atual.conselheiros)) ?? (opcoes.length === 1 ? opcoes[0] : null);
  let dia = atual ? diaLocal(atual.inicio) : null;
  let inicio = atual?.inicio ?? null;
  let vagas: string[] = [];
  let vez = 0;

  const lugar = h('div', { 'aria-live': 'polite' });
  const motivo = h('textarea', { rows: 2, maxlength: 200, placeholder: 'Ex.: Família, decisões, vida com Deus' }, atual?.motivo ?? '');
  const enviar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' });
  const nota = h('p', { class: 'pequeno acons-nota' });

  const situacao = () => {
    enviar.disabled = !escolha || !inicio;
    const muda = atual && (inicio !== atual.inicio || !escolha || chave(escolha) !== chave(atual.conselheiros));
    enviar.textContent = atual ? 'Salvar alterações' : 'Enviar pedido';
    nota.textContent = inicio && escolha
      ? `${diaPorExtenso(diaLocal(inicio))}, às ${horaLocal(inicio)}, com ${nomes(escolha)}.${muda && atual?.status === 'confirmado' ? ' Como o horário mudou, será preciso confirmar de novo.' : ''}`
      : 'Escolha com quem conversar, o dia e o horário.';
  };
  const desenharVagas = () => {
    const dias = [...new Set(vagas.map(diaLocal))];
    if (!dias.length) {
      trocar(lugar, h('p', { class: 'vazio' }, escolha!.length > 1 ? 'Não há horário livre para os dois juntos nos próximos 30 dias. Veja os horários de cada um.' : 'Não há horário livre nos próximos 30 dias.'));
      return situacao();
    }
    if (!dia || !dias.includes(dia)) { dia = dias[0]; }
    if (inicio && !vagas.includes(inicio)) inicio = null;
    trocar(lugar,
      h('p', { class: 'rotulo' }, 'Dia'),
      h('div', { class: 'acons-dias', role: 'group', 'aria-label': 'Dia' }, dias.map((x) => h('button', { type: 'button', class: `acons-dia${x === dia ? ' ativo' : ''}`, 'aria-pressed': String(x === dia),
        'aria-label': diaPorExtenso(x), onclick: () => { dia = x; inicio = null; desenharVagas(); } },
        h('small', null, DIAS[new Date(x + 'T12:00:00Z').getUTCDay()].slice(0, 3)), h('strong', null, String(Number(x.slice(8)))),
        h('small', null, new Date(x + 'T12:00:00Z').toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', ''))))),
      h('p', { class: 'rotulo' }, 'Horário'),
      h('div', { class: 'chips chips-quebra', role: 'group', 'aria-label': 'Horário' }, vagas.filter((v) => diaLocal(v) === dia).map((v) =>
        h('button', { type: 'button', class: `chip${v === inicio ? ' ativo' : ''}`, 'aria-pressed': String(v === inicio), onclick: () => { inicio = v; desenharVagas(); } }, horaLocal(v)))),
      h('p', { class: 'pequeno' }, `A conversa dura cerca de 50 minutos. ${LOCAL}.`));
    situacao();
  };
  const buscar = async () => {
    const minha = ++vez;
    if (!escolha) { trocar(lugar, h('p', { class: 'pequeno' }, 'Escolha primeiro com quem você quer conversar.')); return situacao(); }
    trocar(lugar, h('div', { class: 'carregando' }, 'Buscando horários…'));
    enviar.disabled = true;
    try {
      const r = await rpc<string[] | null>('horarios_aconselhamento', { p_conselheiros: escolha.map((c) => c.id), p_pedido: atual?.id ?? null });
      if (minha !== vez) return;
      vagas = (r ?? []).map((v) => new Date(v).toISOString());
      if (inicio) inicio = new Date(inicio).toISOString();
      // O horário que a pessoa já tem continua na lista, mesmo a menos de 24 horas
      if (atual && chave(escolha) === chave(atual.conselheiros)) vagas = [...new Set([...vagas, new Date(atual.inicio).toISOString()])].sort();
      desenharVagas();
    } catch (e) {
      if (minha === vez) trocar(lugar, h('p', null, mensagemDeErro(e)), h('button', { class: 'botao-link', type: 'button', onclick: () => void buscar() }, 'Tentar de novo'));
    }
  };
  if (atual) atual.inicio = new Date(atual.inicio).toISOString();
  if (inicio) inicio = new Date(inicio).toISOString();

  trocar(alvo, h('form', { class: 'acons-form', onsubmit: async (e: Event) => {
    e.preventDefault();
    if (!escolha || !inicio) return;
    enviar.disabled = true;
    try {
      await rpc('pedir_aconselhamento', { p_id: atual?.id ?? null, p_dados: { conselheiros: escolha.map((c) => c.id), inicio, motivo: motivo.value } });
      avisar(atual ? 'Pedido atualizado.' : 'Pedido enviado. Você recebe um aviso com a resposta.');
      ir('/aconselhamento');
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro');
      void buscar();
    }
  } },
    h('section', { class: 'cartao' }, h('h2', null, 'Com quem você quer conversar?'),
      h('div', { class: 'acons-pessoas', role: 'radiogroup', 'aria-label': 'Com quem você quer conversar?' }, opcoes.map((o) => h('label', { class: 'acons-pessoa' },
        h('input', { type: 'radio', name: 'com', checked: o === escolha, onchange: () => { escolha = o; void buscar(); } }),
        h('span', { class: 'acons-fotos' }, o.map((c) => avatar(c, 40))),
        h('span', null, h('strong', null, o.length > 1 ? 'Os dois juntos' : o[0].nome), o.length > 1 && h('small', null, 'Bom para casais'))))),
    ),
    h('section', { class: 'cartao' }, h('h2', null, 'Quando?'), lugar),
    h('section', { class: 'cartao' },
      h('label', { class: 'campo' }, 'Sobre o que quer conversar? (opcional)', motivo),
      h('p', { class: 'pequeno' }, 'Uma frase curta basta. Deixe os detalhes para a conversa. Este texto é apagado 30 dias depois.')),
    nota, enviar));
  void buscar();
}

// =====================================================================
// Para quem atende
// =====================================================================
export async function telaAgendaAconselhamento(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Agenda;
  try { d = await rpc<Agenda>('agenda_aconselhamento'); } catch (e) { return void falhou(alvo, e); }
  const recarregar = () => telaAgendaAconselhamento(alvo);
  const esperando = d.pedidos.filter((p) => p.status === 'pedido' && !p.passou);
  const proximos = d.pedidos.filter((p) => p.status === 'confirmado' && !p.passou);
  const passados = d.pedidos.filter((p) => p.passou && p.status !== 'pedido').reverse();
  const semMarcar = passados.filter((p) => p.status === 'confirmado');
  const feitos = passados.filter((p) => p.status !== 'confirmado');

  trocar(alvo,
    h('a', { class: `cartao cartao-link${d.ativo ? '' : ' cartao-azul'}`, href: '#/aconselhamento/horarios' }, icone('relogio', 26),
      h('div', null, h('strong', null, d.ativo ? 'Meus horários' : 'Abra a sua agenda'),
        h('p', { class: 'pequeno' }, d.ativo ? `Agenda aberta · ${d.livres} ${d.livres === 1 ? 'horário livre' : 'horários livres'} nos próximos 30 dias` : 'Enquanto ela estiver fechada, ninguém consegue pedir um horário com você.')),
      icone('seta', 20)),
    h('section', { class: 'acons-lista' }, h('h2', { class: 'acons-titulo' }, 'Esperando a sua resposta', esperando.length > 0 && h('span', { class: 'selo selo-pendente' }, String(esperando.length))),
      esperando.length ? esperando.map((p) => cartaoPedido(p, recarregar)) : h('p', { class: 'pequeno' }, 'Nenhum pedido no momento.')),
    h('section', { class: 'acons-lista' }, h('h2', { class: 'acons-titulo' }, 'Próximos'),
      proximos.length ? proximos.map((p) => cartaoPedido(p, recarregar)) : h('p', { class: 'pequeno' }, 'Nenhum horário confirmado.')),
    semMarcar.length > 0 && h('section', { class: 'acons-lista' }, h('h2', { class: 'acons-titulo' }, 'A conversa aconteceu?'), semMarcar.map((p) => cartaoPedido(p, recarregar))),
    feitos.length > 0 && h('details', { class: 'cartao' }, h('summary', null, `Últimos 60 dias (${feitos.length})`),
      h('ul', { class: 'lista-historico' }, feitos.map((p) => h('li', null,
        h('div', { class: 'linha' }, h('strong', null, p.pessoa.nome), selo(p)),
        h('small', null, `${diaPorExtenso(diaLocal(p.inicio), { day: 'numeric', month: 'long' })}, ${horaLocal(p.inicio)}`))))),
    h('p', { class: 'pequeno meta-privada' }, icone('escudo', 16), ' O app não guarda anotações da conversa. O assunto e os recados são apagados depois de 30 dias.'));
}

function cartaoPedido(p: PedidoAgenda, recarregar: () => unknown) {
  const acoes = h('div', { class: 'linha linha-botoes' });
  const botao = (texto: string, classe: string, onclick: (b: HTMLButtonElement) => unknown) =>
    h('button', { class: classe, type: 'button', onclick: (e: Event) => onclick(e.currentTarget as HTMLButtonElement) }, texto);

  /** Troca os botões por uma caixa de recado antes de enviar a resposta */
  const comRecado = (titulo: string, exemplo: string, textoBotao: string, classe: string, enviar: (obs: string) => Promise<unknown>, ok: string) => {
    const obs = h('textarea', { rows: 2, maxlength: 300, placeholder: exemplo });
    trocar(acoes, h('div', { class: 'acons-recado' },
      h('label', { class: 'campo' }, titulo, obs),
      h('p', { class: 'pequeno' }, `${primeiroNome(p.pessoa.nome)} lê este recado no app. Ele não aparece na notificação.`),
      h('div', { class: 'linha linha-botoes' },
        botao(textoBotao, `botao ${classe}`, (b) => executar(b, () => enviar(obs.value), ok, recarregar)),
        botao('Voltar', 'botao-link', () => mostrar()))));
    obs.focus();
  };
  const responder = (sim: boolean) => (obs: string) => rpc('responder_aconselhamento', { p_id: p.id, p_sim: sim, p_inicio: p.inicio, p_observacao: obs });
  const mostrar = () => {
    if (p.status === 'pedido') {
      trocar(acoes,
        botao('Confirmar', 'botao botao-primario', () => comRecado('Recado (opcional)', 'Ex.: Pode entrar pela porta lateral', 'Confirmar horário', 'botao-primario', responder(true), 'Confirmado. A pessoa foi avisada.')),
        botao('Não confirmar', 'botao botao-secundario', () => comRecado('Por que não? (opcional)', 'Ex.: Vou viajar nesse dia. Pode ser na outra segunda?', 'Enviar resposta', 'botao-perigo', responder(false), 'Resposta enviada. O horário ficou livre.')));
    } else if (p.passou) {
      trocar(acoes,
        botao('Aconteceu', 'botao botao-secundario', (b) => executar(b, () => rpc('encerrar_aconselhamento', { p_id: p.id, p_veio: true }), 'Marcado.', recarregar)),
        botao('Não aconteceu', 'botao-link', (b) => executar(b, () => rpc('encerrar_aconselhamento', { p_id: p.id, p_veio: false }), 'Marcado.', recarregar)));
    } else {
      trocar(acoes,
        p.pessoa.celular && h('a', { class: 'botao botao-secundario botao-pequeno', href: linkWhatsApp(p.pessoa.celular), target: '_blank', rel: 'noopener' }, 'WhatsApp'),
        botao('Cancelar horário', 'botao-link perigo', () => comRecado('Por que cancelar? (opcional)', 'Ex.: Tive um imprevisto. Vamos marcar outro dia?', 'Cancelar horário', 'botao-perigo',
          (obs) => rpc('cancelar_aconselhamento', { p_id: p.id, p_observacao: obs }), 'Cancelado. A pessoa foi avisada.')));
    }
  };
  mostrar();
  return h('article', { class: `cartao${p.status === 'pedido' ? ' cartao-borda' : ''}` },
    h('div', { class: 'linha-pessoa' }, avatar(p.pessoa, 44), h('div', null, h('strong', null, p.pessoa.nome),
      p.com && h('p', { class: 'pequeno' }, `Com você e ${primeiroNome(p.com)}`))),
    quando(p),
    p.motivo && h('p', null, h('strong', null, 'Assunto: '), p.motivo),
    p.resposta && h('p', { class: 'pequeno' }, h('strong', null, 'Seu recado: '), p.resposta),
    p.status === 'pedido' && p.com && h('p', { class: 'pequeno' }, `A sua resposta vale por vocês dois. ${primeiroNome(p.com)} recebe um aviso.`),
    acoes);
}

export async function telaHorariosAconselhamento(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Agenda;
  try { d = await rpc<Agenda>('agenda_aconselhamento'); } catch (e) { return void falhou(alvo, e); }
  const recarregar = () => telaHorariosAconselhamento(alvo);
  // Primeira vez: já vem com a segunda, 19h30 e 20h30
  const semana: Vaga[] = d.semana.length || d.ativo ? [...d.semana] : [{ dia: 1, hora: '19:30' }, { dia: 1, hora: '20:30' }];
  const hoje = hojeLocal();
  const ativo = h('input', { type: 'checkbox', role: 'switch', checked: d.ativo });
  const aPartir = h('input', { type: 'date', value: d.semana.length ? d.a_partir ?? hoje : hoje < '2027-02-01' ? '2027-02-01' : hoje });

  const lista = h('div', { class: 'acons-semana' });
  const desenhar = () => trocar(lista, [1, 2, 3, 4, 5, 6, 0].map((dia) => {
    const doDia = semana.filter((v) => v.dia === dia).sort((a, b) => a.hora.localeCompare(b.hora));
    const hora = h('input', { type: 'time', 'aria-label': `Novo horário de ${DIAS[dia].toLowerCase()}` });
    const mais = h('button', { class: 'botao-link', type: 'button', onclick: () => { trocar(novo, hora, h('button', { class: 'botao botao-secundario botao-pequeno', type: 'button', onclick: incluir }, 'Incluir')); hora.focus(); } }, '+ Horário');
    const novo = h('div', { class: 'acons-novo' }, mais);
    const minutos = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
    const incluir = () => {
      if (!hora.value) return avisar('Escolha um horário.', 'erro');
      if (doDia.some((v) => Math.abs(minutos(v.hora) - minutos(hora.value)) < 50)) return avisar('Deixe pelo menos 50 minutos entre um horário e outro.', 'erro');
      semana.push({ dia, hora: hora.value });
      desenhar();
    };
    return h('div', { class: 'acons-semana-dia' }, h('strong', null, DIAS[dia]),
      h('div', null, h('ul', { class: 'lista-chips' }, doDia.map((v) => h('li', { class: 'chip' }, horaTexto(v.hora),
        h('button', { class: 'chip-x', type: 'button', 'aria-label': `Tirar ${DIAS[dia].toLowerCase()}, ${horaTexto(v.hora)}`, onclick: () => { semana.splice(semana.indexOf(v), 1); desenhar(); } }, '×')))),
        novo));
  }));
  desenhar();

  const de = h('input', { type: 'date', min: hoje, 'aria-label': 'De' });
  const ate = h('input', { type: 'date', min: hoje, 'aria-label': 'Até' });
  de.addEventListener('change', () => { if (!ate.value || ate.value < de.value) ate.value = de.value; });
  const extraDia = h('input', { type: 'date', min: hoje, max: somarDias(hoje, 365) });
  const extraHora = h('input', { type: 'time' });
  const data = (args: Record<string, unknown>) => rpc<number>('salvar_data_aconselhamento', args);
  const curto = (x: string) => diaPorExtenso(x, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
  const listaDatas = (itens: DataAgenda[]) => itens.length > 0 && h('ul', { class: 'lista-simples' }, itens.map((x) => h('li', null,
    h('span', null, x.hora ? `${curto(x.de)}, às ${horaTexto(x.hora)}` : x.de === x.ate ? curto(x.de) : `${curto(x.de)} a ${curto(x.ate)}`),
    h('button', { class: 'botao-link', type: 'button', onclick: (e: Event) => void executar(e.currentTarget as HTMLButtonElement, () => rpc('tirar_data_aconselhamento', { p_id: x.id }), 'Tirado da agenda.', recarregar) }, x.hora ? 'Tirar' : 'Reabrir'))));

  trocar(alvo,
    h('form', { class: 'acons-form', onsubmit: (e: Event) => {
      e.preventDefault();
      void executar((e.currentTarget as HTMLFormElement).querySelector<HTMLButtonElement>('button[type=submit]')!,
        () => rpc('salvar_agenda_aconselhamento', { p_dados: { ativo: ativo.checked, a_partir: aPartir.value, semana } }),
        ativo.checked ? 'Agenda aberta e salva.' : 'Horários salvos. A agenda está fechada.', () => ir('/aconselhamento/agenda'));
    } },
      h('section', { class: 'cartao' },
        h('label', { class: 'interruptor' }, h('span', null, h('strong', null, 'Agenda aberta'), h('small', null, 'As pessoas veem o seu nome e podem pedir um horário')), ativo),
        h('label', { class: 'campo acons-data' }, 'Atender a partir de', aPartir)),
      h('section', { class: 'cartao' }, h('h2', null, 'Toda semana'),
        h('p', { class: 'pequeno' }, 'Cada conversa dura 50 minutos. As pessoas pedem com pelo menos 24 horas e até 30 dias de antecedência.'), lista,
        h('p', { class: 'pequeno' }, 'Tirar um horário daqui não cancela o que já foi marcado.')),
      h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Salvar horários')),
    h('section', { class: 'cartao' }, h('h2', null, 'Dias fechados'), h('p', { class: 'pequeno' }, 'Férias, viagens e compromissos.'),
      listaDatas(d.datas.filter((x) => !x.hora)),
      h('div', { class: 'acons-par' }, h('label', { class: 'campo' }, 'De', de), h('label', { class: 'campo' }, 'Até', ate)),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: (e: Event) => {
        if (!de.value) return avisar('Escolha o primeiro dia.', 'erro');
        let marcados = 0;
        void executar(e.currentTarget as HTMLButtonElement, async () => { marcados = await data({ p_de: de.value, p_ate: ate.value || de.value }); }, 'Dias fechados.', async () => {
          await recarregar();
          if (marcados) avisar(marcados === 1 ? 'Atenção: há 1 horário já marcado nesses dias. Responda ou cancele na agenda.' : `Atenção: há ${marcados} horários já marcados nesses dias. Responda ou cancele na agenda.`, 'erro');
        });
      } }, 'Fechar dias')),
    h('section', { class: 'cartao' }, h('h2', null, 'Horário extra'), h('p', { class: 'pequeno' }, 'Um horário só, em um dia específico.'),
      listaDatas(d.datas.filter((x) => x.hora)),
      h('div', { class: 'acons-par' }, h('label', { class: 'campo' }, 'Dia', extraDia), h('label', { class: 'campo' }, 'Horário', extraHora)),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: (e: Event) => {
        if (!extraDia.value || !extraHora.value) return avisar('Escolha o dia e o horário.', 'erro');
        void executar(e.currentTarget as HTMLButtonElement, () => data({ p_de: extraDia.value, p_ate: null, p_hora: extraHora.value }), 'Horário aberto.', recarregar);
      } }, 'Abrir horário')));
}

/** Linha do "Para você", só para quem atende e tem pedido esperando */
export async function cartaoAconselhamentoInicio(): Promise<HTMLElement | null> {
  const n = await rpc<number>('aconselhamento_pendentes');
  return n ? h('a', { class: 'cartao-link', href: '#/aconselhamento/agenda' }, icone('coracao', 26),
    h('div', null, h('strong', null, 'Aconselhamento'), h('p', { class: 'pequeno' }, n === 1 ? '1 pedido espera a sua resposta.' : `${n} pedidos esperam a sua resposta.`)), icone('seta', 20)) : null;
}
