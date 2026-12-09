/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Relatório de Inventário Cíclico para auditoria (PDF, A4 paisagem).
 *
 * Ordem do documento — do resumo para o detalhe, como o auditor lê:
 *  1. identificação do recorte (período, depósitos, posição ZL0024 usada);
 *  2. indicadores (acuracidade, valor de estoque, cobertura, valor do erro);
 *  3. acuracidade por depósito (barras + tabela com cobertura);
 *  4. itens contados, separados por depósito: quantitativos e valor de
 *     estoque atual, do maior valor para o menor, com o dia da contagem;
 *  5. divergências em aberto, do maior valor de erro para o menor, e as já
 *     regularizadas por contagem posterior (fora do valor do erro);
 *  6. notas de método e assinaturas.
 *
 * Os números vêm de `montarRelatorioAuditoria` (mesmas regras da tela).
 */

import type { RGB } from 'pdf-lib';
import {
  createDoc, docToPdfGerado, baixarPdfGerado, sanitizeText, wrapText,
  MARGIN, PDF_COLORS, PdfTextWriter, type PdfGerado,
} from './core';
import { descricaoDeposito, formatDeposito } from '../almoxarifado';
import { formatBRL, formatInt, formatQtd } from '../format';
import { ROTULO_STATUS_ITEM } from '../inventarioCiclico';
import { ROTULO_REGULARIZACAO, diaDoMomento } from '../inventarioAnalise';
import { dataHojeLocal } from '../dataLocal';
import {
  OPCOES_RELATORIO_PADRAO, ROTULO_FILTRO_ITENS, ROTULO_MODO_RELATORIO, filtrarItensRelatorio,
  type OpcoesRelatorioInventario, type RelatorioAuditoria,
} from '../inventarioRelatorioAuditoria';

export type { PdfGerado };

export const CODIGO_RELATORIO_INVENTARIO = 'REL.ALM-INV';

export interface CabecalhoRelatorioInventario {
  periodo: string;
  /** Depósitos do filtro; vazio = todos. */
  depositos: string[];
  /** Demais filtros em texto ("Classe A · Origem SISTEN · busca ..."), vazio se nenhum. */
  outrosFiltros: string;
  /** Quando a ZL0024 usada foi importada (ISO), se conhecido. */
  posicaoEstoqueEm: string | null;
  emitidoPor: string;
}

// Faixas de leitura da acuracidade (meta usual de almoxarifado: 95%).
const META_ACURACIDADE = 95;
const corAcuracidade = (v: number | null): { forte: RGB; fundo: RGB } => {
  if (v == null) return { forte: PDF_COLORS.mutedLabel, fundo: PDF_COLORS.cardBorder };
  if (v >= META_ACURACIDADE) return { forte: PDF_COLORS.badgeGreenText, fundo: PDF_COLORS.badgeGreenBg };
  if (v >= 85) return { forte: PDF_COLORS.badgeAmberText, fundo: PDF_COLORS.badgeAmberBg };
  return { forte: PDF_COLORS.badgeRedText, fundo: PDF_COLORS.badgeRedBg };
};

const pct = (v: number | null | undefined) => (v == null ? '-' : `${v.toFixed(1).replace('.', ',')}%`);
const dataBR = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');
const dataHora = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const longoDataHora = (iso: string | null | undefined) => {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '-' : dataHora.format(d).replace(',', '');
};
const diaMes = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
/**
 * Contagens lançadas do item: quantas vezes e em que dia/mês, sem hora.
 * "1x: 25/11", "2x: 10/11" (recontagem no mesmo dia), "3x: 10/11, 12/11".
 * Sem contagem gravada, vale a data do inventário (1x).
 */
export function diasContagensLancadas(isos: string[], dataInventario: string): string {
  const datas = isos.map((iso) => new Date(iso)).filter((d) => !Number.isNaN(d.getTime()));
  if (datas.length === 0) return `1x: ${dataBR(dataInventario).slice(0, 5)}`;
  return `${datas.length}x: ${[...new Set(datas.map((d) => diaMes.format(d)))].join(', ')}`;
}
const dif = (v: number | null) => (v == null ? '-' : `${v > 0 ? '+' : ''}${formatQtd(v)}`);
const corta = (texto: string, font: { widthOfTextAtSize(t: string, s: number): number }, tamanho: number, largura: number) => {
  let t = sanitizeText(texto);
  if (font.widthOfTextAtSize(t, tamanho) <= largura) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, tamanho) > largura) t = t.slice(0, -1);
  return `${t}...`;
};

