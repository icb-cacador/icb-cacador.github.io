// Painéis (Fase 5, Etapa 3): painel pastoral com metas, cuidado,
// crescimento, perfil da igreja, lançamento do app, mapa por bairro e
// equilíbrio dos 5 propósitos (pastores e ADM); painel do Grupo da Casa
// (liderança, supervisão e pastores). Os números vêm das RPCs painel_*.
import { avisar, h, mensagemDeErro, trocar } from '../base/dom';
import { pode } from '../base/sessao';
import { dataBR } from '../pessoas/dados';
import { rpc } from '../grupos/dados';
import { PROPOSITOS } from '../agenda/agenda';
import { PILARES, type Pilar } from '../metas/exemplos';

interface Metas { ano: number; gcs: number; lideres: number; membros_ativos: number; dias_ativo: number }
interface Painel {
  metas: Metas;
  gcs: number; lideres_treinamento: number; membros: number; membros_ativos: number;
  membros_em_gc: number; membros_com_discipulador: number;
  visitantes: { etapas: Record<string, number>; ultimos_12_meses: number; viraram_membros: number };
  crescimento: { mes: string; cadastros: number; membros: number }[];
  faixas: { faixa: string; n: number }[] | null;
  sexo: { feminino: number; masculino: number; sem: number };
  bairros: { bairro: string; n: number }[];
  trilho: { etapa: string; n: number }[];
  cultos: { media_adultos: number | null; media_criancas: number | null; relatorios: number };
  decisoes: { aceitaram_jesus: number; batismos: number; reconciliacoes: number };
  lancamento: { adultos: number; entraram: number; cadastro_completo: number; notificacoes: number; relatorios_gc: number; leituras_semana: number };
}
interface BairroMapa { bairro_id: string; bairro: string; lat: number | null; lng: number | null; membros: number; sem_gc: number; gcs: number }
interface Proposito { proposito: keyof typeof PROPOSITOS; eventos: number; cultos: number; turmas: number }

const ETAPAS_RAIZES: [string, string][] = [
  ['novo', 'Novos'], ['contato', 'Contato feito'], ['visitou_gc', 'Visitou um GC'],
  ['discipulado', 'No discipulado'], ['curso_membresia', 'Curso de Membresia'], ['membro', 'Viraram membros'],
];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const pct = (n: number, total: number) => (total > 0 ? Math.round((100 * n) / total) : 0);
const falha = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));

