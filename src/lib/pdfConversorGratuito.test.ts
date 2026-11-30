/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  ConversaoCanceladaError,
  PdfSemTextoNativoError,
  converterPdfGratuitoParaMarkdown,
  estruturarPaginaEmMarkdown,
  limparTextoOcrParaMarkdown,
} from './pdfConversorGratuito';

describe('pdfConversorGratuito', () => {
  describe('estruturarPaginaEmMarkdown', () => {
    it('identifica titulos por escala de fonte, listas e tabelas GFM', () => {
      const md = estruturarPaginaEmMarkdown([
        { x: 50, y: 760, str: 'CONTRATO DE PRESTACAO DE SERVICOS', height: 18, width: 280 },
        { x: 50, y: 720, str: 'CLAUSULA PRIMEIRA - DO OBJETO', height: 13.5, width: 220 },
        { x: 50, y: 695, str: 'A contratada obriga-se a executar os servicos descritos.', height: 10, width: 260 },
        { x: 50, y: 681, str: '• Manutencao preventiva mensal', height: 10, width: 150 },
        { x: 50, y: 667, str: '▪ Relatorio tecnico de conformidade', height: 10, width: 170 },
        // Bloco tabular com 3 colunas
        { x: 50, y: 620, str: 'Item', height: 10, width: 25 },
        { x: 140, y: 620, str: 'Descricao', height: 10, width: 55 },
        { x: 350, y: 620, str: 'Valor', height: 10, width: 35 },
        { x: 50, y: 604, str: '01', height: 10, width: 15 },
        { x: 140, y: 604, str: 'Inspecao | Nivel A', height: 10, width: 100 },
        { x: 350, y: 604, str: 'R$ 12.500,00', height: 10, width: 70 },
      ]);

      expect(md).toContain('## CONTRATO DE PRESTACAO DE SERVICOS');
      expect(md).toContain('### CLAUSULA PRIMEIRA - DO OBJETO');
      expect(md).toContain('- Manutencao preventiva mensal');
      expect(md).toContain('- Relatorio tecnico de conformidade');
      expect(md).toContain('| Item | Descricao | Valor |');
      expect(md).toContain('| --- | --- | --- |');
      expect(md).toContain('| 01 | Inspecao \\| Nivel A | R$ 12.500,00 |');
    });
  });

  describe('limparTextoOcrParaMarkdown', () => {
    it('remove espacos excessivos, normaliza bullets e preserva paragrafos', () => {
      const limpo = limparTextoOcrParaMarkdown(
        '\r\n  CLAUSULA   1   \r\n\r\n\r\n•  Prazo de  30 dias\n▪  Multa contratual\n\n\nAssinatura  final  '
      );

      expect(limpo).toBe('CLAUSULA 1\n\n- Prazo de 30 dias\n- Multa contratual\n\nAssinatura final');
    });
  });

  describe('converterPdfGratuitoParaMarkdown', () => {
    it('converte PDF digital 100% nativo com custo zero sem acionar OCR', async () => {
      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([600, 400]);
      page.drawText('CONTRATO NUMERO 4600001234', { x: 50, y: 350, size: 16 });
      page.drawText('Objeto: fornecimento continuo de servicos especializados de manutencao industrial.', {
        x: 50, y: 310, size: 10,
      });

      const bytes = await pdfDoc.save();
      const ocrSpy = vi.fn();

      const res = await converterPdfGratuitoParaMarkdown(bytes, {
        modo: 'auto',
        ocrPaginaFn: ocrSpy,
      });

      expect(ocrSpy).not.toHaveBeenCalled();
      expect(res.custoBrl).toBe(0);
      expect(res.custoUsd).toBe(0);
      expect(res.metodo).toBe('Nativo (pdf.js)');
      expect(res.paginas).toBe(1);
      expect(res.paginasNativas).toBe(1);
      expect(res.paginasOcr).toBe(0);
      expect(res.markdown).toContain('CONTRATO NUMERO 4600001234');
      expect(res.markdown).toContain('manutencao industrial');
    });

    it('aplica estrategia hibrida (pdf.js + OCR) apenas na pagina escaneada', async () => {
      const pdfDoc = await PDFDocument.create();
      const page1 = pdfDoc.addPage([600, 400]);
      page1.drawText('Primeira pagina digital do contrato com texto vetorial suficiente para extracao direta.', {
        x: 50, y: 340, size: 11,
      });
      // Pagina 2 sem texto (simula anexo assinado escaneado)
      pdfDoc.addPage([600, 400]);

      const bytes = await pdfDoc.save();
      const ocrSpy = vi.fn().mockResolvedValue('ANEXO I ASSINADO\n\nTexto recuperado via OCR local.');

      const res = await converterPdfGratuitoParaMarkdown(bytes, {
        modo: 'auto',
        ocrPaginaFn: ocrSpy,
      });

      expect(ocrSpy).toHaveBeenCalledTimes(1);
      expect(ocrSpy).toHaveBeenCalledWith(2);
      expect(res.metodo).toBe('Híbrido (pdf.js + Tesseract.js)');
      expect(res.paginasNativas).toBe(1);
      expect(res.paginasOcr).toBe(1);
      expect(res.markdown).toContain('## Página 1');
      expect(res.markdown).toContain('## Página 2');
      expect(res.markdown).toContain('Texto recuperado via OCR local.');
    });

    it('lanca PdfSemTextoNativoError no modo nativo quando o PDF nao tem texto digital', async () => {
      const pdfDoc = await PDFDocument.create();
      pdfDoc.addPage([600, 400]);
      const bytes = await pdfDoc.save();

      await expect(
        converterPdfGratuitoParaMarkdown(bytes, { modo: 'nativo' })
      ).rejects.toThrow(PdfSemTextoNativoError);
    });

    it('usa OCR em todas as paginas quando modo = ocr', async () => {
      const pdfDoc = await PDFDocument.create();
      const p1 = pdfDoc.addPage([600, 400]);
      p1.drawText('Texto que sera ignorado quando OCR forcado estiver ativo no conversor.', {
        x: 50, y: 340, size: 11,
      });
      const bytes = await pdfDoc.save();

      const ocrSpy = vi.fn().mockResolvedValue('Conteudo lido por OCR forcado');
      const res = await converterPdfGratuitoParaMarkdown(bytes, {
        modo: 'ocr',
        ocrPaginaFn: ocrSpy,
      });

      expect(ocrSpy).toHaveBeenCalledWith(1);
      expect(res.metodo).toBe('OCR local (Tesseract.js)');
      expect(res.paginasNativas).toBe(0);
      expect(res.paginasOcr).toBe(1);
      expect(res.markdown).toContain('Conteudo lido por OCR forcado');
    });

    it('respeita cancelamento via AbortSignal', async () => {
      const pdfDoc = await PDFDocument.create();
      pdfDoc.addPage([600, 400]);
      const bytes = await pdfDoc.save();
      const ctrl = new AbortController();
      ctrl.abort();

      await expect(
        converterPdfGratuitoParaMarkdown(bytes, { signal: ctrl.signal })
      ).rejects.toThrow(ConversaoCanceladaError);
    });
  });
});
