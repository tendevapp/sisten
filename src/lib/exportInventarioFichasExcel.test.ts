import * as XLSX from 'xlsx-js-style';
import { describe, expect, it } from 'vitest';
import type { EstoqueItem } from '../types';
import { formatarHorasEstimadas, gerarPacoteFichasDuplas } from './inventarioFichasDuplas';
import { montarArquivoInventarioFichas, montarWorkbookInventarioFichas } from './exportInventarioFichasExcel';

const ESTOQUE_EXEMPLO: EstoqueItem[] = [
  {
    id: 1,
    material: '1356470',
    txt_breve_material: 'ABAFADOR CONCHA PR/VM 18DB S/AJUS',
    umb: 'UN',
    quantidade: 72,
    preco_medio: 35.06,
    valor_total: 2524,
    deposito: '0002',
    posicao_estoque: '102.010100',
  },
  {
    id: 2,
    material: '100000000000001865',
    txt_breve_material: 'CATALIZADOR BARRI80 B 2,25L',
    umb: 'UN',
    quantidade: 442,
    preco_medio: 36.18,
    valor_total: 15992,
    deposito: '0002',
    posicao_estoque: '102.080100',
  },
  {
    id: 3,
    material: '1129408',
    txt_breve_material: 'ACUCAR CRISTAL-1 1KG',
    umb: 'KG',
    quantidade: 13,
    preco_medio: 2.49,
    valor_total: 32,
    deposito: '0001',
    posicao_estoque: '101.020100',
  },
];