/** Faixa de cartões de indicador, lado a lado, com a cor do indicador no topo. */
function desenharIndicadores(
  w: PdfTextWriter,
  cartoes: { rotulo: string; valor: string; detalhe: string; cor: RGB }[],
) {
  const altura = 64;
  const gap = 10;
  w.ensureSpace(altura + 14);
  const page = w.getPage();
  const font = w.getFont();
  const bold = w.getFontBold();
  const largura = (w.getContentWidth() - gap * (cartoes.length - 1)) / cartoes.length;
  const topo = w.getY();
  cartoes.forEach((c, i) => {
    const x = MARGIN + i * (largura + gap);
    const y = topo - altura;
    page.drawRectangle({ x, y, width: largura, height: altura, color: PDF_COLORS.cardBg, borderColor: PDF_COLORS.cardBorder, borderWidth: 1 });
    page.drawRectangle({ x, y: topo - 3, width: largura, height: 3, color: c.cor });
    page.drawText(sanitizeText(c.rotulo.toUpperCase()), { x: x + 10, y: topo - 17, size: 7, font: bold, color: PDF_COLORS.mutedLabel });
    let tamanho = 18;
    const valor = sanitizeText(c.valor);
    while (tamanho > 11 && bold.widthOfTextAtSize(valor, tamanho) > largura - 20) tamanho -= 0.5;
    page.drawText(valor, { x: x + 10, y: topo - 38, size: tamanho, font: bold, color: c.cor });
    page.drawText(corta(c.detalhe, font, 7.5, largura - 20), { x: x + 10, y: y + 9, size: 7.5, font, color: PDF_COLORS.bodyText });
  });
  w.setY(topo - altura - 14);
}

/** Barras horizontais de acuracidade por depósito, com a linha da meta. */
function desenharBarrasAcuracidade(w: PdfTextWriter, rel: RelatorioAuditoria) {
  const deps = rel.depositos.filter((d) => d.encerrados > 0);
  if (deps.length === 0) return;
  const font = w.getFont();
  const bold = w.getFontBold();
  const larguraRotulo = 190;
  const larguraValor = 150;
  const larguraBarra = w.getContentWidth() - larguraRotulo - larguraValor;
  const alturaLinha = 17;
  const xBarra = MARGIN + larguraRotulo;

  // Legenda
  w.ensureSpace(alturaLinha * Math.min(deps.length, 4) + 22);
  let page = w.getPage();
  const yLeg = w.getY() - 8;
  const itensLegenda: [string, RGB][] = [
    [`>= ${META_ACURACIDADE}% (meta)`, PDF_COLORS.badgeGreenText],
    ['85% a 95%', PDF_COLORS.badgeAmberText],
    ['< 85%', PDF_COLORS.badgeRedText],
  ];
  let xLeg = xBarra;
  for (const [texto, cor] of itensLegenda) {
    page.drawRectangle({ x: xLeg, y: yLeg - 1, width: 8, height: 8, color: cor });
    page.drawText(sanitizeText(texto), { x: xLeg + 11, y: yLeg, size: 7, font, color: PDF_COLORS.bodyText });
    xLeg += font.widthOfTextAtSize(sanitizeText(texto), 7) + 26;
  }
  w.setY(yLeg - 10);

  for (const d of deps) {
    w.ensureSpace(alturaLinha);
    page = w.getPage();
    const y = w.getY() - alturaLinha;
    const rotulo = `${d.deposito}${descricaoDeposito(d.deposito) ? ` - ${descricaoDeposito(d.deposito)}` : ''}`;
    page.drawText(corta(rotulo, font, 8, larguraRotulo - 10), { x: MARGIN, y: y + 5, size: 8, font, color: PDF_COLORS.darkText });
    // trilho
    page.drawRectangle({ x: xBarra, y: y + 3, width: larguraBarra, height: 10, color: PDF_COLORS.tableRowAlt });
    const { forte } = corAcuracidade(d.acuracidade);
    const v = Math.max(0, Math.min(100, d.acuracidade ?? 0));
    if (v > 0) page.drawRectangle({ x: xBarra, y: y + 3, width: (larguraBarra * v) / 100, height: 10, color: forte });
    // meta
    const xMeta = xBarra + (larguraBarra * META_ACURACIDADE) / 100;
    page.drawLine({ start: { x: xMeta, y: y + 1 }, end: { x: xMeta, y: y + 15 }, thickness: 0.8, color: PDF_COLORS.primaryNavy, dashArray: [2, 1.5] });
    page.drawText(sanitizeText(pct(d.acuracidade)), { x: xBarra + larguraBarra + 8, y: y + 5, size: 8.5, font: bold, color: forte });
    page.drawText(sanitizeText(`${d.conferidos}/${d.encerrados} itens`), {
      x: xBarra + larguraBarra + 52, y: y + 5, size: 7.5, font, color: PDF_COLORS.mutedLabel,
    });
    w.setY(y);
  }
  w.spacer(12);
}

