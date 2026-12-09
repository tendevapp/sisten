import { describe, expect, it } from 'vitest';
import type { EstoqueItem } from '../types';
import {
  consolidarBaseZl0024,
  gerarCodigosDuplas,
  gerarPacoteFichasDuplas,
} from './inventarioFichasDuplas';

function itemZl(parcial: Partial<EstoqueItem> & { material: string }): EstoqueItem {
  return {
    id: Math.floor(Math.random() * 1_000_000),
    deposito: '0002',
    txt_breve_material: `ITEM ${parcial.material}`,
    quantidade: 10,
    umb: 'UN',
    preco_medio: 5,
    valor_total: 50,
    ...parcial,
  };
}

describe('inventarioFichasDuplas', () => {
  it('gera codigos sequenciais de duplas A, B, C... e aplica nomes personalizados', () => {
    const duplas = gerarCodigosDuplas(3, ['João / Pedro', '', 'Ana / Carlos']);
    expect(duplas.map((d) => d.codigo)).toEqual(['A', 'B', 'C']);
    expect(duplas[0].rotulo).toBe('Dupla A — João / Pedro');
    expect(duplas[1].rotulo).toBe('Dupla B');
    expect(duplas[2].rotulo).toBe('Dupla C — Ana / Carlos');
  });

  it('consolida ZL0024 somando depositos validos, ignorando depositos fora do inventario e preservando codigo SAP de 18 digitos', () => {
    const estoque: EstoqueItem[] = [
      itemZl({
        material: '100000000000001865',
        txt_breve_material: 'CATALIZADOR BARRI80 B',
        deposito: '0002',
        quantidade: 400,
        valor_total: 14472,
        umb: 'UN',
        posicao_estoque: '102.040100',
      }),
      itemZl({
        material: '100000000000001865',
        txt_breve_material: 'CATALIZADOR BARRI80 B',
        deposito: '1000',
        quantidade: 42,
        valor_total: 1520,
        umb: 'UN',
        posicao_estoque: 'AREA RECEB',
      }),
      // Deposito 0105 nao entra no inventario
      itemZl({
        material: '100000000000001865',
        txt_breve_material: 'CATALIZADOR BARRI80 B',
        deposito: '0105',
        quantidade: 99,
        valor_total: 9999,
        umb: 'UN',
      }),
    ];

    const base = consolidarBaseZl0024(estoque);
    expect(base).toHaveLength(1);
    expect(base[0].material).toBe('100000000000001865');
    expect(base[0].stockUl).toBe(442);
    expect(base[0].valorTotal).toBe(15992);
    expect(base[0].pmm).toBeCloseTo(15992 / 442, 4);
    expect(base[0].posicoes).toContain('102.040100');
  });

  it('nunca coloca 2 duplas no mesmo bloco/prateleira fisica quando ha blocos suficientes e mantem zonas contiguas', () => {
    // 6 blocos na Rua 02 (01..06), varios andares/apartamentos no mesmo bloco
    const estoque: EstoqueItem[] = [
      itemZl({ material: '1001', txt_breve_material: 'ITEM B1-A1', posicao_estoque: '102.010100' }),
      itemZl({ material: '1002', txt_breve_material: 'ITEM B1-A2', posicao_estoque: '102.010200' }),
      itemZl({ material: '1003', txt_breve_material: 'ITEM B1-A3', posicao_estoque: '102.010300' }),
      itemZl({ material: '1004', txt_breve_material: 'ITEM B2-A1', posicao_estoque: '102.020100' }),
      itemZl({ material: '1005', txt_breve_material: 'ITEM B2-A2', posicao_estoque: '102.020200' }),
      itemZl({ material: '1006', txt_breve_material: 'ITEM B3-A1', posicao_estoque: '102.030100' }),
      itemZl({ material: '1007', txt_breve_material: 'ITEM B4-A1', posicao_estoque: '102.040100' }),
      itemZl({ material: '1008', txt_breve_material: 'ITEM B4-A2', posicao_estoque: '102.040200' }),
      itemZl({ material: '1009', txt_breve_material: 'ITEM B5-A1', posicao_estoque: '102.050100' }),
      itemZl({ material: '1010', txt_breve_material: 'ITEM B5-A2', posicao_estoque: '102.050200' }),
      itemZl({ material: '1011', txt_breve_material: 'ITEM B6-A1', posicao_estoque: '102.060100' }),
      itemZl({ material: '1012', txt_breve_material: 'ITEM B6-A2', posicao_estoque: '102.060200' }),
    ];

    const pacote = gerarPacoteFichasDuplas({
      estoque,
      quantidadeDuplas: 3,
      modoBalanceamento: 'itens',
    });

    expect(pacote.fichas).toHaveLength(3);

    // Verifica disjuncao absoluta de prateleiras/blocos entre as 3 duplas
    const blocosPorDupla = pacote.fichas.map(
      (f) => new Set(f.itens.map((i) => i.item.chavePrateleira)),
    );
    for (let i = 0; i < blocosPorDupla.length; i++) {
      for (let j = i + 1; j < blocosPorDupla.length; j++) {
        for (const bloco of blocosPorDupla[i]) {
          expect(blocosPorDupla[j].has(bloco)).toBe(false);
        }
      }
    }

    // Carga equilibrada: 12 itens em 6 blocos para 3 duplas -> nenhuma dupla sobrecarregada
    const contagens = pacote.fichas.map((f) => f.totalItens);
    expect(contagens.reduce((a, b) => a + b, 0)).toBe(12);
    expect(Math.max(...contagens) - Math.min(...contagens)).toBeLessThanOrEqual(2);

    // Rotacao automatica de Dupla 2 para recontagem cruzada (A->B, B->C, C->A)
    expect(pacote.fichas[0].itens[0].dupla1).toBe('A');
    expect(pacote.fichas[0].itens[0].dupla2).toBe('B');
    expect(pacote.fichas[1].itens[0].dupla1).toBe('B');
    expect(pacote.fichas[1].itens[0].dupla2).toBe('C');
    expect(pacote.fichas[2].itens[0].dupla1).toBe('C');
    expect(pacote.fichas[2].itens[0].dupla2).toBe('A');
  });

  it('equaliza esforco considerando itens pesados/medidos (KG, M, L) e compensa diferencas com itens sem posicao agrupados por familia', () => {
    const estoque: EstoqueItem[] = [
      // Bloco 01 tem 2 itens pesados em KG/M (esforco maior: 4 min cada = 8 min)
      itemZl({ material: '2001', txt_breve_material: 'ARAME SOLDA 1', umb: 'KG', posicao_estoque: '101.010100' }),
      itemZl({ material: '2002', txt_breve_material: 'CABO COBRE 2', umb: 'M', posicao_estoque: '101.010200' }),
      // Bloco 02 tem 1 item simples UN (esforco menor: 2 min)
      itemZl({ material: '2003', txt_breve_material: 'LUVA VAQUETA', umb: 'UN', posicao_estoque: '101.020100' }),
      // Familia BROCA sem posicao (2 itens x 3 min = 6 min) -> deve ir para a dupla mais leve (Bloco 02)
      itemZl({ material: '2004', txt_breve_material: 'BROCA PAR 10MM', umb: 'UN', posicao_estoque: '' }),
      itemZl({ material: '2005', txt_breve_material: 'BROCA PAR 12MM', umb: 'UN', posicao_estoque: '' }),
    ];

    const pacote = gerarPacoteFichasDuplas({
      estoque,
      quantidadeDuplas: 2,
      modoBalanceamento: 'esforco',
    });

    expect(pacote.fichas).toHaveLength(2);
    // Dupla A fica com Bloco 01 (8 min), Dupla B fica com Bloco 02 (2 min) + familia BROCA sem posicao (6 min) = 8 min!
    expect(pacote.fichas[0].esforcoEstimadoMin).toBe(8);
    expect(pacote.fichas[1].esforcoEstimadoMin).toBe(8);
    // Ambas as BROCAs sem posicao ficaram juntas na mesma dupla
    const materiaisB = pacote.fichas[1].itens.map((x) => x.item.material);
    expect(materiaisB).toContain('2004');
    expect(materiaisB).toContain('2005');
  });

  it('marca apenas os itens selecionados do inventario nas fichas, mantendo os demais da ZL0024 sem selecao na lista master quando solicitado', () => {
    const estoque: EstoqueItem[] = [
      itemZl({ material: '3003', txt_breve_material: 'ZINCO SPRAY', posicao_estoque: '102.020100' }),
      itemZl({ material: '3001', txt_breve_material: 'ABAFADOR CONCHA', posicao_estoque: '102.010100' }),
      itemZl({ material: '3002', txt_breve_material: 'BOTINA SEGURANCA', posicao_estoque: '102.010200' }),
    ];

    const pacote = gerarPacoteFichasDuplas({
      estoque,
      materiaisSelecionados: ['3003', '3001'],
      incluirNaoSelecionadosNaMaster: true,
      quantidadeDuplas: 2,
    });

    // Apenas 2 itens entram nas fichas das duplas
    const totalNasFichas = pacote.fichas.reduce((s, f) => s + f.totalItens, 0);
    expect(totalNasFichas).toBe(2);

    // Master tem os 3 itens da ZL0024 em ordem alfabetica de TxtBreveMaterial (igual ao modelo INVENTARIO TEN)
    expect(pacote.linhasMaster.map((l) => l.item.descricao)).toEqual([
      'ABAFADOR CONCHA',
      'BOTINA SEGURANCA',
      'ZINCO SPRAY',
    ]);
    expect(pacote.linhasMaster[0].selecionado).toBe(true);
    expect(pacote.linhasMaster[0].dupla1).toBe('A');
    expect(pacote.linhasMaster[1].selecionado).toBe(false);
    expect(pacote.linhasMaster[1].dupla1).toBe('');
    expect(pacote.linhasMaster[2].selecionado).toBe(true);
    expect(pacote.linhasMaster[2].dupla1).toBe('B');
  });
});
