// Inscrições em eventos: configuração no formulário do evento, inscrição com a família,
// Pix (QR com valor) e a conferência manual dos pagamentos (tesouraria, pastores, ADM e quem gere o evento).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado, pode } from '../base/sessao';
import { supabase } from '../base/supabase';
import { codigoPix, reais } from '../base/pix';
import { svgQR } from '../raizes/telas';
import { diaLocal, horaHHMM, horaLocal, quandoEvento } from './agenda';

const BUCKET = 'comprovantes';
interface Pergunta { id: string; texto: string; obrigatoria?: boolean }
export interface ConfigInscricao {
  inscricoes: boolean; vagas: number | null; inscricao_ate: string | null; valor_adulto: number;
  valor_crianca: number | null; idade_crianca: number; perguntas: Pergunta[];
}
interface Familiar { id: string; nome: string; eu: boolean; crianca: boolean; inscrito: boolean }
interface PessoaInscrita { nome: string; crianca: boolean; valor: number; convidado?: boolean }
interface Info {
  aberta: boolean; ate: string; vagas: number | null; restantes: number | null; inscritos: number;
  valor_adulto: number; valor_crianca: number | null; idade_crianca: number; perguntas: Pergunta[];
  gere: boolean; confere: boolean; familia: Familiar[];
  minha: { id: string; valor_total: number; pagamento: 'gratis' | 'pendente' | 'pago'; pago_em: string | null;
           respostas: Record<string, string>; pessoas: PessoaInscrita[] } | null;
}
interface Inscrito {
  id: string; responsavel: string; responsavel_id: string | null; celular: string | null; email: string | null; origem: 'app' | 'site'; valor_total: number;
  pagamento: 'gratis' | 'pendente' | 'pago'; pago_em: string | null; pago_por: string | null; comprovante: string | null;
  obs_pagamento: string; respostas: Record<string, string>; criado_em: string; pessoas: PessoaInscrita[];
}

