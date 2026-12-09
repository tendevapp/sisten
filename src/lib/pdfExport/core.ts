/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Core PDF Export Utilities & Design System para o SISTEN.
 * Fornece componentes de layout estruturados, cabeçalhos executivos,
 * grid de metadados, cartões de ocorrência, tabelas, páginas de anexos
 * fotográficos com referência ao preenchimento, e rodapés oficiais.
 */

import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage, PDFImage, RGB } from 'pdf-lib';
import { localDb } from '../../db/localDb';
import { RequestAttachment } from '../../types';
import { embutirFotoPdf, embutirLogoPdf, LADO_FOTO, type OpcoesFotoPdf } from './fotosPdf';

export const PAGE_WIDTH = 595.28; // A4 portrait, pt
export const PAGE_HEIGHT = 841.89;
export const MARGIN = 40;

const LOGO_HEIGHT = 44; // pt — proporção real do PNG

// Paleta de Cores Corporativa TEN
export const PDF_COLORS = {
  primaryNavy: rgb(0.06, 0.16, 0.32),    // #0f2952 - Azul TEN Primário
  accentBlue: rgb(0.01, 0.52, 0.78),     // #0384c7 - Azul TEN Destaque
  accentPurple: rgb(0.38, 0.20, 0.65),   // #6133a6 - Roxo Sistema
  darkText: rgb(0.09, 0.12, 0.17),       // #171f2c - Texto Principal
  bodyText: rgb(0.20, 0.24, 0.30),       // #333d4d - Texto Secundário
  mutedLabel: rgb(0.45, 0.50, 0.58),     // #738094 - Rótulos Muted
  cardBg: rgb(0.97, 0.98, 0.99),         // #f8fafc - Fundo de Cartões
  cardBorder: rgb(0.88, 0.90, 0.94),     // #e2e8f0 - Borda Sutil
  tableHeaderBg: rgb(0.08, 0.18, 0.35),  // #142e59 - Fundo Header Tabela
  tableRowAlt: rgb(0.96, 0.97, 0.99),    // #f4f6fa - Linha Alternada Tabela
  borderLight: rgb(0.90, 0.92, 0.95),    // #e6ebf2 - Divisores
  // Badges
  badgeGreenBg: rgb(0.88, 0.96, 0.91),
  badgeGreenText: rgb(0.09, 0.48, 0.26),
  badgeAmberBg: rgb(0.99, 0.95, 0.83),
  badgeAmberText: rgb(0.58, 0.38, 0.05),
  badgeRedBg: rgb(0.99, 0.89, 0.89),
  badgeRedText: rgb(0.68, 0.12, 0.12),
  badgeBlueBg: rgb(0.90, 0.94, 0.99),
  badgeBlueText: rgb(0.10, 0.35, 0.65),
  badgePurpleBg: rgb(0.94, 0.91, 0.99),
  badgePurpleText: rgb(0.38, 0.20, 0.65),
};


export function sanitizeText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[•·]/g, '-')
    // Caracteres de controle (TAB colado do SAP/Excel, \r, C1) não existem no
    // WinAnsi das fontes padrão e derrubam o PDF inteiro. \n fica: quem quebra
    // linha (wrapText) separa por ele.
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[\x00-\x09\x0B-\x1F\x7F-\x9F]/g, '')
    .replace(/[^\x00-\xFF]/g, '?');
}

export function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  if (!text) return [''];
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    lines.push(current);
  }
  return lines;
}

export interface HeaderOptions {
  title: string;
  formCode: string;
  protocol?: string;
  emissionDate?: string;
  statusBadge?: string;
  statusColor?: 'green' | 'amber' | 'blue' | 'purple' | 'red';
}

export interface GridField {
  label: string;
  value: string;
  fullWidth?: boolean;
  highlight?: boolean;
  statusBadge?: string;
  statusColor?: 'green' | 'amber' | 'blue' | 'purple' | 'red';
}

export interface PhotoAttachmentItem {
  title: string;
  reference: string;
  source: string; // base64 dataUrl or storage URL
  description?: string;
  timestamp?: string;
}

/** Gerenciador de renderização com grid visual, cartões e design corporativo */
export class PdfTextWriter {
  private page: PDFPage;
  private y: number;
  private readonly contentWidth: number;
  private currentFormCode?: string;
  /** Tamanho da página: A4 retrato, ou paisagem para tabela larga. */
  private readonly larguraPagina: number;
  private readonly alturaPagina: number;

  constructor(
    private doc: PDFDocument,
    private font: PDFFont,
    private fontBold: PDFFont,
    private logo: PDFImage | null = null,
    paisagem = false,
  ) {
    this.larguraPagina = paisagem ? PAGE_HEIGHT : PAGE_WIDTH;
    this.alturaPagina = paisagem ? PAGE_WIDTH : PAGE_HEIGHT;
    this.page = doc.addPage([this.larguraPagina, this.alturaPagina]);
    this.y = this.alturaPagina - MARGIN;
    this.contentWidth = this.larguraPagina - MARGIN * 2;
  }

  getPage(): PDFPage {
    return this.page;
  }

  getY(): number {
    return this.y;
  }

  setY(newY: number) {
    this.y = newY;
  }

  getDoc(): PDFDocument {
    return this.doc;
  }

  getFont(): PDFFont {
    return this.font;
  }

  getFontBold(): PDFFont {
    return this.fontBold;
  }

  getContentWidth(): number {
    return this.contentWidth;
  }

  ensureSpace(needed: number) {
    if (this.y - needed < MARGIN + 28) {
      this.page = this.doc.addPage([this.larguraPagina, this.alturaPagina]);
      this.y = this.alturaPagina - MARGIN;
    }
  }

  spacer(height: number) {
    this.y -= height;
  }