/** Linha de total logo abaixo de uma tabela (texto alinhado à direita, em negrito). */
function desenharTotal(w: PdfTextWriter, texto: string) {
  w.ensureSpace(16);
  const page = w.getPage();
  const bold = w.getFontBold();
  const t = sanitizeText(texto);
  const y = w.getY() + 2;
  page.drawText(t, {
    x: MARGIN + w.getContentWidth() - bold.widthOfTextAtSize(t, 8.5) - 6,
    y, size: 8.5, font: bold, color: PDF_COLORS.primaryNavy,
  });
  w.setY(y - 16);
}

/**
 * Faixa que abre o bloco de um depósito: nome à esquerda, resumo à direita.
 * Reserva espaço para a faixa + cabeçalho da tabela + 2 linhas, para não
 * deixar o título sozinho no pé da página.
 */
function desenharFaixaDeposito(w: PdfTextWriter, titulo: string, resumo: string) {
  const altura = 20;
  w.ensureSpace(altura + 18 + 32 + 6);
  const page = w.getPage();
  const bold = w.getFontBold();
  const font = w.getFont();
  const y = w.getY() - altura;
  page.drawRectangle({ x: MARGIN, y, width: w.getContentWidth(), height: altura, color: PDF_COLORS.badgeBlueBg });
  page.drawRectangle({ x: MARGIN, y, width: 3, height: altura, color: PDF_COLORS.primaryNavy });
  page.drawText(corta(titulo, bold, 9.5, w.getContentWidth() * 0.55), { x: MARGIN + 10, y: y + 6.5, size: 9.5, font: bold, color: PDF_COLORS.primaryNavy });
  const r = sanitizeText(resumo);
  page.drawText(r, {
    x: MARGIN + w.getContentWidth() - font.widthOfTextAtSize(r, 8) - 10, y: y + 7, size: 8, font, color: PDF_COLORS.badgeBlueText,
  });
  w.setY(y - 4);
}

/** Parágrafo corrido (notas de método). */
function desenharParagrafo(w: PdfTextWriter, texto: string) {
  const font = w.getFont();
  for (const linha of wrapText(sanitizeText(texto), font, 8, w.getContentWidth() - 12)) {
    w.ensureSpace(11);
    w.getPage().drawText(linha, { x: MARGIN + 12, y: w.getY() - 8, size: 8, font, color: PDF_COLORS.bodyText });
    w.setY(w.getY() - 11);
  }
  w.spacer(3);
}

