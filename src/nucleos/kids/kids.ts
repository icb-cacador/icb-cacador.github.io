// Kids: entrada dos pais (quando o check-in está ligado), sala do dia para a
// equipe (presença, alergias, chamar o responsável, saída com código),
// criança visitante, aniversariantes e configuração (salas e check-in).
import { avisar, h, icone, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { erroNomeCompleto, formatarNome, mascararCelular } from '../pessoas/dados';
import { dataAula, referencia, type Aula } from './aulas';

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const carregando = (alvo: HTMLElement) => { if (!alvo.childElementCount) trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…')); };
const falhou = (alvo: HTMLElement, e: unknown) => trocar(alvo, h('section', { class: 'cartao' }, h('h2', null, 'Kids'), h('p', null, mensagemDeErro(e))));
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
const dia = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
const anos = (n: number | null) => (n == null ? '' : n === 0 ? 'menos de 1 ano' : `${n} ano${n === 1 ? '' : 's'}`);

interface Culto { evento_id: string; titulo: string; inicio: string; fim: string; entrada_aberta: boolean; presentes: number; escalado: boolean }
interface Filho {
  id: string; nome: string; idade: number | null; sala: string | null;
  presenca: { codigo: string | null; entrada_em: string; saida_em: string | null; retirado_por: string | null } | null;
}
interface Sala { id: string; nome: string; idade_min: number; idade_max: number }
interface Inicio {
  checkin: boolean; equipe: boolean; lidera: boolean; cultos_hoje: Culto[]; culto_entrada: string | null;
  meus_filhos: Filho[]; aniversariantes: { nome: string; dia: number; faz: number }[]; salas: Sala[];
  frequencia: { titulo: string; inicio: string; total: number; salas: Record<string, number> | null }[] | null;
  outros_eventos: { evento_id: string; titulo: string; inicio: string; aberto: boolean }[] | null;
}

// =====================================================================
// #/kids
// =====================================================================
export async function telaKids(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Inicio;
  let semana: Aula | null = null;
  let aprendeu: Aula[] = [];
  try {
    [d, semana, aprendeu] = await Promise.all([rpc<Inicio>('kids_inicio'), rpc<Aula | null>('kids_aula_semana'), rpc<Aula[]>('kids_aprendeu')]);
  } catch (e) { return falhou(alvo, e); }
  const recarregar = () => telaKids(alvo);

  trocar(alvo,
    d.meus_filhos.length > 0 && cartaoFilhos(d, recarregar),
    aprendeu.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'O que aprenderam no Kids'),
      h('ul', { class: 'kids-aprendeu' }, aprendeu.map((a) => h('li', null,
        h('a', { href: `#/kids/aula/${a.id}` }, h('strong', null, a.titulo)),
        h('small', { class: 'pequeno' }, ` · ${dataAula(a.data)} · ${a.filhos?.join(' e ') ?? ''}`),
        a.referencia && h('div', { class: 'pequeno' }, referencia(a.referencia)),
        a.pergunta && h('p', { class: 'kids-pergunta' }, h('strong', null, 'Para conversar em casa: '), a.pergunta))))),
    d.equipe && h('section', { class: 'cartao' },
      h('h2', null, 'Aula da semana'),
      semana
        ? h('a', { href: `#/kids/aula/${semana.id}`, class: 'culto-louvor' },
          h('span', { class: 'culto-louvor-data' }, dataAula(semana.data)),
          h('span', { class: 'culto-louvor-texto' }, h('strong', null, semana.titulo), semana.referencia && h('small', null, semana.referencia)),
          icone('seta', 20))
        : h('p', { class: 'pequeno' }, d.lidera ? 'Nenhuma aula cadastrada para os próximos dias.' : 'A liderança ainda não cadastrou a próxima aula.'),
      h('a', { class: 'botao-link', href: '#/kids/aulas' }, d.lidera ? 'Cadastrar e ver as aulas' : 'Ver todas as aulas')),
    d.equipe && h('section', { class: 'cartao' },
      h('h2', null, 'Sala do Kids hoje'),
      d.cultos_hoje.length === 0
        ? h('p', { class: 'pequeno' }, 'Hoje não tem culto com Kids. A lista da sala aparece no dia do culto.')
        : h('ul', { class: 'cultos-louvor' }, d.cultos_hoje.map((c) => h('li', null,
          h('a', { href: `#/kids/culto/${c.evento_id}`, class: 'culto-louvor' },
            h('span', { class: 'culto-louvor-data' }, hora(c.inicio)),
            h('span', { class: 'culto-louvor-texto' },
              h('strong', null, c.titulo),
              h('small', null, c.presentes ? `${c.presentes} criança${c.presentes === 1 ? '' : 's'} na sala` : 'Ninguém na sala ainda'),
              c.escalado && h('small', { class: 'culto-louvor-eu' }, 'Você está escalado(a)')),
            icone('seta', 20)))))),
    d.aniversariantes.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, '🎂 Aniversariantes do Kids'),
      h('ul', { class: 'kids-aniversarios' }, d.aniversariantes.map((a) => h('li', null,
        h('strong', null, String(a.dia).padStart(2, '0')), ` ${a.nome}`, h('span', { class: 'pequeno' }, ` · faz ${a.faz}`))))),
    d.lidera && d.frequencia && d.frequencia.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Crianças por culto'),
      h('ul', { class: 'kids-frequencia' }, d.frequencia.map((f) => h('li', null,
        h('span', null, `${dia(f.inicio)} · ${f.titulo}`),
        h('strong', null, String(f.total)),
        d.salas.length > 1 && f.salas && h('small', { class: 'pequeno' },
          Object.entries(f.salas).map(([s, n]) => `${s}: ${n}`).join(' · ')))))),
    d.lidera && h('a', { class: 'botao botao-secundario botao-bloco', href: '#/kids/configurar' }, icone('config', 20), 'Configurar o Kids'),
    !d.equipe && d.meus_filhos.length === 0 && h('p', { class: 'cartao ajuda' }, 'Nada por aqui ainda.'),
  );
}