  /** Desenha Cabeçalho Executivo Completo com Logo TEN e Caixa de Protocolo */
  drawDocumentHeader(opts: HeaderOptions) {
    this.currentFormCode = opts.formCode;
    const startY = this.y;

    // 1. Logo à Esquerda
    if (this.logo) {
      const logoWidth = (this.logo.width / this.logo.height) * LOGO_HEIGHT;
      this.page.drawImage(this.logo, {
        x: MARGIN,
        y: startY - LOGO_HEIGHT + 6,
        width: logoWidth,
        height: LOGO_HEIGHT,
      });
    }

    // 2. Caixa de Identificação e Protocolo à Direita
    const rightBoxWidth = 175;
    const rightBoxX = this.larguraPagina - MARGIN - rightBoxWidth;
    const rightBoxY = startY - 48;
    const rightBoxHeight = 52;

    this.page.drawRectangle({
      x: rightBoxX,
      y: rightBoxY,
      width: rightBoxWidth,
      height: rightBoxHeight,
      color: PDF_COLORS.cardBg,
      borderColor: PDF_COLORS.cardBorder,
      borderWidth: 1,
    });

    // Badge do Código do Formulário
    const formBadgeText = sanitizeText(opts.formCode);
    const formBadgeWidth = this.fontBold.widthOfTextAtSize(formBadgeText, 7.5) + 12;
    this.page.drawRectangle({
      x: rightBoxX + rightBoxWidth - formBadgeWidth - 6,
      y: rightBoxY + rightBoxHeight - 16,
      width: formBadgeWidth,
      height: 12,
      color: PDF_COLORS.primaryNavy,
    });
    this.page.drawText(formBadgeText, {
      x: rightBoxX + rightBoxWidth - formBadgeWidth,
      y: rightBoxY + rightBoxHeight - 12.5,
      size: 7.5,
      font: this.fontBold,
      color: rgb(1, 1, 1),
    });

    // Protocolo
    if (opts.protocol) {
      this.page.drawText('PROTOCOLO', {
        x: rightBoxX + 8,
        y: rightBoxY + rightBoxHeight - 14,
        size: 6.5,
        font: this.fontBold,
        color: PDF_COLORS.mutedLabel,
      });
      this.page.drawText(sanitizeText(opts.protocol), {
        x: rightBoxX + 8,
        y: rightBoxY + rightBoxHeight - 24,
        size: 9.5,
        font: this.fontBold,
        color: PDF_COLORS.primaryNavy,
      });
    }

    // Data de Emissão / Status
    const emissao = opts.emissionDate || new Date().toLocaleDateString('pt-BR');
    this.page.drawText(`EMISSÃO: ${sanitizeText(emissao)}`, {
      x: rightBoxX + 8,
      y: rightBoxY + 8,
      size: 7,
      font: this.font,
      color: PDF_COLORS.bodyText,
    });

    this.y = startY - 56;

    // 3. Título Principal do Documento com ajuste dinâmico de tamanho e quebra
    const rawTitle = sanitizeText(opts.title);
    let titleFontSize = 16;
    while (titleFontSize > 12 && this.fontBold.widthOfTextAtSize(rawTitle, titleFontSize) > this.contentWidth) {
      titleFontSize -= 0.5;
    }
    const titleLines = wrapText(rawTitle, this.fontBold, titleFontSize, this.contentWidth);
    for (const line of titleLines) {
      this.page.drawText(line, {
        x: MARGIN,
        y: this.y,
        size: titleFontSize,
        font: this.fontBold,
        color: PDF_COLORS.primaryNavy,
      });
      this.y -= (titleFontSize + 4);
    }
    this.y -= 2;

    // 4. Linha Divisória com Destaque
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y,
      width: this.contentWidth,
      height: 2.5,
      color: PDF_COLORS.accentBlue,
    });
    this.y -= 14;
  }

  /** Desenha Grid Estruturado de Informações (2 ou 3 colunas) com suporte a fullWidth e multilinhas */
  drawInfoGrid(fields: GridField[], columns: 2 | 3 = 2) {
    if (fields.length === 0) return;

    const colWidth = this.contentWidth / columns;
    const rowHeight = 32;

    interface LayoutItem {
      field: GridField;
      row: number;
      col: number;
      colSpan: number;
    }

    let currentRow = 0;
    let currentCol = 0;
    const layoutItems: LayoutItem[] = [];

    for (const field of fields) {
      if (field.fullWidth) {
        if (currentCol > 0) {
          currentRow++;
          currentCol = 0;
        }
        layoutItems.push({
          field,
          row: currentRow,
          col: 0,
          colSpan: columns,
        });
        currentRow++;
        currentCol = 0;
      } else {
        layoutItems.push({
          field,
          row: currentRow,
          col: currentCol,
          colSpan: 1,
        });
        currentCol++;
        if (currentCol >= columns) {
          currentRow++;
          currentCol = 0;
        }
      }
    }

    const numRows = currentCol > 0 ? currentRow + 1 : currentRow;
    const boxHeight = numRows * rowHeight + 10;

    this.ensureSpace(boxHeight + 10);

    const boxY = this.y - boxHeight;

    // Fundo do Card de Informações
    this.page.drawRectangle({
      x: MARGIN,
      y: boxY,
      width: this.contentWidth,
      height: boxHeight,
      color: PDF_COLORS.cardBg,
      borderColor: PDF_COLORS.cardBorder,
      borderWidth: 1,
    });

    // Renderiza cada campo no grid
    layoutItems.forEach(({ field, row, col, colSpan }) => {
      const cellX = MARGIN + col * colWidth + 10;
      const cellWidth = colSpan * colWidth - 20;
      const cellY = this.y - 12 - row * rowHeight;

      // Label
      this.page.drawText(sanitizeText(field.label.toUpperCase()), {
        x: cellX,
        y: cellY,
        size: 7,
        font: this.fontBold,
        color: PDF_COLORS.mutedLabel,
      });

      // Valor ou Badge de Status
      const valor = sanitizeText(field.value || '-');
      if (field.statusBadge) {
        const badgeColors = this.getBadgeColors(field.statusColor || 'blue');
        const badgeText = sanitizeText(field.statusBadge);
        const badgeWidth = this.fontBold.widthOfTextAtSize(badgeText, 8) + 12;

        this.page.drawRectangle({
          x: cellX,
          y: cellY - 14,
          width: badgeWidth,
          height: 13,
          color: badgeColors.bg,
        });
        this.page.drawText(badgeText, {
          x: cellX + 6,
          y: cellY - 10,
          size: 8,
          font: this.fontBold,
          color: badgeColors.fg,
        });
      } else {
        const lines = wrapText(valor, this.fontBold, 8.5, cellWidth);
        if (lines.length > 1) {
          this.page.drawText(lines[0], {
            x: cellX,
            y: cellY - 11,
            size: 8.5,
            font: this.fontBold,
            color: PDF_COLORS.darkText,
          });
          let secondLine = lines.slice(1).join(' ');
          if (this.fontBold.widthOfTextAtSize(secondLine, 8) > cellWidth) {
            while (secondLine.length > 3 && this.fontBold.widthOfTextAtSize(secondLine + '...', 8) > cellWidth) {
              secondLine = secondLine.slice(0, -1);
            }
            secondLine += '...';
          }
          this.page.drawText(secondLine, {
            x: cellX,
            y: cellY - 20.5,
            size: 8,
            font: this.fontBold,
            color: PDF_COLORS.darkText,
          });
        } else {
          this.page.drawText(lines[0] || valor, {
            x: cellX,
            y: cellY - 12,
            size: 9,
            font: this.fontBold,
            color: PDF_COLORS.darkText,
          });
        }
      }
    });

    this.y = boxY - 12;
  }

  /** Desenha Título de Seção com Barra Indicadora */
  drawSectionHeader(title: string, count?: number | string) {
    this.ensureSpace(24);

    const barHeight = 13;
    const barY = this.y - barHeight + 2;

    // Barra indicadora azul à esquerda
    this.page.drawRectangle({
      x: MARGIN,
      y: barY,
      width: 3.5,
      height: barHeight,
      color: PDF_COLORS.accentBlue,
    });

    // Texto da Seção
    const titleText = sanitizeText(title);
    this.page.drawText(titleText, {
      x: MARGIN + 8,
      y: this.y - 10,
      size: 11,
      font: this.fontBold,
      color: PDF_COLORS.primaryNavy,
    });

    // Contador se houver
    if (count !== undefined && count !== null) {
      const countStr = String(count);
      const textWidth = this.fontBold.widthOfTextAtSize(titleText, 11);
      const badgeX = MARGIN + 12 + textWidth;
      const badgeWidth = this.fontBold.widthOfTextAtSize(countStr, 8) + 10;

      this.page.drawRectangle({
        x: badgeX,
        y: this.y - 12,
        width: badgeWidth,
        height: 12,
        color: PDF_COLORS.badgeBlueBg,
      });
      this.page.drawText(countStr, {
        x: badgeX + 5,
        y: this.y - 9,
        size: 8,
        font: this.fontBold,
        color: PDF_COLORS.badgeBlueText,
      });
    }

    this.y -= 18;
  }

  /** Desenha Cartão Formatado para Ocorrência / Evento do Plantão */
  drawOccurrenceCard(opts: {
    index: number;
    time: string;
    sector: string;
    severity?: string;
    vigilante?: string;
    description: string;
  }) {
    const descLines = wrapText(sanitizeText(opts.description), this.font, 8.5, this.contentWidth - 20);
    const cardHeight = 26 + descLines.length * 11 + 6;

    this.ensureSpace(cardHeight + 6);

    const cardY = this.y - cardHeight;

    // Background do Cartão
    this.page.drawRectangle({
      x: MARGIN,
      y: cardY,
      width: this.contentWidth,
      height: cardHeight,
      color: rgb(1, 1, 1),
      borderColor: PDF_COLORS.cardBorder,
      borderWidth: 0.8,
    });

    // Barra de Cabeçalho do Cartão
    this.page.drawRectangle({
      x: MARGIN,
      y: cardY + cardHeight - 18,
      width: this.contentWidth,
      height: 18,
      color: PDF_COLORS.cardBg,
    });

    // Severidade Badge a Direita (calculado antes para reservar limite horizontal)
    let rightLimit = MARGIN + this.contentWidth - 8;
    if (opts.severity) {
      const isAlerta = opts.severity === 'ALERTA' || opts.severity === 'GRAVE';
      const sevColors = isAlerta ? PDF_COLORS.badgeAmberText : PDF_COLORS.badgeBlueText;
      const sevBg = isAlerta ? PDF_COLORS.badgeAmberBg : PDF_COLORS.badgeBlueBg;
      const sevText = sanitizeText(opts.severity);
      const sevWidth = this.fontBold.widthOfTextAtSize(sevText, 7) + 8;
      const sevX = MARGIN + this.contentWidth - sevWidth - 8;
      rightLimit = sevX - 6;

      this.page.drawRectangle({
        x: sevX,
        y: cardY + cardHeight - 14,
        width: sevWidth,
        height: 10,
        color: sevBg,
      });
      this.page.drawText(sevText, {
        x: sevX + 4,
        y: cardY + cardHeight - 11.5,
        size: 7,
        font: this.fontBold,
        color: sevColors,
      });
    }

    const truncarTexto = (texto: string, fonte: PDFFont, tamanho: number, larguraMax: number): string => {
      if (fonte.widthOfTextAtSize(texto, tamanho) <= larguraMax) return texto;
      let t = texto;
      while (t.length > 1 && fonte.widthOfTextAtSize(`${t}...`, tamanho) > larguraMax) {
        t = t.slice(0, -1);
      }
      return `${t}...`;
    };

    const headerY = cardY + cardHeight - 12.5;
    let curX = MARGIN + 8;

    // Tag de Horario
    const timeText = sanitizeText(`[${opts.time}]`);
    this.page.drawText(timeText, {
      x: curX,
      y: headerY,
      size: 8,
      font: this.fontBold,
      color: PDF_COLORS.primaryNavy,
    });
    curX += this.fontBold.widthOfTextAtSize(timeText, 8) + 6;

    // Tag de Setor (posicionada apos horario sem sobrepor vigilante ou badge)
    const rawSector = sanitizeText(opts.sector);
    const vigTextRaw = opts.vigilante ? sanitizeText(`Vigilante: ${opts.vigilante}`) : '';
    const vigWidthRaw = vigTextRaw ? this.font.widthOfTextAtSize(vigTextRaw, 7.5) : 0;
    const espacoDisponivel = Math.max(0, rightLimit - curX);
    const sectorTextFull = `[${rawSector}]`;
    const sectorWidthFull = this.fontBold.widthOfTextAtSize(sectorTextFull, 8);

    const reservaVigilante = vigTextRaw
      ? Math.min(vigWidthRaw + 8, espacoDisponivel * 0.45)
      : 0;
    const maxSectorWidth =
      sectorWidthFull + (vigTextRaw ? vigWidthRaw + 8 : 0) <= espacoDisponivel
        ? espacoDisponivel
        : Math.max(40, espacoDisponivel - reservaVigilante);

    const sectorText =
      sectorWidthFull <= maxSectorWidth
        ? sectorTextFull
        : `[${truncarTexto(rawSector, this.fontBold, 8, Math.max(12, maxSectorWidth - this.fontBold.widthOfTextAtSize('[]', 8)))}]`;

    if (curX < rightLimit) {
      this.page.drawText(sectorText, {
        x: curX,
        y: headerY,
        size: 8,
        font: this.fontBold,
        color: PDF_COLORS.accentBlue,
      });
      curX += this.fontBold.widthOfTextAtSize(sectorText, 8) + 8;
    }

    // Vigilante
    if (vigTextRaw && rightLimit - curX > 24) {
      const vigText = truncarTexto(vigTextRaw, this.font, 7.5, rightLimit - curX);
      this.page.drawText(vigText, {
        x: curX,
        y: headerY,
        size: 7.5,
        font: this.font,
        color: PDF_COLORS.mutedLabel,
      });
    }

    // Linhas de Descrição
    descLines.forEach((line, i) => {
      this.page.drawText(line, {
        x: MARGIN + 10,
        y: cardY + cardHeight - 28 - i * 11,
        size: 8.5,
        font: this.font,
        color: PDF_COLORS.darkText,
      });
    });

    this.y = cardY - 6;
  }

  /** Desenha Tabela de Dados Formatada com Cabeçalho e Linhas Alternadas */
  drawTable(
    headers: { label: string; width: number; align?: 'left' | 'center' | 'right' }[],
    rows: string[][],
    /** Cor de uma célula específica (ex.: divergência em vermelho); `undefined` = cor padrão. */
    cellColor?: (rowIndex: number, colIndex: number) => RGB | undefined,
    /**
     * Coluna de imagem (ex.: assinatura): na célula `colunaImagem`, desenha
     * `imagens[linha]` ajustada à célula em vez do texto. Sem imagem, a
     * célula fica com o texto da linha (vazio = espaço para assinar à mão).
     * Use `drawTableComAssinaturas`, que já embute as imagens.
     */
    opcoes?: {
      alturaLinha?: number;
      colunaImagem?: number;
      imagens?: (PDFImage | null | undefined)[];
      /**
       * Colunas cujo texto quebra em linhas em vez de cortar com "..." — a
       * linha da tabela cresce para caber (ex.: Local no Galpão nas fichas
       * do inventário, que não pode sair abreviado).
       */
      quebrarColunas?: number[];
    },
  ) {
    if (rows.length === 0) return;
    const ENTRELINHA = 9.5;

    const rowHeight = opcoes?.alturaLinha ?? 16;
    const headerHeight = 18;

    this.ensureSpace(headerHeight + rowHeight * 2);

    // Ajusta proporcionalmente as colunas se a soma ultrapassar a largura útil
    const totalHeaderWidth = headers.reduce((sum, h) => sum + h.width, 0);
    const scale = totalHeaderWidth > this.contentWidth ? this.contentWidth / totalHeaderWidth : 1;
    const adjustedHeaders = headers.map(h => ({
      ...h,
      width: h.width * scale,
    }));

    // Cabeçalho da Tabela
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y - headerHeight,
      width: this.contentWidth,
      height: headerHeight,
      color: PDF_COLORS.tableHeaderBg,
    });

    let currentX = MARGIN;
    adjustedHeaders.forEach((h) => {
      const hText = sanitizeText(h.label);
      let textX = currentX + 6;
      if (h.align === 'center') {
        textX = currentX + (h.width - this.fontBold.widthOfTextAtSize(hText, 7.5)) / 2;
      } else if (h.align === 'right') {
        textX = currentX + h.width - this.fontBold.widthOfTextAtSize(hText, 7.5) - 6;
      }

      this.page.drawText(hText, {
        x: textX,
        y: this.y - 12,
        size: 7.5,
        font: this.fontBold,
        color: rgb(1, 1, 1),
      });
      currentX += h.width;
    });

    this.y -= headerHeight;

    // Linhas da Tabela
    rows.forEach((row, rowIndex) => {
      // Células que quebram linha: o texto inteiro, em quantas linhas precisar.
      const quebradas = new Map<number, string[]>();
      for (const colIndex of opcoes?.quebrarColunas ?? []) {
        const h = adjustedHeaders[colIndex];
        if (!h) continue;
        const texto = sanitizeText(row[colIndex] || '-').replace(/\s*\n+\s*/g, ' ');
        quebradas.set(colIndex, wrapText(texto, this.font, 8, h.width - 10));
      }
      const maxLinhas = Math.max(1, ...Array.from(quebradas.values(), l => l.length));
      const alturaDaLinha = Math.max(rowHeight, maxLinhas * ENTRELINHA + 8);

      this.ensureSpace(alturaDaLinha);

      const isAlt = rowIndex % 2 === 1;
      const rowY = this.y - alturaDaLinha;

      if (isAlt) {
        this.page.drawRectangle({
          x: MARGIN,
          y: rowY,
          width: this.contentWidth,
          height: alturaDaLinha,
          color: PDF_COLORS.tableRowAlt,
        });
      }

      // Linha separadora inferior
      this.page.drawLine({
        start: { x: MARGIN, y: rowY },
        end: { x: MARGIN + this.contentWidth, y: rowY },
        thickness: 0.5,
        color: PDF_COLORS.borderLight,
      });

      let cellX = MARGIN;
      adjustedHeaders.forEach((h, colIndex) => {
        if (opcoes?.colunaImagem === colIndex) {
          const img = opcoes.imagens?.[rowIndex];
          if (img) {
            const escala = Math.min(1, (h.width - 8) / img.width, (alturaDaLinha - 4) / img.height);
            const w = img.width * escala;
            const hImg = img.height * escala;
            this.page.drawImage(img, { x: cellX + (h.width - w) / 2, y: rowY + (alturaDaLinha - hImg) / 2, width: w, height: hImg });
            cellX += h.width;
            return;
          }
          // Sem imagem: célula em branco (espaço para assinar no papel).
          if (!row[colIndex]) { cellX += h.width; return; }
        }
        const corCelula = cellColor?.(rowIndex, colIndex);
        const linhas = quebradas.get(colIndex);
        if (linhas) {
          // Bloco de linhas centralizado na altura da linha da tabela.
          const topo = rowY + alturaDaLinha / 2 + (linhas.length * ENTRELINHA) / 2;
          linhas.forEach((linha, i) => {
            const largura = this.font.widthOfTextAtSize(linha, 8);
            const x = h.align === 'center'
              ? cellX + (h.width - largura) / 2
              : h.align === 'right' ? cellX + h.width - largura - 6 : cellX + 6;
            this.page.drawText(linha, {
              x,
              // 1.25: mesma linha de base das células de linha única.
              y: topo - (i + 1) * ENTRELINHA + 1.25,
              size: 8,
              font: corCelula ? this.fontBold : this.font,
              color: corCelula ?? PDF_COLORS.darkText,
            });
          });
          cellX += h.width;
          return;
        }
        // celula e linha unica: \n nao existe no WinAnsi e derruba o PDF
        let cellText = sanitizeText(row[colIndex] || '-').replace(/\s*\n+\s*/g, ' - ');
        const maxCellWidth = h.width - 10;
        if (this.font.widthOfTextAtSize(cellText, 8) > maxCellWidth) {
          while (cellText.length > 3 && this.font.widthOfTextAtSize(cellText + '...', 8) > maxCellWidth) {
            cellText = cellText.slice(0, -1);
          }
          cellText = cellText + '...';
        }
        const textWidth = this.font.widthOfTextAtSize(cellText, 8);
        let textPosX = cellX + 6;

        if (h.align === 'center') {
          textPosX = cellX + (h.width - textWidth) / 2;
        } else if (h.align === 'right') {
          textPosX = cellX + h.width - textWidth - 6;
        }

        this.page.drawText(cellText, {
          x: textPosX,
          // 4.5 na linha padrão de 16; linha mais alta centraliza o texto.
          y: rowY + 4.5 + (alturaDaLinha - 16) / 2,
          size: 8,
          font: corCelula ? this.fontBold : this.font,
          color: corCelula ?? PDF_COLORS.darkText,
        });

        cellX += h.width;
      });

      this.y = rowY;
    });

    this.y -= 10;
  }

  /**
   * Tabela com uma coluna de assinatura: embute as imagens (PNG em data URL)
   * e desenha a tabela com linha mais alta. Assinatura ausente = célula em
   * branco, para assinar à mão na folha impressa.
   */
  async drawTableComAssinaturas(
    headers: { label: string; width: number; align?: 'left' | 'center' | 'right' }[],
    rows: string[][],
    assinaturas: (string | null | undefined)[],
    colunaAssinatura: number,
    cellColor?: (rowIndex: number, colIndex: number) => RGB | undefined,
  ) {
    const imagens = await Promise.all(assinaturas.map(async (a) => {
      if (!a) return null;
      try { return await this.embedPhoto(a, LADO_FOTO.ASSINATURA, { persistir: false }); } catch { return null; }
    }));
    this.drawTable(headers, rows, cellColor, { alturaLinha: 26, colunaImagem: colunaAssinatura, imagens });
  }

  /** Força início de uma nova página A4 */
  addNewPage() {
    this.page = this.doc.addPage([this.larguraPagina, this.alturaPagina]);
    this.y = this.alturaPagina - MARGIN;
  }

  /** Desenha Tabela de Lista de Presença com Assinaturas Digitais Renderizadas */
  async drawAttendanceTableWithSignatures(
    participantes: {
      nome: string;
      cpf: string;
      empresa: string;
      funcao?: string;
      validade_dias?: number;
      assinatura_digital?: string | null;
    }[]
  ) {
    if (participantes.length === 0) return;

    const headerHeight = 18;
    const rowHeight = 32; // Espaço para a assinatura digital

    this.ensureSpace(headerHeight + rowHeight);

    // Cabeçalho
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y - headerHeight,
      width: this.contentWidth,
      height: headerHeight,
      color: PDF_COLORS.tableHeaderBg,
    });

    const cols = [
      { label: 'NOME DO PARTICIPANTE / CPF', width: 165, align: 'left' as const },
      { label: 'EMPRESA', width: 105, align: 'left' as const },
      { label: 'FUNÇÃO / CARGO', width: 85, align: 'left' as const },
      { label: 'VALIDADE', width: 50, align: 'center' as const },
      { label: 'ASSINATURA DIGITAL', width: 110, align: 'center' as const },
    ];

    let curX = MARGIN;
    cols.forEach((c) => {
      const txt = sanitizeText(c.label);
      const w = this.fontBold.widthOfTextAtSize(txt, 7);
      let tx = curX + 6;
      if (c.align === 'center') tx = curX + (c.width - w) / 2;
      this.page.drawText(txt, {
        x: tx,
        y: this.y - 12,
        size: 7,
        font: this.fontBold,
        color: rgb(1, 1, 1),
      });
      curX += c.width;
    });

    this.y -= headerHeight;

    // Linhas
    for (let idx = 0; idx < participantes.length; idx++) {
      const p = participantes[idx];
      this.ensureSpace(rowHeight);

      const rowY = this.y - rowHeight;
      const isAlt = idx % 2 === 1;

      if (isAlt) {
        this.page.drawRectangle({
          x: MARGIN,
          y: rowY,
          width: this.contentWidth,
          height: rowHeight,
          color: PDF_COLORS.tableRowAlt,
        });
      }

      // Divisor inferior
      this.page.drawLine({
        start: { x: MARGIN, y: rowY },
        end: { x: MARGIN + this.contentWidth, y: rowY },
        thickness: 0.5,
        color: PDF_COLORS.borderLight,
      });

      // Nome / CPF
      this.page.drawText(sanitizeText(p.nome), {
        x: MARGIN + 6,
        y: rowY + 18,
        size: 8,
        font: this.fontBold,
        color: PDF_COLORS.darkText,
      });
      this.page.drawText(sanitizeText(`CPF: ${p.cpf}`), {
        x: MARGIN + 6,
        y: rowY + 8,
        size: 7,
        font: this.font,
        color: PDF_COLORS.mutedLabel,
      });

      // Empresa
      this.page.drawText(sanitizeText(p.empresa), {
        x: MARGIN + 165 + 6,
        y: rowY + 13,
        size: 7.5,
        font: this.font,
        color: PDF_COLORS.darkText,
      });

      // Função
      this.page.drawText(sanitizeText(p.funcao || 'VISITANTE'), {
        x: MARGIN + 270 + 6,
        y: rowY + 13,
        size: 7.5,
        font: this.font,
        color: PDF_COLORS.darkText,
      });

      // Validade
      this.page.drawText(sanitizeText(`${p.validade_dias || 90}d`), {
        x: MARGIN + 355 + 14,
        y: rowY + 13,
        size: 7.5,
        font: this.font,
        color: PDF_COLORS.darkText,
      });

      // Assinatura Digital
      const sigCellX = MARGIN + 405;
      const sigCellWidth = 110;

      if (p.assinatura_digital) {
        try {
          const sigImg = await this.embedPhoto(p.assinatura_digital, LADO_FOTO.ASSINATURA, { persistir: false });
          if (sigImg) {
            const maxSigW = 95;
            const maxSigH = 24;
            const scale = Math.min(1, maxSigW / sigImg.width, maxSigH / sigImg.height);
            const sw = sigImg.width * scale;
            const sh = sigImg.height * scale;
            const sx = sigCellX + (sigCellWidth - sw) / 2;
            const sy = rowY + (rowHeight - sh) / 2;

            this.page.drawImage(sigImg, {
              x: sx,
              y: sy,
              width: sw,
              height: sh,
            });
          }
        } catch {
          this.page.drawText('[ASSINADA]', {
            x: sigCellX + 25,
            y: rowY + 12,
            size: 7.5,
            font: this.fontBold,
            color: PDF_COLORS.badgeGreenText,
          });
        }
      } else {
        this.page.drawText('(Pendente de Assinatura)', {
          x: sigCellX + 10,
          y: rowY + 12,
          size: 7,
          font: this.font,
          color: PDF_COLORS.mutedLabel,
        });
      }

      this.y = rowY;
    }

    this.y -= 10;
  }

  /** Desenha Caixa de Chamada / Texto de Observações ou Termo */
  drawCallout(title: string, text: string, italic: boolean = false) {
    const lines = wrapText(sanitizeText(text), italic ? this.font : this.font, 8.5, this.contentWidth - 24);
    const boxHeight = 18 + lines.length * 11 + 6;

    this.ensureSpace(boxHeight + 8);

    const boxY = this.y - boxHeight;

    // Fundo
    this.page.drawRectangle({
      x: MARGIN,
      y: boxY,
      width: this.contentWidth,
      height: boxHeight,
      color: PDF_COLORS.cardBg,
      borderColor: PDF_COLORS.cardBorder,
      borderWidth: 1,
    });

    // Barra azul lateral
    this.page.drawRectangle({
      x: MARGIN,
      y: boxY,
      width: 3,
      height: boxHeight,
      color: PDF_COLORS.accentBlue,
    });

    // Título
    this.page.drawText(sanitizeText(title.toUpperCase()), {
      x: MARGIN + 10,
      y: boxY + boxHeight - 12,
      size: 7.5,
      font: this.fontBold,
      color: PDF_COLORS.primaryNavy,
    });

    // Linhas
    lines.forEach((l, i) => {
      this.page.drawText(l, {
        x: MARGIN + 10,
        y: boxY + boxHeight - 24 - i * 11,
        size: 8.5,
        font: this.font,
        color: PDF_COLORS.bodyText,
      });
    });

    this.y = boxY - 10;
  }

  /**
   * Renderiza Páginas de Anexos Fotográficos com Referência ao Preenchimento
   */
  async drawPhotoAttachments(photos: PhotoAttachmentItem[]) {
    if (!photos || photos.length === 0) return;

    for (let i = 0; i < photos.length; i++) {
      const photo = photos[i];
      // Adiciona uma nova página A4 para o anexo fotográfico
      this.page = this.doc.addPage([this.larguraPagina, this.alturaPagina]);
      this.y = this.alturaPagina - MARGIN;

      // Cabeçalho da Página de Anexo
      this.drawSectionHeader(`EVIDÊNCIA FOTOGRÁFICA / ANEXO #${i + 1} DE ${photos.length}`, photo.title);

      // Card de Referência ao Lançamento / Preenchimento
      const gridItems: GridField[] = [
        { label: 'Referência do Registro', value: photo.title },
        { label: 'Detalhamento / Local', value: photo.reference },
      ];
      if (photo.timestamp) {
        gridItems.push({ label: 'Data / Horário do Registro', value: photo.timestamp });
      }
      this.drawInfoGrid(gridItems, 2);

      if (photo.description) {
        this.drawCallout('Descrição / Apontamento da Ocorrência', photo.description);
      }

      this.spacer(8);

      // Carrega e embute a imagem
      try {
        const img = await this.embedPhoto(photo.source);
        if (img) {
          const availableWidth = this.contentWidth;
          const availableHeight = Math.max(160, this.y - MARGIN - 40);

          const scale = Math.min(
            1,
            availableWidth / img.width,
            availableHeight / img.height
          );
          const drawWidth = img.width * scale;
          const drawHeight = img.height * scale;

          const posX = MARGIN + (availableWidth - drawWidth) / 2;
          const posY = this.y - drawHeight - 10;

          // Moldura decorativa em volta da foto
          this.page.drawRectangle({
            x: posX - 4,
            y: posY - 4,
            width: drawWidth + 8,
            height: drawHeight + 8,
            color: PDF_COLORS.cardBg,
            borderColor: PDF_COLORS.cardBorder,
            borderWidth: 1,
          });

          // Desenha a imagem
          this.page.drawImage(img, {
            x: posX,
            y: posY,
            width: drawWidth,
            height: drawHeight,
          });

          this.y = posY - 20;
        }
      } catch (e) {
        console.error('Falha ao renderizar imagem do anexo:', e);
        this.drawCallout('Aviso de Anexo', 'Não foi possível carregar ou decodificar a imagem deste anexo.');
      }
    }
  }

  /**
   * Converte fonte de imagem (data:, URL ou caminho no bucket de anexos) em
   * PDFImage, reduzida a `ladoMax` px (ver `fotosPdf.ts`). Só caminho de bucket
   * é assinado; URL e data: vão direto.
   */
  async embedPhoto(source: string, ladoMax: number = LADO_FOTO.PAGINA, opcoes?: OpcoesFotoPdf): Promise<PDFImage | null> {
    if (!source) return null;
    const url = /^(data:|https?:|blob:)/i.test(source)
      ? source
      : await localDb.getAttachmentUrl(source).catch(() => null);
    return embutirFotoPdf(this.doc, url, ladoMax, opcoes);
  }

  /** Desenha Bloco com Linhas de Assinatura */
  drawSignatures(signers: { role: string; name?: string }[]) {
    if (signers.length === 0) return;

    this.ensureSpace(55);

    const count = signers.length;
    const colWidth = this.contentWidth / count;
    const lineY = this.y - 30;

    signers.forEach((s, idx) => {
      const startX = MARGIN + idx * colWidth + 16;
      const endX = MARGIN + (idx + 1) * colWidth - 16;
      const midX = (startX + endX) / 2;

      // Linha de assinatura
      this.page.drawLine({
        start: { x: startX, y: lineY },
        end: { x: endX, y: lineY },
        thickness: 0.8,
        color: PDF_COLORS.darkText,
      });

      // Nome
      if (s.name) {
        const nameText = sanitizeText(s.name);
        const nameWidth = this.fontBold.widthOfTextAtSize(nameText, 8);
        this.page.drawText(nameText, {
          x: midX - nameWidth / 2,
          y: lineY - 10,
          size: 8,
          font: this.fontBold,
          color: PDF_COLORS.darkText,
        });
      }

      // Cargo / Papel
      const roleText = sanitizeText(s.role.toUpperCase());
      const roleWidth = this.font.widthOfTextAtSize(roleText, 7);
      this.page.drawText(roleText, {
        x: midX - roleWidth / 2,
        y: lineY - 19,
        size: 7,
        font: this.font,
        color: PDF_COLORS.mutedLabel,
      });
    });

    this.y = lineY - 26;
  }

  /**
   * Bloco de assinaturas que tambem suporta assinatura digital (PNG data URL)
   * desenhada acima da linha, mantendo o espaco em branco quando nao ha imagem.
   */
  async drawSignaturesWithImages(
    signers: { role: string; name?: string; signature?: string | null }[],
  ) {
    if (signers.length === 0) return;

    this.ensureSpace(70);

    const count = signers.length;
    const colWidth = this.contentWidth / count;
    const lineY = this.y - 44;

    for (let idx = 0; idx < signers.length; idx++) {
      const s = signers[idx];
      const startX = MARGIN + idx * colWidth + 16;
      const endX = MARGIN + (idx + 1) * colWidth - 16;
      const midX = (startX + endX) / 2;

      if (s.signature && s.signature.startsWith('data:image/')) {
        try {
          const base64 = s.signature.split(',')[1];
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const sigImg = s.signature.includes('image/png')
            ? await this.doc.embedPng(bytes)
            : await this.doc.embedJpg(bytes);
          const maxW = Math.max(40, endX - startX - 12);
          const maxH = 36;
          const dims = sigImg.scaleToFit(maxW, maxH);
          this.page.drawImage(sigImg, {
            x: midX - dims.width / 2,
            y: lineY + 3,
            width: dims.width,
            height: dims.height,
          });
        } catch (err) {
          console.warn('Falha ao embutir assinatura digital no PDF:', err);
        }
      }

      this.page.drawLine({
        start: { x: startX, y: lineY },
        end: { x: endX, y: lineY },
        thickness: 0.8,
        color: PDF_COLORS.darkText,
      });

      if (s.name) {
        const nameText = sanitizeText(s.name);
        const nameWidth = this.fontBold.widthOfTextAtSize(nameText, 8);
        this.page.drawText(nameText, {
          x: midX - nameWidth / 2,
          y: lineY - 10,
          size: 8,
          font: this.fontBold,
          color: PDF_COLORS.darkText,
        });
      }

      const roleText = sanitizeText(s.role.toUpperCase());
      const roleWidth = this.font.widthOfTextAtSize(roleText, 7);
      this.page.drawText(roleText, {
        x: midX - roleWidth / 2,
        y: lineY - 19,
        size: 7,
        font: this.font,
        color: PDF_COLORS.mutedLabel,
      });
    }

    this.y = lineY - 26;
  }

  /** Aplica Numeração de Página e Rodapé Oficial em Todas as Páginas */
  finalizeDoc(formCode?: string) {
    const pages = this.doc.getPages();
    const totalPages = pages.length;
    const code = sanitizeText(formCode || this.currentFormCode || 'SISTEN');

    pages.forEach((page, index) => {
      const pageNum = index + 1;

      // Linha divisória de rodapé
      page.drawLine({
        start: { x: MARGIN, y: 30 },
        end: { x: page.getWidth() - MARGIN, y: 30 },
        thickness: 0.5,
        color: PDF_COLORS.borderLight,
      });

      // Texto à esquerda
      page.drawText(`SISTEN · Torres Eólicas do Nordeste (TEN) · ${code}`, {
        x: MARGIN,
        y: 20,
        size: 7,
        font: this.font,
        color: PDF_COLORS.mutedLabel,
      });

      // Numeração à direita
      const pageText = `Página ${pageNum} de ${totalPages}`;
      const textWidth = this.font.widthOfTextAtSize(pageText, 7);
      page.drawText(pageText, {
        x: page.getWidth() - MARGIN - textWidth,
        y: 20,
        size: 7,
        font: this.fontBold,
        color: PDF_COLORS.mutedLabel,
      });
    });
  }

  // Compatibilidade com chamadas antigas
  drawTitle(text: string) {
    this.ensureSpace(24);
    this.page.drawText(sanitizeText(text), {
      x: MARGIN,
      y: this.y,
      size: 16,
      font: this.fontBold,
      color: PDF_COLORS.primaryNavy,
    });
    this.y -= 22;
  }

  drawSubtitle(text: string) {
    this.drawSectionHeader(text);
  }

  drawField(label: string, value: string) {
    this.drawInfoGrid([{ label, value }], 2);
  }

  drawTableRow(text: string) {
    this.ensureSpace(14);
    const lines = wrapText(sanitizeText(text), this.font, 8.5, this.contentWidth);
    for (const line of lines) {
      this.ensureSpace(12);
      this.page.drawText(line, {
        x: MARGIN,
        y: this.y,
        size: 8.5,
        font: this.font,
        color: PDF_COLORS.bodyText,
      });
      this.y -= 12;
    }
    this.y -= 2;
  }

  private getBadgeColors(statusColor: string): { bg: RGB; fg: RGB } {
    switch (statusColor) {
      case 'green':
        return { bg: PDF_COLORS.badgeGreenBg, fg: PDF_COLORS.badgeGreenText };
      case 'amber':
        return { bg: PDF_COLORS.badgeAmberBg, fg: PDF_COLORS.badgeAmberText };
      case 'red':
        return { bg: PDF_COLORS.badgeRedBg, fg: PDF_COLORS.badgeRedText };
      case 'purple':
        return { bg: PDF_COLORS.badgePurpleBg, fg: PDF_COLORS.badgePurpleText };
      case 'blue':
      default:
        return { bg: PDF_COLORS.badgeBlueBg, fg: PDF_COLORS.badgeBlueText };
    }
  }
}

