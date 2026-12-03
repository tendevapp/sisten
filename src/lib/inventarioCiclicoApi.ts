/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Almoxarifado > Inventário Cíclico — acesso ao Supabase.
 *
 * Tabelas `alm_inventarios`, `alm_inventario_itens` e
 * `alm_inventario_contagens` (migration
 * `20260924160000_create_alm_inventario_ciclico`). Escrita só pelas RPCs.
 *
 * As colunas das contagens vão listadas uma a uma: `saldo_ref` não tem
 * grant de leitura (é o que mantém a contagem cega), e um `*` ali falha.
 */

import { supabase } from '../db/supabaseClient';
import { buscarTudo } from './buscarTudo';
import type { ContagemInventario, ItemInventario, StatusItemInventario } from './inventarioCiclico';
import type { LinhaImportacaoInventario, ResumoImportacaoInventario } from './inventarioCiclicoImportacao';
import type { CausaInventario, ContextoAuditoriaInventario } from './inventarioAuditoria';
import type { DadosAguardando } from './inventarioAguardandoRelatorio';
import type { InventarioImportado } from './inventarioImportado';

/** `alm_inventarios.origem` dos inventários criados pela importação da planilha. */
export const ORIGEM_IMPORTACAO_PLANILHA = 'importacao_historica';

export async function contextoAuditoriaInventario(id?: string): Promise<ContextoAuditoriaInventario> {
  const { data, error } = await supabase.rpc('alm_inv_contexto_auditoria' as any, { p_inventario: id ?? null } as any);
  if (error) throw new Error(error.message);
  return data as unknown as ContextoAuditoriaInventario;
}
export async function solicitarAtualizacaoInventario(id: string, janela: number): Promise<void> {
  const { error } = await supabase.rpc('alm_inv_solicitar_atualizacao' as any, { p_inventario: id, p_janela_minutos: janela } as any);
  if (error) throw new Error(error.message);
}
export async function liberarPreparacaoInventario(id: string, extracao: string, obs: string): Promise<void> {
  const { error } = await supabase.rpc('alm_inv_liberar_preparacao' as any, { p_preparacao: id, p_extracao_em: extracao, p_corte_confirmado: true, p_observacao: obs } as any);
  if (error) throw new Error(error.message);
}

export async function importarBaseInventario(linhas: LinhaImportacaoInventario[], arquivo: string, gravar = false): Promise<ResumoImportacaoInventario> {
  const { data, error } = await supabase.rpc('alm_inv_importar_base' as any, {
    p_linhas: linhas, p_arquivo: arquivo, p_gravar: gravar,
  } as any);
  if (error) throw new Error(error.message);
  return data as unknown as ResumoImportacaoInventario;
}

export async function ultimoResumoImportacaoInventario(): Promise<ResumoImportacaoInventario | null> {
  const { data, error } = await (supabase.from as any)('alm_inv_importacoes')
    .select('resumo').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.resumo ?? null;
}

const COLUNAS_CONTAGEM =
  'id, numero, quantidade, divergente, endereco_encontrado, validade, observacao, contado_por_nome, created_at, causa, causa_detalhe, preparacao_id, iniciada_em, duracao_segundos, movimentacoes_controladas, baixa_pendente';

export interface InventarioRow {
  id: string;
  codigo: string;
  data: string;
  criterio: string | null;
  observacao: string | null;
  conferente_nome: string | null;
  /** 'manual' (SISTEN) ou 'importacao_historica' (planilha). */
  origem?: string | null;
  status: 'aberto' | 'concluido';
  concluido_em: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  created_at: string;
  itens: ItemInventario[];
}

export interface ItemParaInventario {
  material: string;
  deposito: string;
  classe?: string | null;
}

export interface ReservaInventario {
  material: string; deposito: string; minha: boolean; responsavel: string;
  inventario: string | null; item_id: string | null; expira_em: string | null;
}
export async function listarReservasInventario(sessao: string): Promise<ReservaInventario[]> {
  const { data, error } = await supabase.rpc('alm_inv_listar_reservas' as any, { p_sessao: sessao } as any);
  if (error) throw new Error(error.message);
  return data as unknown as ReservaInventario[];
}
export async function definirReservaInventario(sessao: string, itens: ItemParaInventario[]): Promise<ReservaInventario[]> {
  const { data, error } = await supabase.rpc('alm_inv_definir_reserva' as any, { p_sessao: sessao, p_itens: itens } as any);
  if (error) throw new Error(error.message);
  return data as unknown as ReservaInventario[];
}