function cartaoFilhos(d: Inicio, recarregar: () => void) {
  const culto = d.cultos_hoje.find((c) => c.evento_id === d.culto_entrada);
  const marcar = new Map<string, HTMLInputElement>();
  const codigo = d.meus_filhos.find((f) => f.presenca && !f.presenca.saida_em && f.presenca.codigo)?.presenca?.codigo;
  const entrar = h('button', { class: 'botao botao-primario botao-bloco', type: 'button', onclick: async () => {
    const ids = [...marcar].filter(([, c]) => c.checked).map(([id]) => id);
    if (!ids.length) return avisar('Marque quem vai ficar no Kids.', 'erro');
    entrar.disabled = true;
    try {
      await rpc('kids_entrada', { p_evento: d.culto_entrada, p_criancas: ids });
      avisar('Entrada feita. Guarde o código para buscar.');
      recarregar();
    } catch (e) { entrar.disabled = false; avisar(mensagemDeErro(e), 'erro'); }
  } }, 'Fazer a entrada no Kids');

  const linha = (f: Filho) => {
    const p = f.presenca;
    const naSala = p && !p.saida_em;
    let estado: Node | string;
    if (naSala) estado = h('span', { class: 'selo selo-ok' }, `Na sala desde ${hora(p.entrada_em)}`);
    else if (p?.saida_em) estado = h('small', { class: 'pequeno' }, `Saiu às ${hora(p.saida_em)}${p.retirado_por ? ` com ${p.retirado_por}` : ''}`);
    else if (d.checkin && culto) {
      const c = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
      marcar.set(f.id, c);
      estado = c;
    } else estado = '';
    return h('li', { class: 'kids-filho' },
      h('label', { class: 'kids-filho-nome' },
        h('strong', null, f.nome),
        h('small', { class: 'pequeno' }, [anos(f.idade), f.sala].filter(Boolean).join(' · '))),
      estado);
  };

  const itens = d.meus_filhos.map(linha);
  let ajuda: string;
  if (!d.checkin) ajuda = 'A presença das crianças é marcada pela equipe na sala do Kids.';
  else if (!culto) ajuda = 'A entrada pelo app abre 1 hora antes do culto com Kids.';
  else ajuda = `${culto.titulo}, ${hora(culto.inicio)}.${marcar.size ? ' Marque quem vai ficar e faça a entrada.' : ''}`;

  return h('section', { class: 'cartao' },
    h('h2', null, d.meus_filhos.length === 1 ? 'Meu filho(a) no Kids' : 'Meus filhos no Kids'),
    codigo && h('div', { class: 'kids-codigo', role: 'status' },
      h('span', null, 'Código para buscar'),
      h('strong', null, codigo),
      h('small', null, 'Mostre este código à equipe do Kids na saída.')),
    h('ul', { class: 'kids-filhos' }, itens),
    h('p', { class: 'pequeno' }, ajuda),
    marcar.size > 0 && entrar,
    h('a', { class: 'botao-link', href: '#/perfil/familia' }, 'Saúde, alergias e quem pode buscar'));
}

