// Gestão dos lembretes de cultura (ADM): ligar/pausar, público, aniversário da igreja e datas especiais.
import { avisar, h, hojeCacador, icone, mensagemDeErro, trocar } from '../base/dom';
import { supabase } from '../base/supabase';
import { dataBR } from '../pessoas/dados';

interface DataEspecial { data: string; titulo: string }
interface Config { ativo: boolean; publico: 'todos' | 'membros' | 'lideranca'; aniversario_igreja: string | null; datas: DataEspecial[] }
interface Tela {
  config: Config;
  proximo_valor: { data: string; id: string; titulo: string } | null;
  proxima_frase: { data: string; id: string; titulo: string } | null;
  enviados: { titulo: string; quando: string; status: string; enviados: number }[];
}

const PUBLICOS: [Config['publico'], string][] = [
  ['todos', 'Igreja toda'], ['membros', 'Membros e liderança'], ['lideranca', 'Só a liderança'],
];
const STATUS: Record<string, string> = { agendada: 'Agendado', enviando: 'Enviando', enviada: 'Enviado', cancelada: 'Cancelado' };

export async function telaLembretesCultura(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando', role: 'status' }, 'Carregando…'));
  let t: Tela;
  try {
    const { data, error } = await supabase.rpc('lembretes_cultura');
    if (error) throw error;
    t = data as Tela;
  } catch (e) {
    trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
    return;
  }

  const ativo = h('input', { type: 'checkbox', role: 'switch', checked: t.config.ativo }) as HTMLInputElement;
  const publico = h('select', { 'aria-label': 'Para quem enviar' },
    PUBLICOS.map(([v, r]) => h('option', { value: v, selected: t.config.publico === v }, r))) as HTMLSelectElement;
  const fundacao = h('input', { type: 'date', value: t.config.aniversario_igreja ?? '',
    max: hojeCacador() }) as HTMLInputElement;

  const lista = h('div', { class: 'datas-especiais' });
  const linhaData = (d: DataEspecial = { data: '', titulo: '' }) => {
    const linha = h('div', { class: 'data-especial' },
      h('input', { type: 'date', value: d.data, 'aria-label': 'Data', required: true }),
      h('input', { type: 'text', value: d.titulo, maxlength: 80, placeholder: 'Título (ex.: Início da campanha)', 'aria-label': 'Título' }),
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Remover data', onclick: () => linha.remove() }, '×'),
    );
    lista.append(linha);
  };
  t.config.datas.forEach(linhaData);

  const salvar = async (ev: Event) => {
    const botao = ev.currentTarget as HTMLButtonElement;
    const datas = [...lista.querySelectorAll('.data-especial')].map((l) => {
      const [data, titulo] = l.querySelectorAll('input');
      return { data: data.value, titulo: titulo.value };
    }).filter((d) => d.data || d.titulo.trim());
    botao.disabled = true;
    try {
      const { error } = await supabase.rpc('salvar_lembretes_cultura', { p_config: {
        ativo: ativo.checked, publico: publico.value, aniversario_igreja: fundacao.value || null, datas,
      } });
      if (error) throw error;
      avisar('Lembretes salvos');
      await telaLembretesCultura(alvo);
    } catch (e) {
      botao.disabled = false;
      avisar(mensagemDeErro(e), 'erro');
    }
  };

  const proximo = (rotulo: string, p: Tela['proximo_valor']) => p && h('li', null,
    h('span', null, h('strong', null, `${rotulo} · ${dataBR(p.data)}, 7h`), h('small', null, p.titulo)),
    h('a', { href: `#/cultura/card/${p.id}`, class: 'link-compartilhar' }, icone('olho', 18), 'Ver card'));

  trocar(alvo,
    h('section', { class: 'cartao' },
      h('h2', null, 'Envio'),
      h('p', { class: 'ajuda' }, 'Toda segunda às 7h vai o Valor da semana e toda quinta às 7h, uma característica da nossa cultura, no mesmo rodízio do Início. Cada pessoa não pode desligar esses lembretes: só você pausa ou muda o público aqui.'),
      h('label', { class: 'interruptor' },
        h('span', null, h('strong', null, 'Enviar lembretes de cultura'), h('small', null, 'Desligado, nada é enviado para ninguém')),
        ativo),
      h('label', { class: 'campo' }, h('span', null, 'Para quem enviar'), publico),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Próximos lembretes'),
      h('ul', { class: 'lista-simples lista-lembretes' },
        proximo('Segunda', t.proximo_valor), proximo('Quinta', t.proxima_frase)),
    ),
    h('section', { class: 'cartao' },
      h('h2', null, 'Visão e missão em datas especiais'),
      h('p', { class: 'ajuda' }, 'Nessas datas, às 8h, todos recebem a visão e a missão da igreja, com o card para compartilhar.'),
      h('label', { class: 'campo' }, h('span', null, 'Data de fundação da igreja'), fundacao,
        h('small', null, 'No aniversário: "A ICB Caçador faz N anos hoje!"')),
      h('p', { class: 'rotulo' }, 'Outras datas'),
      lista,
      h('button', { type: 'button', class: 'botao botao-secundario', onclick: () => linhaData() }, '+ Adicionar data'),
    ),
    h('button', { type: 'button', class: 'botao botao-primario botao-bloco', onclick: salvar }, 'Salvar'),
    t.enviados.length > 0 && h('section', { class: 'cartao' },
      h('h2', null, 'Últimos lembretes'),
      h('ul', { class: 'lista-simples lista-lembretes' }, t.enviados.map((n) => h('li', null,
        h('span', null, h('strong', null, n.titulo),
          h('small', null, `${dataBR(n.quando.slice(0, 10))} · ${STATUS[n.status] ?? n.status}${n.status === 'enviada' ? ` para ${n.enviados} aparelho(s)` : ''}`)))))),
  );
}
