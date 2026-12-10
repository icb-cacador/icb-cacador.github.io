// Assistente de primeiro acesso: 3 passos curtos antes de entrar no app.
// 1) Termos e privacidade (+ uso de imagem e e-mail, opcionais)
// 2) Dados básicos  3) Grupo da Casa
// Se só mudou a versão dos termos, mostra apenas o passo 1.
import app from '../../config/app.json';
import { avisar, h, hojeCacador, mensagemDeErro, publico, trocar } from '../base/dom';
import { estado, recarregarPessoa } from '../base/sessao';
import { supabase } from '../base/supabase';
import {
  carregarBairros, carregarGCs, celularValido, erroNomeCompleto, formatarNome, mascararCelular, nomeGC,
  registrarConsentimento, salvarEu,
} from './dados';

export async function telaBoasVindas(alvo: HTMLElement) {
  const eu = estado.pessoa!;
  const soTermos = Boolean(eu.cadastro_concluido_em);
  const total = soTermos ? 1 : 3;
  let passo = 1;

  const moldura = (titulo: string, ajuda: string, ...corpo: (Node | false | null)[]) => {
    trocar(alvo,
      h('section', { class: 'assistente' },
        h('div', { class: 'assistente-topo' },
          h('img', { src: publico('simbolo.png'), alt: '', width: 40, height: 33 }),
          total > 1 && h('ol', { class: 'assistente-passos', 'aria-label': `Passo ${passo} de ${total}` },
            Array.from({ length: total }, (_, i) =>
              h('li', { class: i + 1 < passo ? 'feito' : i + 1 === passo ? 'atual' : '' }))),
          total > 1 && h('p', { class: 'rotulo' }, `Passo ${passo} de ${total}`),
        ),
        h('h1', null, titulo),
        h('p', { class: 'ajuda' }, ajuda),
        ...corpo,
      ),
    );
    window.scrollTo(0, 0);
    alvo.querySelector<HTMLElement>('h1')?.setAttribute('tabindex', '-1');
    alvo.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  };

  // ---------------- Passo 1: termos ----------------
  const passoTermos = () => {
    const termos = h('input', { type: 'checkbox', required: true });
    const imagem = h('input', { type: 'checkbox' });
    const email = h('input', { type: 'checkbox' });
    const continuar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Continuar');
    const form = h('form', { class: 'cartao', onsubmit: async (e: Event) => {
      e.preventDefault();
      if (!termos.checked) return avisar('Para usar o app, é preciso aceitar os termos e a política de privacidade.', 'erro');
      continuar.disabled = true;
      try {
        for (const t of ['termos', 'privacidade']) await registrarConsentimento(t, true);
        if (!soTermos) {
          await registrarConsentimento('imagem', imagem.checked);
          await registrarConsentimento('email', email.checked);
        }
        await salvarEu({ termos_versao: (estado.config.versao_termos as string) ?? null });
        if (soTermos) return concluir();
        passo = 2;
        await passoDados();
      } catch (err) {
        continuar.disabled = false;
        avisar(mensagemDeErro(err), 'erro');
      }
    } },
      h('label', { class: 'checkbox checkbox-destaque' }, termos,
        h('span', null, 'Li e aceito os ', h('a', { href: publico('termos.html'), target: '_blank' }, 'Termos de Uso'),
          ' e a ', h('a', { href: publico('privacidade.html'), target: '_blank' }, 'Política de Privacidade'), '.')),
      !soTermos && h('p', { class: 'rotulo assistente-opcional' }, 'Opcional — você pode mudar depois'),
      !soTermos && h('label', { class: 'checkbox' }, imagem,
        h('span', null, 'Autorizo o uso da minha imagem em fotos e vídeos de cultos e eventos da igreja.')),
      !soTermos && h('label', { class: 'checkbox' }, email,
        h('span', null, 'Quero receber comunicados da igreja por e-mail.')),
      continuar,
    );
    moldura(
      soTermos ? 'Atualizamos nossos termos' : `Bem-vindo(a) à ${app.nome}!`,
      soTermos
        ? 'Os Termos de Uso e a Política de Privacidade mudaram. Leia e aceite para continuar.'
        : 'Que alegria ter você aqui. Antes de começar, são só três passos rápidos.',
      form,
    );
  };

  // ---------------- Passo 2: dados básicos ----------------
  const passoDados = async () => {
    const bairros = await carregarBairros();
    const opcoesConheceu = (estado.config.como_conheceu as string[] | undefined) ?? ['Amigo ou família', 'Instagram', 'Passei em frente', 'Evento da igreja', 'Outro'];
    const nome = h('input', { type: 'text', value: formatarNome(eu.nome), autocomplete: 'name', required: true,
      onblur: () => { nome.value = formatarNome(nome.value); } });
    const celular = h('input', { type: 'tel', value: mascararCelular(eu.celular ?? ''), autocomplete: 'tel', inputmode: 'tel', placeholder: '(49) 99999-9999', required: true,
      oninput: (e: Event) => { const i = e.target as HTMLInputElement; i.value = mascararCelular(i.value); } });
    const nascimento = h('input', { type: 'date', value: eu.nascimento ?? '', max: hojeCacador(), required: true });
    const sexo = (v: string, r: string) => h('label', { class: 'pilula' },
      h('input', { type: 'radio', name: 'sexo', value: v, checked: eu.sexo === v, required: true }), r);
    const bairro = h('select', { required: true },
      h('option', { value: '' }, 'Escolha o bairro'),
      bairros.map((b) => h('option', { value: b.id, selected: b.id === eu.bairro_id }, b.nome)));
    const conheceu = h('div', { class: 'pilulas', role: 'radiogroup', 'aria-label': 'Como conheceu a igreja' },
      opcoesConheceu.map((o) => h('label', { class: 'pilula' },
        h('input', { type: 'radio', name: 'conheceu', value: o, checked: eu.como_conheceu === o, required: true }), o)));
    const continuar = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Continuar');
    const form: HTMLFormElement = h('form', { class: 'cartao', onsubmit: async (e: Event) => {
      e.preventDefault();
      nome.value = formatarNome(nome.value);
      const erroNome = erroNomeCompleto(nome.value);
      if (erroNome) { nome.focus(); nome.scrollIntoView({ block: 'center' }); return avisar(erroNome, 'erro'); }
      if (!celularValido(celular.value)) return avisar('Confira o número do celular, com DDD.', 'erro');
      const fd = new FormData(form);
      continuar.disabled = true;
      try {
        await salvarEu({
          nome: nome.value.trim(),
          celular: celular.value,
          nascimento: nascimento.value,
          sexo: fd.get('sexo') as 'masculino' | 'feminino',
          bairro_id: bairro.value,
          como_conheceu: String(fd.get('conheceu')),
        });
        passo = 3;
        await passoGC();
      } catch (err) {
        continuar.disabled = false;
        avisar(mensagemDeErro(err), 'erro');
      }
    } },
      h('label', { class: 'campo' }, 'Nome completo', nome,
        h('small', { class: 'pequeno' }, 'Confira se está completo, com sobrenome e sem abreviar. É assim que seu nome aparece nas escalas, nos Grupos da Casa e nos certificados.')),
      h('div', { class: 'grade-2' },
        h('label', { class: 'campo' }, 'Celular (WhatsApp)', celular),
        h('label', { class: 'campo' }, 'Data de nascimento', nascimento),
      ),
      h('fieldset', { class: 'campo' }, h('legend', null, 'Sexo'),
        h('div', { class: 'pilulas' }, sexo('feminino', 'Feminino'), sexo('masculino', 'Masculino'))),
      h('label', { class: 'campo' }, 'Bairro onde mora', bairro),
      h('fieldset', { class: 'campo' }, h('legend', null, 'Como você conheceu a igreja?'), conheceu),
      continuar,
    );
    moldura('Conte um pouco sobre você', 'Usamos esses dados só para cuidar de você e organizar a igreja. Você controla o que os outros veem.', form);
  };

  // ---------------- Passo 3: Grupo da Casa ----------------
  const passoGC = async () => {
    const gcs = await carregarGCs();
    const escolha = (valor: string, titulo: string, sub?: string) => h('label', { class: 'escolha' },
      h('input', { type: 'radio', name: 'gc', value: valor, required: true }),
      h('span', null, h('strong', null, titulo), sub && h('small', null, sub)));
    const concluirBtn = h('button', { class: 'botao botao-primario botao-bloco', type: 'submit' }, 'Concluir');
    const form: HTMLFormElement = h('form', { class: 'cartao', onsubmit: async (e: Event) => {
      e.preventDefault();
      const v = String(new FormData(form).get('gc') ?? '');
      concluirBtn.disabled = true;
      try {
        if (v && v !== 'nao') {
          const { error } = await supabase.rpc('pedir_entrada_grupo', { p_grupo: v });
          if (error) throw error;
        }
        await concluir(v && v !== 'nao' ? 'Pedido enviado! O líder do grupo vai confirmar a sua participação.' : undefined);
      } catch (err) {
        concluirBtn.disabled = false;
        avisar(mensagemDeErro(err), 'erro');
      }
    } },
      h('fieldset', { class: 'escolhas' },
        h('legend', { class: 'rotulo' }, 'Já participo do grupo'),
        gcs.map((g) => escolha(g.id, nomeGC(g))),
      ),
      h('fieldset', { class: 'escolhas' },
        h('legend', { class: 'rotulo' }, 'Ainda não participo'),
        escolha('nao', 'Ainda não participo de um Grupo da Casa', 'Tudo bem! Você pode procurar um grupo depois, pelo app.'),
      ),
      concluirBtn,
    );
    moldura('Você já participa de um Grupo da Casa?',
      'Os Grupos da Casa são encontros semanais nas casas, para cuidar, crescer e fazer amigos.', form);
  };

  const concluir = async (mensagem?: string) => {
    try {
      if (!eu.cadastro_concluido_em) await salvarEu({ cadastro_concluido_em: new Date().toISOString() });
      location.hash = '#/';
      await recarregarPessoa();
      avisar(mensagem ?? 'Tudo pronto! Seja bem-vindo(a).');
    } catch (err) {
      avisar(mensagemDeErro(err), 'erro');
    }
  };

  // Retoma de onde parou (se já aceitou os termos atuais, pula o passo 1)
  if (!soTermos && eu.termos_versao && eu.termos_versao === estado.config.versao_termos) {
    passo = 2;
    await passoDados();
  } else {
    passoTermos();
  }
}
