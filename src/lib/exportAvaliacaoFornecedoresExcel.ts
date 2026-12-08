/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Exportação Excel (.xlsx com estilos) da Avaliação de Fornecedores:
 *  - `montarWorkbookFrm0013` / `exportarExcelFrm0013`: modelo oficial
 *    FRM.SUP-0013 (Rev. 06) — Lista de Avaliação de Desempenho de Fornecedores.
 *  - `montarWorkbookRelatorioRespostas` / `exportarExcelRelatorioRespostas`:
 *    Relatório consolidado das respostas (Resumo por questão, aba Materiais
 *    FRM.SUP-0005, aba Serviços FRM.SUP-0003 e Detalhamento linha a linha).
 */

import * as XLSX from 'xlsx-js-style';
import {
  FRM_SUP_0003,
  FRM_SUP_0005,
  META_FRM,
  criteriosDoFrm,
  questoesDoFrm,
  type TipoAvaliacaoFrm,
} from './avaliacaoFornecedores';
import type { RelatorioFrm0013, RelatorioRespostas } from './avaliacaoFornecedoresRelatorio';
import { dataHojeLocal } from './dataLocal';

const BORDA_FINA = { style: 'thin', color: { rgb: 'CBD5E1' } } as const;
const BORDA_ESCURA = { style: 'thin', color: { rgb: '0F2952' } } as const;
const TODAS_BORDAS = { top: BORDA_FINA, bottom: BORDA_FINA, left: BORDA_FINA, right: BORDA_FINA };

const E_TITULO = {
  fill: { fgColor: { rgb: '0F2952' } },
  font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 13 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: { top: BORDA_ESCURA, bottom: BORDA_ESCURA, left: BORDA_ESCURA, right: BORDA_ESCURA },
};

