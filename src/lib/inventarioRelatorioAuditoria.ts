/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Relatório de Inventário para auditoria — montagem dos dados (regras puras).
 *
 * Parte do mesmo recorte da Análise de Inventário (`LinhaAnalise` já filtrada)
 * e devolve as quatro visões do PDF:
 * - itens contados (material × depósito), com o saldo e o valor de estoque
 *   ATUAIS da ZL0024, do maior valor para o menor;
 * - inventários (dias de contagem) com a primeira e a última contagem lançada;
 * - acuracidade por depósito, junto da cobertura da ZL0024 naquele depósito;
 * - divergências EM ABERTO, do maior valor de erro para o menor;
 * - divergências já regularizadas por contagem posterior (fora do valor).
 *
 * As contas de acuracidade e valor do erro são as de `inventarioAnalise.ts`
 * (divergentes só; baixa pendente fora) — o PDF não pode dar número diferente
 * da tela.
 */

import { normalizeCode } from './almoxarifado';
import { chaveItem, type ItemInventario } from './inventarioCiclico';
import {
  divergenciasRegularizadas, maioresDivergencias, porDeposito, resumirAnalise,
  type CoberturaAnalise, type LinhaAnalise, type ResumoAnalise,
} from './inventarioAnalise';
import type { EstoqueItem } from '../types';

/** Inventário como vem do banco — só o que o relatório usa. */
export interface InventarioRelatorio {
  id: string;
  codigo: string;
  data: string;
  criterio: string | null;
  status: string;
  criado_por_nome: string | null;
  conferente_nome: string | null;
  itens: ItemInventario[];
}

export interface ItemRelatorio {
  chave: string;
  material: string;
  descricao: string;
  deposito: string;
  unidade: string;
  /** Saldo atual na ZL0024 (soma das linhas do material no depósito). */
  saldoAtual: number;
  valorEstoqueAtual: number;
  /** Data (AAAA-MM-DD) e código do inventário mais recente do item no recorte. */
  ultimaData: string;
  inventario: string;
  /** Quando cada contagem do inventário mais recente foi lançada (ISO), na ordem 1ª, 2ª, 3ª. */
  datasContagens: string[];
  /** Inventários distintos do recorte em que o item foi contado. */
  vezesContado: number;
  saldoNaContagem: number | null;
  contado: number | null;
  diferenca: number | null;
  status: LinhaAnalise['status'];
  /**
   * Teve divergência em algum momento do recorte: encerrou divergente em algum
   * inventário OU alguma contagem não bateu com o saldo (mesmo que a
   * recontagem tenha conferido depois).
   */
  jaDivergiu: boolean;
  baixaPendente: boolean;
  /** A divergência desta linha já foi resolvida por contagem posterior (fora do recorte). */
  regularizado: boolean;
  /** Valor do erro em aberto; `null` quando conferido ou já regularizado. */
  valorErro: number | null;
  valorEstimado: boolean;
}

export interface InventarioResumoRelatorio {
  id: string;
  codigo: string;
  data: string;
  criterio: string;
  responsavel: string;
  conferente: string;
  concluido: boolean;
  itens: number;
  conferidos: number;
  divergentes: number;
  emAberto: number;
  acuracidade: number | null;
  valorErro: number;
  /** Primeira e última contagem lançadas no inventário (ISO), quando houver. */
  primeiraContagem: string | null;
  ultimaContagem: string | null;
  totalContagens: number;
}

export interface DepositoRelatorio {
  deposito: string;
  encerrados: number;
  conferidos: number;
  divergentes: number;
  acuracidade: number | null;
  valorErro: number;
  /** Cobertura da ZL0024 no depósito (todos os inventários, não só o recorte). */
  itensEstoque: number;
  itensContados: number;
  pctCobertura: number;
  valorEstoque: number;
}

export interface RelatorioAuditoria {
  resumo: ResumoAnalise;
  itens: ItemRelatorio[];
  inventarios: InventarioResumoRelatorio[];
  depositos: DepositoRelatorio[];
  /** Divergências em aberto — as que somam no valor do erro. */
  divergencias: LinhaAnalise[];
  /** Divergências resolvidas por contagem posterior (bateu ou foi medida de novo). */
  regularizadas: LinhaAnalise[];
  /** Soma do valor de estoque atual dos itens contados no recorte. */
  valorEstoqueItensContados: number;
  cobertura: CoberturaAnalise;
}

// ---------------------------------------------------------------------------
// Opções do PDF
// ---------------------------------------------------------------------------

/** Analítico lista os itens por depósito; sintético fica nos indicadores e nas maiores divergências. */
export type ModoRelatorioInventario = 'analitico' | 'sintetico';

