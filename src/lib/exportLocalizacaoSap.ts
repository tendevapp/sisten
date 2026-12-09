/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Exportacao de divergencias de localizacao entre o Cadastro de Itens do SISTEN
 * (alm_catalogo_itens.posicao_estoque) e a ZL0024 do SAP (sap_zl0024_stk).
 *
 * Gera planilha .xlsx e dados para area de transferencia com exatamente as
 * 5 colunas esperadas pela planilha de atualizacao no SAP ("Preencher (cole aqui)"):
 * Codigo SAP | Descricao | Loc. Cadastro (Atualizada) | Loc. ZL0024 (SAP) | Deposito
 */

import * as XLSX from 'xlsx-js-style';
import { dataHojeLocal } from './dataLocal';
import { aplicarAcabamentoXlsx, baixarXlsx } from './xlsxAcabamento';
import {
  ehDepositoExcluidoSaldo,
  projetoForaDoCatalogo,
  type ItemConsumivelZl0024,
} from './almoxCatalogoApi';
import type { EstoqueItem } from '../types';

export const CABECALHO_LOCALIZACAO_SAP = [
  'Código SAP',
  'Descrição',
  'Loc. Cadastro (Atualizada)',
  'Loc. ZL0024 (SAP)',
  'Depósito',
] as const;

export const ABA_LOCALIZACAO_SAP = 'Atualizar SAP';

export interface LinhaDivergenciaLocalizacaoSap {
  codigoSap: string;
  descricao: string;
  locCadastro: string;
  locZl0024: string;
  deposito: string;
}

export interface OpcoesExtracaoLocalizacaoSap {
  /** Codigo do deposito filtrado na tela (ex.: '0001'). Ignorado quando 'todos' ou 'sem_deposito'. */
  filtroDeposito?: string;
}

/** Formata deposito numerico em 4 digitos com zeros a esquerda (ex.: '1' -> '0001'). */
export function normalizarDepositoSap(deposito?: string | null): string {
  const limpo = String(deposito ?? '').trim();
  if (!limpo) return '';
  return /^\d+$/.test(limpo) ? limpo.padStart(4, '0') : limpo.toUpperCase();
}