const E_FORM_CODE = {
  fill: { fgColor: { rgb: 'E2E8F0' } },
  font: { color: { rgb: '0F2952' }, bold: true, sz: 9 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: { top: BORDA_ESCURA, bottom: BORDA_ESCURA, left: BORDA_ESCURA, right: BORDA_ESCURA },
};

const E_CABECALHO = {
  fill: { fgColor: { rgb: '142E59' } },
  font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 10 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: TODAS_BORDAS,
};

const E_META = {
  fill: { fgColor: { rgb: 'F1F5F9' } },
  font: { color: { rgb: '0F2952' }, bold: true, sz: 9 },
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
  border: TODAS_BORDAS,
};

const E_TEXTO = {
  font: { sz: 9, color: { rgb: '1E293B' } },
  alignment: { horizontal: 'left', vertical: 'top', wrapText: true },
  border: TODAS_BORDAS,
};

const E_CENTRO = {
  ...E_TEXTO,
  alignment: { horizontal: 'center', vertical: 'top', wrapText: true },
};

const E_NUM = {
  ...E_TEXTO,
  alignment: { horizontal: 'right', vertical: 'top' },
  numFmt: '#,##0',
};

const E_PCT = {
  ...E_TEXTO,
  alignment: { horizontal: 'right', vertical: 'top' },
  numFmt: '0.0%',
};

const E_SECAO = {
  fill: { fgColor: { rgb: 'DBEAFE' } },
  font: { bold: true, sz: 10, color: { rgb: '0F2952' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_TOTAL = {
  fill: { fgColor: { rgb: 'E2E8F0' } },
  font: { bold: true, sz: 9, color: { rgb: '0F2952' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_TOTAL_NUM = { ...E_TOTAL, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '#,##0' };
const E_TOTAL_PCT = { ...E_TOTAL, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '0.0%' };

function estiloResultado(classificacao: string) {
  if (classificacao === 'POSITIVA') {
    return {
      ...E_CENTRO,
      fill: { fgColor: { rgb: 'DCFCE7' } },
      font: { bold: true, sz: 9, color: { rgb: '166534' } },
    };
  }
  if (classificacao === 'REGULAR') {
    return {
      ...E_CENTRO,
      fill: { fgColor: { rgb: 'FEF3C7' } },
      font: { bold: true, sz: 9, color: { rgb: '92400E' } },
    };
  }
  return {
    ...E_CENTRO,
    fill: { fgColor: { rgb: 'FEE2E2' } },
    font: { bold: true, sz: 9, color: { rgb: '991B1B' } },
  };
}

type Celula = { v: string | number | null; s: object };

function escreverLinha(ws: XLSX.WorkSheet, r: number, celulas: Celula[]) {
  celulas.forEach((c, col) => {
    const ref = XLSX.utils.encode_cell({ r, c: col });
    if (c.v === null || c.v === '') {
      ws[ref] = { t: 's', v: '', s: c.s };
    } else if (typeof c.v === 'number') {
      ws[ref] = { t: 'n', v: c.v, s: c.s };
    } else {
      ws[ref] = { t: 's', v: c.v, s: c.s };
    }
  });
}

function finalizarAba(
  ws: XLSX.WorkSheet,
  totalLinhas: number,
  larguras: number[],
  merges: XLSX.Range[] = [],
  alturas: { hpt?: number }[] = [],
) {
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(0, totalLinhas - 1), c: Math.max(0, larguras.length - 1) },
  });
  ws['!cols'] = larguras.map(wch => ({ wch }));
  if (merges.length > 0) ws['!merges'] = merges;
  if (alturas.length > 0) ws['!rows'] = alturas;
}

const fmtData = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');

// ---------------------------------------------------------------------------
// 1. Modelo FRM.SUP-0013 (Rev. 06)
// ---------------------------------------------------------------------------

export function montarWorkbookFrm0013(relatorio: RelatorioFrm0013): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const alturas: { hpt?: number }[] = [];
  const { resumo, linhas } = relatorio;

  // Linha 0-1: Cabeçalho oficial FRM.SUP-0013 (7 colunas: A..G)
  escreverLinha(ws, 0, [
    { v: 'TEN — TORRES EÓLICAS DO NORDESTE', s: E_FORM_CODE },
    { v: 'LISTA DE AVALIAÇÃO\nDESEMPENHO FORNECEDORES', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: `${relatorio.formCode}\n${relatorio.revisao}\nData.: ${relatorio.dataRevisao}`, s: E_FORM_CODE },
    { v: '', s: E_FORM_CODE },
  ]);
  escreverLinha(ws, 1, [
    { v: '', s: E_FORM_CODE },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_FORM_CODE },
    { v: '', s: E_FORM_CODE },
  ]);
  merges.push(
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
    { s: { r: 0, c: 1 }, e: { r: 1, c: 4 } },
    { s: { r: 0, c: 5 }, e: { r: 1, c: 6 } },
  );
  alturas[0] = { hpt: 24 };
  alturas[1] = { hpt: 24 };

  // Linha 2: espaçamento + Quadro resumo (alinhado à direita nas colunas D..F como na planilha)
  // Linha 3: cabeçalho do resumo
  escreverLinha(ws, 3, [
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: 'Resultado', s: E_CABECALHO },
    { v: 'Qtd.', s: E_CABECALHO },
    { v: '%', s: E_CABECALHO },
    { v: '', s: { font: { sz: 9 } } },
  ]);
  escreverLinha(ws, 4, [
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: 'Positivo', s: estiloResultado('POSITIVA') },
    { v: resumo.positivo.qtd, s: E_NUM },
    { v: resumo.positivo.pct, s: E_PCT },
    { v: '', s: { font: { sz: 9 } } },
  ]);
  escreverLinha(ws, 5, [
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: 'Regular', s: estiloResultado('REGULAR') },
    { v: resumo.regular.qtd, s: E_NUM },
    { v: resumo.regular.pct, s: E_PCT },
    { v: '', s: { font: { sz: 9 } } },
  ]);
  escreverLinha(ws, 6, [
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: 'Negativo', s: estiloResultado('NEGATIVA') },
    { v: resumo.negativo.qtd, s: E_NUM },
    { v: resumo.negativo.pct, s: E_PCT },
    { v: '', s: { font: { sz: 9 } } },
  ]);
  escreverLinha(ws, 7, [
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: '', s: { font: { sz: 9 } } },
    { v: 'Total', s: E_TOTAL },
    { v: resumo.total.qtd, s: E_TOTAL_NUM },
    { v: resumo.total.pct, s: E_TOTAL_PCT },
    { v: '', s: { font: { sz: 9 } } },
  ]);

  // Linha 9: Barra meta (Monitorar - PO.SUP-0003 / PO.SUP-0005 | Última atualização | Unidade: 1130)
  escreverLinha(ws, 9, [
    { v: relatorio.procedimento, s: E_META },
    { v: '', s: E_META },
    { v: '', s: E_META },
    { v: `Última atualização: ${fmtData(relatorio.ultimaAtualizacao)}`, s: E_META },
    { v: '', s: E_META },
    { v: `Unidade: ${relatorio.unidade}`, s: { ...E_META, alignment: { horizontal: 'right', vertical: 'center' } } },
    { v: '', s: E_META },
  ]);
  merges.push(
    { s: { r: 9, c: 0 }, e: { r: 9, c: 2 } },
    { s: { r: 9, c: 3 }, e: { r: 9, c: 4 } },
    { s: { r: 9, c: 5 }, e: { r: 9, c: 6 } },
  );
  alturas[9] = { hpt: 20 };

  // Linha 11: Cabeçalho da tabela principal (exatamente as 7 colunas do FRM.SUP-0013)
  let r = 11;
  escreverLinha(ws, r, [
    { v: 'Sap.Fornecedor', s: E_CABECALHO },
    { v: 'Fornecedor', s: E_CABECALHO },
    { v: 'Classe', s: E_CABECALHO },
    { v: 'Resultado', s: E_CABECALHO },
    { v: 'Ação Planejada', s: E_CABECALHO },
    { v: 'Justificativa', s: E_CABECALHO },
    { v: 'Plano de Ação', s: E_CABECALHO },
  ]);
  alturas[r] = { hpt: 24 };
  r++;

  for (const l of linhas) {
    escreverLinha(ws, r, [
      { v: l.sapFornecedor, s: E_CENTRO },
      { v: l.fornecedor, s: E_TEXTO },
      { v: l.classe, s: E_CENTRO },
      { v: l.resultado, s: estiloResultado(l.classificacao) },
      { v: l.acaoPlanejada, s: E_TEXTO },
      { v: l.justificativa, s: E_TEXTO },
      { v: l.planoAcao, s: E_TEXTO },
    ]);
    r++;
  }

  finalizarAba(ws, r, [16, 36, 14, 15, 26, 38, 42], merges, alturas);
  XLSX.utils.book_append_sheet(wb, ws, 'FRM.SUP-0013');
  return wb;
}