// =====================================================================
// #/kids/culto/:id — a sala do dia
// =====================================================================
interface Presente {
  presenca_id: string; crianca_id: string; nome: string; idade: number | null; sala_id: string | null;
  com_codigo: boolean; origem: string; entrada_em: string; saida_em: string | null; retirado_por: string | null;
  sem_codigo: boolean; visitante: boolean;
  quem_retira: { nome: string; telefone: string | null; parentesco: string }[];
  saude: { alergias?: string; medicacoes?: string; restricoes?: string; condicoes?: string; emergencia?: string } | null;
}
interface SalaDia {
  evento: { id: string; titulo: string; inicio: string; fim: string }; hoje: boolean; checkin: boolean; ve_saude: boolean;
  lidera: boolean; salas: { id: string; nome: string }[]; presentes: Presente[]; criancas: { id: string; nome: string; idade: number | null }[];
}

type NovoCodigo = { codigo: string; nomes: string };
type Recarregar = (novo?: NovoCodigo) => void;

export async function telaSalaKids(alvo: HTMLElement, params: Record<string, string>, novo?: NovoCodigo): Promise<void> {
  carregando(alvo);
  let d: SalaDia;
  let aula: Aula | null = null;
  try { [d, aula] = await Promise.all([rpc<SalaDia>('kids_sala', { p_evento: params.id }), rpc<Aula | null>('kids_aula_semana')]); }
  catch (e) { return falhou(alvo, e); }
  const dataEvento = new Date(d.evento.inicio).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  if (aula && aula.data !== dataEvento) aula = null;
  const recarregar: Recarregar = (n) => { void telaSalaKids(alvo, params, n); };
  const naSala = d.presentes.filter((p) => !p.saida_em);
  const sairam = d.presentes.filter((p) => p.saida_em);

  const codigoNovo = novo && h('div', { class: 'kids-codigo', role: 'status' },
    h('span', null, `Código de ${novo.nomes}`), h('strong', null, novo.codigo),
    h('small', null, 'Anote para o responsável. Sem ele, só a liderança libera a saída.'),
    h('button', { class: 'botao botao-secundario', type: 'button', onclick: (e: Event) => (e.target as HTMLElement).parentElement!.remove() }, 'Pronto, anotei'));

  trocar(alvo,
    h('section', { class: 'cartao kids-topo' },
      h('div', null,
        h('h2', null, d.evento.titulo),
        h('p', { class: 'pequeno' }, `${dia(d.evento.inicio)}, ${hora(d.evento.inicio)} · ${naSala.length} na sala`)),
      h('span', { class: `selo ${d.checkin ? 'selo-ok' : 'selo-claro'}` }, d.checkin ? 'Check-in ligado' : 'Só presença'),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Atualizar a lista', title: 'Atualizar', onclick: () => recarregar() }, icone('relogio', 20))),
    codigoNovo,
    aula && h('a', { class: 'cartao kids-aula-dia', href: `#/kids/aula/${aula.id}` },
      h('span', { class: 'pequeno' }, 'Aula de hoje'), h('strong', null, aula.titulo), aula.referencia && h('small', null, aula.referencia)),
    d.hoje ? cartaoEntrada(d, recarregar) : h('p', { class: 'cartao ajuda' }, 'A entrada só é feita no dia do culto.'),
    !d.ve_saude && naSala.length > 0 && h('p', { class: 'pequeno' }, 'Alergias e medicações aparecem para quem está escalado neste culto e para a liderança do Kids.'),
    naSala.length === 0
      ? h('p', { class: 'cartao ajuda' }, 'Nenhuma criança na sala ainda.')
      : h('ul', { class: 'kids-presentes' }, naSala.map((p) => cartaoCrianca(d, p, recarregar))),
    sairam.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Já saíram'),
      h('ul', { class: 'kids-sairam' }, sairam.map((p) => h('li', null,
        h('strong', null, p.nome),
        h('small', { class: 'pequeno' }, ` · ${hora(p.saida_em!)}${p.retirado_por ? ` com ${p.retirado_por}` : ''}${p.sem_codigo ? ' (liberado sem código)' : ''}`))))),
  );
}

