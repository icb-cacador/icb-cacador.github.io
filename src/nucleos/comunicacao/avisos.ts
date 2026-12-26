// Avisos oficiais: lista, leitura, publicação (pastores/ADM para todos; líderes para o próprio grupo)
// e o card do Início.
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { pode } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from '../pessoas/telas';

export interface Aviso {
  id: string; titulo: string; texto: string; link: string | null; grupo_id: string | null; grupo: string | null; so_lideranca: boolean;
  fixado_ate: string | null; enviar_push: boolean; publicar_em: string; autor: string | null; autor_foto: string | null;
  meu: boolean; posso_editar: boolean; push_status: string | null; push_enviados: number | null;
}
interface GrupoAvisavel { id: string; nome: string; tipo: string; pessoas: number }

const TIPOS: Record<string, string> = {
  rede: 'Rede', supervisao: 'Supervisão', grupo_da_casa: 'GC', ministerio: 'Ministério', equipe: 'Equipe',
  sala_kids: 'Kids', turma: 'Turma', comissao_evento: 'Evento',
};
const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const quando = (iso: string) => {
  const d = new Date(iso);
  const dias = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (d.getTime() > Date.now()) return `agendado para ${d.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
  if (dias < 1 && new Date().getDate() === d.getDate()) return `hoje, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  if (dias < 2) return 'ontem';
  if (dias < 7) return `há ${dias} dias`;
  return d.toLocaleDateString('pt-BR');
};
const publico = (a: Pick<Aviso, 'grupo' | 'so_lideranca'>) => (a.grupo ?? 'Igreja toda') + (a.so_lideranca ? ' · liderança' : '');
const fixado = (a: Aviso) => Boolean(a.fixado_ate && a.fixado_ate >= hojeISO());

async function listar(limite = 50): Promise<Aviso[]> {
  const { data, error } = await supabase.rpc('avisos_lista', { p_limite: limite });
  if (error) throw error;
  return (data ?? []) as Aviso[];
}

async function gruposQuePossoAvisar(): Promise<GrupoAvisavel[]> {
  const { data } = await supabase.rpc('grupos_que_posso_avisar');
  return (data ?? []) as GrupoAvisavel[];
}