function normalizarTokensLocalizacao(valor?: string | null): string[] {
  const partes = String(valor ?? '')
    .split(',')
    .map((p) => p.trim().toUpperCase().replace(/\s+/g, ' '))
    .filter(Boolean);
  return Array.from(new Set(partes)).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/** Compara duas localizacoes ignorando caixa, espacos extras e ordem de multiplos enderecos. */
export function localizacoesSaoIguais(locA?: string | null, locB?: string | null): boolean {
  const a = normalizarTokensLocalizacao(locA);
  const b = normalizarTokensLocalizacao(locB);
  if (a.length !== b.length) return false;
  return a.every((item, idx) => item === b[idx]);
}

/**
 * Extrai 1 linha por (material, deposito) presente na ZL0024 hoje cuja localizacao
 * salva no SISTEN seja diferente da localizacao da ZL0024 (incluindo quando no SAP
 * estiver vazia). Itens sem localizacao digitada no SISTEN ou sem saldo hoje ficam fora.
 */
export function extrairDivergenciasLocalizacaoSap(
  itens: ItemConsumivelZl0024[],
  estoqueCompleto: EstoqueItem[],
  opcoes?: OpcoesExtracaoLocalizacaoSap,
): LinhaDivergenciaLocalizacaoSap[] {
  const filtroDepBruto = opcoes?.filtroDeposito;
  if (filtroDepBruto === 'sem_deposito') return [];
  const depositoFiltrado =
    filtroDepBruto && filtroDepBruto !== 'todos'
      ? normalizarDepositoSap(filtroDepBruto)
      : '';

  // Indexa depositos ativos da ZL0024 por material -> deposito -> posicoes no SAP
  const mapaSap = new Map<string, Map<string, Set<string>>>();
  for (const row of estoqueCompleto) {
    const material = String(row.material || '').trim();
    const quantidade = Number(row.quantidade) || 0;
    const deposito = normalizarDepositoSap(row.deposito);
    if (!material || quantidade <= 0 || !deposito) continue;
    if (ehDepositoExcluidoSaldo(deposito) || projetoForaDoCatalogo(material, deposito)) continue;

    let porDeposito = mapaSap.get(material);
    if (!porDeposito) {
      porDeposito = new Map<string, Set<string>>();
      mapaSap.set(material, porDeposito);
    }
    let posicoes = porDeposito.get(deposito);
    if (!posicoes) {
      posicoes = new Set<string>();
      porDeposito.set(deposito, posicoes);
    }
    const pos = String(row.posicao_estoque || '').trim();
    if (pos) posicoes.add(pos);
  }

  const linhas: LinhaDivergenciaLocalizacaoSap[] = [];
  const vistos = new Set<string>();

  for (const item of itens) {
    const locCadastro = (item.item_catalogo?.posicao_estoque ?? '').trim();
    if (!locCadastro) continue;

    const codigoSap = String(item.codigo_sap || '').trim();
    const porDeposito = mapaSap.get(codigoSap);
    if (!porDeposito || porDeposito.size === 0) continue;

    for (const [deposito, posicoesSap] of porDeposito) {
      if (depositoFiltrado && deposito !== depositoFiltrado) continue;

      const chave = `${codigoSap}::${deposito}`;
      if (vistos.has(chave)) continue;

      const locZl0024 = Array.from(posicoesSap)
        .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
        .join(', ');

      if (localizacoesSaoIguais(locCadastro, locZl0024)) continue;

      vistos.add(chave);
      linhas.push({
        codigoSap,
        descricao: (item.descricao || '').trim(),
        locCadastro,
        locZl0024,
        deposito,
      });
    }
  }

  linhas.sort((a, b) => {
    const cmpDep = a.deposito.localeCompare(b.deposito, 'pt-BR', { numeric: true });
    if (cmpDep !== 0) return cmpDep;
    const cmpLoc = a.locCadastro.localeCompare(b.locCadastro, 'pt-BR', { numeric: true });
    if (cmpLoc !== 0) return cmpLoc;
    return a.codigoSap.localeCompare(b.codigoSap, 'pt-BR', { numeric: true });
  });

  return linhas;
}

const limparCelulaTsv = (valor: string): string => valor.replace(/[\t\r\n]+/g, ' ').trim();

const escaparHtml = (valor: string): string =>
  valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Formata as linhas como TSV (colunas separadas por TAB) pronto para Ctrl+V no Excel.
 * Por padrao omite o cabecalho para colar direto abaixo da faixa "Preencher (cole aqui)".
 */
export function formatarTsvLocalizacoesSap(
  linhas: LinhaDivergenciaLocalizacaoSap[],
  incluirCabecalho = false,
): string {
  const matriz: string[][] = incluirCabecalho ? [[...CABECALHO_LOCALIZACAO_SAP]] : [];
  for (const linha of linhas) {
    matriz.push([
      limparCelulaTsv(linha.codigoSap),
      limparCelulaTsv(linha.descricao),
      limparCelulaTsv(linha.locCadastro),
      limparCelulaTsv(linha.locZl0024),
      limparCelulaTsv(linha.deposito),
    ]);
  }
  return matriz.map((cols) => cols.join('\t')).join('\r\n');
}

/**
 * Tabela HTML com `mso-number-format:'\@'` para que ao colar no Excel os zeros
 * a esquerda de Deposito ('0001') e zeros finais de localizacao ('101.070100')
 * nao sejam convertidos em numero.
 */
export function formatarHtmlLocalizacoesSap(linhas: LinhaDivergenciaLocalizacaoSap[]): string {
  const estiloTexto = "mso-number-format:'\\@';";
  const corpo = linhas
    .map((linha) => {
      const celulas = [
        linha.codigoSap,
        linha.descricao,
        linha.locCadastro,
        linha.locZl0024,
        linha.deposito,
      ]
        .map((val) => `<td style="${estiloTexto}">${escaparHtml(limparCelulaTsv(val))}</td>`)
        .join('');
      return `<tr>${celulas}</tr>`;
    })
    .join('');
  return `<table><tbody>${corpo}</tbody></table>`;
}

/** Copia as linhas divergentes prontas para colar no Excel preservando formato texto. */
export async function copiarLocalizacoesSap(
  linhas: LinhaDivergenciaLocalizacaoSap[],
): Promise<void> {
  const tsv = formatarTsvLocalizacoesSap(linhas, false);
  const html = formatarHtmlLocalizacoesSap(linhas);

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return;
    } catch {
      // Fallback para texto puro em navegadores que bloqueiam ClipboardItem HTML.
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(tsv);
    return;
  }

  throw new Error('Area de transferencia indisponivel neste navegador.');
}

// ---------------------------------------------------------------------------
// Geracao do arquivo .xlsx
// ---------------------------------------------------------------------------

const BORDA_FINA = { style: 'thin', color: { rgb: 'CBD5E1' } } as const;
const TODAS_BORDAS = {
  top: BORDA_FINA,
  bottom: BORDA_FINA,
  left: BORDA_FINA,
  right: BORDA_FINA,
};