function normalizar(r: any): InventarioRow {
  return {
    ...r,
    itens: [...(r.itens || [])]
      .map((i: any) => ({
        ...i,
        saldo_sistema: i.saldo_sistema == null ? null : Number(i.saldo_sistema),
        qtd_final: i.qtd_final == null ? null : Number(i.qtd_final),
        diferenca: i.diferenca == null ? null : Number(i.diferenca),
        contagens: [...(i.contagens || [])]
          .map((c: any) => ({ ...c, quantidade: Number(c.quantidade) }) as ContagemInventario)
          .sort((a, b) => a.numero - b.numero),
      }))
      .sort((a: ItemInventario, b: ItemInventario) => a.ordem - b.ordem),
  };
}

/**
 * Inventários não excluídos, do mais recente para o mais antigo, com itens e
 * contagens: os `limite` mais recentes **mais todos os abertos**, por antigos
 * que sejam — inventário aberto fora da janela sumiria da tela sem ser concluído.
 */
export async function listarInventarios(limite = 200): Promise<InventarioRow[]> {
  const colunas = `*, itens:alm_inventario_itens(*, contagens:alm_inventario_contagens(${COLUNAS_CONTAGEM}))`;
  const [recentes, abertos] = await Promise.all([
    (supabase.from as any)('alm_inventarios')
      .select(colunas)
      .eq('excluido', false)
      .order('data', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limite),
    (supabase.from as any)('alm_inventarios')
      .select(colunas)
      .eq('excluido', false)
      .eq('status', 'aberto')
      .order('data', { ascending: false })
      .limit(1000),
  ]);
  if (recentes.error) throw new Error(recentes.error.message);
  if (abertos.error) throw new Error(abertos.error.message);
  const porId = new Map<string, any>();
  for (const r of [...(recentes.data || []), ...(abertos.data || [])] as any[]) porId.set(r.id, r);
  return [...porId.values()]
    .sort((a, b) => (b.data === a.data ? String(b.created_at || '').localeCompare(String(a.created_at || '')) : String(b.data).localeCompare(String(a.data))))
    .map(normalizar);
}

/**
 * Só os inventários abertos, com itens e contagens — o que o atalho "Contar"
 * e o QR precisam. A lista inteira (`listarInventarios`) eram ~380 KB por
 * leitura, duas por clique (Monitor de Desempenho, 27/11/2026).
 */
