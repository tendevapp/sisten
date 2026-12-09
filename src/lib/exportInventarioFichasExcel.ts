/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Exportação Excel (.xlsx com estilos e fórmulas) do Inventário Cíclico por
 * Duplas (FRM.ALM-0015). Abas, na ordem de uso:
 *  - `Instruções`: o que tem em cada aba, passo a passo, cores e cuidados;
 *  - `Resumo Duplas`: quem conta o quê e o andamento de cada dupla (puxado das
 *    fichas), com link para a aba da dupla;
 *  - `Ficha Dupla <A, B...>`: na mesma ordem física da ficha impressa em PDF,
 *    com saldo ZL0024, células laranja para digitar as 3 contagens e fórmulas
 *    de STATUS (OK / Ñ OK), RESULTADO / AÇÃO, AJUSTE SISTEMA e VALOR ACERTO R$;
 *  - `INVENTÁRIO TEN`: modelo oficial consolidado (colunas B..P) vinculado por
 *    fórmulas às fichas de cada dupla;
 *  - `ZL0024`: base consolidada de referência (Stock UL, UMB, PMM, Val.Total).
 *
 * Padrão visual do SISTEN (mesmo da Avaliação de Fornecedores): faixa de título
 * azul-marinho com o código do formulário à direita, linha de metadados,
 * cabeçalho azul e totais em cinza. Congelar cabeçalho, impressão em paisagem,
 * validação da digitação e cores de STATUS entram por `xlsxAcabamento.ts`.
 */

import * as XLSX from 'xlsx-js-style';
import { dataHojeLocal } from './dataLocal';
import { FORM_CODIGO_INVENTARIO } from './inventarioCiclico';
import { formatarHorasEstimadas, type FichaDupla, type PacoteFichasDuplas } from './inventarioFichasDuplas';
import { aplicarAcabamentoXlsx, baixarXlsx, type AcabamentoAba, type DestaqueCondicional } from './xlsxAcabamento';

export interface MetadadosExportacaoFichas {
  codigoInventario?: string;
  data?: string;
  responsavel?: string;
  observacao?: string;
  preencherContagensExistentes?: boolean;
}

export const ABA_INSTRUCOES = 'Instruções';
export const ABA_RESUMO = 'Resumo Duplas';
export const ABA_INVENTARIO_TEN = 'INVENTÁRIO TEN';
export const ABA_ZL0024 = 'ZL0024';

// ---------------------------------------------------------------------------
// Paleta e estilos
// ---------------------------------------------------------------------------

const AZUL_MARINHO = '0F2952';
const AZUL_CABECALHO = '142E59';
const LARANJA_DIGITACAO = 'B45309';
const LARANJA_CLARO = 'FFFBEB';
const CINZA_TOTAL = 'E2E8F0';
const CINZA_META = 'F1F5F9';
const TEXTO = '1E293B';
const TEXTO_SECUNDARIO = '475569';

const COR_ABA = {
  instrucoes: AZUL_MARINHO,
  resumo: '2563EB',
  ficha: 'D97706',
  inventario: AZUL_MARINHO,
  base: '64748B',
};

const BORDA_FINA = { style: 'thin', color: { rgb: 'CBD5E1' } } as const;
const BORDA_ESCURA = { style: 'thin', color: { rgb: AZUL_MARINHO } } as const;
const BORDA_DIGITACAO = { style: 'thin', color: { rgb: 'D97706' } } as const;
const TODAS_BORDAS = { top: BORDA_FINA, bottom: BORDA_FINA, left: BORDA_FINA, right: BORDA_FINA };
const BORDAS_ESCURAS = { top: BORDA_ESCURA, bottom: BORDA_ESCURA, left: BORDA_ESCURA, right: BORDA_ESCURA };

const FMT_QTD = 'General';
const FMT_AJUSTE = '+General;[Red]-General;0';
const FMT_MOEDA = '#,##0.00';
const FMT_MOEDA_SINAL = '#,##0.00;[Red]-#,##0.00;0.00';

const E_TITULO = {
  fill: { fgColor: { rgb: AZUL_MARINHO } },
  font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 13 },
  alignment: { horizontal: 'left', vertical: 'center', indent: 1 },
  border: BORDAS_ESCURAS,
};

const E_FORM_CODE = {
  fill: { fgColor: { rgb: CINZA_TOTAL } },
  font: { color: { rgb: AZUL_MARINHO }, bold: true, sz: 9 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: BORDAS_ESCURAS,
};

const E_META = {
  fill: { fgColor: { rgb: CINZA_META } },
  font: { color: { rgb: AZUL_MARINHO }, bold: true, sz: 9 },
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true, indent: 1 },
  border: TODAS_BORDAS,
};

const E_SECAO = {
  fill: { fgColor: { rgb: 'DBEAFE' } },
  font: { bold: true, sz: 10, color: { rgb: AZUL_MARINHO } },
  alignment: { horizontal: 'left', vertical: 'center', indent: 1 },
  border: TODAS_BORDAS,
};

const E_CABECALHO = {
  fill: { fgColor: { rgb: AZUL_CABECALHO } },
  font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 9 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: TODAS_BORDAS,
};

const E_CABECALHO_DIGITACAO = {
  ...E_CABECALHO,
  fill: { fgColor: { rgb: LARANJA_DIGITACAO } },
};

