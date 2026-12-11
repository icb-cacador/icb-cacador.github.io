import { hojeCacador } from './dom';
// Estado da sessão: usuário logado, sua "pessoa" e suas permissões.
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigurado } from './supabase';
import { marcar } from './diagnostico';
import { esquecerAparelho } from './push';

export type Papel = 'visitante' | 'membro' | 'lider' | 'pastor' | 'adm';

export const PAPEIS: { valor: Papel; nome: string; descricao: string }[] = [
  { valor: 'visitante', nome: 'Visitante', descricao: 'Primeiro acesso; conhecendo a igreja.' },
  { valor: 'membro', nome: 'Membro', descricao: 'Concluiu a etapa de Membresia.' },
  { valor: 'lider', nome: 'Líder', descricao: 'Lidera um Grupo da Casa ou ministério.' },
  { valor: 'pastor', nome: 'Pastor', descricao: 'Cuida de toda a família.' },
  { valor: 'adm', nome: 'ADM', descricao: 'Administra o app e as permissões.' },
];

export const nomePapel = (p: Papel) => PAPEIS.find((x) => x.valor === p)?.nome ?? p;
export const nivelPapel = (p: Papel) => PAPEIS.findIndex((x) => x.valor === p) + 1;

export interface Pessoa {
  id: string;
  nome: string;
  email: string | null;
  foto_url: string | null;
  papel: Papel;
}

/** Cadastro completo da pessoa logada (Fase 1A). */
export interface PessoaCompleta extends Pessoa {
  celular: string | null;
  nascimento: string | null;
  sexo: 'masculino' | 'feminino' | null;
  estado_civil: string | null;
  cep: string | null;
  endereco: string | null;
  numero: string | null;
  complemento: string | null;
  bairro_id: string | null;
  cidade: string | null;
  uf: string | null;
  como_conheceu: string | null;
  conversao_data: string | null;
  batizado: boolean | null;
  batismo_data: string | null;
  profissao: string | null;
  talentos: string[];
  privacidade: { telefone?: boolean; aniversario?: boolean; bairro?: boolean };
  crianca: boolean;
  cadastro_concluido_em: string | null;
  termos_versao: string | null;
  exclusao_solicitada_em: string | null;
}

interface Permissao {
  recurso: string;
  acao: string;
  papeis: Papel[];
  funcoes_permitidas: string[];
}

interface Estado {
  sessao: Session | null;
  pessoa: PessoaCompleta | null;
  /** Configurações gerais (chave → valor), lidas do banco. */
  config: Record<string, any>;
  permissoes: Permissao[];
  minhasFuncoes: string[];
  /** Serve no Ministério Raízes (ou tem a permissão de acompanhar visitantes)? */
  atendeRaizes: boolean;
  /** Lidera um Grupo da Casa (líder, colíder ou supervisor), é pastor ou ADM: vê o estudo dos GCs. */
  veEstudoGC: boolean;
  /** Pastor, ADM ou quem é do Raízes (liderança e Boas-vindas): vê e preenche os relatórios de culto. */
  veRelatoriosCulto: boolean;
  /** Aprova etapas do Trilho (pastores, liderança do Raízes, ADM). */
  aprovaTrilho: boolean;
  /** Equipe do Louvor, pastores e ADM: vê o banco de músicas. */
  veLouvor: boolean;
  veKids: boolean;
}

export const estado: Estado = { sessao: null, pessoa: null, config: {}, permissoes: [], minhasFuncoes: [], atendeRaizes: false, veEstudoGC: false, veRelatoriosCulto: false, aprovaTrilho: false, veLouvor: false, veKids: false };

const ouvintes = new Set<() => void>();
export const aoMudarSessao = (fn: () => void) => ouvintes.add(fn);
const avisarOuvintes = () => ouvintes.forEach((fn) => fn());

/** Pode fazer a ação? Mesma regra da função tem_permissao() do banco (o banco é quem decide de fato). */
export function pode(recurso: string, acao: string): boolean {
  const p = estado.pessoa;
  if (!p) return false;
  const regra = estado.permissoes.find((x) => x.recurso === recurso && x.acao === acao);
  if (!regra) return false;
  return regra.papeis.includes(p.papel) || regra.funcoes_permitidas.some((f) => estado.minhasFuncoes.includes(f));
}