function cartaoEntrada(d: SalaDia, recarregar: Recarregar) {
  const busca = h('input', { type: 'search', placeholder: 'Buscar criança pelo nome', 'aria-label': 'Buscar criança' }) as HTMLInputElement;
  const escolhidas = new Set<string>();
  const lista = h('ul', { class: 'kids-busca' });
  const confirmar = h('button', { class: 'botao botao-primario botao-bloco', type: 'button', hidden: true, onclick: async () => {
    confirmar.disabled = true;
    try {
      const r = await rpc<{ codigo: string | null }>('kids_entrada', { p_evento: d.evento.id, p_criancas: [...escolhidas] });
      const nomes = d.criancas.filter((c) => escolhidas.has(c.id)).map((c) => c.nome.split(' ')[0]).join(' e ');
      if (!r.codigo) avisar('Presença marcada.');
      recarregar(r.codigo ? { codigo: r.codigo, nomes } : undefined);
    } catch (e) { confirmar.disabled = false; avisar(mensagemDeErro(e), 'erro'); }
  } });
  const atualizarBotao = () => {
    confirmar.hidden = escolhidas.size === 0;
    confirmar.textContent = d.checkin
      ? `Fazer a entrada (${escolhidas.size})`
      : `Marcar presença (${escolhidas.size})`;
  };
  const desenhar = () => {
    const t = busca.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const achadas = d.criancas.filter((c) => !t || c.nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t));
    trocar(lista, achadas.length === 0
      ? h('li', { class: 'pequeno' }, t ? 'Ninguém com esse nome. Se for visitante, cadastre abaixo.' : 'Todas as crianças cadastradas já estão na sala.')
      : achadas.slice(0, t ? 20 : 8).map((c) => h('li', null, h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', checked: escolhidas.has(c.id), onchange: (e: Event) => {
          if ((e.target as HTMLInputElement).checked) escolhidas.add(c.id); else escolhidas.delete(c.id);
          atualizarBotao();
        } }), c.nome, c.idade != null && h('small', { class: 'pequeno' }, ` · ${anos(c.idade)}`)))));
  };
  busca.addEventListener('input', desenhar);
  desenhar();
  atualizarBotao();

  return h('section', { class: 'cartao' },
    h('h2', null, d.checkin ? 'Entrada na sala' : 'Marcar presença'),
    d.checkin && h('p', { class: 'pequeno' }, 'Irmãos entram juntos e recebem o mesmo código.'),
    busca, lista, confirmar,
    formularioVisitante(d, recarregar));
}