/** Texto com quebras de linha e links clicáveis, sem HTML. */
function paragrafos(texto: string) {
  return texto.split(/\n{2,}/).map((bloco) => h('p', null, ...bloco.split('\n').flatMap((linha, i) => {
    const partes: (string | HTMLElement)[] = [];
    let resto = linha;
    for (let m = resto.match(/https:\/\/[^\s<>"']+/); m; m = resto.match(/https:\/\/[^\s<>"']+/)) {
      partes.push(resto.slice(0, m.index), h('a', { href: m[0], target: '_blank', rel: 'noopener' }, m[0]));
      resto = resto.slice((m.index ?? 0) + m[0].length);
    }
    partes.push(resto);
    return i > 0 ? [h('br'), ...partes] : partes;
  })));
}

function situacaoEnvio(a: Aviso) {
  if (!a.enviar_push) return 'Sem notificação';
  if (a.push_status === 'enviada') return `Notificação enviada (${a.push_enviados ?? 0})`;
  if (a.push_status === 'agendada' || a.push_status === 'enviando') {
    if (new Date(a.publicar_em) > new Date()) return 'Notificação agendada';
    return a.push_enviados ? `Notificação enviada (${a.push_enviados}); quem está no horário de silêncio recebe depois`
      : 'Notificação na fila: sai em até 1 minuto';
  }
  return a.push_status === 'cancelada' ? 'Notificação cancelada' : '';
}

function itemAviso(a: Aviso) {
  return h('a', { class: `cartao aviso-item${fixado(a) ? ' aviso-fixado' : ''}`, href: `#/avisos/${a.id}` },
    h('div', { class: 'aviso-topo' },
      h('span', { class: 'selo-publico' }, publico(a)),
      fixado(a) && h('span', { class: 'selo-fixado' }, 'Fixado'),
      h('small', { class: 'pequeno' }, quando(a.publicar_em))),
    h('strong', null, a.titulo),
    h('p', { class: 'aviso-resumo' }, a.texto.length > 160 ? a.texto.slice(0, 160).trimEnd() + '…' : a.texto),
    a.posso_editar && h('small', { class: 'pequeno' }, situacaoEnvio(a)));
}

/** Cartão do Início: fixados e os dos últimos 3 dias (até 3), uma linha cada; o texto abre no toque. */
export async function cartaoAvisosInicio(): Promise<HTMLElement | null> {
  const lista = (await listar(10)).filter((a) => new Date(a.publicar_em) <= new Date()
    && (fixado(a) || Date.now() - new Date(a.publicar_em).getTime() < 3 * 86_400_000)).slice(0, 3);
  if (!lista.length) return null;
  return h('section', { class: 'cartao avisos-inicio' },
    h('div', { class: 'linha' }, h('h2', null, 'Avisos'), h('a', { href: '#/avisos', class: 'pequeno' }, 'Ver todos →')),
    lista.map((a) => h('a', { class: 'aviso-linha', href: `#/avisos/${a.id}` },
      h('strong', null, a.titulo),
      h('span', { class: 'aviso-linha-texto' }, a.texto.replace(/\s+/g, ' ')),
      h('small', { class: 'pequeno' }, [fixado(a) && 'Fixado', publico(a), quando(a.publicar_em)].filter(Boolean).join(' · ')))));
}

export async function telaAvisos(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  try {
    const [lista, grupos] = await Promise.all([listar(100), gruposQuePossoAvisar()]);
    const podePublicar = grupos.length > 0 || pode('avisos', 'publicar_todos');
    const agendados = lista.filter((a) => new Date(a.publicar_em) > new Date());
    const publicados = lista.filter((a) => new Date(a.publicar_em) <= new Date());
    trocar(alvo,
      podePublicar && h('a', { class: 'botao botao-primario', href: '#/avisos/novo' }, icone('sino', 20), 'Novo aviso'),
      agendados.length > 0 && h('h2', { class: 'titulo-secao' }, 'Agendados'),
      ...agendados.map(itemAviso),
      agendados.length > 0 && publicados.length > 0 && h('h2', { class: 'titulo-secao' }, 'Publicados'),
      ...publicados.map(itemAviso),
      !lista.length && h('section', { class: 'cartao' }, h('p', null, 'Nenhum aviso por enquanto.')),
    );
  } catch (e) {
    trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
}

export async function telaAviso(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const a = (await listar(200).catch(() => [])).find((x) => x.id === params.id);
  if (!a) return trocar(alvo, h('section', { class: 'cartao' }, h('p', null, 'Este aviso não existe mais ou não é para você.')));
  trocar(alvo,
    h('article', { class: 'cartao aviso-completo' },
      h('div', { class: 'aviso-topo' }, h('span', { class: 'selo-publico' }, publico(a)), h('small', { class: 'pequeno' }, quando(a.publicar_em))),
      h('h2', null, a.titulo),
      ...paragrafos(a.texto),
      a.link && h('a', { class: 'botao botao-secundario', href: a.link, target: '_blank', rel: 'noopener' }, 'Abrir o link'),
      h('div', { class: 'aviso-autor' }, avatar({ nome: a.autor ?? '?', foto_url: a.autor_foto }, 32), h('small', { class: 'pequeno' }, a.autor ?? '')),
    ),
    a.posso_editar && h('section', { class: 'cartao' },
      h('p', { class: 'pequeno' }, situacaoEnvio(a)),
      h('div', { class: 'linha linha-botoes' },
        h('a', { class: 'botao botao-secundario', href: `#/avisos/${a.id}/editar` }, icone('lapis', 18), 'Editar'),
        h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
          if (!confirm('Apagar este aviso? Se a notificação ainda não saiu, ela é cancelada.')) return;
          const r = await supabase.from('avisos').delete().eq('id', a.id);
          if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
          avisar('Aviso apagado.');
          location.hash = '#/avisos';
        } }, 'Apagar'))),
  );
}

