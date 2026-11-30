/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Leitura e gravação da aba Autonomia do Controle de Estoque.
 *
 * - `vw_almox_consumo_semanal`: uma linha por material com a série semanal
 *   esparsa (recalculada junto do Controle — importação, config e pg_cron).
 *   ~1.850 linhas: vem em lotes de 1.000 (o PostgREST corta em 1.000).
 * - `almox_ritmo_tramos()`: escopo e ritmo por marco, só contagens.
 * - `almox_consumo_vinculo`: material × marco. Tela administrativa: grava
 *   direto, fora da fila offline (ver CLAUDE.md §3).
 */

import { supabase } from '../db/supabaseClient';
import type {
  MarcoProducao, PontoSemanaBanco, RitmoMarco, RitmoTramos, SerieConsumoMaterial, VinculoConsumo,
} from './autonomiaEstoque';
import { MARCOS_PRODUCAO } from './autonomiaEstoque';

const pontos = (valor: unknown): PontoSemanaBanco[] => (Array.isArray(valor) ? valor : [])
  .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length >= 2)
  .map(([s, v]) => [String(s).slice(0, 10), Number(v) || 0]);

export async function listarSeriesConsumo(): Promise<SerieConsumoMaterial[]> {
  const lote = 1000;
  const linhas: SerieConsumoMaterial[] = [];
  for (let i = 0; i < 20; i += 1) {
    const { data, error } = await (supabase as any)
      .from('vw_almox_consumo_semanal')
      .select('material, centro, serie')
      .order('material', { ascending: true })
      .order('centro', { ascending: true })
      .range(i * lote, i * lote + lote - 1);
    if (error) throw new Error(error.message || 'Falha ao carregar a série semanal de consumo.');
    const pagina = (data ?? []) as { material: string; centro: string; serie: unknown }[];
    pagina.forEach(r => linhas.push({ material: String(r.material), centro: String(r.centro ?? ''), pontos: pontos(r.serie) }));
    if (pagina.length < lote) break;
  }
  return linhas;
}

export async function buscarRitmoTramos(): Promise<RitmoTramos> {
  const { data, error } = await (supabase as any).rpc('almox_ritmo_tramos');
  if (error) throw new Error(error.message || 'Falha ao carregar o ritmo de tramos.');
  const marcos = (data?.marcos ?? {}) as Record<string, Record<string, unknown>>;
  const ritmo: RitmoTramos = {};
  MARCOS_PRODUCAO.forEach(m => {
    const r = marcos[m];
    if (!r) return;
    const porTipo = (r.restantes_por_tipo ?? {}) as Record<string, unknown>;
    ritmo[m] = {
      escopo: Number(r.escopo) || 0,
      passados: Number(r.passados) || 0,
      restantes: Number(r.restantes) || 0,
      restantesPorTipo: Object.fromEntries(Object.entries(porTipo).map(([k, v]) => [k, Number(v) || 0])),
      semanas: pontos(r.semanas),
    } satisfies RitmoMarco;
  });
  return ritmo;
}

export async function listarVinculosConsumo(): Promise<VinculoConsumo[]> {
  const { data, error } = await (supabase as any)
    .from('almox_consumo_vinculo')
    .select('id, material, marco, consumo_por_tramo, observacao, ativo, updated_at')
    .eq('ativo', true)
    .order('material');
  if (error) throw new Error(error.message || 'Falha ao carregar os vínculos com a produção.');
  return ((data ?? []) as Record<string, unknown>[]).map(r => ({
    id: String(r.id),
    material: String(r.material),
    marco: r.marco as MarcoProducao,
    consumo_por_tramo: r.consumo_por_tramo == null ? null : Number(r.consumo_por_tramo),
    observacao: r.observacao == null ? null : String(r.observacao),
    ativo: r.ativo !== false,
    updated_at: r.updated_at == null ? null : String(r.updated_at),
  }));
}

export interface VinculoConsumoInput {
  id?: string;
  material: string;
  marco: MarcoProducao;
  consumo_por_tramo: number | null;
  observacao: string | null;
}

export async function salvarVinculoConsumo(input: VinculoConsumoInput): Promise<void> {
  const registro = {
    material: input.material.trim(),
    marco: input.marco,
    consumo_por_tramo: input.consumo_por_tramo,
    observacao: input.observacao?.trim() || null,
  };
  const { error } = input.id
    ? await (supabase as any).from('almox_consumo_vinculo').update(registro).eq('id', input.id)
    : await (supabase as any).from('almox_consumo_vinculo').insert(registro);
  if (error) {
    if (String(error.code) === '23505') throw new Error('Este material já está vinculado à produção.');
    throw new Error(error.message || 'Falha ao salvar o vínculo.');
  }
}

/** Desvincular = desativar (o histórico do vínculo fica no banco). */
export async function desativarVinculoConsumo(id: string): Promise<void> {
  const { error } = await (supabase as any).from('almox_consumo_vinculo').update({ ativo: false }).eq('id', id);
  if (error) throw new Error(error.message || 'Falha ao remover o vínculo.');
}
