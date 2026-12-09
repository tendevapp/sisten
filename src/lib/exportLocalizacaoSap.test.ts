import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx-js-style';
import type { EstoqueItem } from '../types';
import type { CatalogoItem, ItemConsumivelZl0024 } from './almoxCatalogoApi';
import {
  ABA_LOCALIZACAO_SAP,
  CABECALHO_LOCALIZACAO_SAP,
  construirWorkbookLocalizacoesSap,
  extrairDivergenciasLocalizacaoSap,
  formatarHtmlLocalizacoesSap,
  formatarTsvLocalizacoesSap,
  gerarBytesXlsxLocalizacoesSap,
  localizacoesSaoIguais,
  normalizarDepositoSap,
} from './exportLocalizacaoSap';

function criarItem(
  codigoSap: string,
  descricao: string,
  posicaoCadastro?: string | null,
  depositos: string[] = ['0001'],
): ItemConsumivelZl0024 {
  const itemCatalogo =
    posicaoCadastro !== undefined
      ? ({
          id: `cat-${codigoSap}`,
          codigo_registro: `CAT-${codigoSap}`,
          codigo_sap: codigoSap,
          descricao,
          texto_tecnico: null,
          grp_mercad: null,
          grupo_mercadorias: null,
          classificacao_nivel1: null,
          classificacao_nivel2: null,
          umb: 'UN',
          saldo_zl0024: 10,
          imagem_path: null,
          imagem_nome: null,
          imagem_mime: null,
          imagem_tamanho: null,
          observacao: null,
          posicao_estoque: posicaoCadastro,
          ativo: true,
          criado_por: 'u1',
          criado_por_nome: 'Teste',
          atualizado_por: null,
          atualizado_por_nome: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        } as CatalogoItem)
      : null;

  return {
    codigo_sap: codigoSap,
    descricao,
    texto_tecnico: '',
    grp_mercad: 'G01',
    grupo_mercadorias: 'Consumivel',
    classificacao_nivel1: 'CONSUMIVEL',
    classificacao_nivel2: 'ABRASIVOS',
    saldo_total: 10,
    umb: 'UN',
    depositos,
    item_catalogo: itemCatalogo,
    tem_foto: false,
  };
}

function criarLinhaEstoque(
  material: string,
  deposito: string,
  posicaoEstoque: string,
  quantidade = 5,
): EstoqueItem {
  return {
    id: Math.floor(Math.random() * 100000),
    material,
    deposito,
    posicao_estoque: posicaoEstoque,
    quantidade,
  };
}

