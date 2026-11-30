import { describe, expect, it } from 'vitest';
import {
  analisarVinculo, chegadasDoItem, classificarAutonomia, densificar, diasUteisEntre, projetarSaldo,
  semanasCompletasConsumo, simularAutonomia, somarDiasUteis, type VinculoConsumo,
} from './autonomiaEstoque';
import type { ControleEstoqueItem, ControleEstoquePedido } from '../types';

const item = (parcial: Partial<ControleEstoqueItem>): ControleEstoqueItem => ({
  material: '1433185', centro: '1000', descricao: 'ARAME METALIZACAO', umb: 'KG',
  saldo_reposicao: 0, po_quantidade_pendente: 0, pedidos: [], lead_time_dias: 15, intervalo_compra_dias: 30,
  ...parcial,
} as ControleEstoqueItem);

const pedido = (p: Partial<ControleEstoquePedido>): ControleEstoquePedido => ({
  ri: null, requisicao: null, pedido: '4100', item: '10', data: null, remessa_prevista: null, data_migo: null,
  fornecedor: null, deposito: null, quantidade_pedida: null, quantidade_fornecida: null, quantidade_pendente: 0,
  valor_brl: null, quantidade_recebida_mb51: null, ultima_data_recebimento: null, entregas: [], ...p,
});

describe('datas em dias úteis', () => {
  it('sexta + 1 dia útil = segunda', () => {
    expect(somarDiasUteis('2026-11-27', 1)).toBe('2026-11-30');
  });
  it('conta só seg–sex entre duas datas', () => {
    expect(diasUteisEntre('2026-11-27', '2026-12-04')).toBe(5);
    expect(diasUteisEntre('2026-12-04', '2026-11-27')).toBe(0);
  });
});

describe('séries semanais', () => {
  it('semana sem lançamento vira zero', () => {
    expect(densificar([['2026-11-02', 5], ['2026-11-16', 3]], ['2026-11-02', '2026-11-09', '2026-11-16'])).toEqual([5, 0, 3]);
  });
  it('a semana da última importação só entra se terminou (domingo)', () => {
    const series = [{ material: 'x', centro: '1', pontos: [['2026-11-02', 1]] as [string, number][] }];
    expect(semanasCompletasConsumo(series, '2026-11-27')).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
    expect(semanasCompletasConsumo(series, '2026-11-29').at(-1)).toBe('2026-11-23');
  });
});

describe('autonomia com pedidos', () => {
  const hoje = '2026-11-30'; // segunda

  it('sem pedido: saldo ÷ consumo por dia útil', () => {
    expect(simularAutonomia(100, 10, [], hoje)).toBeCloseTo(10);
  });

  it('pedido que chega antes de zerar estende a autonomia', () => {
    const chegadas = [{ data: '2026-12-04', quantidade: 100, pedido: 'P', atrasado: false }]; // dia útil 4
    expect(simularAutonomia(50, 10, chegadas, hoje)).toBeCloseTo(15);
  });

  it('pedido que chega depois de zerar não salva a ruptura', () => {
    const chegadas = [{ data: '2026-12-18', quantidade: 500, pedido: 'P', atrasado: false }]; // dia útil 14
    expect(simularAutonomia(50, 10, chegadas, hoje)).toBeCloseTo(5);
  });

  it('pedido atrasado entra hoje (hipótese otimista) e fica marcado', () => {
    const it = item({
      po_quantidade_pendente: 80,
      pedidos: [pedido({ remessa_prevista: '2026-11-10', quantidade_pendente: 50 })],
    });
    const chegadas = chegadasDoItem(it, hoje);
    expect(chegadas.map(c => [c.quantidade, c.atrasado])).toEqual([[50, true], [30, false]]);
    expect(simularAutonomia(0, 10, chegadas, hoje)).toBeCloseTo(8);
  });

  it('classifica do mais grave ao mais tranquilo', () => {
    const base = { saldo: 100, ativo: true, leadTimeDias: 15, cicloDias: 45 };
    expect(classificarAutonomia({ ...base, ativo: false, autonomiaDias: null, autonomiaComPedidosDias: null })).toBe('PARADO');
    expect(classificarAutonomia({ ...base, saldo: 0, autonomiaDias: 0, autonomiaComPedidosDias: 0 })).toBe('ZERADO');
    expect(classificarAutonomia({ ...base, autonomiaDias: 5, autonomiaComPedidosDias: 8 })).toBe('RUPTURA');
    expect(classificarAutonomia({ ...base, autonomiaDias: 5, autonomiaComPedidosDias: 60 })).toBe('PEDIDO');
    expect(classificarAutonomia({ ...base, autonomiaDias: 30, autonomiaComPedidosDias: 30 })).toBe('ATENCAO');
    expect(classificarAutonomia({ ...base, autonomiaDias: 50, autonomiaComPedidosDias: 50 })).toBe('OK');
  });

  it('projeção semanal desconta o ritmo e soma o pedido na semana da remessa', () => {
    const p = projetarSaldo(100, 30, [{ data: '2026-12-16', quantidade: 60, pedido: 'P', atrasado: false }], hoje, 3);
    expect(p.map(x => x.saldo)).toEqual([100, 70, 100, 70]);
  });
});