function formularioVisitante(d: SalaDia, recarregar: Recarregar) {
  const campo = (rotulo: string, el: HTMLElement, ajuda?: string) =>
    h('label', { class: 'campo' }, rotulo, el, ajuda && h('small', { class: 'pequeno' }, ajuda));
  const nome = h('input', { type: 'text', required: true, autocomplete: 'off' }) as HTMLInputElement;
  const nasc = h('input', { type: 'date', required: true }) as HTMLInputElement;
  const resp = h('input', { type: 'text', required: true, autocomplete: 'off' }) as HTMLInputElement;
  const cel = h('input', { type: 'tel', required: true, inputmode: 'tel', placeholder: '(49) 99999-9999',
    oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } }) as HTMLInputElement;
  const parentesco = h('input', { type: 'text', value: 'Mãe', autocomplete: 'off' }) as HTMLInputElement;
  const alergias = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Deixe em branco se não tiver' }) as HTMLInputElement;
  const medic = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Deixe em branco se não tiver' }) as HTMLInputElement;
  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, d.checkin ? 'Cadastrar e fazer a entrada' : 'Cadastrar e marcar presença');
  const form: HTMLFormElement = h('form', { class: 'kids-visitante', hidden: true, onsubmit: async (e: Event) => {
    e.preventDefault();
    nome.value = formatarNome(nome.value);
    resp.value = formatarNome(resp.value);
    const erroNome = erroNomeCompleto(nome.value);
    if (erroNome) { nome.focus(); return avisar(`Criança: ${erroNome}`, 'erro'); }
    const erroResp = erroNomeCompleto(resp.value);
    if (erroResp) { resp.focus(); return avisar(`Responsável: ${erroResp}`, 'erro'); }
    salvar.disabled = true;
    try {
      const r = await rpc<{ codigo: string | null }>('kids_cadastrar_visitante', { p_evento: d.evento.id, d: {
        nome: nome.value, nascimento: nasc.value, responsavel_nome: resp.value, responsavel_celular: cel.value,
        parentesco: parentesco.value, alergias: alergias.value, medicacoes: medic.value } });
      if (!r.codigo) avisar('Criança cadastrada e presença marcada.');
      recarregar(r.codigo ? { codigo: r.codigo, nomes: nome.value.split(' ')[0] } : undefined);
    } catch (err) { salvar.disabled = false; avisar(mensagemDeErro(err), 'erro'); }
  } },
    h('h3', null, 'Criança visitante'),
    campo('Nome completo da criança', nome),
    campo('Data de nascimento', nasc),
    campo('Nome completo do responsável', resp),
    h('div', { class: 'grade-2' }, campo('Celular do responsável', cel), campo('Parentesco', parentesco)),
    campo('Alergias', alergias),
    campo('Medicações', medic),
    h('small', { class: 'pequeno' }, 'Peça ao responsável a autorização para guardar esses dados. Só a equipe do Kids e a liderança veem alergias e medicações.'),
    h('div', { class: 'linha-botoes' }, salvar,
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { form.hidden = true; abrir.hidden = false; } }, 'Cancelar')));
  const abrir = h('button', { class: 'botao botao-secundario botao-bloco', type: 'button', onclick: () => {
    form.hidden = false; abrir.hidden = true; nome.focus();
  } }, '+ Criança visitante');
  return h('div', { class: 'kids-visitante-bloco' }, abrir, form);
}

function cartaoCrianca(d: SalaDia, p: Presente, recarregar: Recarregar) {
  const s = p.saude;
  const alertas: [string, string][] = s ? ([
    ['Alergias', s.alergias], ['Medicações', s.medicacoes], ['Restrições alimentares', s.restricoes],
    ['Condições', s.condicoes], ['Emergência', s.emergencia]] as [string, string | undefined][])
    .filter((x): x is [string, string] => Boolean(x[1])) : [];
  const area = h('div', { class: 'kids-acao' });
  const li = h('li', { class: 'cartao kids-crianca' },
    h('div', { class: 'kids-crianca-topo' },
      h('div', null,
        h('strong', null, p.nome),
        h('small', { class: 'pequeno' }, [anos(p.idade), `entrou ${hora(p.entrada_em)}`, p.origem === 'responsavel' && 'pelos pais', p.visitante && 'visitante'].filter(Boolean).join(' · '))),
      d.salas.length > 1 && h('select', { 'aria-label': `Sala de ${p.nome}`, onchange: async (e: Event) => {
        try { await rpc('kids_trocar_sala', { p_presenca: p.presenca_id, p_sala: (e.target as HTMLSelectElement).value }); avisar('Sala trocada.'); }
        catch (err) { avisar(mensagemDeErro(err), 'erro'); }
      } }, d.salas.map((sl) => h('option', { value: sl.id, selected: sl.id === p.sala_id }, sl.nome)))),
    alertas.length > 0 && h('ul', { class: 'alertas-saude kids-saude' }, alertas.map(([r, t]) => h('li', null, h('strong', null, `${r}: `), t))),
    h('div', { class: 'linha-botoes kids-botoes' },
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: async (e: Event) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        try {
          const r = await rpc<{ avisados: number; telefones: { nome: string; telefone: string }[] }>('kids_chamar', { p_presenca: p.presenca_id });
          avisar(r.avisados ? `Responsáveis avisados no app (${r.avisados}).` : 'Os responsáveis não têm o app: ligue para eles.', r.avisados ? 'ok' : 'erro');
          trocar(area, telefones(p));
        } catch (err) { avisar(mensagemDeErro(err), 'erro'); }
        b.disabled = false;
      } }, icone('sino', 18), 'Chamar responsável'),
      p.com_codigo
        ? h('button', { class: 'botao botao-primario', type: 'button', onclick: () => trocar(area, formularioSaida(d, p, recarregar, () => trocar(area))) }, 'Saída')
        : h('button', { class: 'botao-link', type: 'button', onclick: async () => {
          if (!confirm(`Desmarcar a presença de ${p.nome}?`)) return;
          try { await rpc('kids_desmarcar', { p_presenca: p.presenca_id }); recarregar(); }
          catch (err) { avisar(mensagemDeErro(err), 'erro'); }
        } }, 'Desmarcar'),
      p.visitante && d.lidera && h('button', { class: 'botao-link', type: 'button', onclick: () => trocar(area, ligarFamilia(p, recarregar, () => trocar(area))) }, 'Ligar à família')),
    area);
  return li;
}