/** Uma meta com barra de progresso. */
function meta(rotulo: string, valor: number, alvo: number, ajuda: string) {
  const p = Math.min(100, pct(valor, alvo));
  return h('div', { class: 'meta' },
    h('div', { class: 'meta-topo' }, h('strong', null, rotulo), h('span', null, h('b', null, String(valor)), ` de ${alvo}`)),
    h('div', { class: 'barra', role: 'progressbar', 'aria-valuenow': String(p), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': rotulo },
      h('span', { style: `width: ${p}%` })),
    h('small', { class: 'pequeno' }, `${p}% · ${ajuda}`));
}

/** Lista de barras horizontais (uma por categoria), com o número ao lado. */
function barras(itens: [string, number][], total?: number) {
  const max = Math.max(1, ...itens.map(([, n]) => n));
  return h('ul', { class: 'barras' }, itens.map(([rotulo, n]) => h('li', null,
    h('span', { class: 'barras-rotulo' }, rotulo),
    h('span', { class: 'barras-trilho' }, h('span', { style: `width: ${Math.round((100 * n) / max)}%` })),
    h('span', { class: 'barras-numero' }, total ? `${n} · ${pct(n, total)}%` : String(n)))));
}

/** Indicador simples: número grande e rótulo. */
const numero = (valor: string | number, rotulo: string, alerta = false) =>
  h('div', { class: alerta ? 'numero-alerta' : '' }, h('strong', null, String(valor)), h('span', null, rotulo));

// =====================================================================
// Painel pastoral
// =====================================================================
export async function telaPainel(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let p: Painel;
  let mapa: BairroMapa[];
  try {
    [p, mapa] = await Promise.all([rpc<Painel>('painel_pastoral'), rpc<BairroMapa[]>('painel_mapa')]);
  } catch (e) {
    return falha(alvo, e);
  }
  const m = p.metas;
  const l = p.lancamento;

  const formMetas = pode('configuracoes', 'editar') && (() => {
    const campo = (rotulo: string, valor: number, min: number, max: number) =>
      h('label', { class: 'campo' }, rotulo, h('input', { type: 'number', inputmode: 'numeric', min: String(min), max: String(max), required: true, value: String(valor) }));
    const ano = campo('Ano', m.ano, 2020, 2100);
    const gcs = campo('Grupos da Casa', m.gcs, 1, 10000);
    const lid = campo('Líderes em treinamento', m.lideres, 1, 10000);
    const ativos = campo('Membros ativos', m.membros_ativos, 1, 100000);
    const dias = campo('Ativo = participou nos últimos (dias)', m.dias_ativo, 7, 365);
    const v = (c: HTMLElement) => Number((c.querySelector('input') as HTMLInputElement).value);
    return h('details', { class: 'cartao form-detalhe' },
      h('summary', null, 'Mudar as metas'),
      h('form', { onsubmit: async (e: Event) => {
        e.preventDefault();
        try {
          await rpc('salvar_metas', { p_metas: { ano: v(ano), gcs: v(gcs), lideres: v(lid), membros_ativos: v(ativos), dias_ativo: v(dias) } });
          avisar('Metas salvas.');
          void telaPainel(alvo);
        } catch (err) {
          avisar(mensagemDeErro(err), 'erro');
        }
      } },
        h('div', { class: 'grade-2' }, ano, gcs, lid, ativos), dias,
        h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar metas')));
  })();

  // --- Crescimento: colunas dos últimos 12 meses ---
  const maxMes = Math.max(1, ...p.crescimento.map((x) => Math.max(x.cadastros, x.membros)));
  const crescimento = h('div', { class: 'colunas', role: 'img',
    'aria-label': `Novos cadastros e novos membros por mês: ${p.crescimento.map((x) => `${MESES[Number(x.mes.slice(5)) - 1]} ${x.cadastros} e ${x.membros}`).join('; ')}` },
    p.crescimento.map((x) => h('div', { class: 'coluna' },
      h('div', { class: 'coluna-barras' },
        h('span', { class: 'coluna-cadastros', style: `height: ${(100 * x.cadastros) / maxMes}%`, title: `${x.cadastros} cadastros` }),
        h('span', { class: 'coluna-membros', style: `height: ${(100 * x.membros) / maxMes}%`, title: `${x.membros} novos membros` })),
      h('small', null, MESES[Number(x.mes.slice(5)) - 1]))));
  const totalAno = p.crescimento.reduce((s, x) => [s[0] + x.cadastros, s[1] + x.membros], [0, 0]);

  const mapaDiv = h('div', { class: 'mapa-painel', role: 'img', 'aria-label': 'Mapa de Caçador com quantos membros moram em cada bairro' });
  const semCoord = mapa.filter((b) => b.lat == null);

  trocar(alvo,
    h('p', { class: 'pequeno' }, 'Números calculados agora, a partir do que está no app. Crianças cadastradas pelos pais não entram nas contas de membros.'),

    h('section', { class: 'cartao' },
      h('h2', null, `Metas ${m.ano}`),
      h('div', { class: 'metas' },
        meta('Grupos da Casa', p.gcs, m.gcs, 'abertos ou multiplicando'),
        meta('Líderes em treinamento', p.lideres_treinamento, m.lideres, 'com a função "líder em treinamento" em um GC'),
        meta('Membros ativos', p.membros_ativos, m.membros_ativos, `participaram de algo nos últimos ${m.dias_ativo} dias`)),
      h('p', { class: 'pequeno' }, `"Participar" conta: presença no Grupo da Casa, escala, aula ou curso, evento, encontro de discipulado, devocional ou plano de leitura e entrada de criança no Kids. A presença individual no culto ainda não é registrada.`)),
    formMetas,

    h('section', { class: 'cartao' },
      h('h2', null, 'Cuidado'),
      h('div', { class: 'numeros' },
        numero(p.membros, 'membros'),
        numero(`${pct(p.membros_em_gc, p.membros)}%`, `em um Grupo da Casa (${p.membros_em_gc})`, p.membros > 0 && pct(p.membros_em_gc, p.membros) < 50),
        numero(`${pct(p.membros_com_discipulador, p.membros)}%`, `com discipulador (${p.membros_com_discipulador})`, p.membros > 0 && pct(p.membros_com_discipulador, p.membros) < 50),
        numero(p.cultos.relatorios ? String(p.cultos.media_adultos) : '–', p.cultos.relatorios ? `média nos últimos ${p.cultos.relatorios} cultos (+ ${p.cultos.media_criancas} crianças)` : 'média no culto (sem relatórios ainda)'))),

    h('section', { class: 'cartao' },
      h('h2', null, 'Visitantes (Raízes)'),
      h('p', null, `Nos últimos 12 meses: ${p.visitantes.ultimos_12_meses} visitantes, ${p.visitantes.viraram_membros} viraram membros`,
        p.visitantes.ultimos_12_meses ? ` (${pct(p.visitantes.viraram_membros, p.visitantes.ultimos_12_meses)}%).` : '.'),
      barras(ETAPAS_RAIZES.map(([k, r]) => [r, p.visitantes.etapas[k] ?? 0])),
      h('a', { class: 'botao-link', href: '#/raizes' }, 'Abrir o Raízes →')),

    h('section', { class: 'cartao' },
      h('h2', null, 'Crescimento'),
      h('p', { class: 'pequeno' }, h('span', { class: 'legenda legenda-cadastros' }), 'Novos cadastros ', h('span', { class: 'legenda legenda-membros' }), 'Novos membros'),
      crescimento,
      h('p', { class: 'pequeno' }, `Em 12 meses: ${totalAno[0]} cadastros e ${totalAno[1]} novos membros.`),
      h('p', { class: 'pequeno' }, `Decisões nos cultos (12 meses): ${p.decisoes.aceitaram_jesus} aceitaram Jesus, ${p.decisoes.batismos} batismos, ${p.decisoes.reconciliacoes} reconciliações.`)),

    h('section', { class: 'cartao' },
      h('h2', null, 'Mapa da igreja'),
      h('p', { class: 'pequeno' }, 'Um círculo por bairro, do tamanho de quantos membros moram ali. Mais escuro: mais gente sem Grupo da Casa. O ponto marca os bairros com GC. Nunca aparece endereço.'),
      mapa.length ? mapaDiv : h('p', { class: 'vazio' }, 'Ninguém informou o bairro ainda.'),
      mapa.length > 0 && barras(mapa.map((b) => [`${b.bairro}${b.gcs ? ` · ${b.gcs} GC` : ''}`, b.membros])),
      semCoord.length > 0 && h('p', { class: 'pequeno' }, `Sem posição no mapa: ${semCoord.map((b) => b.bairro).join(', ')}.`)),

    h('section', { class: 'cartao' },
      h('h2', null, 'Perfil dos membros'),
      h('h3', null, 'Idade'), barras((p.faixas ?? []).map((f) => [f.faixa, f.n]), p.membros),
      h('h3', null, 'Sexo'), barras([['Mulheres', p.sexo.feminino], ['Homens', p.sexo.masculino], ['Não informado', p.sexo.sem]], p.membros),
      h('h3', null, 'Etapa do Trilho (a mais alta aprovada)'), barras(p.trilho.map((t) => [t.etapa, t.n]), p.membros)),

    h('section', { class: 'cartao' },
      h('h2', null, 'Equilíbrio dos 5 propósitos'),
      secaoPropositos()),

    secaoMetasPessoais(),

    h('section', { class: 'cartao' },
      h('h2', null, 'Lançamento do app'),
      h('div', { class: 'numeros' },
        numero(`${pct(l.entraram, l.adultos)}%`, `entraram no app (${l.entraram} de ${l.adultos})`),
        numero(`${pct(l.cadastro_completo, l.entraram)}%`, `cadastro completo (${l.cadastro_completo})`),
        numero(`${pct(l.notificacoes, l.entraram)}%`, `com notificações (${l.notificacoes})`),
        numero(`${l.relatorios_gc}/${p.gcs}`, 'relatórios de GC da semana passada'),
        numero(l.leituras_semana, 'leituras e reflexões em 7 dias')),
      h('p', { class: 'pequeno' }, 'Cadastro completo: celular, nascimento, sexo e bairro preenchidos.')),
  );

  if (mapa.some((b) => b.lat != null)) void desenharMapa(mapaDiv, mapa);
}

async function desenharMapa(div: HTMLElement, mapa: BairroMapa[]) {
  try {
    const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
    const mapaL = L.map(div, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 17, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(mapaL);
    const max = Math.max(1, ...mapa.map((b) => b.membros));
    const pontos: [number, number][] = [];
    for (const b of mapa) {
      if (b.lat == null || b.lng == null) continue;
      const c: [number, number] = [Number(b.lat), Number(b.lng)];
      pontos.push(c);
      if (b.membros > 0) {
        const semGC = b.sem_gc / b.membros;
        L.circle(c, { radius: 110 + 300 * Math.sqrt(b.membros / max), color: '#1f4f52', weight: 1.5,
          fillColor: '#2f6f73', fillOpacity: 0.15 + 0.5 * semGC })
          .bindTooltip(`${b.bairro}: ${b.membros} membro${b.membros > 1 ? 's' : ''}, ${b.sem_gc} sem GC · ${b.gcs} GC`)
          .addTo(mapaL);
      }
      if (b.gcs > 0) L.circleMarker(c, { radius: 5, color: '#fff', weight: 2, fillColor: '#b5751f', fillOpacity: 1 })
        .bindTooltip(`${b.bairro}: ${b.gcs} Grupo${b.gcs > 1 ? 's' : ''} da Casa`).addTo(mapaL);
    }
    if (pontos.length === 1) mapaL.setView(pontos[0], 14);
    else mapaL.fitBounds(L.latLngBounds(pontos), { padding: [30, 30] });
  } catch {
    div.replaceChildren(h('p', { class: 'pequeno' }, 'Não foi possível carregar o mapa agora.'));
  }
}

interface MetasPessoais { ano: number; poucos: boolean; pessoas: number; metas: number; concluidas: number; media: number | null; pilares: Record<Pilar, number> }
/** Metas pessoais dos membros: só totais (o banco esconde quando há menos de 5 pessoas) */
function secaoMetasPessoais() {
  const caixa = h('div', null, h('div', { class: 'carregando' }, 'Carregando…'));
  void rpc<MetasPessoais[]>('painel_metas').then((anos) => trocar(caixa,
    !anos.length && h('p', { class: 'vazio' }, 'Ninguém criou metas ainda.'),
    anos.map((a) => [h('h3', null, String(a.ano)), a.poucos ? h('p', { class: 'pequeno' }, 'Menos de 5 pessoas criaram metas. Os números aparecem a partir de 5.')
      : [h('div', { class: 'numeros' }, numero(a.pessoas, 'pessoas com metas'), numero(a.metas, 'metas criadas'), numero(a.concluidas, 'concluídas'), numero(`${a.media ?? 0}%`, 'andamento médio')),
        barras((Object.keys(PILARES) as Pilar[]).map((k) => [PILARES[k].nome, a.pilares[k]]), a.metas)]])))
    .catch((e) => falha(caixa, e));
  return h('section', { class: 'cartao' }, h('h2', null, 'Metas pessoais'),
    h('p', { class: 'pequeno' }, 'Só totais. As metas de cada pessoa são privadas: ninguém da liderança vê nomes nem conteúdo aqui.'), caixa);
}

function secaoPropositos() {
  const caixa = h('div', null, h('div', { class: 'carregando' }, 'Carregando…'));
  const periodo = h('select', { 'aria-label': 'Período' },
    h('option', { value: '3' }, 'Últimos 3 meses'), h('option', { value: '12', selected: true }, 'Últimos 12 meses'));
  const carregar = async () => {
    try {
      const r = await rpc<Proposito[]>('painel_propositos', { p_meses: Number(periodo.value) });
      const total = r.reduce((s, x) => s + x.eventos + x.turmas, 0);
      const cultos = r.reduce((s, x) => s + x.cultos, 0);
      caixa.replaceChildren(
        barras(r.map((x) => [PROPOSITOS[x.proposito][0], x.eventos + x.turmas]), total || undefined),
        h('ul', { class: 'lista-pequena pequeno' }, r.filter((x) => x.eventos + x.turmas > 0).map((x) => h('li', null,
          `${PROPOSITOS[x.proposito][0]}: ${[x.eventos && `${x.eventos} evento${x.eventos === 1 ? '' : 's'}`, x.turmas && `${x.turmas} turma${x.turmas === 1 ? '' : 's'} de curso`].filter(Boolean).join(' e ')}`))),
        ...(cultos > 0 ? [h('p', { class: 'pequeno' }, `E ${cultos} culto${cultos === 1 ? '' : 's'} no período.`)] : []),
        h('p', { class: 'pequeno' }, 'Conta eventos já realizados e turmas de cursos; os cultos aparecem à parte para não esconder o resto. Os gastos por propósito entram com as Finanças.'));
    } catch (e) {
      caixa.replaceChildren(h('p', { class: 'erro' }, mensagemDeErro(e)));
    }
  };
  periodo.addEventListener('change', () => void carregar());
  void carregar();
  return h('div', null, h('label', { class: 'campo' }, 'Período', periodo), caixa);
}

// =====================================================================
// Painel do Grupo da Casa
// =====================================================================
interface PainelGC {
  grupo: { id: string; nome: string; status: string; perfil: string | null };
  participantes: number;
  semanas: { semana: string; situacao: 'enviado' | 'sem_encontro' | 'pendente' | 'atual'; presentes: number; visitantes: number }[];
  faltando: { id: string; nome: string; faltas: number }[];
  limite_faltas: number;
  sem_discipulador: number;
  visitantes_8_semanas: number;
  lideres_treinamento: string[];
  multiplicou: number;
}

export async function telaPainelGC(alvo: HTMLElement, params: Record<string, string>) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let p: PainelGC;
  try {
    p = await rpc<PainelGC>('painel_gc', { p_grupo: params.id });
  } catch (e) {
    return falha(alvo, e);
  }
  const comEncontro = p.semanas.filter((s) => s.situacao === 'enviado');
  const media = comEncontro.length ? Math.round(comEncontro.reduce((s, x) => s + x.presentes, 0) / comEncontro.length) : null;
  const pendentes = p.semanas.filter((s) => s.situacao === 'pendente').length;
  const max = Math.max(1, p.participantes, ...p.semanas.map((s) => s.presentes + s.visitantes));
  const TEXTO = { enviado: '', sem_encontro: 'sem encontro', pendente: 'pendente', atual: 'esta semana' } as const;
  const CURTO = { enviado: '', sem_encontro: 'não teve', pendente: 'falta', atual: '…' } as const;

  trocar(alvo,
    h('h2', { class: 'titulo-secao' }, p.grupo.nome),
    h('div', { class: 'numeros' },
      numero(p.participantes, 'participantes'),
      numero(media ?? '–', 'média de presença'),
      numero(p.visitantes_8_semanas, 'visitantes em 8 semanas'),
      numero(pendentes, 'relatórios pendentes', pendentes > 0)),

    h('section', { class: 'cartao' },
      h('h2', null, 'Presença nas últimas semanas'),
      h('p', { class: 'pequeno' }, h('span', { class: 'legenda legenda-membros' }), 'Participantes ', h('span', { class: 'legenda legenda-visitantes' }), 'Visitantes · "falta": semana sem relatório'),
      h('div', { class: 'colunas', role: 'img', 'aria-label': p.semanas.map((s) => `semana de ${dataBR(s.semana)}: ${s.situacao === 'enviado' ? `${s.presentes} presentes e ${s.visitantes} visitantes` : TEXTO[s.situacao]}`).join('; ') },
        p.semanas.map((s) => h('div', { class: `coluna coluna-${s.situacao}` },
          h('div', { class: 'coluna-barras coluna-empilhada' },
            h('span', { class: 'coluna-visitantes', style: `height: ${(100 * s.visitantes) / max}%` }),
            h('span', { class: 'coluna-membros', style: `height: ${(100 * s.presentes) / max}%` })),
          h('small', null, s.situacao === 'enviado' ? String(s.presentes + s.visitantes) : CURTO[s.situacao] || '–'),
          h('small', null, dataBR(s.semana).slice(0, 5))))),
      pendentes > 0 && h('p', { class: 'nota' }, `${pendentes} semana${pendentes > 1 ? 's' : ''} sem relatório. Envie pelo relatório semanal na página do grupo.`)),

    h('section', { class: 'cartao' },
      h('h2', null, 'Cuidado'),
      p.faltando.length
        ? h('div', null,
          h('p', null, `Faltaram ${p.limite_faltas} encontros seguidos ou mais:`),
          h('ul', { class: 'lista-simples' }, p.faltando.map((f) => h('li', null, h('strong', null, f.nome), ` · ${f.faltas} encontros`))))
        : h('p', null, `Ninguém faltou ${p.limite_faltas} encontros seguidos. 🙌`),
      h('p', null, p.sem_discipulador
        ? `${p.sem_discipulador} de ${p.participantes} participantes ainda não ${p.sem_discipulador === 1 ? 'tem' : 'têm'} discipulador.`
        : 'Todos os participantes têm discipulador.'),
      h('a', { class: 'botao-link', href: '#/discipulado' }, 'Abrir o Discipulado →')),

    h('section', { class: 'cartao' },
      h('h2', null, 'Multiplicação'),
      h('p', null, p.lideres_treinamento.length
        ? `Líderes em treinamento: ${p.lideres_treinamento.join(', ')}.`
        : 'Ainda não há líder em treinamento: é quem vai liderar o próximo grupo quando este multiplicar.'),
      h('p', null, p.grupo.status === 'multiplicando' ? 'O grupo está se preparando para multiplicar. 🌱'
        : p.multiplicou ? `Este grupo já multiplicou ${p.multiplicou} vez${p.multiplicou > 1 ? 'es' : ''}.` : 'Este grupo ainda não multiplicou.')),
    h('a', { class: 'botao botao-secundario botao-bloco', href: `#/gc/${p.grupo.id}` }, 'Voltar para o grupo'),
  );
}
