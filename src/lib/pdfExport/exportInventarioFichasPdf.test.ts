import { describe, expect, it } from 'vitest';
import type { EstoqueItem } from '../../types';
import { gerarPacoteFichasDuplas } from '../inventarioFichasDuplas';
import {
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
});