function telefones(p: Presente) {
  const com = p.quem_retira.filter((q) => q.telefone);
  if (!com.length) return h('p', { class: 'pequeno' }, 'Nenhum telefone cadastrado.');
  return h('ul', { class: 'kids-telefones' }, com.map((q) => h('li', null,
    h('a', { href: `tel:${(q.telefone ?? '').replace(/\D/g, '')}` }, `${q.nome} (${q.parentesco}) · ${q.telefone}`))));
}

function formularioSaida(d: SalaDia, p: Presente, recarregar: Recarregar, fechar: () => void) {
  const codigo = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', maxlength: 4, placeholder: 'Ex.: K7P2',
    class: 'kids-campo-codigo', 'aria-label': 'Código de saída',
    oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); } }) as HTMLInputElement;
  const quem = h('div', { class: 'pilulas', role: 'radiogroup', 'aria-label': 'Quem está buscando' },
    p.quem_retira.map((q, i) => h('label', { class: 'pilula' },
      h('input', { type: 'radio', name: `quem-${p.presenca_id}`, value: q.nome, checked: p.quem_retira.length === 1 && i === 0 }),
      `${q.nome} (${q.parentesco})`)));
  const motivo = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Por que liberar sem o código?' }) as HTMLInputElement;
  const semCodigo = h('div', { class: 'kids-sem-codigo', hidden: true },
    h('label', { class: 'campo' }, 'Motivo (fica registrado)', motivo));
  const liberar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Liberar saída');
  const form: HTMLFormElement = h('form', { class: 'kids-saida', onsubmit: async (e: Event) => {
    e.preventDefault();
    const escolhido = form.querySelector<HTMLInputElement>(`input[name="quem-${p.presenca_id}"]:checked`)?.value;
    if (!escolhido) return avisar('Escolha quem está buscando.', 'erro');
    if (semCodigo.hidden && codigo.value.length !== 4) return avisar('Digite o código de 4 letras e números.', 'erro');
    liberar.disabled = true;
    try {
      await rpc('kids_saida', { p_presenca: p.presenca_id, p_codigo: semCodigo.hidden ? codigo.value : '',
        p_retirado_por: escolhido, p_motivo: semCodigo.hidden ? null : motivo.value });
      avisar(`${p.nome.split(' ')[0]} saiu com ${escolhido}.`);
      recarregar();
    } catch (err) { liberar.disabled = false; avisar(mensagemDeErro(err), 'erro'); }
  } },
    h('p', { class: 'pequeno' }, 'Quem está buscando?'),
    p.quem_retira.length ? quem : h('p', { class: 'erro' }, 'Ninguém autorizado cadastrado. Fale com a liderança do Kids.'),
    h('label', { class: 'campo' }, 'Código que o responsável mostrou', codigo),
    semCodigo,
    h('div', { class: 'linha-botoes' }, liberar,
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: fechar }, 'Cancelar')),
    d.lidera && h('button', { class: 'botao-link', type: 'button', onclick: (e: Event) => {
      semCodigo.hidden = false; codigo.closest('label')!.hidden = true; (e.target as HTMLElement).remove(); motivo.focus();
    } }, 'Perdeu o código? Liberar sem código'));
  setTimeout(() => codigo.focus(), 0);
  return form;
}