const numero = (t: string) => {
  const limpo = t.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return limpo === '' ? null : Number(limpo);
};
const dinheiro = (v: number | null | undefined) => (v == null ? '' : Number(v).toFixed(2).replace('.', ','));
const quandoCurto = (iso: string) => {
  const d = new Date(diaLocal(iso) + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  return `${d.replace('.', '')} às ${horaLocal(iso)}`;
};
export const identificadorPix = (inscricao: string) => `INSC${inscricao.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
const pessoasTexto = (ps: PessoaInscrita[]) => ps.map((p) => p.nome + (p.crianca ? ' (criança)' : '')).join(', ');
const STATUS: Record<string, [string, string]> = {
  gratis: ['Confirmada', 'selo-lider'], pago: ['Pago', 'selo-lider'], pendente: ['Aguardando pagamento', 'selo-pendente'],
};

export function textoValores(c: Pick<ConfigInscricao, 'valor_adulto' | 'valor_crianca' | 'idade_crianca'>) {
  const adulto = Number(c.valor_adulto);
  const crianca = c.valor_crianca == null ? adulto : Number(c.valor_crianca);
  if (!adulto && !crianca) return 'Gratuito';
  if (crianca === adulto) return `${reais(adulto)} por pessoa`;
  return `${reais(adulto)} por adulto · ${crianca ? reais(crianca) : 'grátis'} para crianças até ${c.idade_crianca} anos`;
}

// =====================================================================
// Campos no formulário do evento
// =====================================================================
export function camposInscricao(cfg: ConfigInscricao | null) {
  const ligar = h('input', { type: 'checkbox', checked: Boolean(cfg?.inscricoes) }) as HTMLInputElement;
  const vagas = h('input', { type: 'number', min: 1, inputmode: 'numeric', placeholder: 'Sem limite', value: cfg?.vagas ?? '' }) as HTMLInputElement;
  const ateData = h('input', { type: 'date', value: cfg?.inscricao_ate ? diaLocal(cfg.inscricao_ate) : '' }) as HTMLInputElement;
  const ateHora = h('input', { type: 'time', value: cfg?.inscricao_ate ? horaHHMM(cfg.inscricao_ate) : '23:59' }) as HTMLInputElement;
  const adulto = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00 (grátis)', value: cfg && cfg.valor_adulto ? dinheiro(cfg.valor_adulto) : '' }) as HTMLInputElement;
  const crianca = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Igual ao adulto', value: dinheiro(cfg?.valor_crianca) }) as HTMLInputElement;
  const idade = h('input', { type: 'number', min: 0, max: 17, inputmode: 'numeric', value: String(cfg?.idade_crianca ?? 12) }) as HTMLInputElement;
  const perguntas = h('div', { class: 'perguntas-inscricao' });
  const novaPergunta = (p?: Pergunta) => {
    const texto = h('input', { type: 'text', maxlength: 120, placeholder: 'Ex.: Tamanho da camiseta', value: p?.texto ?? '', 'aria-label': 'Pergunta' }) as HTMLInputElement;
    const obrig = h('input', { type: 'checkbox', checked: Boolean(p?.obrigatoria) }) as HTMLInputElement;
    const linha = h('div', { class: 'pergunta-linha' }, texto,
      h('label', { class: 'checkbox' }, obrig, 'Obrigatória'),
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Tirar pergunta', onclick: () => linha.remove() }, '✕'));
    (linha as any).dados = (): Pergunta | null => texto.value.trim()
      ? { id: p?.id ?? `p${Math.random().toString(36).slice(2, 8)}`, texto: texto.value.trim(), obrigatoria: obrig.checked } : null;
    perguntas.append(linha);
  };
  (cfg?.perguntas ?? []).forEach(novaPergunta);
  const corpo = h('div', { class: 'inscricao-config', hidden: !ligar.checked },
    h('div', { class: 'grade-2' },
      h('label', { class: 'campo' }, 'Vagas', vagas),
      h('label', { class: 'campo' }, 'Adulto (R$)', adulto)),
    h('div', { class: 'grade-2' },
      h('label', { class: 'campo' }, 'Criança (R$)', crianca),
      h('label', { class: 'campo' }, 'Criança até (idade)', idade)),
    h('p', { class: 'ajuda' }, 'Deixe o valor da criança em branco para cobrar igual ao adulto, ou 0 para crianças não pagarem.'),
    h('div', { class: 'grade-2' },
      h('label', { class: 'campo' }, 'Encerrar em', ateData),
      h('label', { class: 'campo' }, 'Horário', ateHora)),
    h('p', { class: 'ajuda' }, 'Opcional: sem data, as inscrições ficam abertas até o começo do evento.'),
    h('p', { class: 'rotulo' }, 'Perguntas na inscrição (opcional)'),
    perguntas,
    h('button', { type: 'button', class: 'botao-link', onclick: () => novaPergunta() }, '+ Adicionar pergunta'));
  ligar.addEventListener('change', () => { corpo.hidden = !ligar.checked; });

  const valores = (): Partial<ConfigInscricao> => {
    if (!ligar.checked) return { inscricoes: false };
    const vAdulto = numero(adulto.value) ?? 0;
    const vCrianca = numero(crianca.value);
    if ([vAdulto, vCrianca ?? 0].some((v) => Number.isNaN(v) || v < 0)) throw new Error('Confira os valores da inscrição.');
    const nVagas = vagas.value ? Number(vagas.value) : null;
    if (nVagas !== null && (!Number.isInteger(nVagas) || nVagas < 1)) throw new Error('Vagas: use um número inteiro, ou deixe em branco.');
    return {
      inscricoes: true, vagas: nVagas, valor_adulto: vAdulto, valor_crianca: vCrianca,
      idade_crianca: Math.min(17, Math.max(0, Number(idade.value) || 12)),
      inscricao_ate: ateData.value ? new Date(`${ateData.value}T${ateHora.value || '23:59'}:00-03:00`).toISOString() : null,
      perguntas: [...perguntas.children].map((l) => (l as any).dados()).filter(Boolean),
    };
  };
  const el = h('fieldset', { class: 'inscricao-campos' },
    h('legend', null, 'Inscrições'),
    h('label', { class: 'checkbox' }, ligar, 'Este evento tem inscrição'),
    corpo);
  return { el, valores };
}

export async function configInscricao(evento: string): Promise<ConfigInscricao | null> {
  const { data } = await supabase.from('eventos')
    .select('inscricoes, vagas, inscricao_ate, valor_adulto, valor_crianca, idade_crianca, perguntas').eq('id', evento).maybeSingle();
  return (data as ConfigInscricao | null) ?? null;
}

// =====================================================================
// Pix: QR + copia e cola
// =====================================================================
async function copiar(texto: string, msg: string) {
  try { await navigator.clipboard.writeText(texto); avisar(msg); } catch { prompt('Copie:', texto); }
}
function blocoPix(valor: number, inscricao: string) {
  const pix = (estado.config.pix ?? {}) as { chave?: string; recebedor?: string; cidade?: string };
  if (!pix.chave) return h('p', { class: 'erro' }, 'O Pix da igreja ainda não foi configurado. Fale com a secretaria.');
  const codigo = codigoPix({ chave: pix.chave, recebedor: pix.recebedor ?? 'Igreja', cidade: pix.cidade ?? 'CACADOR',
    valor, identificador: identificadorPix(inscricao) });
  return h('div', { class: 'pix' },
    h('p', null, 'Pague ', h('strong', null, reais(valor)), ' pelo app do seu banco: leia o QR Code ou use o "Pix copia e cola".'),
    h('div', { class: 'pix-qr' }, svgQR(codigo, 220, `QR Code Pix de ${reais(valor)}`)),
    h('div', { class: 'linha pix-botoes' },
      h('button', { type: 'button', class: 'botao botao-primario', onclick: () => copiar(codigo, 'Código Pix copiado. Cole no app do banco.') }, 'Copiar código Pix'),
      h('button', { type: 'button', class: 'botao-link', onclick: () => copiar(pix.chave!, 'Chave Pix copiada.') }, `Chave: ${pix.chave}`)),
    h('p', { class: 'ajuda' }, 'A tesouraria confere o pagamento pelo nome de quem pagou. Se pagar pela conta de outra pessoa, avise o responsável pelo evento. Você recebe um aviso quando o pagamento for confirmado.'));
}

// =====================================================================
// Seção na página do evento
// =====================================================================
export async function secaoInscricao(eventoId: string, recarregar: () => void): Promise<HTMLElement | null> {
  const { data, error } = await supabase.rpc('inscricao_info', { p_evento: eventoId });
  if (error || !data) return null;
  const i = data as Info;
  const valores = textoValores(i);
  const pago = Number(i.valor_adulto) > 0 || Number(i.valor_crianca ?? 0) > 0;
  const situacao = [
    i.aberta ? `Abertas até ${quandoCurto(i.ate)}` : 'Inscrições encerradas',
    i.vagas != null && (i.restantes ? `restam ${i.restantes} de ${i.vagas} vagas` : 'vagas esgotadas'),
  ].filter(Boolean).join(' · ');
  const gestao = (i.gere || i.confere) && h('a', { class: 'atalho', href: `#/agenda/${eventoId}/inscritos` },
    h('span', { class: 'atalho-icone' }, icone('pessoas', 20)),
    h('span', { class: 'atalho-texto' }, h('strong', null, `Ver inscritos (${i.inscritos})`), h('small', null, 'Pagamentos, respostas e alertas de saúde')),
    icone('seta', 16));

  // Já inscrito
  if (i.minha) {
    const m = i.minha;
    const [rotulo, classe] = STATUS[m.pagamento];
    const cancelar = async () => {
      if (!confirm('Cancelar a sua inscrição? As vagas ficam livres para outras pessoas.')) return;
      const { error: e } = await supabase.rpc('cancelar_inscricao', { p_inscricao: m.id });
      if (e) return avisar(mensagemDeErro(e), 'erro');
      avisar('Inscrição cancelada.');
      recarregar();
    };
    return h('section', { class: 'cartao inscricao' },
      h('div', { class: 'linha' }, h('h2', null, 'Sua inscrição'), h('span', { class: `selo ${classe}` }, rotulo)),
      h('ul', { class: 'inscritos-nomes' }, m.pessoas.map((p) => h('li', null, p.nome, p.crianca && h('small', null, ' · criança'),
        pago && h('span', { class: 'pequeno' }, Number(p.valor) ? reais(Number(p.valor)) : 'grátis')))),
      pago && h('p', null, h('strong', null, `Total: ${reais(Number(m.valor_total))}`)),
      Object.keys(m.respostas ?? {}).length > 0 && h('p', { class: 'pequeno' },
        i.perguntas.filter((q) => m.respostas[q.id]).map((q) => `${q.texto}: ${m.respostas[q.id]}`).join(' · ')),
      m.pagamento === 'pendente' && blocoPix(Number(m.valor_total), m.id),
      m.pagamento !== 'pago' && h('button', { type: 'button', class: 'botao-link perigo', onclick: cancelar }, 'Cancelar inscrição'),
      gestao);
  }

  const cabeca = [
    h('h2', null, 'Inscrições'),
    h('p', null, h('strong', null, valores)),
    h('p', { class: 'pequeno' }, situacao),
  ];
  if (!i.aberta || i.restantes === 0) return h('section', { class: 'cartao inscricao' }, cabeca, gestao);

  // Formulário de inscrição
  const escolhidos = new Set(i.familia.filter((f) => f.eu && !f.inscrito).map((f) => f.id));
  const convidados = h('div', { class: 'convidados' });
  const total = h('p', { class: 'inscricao-total' });
  const valorDe = (crianca: boolean) => Number(crianca ? (i.valor_crianca ?? i.valor_adulto) : i.valor_adulto);
  const somar = () => {
    let n = 0; let v = 0;
    for (const f of i.familia) if (escolhidos.has(f.id)) { n++; v += valorDe(f.crianca); }
    for (const c of convidados.children) {
      const d = (c as any).dados();
      if (d.nome) { n++; v += valorDe(d.crianca); }
    }
    total.textContent = n ? `${n} ${n === 1 ? 'pessoa' : 'pessoas'}${pago ? ` · Total ${reais(v)}` : ''}` : 'Escolha quem vai';
  };
  const novoConvidado = () => {
    const nome = h('input', { type: 'text', maxlength: 120, placeholder: 'Nome do convidado', 'aria-label': 'Nome do convidado' }) as HTMLInputElement;
    const crianca = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const linha = h('div', { class: 'convidado-linha' }, nome,
      h('label', { class: 'checkbox' }, crianca, `Criança (até ${i.idade_crianca})`),
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Tirar convidado', onclick: () => { linha.remove(); somar(); } }, '✕'));
    (linha as any).dados = () => ({ nome: nome.value.trim(), crianca: crianca.checked });
    nome.addEventListener('input', somar); crianca.addEventListener('change', somar);
    convidados.append(linha);
    nome.focus();
  };
  const respostas = new Map<string, HTMLInputElement>();
  const botao = h('button', { type: 'submit', class: 'botao botao-primario' }, 'Confirmar inscrição') as HTMLButtonElement;
  const form = h('form', { class: 'form-inscricao', hidden: true, onsubmit: async (ev: Event) => {
    ev.preventDefault();
    const conv = [...convidados.children].map((c) => (c as any).dados()).filter((d) => d.nome);
    botao.disabled = true;
    const { error: e } = await supabase.rpc('inscrever', {
      p_evento: eventoId, p_pessoas: [...escolhidos], p_convidados: conv,
      p_respostas: Object.fromEntries([...respostas].map(([k, inp]) => [k, inp.value.trim()])),
    });
    botao.disabled = false;
    if (e) return avisar(mensagemDeErro(e), 'erro');
    avisar(pago ? 'Inscrição feita! Agora é só pagar pelo Pix.' : 'Inscrição confirmada!');
    recarregar();
  } },
    h('p', { class: 'rotulo' }, 'Quem vai'),
    h('div', { class: 'familia-inscricao' }, i.familia.map((f) => {
      const cx = h('input', { type: 'checkbox', checked: escolhidos.has(f.id), disabled: f.inscrito }) as HTMLInputElement;
      cx.addEventListener('change', () => { if (cx.checked) escolhidos.add(f.id); else escolhidos.delete(f.id); somar(); });
      return h('label', { class: 'checkbox' }, cx, h('span', null, f.eu ? `${f.nome} (você)` : f.nome,
        f.crianca && h('small', { class: 'pequeno' }, ' · criança'), f.inscrito && h('small', { class: 'pequeno' }, ' · já inscrito(a)')));
    })),
    convidados,
    h('button', { type: 'button', class: 'botao-link', onclick: novoConvidado }, '+ Convidado (sem cadastro)'),
    i.perguntas.map((q) => {
      const inp = h('input', { type: 'text', maxlength: 300, required: Boolean(q.obrigatoria) }) as HTMLInputElement;
      respostas.set(q.id, inp);
      return h('label', { class: 'campo' }, q.texto + (q.obrigatoria ? '' : ' (opcional)'), inp);
    }),
    total,
    botao);
  somar();
  const abrir = h('button', { type: 'button', class: 'botao botao-primario', onclick: () => { form.hidden = false; abrir.remove(); } }, 'Quero me inscrever');
  return h('section', { class: 'cartao inscricao' }, cabeca, abrir, form, gestao);
}