const E_TEXTO = {
  font: { sz: 9, color: { rgb: TEXTO } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_TEXTO_QUEBRA = {
  ...E_TEXTO,
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
};

const E_CODIGO = {
  font: { sz: 9, bold: true, color: { rgb: AZUL_MARINHO } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_LINK = {
  font: { sz: 9, bold: true, underline: true, color: { rgb: '1D4ED8' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_CENTRO = {
  font: { sz: 9, color: { rgb: TEXTO } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_CENTRO_BOLD = {
  font: { sz: 9, bold: true, color: { rgb: AZUL_MARINHO } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_QTD = {
  font: { sz: 9, color: { rgb: TEXTO } },
  alignment: { horizontal: 'right', vertical: 'center' },
  numFmt: FMT_QTD,
  border: TODAS_BORDAS,
};

const E_AJUSTE = { ...E_QTD, font: { sz: 9, bold: true, color: { rgb: TEXTO } }, numFmt: FMT_AJUSTE };

const E_DIGITACAO = {
  fill: { fgColor: { rgb: LARANJA_CLARO } },
  font: { sz: 10, bold: true, color: { rgb: TEXTO } },
  alignment: { horizontal: 'right', vertical: 'center' },
  numFmt: FMT_QTD,
  border: { top: BORDA_DIGITACAO, bottom: BORDA_DIGITACAO, left: BORDA_DIGITACAO, right: BORDA_DIGITACAO },
};

const E_MOEDA = {
  font: { sz: 9, color: { rgb: TEXTO } },
  alignment: { horizontal: 'right', vertical: 'center' },
  numFmt: FMT_MOEDA,
  border: TODAS_BORDAS,
};

const E_MOEDA_SINAL = { ...E_MOEDA, font: { sz: 9, bold: true, color: { rgb: TEXTO } }, numFmt: FMT_MOEDA_SINAL };

const E_PCT = { ...E_QTD, numFmt: '0%' };

// Previsão em horas: a célula guarda a duração (fração do dia) e mostra "2h15";
// assim o total do Resumo soma direto, inclusive acima de 24h.
const FMT_HORAS = '[h]"h"mm';
const E_HORAS = { ...E_QTD, numFmt: FMT_HORAS };
const duracaoExcel = (minutos: number) => Math.max(0, Math.round(minutos)) / 1440;

const E_TOTAL_ROTULO = {
  fill: { fgColor: { rgb: CINZA_TOTAL } },
  font: { sz: 10, bold: true, color: { rgb: AZUL_MARINHO } },
  alignment: { horizontal: 'right', vertical: 'center' },
  border: BORDAS_ESCURAS,
};

const E_TOTAL_NUM = { ...E_TOTAL_ROTULO, numFmt: FMT_QTD };
const E_TOTAL_PCT = { ...E_TOTAL_ROTULO, numFmt: '0%' };
const E_TOTAL_HORAS = { ...E_TOTAL_ROTULO, numFmt: FMT_HORAS };
const E_TOTAL_MOEDA = { ...E_TOTAL_ROTULO, numFmt: FMT_MOEDA_SINAL };

const E_KPI_ROTULO = {
  fill: { fgColor: { rgb: 'F8FAFC' } },
  font: { sz: 8, bold: true, color: { rgb: TEXTO_SECUNDARIO } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: TODAS_BORDAS,
};

const E_KPI_VALOR = {
  fill: { fgColor: { rgb: 'EFF6FF' } },
  font: { sz: 11, bold: true, color: { rgb: AZUL_MARINHO } },
  alignment: { horizontal: 'center', vertical: 'center' },
  numFmt: FMT_QTD,
  border: TODAS_BORDAS,
};

const E_DICA = {
  fill: { fgColor: { rgb: LARANJA_CLARO } },
  font: { sz: 9, color: { rgb: '92400E' } },
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true, indent: 1 },
  border: { top: BORDA_DIGITACAO, bottom: BORDA_DIGITACAO, left: BORDA_DIGITACAO, right: BORDA_DIGITACAO },
};

// Instruções
const E_PASSO_NUM = {
  fill: { fgColor: { rgb: AZUL_CABECALHO } },
  font: { sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: TODAS_BORDAS,
};
const E_PASSO_TITULO = {
  font: { sz: 10, bold: true, color: { rgb: AZUL_MARINHO } },
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true, indent: 1 },
  border: TODAS_BORDAS,
};
const E_PASSO_TEXTO = {
  font: { sz: 10, color: { rgb: TEXTO } },
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true, indent: 1 },
  border: TODAS_BORDAS,
};

// Cores do STATUS / RESULTADO (também usadas na legenda das Instruções).
const VERDE = { fundo: 'DCFCE7', fonte: '166534' };
const VERMELHO = { fundo: 'FEE2E2', fonte: '991B1B' };
const AMARELO = { fundo: 'FEF3C7', fonte: '92400E' };

const amostra = (cor: { fundo: string; fonte: string }) => ({
  fill: { fgColor: { rgb: cor.fundo } },
  font: { sz: 10, bold: true, color: { rgb: cor.fonte } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: TODAS_BORDAS,
});

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

function formatarDataBR(iso?: string): string {
  const base = (iso || dataHojeLocal()).slice(0, 10);
  const partes = base.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : base;
}

export function nomeAbaFichaDupla(codigoDupla: string): string {
  return `Ficha Dupla ${codigoDupla}`.slice(0, 31);
}

const refAba = (aba: string) => `'${aba.replace(/'/g, "''")}'`;
const linkAba = (aba: string, celula = 'A1') => ({ Target: `#${refAba(aba)}!${celula}`, Tooltip: `Abrir a aba ${aba}` });

function setCell(ws: XLSX.WorkSheet, col: number, row1Based: number, cell: XLSX.CellObject) {
  const addr = XLSX.utils.encode_cell({ c: col, r: row1Based - 1 });
  ws[addr] = cell;
}

/** Preenche de `c0` a `c1` (inclusive) com o mesmo estilo — borda e fundo de célula mesclada. */
function faixa(ws: XLSX.WorkSheet, row1Based: number, c0: number, c1: number, valor: string, estilo: object) {
  setCell(ws, c0, row1Based, { t: 's', v: valor, s: estilo });
  for (let c = c0 + 1; c <= c1; c++) setCell(ws, c, row1Based, { t: 's', v: '', s: estilo });
}

const mesclar = (r1: number, c0: number, c1: number, r2 = r1) => ({ s: { r: r1 - 1, c: c0 }, e: { r: r2 - 1, c: c1 } });

/**
 * Cabeçalho padrão SISTEN: linha 1 com o título (de `c0` até `cCodigo - 1`) e o
 * código do formulário (de `cCodigo` até `cFim`); linha 2 com os metadados.
 */
function cabecalhoPadrao(
  ws: XLSX.WorkSheet,
  merges: XLSX.Range[],
  p: { c0: number; cCodigo: number; cFim: number; titulo: string; meta: string; linha?: number },
) {
  const l = p.linha ?? 1;
  faixa(ws, l, p.c0, p.cCodigo - 1, p.titulo, E_TITULO);
  faixa(ws, l, p.cCodigo, p.cFim, `${FORM_CODIGO_INVENTARIO}\nSISTEN · Almoxarifado`, E_FORM_CODE);
  faixa(ws, l + 1, p.c0, p.cFim, p.meta, E_META);
  merges.push(mesclar(l, p.c0, p.cCodigo - 1), mesclar(l, p.cCodigo, p.cFim), mesclar(l + 1, p.c0, p.cFim));
}

function finalizarRange(ws: XLSX.WorkSheet, maxCol: number, maxRow1Based: number) {
  ws['!ref'] = XLSX.utils.encode_range({
    s: { c: 0, r: 0 },
    e: { c: Math.max(0, maxCol), r: Math.max(0, maxRow1Based - 1) },
  });
  ws['!margins'] = { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 };
}

function pmmFormulaLiteral(pmm: number): string {
  if (!Number.isFinite(pmm) || pmm <= 0) return '0';
  return String(Math.round(pmm * 1_000_000) / 1_000_000);
}

function metaComum(meta: MetadadosExportacaoFichas, extras: (string | false | undefined)[] = []): string {
  return [
    meta.codigoInventario ? `Inventário: ${meta.codigoInventario}` : '',
    `Data: ${formatarDataBR(meta.data)}`,
    meta.responsavel ? `Responsável: ${meta.responsavel}` : '',
    ...extras,
  ].filter(Boolean).join('   |   ');
}

// ---------------------------------------------------------------------------
// Aba: Ficha Dupla X
// ---------------------------------------------------------------------------

/** Linha do cabeçalho da tabela e primeira linha de dados das fichas. */
export const FICHA_LINHA_CABECALHO = 5;
export const FICHA_PRIMEIRA_LINHA = 6;

interface AbaMontada {
  ws: XLSX.WorkSheet;
  acabamento: AcabamentoAba;
  /** Linhas repetidas no topo de cada página impressa (ex.: `$5:$5`). */
  titulosImpressao?: string;
}

function montarAbaFichaDupla(
  ficha: FichaDupla,
  meta: MetadadosExportacaoFichas,
  mapaVinculoMaster: Map<string, { aba: string; linha: number }>,
): AbaMontada {
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const nomeAba = nomeAbaFichaDupla(ficha.dupla.codigo);
  const preencherContagens = meta.preencherContagensExistentes ?? true;
  const ULT = 17; // coluna R

  cabecalhoPadrao(ws, merges, {
    c0: 0,
    cCodigo: 15,
    cFim: ULT,
    titulo: `FICHA DE CONTAGEM E DIGITAÇÃO — ${ficha.dupla.rotulo.toUpperCase()}${meta.codigoInventario ? ` · ${meta.codigoInventario}` : ''}`,
    meta: metaComum(meta, [
      `Roteiro: ${ficha.areasResumo}`,
      `Itens: ${ficha.totalItens}`,
      `Tempo est.: ~${formatarHorasEstimadas(ficha.esforcoEstimadoMin)}`,
      ficha.duplaRecontagem ? `Recontagem (Dupla 2): Dupla ${ficha.duplaRecontagem}` : '',
    ]),
  });

  const ini = FICHA_PRIMEIRA_LINHA;
  const fim = Math.max(ini, ini + ficha.itens.length - 1);
  const temItens = ficha.itens.length > 0;

  // Linhas 3 e 4: indicadores da ficha (A4, C4, E4, G4 e I4 são lidos pelo Resumo).
  const kpis: { col: number; ate: number; rotulo: string; formula: string; estilo?: object }[] = [
    { col: 0, ate: 1, rotulo: 'ITENS NA FICHA', formula: `COUNTA(E${ini}:E${fim})` },
    { col: 2, ate: 3, rotulo: 'DIGITADOS', formula: `COUNTIF(N${ini}:N${fim},"?*")` },
    { col: 4, ate: 5, rotulo: 'OK (BATERAM)', formula: `COUNTIF(N${ini}:N${fim},"OK")` },
    { col: 6, ate: 7, rotulo: 'Ñ OK (DIVERGENTES)', formula: `COUNTIF(N${ini}:N${fim},"Ñ OK")` },
    { col: 8, ate: 10, rotulo: 'VALOR ACERTO (R$)', formula: `SUM(R${ini}:R${fim})`, estilo: { ...E_KPI_VALOR, numFmt: FMT_MOEDA_SINAL } },
  ];
  for (const k of kpis) {
    faixa(ws, 3, k.col, k.ate, k.rotulo, E_KPI_ROTULO);
    const estilo = k.estilo ?? E_KPI_VALOR;
    setCell(ws, k.col, 4, temItens
      ? { t: 'n', v: k.col === 0 ? ficha.itens.length : 0, f: k.formula, s: estilo }
      : { t: 'n', v: 0, s: estilo });
    for (let c = k.col + 1; c <= k.ate; c++) setCell(ws, c, 4, { t: 's', v: '', s: estilo });
    merges.push(mesclar(3, k.col, k.ate), mesclar(4, k.col, k.ate));
  }
  faixa(ws, 3, 11, ULT, 'Digite só nas colunas laranja (1ª, 2ª e 3ª CONTAGEM), na linha do mesmo Item da ficha impressa. '
    + 'STATUS, RESULTADO / AÇÃO, AJUSTE e VALOR são calculados. Não insira nem apague linhas.', E_DICA);
  for (let c = 11; c <= ULT; c++) setCell(ws, c, 4, { t: 's', v: '', s: E_DICA });
  merges.push(mesclar(3, 11, ULT, 4));

  // Linha 5: cabeçalho da tabela.
  const cabecalhos = [
    'Item',
    'Posição (ZL0024)',
    'Localização no Galpão',
    'Dep.',
    'Material',
    'TxtBreveMaterial',
    'UMB',
    'Stock UL (Dep)',
    'Dupla 1',
    'Dupla 2',
    '1ª\nCONTAGEM',
    '2ª\nCONTAGEM',
    '3ª\nCONTAGEM',
    'STATUS',
    'RESULTADO / AÇÃO',
    'AJUSTE SISTEMA',
    'VALOR TOTAL EM ESTOQUE R$',
    'VALOR ACERTO R$',
  ];
  cabecalhos.forEach((h, col) => {
    const ehDigitacao = col >= 10 && col <= 12;
    setCell(ws, col, FICHA_LINHA_CABECALHO, { t: 's', v: h, s: ehDigitacao ? E_CABECALHO_DIGITACAO : E_CABECALHO });
  });

  const larguras = [6, 16, 28, 6, 19, 42, 6, 12, 8, 8, 12, 12, 12, 9, 26, 12, 16, 15];
  ws['!cols'] = larguras.map(wch => ({ wch }));
  ws['!rows'] = [{ hpt: 30 }, { hpt: 30 }, { hpt: 16 }, { hpt: 22 }, { hpt: 30 }];

  if (!temItens) {
    faixa(ws, ini, 0, ULT, 'Nenhum item atribuído a esta dupla.', E_TEXTO);
    merges.push(mesclar(ini, 0, ULT));
    ws['!merges'] = merges;
    finalizarRange(ws, ULT, ini);
    return {
      ws,
      acabamento: { congelar: { linhas: FICHA_LINHA_CABECALHO }, paisagem: true, corAba: COR_ABA.ficha },
      titulosImpressao: `$${FICHA_LINHA_CABECALHO}:$${FICHA_LINHA_CABECALHO}`,
    };
  }

  ficha.itens.forEach((entrada, idx) => {
    const r = ini + idx;
    const it = entrada.item;
    mapaVinculoMaster.set(it.chave, { aba: nomeAba, linha: r });

    const posTexto = it.posicoes.length > 1
      ? `${it.posicaoPrincipal} (+${it.posicoes.length - 1})`
      : (it.posicaoPrincipal || 'Sem posição');

    setCell(ws, 0, r, { t: 'n', v: entrada.ordemNaFicha, s: E_CENTRO_BOLD });
    setCell(ws, 1, r, { t: 's', v: posTexto, s: E_CODIGO });
    setCell(ws, 2, r, { t: 's', v: it.localDescricao, s: E_TEXTO });
    setCell(ws, 3, r, { t: 's', v: it.depositoPrincipal, s: E_CENTRO });
    setCell(ws, 4, r, { t: 's', v: it.material, s: E_CODIGO });
    setCell(ws, 5, r, { t: 's', v: it.descricao, s: E_TEXTO });
    setCell(ws, 6, r, { t: 's', v: it.umb, s: E_CENTRO });
    setCell(ws, 7, r, { t: 'n', v: it.stockUl, s: E_QTD });
    setCell(ws, 8, r, { t: 's', v: entrada.dupla1, s: E_CENTRO_BOLD });
    setCell(ws, 9, r, { t: 's', v: entrada.dupla2, s: E_CENTRO });

    // K, L, M: 1ª, 2ª e 3ª CONTAGEM (digitação).
    for (let n = 0; n < 3; n++) {
      const valorInicial = preencherContagens ? it.contagensIniciais[n] : null;
      setCell(ws, 10 + n, r, valorInicial != null && Number.isFinite(valorInicial)
        ? { t: 'n', v: valorInicial, s: E_DIGITACAO }
        : { t: 's', v: '', s: E_DIGITACAO });
    }

    // N: STATUS ("OK", "Ñ OK" ou ""). Vale a última contagem digitada.
    const fContagemEfetiva = `IF(M${r}<>"",M${r},IF(L${r}<>"",L${r},K${r}))`;
    const fStatus = `IF(AND(K${r}="",L${r}="",M${r}=""),"",IF(${fContagemEfetiva}=N(H${r}),"OK","Ñ OK"))`;
    setCell(ws, 13, r, { t: 's', v: '', f: fStatus, s: E_CENTRO_BOLD });

    // O: RESULTADO / AÇÃO para quem digita.
    const fResultado = `IF(N${r}="","AGUARDANDO 1ª",IF(N${r}="OK","CONFERIDO",IF(L${r}="","RECONTAR ("&IF(J${r}="","2ª CONTAGEM","DUPLA "&J${r})&")",IF(AND(M${r}="",L${r}<>K${r}),"3ª CONTAGEM (DESEMPATE)","DIVERGÊNCIA CONFIRMADA"))))`;
    setCell(ws, 14, r, { t: 's', v: 'AGUARDANDO 1ª', f: fResultado, s: E_CENTRO });

    // P: AJUSTE SISTEMA.
    const fAjuste = `IF(N${r}="Ñ OK",${fContagemEfetiva}-N(H${r}),"")`;
    setCell(ws, 15, r, { t: 's', v: '', f: fAjuste, s: E_AJUSTE });

    // Q: VALOR TOTAL EM ESTOQUE R$.
    setCell(ws, 16, r, { t: 'n', v: it.valorTotal, s: E_MOEDA });

    // R: VALOR ACERTO R$ (custo unitário = valor ÷ saldo; sem saldo, o PMM).
    const pmmLit = pmmFormulaLiteral(it.pmm);
    const fValorAcerto = `IF(P${r}="",0,IF(N(H${r})>0,P${r}*(Q${r}/H${r}),P${r}*${pmmLit}))`;
    setCell(ws, 17, r, { t: 'n', v: 0, f: fValorAcerto, s: E_MOEDA_SINAL });
  });

  const rTotal = fim + 1;
  faixa(ws, rTotal, 0, 15, 'TOTAL DA FICHA', E_TOTAL_ROTULO);
  merges.push(mesclar(rTotal, 0, 15));
  setCell(ws, 16, rTotal, { t: 'n', v: 0, f: `SUM(Q${ini}:Q${fim})`, s: E_TOTAL_MOEDA });
  setCell(ws, 17, rTotal, { t: 'n', v: 0, f: `SUM(R${ini}:R${fim})`, s: E_TOTAL_MOEDA });

  ws['!merges'] = merges;
  ws['!autofilter'] = { ref: `A${FICHA_LINHA_CABECALHO}:R${fim}` };
  finalizarRange(ws, ULT, rTotal);

  return {
    ws,
    acabamento: {
      congelar: { linhas: FICHA_LINHA_CABECALHO },
      paisagem: true,
      corAba: COR_ABA.ficha,
      validacoes: [{
        sqref: `K${ini}:M${fim}`,
        minimo: 0,
        tituloAjuda: 'Quantidade contada',
        ajuda: 'Digite só o número, na unidade da coluna UMB (vírgula para decimal).',
        tituloErro: 'Contagem inválida',
        erro: 'Use só números iguais ou maiores que zero, na unidade da coluna UMB.',
      }],
      destaques: [
        ...destaquesStatus(`N${ini}:N${fim}`),
        { sqref: `O${ini}:O${fim}`, regra: 'igual', texto: 'CONFERIDO', ...VERDE },
        { sqref: `O${ini}:O${fim}`, regra: 'igual', texto: 'DIVERGÊNCIA CONFIRMADA', ...VERMELHO },
        { sqref: `O${ini}:O${fim}`, regra: 'contem', texto: 'RECONTAR', ...AMARELO },
        { sqref: `O${ini}:O${fim}`, regra: 'contem', texto: '3ª CONTAGEM', ...AMARELO },
      ],
    },
    titulosImpressao: `$${FICHA_LINHA_CABECALHO}:$${FICHA_LINHA_CABECALHO}`,
  };
}

function destaquesStatus(sqref: string): DestaqueCondicional[] {
  return [
    { sqref, regra: 'igual', texto: 'OK', ...VERDE },
    { sqref, regra: 'igual', texto: 'Ñ OK', ...VERMELHO },
  ];
}

// ---------------------------------------------------------------------------
// Aba: INVENTÁRIO TEN (modelo oficial — posições de linha/coluna fixas)
// ---------------------------------------------------------------------------

function montarAbaConsolidadaTen(
  pacote: PacoteFichasDuplas,
  meta: MetadadosExportacaoFichas,
  mapaVinculoMaster: Map<string, { aba: string; linha: number }>,
): AbaMontada {
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const preencherContagens = meta.preencherContagensExistentes ?? true;

  // Linha 2 (B..P) como no modelo: título, metadados e código do formulário.
  const titulo = meta.codigoInventario ? `INVENTÁRIO TEN — ${meta.codigoInventario}` : 'INVENTÁRIO TEN';
  faixa(ws, 2, 1, 5, titulo, E_TITULO);
  faixa(ws, 2, 6, 13, [
    `Data: ${formatarDataBR(meta.data)}`,
    `Duplas: ${pacote.duplas.length}`,
    `Itens p/ contagem: ${pacote.totalSelecionados}`,
    meta.responsavel ? `Responsável: ${meta.responsavel}` : '',
    'Contagens puxadas das fichas — não digite aqui',
  ].filter(Boolean).join('   |   '), E_META);
  faixa(ws, 2, 14, 15, `${FORM_CODIGO_INVENTARIO}\nSISTEN · Almoxarifado`, E_FORM_CODE);
  merges.push(mesclar(2, 1, 5), mesclar(2, 6, 13), mesclar(2, 14, 15));

  // Linha 4 (B..P): cabeçalhos exatos do modelo.
  const cabecalhos = [
    'Material',
    'TxtBreveMaterial',
    'UMB',
    'Stock UL (Dep)',
    'Posição (ZL0024)',
    'SELEÇÃO DE ITENS',
    'Dupla 1',
    'Dupla 2',
    '1ª\nCONTAGEM',
    '2ª\nCONTAGEM',
    '3ª\nCONTAGEM',
    'STATUS',
    'AJUSTE SISTEMA',
    'VALOR TOTAL EM ESTOQUE R$',
    'VALOR ACERTO R$',
  ];
  cabecalhos.forEach((h, idx) => setCell(ws, idx + 1, 4, { t: 's', v: h, s: E_CABECALHO }));

  const ini = 5;
  const total = pacote.linhasMaster.length;
  const fim = Math.max(ini, ini + total - 1);

  pacote.linhasMaster.forEach((linha, idx) => {
    const r = ini + idx;
    const it = linha.item;
    const vinculo = mapaVinculoMaster.get(it.chave);
    const posTexto = it.posicoes.length > 1
      ? `${it.posicaoPrincipal} (+${it.posicoes.length - 1})`
      : it.posicaoPrincipal;

    setCell(ws, 1, r, { t: 's', v: it.material, s: E_CODIGO });
    setCell(ws, 2, r, { t: 's', v: it.descricao, s: E_TEXTO });
    setCell(ws, 3, r, { t: 's', v: it.umb, s: E_CENTRO });
    setCell(ws, 4, r, { t: 'n', v: it.stockUl, s: E_QTD });
    setCell(ws, 5, r, { t: 's', v: posTexto, s: E_TEXTO });
    setCell(ws, 6, r, { t: 's', v: linha.marcadorSelecao, s: E_CENTRO_BOLD });
    setCell(ws, 7, r, { t: 's', v: linha.dupla1, s: E_CENTRO_BOLD });
    setCell(ws, 8, r, { t: 's', v: linha.dupla2, s: E_CENTRO });

    // J, K, L: 1ª, 2ª, 3ª CONTAGEM — puxadas da ficha da dupla.
    const colsFicha = ['K', 'L', 'M'] as const;
    for (let n = 0; n < 3; n++) {
      if (vinculo) {
        const ref = `${refAba(vinculo.aba)}!${colsFicha[n]}${vinculo.linha}`;
        const inicial = preencherContagens ? it.contagensIniciais[n] : null;
        setCell(ws, 9 + n, r, {
          t: inicial != null ? 'n' : 's',
          v: inicial != null ? inicial : '',
          f: `IF(${ref}="","",${ref})`,
          s: E_QTD,
        });
      } else {
        setCell(ws, 9 + n, r, { t: 's', v: '', s: E_QTD });
      }
    }

    // M: STATUS.
    const fContagemEfetiva = `IF(L${r}<>"",L${r},IF(K${r}<>"",K${r},J${r}))`;
    const fStatus = `IF(AND(J${r}="",K${r}="",L${r}=""),"",IF(${fContagemEfetiva}=N(E${r}),"OK","Ñ OK"))`;
    setCell(ws, 12, r, { t: 's', v: '', f: fStatus, s: E_CENTRO_BOLD });

    // N: AJUSTE SISTEMA.
    const fAjuste = `IF(M${r}="Ñ OK",${fContagemEfetiva}-N(E${r}),"")`;
    setCell(ws, 13, r, { t: 's', v: '', f: fAjuste, s: E_AJUSTE });

    // O: VALOR TOTAL EM ESTOQUE R$.
    setCell(ws, 14, r, { t: 'n', v: it.valorTotal, s: E_MOEDA });

    // P: VALOR ACERTO R$.
    const pmmLit = pmmFormulaLiteral(it.pmm);
    const fValorAcerto = `IF(N${r}="",0,IF(N(E${r})>0,N${r}*(O${r}/E${r}),N${r}*${pmmLit}))`;
    setCell(ws, 15, r, { t: 'n', v: 0, f: fValorAcerto, s: E_MOEDA_SINAL });
  });

  const rTotal = total > 0 ? fim + 2 : 6;
  setCell(ws, 13, rTotal, { t: 's', v: 'TOTAL GERAL', s: E_TOTAL_ROTULO });
  if (total > 0) {
    setCell(ws, 14, rTotal, { t: 'n', v: 0, f: `SUM(O${ini}:O${fim})`, s: E_TOTAL_MOEDA });
    setCell(ws, 15, rTotal, { t: 'n', v: 0, f: `SUM(P${ini}:P${fim})`, s: E_TOTAL_MOEDA });
  } else {
    setCell(ws, 14, rTotal, { t: 'n', v: 0, s: E_TOTAL_MOEDA });
    setCell(ws, 15, rTotal, { t: 'n', v: 0, s: E_TOTAL_MOEDA });
  }

  ws['!merges'] = merges;
  ws['!cols'] = [3, 19, 42, 6, 12, 16, 13, 9, 9, 12, 12, 12, 10, 12, 16, 15].map(wch => ({ wch }));
  ws['!rows'] = [{ hpt: 8 }, { hpt: 30 }, { hpt: 8 }, { hpt: 30 }];
  if (total > 0) ws['!autofilter'] = { ref: `B4:P${fim}` };
  finalizarRange(ws, 15, rTotal);

  return {
    ws,
    acabamento: {
      congelar: { linhas: 4, colunas: 3 },
      paisagem: true,
      corAba: COR_ABA.inventario,
      destaques: total > 0 ? destaquesStatus(`M${ini}:M${fim}`) : [],
    },
    titulosImpressao: '$4:$4',
  };
}

// ---------------------------------------------------------------------------
// Aba: Resumo Duplas
// ---------------------------------------------------------------------------

function montarAbaResumoDuplas(pacote: PacoteFichasDuplas, meta: MetadadosExportacaoFichas): AbaMontada {
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const ULT = 10; // coluna K

  cabecalhoPadrao(ws, merges, {
    c0: 0,
    cCodigo: 9,
    cFim: ULT,
    titulo: `RESUMO DAS DUPLAS — DISTRIBUIÇÃO E ANDAMENTO${meta.codigoInventario ? ` · ${meta.codigoInventario}` : ''}`,
    meta: metaComum(meta, [
      `Duplas: ${pacote.duplas.length}`,
      `Itens p/ contagem: ${pacote.totalSelecionados}`,
      `Tempo total est.: ~${formatarHorasEstimadas(pacote.esforcoTotalMin)}`,
      'Andamento atualiza sozinho com o que é digitado nas fichas',
    ]),
  });

  const cabecalhos = [
    'Dupla',
    'Integrantes',
    'Recontagem\n(Dupla 2)',
    'Áreas / prateleiras atribuídas\n(sem colisão entre duplas)',
    'Itens',
    'Tempo est.\n(horas)',
    'Digitados',
    '% digitado',
    'OK',
    'Ñ OK',
    'Valor acerto\n(R$)',
  ];
  cabecalhos.forEach((h, c) => setCell(ws, c, 4, { t: 's', v: h, s: E_CABECALHO }));

  const ini = 5;
  pacote.fichas.forEach((f, idx) => {
    const r = ini + idx;
    const aba = nomeAbaFichaDupla(f.dupla.codigo);
    const ref = refAba(aba);
    setCell(ws, 0, r, { t: 's', v: `Dupla ${f.dupla.codigo}`, s: E_LINK, l: linkAba(aba) } as XLSX.CellObject);
    setCell(ws, 1, r, { t: 's', v: f.dupla.integrantes || '—', s: E_TEXTO_QUEBRA });
    setCell(ws, 2, r, { t: 's', v: f.duplaRecontagem ? `Dupla ${f.duplaRecontagem}` : '—', s: E_CENTRO });
    setCell(ws, 3, r, { t: 's', v: f.areasResumo, s: E_TEXTO_QUEBRA });
    setCell(ws, 4, r, { t: 'n', v: f.totalItens, s: E_QTD });
    setCell(ws, 5, r, { t: 'n', v: duracaoExcel(f.esforcoEstimadoMin), s: E_HORAS });
    setCell(ws, 6, r, { t: 'n', v: 0, f: `${ref}!C4`, s: E_QTD });
    setCell(ws, 7, r, { t: 'n', v: 0, f: `IF(E${r}=0,"",G${r}/E${r})`, s: E_PCT });
    setCell(ws, 8, r, { t: 'n', v: 0, f: `${ref}!E4`, s: E_QTD });
    setCell(ws, 9, r, { t: 'n', v: 0, f: `${ref}!G4`, s: E_QTD });
    setCell(ws, 10, r, { t: 'n', v: 0, f: `${ref}!I4`, s: E_MOEDA_SINAL });
  });

  const fim = ini + Math.max(0, pacote.fichas.length - 1);
  const rTotal = ini + pacote.fichas.length;
  faixa(ws, rTotal, 0, 3, 'TOTAL', E_TOTAL_ROTULO);
  merges.push(mesclar(rTotal, 0, 3));
  const soma = (col: string, estilo: object) => (pacote.fichas.length > 0
    ? { t: 'n' as const, v: 0, f: `SUM(${col}${ini}:${col}${fim})`, s: estilo }
    : { t: 'n' as const, v: 0, s: estilo });
  setCell(ws, 4, rTotal, soma('E', E_TOTAL_NUM));
  setCell(ws, 5, rTotal, soma('F', E_TOTAL_HORAS));
  setCell(ws, 6, rTotal, soma('G', E_TOTAL_NUM));
  setCell(ws, 7, rTotal, { t: 'n', v: 0, f: `IF(E${rTotal}=0,"",G${rTotal}/E${rTotal})`, s: E_TOTAL_PCT });
  setCell(ws, 8, rTotal, soma('I', E_TOTAL_NUM));
  setCell(ws, 9, rTotal, soma('J', E_TOTAL_NUM));
  setCell(ws, 10, rTotal, soma('K', E_TOTAL_MOEDA));

  ws['!merges'] = merges;
  ws['!cols'] = [11, 26, 12, 46, 8, 10, 10, 10, 8, 8, 14].map(wch => ({ wch }));
  ws['!rows'] = [{ hpt: 30 }, { hpt: 30 }, { hpt: 8 }, { hpt: 30 }];
  finalizarRange(ws, ULT, rTotal);

  return {
    ws,
    acabamento: { congelar: { linhas: 4 }, paisagem: true, corAba: COR_ABA.resumo },
    titulosImpressao: '$4:$4',
  };
}

// ---------------------------------------------------------------------------
// Aba: ZL0024 (base — cabeçalho na linha 1, como no modelo)
// ---------------------------------------------------------------------------

function montarAbaBaseZl0024(pacote: PacoteFichasDuplas): AbaMontada {
  const ws: XLSX.WorkSheet = {};
  const cabecalhos = [
    'Material',
    'TxtBreveMaterial',
    'Stock UL (Dep)',
    'UMB',
    'PMM',
    'Val.Total (depósito)',
    'Posição (ZL0024)',
    'Depósito Ref.',
  ];
  cabecalhos.forEach((h, c) => setCell(ws, c, 1, { t: 's', v: h, s: E_CABECALHO }));

  pacote.baseZl0024.forEach((it, idx) => {
    const r = 2 + idx;
    setCell(ws, 0, r, { t: 's', v: it.material, s: E_CODIGO });
    setCell(ws, 1, r, { t: 's', v: it.descricao, s: E_TEXTO });
    setCell(ws, 2, r, { t: 'n', v: it.stockUl, s: E_QTD });
    setCell(ws, 3, r, { t: 's', v: it.umb, s: E_CENTRO });
    setCell(ws, 4, r, { t: 'n', v: Math.round(it.pmm * 100) / 100, s: E_MOEDA });
    setCell(ws, 5, r, { t: 'n', v: it.valorTotal, s: E_MOEDA });
    setCell(ws, 6, r, { t: 's', v: it.posicoes.join(', '), s: E_TEXTO });
    setCell(ws, 7, r, { t: 's', v: it.depositoPrincipal, s: E_CENTRO });
  });

  ws['!cols'] = [19, 42, 12, 6, 12, 16, 28, 11].map(wch => ({ wch }));
  ws['!rows'] = [{ hpt: 24 }];
  if (pacote.baseZl0024.length > 0) {
    ws['!autofilter'] = { ref: `A1:H${pacote.baseZl0024.length + 1}` };
  }
  finalizarRange(ws, 7, Math.max(1, pacote.baseZl0024.length + 1));
  return {
    ws,
    acabamento: { congelar: { linhas: 1, colunas: 1 }, paisagem: true, corAba: COR_ABA.base },
    titulosImpressao: '$1:$1',
  };
}

// ---------------------------------------------------------------------------
// Aba: Instruções
// ---------------------------------------------------------------------------

function montarAbaInstrucoes(pacote: PacoteFichasDuplas, meta: MetadadosExportacaoFichas): AbaMontada {
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const alturas: { hpt?: number }[] = [];
  const B = 1, C = 2, D = 3;
  let r = 1;
  const altura = (linha: number, hpt: number) => { alturas[linha - 1] = { hpt }; };

  // Margem: linha 1 e coluna A vazias.
  altura(r, 8);
  r++;
  cabecalhoPadrao(ws, merges, {
    c0: B,
    cCodigo: D,
    cFim: D,
    linha: r,
    titulo: 'INVENTÁRIO CÍCLICO POR DUPLAS — INSTRUÇÕES DA PLANILHA',
    meta: metaComum(meta, [
      `Duplas: ${pacote.duplas.length}`,
      `Itens p/ contagem: ${pacote.totalSelecionados}`,
      `Gerada em ${formatarDataBR(dataHojeLocal())}`,
    ]),
  });
  altura(r, 32);
  altura(r + 1, 30);
  r += 3;

  const secao = (titulo: string) => {
    faixa(ws, r, B, D, titulo, E_SECAO);
    merges.push(mesclar(r, B, D));
    altura(r, 22);
    r++;
  };
  const espaco = () => { altura(r, 10); r++; };

  // 1. Abas
  secao('1. ABAS DESTA PLANILHA');
  ['Aba', 'Para que serve', 'Quem usa'].forEach((h, i) => setCell(ws, B + i, r, { t: 's', v: h, s: E_CABECALHO }));
  altura(r, 20);
  r++;
  const fichas = pacote.fichas.map(f => nomeAbaFichaDupla(f.dupla.codigo));
  const abas: { aba: string; link?: string; uso: string; quem: string }[] = [
    { aba: ABA_INSTRUCOES, uso: 'Esta página: como usar a planilha.', quem: 'Todos' },
    {
      aba: ABA_RESUMO,
      link: ABA_RESUMO,
      uso: 'Quem conta o quê (integrantes, áreas, itens, previsão em horas) e o andamento de cada dupla: digitados, OK, Ñ OK e valor do acerto. Clique no nome da dupla para abrir a ficha dela.',
      quem: 'Gestão do inventário',
    },
    {
      aba: fichas.length > 1 ? `${fichas[0]} … ${fichas[fichas.length - 1].replace('Ficha Dupla ', '')}` : (fichas[0] ?? 'Ficha Dupla'),
      link: fichas[0],
      uso: 'Uma aba por dupla, na mesma ordem da ficha impressa. É aqui que se digitam as contagens; mostra o saldo da ZL0024 e calcula STATUS, ação, ajuste e valor.',
      quem: 'Quem digita as contagens',
    },
    {
      aba: ABA_INVENTARIO_TEN,
      link: ABA_INVENTARIO_TEN,
      uso: 'Visão consolidada no modelo oficial, com todos os itens. As contagens vêm sozinhas das fichas — não digite aqui.',
      quem: 'Gestão / Controladoria',
    },
    {
      aba: ABA_ZL0024,
      link: ABA_ZL0024,
      uso: 'Base da posição de estoque usada na exportação: saldo, UMB, PMM, valor e todas as posições de cada material. Só consulta.',
      quem: 'Consulta',
    },
  ];
  for (const a of abas) {
    setCell(ws, B, r, a.link
      ? ({ t: 's', v: a.aba, s: E_LINK, l: linkAba(a.link) } as XLSX.CellObject)
      : { t: 's', v: a.aba, s: E_CODIGO });
    setCell(ws, C, r, { t: 's', v: a.uso, s: E_PASSO_TEXTO });
    setCell(ws, D, r, { t: 's', v: a.quem, s: E_PASSO_TEXTO });
    altura(r, a.uso.length > 110 ? 42 : 28);
    r++;
  }
  espaco();

  // 2. Passo a passo
  secao('2. PASSO A PASSO');
  const passos: [string, string][] = [
    ['Imprimir as fichas', 'No SISTEN, use "Imprimir Fichas Cegas (PDF)" e entregue a cada dupla a sua. A ficha impressa não mostra saldo nem valor.'],
    ['Contar', 'A dupla segue a ordem da ficha (roteiro do galpão) e anota a quantidade encontrada, na unidade da coluna UMB. Material com mais de uma posição, ex. "102.010100 (+1)": some todas as posições (lista completa na aba ZL0024).'],
    ['Digitar a 1ª contagem', 'Na aba "Ficha Dupla" da dupla, digite na coluna laranja 1ª CONTAGEM, na linha do mesmo número (coluna Item) da ficha impressa.'],
    ['Conferir o STATUS', 'OK (verde): a contagem bate com o Stock UL da ZL0024. Ñ OK (vermelho): não bate — siga a coluna RESULTADO / AÇÃO.'],
    ['Recontar', 'Ñ OK na 1ª: a dupla da coluna Dupla 2 reconta e o resultado vai em 2ª CONTAGEM. Se a 2ª não bater com o saldo nem com a 1ª, faça a 3ª (desempate). Vale sempre a última contagem digitada.'],
    ['Ler o ajuste', 'AJUSTE SISTEMA = contagem − saldo (positivo: sobra; negativo, em vermelho: falta). VALOR ACERTO R$ = ajuste × custo unitário (valor em estoque ÷ saldo; sem saldo, o PMM).'],
    ['Acompanhar', 'O Resumo Duplas mostra o andamento de cada dupla e o INVENTÁRIO TEN junta tudo sozinho.'],
    ['Registrar no SISTEN', `A planilha não volta para o SISTEN sozinha: lance as contagens no Inventário Cíclico (${FORM_CODIGO_INVENTARIO}) para valerem no registro oficial.`],
  ];
  passos.forEach(([titulo, texto], i) => {
    setCell(ws, 0, r, { t: 'n', v: i + 1, s: E_PASSO_NUM });
    setCell(ws, B, r, { t: 's', v: titulo, s: E_PASSO_TITULO });
    faixa(ws, r, C, D, texto, E_PASSO_TEXTO);
    merges.push(mesclar(r, C, D));
    altura(r, texto.length > 150 ? 44 : 30);
    r++;
  });
  espaco();

  // 3. Cores
  secao('3. CORES');
  const cores: [string, object, string][] = [
    ['Digite aqui', { ...E_DIGITACAO, alignment: { horizontal: 'center', vertical: 'center' } }, 'Colunas de contagem. Só números iguais ou maiores que zero — o Excel recusa texto e número negativo.'],
    ['OK / CONFERIDO', amostra(VERDE), 'A contagem bate com o saldo da ZL0024.'],
    ['Ñ OK / DIVERGÊNCIA', amostra(VERMELHO), 'Não bate. Em AJUSTE e VALOR ACERTO, o vermelho indica falta.'],
    ['RECONTAR / 3ª', amostra(AMARELO), 'Falta recontar: 2ª contagem pela outra dupla ou 3ª para desempatar.'],
    ['TOTAL', { ...E_TOTAL_ROTULO, alignment: { horizontal: 'center', vertical: 'center' } }, 'Somatórios — calculados, não digite.'],
  ];
  for (const [rotulo, estilo, texto] of cores) {
    setCell(ws, B, r, { t: 's', v: rotulo, s: estilo });
    faixa(ws, r, C, D, texto, E_PASSO_TEXTO);
    merges.push(mesclar(r, C, D));
    altura(r, 24);
    r++;
  }
  espaco();

  // 4. Cuidados
  secao('4. CUIDADOS');
  const cuidados = [
    'Esta planilha mostra o saldo da ZL0024: não entregue às duplas. Elas contam pela ficha cega em PDF.',
    'Não insira, apague nem reordene linhas das fichas: o INVENTÁRIO TEN e o Resumo puxam cada contagem pelo endereço da célula.',
    'Saldo e valores são da ZL0024 no momento da exportação; movimentos feitos depois não aparecem aqui.',
    'Use vírgula como separador decimal (padrão do Excel em português).',
  ];
  for (const texto of cuidados) {
    setCell(ws, 0, r, { t: 's', v: '!', s: { ...E_PASSO_NUM, fill: { fgColor: { rgb: 'D97706' } } } });
    faixa(ws, r, B, D, texto, E_PASSO_TEXTO);
    merges.push(mesclar(r, B, D));
    altura(r, 26);
    r++;
  }

  ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 5 }, { wch: 26 }, { wch: 78 }, { wch: 24 }];
  ws['!rows'] = alturas;
  finalizarRange(ws, D, r - 1);
  return { ws, acabamento: { semGrade: true, paisagem: true, corAba: COR_ABA.instrucoes } };
}

// ---------------------------------------------------------------------------
// Workbook
// ---------------------------------------------------------------------------

interface WorkbookFichas {
  wb: XLSX.WorkBook;
  acabamentos: AcabamentoAba[];
}

function montarWorkbookComAcabamento(pacote: PacoteFichasDuplas, meta: MetadadosExportacaoFichas): WorkbookFichas {
  const wb = XLSX.utils.book_new();
  const mapaVinculoMaster = new Map<string, { aba: string; linha: number }>();

  // As fichas primeiro: registram o endereço (aba + linha) de cada material
  // para as fórmulas do INVENTÁRIO TEN.
  const fichas = pacote.fichas.map(ficha => ({
    nome: nomeAbaFichaDupla(ficha.dupla.codigo),
    aba: montarAbaFichaDupla(ficha, meta, mapaVinculoMaster),
  }));

  const ordem: { nome: string; aba: AbaMontada }[] = [
    { nome: ABA_INSTRUCOES, aba: montarAbaInstrucoes(pacote, meta) },
    { nome: ABA_RESUMO, aba: montarAbaResumoDuplas(pacote, meta) },
    ...fichas,
    { nome: ABA_INVENTARIO_TEN, aba: montarAbaConsolidadaTen(pacote, meta, mapaVinculoMaster) },
    { nome: ABA_ZL0024, aba: montarAbaBaseZl0024(pacote) },
  ];

  const nomesImpressao: { Name: string; Sheet: number; Ref: string }[] = [];
  ordem.forEach(({ nome, aba }, i) => {
    XLSX.utils.book_append_sheet(wb, aba.ws, nome);
    if (aba.titulosImpressao) {
      nomesImpressao.push({ Name: '_xlnm.Print_Titles', Sheet: i, Ref: `${refAba(nome)}!${aba.titulosImpressao}` });
    }
  });
  (wb as any).Workbook = { ...((wb as any).Workbook || {}), Names: nomesImpressao };

  return { wb, acabamentos: ordem.map(o => o.aba.acabamento) };
}

export function montarWorkbookInventarioFichas(
  pacote: PacoteFichasDuplas,
  meta: MetadadosExportacaoFichas = {},
): XLSX.WorkBook {
  return montarWorkbookComAcabamento(pacote, meta).wb;
}

/** Bytes do .xlsx final, já com o acabamento (congelar, impressão, validação, cores). */
export function montarArquivoInventarioFichas(
  pacote: PacoteFichasDuplas,
  meta: MetadadosExportacaoFichas = {},
): Uint8Array {
  const { wb, acabamentos } = montarWorkbookComAcabamento(pacote, meta);
  const bruto = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return aplicarAcabamentoXlsx(bruto, acabamentos);
}

export function nomeArquivoPlanilhaFichas(codigoInventario?: string): string {
  const sufixo = codigoInventario ? codigoInventario : dataHojeLocal();
  return `inventario_fichas_duplas_${sufixo}.xlsx`;
}

export function exportarPlanilhaInventarioFichas(
  pacote: PacoteFichasDuplas,
  meta: MetadadosExportacaoFichas = {},
): string {
  const arquivo = nomeArquivoPlanilhaFichas(meta.codigoInventario);
  baixarXlsx(montarArquivoInventarioFichas(pacote, meta), arquivo);
  return arquivo;
}