export function exportarExcelFrm0013(relatorio: RelatorioFrm0013): void {
  const wb = montarWorkbookFrm0013(relatorio);
  const nome = `FRM-SUP-0013-Avaliacao-Fornecedores-${dataHojeLocal()}.xlsx`;
  XLSX.writeFile(wb, nome);
}

// ---------------------------------------------------------------------------
// 2. Relatório das Respostas (Multi-abas)
// ---------------------------------------------------------------------------

function montarAbaMatrizTipo(relatorio: RelatorioRespostas, tipo: TipoAvaliacaoFrm): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  const criterios = criteriosDoFrm(tipo);
  const questoes = questoesDoFrm(tipo);
  const linhasTipo = relatorio.linhas.filter(l => l.avaliacao.tipo === tipo);

  const cabecalhos = [
    'Código',
    'Data',
    'SAP',
    'Fornecedor',
    'CNPJ',
    'Período (meses)',
    'Resp. Avaliação',
    'Nota Final',
    'Resultado',
    'Ação Planejada',
    ...criterios.map(c => `${c.rotuloCurto} (${Math.round(c.peso * 100)}%)`),
    ...questoes.flatMap(q => [`Q${q.id} — ${q.texto}`, `Q${q.id} Justificativa`]),
    'Justificativa Final',
    'Plano de Desenvolvimento',
  ];

  let r = 0;
  escreverLinha(ws, r++, cabecalhos.map(v => ({ v, s: E_CABECALHO })));

  for (const item of linhasTipo) {
    const a = item.avaliacao;
    const mapaResp = new Map(item.respostas.map(x => [x.questaoId, x]));
    const cls = a.classificacao;
    escreverLinha(ws, r++, [
      { v: a.codigo || '-', s: E_CENTRO },
      { v: fmtData(a.data_avaliacao), s: E_CENTRO },
      { v: a.fornecedor_codigo || '-', s: E_CENTRO },
      { v: a.fornecedor_nome, s: E_TEXTO },
      { v: a.fornecedor_cnpj || '-', s: E_CENTRO },
      { v: a.periodo_meses, s: E_NUM },
      { v: a.resp_avaliacao || a.criado_por_nome || '-', s: E_TEXTO },
      { v: a.nota_final, s: E_PCT },
      { v: item.resultado, s: estiloResultado(cls) },
      { v: item.acaoPlanejada, s: E_TEXTO },
      ...criterios.map(c => ({ v: a.notas_criterio?.[c.id] ?? 0, s: E_PCT })),
      ...questoes.flatMap(q => {
        const det = mapaResp.get(q.id);
        return [
          { v: det?.rotuloOpcao || 'Sem resposta', s: E_CENTRO },
          { v: det?.justificativa || '', s: E_TEXTO },
        ];
      }),
      { v: a.justificativa_final || '', s: E_TEXTO },
      { v: item.planoResumo, s: E_TEXTO },
    ]);
  }

  const larguras = [
    16, 12, 14, 34, 18, 12, 22, 12, 13, 24,
    ...criterios.map(() => 13),
    ...questoes.flatMap(() => [18, 24]),
    34, 38,
  ];
  finalizarAba(ws, r, larguras, [], [{ hpt: 32 }]);
  return ws;
}