// =====================================================================
// Confirmar pagamento (lista de inscritos e tela da tesouraria)
// =====================================================================
async function verComprovante(caminho: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 600);
  if (error || !data) return avisar('Não foi possível abrir o comprovante.', 'erro');
  window.open(data.signedUrl, '_blank', 'noopener');
}

function acoesPagamento(x: { id: string; pagamento: string; comprovante: string | null; valor_total: number }, aoMudar: () => void) {
  if (x.pagamento === 'gratis') return null;
  const caixa = h('div', { class: 'acoes-pagamento' });
  const desenhar = () => {
    if (x.pagamento === 'pago') {
      return trocar(caixa,
        x.comprovante && h('button', { type: 'button', class: 'botao-link', onclick: () => verComprovante(x.comprovante!) }, 'Ver comprovante'),
        h('button', { type: 'button', class: 'botao-link', onclick: async () => {
          if (!confirm('Voltar este pagamento para "aguardando"?')) return;
          const { error } = await supabase.rpc('marcar_pagamento', { p_inscricao: x.id, p_pago: false });
          if (error) return avisar(mensagemDeErro(error), 'erro');
          aoMudar();
        } }, 'Desfazer'));
    }
    const arquivo = h('input', { type: 'file', accept: 'image/jpeg,image/png,application/pdf', 'aria-label': 'Comprovante' }) as HTMLInputElement;
    const obs = h('input', { type: 'text', maxlength: 500, placeholder: 'Ex.: Pix em nome de Caio' }) as HTMLInputElement;
    const ok = h('button', { type: 'button', class: 'botao botao-primario' }, `Confirmar ${reais(Number(x.valor_total))}`) as HTMLButtonElement;
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      let caminho: string | null = null;
      const f = arquivo.files?.[0];
      if (f) {
        if (f.size > 5 * 1024 * 1024) { ok.disabled = false; return avisar('O comprovante pode ter até 5 MB.', 'erro'); }
        const ext = f.type === 'application/pdf' ? 'pdf' : f.type === 'image/png' ? 'png' : 'jpg';
        caminho = `${x.id}/${Date.now()}.${ext}`;
        const up = await supabase.storage.from(BUCKET).upload(caminho, f, { contentType: f.type });
        if (up.error) { ok.disabled = false; return avisar('Não foi possível enviar o comprovante.', 'erro'); }
      }
      const { error } = await supabase.rpc('marcar_pagamento', { p_inscricao: x.id, p_pago: true, p_comprovante: caminho, p_obs: obs.value.trim() || null });
      ok.disabled = false;
      if (error) return avisar(mensagemDeErro(error), 'erro');
      avisar('Pagamento confirmado. A pessoa recebe um aviso.');
      aoMudar();
    });
    trocar(caixa, h('details', { class: 'confirmar-pagamento' },
      h('summary', { class: 'botao botao-secundario' }, 'Confirmar pagamento'),
      h('label', { class: 'campo' }, 'Comprovante (foto ou PDF, opcional)', arquivo),
      h('label', { class: 'campo' }, 'Observação (opcional)', obs),
      ok));
  };
  desenhar();
  return caixa;
}

