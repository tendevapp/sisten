import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { EstoqueItem } from '../../types';
import { gerarPacoteFichasDuplas } from '../inventarioFichasDuplas';
import {
  COLUNA_LOCAL_FICHA_PDF,
  COLUNAS_FICHA_PDF,
  gerarInventarioFichasDuplasPdf,
  montarLinhasTabelaPdfCego,
} from './exportInventarioFichasPdf';

const ESTOQUE_TESTE: EstoqueItem[] = [
  {
    id: 1,
    material: '1356470',
    txt_breve_material: 'ABAFADOR CONCHA PR/VM 18DB',
    umb: 'UN',
    quantidade: 77777,
    preco_medio: 888.88,
    valor_total: 999999,
    deposito: '0002',
    posicao_estoque: '102.010100',
  },
  {
    id: 2,
    material: '100000000000001865',
    txt_breve_material: 'CATALIZADOR BARRI80 B',
    umb: 'UN',
    quantidade: 54321,
    preco_medio: 123.45,
    valor_total: 654321,
    deposito: '0003',
    posicao_estoque: '103.050200',
  },
];

describe('exportInventarioFichasPdf', () => {
  it('omite completamente o saldo ZL0024, PMM e valor total das linhas da ficha cega', () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: ESTOQUE_TESTE,
      quantidadeDuplas: 2,
      integrantesPorDupla: ['João / Pedro', 'Maria / Lucas'],
    });

    for (const ficha of pacote.fichas) {
      const linhas = montarLinhasTabelaPdfCego(ficha.itens);
      const textoSerializado = JSON.stringify(linhas);
      expect(textoSerializado).not.toContain('77777');
      expect(textoSerializado).not.toContain('999999');
      expect(textoSerializado).not.toContain('888.88');
      expect(textoSerializado).not.toContain('54321');
      expect(textoSerializado).not.toContain('654321');
    }
  });

  it('gera PDF valido com quebra de pagina separando cada dupla para impressao', async () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: ESTOQUE_TESTE,
      quantidadeDuplas: 2,
      integrantesPorDupla: ['João / Pedro', 'Maria / Lucas'],
    });

    const pdf = await gerarInventarioFichasDuplasPdf(pacote, {
      codigoInventario: 'INV-091226-01',
      data: '2026-12-09',
      responsavel: 'André Araújo',
    });

    expect(pdf.bytes.byteLength).toBeGreaterThan(1000);
    expect(pdf.nomeArquivo).toBe('fichas_contagem_duplas_INV-091226-01.pdf');
    // 2 duplas ativas -> pelo menos 2 paginas distintas (1 por dupla)
    expect(pdf.doc?.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('coluna Material cabe o codigo SAP de 18 digitos sem abreviar', async () => {
    const doc = await PDFDocument.create();
    const fonte = await doc.embedFont(StandardFonts.Helvetica);
    const material = COLUNAS_FICHA_PDF.find(c => c.label === 'Material')!;
    // drawTable: fonte 8 e 10pt de folga na celula; corta com "..." acima disso.
    expect(fonte.widthOfTextAtSize('100000000000001865', 8)).toBeLessThanOrEqual(material.width - 10);
    // Soma igual a largura util (762pt): nada e reescalado.
    expect(COLUNAS_FICHA_PDF.reduce((s, c) => s + c.width, 0)).toBe(762);
  });

  it('local no galpao sai por extenso, sem Bl./And./Ap. e sem reticencias', () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: [{ ...ESTOQUE_TESTE[0], material: '9990001', posicao_estoque: '104.210204' }],
      quantidadeDuplas: 1,
    });
    const [linha] = montarLinhasTabelaPdfCego(pacote.fichas[0].itens);
    const local = linha[COLUNA_LOCAL_FICHA_PDF];
    expect(local).toContain('Bloco 21');
    expect(local).not.toMatch(/Bl\.|And\.|Ap\.|\.\.\./);
  });
});

