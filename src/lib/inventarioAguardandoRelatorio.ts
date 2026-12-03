/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Inventário Cíclico — relatório dos itens aguardando decisão (PDF da gestão).
 *
 * Junta os itens `aguardando_decisao` dos inventários filtrados na tela com o
 * que só a RPC `alm_inv_relatorio_aguardando` devolve (última contagem, saldo
 * esperado nela e saldo da ZL0024 de hoje) e a posição de estoque. Sai na
 * ordem do roteiro do galpão, agrupado pela área (estante/rua), para quem for
 * conferir ou recontar andar na ordem.
 */

import { descreverPosicao } from './gembaLayout';
import { grupoDoRoteiro, ordenarPorRoteiro } from './inventarioRoteiro';
import type { ItemInventario } from './inventarioCiclico';

/** Uma linha da RPC `alm_inv_relatorio_aguardando`. */
export interface DadosAguardando {
  item_id: string;
  contagem_numero: number;
  quantidade_contada: number;
  saldo_esperado: number;
  contado_em: string;
  contado_por_nome: string | null;
  endereco_encontrado: string | null;
  saldo_hoje: number;
  zl0024_importada_em: string | null;
}

export interface LinhaAguardando {
  itemId: string;
  inventario: string;
  material: string;
  descricao: string;
  deposito: string;
  unidade: string;
  /** Primeira posição da ZL0024 (`104.230209`); sem ela, o endereço achado na contagem; ou nula. */
  posicao: string | null;
  /** A posição veio da contagem (a ZL0024 não tem posição para o material no depósito). */
  posicaoDaContagem: boolean;
  /** Quantas posições a mais o material tem no depósito. */
  outrasPosicoes: number;
  /** Detalhe abaixo da área: "Bloco 23, Andar 02, Apto 09". */
  local: string | null;
  /** Onde quem contou disse ter achado o material. */
  encontradoEm: string | null;
  contagem: number;
  contadoEm: string;
  contadoPor: string | null;
  contada: number;
  esperado: number;
  saldoHoje: number;
  /** Contada − esperado (a divergência que deixou o item em aberto). */
  diferenca: number;
  /** A ZL0024 mudou desde a contagem (houve movimento no SAP). */
  saldoMudou: boolean;
}

export interface GrupoAguardando {
  /** Área do galpão ("Anexo 0004 › Rua 11 · Frente") ou "Sem posição na ZL0024". */
  area: string;
  linhas: LinhaAguardando[];
}

export interface RelatorioAguardando {
  grupos: GrupoAguardando[];
  total: number;
  inventarios: number;
  /** Itens que saíram de "aguardando decisão" entre a tela e o relatório. */
  semDados: number;
  zl0024ImportadaEm: string | null;
}

interface InventarioDoRelatorio {
  codigo: string;
  itens: ItemInventario[];
}

/** Detalhe da posição abaixo da área: o que a trilha do Gemba tem além do grupo. */
export function detalheDaPosicao(posicao: string | null | undefined): string | null {
  const trilha = descreverPosicao(posicao);
  if (!trilha) return null;
  const area = new Set(grupoDoRoteiro(posicao).split(' › '));
  const resto = trilha.split(' › ').filter((parte) => !area.has(parte));
  return resto.length ? resto.join(', ') : null;
}

export function itensAguardando(inventarios: InventarioDoRelatorio[]): ItemInventario[] {
  return inventarios.flatMap((i) => i.itens.filter((x) => x.status === 'aguardando_decisao'));
}

export function montarRelatorioAguardando(
  inventarios: InventarioDoRelatorio[],
  dados: DadosAguardando[],
  posicoesDe: (material: string, deposito: string) => string[],
): RelatorioAguardando {
  const porItem = new Map(dados.map((d) => [d.item_id, d]));
  const codigoDoItem = new Map<string, string>();
  for (const inv of inventarios) for (const i of inv.itens) codigoDoItem.set(i.id, inv.codigo);

  const pedidos = itensAguardando(inventarios);
  const comDados = pedidos.filter((i) => porItem.has(i.id));
  // Sem posição na ZL0024, vale onde quem contou achou o material.
  const posicoesDoItem = (i: ItemInventario): { lista: string[]; daContagem: boolean } => {
    const zl = posicoesDe(i.material, i.deposito);
    if (zl.length) return { lista: zl, daContagem: false };
    const achado = porItem.get(i.id)?.endereco_encontrado?.trim();
    return achado ? { lista: [achado], daContagem: true } : { lista: [], daContagem: false };
  };
  const ordenados = ordenarPorRoteiro(comDados, (i) => posicoesDoItem(i).lista);

  const grupos = new Map<string, LinhaAguardando[]>();
  for (const item of ordenados) {
    const d = porItem.get(item.id)!;
    const { lista: posicoes, daContagem } = posicoesDoItem(item);
    const posicao = posicoes[0] ?? null;
    const area = grupoDoRoteiro(posicao);
    const contada = Number(d.quantidade_contada);
    const esperado = Number(d.saldo_esperado);
    const saldoHoje = Number(d.saldo_hoje);
    const linha: LinhaAguardando = {
      itemId: item.id,
      inventario: codigoDoItem.get(item.id) ?? '',
      material: item.material,
      descricao: item.descricao ?? '',
      deposito: item.deposito,
      unidade: item.unidade ?? '',
      posicao,
      posicaoDaContagem: daContagem,
      outrasPosicoes: Math.max(0, posicoes.length - 1),
      local: detalheDaPosicao(posicao),
      encontradoEm: d.endereco_encontrado,
      contagem: d.contagem_numero,
      contadoEm: d.contado_em,
      contadoPor: d.contado_por_nome,
      contada,
      esperado,
      saldoHoje,
      diferenca: contada - esperado,
      saldoMudou: saldoHoje !== esperado,
    };
    const lista = grupos.get(area) ?? [];
    lista.push(linha);
    grupos.set(area, lista);
  }

  return {
    grupos: [...grupos].map(([area, linhas]) => ({ area, linhas })),
    total: comDados.length,
    inventarios: new Set(comDados.map((i) => codigoDoItem.get(i.id))).size,
    semDados: pedidos.length - comDados.length,
    zl0024ImportadaEm: dados.find((d) => d.zl0024_importada_em)?.zl0024_importada_em ?? null,
  };
}