function ligarFamilia(p: Presente, recarregar: Recarregar, fechar: () => void) {
  const busca = h('input', { type: 'search', placeholder: 'Nome do pai, mãe ou responsável', 'aria-label': 'Buscar responsável' }) as HTMLInputElement;
  const lista = h('ul', { class: 'kids-busca' });
  let espera: number | undefined;
  busca.addEventListener('input', () => {
    clearTimeout(espera);
    espera = window.setTimeout(async () => {
      try {
        const r = await rpc<{ id: string; nome: string }[]>('kids_adultos', { p_termo: busca.value });
        trocar(lista, r.length === 0 ? h('li', { class: 'pequeno' }, busca.value.trim().length < 2 ? '' : 'Ninguém encontrado com conta no app.')
          : r.map((a) => h('li', null, h('button', { class: 'botao-link', type: 'button', onclick: async () => {
            if (!confirm(`Colocar ${p.nome} na família de ${a.nome}? Os responsáveis dessa família passam a cuidar do cadastro.`)) return;
            try { await rpc('kids_vincular_familia', { p_crianca: p.crianca_id, p_responsavel: a.id }); avisar('Criança ligada à família.'); recarregar(); }
            catch (err) { avisar(mensagemDeErro(err), 'erro'); }
          } }, a.nome))));
      } catch (err) { avisar(mensagemDeErro(err), 'erro'); }
    }, 250);
  });
  setTimeout(() => busca.focus(), 0);
  return h('div', { class: 'kids-ligar' },
    h('p', { class: 'pequeno' }, 'Quando o responsável criar a conta no app, ligue a criança à família dele.'),
    busca, lista,
    h('button', { class: 'botao botao-secundario', type: 'button', onclick: fechar }, 'Cancelar'));
}

