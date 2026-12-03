import { describe, expect, it } from 'vitest';
import { detalheDaPosicao, montarRelatorioAguardando, type DadosAguardando } from './inventarioAguardandoRelatorio';
import type { ItemInventario, StatusItemInventario } from './inventarioCiclico';

const item = (id: string, material: string, status: StatusItemInventario = 'aguardando_decisao'): ItemInventario => ({
  id, ordem: 1, material, descricao: `Material ${material}`, unidade: 'UN', deposito: '0004', classe: null, status,
  saldo_sistema: null, qtd_final: null, diferenca: null, alerta: null, encerrado_em: null, contagens: [],
});

const dado = (id: string, contada: number, esperado: number, hoje: number): DadosAguardando => ({
  item_id: id, contagem_numero: 1, quantidade_contada: contada, saldo_esperado: esperado,
  contado_em: '2026-11-17T12:39:54Z', contado_por_nome: 'FULANO', endereco_encontrado: null,
  saldo_hoje: hoje, zl0024_importada_em: '2026-12-03T11:21:57Z',
});

describe('detalhe da posição abaixo da área do roteiro', () => {
  it('tira a área (que vira o título do grupo) e deixa bloco, andar e apto', () => {
    expect(detalheDaPosicao('104.230209')).toBe('Bloco 23, Andar 02, Apto 09');
  });
  it('posição só com depósito não tem detalhe', () => {
    expect(detalheDaPosicao('101.ARAMES')).toBeNull();
  });
  it('sem posição, nulo', () => {
    expect(detalheDaPosicao(null)).toBeNull();
  });
});

describe('relatório dos itens aguardando decisão', () => {
  const inventarios = [
    { codigo: 'INV-031226-66', itens: [item('a', '1255406'), item('b', '999', 'conferido')] },
    { codigo: 'INV-021226-38', itens: [item('c', '1278875'), item('d', '1445700')] },
  ];
  const posicoes: Record<string, string[]> = { '1255406': ['104.230209'], '1278875': ['102.010101', '102.010102'] };
  const posicoesDe = (m: string) => posicoes[m] ?? [];

  it('só item aguardando decisão, na ordem do roteiro e agrupado pela área; sem posição no fim', () => {
    const r = montarRelatorioAguardando(inventarios, [dado('a', 15, 17, 6), dado('c', 6, 7, 7), dado('d', 8, 9, 9)], posicoesDe);
    expect(r.grupos.map((g) => g.area)).toEqual(['Rua 02', 'Anexo 0004 › Rua 11 · Frente', 'Sem posição na ZL0024']);
    expect(r.total).toBe(3);
    expect(r.inventarios).toBe(2);
    const c = r.grupos[0].linhas[0];
    expect(c).toMatchObject({ inventario: 'INV-021226-38', posicao: '102.010101', outrasPosicoes: 1, local: 'Bloco 01, Andar 01, Apto 01' });
  });

  it('diferença = contada − esperado; marca quando a ZL0024 mudou desde a contagem', () => {
    const r = montarRelatorioAguardando(inventarios, [dado('a', 15, 17, 6), dado('c', 6, 7, 7)], posicoesDe);
    const a = r.grupos.flatMap((g) => g.linhas).find((l) => l.itemId === 'a')!;
    const c = r.grupos.flatMap((g) => g.linhas).find((l) => l.itemId === 'c')!;
    expect(a).toMatchObject({ contada: 15, esperado: 17, saldoHoje: 6, diferenca: -2, saldoMudou: true });
    expect(c.saldoMudou).toBe(false);
  });

  it('sem posição na ZL0024, usa onde quem contou achou o material (marcado)', () => {
    const r = montarRelatorioAguardando(inventarios, [{ ...dado('d', 8, 9, 9), endereco_encontrado: '104.230209' }], posicoesDe);
    expect(r.grupos[0].area).toBe('Anexo 0004 › Rua 11 · Frente');
    expect(r.grupos[0].linhas[0]).toMatchObject({ posicao: '104.230209', posicaoDaContagem: true, local: 'Bloco 23, Andar 02, Apto 09' });
  });

  it('item que saiu de "aguardando" antes do relatório (sem dados da RPC) é contado à parte', () => {
    const r = montarRelatorioAguardando(inventarios, [dado('a', 15, 17, 6)], posicoesDe);
    expect(r.total).toBe(1);
    expect(r.semDados).toBe(2);
    expect(r.zl0024ImportadaEm).toBe('2026-12-03T11:21:57Z');
  });

  it('números da RPC chegam como texto (numeric do Postgres)', () => {
    const r = montarRelatorioAguardando(inventarios, [{ ...dado('a', 0, 0, 0), quantidade_contada: '15' as any, saldo_esperado: '17' as any, saldo_hoje: '17' as any }], posicoesDe);
    expect(r.grupos[0].linhas[0]).toMatchObject({ diferenca: -2, saldoMudou: false });
  });
});
