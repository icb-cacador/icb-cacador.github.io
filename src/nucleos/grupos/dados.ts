// Núcleo Grupos: Grupos da Casa e Ministérios (acesso a dados e rótulos).
import { supabase } from '../base/supabase';
import { PERFIS_GC } from '../pessoas/dados';

export type TipoGrupo = 'grupo_da_casa' | 'ministerio';
export type StatusGrupo = 'aberto' | 'multiplicando' | 'pausado';

export interface GrupoLista {
  id: string; tipo: TipoGrupo; nome: string; perfil: string | null; status: StatusGrupo;
  dia_semana: number | null; horario: string | null; descricao: string | null; bairro: string | null;
  rede: string | null; pai_id: string | null; atuacoes: string[];
  lideres: { nome: string; funcao: string }[];
  participantes: number; meu_status: 'ativo' | 'pendente' | null;
  posso_gerir: boolean; pendentes: number | null;
}

export interface PessoaDoGrupo {
  pessoa_id: string; nome: string; foto_url: string | null; papel: string;
  entrou_em?: string | null; atuacoes?: string[]; telefone?: string | null; aniversario?: string | null;
  funcoes?: string[]; funcao?: string; pedido_em?: string; gc_atual?: string | null;
}

export interface GrupoDetalhe {
  grupo: {
    id: string; tipo: TipoGrupo; nome: string; perfil: string | null; status: StatusGrupo; ativo: boolean;
    dia_semana: number | null; horario: string | null; descricao: string | null;
    bairro_id: string | null; bairro: string | null; endereco: string | null;
    pai_id: string | null; rede: string | null; publico: boolean; atuacoes: string[];
    multiplicado_em: string | null; origem: string | null; filhos: { id: string; nome: string; em: string }[];
  };
  meu_status: 'ativo' | 'pendente' | null;
  posso_gerir: boolean;
  posso_definir_lideres: boolean;
  posso_definir_auxiliares: boolean;
  posso_multiplicar: boolean;
  posso_editar_tudo: boolean;
  lideranca: PessoaDoGrupo[];
  participantes: PessoaDoGrupo[] | null;
  pendentes: PessoaDoGrupo[] | null;
}

export const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const FUNCOES: Record<string, string> = {
  supervisor: 'Supervisor(a)', lider: 'Líder', colider: 'Colíder',
  lider_treinamento: 'Líder em treinamento', anfitriao: 'Anfitrião(ã)',
};
export const FUNCOES_GC = ['lider', 'colider', 'lider_treinamento', 'anfitriao'];
export const FUNCOES_AUXILIARES = ['lider_treinamento', 'anfitriao'];

export const STATUS_GRUPO: Record<StatusGrupo, string> = {
  aberto: 'Aberto', multiplicando: 'Multiplicando', pausado: 'Pausado',
};

/** Rótulo do GC como a igreja fala: "Casais · Alex e Jadhe". */
export const tituloGrupo = (g: { tipo: string; nome: string; perfil: string | null }) =>
  g.tipo === 'grupo_da_casa' && g.perfil ? `${PERFIS_GC[g.perfil] ?? g.perfil} · ${g.nome}` : g.nome;

/** "Quinta · 20h" */
export function quando(g: { dia_semana: number | null; horario: string | null }) {
  const dia = g.dia_semana !== null && g.dia_semana !== undefined ? DIAS[g.dia_semana] : '';
  const hora = g.horario ? g.horario.replace(/^(\d{2}):00$/, '$1h').replace(':', 'h') : '';
  return [dia, hora].filter(Boolean).join(' · ');
}

/** Rota do grupo conforme o tipo. */
export const rotaGrupo = (g: { id: string; tipo: string }) =>
  g.tipo === 'ministerio' ? `#/ministerios/${g.id}` : `#/gc/${g.id}`;

export async function rpc<T = unknown>(nome: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw error;
  return data as T;
}

export const listarGrupos = (tipo?: TipoGrupo) =>
  rpc<GrupoLista[]>('grupos_lista', tipo ? { p_tipo: tipo } : {});

export const detalharGrupo = (id: string) => rpc<GrupoDetalhe>('grupo_detalhe', { p_grupo: id });

export async function buscarPessoas(termo: string) {
  return rpc<{ id: string; nome: string; foto_url: string | null; papel: string; gc: string | null }[]>(
    'buscar_pessoas', { p_termo: termo });
}

/** Há quantos dias (texto curto). */
export function haQuanto(iso: string) {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}