export type FiltroItensRelatorio = 'todos' | 'divergentes' | 'ja_divergiram' | 'conferidos' | 'em_aberto';

export interface OpcoesRelatorioInventario {
  modo: ModoRelatorioInventario;
  itens: FiltroItensRelatorio;
  /** Inclui a tabela de divergências. */
  divergencias: boolean;
}

export const OPCOES_RELATORIO_PADRAO: OpcoesRelatorioInventario = { modo: 'analitico', itens: 'todos', divergencias: true };

export const ROTULO_MODO_RELATORIO: Record<ModoRelatorioInventario, string> = {
  analitico: 'Analítico',
  sintetico: 'Sintético',
};

export const ROTULO_FILTRO_ITENS: Record<FiltroItensRelatorio, string> = {
  todos: 'Todos os itens contados',
  divergentes: 'Divergentes em aberto',
  ja_divergiram: 'Já tiveram divergência',
  conferidos: 'Só conferidos',
  em_aberto: 'Em aberto',
};

/** Recorte da lista de itens do analítico. Os indicadores continuam sobre o período inteiro. */
export function filtrarItensRelatorio(itens: ItemRelatorio[], filtro: FiltroItensRelatorio): ItemRelatorio[] {
  switch (filtro) {
    case 'divergentes': return itens.filter((i) => i.status === 'divergente' && !i.regularizado);
    case 'ja_divergiram': return itens.filter((i) => i.jaDivergiu);
    case 'conferidos': return itens.filter((i) => i.status === 'conferido');
    case 'em_aberto': return itens.filter((i) => i.status === 'pendente' || i.status === 'aguardando_decisao');
    default: return itens;
  }
}

const dep = (d: string | null | undefined) => String(d ?? '').trim().padStart(4, '0');

/** Saldo e valor atuais da ZL0024 por material × depósito. */
function posicaoAtual(estoque: EstoqueItem[]): Map<string, { qtd: number; valor: number; umb: string; descricao: string }> {
  const mapa = new Map<string, { qtd: number; valor: number; umb: string; descricao: string }>();
  for (const e of estoque) {
    if (!e.material || !e.deposito) continue;
    const chave = chaveItem(String(e.material), dep(e.deposito));
    const atual = mapa.get(chave) ?? { qtd: 0, valor: 0, umb: e.umb || '', descricao: e.txt_breve_material || '' };
    atual.qtd += Number(e.quantidade) || 0;
    atual.valor += Number(e.valor_total) || 0;
    if (!atual.umb && e.umb) atual.umb = e.umb;
    if (!atual.descricao && e.txt_breve_material) atual.descricao = e.txt_breve_material;
    mapa.set(chave, atual);
  }
  return mapa;
}

/** Item do inventário pela chave `inventarioId|material|depósito`. */
function indexarItens(inventarios: InventarioRelatorio[]): Map<string, ItemInventario> {
  const mapa = new Map<string, ItemInventario>();
  for (const inv of inventarios) {
    for (const item of inv.itens) mapa.set(`${inv.id}|${chaveItem(item.material, item.deposito)}`, item);
  }
  return mapa;
}

const datasDasContagens = (item: ItemInventario | undefined): string[] =>
  item ? [...item.contagens].sort((a, b) => a.numero - b.numero).map((c) => c.created_at).filter(Boolean) : [];