// =====================================================================
// Lista de inscritos de um evento
// =====================================================================
export async function telaInscritos(alvo: HTMLElement, params: Record<string, string>) {
  if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const [{ data: evs }, { data, error }, { data: infoData }] = await Promise.all([
    supabase.rpc('evento_detalhe', { p_evento: params.id }),
    supabase.rpc('inscritos_evento', { p_evento: params.id }),
    supabase.rpc('inscricao_info', { p_evento: params.id }),
  ]);
  const ev = ((evs ?? []) as { id: string; titulo: string; inicio: string; fim: string }[])[0];
  if (error || !data || !ev) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Inscritos'),
      h('p', null, 'A lista é da tesouraria, de pastores, da ADM e de quem gere o evento.')));
  }
  const info = infoData as Info;
  const lista = data as Inscrito[];
  const pessoas = lista.flatMap((x) => x.pessoas);
  const pagos = lista.filter((x) => x.pagamento === 'pago').reduce((t, x) => t + Number(x.valor_total), 0);
  const pendentes = lista.filter((x) => x.pagamento === 'pendente');
  const aReceber = pendentes.reduce((t, x) => t + Number(x.valor_total), 0);
  const pago = Number(info.valor_adulto) > 0 || Number(info.valor_crianca ?? 0) > 0;
  const recarregar = () => telaInscritos(alvo, params);

  let filtro: 'todos' | 'pendente' | 'pago' = 'todos';
  const ul = h('ul', { class: 'lista-inscritos' });
  const desenhar = () => trocar(ul, lista.filter((x) => filtro === 'todos' || x.pagamento === filtro).map((x) => {
    const [rotulo, classe] = STATUS[x.pagamento];
    return h('li', { class: 'cartao inscrito' },
      h('div', { class: 'linha' }, h('strong', null, x.responsavel),
        h('span', null, x.origem === 'site' && h('span', { class: 'selo' }, 'pelo site'), ' ', h('span', { class: `selo ${classe}` }, rotulo))),
      h('p', { class: 'pequeno' }, x.origem === 'site'
        ? (x.pessoas.length > 1 ? `${x.pessoas.length} pessoas (${x.responsavel} e ${x.pessoas.length - 1} acompanhante${x.pessoas.length > 2 ? 's' : ''})` : '1 pessoa')
        : pessoasTexto(x.pessoas)),
      x.origem === 'site' && h('p', { class: 'pequeno' }, [x.celular, x.email].filter(Boolean).join(' · ')),
      pago && h('p', null, reais(Number(x.valor_total)), x.pago_em && h('small', { class: 'pequeno' },
        ` · confirmado por ${x.pago_por ?? 'alguém'} em ${new Date(x.pago_em).toLocaleDateString('pt-BR')}`)),
      x.obs_pagamento && h('p', { class: 'pequeno' }, x.obs_pagamento),
      info.perguntas.filter((q) => x.respostas?.[q.id]).length > 0 && h('p', { class: 'pequeno' },
        info.perguntas.filter((q) => x.respostas?.[q.id]).map((q) => `${q.texto}: ${x.respostas[q.id]}`).join(' · ')),
      h('div', { class: 'linha' },
        acoesPagamento(x, recarregar),
        h('button', { type: 'button', class: 'botao-link perigo', onclick: async () => {
          if (!confirm(`Cancelar a inscrição de ${x.responsavel}${x.pagamento === 'pago' ? ' (já paga: combine a devolução à parte)' : ''}?`)) return;
          const { error: e } = await supabase.rpc('cancelar_inscricao', { p_inscricao: x.id });
          if (e) return avisar(mensagemDeErro(e), 'erro');
          avisar('Inscrição cancelada.');
          recarregar();
        } }, 'Cancelar')));
  }));
  const chips = h('div', { class: 'chips' }, ([['todos', 'Todos'], ['pendente', `A conferir (${pendentes.length})`], ['pago', 'Pagos']] as const)
    .filter(([v]) => pago || v === 'todos')
    .map(([v, r]) => {
      const b = h('button', { type: 'button', class: `chip${v === filtro ? ' ativo' : ''}` }, r);
      b.addEventListener('click', () => { filtro = v; chips.querySelectorAll('.chip').forEach((c) => c.classList.remove('ativo')); b.classList.add('ativo'); desenhar(); });
      return b;
    }));

  const saude = h('div');
  const exportar = () => {
    const linhas = [['Responsável', 'Celular', 'E-mail', 'Participante', 'Criança', 'Valor', 'Pagamento', ...info.perguntas.map((q) => q.texto)]];
    for (const x of lista) for (const p of x.pessoas) {
      linhas.push([x.responsavel, x.celular ?? '', x.email ?? '', p.nome, p.crianca ? 'sim' : 'não', dinheiro(Number(p.valor)), STATUS[x.pagamento][0],
        ...info.perguntas.map((q) => x.respostas?.[q.id] ?? '')]);
    }
    const csv = '﻿' + linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `inscritos-${ev.titulo.toLowerCase().replace(/\W+/g, '-')}.csv` });
    document.body.append(a); a.click(); a.remove();
  };
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, ev.titulo), h('p', { class: 'pequeno' }, quandoEvento(ev.inicio, ev.fim)),
      h('div', { class: 'rc-numeros' },
        h('div', { class: 'rc-numero' }, h('strong', null, String(pessoas.length)), h('small', null, info.vagas ? `de ${info.vagas} vagas` : 'pessoas')),
        h('div', { class: 'rc-numero' }, h('strong', null, String(pessoas.filter((p) => p.crianca).length)), h('small', null, 'crianças')),
        pago && h('div', { class: 'rc-numero' }, h('strong', null, reais(pagos)), h('small', null, 'confirmado')),
        pago && h('div', { class: 'rc-numero' }, h('strong', null, reais(aReceber)), h('small', null, 'a conferir'))),
      h('div', { class: 'linha' },
        h('button', { type: 'button', class: 'botao botao-secundario', onclick: exportar, disabled: !lista.length }, 'Exportar planilha (CSV)'),
        info.gere && h('button', { type: 'button', class: 'botao-link', onclick: async (e: Event) => {
          (e.target as HTMLButtonElement).remove();
          const { data: a, error: er } = await supabase.rpc('alertas_saude_evento', { p_evento: ev.id });
          if (er) return avisar(mensagemDeErro(er), 'erro');
          const al = (a ?? []) as Record<string, string | null>[];
          trocar(saude, h('section', { class: 'alertas-saude' },
            h('h3', null, 'Saúde e alimentação'),
            al.length ? h('ul', null, al.map((s) => h('li', null, h('strong', null, s.nome), ' — ',
              [s.alergias && `Alergias: ${s.alergias}`, s.restricoes_alimentares && `Alimentação: ${s.restricoes_alimentares}`,
               s.medicacoes && `Medicações: ${s.medicacoes}`, s.condicoes && `Condições: ${s.condicoes}`,
               s.emergencia_nome && `Emergência: ${s.emergencia_nome}${s.emergencia_telefone ? ` ${s.emergencia_telefone}` : ''}`].filter(Boolean).join(' · '))))
              : h('p', { class: 'pequeno' }, 'Nenhum inscrito com alerta cadastrado.'),
            h('p', { class: 'ajuda' }, 'Só aparece quem autorizou compartilhar a saúde no cadastro. Esta consulta fica registrada.')));
        } }, 'Ver alertas de saúde')),
      saude),
    lista.length ? [chips, ul] : h('p', { class: 'vazio' }, 'Ninguém se inscreveu ainda.'));
  desenhar();
}