export async function createDoc(
  logoPath = '/logo-adm.png'
): Promise<{ doc: PDFDocument; font: PDFFont; fontBold: PDFFont; logo: PDFImage | null }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  // O PNG original tem 1920 px para um logo de 44 pt: reduzido, cada PDF fica ~200 KB mais leve.
  const logo = await embutirLogoPdf(doc, logoPath);

  return { doc, font, fontBold, logo };
}

/** Anexo de imagem numa página inteira, reduzido à resolução da página. */
async function embedImageAttachment(doc: PDFDocument, url: string): Promise<void> {
  const image = await embutirFotoPdf(doc, url, LADO_FOTO.PAGINA);
  if (!image) throw new Error('Imagem do anexo não pôde ser lida');

  const scale = Math.min(1, (PAGE_WIDTH - MARGIN * 2) / image.width, (PAGE_HEIGHT - MARGIN * 2) / image.height);
  const w = image.width * scale;
  const h = image.height * scale;

  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  page.drawImage(image, {
    x: (PAGE_WIDTH - w) / 2,
    y: (PAGE_HEIGHT - h) / 2,
    width: w,
    height: h,
  });
}

async function mergePdfAttachment(doc: PDFDocument, bytes: ArrayBuffer): Promise<void> {
  const attachmentDoc = await PDFDocument.load(bytes);
  const pages = await doc.copyPages(attachmentDoc, attachmentDoc.getPageIndices());
  pages.forEach((p) => doc.addPage(p));
}

