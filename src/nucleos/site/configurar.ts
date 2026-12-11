// Textos e contatos do site público (icbcacador.com.br), editados pelo ADM em "Cadastro e privacidade".
// Ficam na configuração pública 'site'; o site lê pela função site_publico().
import { avisar, h } from '../base/dom';
import { estado } from '../base/sessao';

interface Projeto { titulo: string; texto: string; link?: string }
interface ConfigSite {
  endereco: string; mapa: string; email: string; whatsapp: string; instagram: string; facebook: string; youtube: string;
  historia: string; projetos: Projeto[];
}

export function cartaoSite(podeEditar: boolean, salvarConfig: (chave: string, valor: unknown) => Promise<void>) {
  const c: ConfigSite = { endereco: '', mapa: '', email: '', whatsapp: '', instagram: '', facebook: '', youtube: '', historia: '', projetos: [],
    ...((estado.config.site as Partial<ConfigSite> | undefined) ?? {}) };
  const campo = (rotulo: string, el: HTMLElement, ajuda?: string) =>
    h('label', { class: 'campo' }, rotulo, el, ajuda && h('small', { class: 'ajuda' }, ajuda));
  const texto = (v: string, max: number, extra: Record<string, unknown> = {}) =>
    h('input', { type: 'text', value: v, maxlength: max, disabled: !podeEditar, ...extra }) as HTMLInputElement;

  const endereco = texto(c.endereco, 160);
  const mapa = texto(c.mapa, 400, { type: 'url', placeholder: 'https://…' });
  const email = texto(c.email, 120, { type: 'email' });
  const whatsapp = texto(c.whatsapp, 20, { type: 'tel', placeholder: '(49) 99999-9999' });
  const instagram = texto(c.instagram, 60, { placeholder: '@icbcacador' });
  const facebook = texto(c.facebook, 80, { placeholder: 'icbcacador' });
  const youtube = texto(c.youtube, 200, { type: 'url', placeholder: 'https://youtube.com/@…' });
  const historia = h('textarea', { rows: 6, maxlength: 4000, disabled: !podeEditar,
    placeholder: 'Como a igreja começou, marcos importantes… (linha em branco separa os parágrafos)' }, c.historia) as HTMLTextAreaElement;

  // Projetos sociais
  const lista = h('div', { class: 'site-projetos' });
  const linhas: { t: HTMLInputElement; x: HTMLTextAreaElement; l: HTMLInputElement; el: HTMLElement }[] = [];
  const novoProjeto = (p?: Projeto) => {
    if (linhas.length >= 8) return avisar('Até 8 projetos.', 'erro');
    const t = texto(p?.titulo ?? '', 80, { placeholder: 'Nome do projeto', 'aria-label': 'Nome do projeto' });
    const x = h('textarea', { rows: 3, maxlength: 800, disabled: !podeEditar, placeholder: 'O que o projeto faz', 'aria-label': 'Descrição do projeto' }, p?.texto ?? '') as HTMLTextAreaElement;
    const l = texto(p?.link ?? '', 300, { type: 'url', placeholder: 'Link (opcional)', 'aria-label': 'Link do projeto' });
    const linha = { t, x, l, el: h('div') };
    linha.el = h('div', { class: 'site-projeto' }, t, x, l,
      podeEditar && h('button', { class: 'botao-link perigo', type: 'button', onclick: () => { linhas.splice(linhas.indexOf(linha), 1); linha.el.remove(); } }, 'Tirar este projeto'));
    linhas.push(linha);
    lista.append(linha.el);
  };
  c.projetos.forEach(novoProjeto);

  const salvar = () => {
    for (const [nome, el] of [['link do mapa', mapa], ['YouTube', youtube], ...linhas.map((p) => ['link do projeto', p.l] as const)] as const) {
      if (el.value.trim() && !/^https:\/\//.test(el.value.trim())) return avisar(`O ${nome} precisa começar com https://`, 'erro');
    }
    void salvarConfig('site', {
      endereco: endereco.value.trim(), mapa: mapa.value.trim(), email: email.value.trim(), whatsapp: whatsapp.value.trim(),
      instagram: instagram.value.trim().replace(/^@/, ''),
      facebook: facebook.value.trim().replace(/^https?:\/\/(www\.)?facebook\.com\//, '').replace(/^[@/]/, '').replace(/\/$/, ''), youtube: youtube.value.trim(), historia: historia.value.trim(),
      projetos: linhas.filter((p) => p.t.value.trim()).map((p) => ({ titulo: p.t.value.trim(), texto: p.x.value.trim(), ...(p.l.value.trim() ? { link: p.l.value.trim() } : {}) })),
    });
  };

  return h('section', { class: 'cartao' },
    h('h2', null, 'Site público'),
    h('p', { class: 'pequeno' }, 'Textos e contatos de icbcacador.com.br. Visão, missão, propósitos e valores vêm de Nossa Cultura; os horários, dos cultos fixos da Agenda. O site mostra as mudanças na hora.'),
    campo('Endereço', endereco),
    campo('Link do mapa', mapa, 'Do Google Maps: abra o endereço, toque em Compartilhar e copie o link.'),
    campo('E-mail', email),
    campo('WhatsApp', whatsapp, 'Deixe vazio para não mostrar.'),
    campo('Instagram', instagram, 'Só o nome do perfil. Deixe vazio para não mostrar.'),
    campo('Facebook', facebook, 'Só o nome da página (facebook.com/…). Deixe vazio para não mostrar.'),
    campo('YouTube', youtube, 'Deixe vazio para não mostrar.'),
    campo('Nossa história', historia, 'Aparece em Quem somos. Vazio: a seção não aparece.'),
    h('div', { class: 'campo' }, 'Projetos sociais', lista,
      podeEditar && h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => novoProjeto() }, '+ Projeto')),
    podeEditar && h('button', { class: 'botao botao-primario', type: 'button', onclick: salvar }, 'Salvar o site'),
    h('a', { class: 'botao-link', href: 'https://icbcacador.com.br/', target: '_blank', rel: 'noopener' }, 'Ver o site →'));
}