describe('material ligado à produção (arame × liberado para Jato)', () => {
  const vinculo: VinculoConsumo = { id: 'v', material: '1433185', marco: 'liberado_jato', consumo_por_tramo: null, observacao: null, ativo: true };
  // Baixa só no fechamento do mês (261 do 0105): 4 meses, 1.050 kg.
  const consumo: [string, number][] = [['2026-07-27', 300], ['2026-08-31', 200], ['2026-09-28', 200], ['2026-10-26', 350]];
  // 5 tramos/semana de 06/07 a 23/11 (21 semanas).
  const semanasTramos: [string, number][] = Array.from({ length: 21 }, (_, i) => {
    const d = new Date('2026-07-06T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + i * 7);
    return [d.toISOString().slice(0, 10), 5];
  });
  const ritmo = { escopo: 345, passados: 111, restantes: 234, restantesPorTipo: { T1: 46 }, semanas: semanasTramos };

  it('kg por tramo = consumo ÷ tramos entre o primeiro tramo e a última baixa', () => {
    const a = analisarVinculo(vinculo, item({ saldo_reposicao: 475, po_quantidade_pendente: 510 }), consumo, ritmo, '2026-11-28');
    // 06/07 a 26/10 = 17 semanas × 5 = 85 tramos
    expect(a.periodo?.tramos).toBe(85);
    expect(a.porTramo).toBeCloseTo(1050 / 85);
    expect(a.origem).toBe('CALCULADO');
  });

  it('tramos depois da última baixa descontam o saldo (consumo ainda não baixado)', () => {
    const a = analisarVinculo(vinculo, item({ saldo_reposicao: 475, po_quantidade_pendente: 510 }), consumo, ritmo, '2026-11-28');
    expect(a.tramosSemBaixa).toBe(20);
    expect(a.consumoNaoBaixado).toBeCloseTo(20 * 1050 / 85);
    expect(a.saldoEfetivo).toBeCloseTo(475 - 20 * 1050 / 85);
  });

  it('falta = tramos restantes × kg/tramo − saldo efetivo − pedidos em aberto', () => {
    const a = analisarVinculo(vinculo, item({ saldo_reposicao: 475, po_quantidade_pendente: 510 }), consumo, ritmo, '2026-11-28');
    const kg = 1050 / 85;
    expect(a.necessidade).toBeCloseTo(234 * kg);
    expect(a.falta).toBeCloseTo(234 * kg - (475 - 20 * kg) - 510);
    expect(a.ritmoTramosSemana).toBe(5);
    expect(a.dataFimEscopo).not.toBeNull();
  });

  it('consumo por tramo digitado vence o calculado', () => {
    const a = analisarVinculo({ ...vinculo, consumo_por_tramo: 20 }, item({ saldo_reposicao: 1000 }), consumo, ritmo, '2026-11-28');
    expect(a.porTramo).toBe(20);
    expect(a.origem).toBe('MANUAL');
    expect(a.autonomiaTramos).toBeCloseTo((1000 - 20 * 20) / 20);
  });

  it('sem baixa depois do primeiro tramo não inventa consumo por tramo', () => {
    const a = analisarVinculo(vinculo, item({ saldo_reposicao: 10 }), [['2026-06-01', 50]], ritmo, '2026-11-28');
    expect(a.porTramo).toBeNull();
    expect(a.origem).toBe('SEM_BASE');
    expect(a.falta).toBeNull();
  });
});