export async function embedAttachments(doc: PDFDocument, attachments: RequestAttachment[]): Promise<string[]> {
  const failed: string[] = [];
  for (const attachment of attachments) {
    try {
      const path = attachment.storage_path || attachment.url;
      const signedUrl = await localDb.getAttachmentUrl(path);
      if (!signedUrl) throw new Error('URL do anexo indisponível');

      if (attachment.mime_type === 'application/pdf') {
        const response = await fetch(signedUrl);
        if (!response.ok) throw new Error(`Falha ao baixar anexo (${response.status})`);
        await mergePdfAttachment(doc, await response.arrayBuffer());
      } else {
        await embedImageAttachment(doc, signedUrl);
      }
    } catch (e) {
      console.error(`Falha ao incluir anexo "${attachment.name}" no PDF:`, e);
      failed.push(attachment.name);
    }
  }
  return failed;
}

export interface PdfGerado {
  doc?: PDFDocument;
  bytes: Uint8Array;
  nomeArquivo: string;
  titulo: string;
}

export async function docToPdfGerado(doc: PDFDocument, filename: string, title?: string): Promise<PdfGerado> {
  const bytes = await doc.save();
  return {
    doc,
    bytes,
    nomeArquivo: filename,
    titulo: title || filename,
  };
}

export function baixarPdfGerado(pdf: PdfGerado): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([pdf.bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = pdf.nomeArquivo;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadPdf(doc: PDFDocument, filename: string): Promise<void> {
  const pdfBytes = await doc.save();
  if (typeof document === 'undefined') return;
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
