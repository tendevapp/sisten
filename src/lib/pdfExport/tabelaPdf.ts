/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tabela compacta dos PDFs de relatório: fonte 7, até 2 linhas por célula
 * (cortando com "..."), cabeçalho repetido a cada página, zebrado e linhas de
 * grupo. As larguras são proporcionais: se a soma passa da página, todas
 * encolhem na mesma proporção. Nasceu no relatório da Solicitação
 * Extraordinária; a `drawTable` do core corta o texto numa linha só.
 */

import type { PDFFont, RGB } from 'pdf-lib';
import { MARGIN, PDF_COLORS, PdfTextWriter, sanitizeText, wrapText } from './core';

export interface ColunaTabelaPdf {
  rotulo: string;
  largura: number;
  alinhar?: 'left' | 'right' | 'center';
  /** Linhas de texto da célula antes de cortar com "..." (padrão 2). */
  maxLinhas?: number;
  /**
   * Largura = maior texto da coluna (cabeçalho ou célula), sem encolher com as
   * outras: para código, CPF, data — que cortado com "..." não serve.
   */
  ajustar?: boolean;
}

export type LinhaTabelaPdf =
  | { celulas: string[]; cores?: (RGB | undefined)[]; negrito?: boolean[] }
  | { grupo: string };

const FONTE = 7;
const ALTURA_LINHA_TEXTO = 8.5;
const PAD = 4;
const MAX_LINHAS_CELULA = 2;

/** Corta com "..." o texto que não cabe na largura. */
function cortar(texto: string, font: PDFFont, largura: number, reticencias = false): string {
  if (!reticencias && font.widthOfTextAtSize(texto, FONTE) <= largura) return texto;
  let t = texto;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, FONTE) > largura) t = t.slice(0, -1);
  return `${t}...`;
}

/** Quebra em até `max` linhas; a última ganha "..." se sobrar texto. Vazio fica vazio. */
function quebrar(texto: string, font: PDFFont, largura: number, max = MAX_LINHAS_CELULA): string[] {
  const limpo = sanitizeText(texto || '').replace(/\s*\n+\s*/g, ' ').trim();
  if (!limpo) return [''];
  const linhas = wrapText(limpo, font, FONTE, largura).map(l => cortar(l, font, largura));
  if (linhas.length <= max) return linhas;
  const corte = linhas.slice(0, max);
  corte[max - 1] = cortar(corte[max - 1], font, largura, true);
  return corte;
}

export function desenharTabela(w: PdfTextWriter, colunas: ColunaTabelaPdf[], linhas: LinhaTabelaPdf[]) {
  if (!linhas.length) return;
  const largura = w.getContentWidth();
  const font = w.getFont();
  const bold = w.getFontBold();
  // Colunas "ajustar": largura do maior texto; as demais dividem o que sobra.
  const fixas = colunas.map((c, i) => {
    if (!c.ajustar) return null;
    let maior = bold.widthOfTextAtSize(sanitizeText(c.rotulo), FONTE);
    for (const l of linhas) {
      if ('grupo' in l) continue;
      const t = sanitizeText(l.celulas[i] ?? '');
      const f = l.negrito?.[i] ? bold : font;
      maior = Math.max(maior, f.widthOfTextAtSize(t, FONTE));
    }
    return Math.ceil(maior + PAD * 2 + 1);
  });
  const somaFixas = fixas.reduce<number>((s, f) => s + (f ?? 0), 0);
  const somaLivres = colunas.reduce((s, c, i) => s + (fixas[i] === null ? c.largura : 0), 0);
  const escala = somaFixas + somaLivres > largura && somaLivres > 0
    ? Math.max(0, largura - somaFixas) / somaLivres
    : 1;
  const cols = colunas.map((c, i) => ({ ...c, largura: fixas[i] ?? c.largura * escala }));
  const alturaCabecalho = 15;

  const cabecalho = () => {
    const page = w.getPage();
    const y = w.getY();
    page.drawRectangle({ x: MARGIN, y: y - alturaCabecalho, width: largura, height: alturaCabecalho, color: PDF_COLORS.tableHeaderBg });
    let x = MARGIN;
    for (const c of cols) {
      const t = cortar(sanitizeText(c.rotulo), bold, c.largura - PAD * 2);
      const tw = bold.widthOfTextAtSize(t, FONTE);
      const tx = c.alinhar === 'right' ? x + c.largura - tw - PAD : c.alinhar === 'center' ? x + (c.largura - tw) / 2 : x + PAD;
      page.drawText(t, { x: tx, y: y - 10, size: FONTE, font: bold, color: PDF_COLORS.cardBg });
      x += c.largura;
    }
    w.setY(y - alturaCabecalho);
  };

  w.ensureSpace(alturaCabecalho + 24);
  cabecalho();

  let zebra = 0;
  for (const linha of linhas) {
    if ('grupo' in linha) {
      const altura = 14;
      const paginaAntes = w.getPage();
      w.ensureSpace(altura + 14);
      if (w.getPage() !== paginaAntes) cabecalho();
      const page = w.getPage();
      const y = w.getY();
      page.drawRectangle({ x: MARGIN, y: y - altura, width: largura, height: altura, color: PDF_COLORS.badgeBlueBg });
      const [texto] = quebrar(linha.grupo, bold, largura - PAD * 2, 1);
      page.drawText(texto, { x: MARGIN + PAD, y: y - 10, size: FONTE + 0.5, font: bold, color: PDF_COLORS.primaryNavy });
      w.setY(y - altura);
      zebra = 0;
      continue;
    }

    const quebradas = cols.map((c, i) => quebrar(linha.celulas[i] ?? '', linha.negrito?.[i] ? bold : font, c.largura - PAD * 2, c.maxLinhas));
    const nLinhas = Math.max(1, ...quebradas.map(q => q.length));
    const altura = nLinhas * ALTURA_LINHA_TEXTO + 5;
    const paginaAntes = w.getPage();
    w.ensureSpace(altura);
    if (w.getPage() !== paginaAntes) cabecalho();
    const page = w.getPage();
    const y = w.getY();
    if (zebra++ % 2 === 1) page.drawRectangle({ x: MARGIN, y: y - altura, width: largura, height: altura, color: PDF_COLORS.tableRowAlt });
    page.drawLine({ start: { x: MARGIN, y: y - altura }, end: { x: MARGIN + largura, y: y - altura }, thickness: 0.4, color: PDF_COLORS.borderLight });

    let x = MARGIN;
    cols.forEach((c, i) => {
      const f = linha.negrito?.[i] ? bold : font;
      const cor = linha.cores?.[i] ?? PDF_COLORS.darkText;
      quebradas[i].forEach((t, j) => {
        const tw = f.widthOfTextAtSize(t, FONTE);
        const tx = c.alinhar === 'right' ? x + c.largura - tw - PAD : c.alinhar === 'center' ? x + (c.largura - tw) / 2 : x + PAD;
        page.drawText(t, { x: tx, y: y - 8 - j * ALTURA_LINHA_TEXTO, size: FONTE, font: f, color: cor });
      });
      x += c.largura;
    });
    w.setY(y - altura);
  }
  w.spacer(10);
}
