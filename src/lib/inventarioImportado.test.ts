import { describe, expect, it } from 'vitest';
import { filtrarImportados, linhaImportada, type InventarioImportado, type ItemImportado } from './inventarioImportado';

const item = (id: string, linha: number, dados: Record<string, unknown>, extra: Partial<ItemImportado> = {}): ItemImportado => ({
  id, material: String(dados.Material ?? ''), descricao: String(dados['Descrição'] ?? ''), deposito: String(dados['Depósito'] ?? '0004'),
  status: dados.Status === 'OK' ? 'conferido' : 'divergente', origem_linha: linha, dados_origem: dados, ...extra,
});

const inventarios: InventarioImportado[] = [
  {
    id: 'a', codigo: 'INV-290926-01', data: '2026-09-29', observacao: 'Base Lançamento: Controle.xlsm',
    itens: [
      item('a2', 9, { Material: '1437957', 'Descrição': 'CAMERA SEGURANCA KOSCO', 'Depósito': '0004', 'Qtde Física': 1, Status: 'OK', 'Endereço SAP': '104.1' }),
      item('a1', 4, { Material: '1399107', 'Descrição': 'ROLAMENTO RIG ESFERA 6001ZZ', 'Depósito': '0004', 'Qtde Física': 7, 'Stock UL (Dep)': 5, 'Diferença': 2, Status: 'Divergência', 'Valor Divergente': 12.5, 'Nº Contagem': 3, 'Endereço Encontrado': '104.250206' }),
    ],
  },
  {
    id: 'b', codigo: 'INV-011026-01', data: '2026-10-01', observacao: null,
    itens: [item('b1', 4, { Material: '1283668', 'Descrição': 'LUVA VAQUETA', 'Depósito': '0001', 'Qtde Física': 10, Status: 'OK' })],
  },
];

describe('inventários importados da planilha', () => {
  it('lê a linha da planilha de dados_origem', () => {
    expect(linhaImportada(inventarios[0].itens[1])).toMatchObject({
      linha: 4, material: '1399107', qtdFisica: 7, stockUl: 5, diferenca: 2, divergente: true,
      valorDivergente: 12.5, contagens: 3, enderecoEncontrado: '104.250206',
    });
  });

  it('sem busca: todos, do mais recente, linhas na ordem da planilha', () => {
    const g = filtrarImportados(inventarios, '', 'todos');
    expect(g.map((x) => x.inventario.codigo)).toEqual(['INV-011026-01', 'INV-290926-01']);
    expect(g[1].linhas.map((l) => l.linha)).toEqual([4, 9]);
    expect(g[1]).toMatchObject({ total: 2, divergentes: 1 });
  });

  it('busca por material, descrição ou endereço traz só as linhas que casam', () => {
    expect(filtrarImportados(inventarios, 'rolamento', 'todos').flatMap((g) => g.linhas.map((l) => l.id))).toEqual(['a1']);
    expect(filtrarImportados(inventarios, '104.250206', 'todos').flatMap((g) => g.linhas.map((l) => l.id))).toEqual(['a1']);
    expect(filtrarImportados(inventarios, 'câmera', 'todos').flatMap((g) => g.linhas.map((l) => l.id))).toEqual(['a2']);
  });

  it('busca pelo código do inventário traz o inventário inteiro', () => {
    const g = filtrarImportados(inventarios, 'INV-290926-01', 'todos');
    expect(g).toHaveLength(1);
    expect(g[0].linhas).toHaveLength(2);
  });

  it('filtra por status da planilha', () => {
    expect(filtrarImportados(inventarios, '', 'divergencia').flatMap((g) => g.linhas.map((l) => l.id))).toEqual(['a1']);
    expect(filtrarImportados(inventarios, '', 'ok').flatMap((g) => g.linhas.map((l) => l.id))).toEqual(['b1', 'a2']);
  });
});
