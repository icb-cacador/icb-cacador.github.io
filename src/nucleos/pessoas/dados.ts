import { hojeCacador } from '../base/dom';
// Núcleo Pessoas: acesso a dados e regras simples usadas pelas telas.
import { supabase } from '../base/supabase';
import { estado, type PessoaCompleta } from '../base/sessao';

export interface Bairro { id: string; nome: string; ordem: number; ativo: boolean }
export interface GrupoResumo { id: string; nome: string; perfil: string | null; pai_id: string | null; tipo: string }

export const PERFIS_GC: Record<string, string> = {
  homens: 'Homens', mulheres: 'Mulheres', jovens: 'Jovens', casais: 'Casais', diamante: 'Diamante', misto: 'Misto',
};
export const ESTADOS_CIVIS: [string, string][] = [
  ['solteiro', 'Solteiro(a)'], ['casado', 'Casado(a)'], ['uniao_estavel', 'União estável'],
  ['divorciado', 'Divorciado(a)'], ['viuvo', 'Viúvo(a)'],
];
export const TALENTOS_SUGERIDOS = [
  'Música', 'Canto', 'Som e mídia', 'Fotografia', 'Design', 'Redes sociais', 'Ensino', 'Crianças',
  'Cozinhar', 'Decoração', 'Recepção', 'Aconselhamento', 'Construção e reparos', 'Saúde',
  'Tecnologia', 'Administração', 'Transporte', 'Intercessão',
];

let cacheBairros: Bairro[] | null = null;
export async function carregarBairros(todos = false): Promise<Bairro[]> {
  if (!cacheBairros || todos) {
    const { data, error } = await supabase.from('bairros').select('id, nome, ordem, ativo').order('ordem').order('nome');
    if (error) throw error;
    cacheBairros = (data ?? []) as Bairro[];
  }
  return todos ? cacheBairros : cacheBairros.filter((b) => b.ativo);
}
export const limparCacheBairros = () => { cacheBairros = null; };

export async function carregarGCs(): Promise<GrupoResumo[]> {
  const { data, error } = await supabase.from('grupos')
    .select('id, nome, perfil, pai_id, tipo').eq('tipo', 'grupo_da_casa').eq('ativo', true).order('nome');
  if (error) throw error;
  return (data ?? []) as GrupoResumo[];
}

/** Nome do GC como a igreja fala: "Casais · Alex e Jadhe". */
export const nomeGC = (g: Pick<GrupoResumo, 'nome' | 'perfil'>) =>
  g.perfil ? `${PERFIS_GC[g.perfil] ?? g.perfil} · ${g.nome}` : g.nome;

/** Salva campos do próprio cadastro e atualiza o estado local (sem redesenhar a tela). */
export async function salvarEu(campos: Partial<PessoaCompleta>) {
  const eu = estado.pessoa!;
  const { error } = await supabase.from('pessoas').update(campos).eq('id', eu.id);
  if (error) throw error;
  Object.assign(eu, campos);
}

export async function registrarConsentimento(tipo: string, aceito: boolean, pessoaId?: string) {
  const eu = estado.pessoa!;
  const paraOutro = pessoaId && pessoaId !== eu.id;
  const { error } = await supabase.from('consentimentos').insert({
    pessoa_id: pessoaId ?? eu.id, tipo, aceito,
    versao: (estado.config.versao_termos as string) ?? null,
    meio: paraOutro ? 'responsavel' : 'app',
  });
  if (error) throw error;
}

/** Consentimentos vigentes (último de cada tipo). */
export async function consentimentosAtuais(pessoaId?: string): Promise<Record<string, boolean>> {
  const { data, error } = await supabase.from('consentimentos')
    .select('tipo, aceito, criado_em').eq('pessoa_id', pessoaId ?? estado.pessoa!.id).order('criado_em', { ascending: true });
  if (error) throw error;
  const r: Record<string, boolean> = {};
  for (const c of (data ?? []) as { tipo: string; aceito: boolean }[]) r[c.tipo] = c.aceito;
  return r;
}