const paraCampo = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export async function telaNovoAviso(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const [grupos, existentes] = await Promise.all([gruposQuePossoAvisar(), params.id ? listar(200) : Promise.resolve([] as Aviso[])]);
  const editando = params.id ? existentes.find((x) => x.id === params.id && x.posso_editar) ?? null : null;
  if (params.id && !editando) return trocar(alvo, h('p', { class: 'erro' }, 'Você não pode editar este aviso.'));
  const todos = pode('avisos', 'publicar_todos');
  if (!todos && !grupos.length) return trocar(alvo, h('section', { class: 'cartao' }, h('p', null, 'Só a liderança publica avisos.')));

  const para = h('select', { required: true, disabled: Boolean(editando) },
    todos && h('option', { value: '' }, 'Igreja toda'),
    grupos.map((g) => h('option', { value: g.id }, `${TIPOS[g.tipo] ?? ''} · ${g.nome} (${g.pessoas} pessoa${g.pessoas === 1 ? '' : 's'})`)));
  const titulo = h('input', { type: 'text', required: true, maxlength: 80, placeholder: 'Ex.: Encontro do GC na quinta' });
  const texto = h('textarea', { required: true, rows: 6, maxlength: 2000, placeholder: 'Escreva o aviso. Links começando com https:// ficam clicáveis.' });
  const link = h('input', { type: 'url', pattern: 'https://.*', placeholder: 'https://… (opcional)' });
  const fixar = h('input', { type: 'date', min: hojeISO() });
  const push = h('input', { type: 'checkbox', checked: true });
  const lideranca = h('input', { type: 'checkbox', disabled: Boolean(editando) });
  const agendar = h('input', { type: 'checkbox' });
  const quandoPublicar = h('input', { type: 'datetime-local', hidden: true });
  const contador = h('small', { class: 'pequeno' });
  const contar = () => { contador.textContent = `${texto.value.length}/2000`; };
  texto.addEventListener('input', contar);
  agendar.addEventListener('change', () => {
    quandoPublicar.hidden = !agendar.checked;
    quandoPublicar.required = agendar.checked;
    if (agendar.checked && !quandoPublicar.value) quandoPublicar.value = paraCampo(new Date(Date.now() + 3_600_000).toISOString());
  });
  if (editando) {
    para.value = editando.grupo_id ?? '';
    titulo.value = editando.titulo;
    texto.value = editando.texto;
    link.value = editando.link ?? '';
    fixar.value = editando.fixado_ate ?? '';
    push.checked = editando.enviar_push;
    lideranca.checked = editando.so_lideranca;
    if (new Date(editando.publicar_em) > new Date()) {
      agendar.checked = true;
      quandoPublicar.hidden = false;
      quandoPublicar.value = paraCampo(editando.publicar_em);
    }
  }
  contar();

  const enviar = h('button', { class: 'botao botao-primario', type: 'submit' }, editando ? 'Salvar' : 'Publicar');
  const salvar = async (e: Event) => {
    e.preventDefault();
    const dados: Record<string, unknown> = {
      titulo: titulo.value.trim(), texto: texto.value.trim(), link: link.value.trim() || null,
      fixado_ate: fixar.value || null, enviar_push: push.checked,
    };
    if (agendar.checked) dados.publicar_em = new Date(quandoPublicar.value).toISOString();
    else if (!editando || new Date(editando.publicar_em) > new Date()) dados.publicar_em = new Date().toISOString();
    if (!editando) { dados.grupo_id = para.value || null; dados.so_lideranca = lideranca.checked; }
    const nome = (para.selectedOptions[0]?.textContent ?? '').replace(/ \(\d+ pessoas?\)$/, '') + (lideranca.checked ? ' (só a liderança)' : '');
    if (!editando && !confirm(`Publicar para ${nome}?${push.checked ? ' Quem ativou as notificações recebe um aviso.' : ''}`)) return;
    enviar.disabled = true;
    const r = editando
      ? await supabase.from('avisos').update(dados).eq('id', editando.id).select('id').single()
      : await supabase.from('avisos').insert(dados).select('id').single();
    enviar.disabled = false;
    if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
    avisar(agendar.checked ? 'Aviso agendado.' : push.checked ? 'Aviso publicado! A notificação sai em até 1 minuto.' : 'Aviso publicado.');
    location.hash = `#/avisos/${(r.data as { id: string }).id}`;
  };

  trocar(alvo,
    h('form', { class: 'cartao form-aviso', onsubmit: salvar },
      h('label', { class: 'campo' }, 'Para', para),
      h('label', { class: 'checkbox' }, lideranca, 'Só para a liderança (líderes, colíderes e supervisores)'),
      h('label', { class: 'campo' }, 'Título', titulo),
      h('label', { class: 'campo' }, h('span', { class: 'linha' }, 'Aviso', contador), texto),
      h('label', { class: 'campo' }, 'Link (opcional)', link),
      h('label', { class: 'campo' }, 'Fixar no Início até (opcional)', fixar),
      h('label', { class: 'checkbox' }, push, 'Enviar notificação (push)'),
      h('p', { class: 'ajuda' }, 'Quem está no horário de silêncio (padrão 22:00 às 07:00) recebe quando o silêncio acabar.'),
      h('label', { class: 'checkbox' }, agendar, 'Agendar a publicação'),
      quandoPublicar,
      enviar,
    ),
  );
}