export async function gerarRelatorioInventarioAuditoriaPdf(
  rel: RelatorioAuditoria,
  cab: CabecalhoRelatorioInventario,
  opcoes: OpcoesRelatorioInventario = OPCOES_RELATORIO_PADRAO,
): Promise<PdfGerado> {
  const { doc, font, fontBold, logo } = await createDoc();
  const w = new PdfTextWriter(doc, font, fontBold, logo, true);
  const r = rel.resumo;
  const agora = new Date().toISOString();
  const analitico = opcoes.modo === 'analitico';
  // O filtro só recorta a LISTA de itens; indicadores e acuracidade seguem sobre o período inteiro.
  const itensListados = filtrarItensRelatorio(rel.itens, opcoes.itens);

  w.drawDocumentHeader({
    title: 'Relatório de Inventário Cíclico - Auditoria de Estoque',
    formCode: CODIGO_RELATORIO_INVENTARIO,
    emissionDate: longoDataHora(agora),
  });

  w.drawInfoGrid([
    { label: 'Período das contagens', value: cab.periodo },
    {
      label: 'Depósitos',
      value: cab.depositos.length === 0 ? 'Todos' : cab.depositos.map((d) => formatDeposito(d)).join(', '),
    },
    { label: 'Outros filtros', value: cab.outrosFiltros || 'Nenhum' },
    { label: 'Inventários no período', value: formatInt(r.inventarios) },
    { label: 'Itens contados (material x depósito)', value: formatInt(rel.itens.length) },
    {
      label: 'Posição de estoque (ZL0024)',
      value: cab.posicaoEstoqueEm ? `Importada em ${longoDataHora(cab.posicaoEstoqueEm)}` : 'Data de importação não informada',
    },
    { label: 'Emitido por', value: cab.emitidoPor || '-' },
    { label: 'Emitido em', value: longoDataHora(agora) },
    {
      label: 'Resultado',
      value: `${formatInt(r.conferidos)} conferido(s) · ${formatInt(r.divergentes)} divergente(s) · ${formatInt(r.emAberto)} em aberto`,
      highlight: r.divergentes > 0,
    },
    {
      label: 'Conteúdo do relatório',
      value: analitico
        ? `${ROTULO_MODO_RELATORIO.analitico} · itens listados: ${ROTULO_FILTRO_ITENS[opcoes.itens]} (${formatInt(itensListados.length)})`
          + (opcoes.divergencias ? ' · com divergências' : '')
        : `${ROTULO_MODO_RELATORIO.sintetico} · indicadores e acuracidade por depósito`
          + (opcoes.divergencias ? ' · maiores divergências' : ''),
      fullWidth: true,
    },
  ], 3);

  // --- 1. Indicadores ------------------------------------------------------------
  w.drawSectionHeader('Indicadores do período');
  desenharIndicadores(w, [
    {
      rotulo: 'Acuracidade',
      valor: pct(r.acuracidade),
      detalhe: `${formatInt(r.conferidos)} de ${formatInt(r.encerrados)} encerrados · na 1ª contagem ${pct(r.acertoPrimeira)}`,
      cor: corAcuracidade(r.acuracidade).forte,
    },
    {
      rotulo: 'Valor de estoque atual (ZL0024)',
      valor: formatBRL(rel.cobertura.valorEstoque),
      detalhe: `Itens contados no período: ${formatBRL(rel.valorEstoqueItensContados)}`,
      cor: PDF_COLORS.primaryNavy,
    },
    {
      rotulo: 'Cobertura do estoque',
      valor: pct(rel.cobertura.pct),
      detalhe: `${formatInt(rel.cobertura.contados)} de ${formatInt(rel.cobertura.total)} materiais já contados · ${pct(rel.cobertura.pctValor)} do valor`,
      cor: PDF_COLORS.accentBlue,
    },
    {
      rotulo: 'Valor do erro em aberto',
      valor: formatBRL(r.valorTotal),
      detalhe: `Faltas ${formatBRL(r.valorFalta)} (${r.faltas}) · Sobras ${formatBRL(r.valorSobra)} (${r.sobras})`
        + (r.regularizados > 0 ? ` · já regularizado ${formatBRL(r.valorRegularizado)} (${r.regularizados})` : ''),
      cor: r.valorTotal > 0 ? PDF_COLORS.badgeRedText : PDF_COLORS.badgeGreenText,
    },
  ]);

  // --- 2. Acuracidade por depósito ---------------------------------------------
  w.drawSectionHeader('Acuracidade por depósito', rel.depositos.length);
  desenharBarrasAcuracidade(w, rel);
  w.drawTable(
    [
      { label: 'Depósito', width: 200 },
      { label: 'Encerrados', width: 62, align: 'right' },
      { label: 'Conferidos', width: 62, align: 'right' },
      { label: 'Divergentes', width: 64, align: 'right' },
      { label: 'Acuracidade', width: 66, align: 'right' },
      { label: 'Valor do erro', width: 86, align: 'right' },
      { label: 'Itens ZL0024', width: 66, align: 'right' },
      { label: 'Já contados', width: 64, align: 'right' },
      { label: 'Cobertura', width: 56, align: 'right' },
      { label: 'Valor estoque atual', width: 96, align: 'right' },
    ],
    rel.depositos.map((d) => [
      formatDeposito(d.deposito), formatInt(d.encerrados), formatInt(d.conferidos), formatInt(d.divergentes),
      pct(d.acuracidade), formatBRL(d.valorErro), formatInt(d.itensEstoque), formatInt(d.itensContados),
      pct(d.pctCobertura), formatBRL(d.valorEstoque),
    ]),
    (row, col) => {
      const d = rel.depositos[row];
      if (col === 4) return corAcuracidade(d.acuracidade).forte;
      if (col === 3 && d.divergentes > 0) return PDF_COLORS.badgeRedText;
      return undefined;
    },
  );

  // --- 3. Itens contados, separados por depósito --------------------------------
  // Depósito de maior valor contado primeiro; dentro dele, item de maior valor primeiro
  // (`rel.itens` já vem ordenado por valor).
  const grupos = new Map<string, typeof rel.itens>();
  for (const i of itensListados) grupos.set(i.deposito, [...(grupos.get(i.deposito) ?? []), i]);
  const somaValor = (itens: typeof rel.itens) => itens.reduce((s, i) => s + i.valorEstoqueAtual, 0);
  const depositosOrdenados = [...grupos.entries()].sort((a, b) => somaValor(b[1]) - somaValor(a[1]) || a[0].localeCompare(b[0]));
  const acuraciaDoDep = new Map(rel.depositos.map((d) => [d.deposito, d.acuracidade]));

  if (analitico) {
    w.drawSectionHeader(
      opcoes.itens === 'todos'
        ? 'Itens contados por depósito - quantitativos e valor de estoque atual'
        : `Itens por depósito - ${ROTULO_FILTRO_ITENS[opcoes.itens].toLowerCase()}`,
      itensListados.length,
    );
    if (itensListados.length === 0) {
      w.drawCallout('Nenhum item', `Nenhum item contado no período se encaixa em "${ROTULO_FILTRO_ITENS[opcoes.itens]}".`);
    }
    for (const [deposito, itens] of depositosOrdenados) {
      desenharFaixaDeposito(w, formatDeposito(deposito),
        `${formatInt(itens.length)} item(ns)  |  ${formatBRL(somaValor(itens))}  |  acuracidade ${pct(acuraciaDoDep.get(deposito) ?? null)}`);
      w.drawTable(
        // Soma = 762pt, a largura útil do A4 paisagem: nada é reescalado.
        [
          { label: '#', width: 24, align: 'center' },
          { label: 'Material', width: 56 },
          { label: 'Descrição', width: 206 },
          { label: 'UMB', width: 30, align: 'center' },
          { label: 'Saldo atual', width: 60, align: 'right' },
          { label: 'Valor estoque', width: 80, align: 'right' },
          { label: 'Contagem lançada', width: 92 },
          { label: 'Saldo cont.', width: 56, align: 'right' },
          { label: 'Contado', width: 52, align: 'right' },
          { label: 'Dif.', width: 42, align: 'right' },
          { label: 'Situação', width: 64 },
        ],
        itens.map((i, n) => [
          String(n + 1), i.material, i.descricao, i.unidade || '-',
          formatQtd(i.saldoAtual), formatBRL(i.valorEstoqueAtual),
          diasContagensLancadas(i.datasContagens, i.ultimaData),
          i.saldoNaContagem == null ? '-' : formatQtd(i.saldoNaContagem),
          i.contado == null ? '-' : formatQtd(i.contado),
          dif(i.diferenca),
          `${i.regularizado ? 'Regularizado' : ROTULO_STATUS_ITEM[i.status]}${i.baixaPendente ? ' *' : ''}`,
        ]),
        (row, col) => {
          const i = itens[row];
          if (col === 9 && i.diferenca) return i.diferenca < 0 ? PDF_COLORS.badgeRedText : PDF_COLORS.badgeAmberText;
          if (col === 10) {
            if (i.regularizado) return PDF_COLORS.badgeGreenText;
            if (i.status === 'divergente') return PDF_COLORS.badgeRedText;
            if (i.status === 'conferido') return PDF_COLORS.badgeGreenText;
          }
          return undefined;
        },
      );
      desenharTotal(w, `Subtotal ${deposito}: ${formatBRL(somaValor(itens))}`);
    }
    if (itensListados.length > 0) {
      desenharTotal(w, `Valor de estoque atual dos ${formatInt(itensListados.length)} itens listados: ${formatBRL(somaValor(itensListados))}`);
    }
  }

  // --- 4. Divergências ---------------------------------------------------------
  // Analítico: todas; sintético: as 15 de maior valor.
  const LIMITE_SINTETICO = 15;
  const divergencias = analitico ? rel.divergencias : rel.divergencias.slice(0, LIMITE_SINTETICO);
  if (opcoes.divergencias) {
    w.drawSectionHeader(
      analitico || rel.divergencias.length <= LIMITE_SINTETICO
        ? 'Divergências em aberto - maior valor de erro primeiro'
        : `Maiores divergências em aberto - ${LIMITE_SINTETICO} de ${formatInt(rel.divergencias.length)}`,
      rel.divergencias.length,
    );
    if (divergencias.length === 0) {
      w.drawCallout(
        'Sem divergências em aberto',
        rel.regularizadas.length > 0
          ? 'Todas as divergências do período já foram resolvidas por contagem posterior (lista abaixo).'
          : 'Nenhum item encerrou divergente no período e nos filtros deste relatório.',
      );
    } else {
      w.drawTable(
        [
          { label: 'Data', width: 54 },
          { label: 'Inventário', width: 76 },
          { label: 'Material', width: 58 },
          { label: 'Descrição', width: 190 },
          { label: 'Dep.', width: 34, align: 'center' },
          { label: 'Saldo sistema', width: 66, align: 'right' },
          { label: 'Contado', width: 60, align: 'right' },
          { label: 'Diferença', width: 60, align: 'right' },
          { label: 'Tipo', width: 44, align: 'center' },
          { label: 'Valor do erro', width: 80, align: 'right' },
        ],
        divergencias.map((l) => [
          dataBR(l.data), l.inventario, l.material, l.descricao, l.deposito,
          l.saldo == null ? '-' : formatQtd(l.saldo), l.contado == null ? '-' : formatQtd(l.contado),
          dif(l.diferenca), (l.diferenca ?? 0) < 0 ? 'Falta' : 'Sobra',
          l.valor == null ? '-' : `${l.valorEstimado ? '~ ' : ''}${formatBRL(l.valor)}`,
        ]),
        (row, col) => {
          const l = divergencias[row];
          if (col === 7 || col === 8) return (l.diferenca ?? 0) < 0 ? PDF_COLORS.badgeRedText : PDF_COLORS.badgeAmberText;
          return undefined;
        },
      );
      desenharTotal(w, `Em aberto no período: faltas ${formatBRL(r.valorFalta)} · sobras ${formatBRL(r.valorSobra)} · erro ${formatBRL(r.valorTotal)}`);
    }

    // Divergências que a contagem seguinte do mesmo material × depósito resolveu:
    // ficam listadas para a auditoria ver o que saiu do valor e por quê.
    const regularizadas = analitico ? rel.regularizadas : rel.regularizadas.slice(0, LIMITE_SINTETICO);
    if (regularizadas.length > 0) {
      w.drawSectionHeader(
        analitico || rel.regularizadas.length <= LIMITE_SINTETICO
          ? 'Divergências já regularizadas - contagem posterior'
          : `Divergências já regularizadas - ${LIMITE_SINTETICO} de ${formatInt(rel.regularizadas.length)}`,
        rel.regularizadas.length,
      );
      w.drawTable(
        [
          { label: 'Data', width: 54 },
          { label: 'Inventário', width: 76 },
          { label: 'Material', width: 58 },
          { label: 'Descrição', width: 168 },
          { label: 'Dep.', width: 34, align: 'center' },
          { label: 'Diferença', width: 56, align: 'right' },
          { label: 'Valor', width: 76, align: 'right' },
          { label: 'Contagem seguinte', width: 92 },
          { label: 'Resultado', width: 148 },
        ],
        regularizadas.map((l) => [
          dataBR(l.data), l.inventario, l.material, l.descricao, l.deposito, dif(l.diferenca),
          l.valor == null ? '-' : `${l.valorEstimado ? '~ ' : ''}${formatBRL(l.valor)}`,
          `${l.regularizadaPor!.inventario} ${dataBR(diaDoMomento(l.regularizadaPor!.momento))}`,
          ROTULO_REGULARIZACAO[l.regularizadaPor!.tipo],
        ]),
        (row, col) => {
          const l = regularizadas[row];
          if (col === 8) return l.regularizadaPor!.tipo === 'conferiu' ? PDF_COLORS.badgeGreenText : PDF_COLORS.badgeAmberText;
          return undefined;
        },
      );
      desenharTotal(w, `Fora do valor do erro: ${formatBRL(r.valorRegularizado)} em ${formatInt(r.regularizados)} divergência(s)`);
    }
  }

  // --- 5. Notas de método --------------------------------------------------------
  w.drawSectionHeader('Notas de método');
  desenharParagrafo(w, 'Acuracidade = itens conferidos ÷ itens encerrados (conferidos + divergentes). Itens ainda em contagem (pendentes ou aguardando decisão) não entram até terem resultado.');
  desenharParagrafo(w, 'Contagem cega: o contador não vê o saldo do sistema. Cada item admite até 3 contagens; "Contagem lançada" mostra quantas contagens o item teve e o dia/mês em que foram registradas no SISTEN.');
  desenharParagrafo(w, 'Cobertura do estoque = materiais da ZL0024 já contados ao menos uma vez, em qualquer inventário, sobre o total de materiais da posição atual - a mesma conta do Inventário Cíclico. Os depósitos 0105, 0006, 0090 e 0300 não entram no inventário.');
  desenharParagrafo(w, 'Saldo e valor de estoque atual vêm da posição ZL0024 indicada no cabeçalho, somando as linhas do material no depósito. "Saldo cont." é o saldo do sistema no momento da contagem.');
  desenharParagrafo(w, 'Valor do erro considera apenas itens encerrados como divergentes e ainda em aberto. Valores com "~" são estimados (diferença x preço médio atual da ZL0024); os demais vêm da planilha de inventário importada.');
  desenharParagrafo(w, 'Divergência regularizada: o mesmo material no mesmo depósito foi contado de novo depois (em qualquer inventário, inclusive fora do período) e a contagem bateu - ou divergiu de novo, e então vale só a mais recente. Ela continua na acuracidade, mas sai do valor do erro, que mostra só o que falta regularizar.');
  if (r.conferidosComDiferenca > 0) {
    desenharParagrafo(w, `${formatInt(r.conferidosComDiferenca)} item(ns) do histórico importado foram fechados como conferidos mas trazem diferença registrada (${formatBRL(r.valorConferidosComDiferenca)}); não somam no valor do erro.`);
  }
  if (r.comBaixaPendente > 0) {
    desenharParagrafo(w, `* ${formatInt(r.comBaixaPendente)} item(ns) foram contados com retirada do balcão ainda sem documento SAP (baixa pendente) e ficam fora da acuracidade até nova contagem após a regularização.`);
  }

  w.spacer(10);
  w.drawSignatures([
    { role: 'Responsável pelo Almoxarifado' },
    { role: 'Auditoria' },
  ]);

  w.finalizeDoc(CODIGO_RELATORIO_INVENTARIO);
  return docToPdfGerado(
    doc,
    `relatorio-inventario-auditoria-${opcoes.modo}-${dataHojeLocal()}.pdf`,
    `Relatório de Inventário Cíclico - Auditoria (${ROTULO_MODO_RELATORIO[opcoes.modo]})`,
  );
}

export async function exportarRelatorioInventarioAuditoriaPdf(
  rel: RelatorioAuditoria,
  cab: CabecalhoRelatorioInventario,
  opcoes: OpcoesRelatorioInventario = OPCOES_RELATORIO_PADRAO,
): Promise<void> {
  baixarPdfGerado(await gerarRelatorioInventarioAuditoriaPdf(rel, cab, opcoes));
}