/** Itens que contam para "Seu perfil está X% completo". */
export function itensDoPerfil(p: PessoaCompleta, temGC: boolean): { rotulo: string; ok: boolean; href: string }[] {
  return [
    { rotulo: 'Celular', ok: Boolean(p.celular), href: '#/perfil/dados' },
    { rotulo: 'Data de nascimento', ok: Boolean(p.nascimento), href: '#/perfil/dados' },
    { rotulo: 'Sexo', ok: Boolean(p.sexo), href: '#/perfil/dados' },
    { rotulo: 'Estado civil', ok: Boolean(p.estado_civil), href: '#/perfil/dados' },
    { rotulo: 'Endereço', ok: Boolean(p.endereco && p.bairro_id), href: '#/perfil/dados' },
    { rotulo: 'Batismo', ok: p.batizado !== null, href: '#/perfil/espiritual' },
    { rotulo: 'Grupo da Casa', ok: temGC, href: '#/perfil/espiritual' },
    { rotulo: 'Talentos ou profissão', ok: Boolean(p.profissao || p.talentos?.length), href: '#/perfil/talentos' },
  ];
}

/** Participa de um GC, ou cuida de GCs (liderança do GC ou supervisão de rede). */
export async function temGrupoDaCasa(): Promise<boolean> {
  const [{ data }, { data: funcoes }, gcs] = await Promise.all([
    supabase.from('grupo_membros').select('grupo_id').eq('pessoa_id', estado.pessoa!.id).eq('status', 'ativo').is('saiu_em', null),
    supabase.from('funcoes').select('funcao, grupo_id, inicio, fim').eq('pessoa_id', estado.pessoa!.id),
    carregarGCs(),
  ]);
  const ids = new Set(gcs.map((g) => g.id));
  const hoje = hojeCacador();
  const cuida = ((funcoes ?? []) as { funcao: string; grupo_id: string | null; inicio: string; fim: string | null }[])
    .some((f) => f.inicio <= hoje && (!f.fim || f.fim >= hoje) && f.grupo_id
      && (f.funcao === 'supervisor' || (['lider', 'colider', 'lider_treinamento', 'anfitriao'].includes(f.funcao) && ids.has(f.grupo_id))));
  return cuida || ((data ?? []) as { grupo_id: string }[]).some((m) => ids.has(m.grupo_id));
}

/** Idade em anos a partir de AAAA-MM-DD. */
export function idade(nascimento: string | null): number | null {
  if (!nascimento) return null;
  const [a, m, d] = nascimento.split('-').map(Number);
  const hoje = new Date();
  let i = hoje.getFullYear() - a;
  if (hoje.getMonth() + 1 < m || (hoje.getMonth() + 1 === m && hoje.getDate() < d)) i--;
  return i;
}

export const dataBR = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/** Máscara de celular: (49) 99999-9999 */
export function mascararCelular(v: string) {
  const n = v.replace(/\D/g, '').slice(0, 11);
  if (n.length <= 2) return n.length ? `(${n}` : '';
  if (n.length <= 6) return `(${n.slice(0, 2)}) ${n.slice(2)}`;
  if (n.length <= 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
}
export const celularValido = (v: string) => /^\d{10,11}$/.test(v.replace(/\D/g, ''));

export { erroNomeCompleto, formatarNome } from './nome';

/** Link do WhatsApp para um celular brasileiro. */
export const linkWhatsApp = (celular: string) => `https://wa.me/55${celular.replace(/\D/g, '')}`;

/** Busca o endereço pelo CEP (ViaCEP). */
export async function buscarCep(cep: string): Promise<{ logradouro: string; bairro: string; localidade: string; uf: string } | null> {
  const n = cep.replace(/\D/g, '');
  if (n.length !== 8) return null;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${n}/json/`);
    const j = await r.json();
    return j.erro ? null : j;
  } catch {
    return null;
  }
}

/** Baixa um JSON como arquivo. */
export function baixarJSON(nome: string, dados: unknown) {
  const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
