// Núcleo Cultura: leitura dos conteúdos (visão, missão, valores…) com cópia local para uso offline.
import { supabase, supabaseConfigurado } from '../base/supabase';

export interface ConteudoCultura {
  id: string;
  tipo:
    | 'visao' | 'missao' | 'declaracao' | 'proposito' | 'valor'
    | 'caracteristica' | 'trilho_etapa' | 'prioridade' | 'texto';
  ordem: number;
  titulo: string;
  subtitulo: string | null;
  texto: string | null;
  referencia: string | null;
  proposito: string | null;
  cor: string | null;
  ativo: boolean;
}

const CHAVE_CACHE = 'icb:cultura';

export function culturaEmCache(): ConteudoCultura[] {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_CACHE) || '[]');
  } catch {
    return [];
  }
}

/** Busca do banco; se estiver offline, devolve a última cópia salva. */
export async function carregarCultura(incluirInativos = false): Promise<ConteudoCultura[]> {
  if (!supabaseConfigurado) return culturaEmCache();
  let consulta = supabase
    .from('cultura_conteudos')
    .select('id, tipo, ordem, titulo, subtitulo, texto, referencia, proposito, cor, ativo')
    .order('tipo')
    .order('ordem');
  if (!incluirInativos) consulta = consulta.eq('ativo', true);
  const { data, error } = await consulta;
  if (error || !data) {
    const cache = culturaEmCache();
    if (cache.length) return cache;
    throw error ?? new Error('Sem dados');
  }
  if (!incluirInativos) localStorage.setItem(CHAVE_CACHE, JSON.stringify(data));
  return data as ConteudoCultura[];
}

export const doTipo = (lista: ConteudoCultura[], tipo: ConteudoCultura['tipo']) =>
  lista.filter((c) => c.tipo === tipo).sort((a, b) => a.ordem - b.ordem);

/**
 * Rodízio semanal: a cada domingo muda o item.
 * Semana 0 começa no domingo de referência; itens giram em ordem.
 */
export function indiceDaSemana(total: number, hoje = new Date(), referencia = new Date('2026-01-04T00:00:00')): number {
  if (total <= 0) return -1;
  const ms = 7 * 24 * 60 * 60 * 1000;
  const inicioSemana = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - hoje.getDay());
  const semanas = Math.round((inicioSemana.getTime() - referencia.getTime()) / ms);
  return ((semanas % total) + total) % total;
}

export async function salvarConteudo(id: string, campos: Partial<ConteudoCultura>) {
  const { error } = await supabase.from('cultura_conteudos').update(campos).eq('id', id);
  if (error) throw error;
}