// =====================================================================
// Tesouraria: pagamentos a conferir de todos os eventos
// =====================================================================
export async function telaPagamentos(alvo: HTMLElement) {
  if (!pode('financeiro', 'conferir')) {
    return trocar(alvo, h('section', { class: 'em-breve' }, h('h2', null, 'Só para a tesouraria'),
      h('p', null, 'Esta tela é da tesouraria, dos pastores e da ADM.')));
  }
  if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.rpc('pagamentos_a_conferir');
  if (error) return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(error)));
  const linhas = (data ?? []) as { inscricao_id: string; evento_id: string; evento: string; evento_inicio: string; responsavel: string;
    pessoas: string; valor_total: number; pagamento: string; pago_em: string | null; pago_por: string | null; comprovante: string | null }[];
  const pend = linhas.filter((l) => l.pagamento === 'pendente');
  const feitos = linhas.filter((l) => l.pagamento === 'pago');
  const item = (l: typeof linhas[number]) => h('li', { class: 'cartao inscrito' },
    h('div', { class: 'linha' }, h('strong', null, l.responsavel), h('strong', null, reais(Number(l.valor_total)))),
    h('p', { class: 'pequeno' }, h('a', { href: `#/agenda/${l.evento_id}/inscritos` }, l.evento), ` · ${quandoCurto(l.evento_inicio)}`),
    h('p', { class: 'pequeno' }, l.pessoas),
    l.pago_em && h('p', { class: 'pequeno' }, `Confirmado por ${l.pago_por ?? 'alguém'} em ${new Date(l.pago_em).toLocaleDateString('pt-BR')}`),
    acoesPagamento({ id: l.inscricao_id, pagamento: l.pagamento, comprovante: l.comprovante, valor_total: l.valor_total }, () => telaPagamentos(alvo)));
  trocar(alvo,
    h('p', { class: 'ajuda' }, 'Confira no extrato do banco pelo nome de quem pagou e o valor. Anexe o comprovante (opcional) e confirme: a pessoa recebe um aviso.'),
    h('h2', { class: 'titulo-secao' }, `A conferir (${pend.length}) · ${reais(pend.reduce((t, l) => t + Number(l.valor_total), 0))}`),
    pend.length ? h('ul', { class: 'lista-inscritos' }, pend.map(item)) : h('p', { class: 'vazio' }, 'Nada para conferir. 🙌'),
    feitos.length > 0 && [h('h2', { class: 'titulo-secao' }, 'Confirmados nos últimos 30 dias'), h('ul', { class: 'lista-inscritos' }, feitos.map(item))]);
}

/** Início de quem é da tesouraria: pagamentos esperando conferência. */
export async function cartaoPagamentosInicio(): Promise<HTMLElement | null> {
  if (!estado.minhasFuncoes.includes('tesoureiro')) return null;
  const { data } = await supabase.rpc('pagamentos_a_conferir');
  const pend = ((data ?? []) as { pagamento: string; valor_total: number }[]).filter((l) => l.pagamento === 'pendente');
  if (!pend.length) return null;
  return h('a', { class: 'cartao cartao-borda cartao-link', href: '#/financeiro/pagamentos' },
    icone('dinheiro', 26),
    h('div', null, h('strong', null, `${pend.length} ${pend.length === 1 ? 'pagamento' : 'pagamentos'} a conferir`),
      h('p', { class: 'pequeno' }, `${reais(pend.reduce((t, l) => t + Number(l.valor_total), 0))} em inscrições pelo Pix`)),
    icone('seta', 20));
}