export function montarRelatorioAuditoria(
  linhas: LinhaAnalise[],
  inventarios: InventarioRelatorio[],
  estoque: EstoqueItem[],
  cobertura: CoberturaAnalise,
): RelatorioAuditoria {
  const posicao = posicaoAtual(estoque);
  const itensPorChave = indexarItens(inventarios);

  // --- Itens: a linha mais recente de cada material × depósito -----------------
  const divergiuNaLinha = (l: LinhaAnalise) =>
    l.status === 'divergente'
    || !!itensPorChave.get(`${l.inventarioId}|${l.chave}`)?.contagens.some((c) => c.divergente);
  const maisRecente = new Map<string, { linha: LinhaAnalise; datas: Set<string>; divergiu: boolean }>();
  for (const l of linhas) {
    const atual = maisRecente.get(l.chave);
    if (!atual) {
      maisRecente.set(l.chave, { linha: l, datas: new Set([l.data.slice(0, 10)]), divergiu: divergiuNaLinha(l) });
      continue;
    }
    atual.datas.add(l.data.slice(0, 10));
    atual.divergiu ||= divergiuNaLinha(l);
    if (l.data > atual.linha.data || (l.data === atual.linha.data && l.inventario > atual.linha.inventario)) atual.linha = l;
  }

  const itens: ItemRelatorio[] = [...maisRecente.values()].map(({ linha: l, datas, divergiu }) => {
    const pos = posicao.get(l.chave);
    const item = itensPorChave.get(`${l.inventarioId}|${l.chave}`);
    return {
      chave: l.chave,
      material: l.material,
      descricao: l.descricao || pos?.descricao || '',
      deposito: l.deposito,
      unidade: item?.unidade || pos?.umb || '',
      saldoAtual: pos?.qtd ?? 0,
      valorEstoqueAtual: pos?.valor ?? 0,
      ultimaData: l.data.slice(0, 10),
      inventario: l.inventario,
      datasContagens: datasDasContagens(item),
      vezesContado: datas.size,
      saldoNaContagem: l.saldo,
      contado: l.contado ?? (l.encerrado ? null : l.ultimaContagem),
      diferenca: l.diferenca,
      status: l.status,
      jaDivergiu: divergiu,
      baixaPendente: !!l.baixaPendente,
      regularizado: !!l.regularizadaPor,
      valorErro: l.status === 'divergente' && l.diferenca && !l.regularizadaPor ? l.valor : null,
      valorEstimado: l.valorEstimado,
    };
  }).sort((a, b) =>
    b.valorEstoqueAtual - a.valorEstoqueAtual
    || normalizeCode(a.material).localeCompare(normalizeCode(b.material), 'pt-BR', { numeric: true })
    || a.deposito.localeCompare(b.deposito));

  // --- Inventários (dias de contagem) ------------------------------------------
  const invPorId = new Map(inventarios.map((i) => [i.id, i]));
  const linhasPorInv = new Map<string, LinhaAnalise[]>();
  for (const l of linhas) linhasPorInv.set(l.inventarioId, [...(linhasPorInv.get(l.inventarioId) ?? []), l]);

  const inventariosRel: InventarioResumoRelatorio[] = [...linhasPorInv.entries()].map(([id, ls]) => {
    const inv = invPorId.get(id);
    const r = resumirAnalise(ls);
    const datas: string[] = [];
    for (const l of ls) datas.push(...datasDasContagens(itensPorChave.get(`${id}|${l.chave}`)));
    datas.sort();
    return {
      id,
      codigo: ls[0].inventario,
      data: ls[0].data.slice(0, 10),
      criterio: inv?.criterio || '',
      responsavel: inv?.criado_por_nome || '',
      conferente: inv?.conferente_nome || '',
      concluido: inv?.status === 'concluido',
      itens: ls.length,
      conferidos: r.conferidos,
      divergentes: r.divergentes,
      emAberto: r.emAberto,
      acuracidade: r.acuracidade,
      valorErro: r.valorTotal,
      primeiraContagem: datas[0] ?? null,
      ultimaContagem: datas[datas.length - 1] ?? null,
      totalContagens: datas.length,
    };
  }).sort((a, b) => b.data.localeCompare(a.data) || b.codigo.localeCompare(a.codigo));

  // --- Depósitos: acuracidade do recorte + cobertura da ZL0024 -------------------
  const coberturaPorDep = new Map(cobertura.porDeposito.map((d) => [d.deposito, d]));
  const grupos = porDeposito(linhas);
  const deps = new Set([...grupos.map((g) => g.chave), ...linhas.map((l) => l.deposito)]);
  const depositos: DepositoRelatorio[] = [...deps].map((d) => {
    const g = grupos.find((x) => x.chave === d);
    const c = coberturaPorDep.get(d);
    return {
      deposito: d,
      encerrados: g?.encerrados ?? 0,
      conferidos: g?.conferidos ?? 0,
      divergentes: g?.divergentes ?? 0,
      acuracidade: g?.acuracidade ?? null,
      valorErro: g?.valor ?? 0,
      itensEstoque: c?.itens ?? 0,
      itensContados: c?.contados ?? 0,
      pctCobertura: c?.pct ?? 0,
      valorEstoque: c?.valorEstoque ?? 0,
    };
  }).sort((a, b) => b.valorEstoque - a.valorEstoque || b.encerrados - a.encerrados || a.deposito.localeCompare(b.deposito));

  return {
    resumo: resumirAnalise(linhas),
    itens,
    inventarios: inventariosRel,
    depositos,
    divergencias: maioresDivergencias(linhas, Number.POSITIVE_INFINITY),
    regularizadas: divergenciasRegularizadas(linhas),
    valorEstoqueItensContados: itens.reduce((s, i) => s + i.valorEstoqueAtual, 0),
    cobertura,
  };
}