export async function listarInventariosAbertos(): Promise<InventarioRow[]> {
  const { data, error } = await (supabase.from as any)('alm_inventarios')
    .select(`*, itens:alm_inventario_itens(*, contagens:alm_inventario_contagens(${COLUNAS_CONTAGEM}))`)
    .eq('excluido', false)
    .eq('status', 'aberto')
    .order('data', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(normalizar);
}

/** O mínimo de cada inventário para o histórico (cobertura, "já contado", "já divergiu"). */
export interface InventarioHistorico {
  id?: string;
  data: string;
  /** 'importacao_historica' = veio da planilha (cobertura mostrada à parte). */
  origem?: string | null;
  itens: { material: string; deposito: string; status: StatusItemInventario; contagens: { id: string }[] }[];
}

/**
 * Todos os inventários (não excluídos), só com o que o histórico usa. A lista
 * da tela traz os 200 mais recentes com tudo; o histórico não pode ter corte:
 * em 26/11 eram 279 inventários (os avulsos do "Contar" são um por dia por
 * pessoa) e a cobertura caiu de 63,9% para 19,4% porque só enxergava os de
 * 09/11 em diante.
 */
export async function listarHistoricoInventarios(): Promise<InventarioHistorico[]> {
  return buscarTudo<InventarioHistorico>((de, ate) => (supabase.from as any)('alm_inventarios')
    .select('id, data, origem, itens:alm_inventario_itens(material, deposito, status, contagens:alm_inventario_contagens(id))')
    .eq('excluido', false)
    .order('id')
    .range(de, ate), 200);
}

/**
 * Inventários importados da planilha (Base Lançamento), com a linha de origem
 * de cada item. Aba própria da tela: na lista principal (200 mais recentes)
 * eles sumiam no meio dos inventários do SISTEN.
 */
export async function listarInventariosImportados(): Promise<InventarioImportado[]> {
  return buscarTudo<InventarioImportado>((de, ate) => (supabase.from as any)('alm_inventarios')
    .select('id, codigo, data, observacao, itens:alm_inventario_itens(id, material, descricao, deposito, status, origem_linha, dados_origem)')
    .eq('excluido', false)
    .eq('origem', ORIGEM_IMPORTACAO_PLANILHA)
    .order('id')
    .range(de, ate), 100);
}

/**
 * Busca no banco os inventários (não excluídos) cujo código, ou o material /
 * descrição de algum item, contém `termo`. A lista da tela traz só os 200 mais
 * recentes, e a leitura de QR abre um inventário por leitura (235 em 03/12):
 * um inventário de dois dias antes já ficava fora e a busca não o achava.
 * O resultado se junta à lista; o filtro fino (todas as palavras) segue na tela.
 */
export async function buscarInventariosNoServidor(termo: string, limite = 40): Promise<InventarioRow[]> {
  // Vírgula, parênteses e curingas quebrariam o filtro `or` do PostgREST.
  const t = termo.trim().replace(/[%_,()*"\\]/g, ' ').trim();
  if (t.length < 3) return [];
  const [porCodigo, porItem] = await Promise.all([
    (supabase.from as any)('alm_inventarios')
      // A observação guarda os códigos juntados ("Juntados aqui: INV-...", 03/12/2026).
      .select('id').eq('excluido', false).or(`codigo.ilike.%${t}%,observacao.ilike.%${t}%`)
      .order('data', { ascending: false }).limit(limite),
    (supabase.from as any)('alm_inventario_itens')
      .select('inventario_id').or(`material.ilike.%${t}%,descricao.ilike.%${t}%`)
      .order('created_at', { ascending: false }).limit(limite * 5),
  ]);
  if (porCodigo.error) throw new Error(porCodigo.error.message);
  if (porItem.error) throw new Error(porItem.error.message);
  const ids = [...new Set<string>([
    ...((porCodigo.data || []) as { id: string }[]).map((r) => r.id),
    ...((porItem.data || []) as { inventario_id: string }[]).map((r) => r.inventario_id),
  ])].slice(0, limite);
  if (ids.length === 0) return [];
  const { data, error } = await (supabase.from as any)('alm_inventarios')
    .select(`*, itens:alm_inventario_itens(*, contagens:alm_inventario_contagens(${COLUNAS_CONTAGEM}))`)
    .in('id', ids)
    .eq('excluido', false);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(normalizar);
}

/** Um inventário só, com itens e contagens — para quem conta fora da tela do inventário. */
export async function buscarInventario(id: string): Promise<InventarioRow | null> {
  const { data, error } = await (supabase.from as any)('alm_inventarios')
    .select(`*, itens:alm_inventario_itens(*, contagens:alm_inventario_contagens(${COLUNAS_CONTAGEM}))`)
    .eq('id', id)
    .eq('excluido', false)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalizar(data) : null;
}

/**
 * Inventários avulsos (QR / "Contar") abertos por esta pessoa nesta data, em
 * qualquer situação. O concluído também serve: a contagem que confere encerra
 * o item e o banco conclui o inventário, e sem isto cada leitura de QR abria
 * um inventário novo (228 de 1 item em 03/12).
 */
export async function listarAvulsosDoDia(criterio: string, userId: string, data: string): Promise<InventarioRow[]> {
  const { data: rows, error } = await (supabase.from as any)('alm_inventarios')
    .select(`*, itens:alm_inventario_itens(*, contagens:alm_inventario_contagens(${COLUNAS_CONTAGEM}))`)
    .eq('excluido', false)
    .eq('criterio', criterio)
    .eq('criado_por_id', userId)
    .eq('data', data)
    .order('created_at', { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);
  return ((rows || []) as any[]).map(normalizar);
}

export async function criarInventario(
  inv: { data: string; criterio: string; observacao: string | null; conferente_nome: string | null; criado_por_nome: string; reserva_sessao?: string },
  itens: ItemParaInventario[],
): Promise<{ id: string; codigo: string }> {
  const { data, error } = await supabase.rpc('alm_inv_criar_auditado' as any, { p_inv: inv, p_itens: itens } as any);
  if (error) throw new Error(error.message);
  return { id: (data as any)?.id, codigo: (data as any)?.codigo ?? '' };
}

export async function adicionarItensInventario(id: string, itens: ItemParaInventario[], sessao?: string): Promise<number> {
  const { data, error } = await supabase.rpc('alm_inv_adicionar_reservados' as any, { p_id: id, p_itens: itens, p_sessao: sessao ?? null } as any);
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}

export async function removerItemInventario(itemId: string): Promise<void> {
  const { error } = await supabase.rpc('alm_inv_remover_item' as any, { p_item_id: itemId } as any);
  if (error) throw new Error(error.message);
}

export interface ResultadoContagem {
  numero: number;
  divergente: boolean;
  status: StatusItemInventario;
  pode_recontar: boolean;
  /** Só vem quando o item encerrou. */
  saldo_sistema: number | null;
  diferenca: number | null;
  /** Hora da importação da ZL0024 usada na comparação — para o aviso de divergência. */
  zl0024_importada_em?: string | null;
  /**
   * Só na divergente: movimentações do material × depósito que ainda não estão
   * na ZL0024 comparada (sem doc SAP ou lançadas depois). Sem quantidade — a
   * contagem continua cega. Gravado também na contagem (`pendencias_sap`).
   */
  pendencias_sap?: PendenciaSapContagem[];
}

export interface PendenciaSapContagem {
  codigo: string;
  tipo: 'extraordinaria' | 'requisicao_balcao' | 'transferencia_destino' | string;
  motivo: string;
}

/**
 * Grava uma contagem (imutável). O banco compara com o saldo da rodada
 * liberada, se houver, ou com a ZL0024 atual — não depende de liberação.
 */
export async function registrarContagem(
  itemId: string,
  c: { quantidade: number; endereco: string | null; validade: string | null; observacao: string | null; por: string;
    causa: CausaInventario | null; causaDetalhe: string | null; iniciadaEm: string },
): Promise<ResultadoContagem> {
  const { data, error } = await supabase.rpc('alm_inv_registrar_contagem_auditada' as any, {
    p_item_id: itemId,
    p_quantidade: c.quantidade,
    p_endereco: c.endereco,
    p_validade: c.validade,
    p_observacao: c.observacao,
    p_por: c.por,
    // A rodada (se liberada) é achada pelo banco; "sem movimentação" não é mais confirmado na tela.
    p_causa: c.causa, p_causa_detalhe: c.causaDetalhe, p_preparacao: null, p_iniciada_em: c.iniciadaEm, p_sem_movimentacao: false,
  } as any);
  if (error) throw new Error(error.message);
  return data as ResultadoContagem;
}

/** Recusa nova contagem: revela o saldo da ZL0024 e grava o alerta. */
export async function encerrarItemInventario(
  itemId: string,
  causa: CausaInventario,
  detalhe: string,
): Promise<{ status: StatusItemInventario; saldo_sistema: number; diferenca: number; alerta: string }> {
  const { data, error } = await supabase.rpc('alm_inv_encerrar_auditado' as any, { p_item_id: itemId, p_causa: causa, p_detalhe: detalhe } as any);
  if (error) throw new Error(error.message);
  return data as any;
}

/**
 * Última contagem, saldo esperado nela e saldo da ZL0024 de hoje dos itens
 * aguardando decisão — só para a gestão (`alm_inv_pode_liberar`; o banco
 * recusa os demais). Lotes de 300 ids: o PostgREST corta a resposta em 1.000.
 */
export async function relatorioAguardandoDecisao(itemIds: string[]): Promise<DadosAguardando[]> {
  const saida: DadosAguardando[] = [];
  for (let i = 0; i < itemIds.length; i += 300) {
    const { data, error } = await supabase.rpc('alm_inv_relatorio_aguardando' as any, { p_itens: itemIds.slice(i, i + 300) } as any);
    if (error) throw new Error(error.message);
    saida.push(...((data ?? []) as unknown as DadosAguardando[]));
  }
  return saida;
}

/** Exclusão lógica — autor só enquanto nenhum item foi contado; administradores podem excluir qualquer inventário criado. */
export async function excluirInventario(id: string, por: string): Promise<void> {
  const { error } = await supabase.rpc('alm_inv_excluir' as any, { p_id: id, p_por: por } as any);
  if (error) throw new Error(error.message);
}