describe('exportLocalizacaoSap', () => {
  it('normaliza depositos numericos com 4 digitos', () => {
    expect(normalizarDepositoSap('1')).toBe('0001');
    expect(normalizarDepositoSap('0002')).toBe('0002');
    expect(normalizarDepositoSap(' 200 ')).toBe('0200');
    expect(normalizarDepositoSap('abc')).toBe('ABC');
    expect(normalizarDepositoSap('')).toBe('');
  });

  it('compara localizacoes ignorando caixa, espacos e ordem de multiplos enderecos', () => {
    expect(localizacoesSaoIguais('101.arames', '101.ARAMES')).toBe(true);
    expect(localizacoesSaoIguais(' 101.070100 ', '101.070100')).toBe(true);
    expect(localizacoesSaoIguais('101.02, 101.01', '101.01,101.02')).toBe(true);
    expect(localizacoesSaoIguais('101.070100', '101.050200')).toBe(false);
    expect(localizacoesSaoIguais('101.070100', '')).toBe(false);
  });

  it('extrai apenas divergencias presentes na ZL0024 hoje e ordena por deposito, localizacao e codigo', () => {
    const itens = [
      criarItem('1194263', 'MACACAO SEG UNI TY1422A BR XXL', '102.010200', ['0002']),
      criarItem('1434332', 'LIXA FERRO CINTA 36 50X2100MM', '101.070100', ['0001']),
      criarItem('1047385', 'ARAME SOLDA ER 70 S6 1,2MM', '101.ARAMES', ['0001']),
      // Igual ao SAP (caixa diferente): nao deve entrar
      criarItem('1000001', 'ITEM IGUAL', '101.fluxo', ['0001']),
      // Sem localizacao cadastrada no SISTEN: nao deve entrar
      criarItem('1000002', 'SEM LOCAL SISTEN', '', ['0001']),
      // Sem saldo hoje na ZL0024: nao deve entrar
      criarItem('1000003', 'ZERADO HOJE', '101.090900', []),
      // Localizacao vazia no SAP mas cadastrada no SISTEN: deve entrar
      criarItem('1422720', 'LUVA TRAB LEVE NR P NT ANTID', '102.010200', ['0002']),
    ];

    const estoque = [
      criarLinhaEstoque('1194263', '2', '102.010300', 4),
      criarLinhaEstoque('1434332', '0001', '101.050200', 8),
      criarLinhaEstoque('1047385', '0001', '101.040300', 3),
      criarLinhaEstoque('1000001', '0001', '101.FLUXO', 2),
      criarLinhaEstoque('1000002', '0001', '101.010100', 2),
      criarLinhaEstoque('1000003', '0001', '101.010100', 0),
      criarLinhaEstoque('1422720', '0002', '', 6),
      // Deposito excluido (0105): deve ser ignorado
      criarLinhaEstoque('1434332', '0105', 'CHAO', 5),
    ];

    const resultado = extrairDivergenciasLocalizacaoSap(itens, estoque);

    expect(resultado).toEqual([
      {
        codigoSap: '1434332',
        descricao: 'LIXA FERRO CINTA 36 50X2100MM',
        locCadastro: '101.070100',
        locZl0024: '101.050200',
        deposito: '0001',
      },
      {
        codigoSap: '1047385',
        descricao: 'ARAME SOLDA ER 70 S6 1,2MM',
        locCadastro: '101.ARAMES',
        locZl0024: '101.040300',
        deposito: '0001',
      },
      {
        codigoSap: '1194263',
        descricao: 'MACACAO SEG UNI TY1422A BR XXL',
        locCadastro: '102.010200',
        locZl0024: '102.010300',
        deposito: '0002',
      },
      {
        codigoSap: '1422720',
        descricao: 'LUVA TRAB LEVE NR P NT ANTID',
        locCadastro: '102.010200',
        locZl0024: '',
        deposito: '0002',
      },
    ]);
  });

  it('gera 1 linha por deposito divergente e respeita filtroDeposito', () => {
    const itens = [
      criarItem('1434332', 'LIXA FERRO', '101.070100', ['0001', '0002', '0300']),
    ];
    const estoque = [
      criarLinhaEstoque('1434332', '0001', '101.070100', 2), // igual
      criarLinhaEstoque('1434332', '0002', '102.010100', 2), // divergente
      criarLinhaEstoque('1434332', '0300', 'SEG.01', 1),     // divergente
    ];

    const todos = extrairDivergenciasLocalizacaoSap(itens, estoque);
    expect(todos.map((l) => l.deposito)).toEqual(['0002', '0300']);

    const apenas0002 = extrairDivergenciasLocalizacaoSap(itens, estoque, { filtroDeposito: '0002' });
    expect(apenas0002.map((l) => l.deposito)).toEqual(['0002']);

    const semDeposito = extrairDivergenciasLocalizacaoSap(itens, estoque, { filtroDeposito: 'sem_deposito' });
    expect(semDeposito).toEqual([]);
  });

  it('formata TSV e HTML prontos para colar no Excel sem quebrar colunas nem zeros', () => {
    const linhas = [
      {
        codigoSap: '1434332',
        descricao: 'LIXA\tFERRO\nCINTA',
        locCadastro: '101.070100',
        locZl0024: '101.050200',
        deposito: '0001',
      },
    ];

    const tsv = formatarTsvLocalizacoesSap(linhas);
    expect(tsv).toBe('1434332\tLIXA FERRO CINTA\t101.070100\t101.050200\t0001');

    const html = formatarHtmlLocalizacoesSap(linhas);
    expect(html).toContain("mso-number-format:'\\@';");
    expect(html).toContain('>0001<');
    expect(html).toContain('>101.070100<');
  });

  it('gera workbook e bytes .xlsx preservando 5 colunas exatas e formato texto', () => {
    const linhas = [
      {
        codigoSap: '1434332',
        descricao: 'LIXA FERRO CINTA 36 50X2100MM',
        locCadastro: '101.070100',
        locZl0024: '101.050200',
        deposito: '0001',
      },
      {
        codigoSap: '1194263',
        descricao: 'MACACAO SEG UNI TY1422A BR XXL',
        locCadastro: '102.010200',
        locZl0024: '',
        deposito: '0002',
      },
    ];

    const wb = construirWorkbookLocalizacoesSap(linhas);
    const ws = wb.Sheets[ABA_LOCALIZACAO_SAP];
    expect(ws).toBeDefined();
    expect(ws['E2']?.t).toBe('s');
    expect(ws['E2']?.z).toBe('@');
    expect(ws['E2']?.v).toBe('0001');
    expect(ws['C2']?.v).toBe('101.070100');

    const bytes = gerarBytesXlsxLocalizacoesSap(linhas);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'

    const lido = XLSX.read(bytes, { type: 'array' });
    const matriz = XLSX.utils.sheet_to_json<string[]>(lido.Sheets[ABA_LOCALIZACAO_SAP], {
      header: 1,
      raw: false,
    });
    expect(matriz[0]).toEqual([...CABECALHO_LOCALIZACAO_SAP]);
    expect(matriz[1]).toEqual([
      '1434332',
      'LIXA FERRO CINTA 36 50X2100MM',
      '101.070100',
      '101.050200',
      '0001',
    ]);
    expect(matriz[2]).toEqual([
      '1194263',
      'MACACAO SEG UNI TY1422A BR XXL',
      '102.010200',
      '',
      '0002',
    ]);
  });
});
