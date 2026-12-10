// Minha família: criar, convidar o cônjuge, filhos (sem login) e
// responsáveis autorizados a retirar cada criança.
import { avisar, h, hojeCacador, icone, mensagemDeErro, trocar } from '../base/dom';
import { estado } from '../base/sessao';
import { supabase } from '../base/supabase';
import { avatar } from './telas';
import {
  consentimentosAtuais, dataBR, erroNomeCompleto, formatarNome, idade, mascararCelular, registrarConsentimento,
} from './dados';
import { formularioSaude } from './perfil';

interface Membro {
  pessoa_id: string; nome: string; foto_url: string | null; papel: 'responsavel' | 'filho';
  status: 'ativo' | 'convidado'; nascimento: string | null; sexo: string | null; eu: boolean;
}
interface MinhaFamilia {
  familia: { id: string; nome: string } | null;
  membros: Membro[];
  convites: { familia_id: string; familia: string; convidado_por: string | null }[];
}

export async function carregarMinhaFamilia(): Promise<MinhaFamilia> {
  const { data, error } = await supabase.rpc('minha_familia');
  if (error) throw error;
  return data as MinhaFamilia;
}

async function rpc(nome: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw error;
  return data;
}

export async function telaFamilia(alvo: HTMLElement) {
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  let f: MinhaFamilia;
  try {
    f = await carregarMinhaFamilia();
  } catch (e) {
    return trocar(alvo, h('p', { class: 'erro' }, mensagemDeErro(e)));
  }
  const recarregar = () => telaFamilia(alvo);
  const acao = (fn: () => Promise<unknown>, ok?: string) => async (e?: Event) => {
    e?.preventDefault();
    try {
      await fn();
      if (ok) avisar(ok);
      await recarregar();
    } catch (err) {
      avisar(mensagemDeErro(err), 'erro');
    }
  };

  const convites = f.convites.map((c) => h('section', { class: 'cartao cartao-borda' },
    h('h2', null, 'Convite de família'),
    h('p', null, `${c.convidado_por ?? 'Alguém'} convidou você para fazer parte da `, h('strong', null, c.familia), ' como cônjuge.'),
    h('div', { class: 'linha linha-botoes' },
      h('button', { class: 'botao botao-primario', type: 'button',
        onclick: acao(() => rpc('responder_convite_familia', { p_familia: c.familia_id, p_aceitar: true }), 'Agora vocês são uma família no app!') }, 'Aceitar'),
      h('button', { class: 'botao botao-secundario', type: 'button',
        onclick: acao(() => rpc('responder_convite_familia', { p_familia: c.familia_id, p_aceitar: false }), 'Convite recusado.') }, 'Recusar'),
    ),
  ));

  if (!f.familia) {
    const nomeFamilia = h('input', { type: 'text', placeholder: `Família ${(estado.pessoa!.nome.split(' ').slice(-1)[0] ?? '')}`, required: true });
    return trocar(alvo,
      ...convites,
      h('section', { class: 'cartao' },
        h('h2', null, 'Cadastre a sua família'),
        h('p', null, 'Junte o seu cadastro ao do seu cônjuge e cadastre os seus filhos. Isso ajuda no check-in do Kids, nos eventos e no cuidado pastoral.'),
        h('form', { onsubmit: acao(() => rpc('criar_familia', { p_nome: nomeFamilia.value || nomeFamilia.placeholder }), 'Família criada!') },
          h('label', { class: 'campo' }, 'Nome da família', nomeFamilia),
          h('button', { class: 'botao botao-primario', type: 'submit' }, 'Criar minha família'),
        ),
      ),
    );
  }

  const familiaId = f.familia.id;
  const adultos = f.membros.filter((m) => m.papel === 'responsavel');
  const filhos = f.membros.filter((m) => m.papel === 'filho');
  const temConjuge = adultos.length >= 2;

  const formConjuge = buscaConjuge(async (pessoa) => {
    if (!confirm(`Convidar ${pessoa.nome} para a ${f.familia!.nome}? A pessoa precisa aceitar no app.`)) return;
    await acao(async () => {
      const nome = await rpc('convidar_para_familia', { p_familia: familiaId, p_pessoa: pessoa.id });
      avisar(`Convite enviado para ${nome}. Assim que aceitar, aparece aqui.`);
    })();
  });

  const nomeFilho = h('input', { type: 'text', required: true, autocomplete: 'off' });
  const nascFilho = h('input', { type: 'date', required: true, max: hojeCacador() });
  const sexoFilho = h('select', null, h('option', { value: '' }, '—'), h('option', { value: 'feminino' }, 'Feminino'), h('option', { value: 'masculino' }, 'Masculino'));
  const formFilho = h('form', { class: 'cartao form-filho', hidden: true, onsubmit: acao(() => rpc('adicionar_filho', {
    p_familia: familiaId, p_nome: formatarNome(nomeFilho.value), p_nascimento: nascFilho.value, p_sexo: sexoFilho.value,
  }), 'Filho(a) cadastrado(a)!') },
    h('h3', null, 'Novo filho(a)'),
    h('label', { class: 'campo' }, 'Nome completo', nomeFilho),
    h('div', { class: 'grade-2' }, h('label', { class: 'campo' }, 'Nascimento', nascFilho), h('label', { class: 'campo' }, 'Sexo', sexoFilho)),
    h('div', { class: 'linha linha-botoes' },
      h('button', { class: 'botao botao-primario', type: 'submit' }, 'Salvar'),
      h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { formFilho.hidden = true; } }, 'Cancelar')),
  );

  trocar(alvo,
    ...convites,
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' },
        h('h2', null, f.familia.nome),
        h('button', { class: 'botao-link', type: 'button', onclick: acao(async () => {
          const novo = prompt('Nome da família', f.familia!.nome);
          if (!novo?.trim()) return;
          const r = await supabase.from('familias').update({ nome: novo.trim() }).eq('id', familiaId);
          if (r.error) throw r.error;
        }) }, icone('lapis', 16), 'Renomear'),
      ),
      h('ul', { class: 'lista-familia' },
        adultos.map((m) => h('li', null, avatar(m, 44),
          h('span', null, h('strong', null, m.nome, m.eu && h('span', { class: 'pequeno' }, ' (você)')),
            h('small', null, m.status === 'convidado' ? 'Convite enviado — aguardando aceitar' : m.eu ? 'Responsável' : 'Cônjuge · Responsável'))))),
      !temConjuge && h('div', { class: 'convidar' },
        h('p', { class: 'pequeno' }, 'Convide o seu cônjuge: procure pelo nome (ou pelo e-mail). Ele(a) precisa já ter entrado no app uma vez.'),
        formConjuge),
    ),
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' },
        h('h2', null, 'Filhos'),
        h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => { formFilho.hidden = false; nomeFilho.focus(); } }, '+ Adicionar filho(a)'),
      ),
      filhos.length
        ? h('ul', { class: 'lista-familia' }, filhos.map((m) => h('li', null,
          h('a', { class: 'lista-familia-link', href: `#/perfil/filho/${m.pessoa_id}` },
            avatar(m, 44),
            h('span', null, h('strong', null, m.nome), h('small', null, `${idade(m.nascimento) ?? '?'} anos · ${dataBR(m.nascimento)}`)),
            icone('seta', 18)))))
        : h('p', { class: 'ajuda' }, 'Nenhum filho cadastrado. Filhos menores não precisam de login: você cuida do cadastro deles.'),
    ),
    formFilho,
    h('button', { class: 'botao-link perigo', type: 'button', onclick: acao(async () => {
      if (!confirm('Sair desta família no app?')) return;
      await rpc('sair_da_familia', { p_familia: familiaId });
    }, undefined) }, 'Sair desta família'),
  );
}