async function carregarPessoa() {
  const uid = estado.sessao?.user.id;
  if (!uid) {
    estado.pessoa = null;
    estado.config = {};
    estado.permissoes = [];
    estado.minhasFuncoes = [];
    estado.atendeRaizes = false;
    estado.veEstudoGC = false;
    estado.veRelatoriosCulto = false;
    estado.aprovaTrilho = false;
    estado.veLouvor = false;
    estado.veKids = false;
    return;
  }
  // Logo após o primeiro login o gatilho do banco cria a pessoa; tenta algumas vezes.
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const { data } = await supabase
      .from('pessoas')
      .select('*')
      .eq('auth_user_id', uid)
      .maybeSingle();
    if (data) {
      estado.pessoa = data as PessoaCompleta;
      break;
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  const hoje = hojeCacador();
  const [perm, func, conf, raizes, estudo, cultos, trilho, louvor, kids] = await Promise.all([
    supabase.from('permissoes').select('recurso, acao, papeis, funcoes_permitidas'),
    estado.pessoa
      ? supabase.from('funcoes').select('funcao, inicio, fim').eq('pessoa_id', estado.pessoa.id)
      : Promise.resolve({ data: [] as { funcao: string; inicio: string; fim: string | null }[] }),
    supabase.from('configuracoes').select('chave, valor'),
    estado.pessoa ? supabase.rpc('atende_raizes') : Promise.resolve({ data: false }),
    estado.pessoa ? supabase.rpc('ve_material_gc') : Promise.resolve({ data: false }),
    estado.pessoa ? supabase.rpc('ve_relatorios_culto') : Promise.resolve({ data: false }),
    estado.pessoa ? supabase.rpc('pode_aprovar_trilho') : Promise.resolve({ data: false }),
    estado.pessoa ? supabase.rpc('ve_louvor') : Promise.resolve({ data: false }),
    estado.pessoa ? supabase.rpc('ve_kids') : Promise.resolve({ data: false }),
  ]);
  estado.atendeRaizes = raizes.data === true;
  estado.veEstudoGC = estudo.data === true;
  estado.veRelatoriosCulto = cultos.data === true;
  estado.aprovaTrilho = trilho.data === true;
  estado.veLouvor = louvor.data === true;
  estado.veKids = kids.data === true;
  estado.config = Object.fromEntries(((conf.data ?? []) as { chave: string; valor: unknown }[]).map((c) => [c.chave, c.valor]));
  estado.permissoes = (perm.data as Permissao[]) ?? [];
  estado.minhasFuncoes = ((func.data ?? []) as { funcao: string; inicio: string; fim: string | null }[])
    .filter((f) => f.inicio <= hoje && (!f.fim || f.fim >= hoje))
    .map((f) => f.funcao);
}

export async function iniciarSessao() {
  if (!supabaseConfigurado) return;
  const { data } = await supabase.auth.getSession();
  marcar('sessão lida');
  estado.sessao = data.session;
  await carregarPessoa();
  limparUrlDeRetorno();
  supabase.auth.onAuthStateChange(async (evento, sessao) => {
    const mudouUsuario = sessao?.user.id !== estado.sessao?.user.id;
    estado.sessao = sessao;
    if (mudouUsuario || evento === 'SIGNED_OUT') {
      await carregarPessoa();
      avisarOuvintes();
    }
  });
}

/** Recarrega os dados da pessoa (ex.: depois de editar o perfil). */
export async function recarregarPessoa() {
  await carregarPessoa();
  avisarOuvintes();
}

export async function entrarComGoogle() {
  const voltarPara = window.location.origin + import.meta.env.BASE_URL;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: voltarPara, queryParams: { prompt: 'select_account' } },
  });
  if (error) throw error;
}

export async function sair() {
  await esquecerAparelho();
  await supabase.auth.signOut();
  estado.sessao = null;
  await carregarPessoa();
  location.hash = '#/';
  avisarOuvintes();
}

/** Remove ?code=… da barra de endereço depois do login. */
function limparUrlDeRetorno() {
  const url = new URL(window.location.href);
  if (url.searchParams.has('code') || url.searchParams.has('error') || url.searchParams.has('de')) {
    url.searchParams.delete('de'); // origem da abertura (notificação), já registrada no diagnóstico
    url.searchParams.delete('code');
    url.searchParams.delete('error');
    url.searchParams.delete('error_description');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
}

/** O cadastro de primeiro acesso (ou o aceite de uma nova versão dos termos) está pendente? */
export function precisaBoasVindas(): boolean {
  const p = estado.pessoa;
  if (!p) return false;
  const versao = estado.config.versao_termos as string | undefined;
  return !p.cadastro_concluido_em || Boolean(versao && p.termos_versao !== versao);
}