const ESTILO_CABECALHO = {
  fill: { fgColor: { rgb: '142E59' } },
  font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 10 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: TODAS_BORDAS,
};

function estiloCelula(
  zebra: boolean,
  alinhamento: 'left' | 'center',
  opcoes?: { negrito?: boolean; corFonte?: string },
) {
  return {
    fill: { fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    font: {
      sz: 10,
      bold: Boolean(opcoes?.negrito),
      color: { rgb: opcoes?.corFonte ?? '1E293B' },
    },
    alignment: { horizontal: alinhamento, vertical: 'center' },
    border: TODAS_BORDAS,
  };
}

function celulaTexto(valor: string, estilo: Record<string, unknown>): XLSX.CellObject {
  return { t: 's', v: valor, z: '@', s: estilo };
}

/** Constroi o workbook .xlsx com 5 colunas exatas prontas para copiar e colar no SAP. */
export function construirWorkbookLocalizacoesSap(
  linhas: LinhaDivergenciaLocalizacaoSap[],
): XLSX.WorkBook {
  const ws: XLSX.WorkSheet = {};

  CABECALHO_LOCALIZACAO_SAP.forEach((titulo, colIdx) => {
    const ref = XLSX.utils.encode_cell({ r: 0, c: colIdx });
    ws[ref] = celulaTexto(titulo, ESTILO_CABECALHO);
  });

  let maxDesc = 30;
  let maxLocCad = 24;
  let maxLocSap = 20;

  linhas.forEach((linha, idx) => {
    const r = idx + 1;
    const zebra = idx % 2 === 1;
    maxDesc = Math.max(maxDesc, Math.min(linha.descricao.length + 4, 64));
    maxLocCad = Math.max(maxLocCad, Math.min(linha.locCadastro.length + 4, 38));
    maxLocSap = Math.max(maxLocSap, Math.min(linha.locZl0024.length + 4, 38));

    ws[XLSX.utils.encode_cell({ r, c: 0 })] = celulaTexto(
      linha.codigoSap,
      estiloCelula(zebra, 'center'),
    );
    ws[XLSX.utils.encode_cell({ r, c: 1 })] = celulaTexto(
      linha.descricao,
      estiloCelula(zebra, 'left'),
    );
    ws[XLSX.utils.encode_cell({ r, c: 2 })] = celulaTexto(
      linha.locCadastro,
      estiloCelula(zebra, 'center', { negrito: true, corFonte: '0F2952' }),
    );
    ws[XLSX.utils.encode_cell({ r, c: 3 })] = celulaTexto(
      linha.locZl0024,
      estiloCelula(zebra, 'center', { corFonte: linha.locZl0024 ? '475569' : '94A3B8' }),
    );
    ws[XLSX.utils.encode_cell({ r, c: 4 })] = celulaTexto(
      linha.deposito,
      estiloCelula(zebra, 'center'),
    );
  });

  const ultimaLinhaIdx = linhas.length;
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: ultimaLinhaIdx, c: 4 } });
  ws['!autofilter'] = { ref: `A1:E${ultimaLinhaIdx + 1}` };
  ws['!cols'] = [
    { wch: 14 },
    { wch: maxDesc },
    { wch: maxLocCad },
    { wch: maxLocSap },
    { wch: 12 },
  ];
  ws['!rows'] = [
    { hpt: 28 },
    ...linhas.map(() => ({ hpt: 20 })),
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, ABA_LOCALIZACAO_SAP);
  return wb;
}

/** Gera os bytes finais do .xlsx com congelamento de cabecalho e ajuste de impressao. */
export function gerarBytesXlsxLocalizacoesSap(
  linhas: LinhaDivergenciaLocalizacaoSap[],
): Uint8Array {
  const wb = construirWorkbookLocalizacoesSap(linhas);
  const bruto = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  return aplicarAcabamentoXlsx(bruto, [
    { congelar: { linhas: 1 }, paisagem: true, corAba: 'B45309' },
  ]);
}

/** Dispara o download do .xlsx pronto para atualizacao de localizacoes no SAP. */
export function exportarLocalizacoesSapXlsx(
  linhas: LinhaDivergenciaLocalizacaoSap[],
  nomeArquivo = `atualizacao_localizacao_sap_${dataHojeLocal()}.xlsx`,
): void {
  const bytes = gerarBytesXlsxLocalizacoesSap(linhas);
  baixarXlsx(bytes, nomeArquivo);
}