// =====================================================================
// #/kids/configurar — liderança do Kids, pastores e ADM
// =====================================================================
export async function telaConfigurarKids(alvo: HTMLElement): Promise<void> {
  carregando(alvo);
  let d: Inicio;
  let recepcao: { id: string; ativo: boolean } | null = null;
  try { [d, recepcao] = await Promise.all([rpc<Inicio>('kids_inicio'), rpc<{ id: string; ativo: boolean } | null>('kids_recepcao_escala')]); }
  catch (e) { return falhou(alvo, e); }
  if (!d.lidera) return trocar(alvo, h('p', { class: 'cartao ajuda' }, 'Só a liderança do Kids configura.'));

  const checkin = h('input', { type: 'checkbox', checked: d.checkin, onchange: async (e: Event) => {
    const i = e.target as HTMLInputElement;
    try { await rpc('kids_configurar', { p_checkin: i.checked }); avisar(i.checked ? 'Check-in ligado.' : 'Check-in desligado.'); }
    catch (err) { i.checked = !i.checked; avisar(mensagemDeErro(err), 'erro'); }
  } });

  type Linha = { id?: string; nome: HTMLInputElement; min: HTMLInputElement; max: HTMLInputElement; el: HTMLElement };
  const linhas: Linha[] = [];
  const corpo = h('div', { class: 'kids-salas' });
  const novaLinha = (s?: Sala) => {
    const nome = h('input', { type: 'text', value: s?.nome ?? '', required: true, 'aria-label': 'Nome da sala', placeholder: 'Nome da sala' }) as HTMLInputElement;
    const min = h('input', { type: 'number', min: 0, max: 17, value: String(s?.idade_min ?? 1), required: true, 'aria-label': 'Idade inicial' }) as HTMLInputElement;
    const max = h('input', { type: 'number', min: 0, max: 17, value: String(s?.idade_max ?? 12), required: true, 'aria-label': 'Idade final' }) as HTMLInputElement;
    const linha: Linha = { id: s?.id, nome, min, max, el: h('div') };
    linha.el = h('div', { class: 'kids-sala-linha' }, nome,
      h('span', { class: 'kids-idades' }, min, h('span', null, 'a'), max, h('span', null, 'anos')),
      h('button', { class: 'botao-icone', type: 'button', 'aria-label': 'Tirar esta sala', onclick: () => {
        if (linhas.length === 1) return avisar('Deixe pelo menos uma sala.', 'erro');
        linhas.splice(linhas.indexOf(linha), 1); linha.el.remove();
      } }, '×'));
    linhas.push(linha);
    corpo.append(linha.el);
  };
  d.salas.forEach(novaLinha);

  const salvar = h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar salas');
  const form: HTMLFormElement = h('form', { class: 'cartao', onsubmit: async (e: Event) => {
    e.preventDefault();
    salvar.disabled = true;
    try {
      await rpc('kids_salvar_salas', { p_salas: linhas.map((l) => ({ id: l.id ?? null, nome: l.nome.value.trim(), idade_min: Number(l.min.value), idade_max: Number(l.max.value) })) });
      avisar('Salas salvas.');
      void telaConfigurarKids(alvo);
    } catch (err) { avisar(mensagemDeErro(err), 'erro'); }
    salvar.disabled = false;
  } },
    h('h2', null, 'Salas e faixas de idade'),
    h('p', { class: 'pequeno' }, 'Cada criança vai sozinha para a sala da idade dela. A equipe pode trocar de sala no dia.'),
    corpo,
    h('div', { class: 'linha-botoes' }, salvar,
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => novaLinha() }, '+ Sala')));

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, 'Check-in com código'),
      h('label', { class: 'checkbox checkbox-destaque' }, checkin, 'Ligar o check-in'),
      h('p', { class: 'pequeno' }, 'Ligado: os pais fazem a entrada pelo app a partir de 1 hora antes do culto e recebem um código; a equipe também pode fazer a entrada na sala. A criança só sai com o código conferido.'),
      h('p', { class: 'pequeno' }, 'Desligado: a equipe só marca quem está na sala. Alergias, "Chamar responsável" e a contagem por culto funcionam do mesmo jeito.'),
      recepcao && h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', checked: recepcao.ativo, onchange: async (e: Event) => {
          const i = e.target as HTMLInputElement;
          try {
            await rpc('salvar_funcao_escala', { p_id: recepcao!.id, p_grupo: null, p_dados: { ativo: i.checked } });
            avisar(i.checked ? 'Recepção Kids entrou na escala.' : 'Recepção Kids saiu da escala.');
          } catch (err) { i.checked = !i.checked; avisar(mensagemDeErro(err), 'erro'); }
        } }),
        'Função "Recepção Kids" na escala (quem recebe as crianças e confere o código)')),
    h('a', { class: 'botao botao-secundario botao-bloco', href: '#/kids/aulas' }, 'Aulas do Kids e aviso aos pais'),
    form,
    d.outros_eventos && d.outros_eventos.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Kids em outros eventos'),
      h('p', { class: 'pequeno' }, 'Os cultos de domingo já têm Kids. Abra o Kids também em outro evento dos próximos 7 dias.'),
      h('ul', { class: 'kids-eventos' }, d.outros_eventos.map((ev) => h('li', null,
        h('label', { class: 'checkbox' },
          h('input', { type: 'checkbox', checked: ev.aberto, onchange: async (e: Event) => {
            const i = e.target as HTMLInputElement;
            try { await rpc('kids_abrir_evento', { p_evento: ev.evento_id, p_aberto: i.checked }); avisar(i.checked ? 'Kids aberto neste evento.' : 'Kids fechado neste evento.'); }
            catch (err) { i.checked = !i.checked; avisar(mensagemDeErro(err), 'erro'); }
          } }),
          `${dia(ev.inicio)}, ${hora(ev.inicio)} · ${ev.titulo}`))))),
  );
}