/** Procura quem já entrou no app (nome sem acento ou e-mail) para convidar como cônjuge. */
function buscaConjuge(aoEscolher: (p: { id: string; nome: string }) => void) {
  const resultados = h('ul', { class: 'lista-busca' });
  let timer = 0;
  const entrada = h('input', { type: 'search', placeholder: 'Nome ou e-mail do seu cônjuge', 'aria-label': 'Buscar cônjuge', autocomplete: 'off',
    oninput: () => {
      clearTimeout(timer);
      const t = entrada.value.trim();
      if (t.length < 3) return trocar(resultados, t ? h('li', { class: 'pequeno' }, 'Digite pelo menos 3 letras.') : null);
      timer = window.setTimeout(async () => {
        const { data, error } = await supabase.rpc('buscar_para_familia', { p_termo: t });
        if (error) return avisar(mensagemDeErro(error), 'erro');
        const lista = (data ?? []) as { id: string; nome: string; foto_url: string | null; em_familia: boolean }[];
        trocar(resultados, lista.length
          ? lista.map((x) => h('li', null, h('button', { type: 'button', class: 'busca-item', disabled: x.em_familia,
            onclick: () => { entrada.value = ''; trocar(resultados); aoEscolher(x); } },
            avatar(x, 32), h('strong', null, x.nome), x.em_familia && h('small', { class: 'pequeno' }, 'Já faz parte de uma família'))))
          : h('li', { class: 'pequeno' }, 'Ninguém encontrado. A pessoa precisa entrar no app uma vez com a conta Google dela.'));
      }, 300);
    } });
  return h('div', { class: 'seletor-pessoa' }, entrada, resultados);
}