describe('exportInventarioFichasExcel', () => {
  it('cria abas INVENTARIO TEN, Ficha Dupla A/B, Resumo Duplas e ZL0024 com cabecalhos fieis ao modelo', () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: ESTOQUE_EXEMPLO,
      materiaisSelecionados: ['1356470', '100000000000001865'],
      incluirNaoSelecionadosNaMaster: true,
      quantidadeDuplas: 2,
      integrantesPorDupla: ['Carlos / Marcos', 'Ana / Júlia'],
    });

    const wb = montarWorkbookInventarioFichas(pacote, {
      codigoInventario: 'INV-091226-01',
      data: '2026-12-09',
      responsavel: 'André',
    });

    expect(wb.SheetNames).toEqual([
      'Instruções',
      'Resumo Duplas',
      'Ficha Dupla A',
      'Ficha Dupla B',
      'INVENTÁRIO TEN',
      'ZL0024',
    ]);

    const wsMaster = wb.Sheets['INVENTÁRIO TEN'];
    expect(wsMaster['B2']?.v).toContain('INVENTÁRIO TEN');
    expect(wsMaster['B4']?.v).toBe('Material');
    expect(wsMaster['C4']?.v).toBe('TxtBreveMaterial');
    expect(wsMaster['D4']?.v).toBe('UMB');
    expect(wsMaster['E4']?.v).toBe('Stock UL (Dep)');
    expect(wsMaster['G4']?.v).toBe('SELEÇÃO DE ITENS');
    expect(wsMaster['M4']?.v).toBe('STATUS');
    expect(wsMaster['N4']?.v).toBe('AJUSTE SISTEMA');
    expect(wsMaster['O4']?.v).toBe('VALOR TOTAL EM ESTOQUE R$');
    expect(wsMaster['P4']?.v).toBe('VALOR ACERTO R$');

    // Aba ZL0024 fiel ao segundo bloco do modelo
    const wsZl = wb.Sheets['ZL0024'];
    expect(wsZl['A1']?.v).toBe('Material');
    expect(wsZl['B1']?.v).toBe('TxtBreveMaterial');
    expect(wsZl['C1']?.v).toBe('Stock UL (Dep)');
    expect(wsZl['D1']?.v).toBe('UMB');
    expect(wsZl['E1']?.v).toBe('PMM');
    expect(wsZl['F1']?.v).toBe('Val.Total (depósito)');
  });

  it('preserva codigos SAP de 18 digitos como string e vincula INVENTARIO TEN as celulas das abas Ficha Dupla via formula', () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: ESTOQUE_EXEMPLO,
      materiaisSelecionados: ['1356470', '100000000000001865'],
      incluirNaoSelecionadosNaMaster: true,
      quantidadeDuplas: 2,
    });

    const wb = montarWorkbookInventarioFichas(pacote, {
      codigoInventario: 'INV-091226-01',
      data: '2026-12-09',
    });

    // Serializa e relê em memoria para garantir integridade real do arquivo .xlsx
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const lido = XLSX.read(buffer, { type: 'buffer', cellFormula: true });

    const wsMaster = lido.Sheets['INVENTÁRIO TEN'];
    // Ordem alfabetica na master:
    // Linha 5: ABAFADOR CONCHA (1356470) - selecionado -> Dupla A (linha 6 da Ficha Dupla A)
    // Linha 6: ACUCAR CRISTAL (1129408) - nao selecionado
    // Linha 7: CATALIZADOR BARRI80 (100000000000001865) - selecionado -> Dupla B (linha 6 da Ficha Dupla B)
    expect(wsMaster['B5']?.v).toBe('1356470');
    expect(wsMaster['G5']?.v).toBe('X');
    expect(wsMaster['H5']?.v).toBe('A');
    expect(wsMaster['I5']?.v).toBe('B');
    expect(wsMaster['J5']?.f).toContain("'Ficha Dupla A'!K6");

    expect(wsMaster['B6']?.v).toBe('1129408');
    expect(wsMaster['G6']?.v ?? '').toBe('');
    expect(wsMaster['J6']?.f).toBeUndefined();

    expect(wsMaster['B7']?.t).toBe('s');
    expect(wsMaster['B7']?.v).toBe('100000000000001865');
    expect(wsMaster['H7']?.v).toBe('B');
    expect(wsMaster['I7']?.v).toBe('A');
    expect(wsMaster['J7']?.f).toContain("'Ficha Dupla B'!K6");

    // Verifica formulas de STATUS, AJUSTE e VALOR ACERTO na Ficha Dupla A
    const wsFichaA = lido.Sheets['Ficha Dupla A'];
    expect(wsFichaA['E6']?.v).toBe('1356470');
    expect(wsFichaA['H6']?.v).toBe(72); // Saldo ZL0024 presente na ficha da planilha
    expect(wsFichaA['N6']?.f).toContain('"OK"');
    expect(wsFichaA['N6']?.f).toContain('"Ñ OK"');
    expect(wsFichaA['O6']?.f).toContain('RECONTAR');
    expect(wsFichaA['P6']?.f).toContain('-N(H6)');
    expect(wsFichaA['R6']?.f).toContain('Q6/H6');

    // Rodape de somatorio na aba INVENTARIO TEN
    expect(wsMaster['O9']?.f).toBe('SUM(O5:O7)');
    expect(wsMaster['P9']?.f).toBe('SUM(P5:P7)');
  });

  it('abre pela aba de Instruções, com o código do formulário e links para as outras abas', () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: ESTOQUE_EXEMPLO,
      materiaisSelecionados: ['1356470', '100000000000001865'],
      quantidadeDuplas: 2,
    });
    const wb = montarWorkbookInventarioFichas(pacote, { codigoInventario: 'INV-091226-01', data: '2026-12-09' });

    const ws = wb.Sheets['Instruções'];
    const textos = Object.values(ws).map((c: any) => (c && typeof c === 'object' ? String(c.v ?? '') : ''));
    expect(textos.some(t => t.includes('FRM.ALM-0015'))).toBe(true);
    expect(textos).toContain('2. PASSO A PASSO');
    expect(textos.some(t => t.includes('não entregue às duplas'))).toBe(true);
    const links = Object.values(ws).map((c: any) => c?.l?.Target).filter(Boolean);
    expect(links).toEqual(expect.arrayContaining(["#'Resumo Duplas'!A1", "#'Ficha Dupla A'!A1", "#'INVENTÁRIO TEN'!A1"]));

    // Resumo: andamento puxado dos indicadores da ficha, previsão em horas.
    const resumo = wb.Sheets['Resumo Duplas'];
    expect(resumo['A5']?.l?.Target).toBe("#'Ficha Dupla A'!A1");
    expect(resumo['G5']?.f).toBe("'Ficha Dupla A'!C4");
    expect(resumo['F4']?.v).toBe('Tempo est.\n(horas)');
    expect(resumo['F5']?.z ?? resumo['F5']?.s?.numFmt).toBe('[h]"h"mm');
    expect(resumo['F7']?.f).toBe('SUM(F5:F6)');
  });

  it('grava congelamento, impressão em paisagem, validação das contagens e cores do STATUS', () => {
    const pacote = gerarPacoteFichasDuplas({
      estoque: ESTOQUE_EXEMPLO,
      materiaisSelecionados: ['1356470', '100000000000001865'],
      quantidadeDuplas: 2,
    });
    const bytes = montarArquivoInventarioFichas(pacote, { codigoInventario: 'INV-091226-01', data: '2026-12-09' });

    const zip = XLSX.CFB.read(bytes, { type: 'array' });
    const xml = (p: string) => new TextDecoder().decode(XLSX.CFB.find(zip, p)!.content as Uint8Array);
    const fichaA = xml('/xl/worksheets/sheet3.xml'); // Instruções, Resumo, Ficha A...
    expect(fichaA).toContain('<pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/>');
    expect(fichaA).toContain('orientation="landscape"');
    expect(fichaA).toMatch(/<dataValidation [^>]*type="decimal"[^>]*sqref="K6:M6"/);
    expect(fichaA).toContain('<formula>"Ñ OK"</formula>');
    // Ordem exigida pelo Excel: conditionalFormatting < dataValidations < pageMargins < pageSetup.
    const ordem = ['<conditionalFormatting', '<dataValidations', '<pageMargins', '<pageSetup'].map(t => fichaA.indexOf(t));
    expect(ordem.every((p, i) => p > 0 && (i === 0 || p > ordem[i - 1]))).toBe(true);
    expect(xml('/xl/worksheets/sheet1.xml')).toContain('showGridLines="0"');
    expect(xml('/xl/styles.xml')).toMatch(/<dxfs count="[1-9]/);

    // Continua um .xlsx legível, com as fórmulas.
    const lido = XLSX.read(bytes, { type: 'array', cellFormula: true });
    expect(lido.SheetNames[0]).toBe('Instruções');
    expect(lido.Sheets['Ficha Dupla A']['N6']?.f).toContain('"OK"');
  });

  it('mostra a previsão de tempo em horas', () => {
    expect(formatarHorasEstimadas(135)).toBe('2h15');
    expect(formatarHorasEstimadas(40)).toBe('0h40');
    expect(formatarHorasEstimadas(60)).toBe('1h00');
    expect(formatarHorasEstimadas(89.6)).toBe('1h30');
  });
});