export function montarWorkbookRelatorioRespostas(relatorio: RelatorioRespostas): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // --- Aba 1: Resumo por questão ---
  const wsResumo: XLSX.WorkSheet = {};
  const mergesResumo: XLSX.Range[] = [];
  let r = 0;

  escreverLinha(wsResumo, r, [
    { v: 'RELATÓRIO DE RESPOSTAS — CONSOLIDADO POR QUESTÃO', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
    { v: '', s: E_TITULO },
  ]);
  mergesResumo.push({ s: { r, c: 0 }, e: { r, c: 6 } });
  r += 2;

  for (const tipo of ['MATERIAIS', 'SERVICOS'] as TipoAvaliacaoFrm[]) {
    const meta = META_FRM[tipo];
    const qs = relatorio.resumoPorTipo[tipo];
    escreverLinha(wsResumo, r, [
      { v: `${meta.rotuloCurto} — ${meta.codigoForm}`, s: E_SECAO },
      { v: '', s: E_SECAO },
      { v: '', s: E_SECAO },
      { v: '', s: E_SECAO },
      { v: '', s: E_SECAO },
      { v: '', s: E_SECAO },
      { v: '', s: E_SECAO },
    ]);
    mergesResumo.push({ s: { r, c: 0 }, e: { r, c: 6 } });
    r++;

    escreverLinha(wsResumo, r++, [
      { v: 'Questão', s: E_CABECALHO },
      { v: 'Critério', s: E_CABECALHO },
      { v: 'Enunciado', s: E_CABECALHO },
      { v: 'Respondidas', s: E_CABECALHO },
      { v: 'Atendimento (%)', s: E_CABECALHO },
      { v: 'Negativas', s: E_CABECALHO },
      { v: 'Distribuição das opções', s: E_CABECALHO },
    ]);

    for (const q of qs) {
      escreverLinha(wsResumo, r++, [
        { v: q.questaoId, s: E_CENTRO },
        { v: q.criterioTitulo, s: E_TEXTO },
        { v: q.texto, s: E_TEXTO },
        { v: q.respondidas, s: E_NUM },
        { v: q.taxaAtendimento ?? null, s: E_PCT },
        { v: q.negativas, s: E_NUM },
        { v: q.contagemOpcoes.map(o => `${o.rotulo}: ${o.qtd}`).join(' | '), s: E_TEXTO },
      ]);
    }
    r++;
  }
  finalizarAba(wsResumo, r, [10, 26, 56, 13, 15, 12, 38], mergesResumo);
  XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo Questões');

  // --- Aba 2 e 3: Matrizes por formulário ---
  if (relatorio.linhas.some(l => l.avaliacao.tipo === 'MATERIAIS') || relatorio.linhas.length === 0) {
    XLSX.utils.book_append_sheet(wb, montarAbaMatrizTipo(relatorio, 'MATERIAIS'), 'FRM.SUP-0005 Materiais');
  }
  if (relatorio.linhas.some(l => l.avaliacao.tipo === 'SERVICOS') || relatorio.linhas.length === 0) {
    XLSX.utils.book_append_sheet(wb, montarAbaMatrizTipo(relatorio, 'SERVICOS'), 'FRM.SUP-0003 Serviços');
  }

  // --- Aba 4: Detalhamento tabular (1 linha por resposta — ideal para tabela dinâmica) ---
  const wsDet: XLSX.WorkSheet = {};
  let rd = 0;
  escreverLinha(wsDet, rd++, [
    { v: 'Código', s: E_CABECALHO },
    { v: 'Data', s: E_CABECALHO },
    { v: 'Formulário', s: E_CABECALHO },
    { v: 'Classe', s: E_CABECALHO },
    { v: 'SAP', s: E_CABECALHO },
    { v: 'Fornecedor', s: E_CABECALHO },
    { v: 'Nota Final', s: E_CABECALHO },
    { v: 'Resultado', s: E_CABECALHO },
    { v: 'Ação Planejada', s: E_CABECALHO },
    { v: 'Critério', s: E_CABECALHO },
    { v: 'Questão', s: E_CABECALHO },
    { v: 'Pergunta', s: E_CABECALHO },
    { v: 'Resposta', s: E_CABECALHO },
    { v: 'Nota Questão', s: E_CABECALHO },
    { v: 'Justificativa', s: E_CABECALHO },
  ]);

  for (const item of relatorio.linhas) {
    const a = item.avaliacao;
    for (const q of item.respostas) {
      escreverLinha(wsDet, rd++, [
        { v: a.codigo || '-', s: E_CENTRO },
        { v: fmtData(a.data_avaliacao), s: E_CENTRO },
        { v: item.codigoForm, s: E_CENTRO },
        { v: item.classe, s: E_CENTRO },
        { v: a.fornecedor_codigo || '-', s: E_CENTRO },
        { v: a.fornecedor_nome, s: E_TEXTO },
        { v: a.nota_final, s: E_PCT },
        { v: item.resultado, s: estiloResultado(a.classificacao) },
        { v: item.acaoPlanejada, s: E_TEXTO },
        { v: q.criterioRotulo, s: E_TEXTO },
        { v: q.questaoId, s: E_CENTRO },
        { v: q.texto, s: E_TEXTO },
        { v: q.rotuloOpcao, s: E_CENTRO },
        { v: q.nota ?? null, s: E_PCT },
        { v: q.justificativa, s: E_TEXTO },
      ]);
    }
  }
  finalizarAba(wsDet, rd, [15, 12, 14, 12, 14, 32, 12, 12, 24, 16, 10, 48, 18, 12, 34]);
  XLSX.utils.book_append_sheet(wb, wsDet, 'Detalhamento');

  // Referência para evitar tree-shaking acidental em tipos
  void FRM_SUP_0005;
  void FRM_SUP_0003;
  return wb;
}

export function exportarExcelRelatorioRespostas(relatorio: RelatorioRespostas): void {
  const wb = montarWorkbookRelatorioRespostas(relatorio);
  const nome = `Relatorio-Respostas-Fornecedores-${dataHojeLocal()}.xlsx`;
  XLSX.writeFile(wb, nome);
}
