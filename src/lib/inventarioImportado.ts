/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Inventário Cíclico — inventários importados da planilha (Base Lançamento).
 *
 * Ficam numa aba própria da tela: a lista principal traz os 200 inventários
 * mais recentes do SISTEN e os importados (um por dia da planilha) sumiam no
 * meio deles. Aqui só a leitura: a linha da planilha está em `dados_origem`
 * (ver `alm_inv_importar_base`), e é ela que a tela mostra e pesquisa.
 */

import { casarTokens, extrairPalavrasChave } from './buscaKeywords';

export interface ItemImportado {
  id: string;
  material: string;
  descricao: string | null;
  deposito: string | null;
  status: string;
  origem_linha: number | null;
  dados_origem: Record<string, unknown> | null;
}

export interface InventarioImportado {
  id: string;
  codigo: string;
  data: string;
  observacao: string | null;
  itens: ItemImportado[];
}

export type FiltroStatusImportado = 'todos' | 'ok' | 'divergencia';

/** A linha da planilha já tipada, como a tela mostra. */
export interface LinhaImportada {
  id: string;
  linha: number | null;
  material: string;
  descricao: string;
  deposito: string;
  enderecoSap: string;
  qtdFisica: number | null;
  enderecoEncontrado: string;
  validade: string;
  stockUl: number | null;
  diferenca: number | null;
  divergente: boolean;
  valorDivergente: number | null;
  contagens: number | null;
}

const texto = (v: unknown): string => (v == null ? '' : String(v).trim());
const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function linhaImportada(item: ItemImportado): LinhaImportada {
  const d = item.dados_origem ?? {};
  const status = texto(d['Status']);
  return {
    id: item.id,
    linha: item.origem_linha ?? null,
    material: texto(item.material) || texto(d['Material']),
    descricao: texto(item.descricao) || texto(d['Descrição']),
    deposito: texto(item.deposito) || texto(d['Depósito']),
    enderecoSap: texto(d['Endereço SAP']),
    qtdFisica: numero(d['Qtde Física']),
    enderecoEncontrado: texto(d['Endereço Encontrado']),
    validade: texto(d['Data Validade']),
    stockUl: numero(d['Stock UL (Dep)']),
    diferenca: numero(d['Diferença']),
    // A planilha decide: "OK" ou "Divergência". Sem Status, vale o do item.
    divergente: status ? status !== 'OK' : item.status === 'divergente',
    valorDivergente: numero(d['Valor Divergente']),
    contagens: numero(d['Nº Contagem']),
  };
}

export interface GrupoImportado {
  inventario: InventarioImportado;
  linhas: LinhaImportada[];
  total: number;
  divergentes: number;
}

/**
 * Filtra por palavras-chave (código do inventário, material, descrição,
 * depósito, endereços) e por status da planilha. Busca pelo código do
 * inventário traz o inventário inteiro. Grupo sem linha que case sai.
 */
export function filtrarImportados(
  inventarios: InventarioImportado[],
  busca: string,
  status: FiltroStatusImportado,
): GrupoImportado[] {
  const tokens = extrairPalavrasChave(busca);
  const grupos: GrupoImportado[] = [];
  for (const inv of inventarios) {
    const todas = inv.itens.map(linhaImportada).sort((a, b) => (a.linha ?? 0) - (b.linha ?? 0));
    const codigoCasa = tokens.length > 0 && casarTokens([inv.codigo, inv.data.split('-').reverse().join('/')], tokens);
    const linhas = todas.filter((l) => {
      if (status === 'ok' && l.divergente) return false;
      if (status === 'divergencia' && !l.divergente) return false;
      if (tokens.length === 0 || codigoCasa) return true;
      return casarTokens([inv.codigo, l.material, l.descricao, l.deposito, l.enderecoSap, l.enderecoEncontrado], tokens);
    });
    if (linhas.length === 0) continue;
    grupos.push({ inventario: inv, linhas, total: todas.length, divergentes: todas.filter((l) => l.divergente).length });
  }
  return grupos.sort((a, b) => b.inventario.data.localeCompare(a.inventario.data) || b.inventario.codigo.localeCompare(a.inventario.codigo));
}