// ---------------------------------------------------------------------
// Página do filho(a): dados, uso de imagem, saúde e quem pode buscar
// ---------------------------------------------------------------------
export async function telaFilho(alvo: HTMLElement, params: Record<string, string>) {
  const id = params.id;
  trocar(alvo, h('div', { class: 'carregando' }, 'Carregando…'));
  const { data, error } = await supabase.from('pessoas').select('id, nome, nascimento, sexo, crianca').eq('id', id).maybeSingle();
  if (error || !data || !data.crianca) {
    return trocar(alvo, h('p', { class: 'erro' }, 'Cadastro não encontrado.'));
  }
  const filho = data as { id: string; nome: string; nascimento: string; sexo: string | null };
  const status = h('span', { class: 'status-salvo', 'aria-live': 'polite' });
  const salvar = async (campos: Record<string, unknown>) => {
    status.textContent = 'Salvando…';
    const r = await supabase.from('pessoas').update(campos).eq('id', id);
    if (r.error) { status.textContent = ''; return avisar(mensagemDeErro(r.error), 'erro'); }
    status.textContent = 'Salvo ✓';
  };
  const consent = await consentimentosAtuais(id);
  const { data: resp } = await supabase.from('responsaveis_autorizados').select('*').eq('crianca_id', id).order('criado_em');
  const autorizados = (resp ?? []) as { id: string; nome: string; telefone: string | null; parentesco: string | null }[];
  const redesenhar = () => telaFilho(alvo, params);

  const nomeR = h('input', { type: 'text', required: true, placeholder: 'Nome' });
  const telR = h('input', { type: 'tel', placeholder: 'Celular', inputmode: 'tel',
    oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } });
  const parR = h('input', { type: 'text', placeholder: 'Parentesco (avó, tio…)' });

  const saude = await formularioSaude(id, filho.nome.split(' ')[0], redesenhar);
  trocar(alvo,
    h('section', { class: 'cartao' },
      h('div', { class: 'linha' }, h('h2', null, filho.nome), status),
      h('label', { class: 'campo' }, 'Nome completo', h('input', { type: 'text', value: filho.nome,
        onchange: (e: Event) => {
          const i = e.target as HTMLInputElement;
          i.value = formatarNome(i.value);
          const erro = erroNomeCompleto(i.value);
          if (erro) return avisar(erro, 'erro');
          void salvar({ nome: i.value });
        } })),
      h('div', { class: 'grade-2' },
        h('label', { class: 'campo' }, 'Nascimento', h('input', { type: 'date', value: filho.nascimento ?? '',
          onchange: (e: Event) => salvar({ nascimento: (e.target as HTMLInputElement).value || null }) })),
        h('label', { class: 'campo' }, 'Sexo', h('select', { onchange: (e: Event) => salvar({ sexo: (e.target as HTMLSelectElement).value || null }) },
          h('option', { value: '' }, '—'),
          h('option', { value: 'feminino', selected: filho.sexo === 'feminino' }, 'Feminino'),
          h('option', { value: 'masculino', selected: filho.sexo === 'masculino' }, 'Masculino'))),
      ),
      h('label', { class: 'interruptor' },
        h('span', null, h('strong', null, 'Autorizo o uso da imagem'), h('small', null, 'Fotos e vídeos de cultos e eventos (autorização dos pais)')),
        h('input', { type: 'checkbox', role: 'switch', checked: Boolean(consent.imagem), onchange: async (e: Event) => {
          try { await registrarConsentimento('imagem', (e.target as HTMLInputElement).checked, id); status.textContent = 'Salvo ✓'; }
          catch (err) { avisar(mensagemDeErro(err), 'erro'); }
        } })),
    ),
    saude,
    h('section', { class: 'cartao' },
      h('h2', null, 'Quem pode buscar'),
      h('p', { class: 'pequeno' }, 'Além dos pais, quem está autorizado a retirar a criança no Kids e em eventos.'),
      autorizados.length
        ? h('ul', { class: 'lista-simples' }, autorizados.map((a) => h('li', null,
          h('span', null, h('strong', null, a.nome), a.parentesco && ` · ${a.parentesco}`, a.telefone && h('small', { class: 'pequeno' }, ` ${a.telefone}`)),
          h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
            if (!confirm(`Remover ${a.nome} da lista?`)) return;
            const r = await supabase.from('responsaveis_autorizados').delete().eq('id', a.id);
            if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
            await redesenhar();
          } }, 'Remover'))))
        : h('p', { class: 'ajuda' }, 'Ninguém além dos pais.'),
      h('form', { class: 'form-autorizado', onsubmit: async (e: Event) => {
        e.preventDefault();
        const r = await supabase.from('responsaveis_autorizados').insert({ crianca_id: id, nome: nomeR.value.trim(), telefone: telR.value || null, parentesco: parR.value.trim() || null });
        if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
        avisar('Pessoa autorizada.');
        await redesenhar();
      } }, nomeR, telR, parR, h('button', { class: 'botao botao-secundario', type: 'submit' }, 'Adicionar')),
    ),
    h('button', { class: 'botao-link perigo', type: 'button', onclick: async () => {
      if (!confirm(`Remover ${filho.nome} da família? O cadastro será desativado.`)) return;
      const r = await supabase.rpc('remover_filho', { p_filho: id });
      if (r.error) return avisar(mensagemDeErro(r.error), 'erro');
      location.hash = '#/perfil/familia';
    } }, 'Remover da família'),
  );
}
