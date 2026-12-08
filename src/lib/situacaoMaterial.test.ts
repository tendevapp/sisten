import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/supabaseClient', () => ({ supabase: {} }));

import { abaixoDoMinimo, aguardandoMigo, documentoComItem, saldoPorPosicao, situacaoPedido, type ChegadaSituacao } from './situacaoMaterial';

describe('situacaoPedido', () => {
  const hoje = '2026-10-26';

  it('sem pendência é recebido, mesmo com remessa vencida', () => {
    expect(situacaoPedido({ quantidade_pendente: 0, remessa_prevista: '2026-01-01' }, hoje)).toBe('recebido');
  });

  it('pendente com remessa passada é atrasado; hoje ou futura, aberto', () => {
    expect(situacaoPedido({ quantidade_pendente: 5, remessa_prevista: '2026-10-25' }, hoje)).toBe('atrasado');
    expect(situacaoPedido({ quantidade_pendente: 5, remessa_prevista: '2026-10-26' }, hoje)).toBe('aberto');
    expect(situacaoPedido({ quantidade_pendente: 5, remessa_prevista: null }, hoje)).toBe('aberto');
  });
});

describe('situacaoPedido com chegada física', () => {
  const hoje = '2026-10-26';

  it('pendente que chegou sem MIGO é "chegou", mesmo atrasado', () => {
    expect(situacaoPedido({ quantidade_pendente: 40, remessa_prevista: '2026-10-23' }, hoje, true)).toBe('chegou');
  });

  it('sem pendência continua recebido; sem chegada vale a previsão', () => {
    expect(situacaoPedido({ quantidade_pendente: 0, remessa_prevista: null }, hoje, true)).toBe('recebido');
    expect(situacaoPedido({ quantidade_pendente: 1, remessa_prevista: '2026-10-23' }, hoje, false)).toBe('atrasado');
  });
});

describe('aguardandoMigo', () => {
  const chegada = (extra: Partial<ChegadaSituacao>): ChegadaSituacao => ({
    codigo: 'RCM-261026-01', data: '2026-10-26', pedido: '4100473704', ri_po: null, quantidade: 3, unidade: 'UN',
    parcial: false, divergencia: false, tipo_divergencia: null, registrado_por: null, origem: 'conferencia', migo_em: null, ...extra,
  });

  it('soma só as chegadas sem MIGO e conta as marcações sem quantidade', () => {
    const r = aguardandoMigo([
      chegada({}),
      chegada({ quantidade: 5, migo_em: '2026-10-27' }),
      chegada({ origem: 'rastreio', quantidade: null, codigo: null }),
    ]);
    expect(r.chegadas).toHaveLength(2);
    expect(r.quantidade).toBe(3);
    expect(r.semQuantidade).toBe(1);
  });
});

describe('abaixoDoMinimo', () => {
  it('só avisa quando há mínimo cadastrado', () => {
    expect(abaixoDoMinimo({ saldo_total: 2, estoque_minimo: 5 })).toBe(true);
    expect(abaixoDoMinimo({ saldo_total: 5, estoque_minimo: 5 })).toBe(false);
    expect(abaixoDoMinimo({ saldo_total: 0, estoque_minimo: null })).toBe(false);
    expect(abaixoDoMinimo({ saldo_total: 0, estoque_minimo: 0 })).toBe(false);
  });
});

describe('documentoComItem', () => {
  it('junta documento e item sem zeros à esquerda', () => {
    expect(documentoComItem('1100339951', '00020')).toBe('1100339951/20');
    expect(documentoComItem('4100446757', '0')).toBe('4100446757');
    expect(documentoComItem('4100446757', null)).toBe('4100446757');
  });
});

describe('saldoPorPosicao', () => {
  it('saldo do depósito vai para a posição dele; posição do cadastro sem saldo fica 0', () => {
    expect(saldoPorPosicao({
      posicao_cadastro: '200.090200',
      depositos: [{ deposito: '0300', saldo: 6, posicao: '200.SEGREG', segregado: true }],
    })).toEqual([{ posicao: '200.090200', saldo: 0 }, { posicao: '200.SEGREG', saldo: 6, segregado: true }]);
  });

  it('soma depósitos na mesma posição e põe depósito sem posição na única do cadastro', () => {
    expect(saldoPorPosicao({
      posicao_cadastro: '104.130218',
      depositos: [
        { deposito: '0200', saldo: 4, posicao: '104.130218' },
        { deposito: '0201', saldo: 2, posicao: null },
        { deposito: '0300', saldo: 1, posicao: '200.SEGREG', segregado: true },
      ],
    })).toEqual([{ posicao: '104.130218', saldo: 6 }, { posicao: '200.SEGREG', saldo: 1, segregado: true }]);
  });

  it('depósito com duas posições no mesmo campo deixa as duas sem número', () => {
    expect(saldoPorPosicao({
      posicao_cadastro: null,
      depositos: [{ deposito: '0200', saldo: 5, posicao: '101.0401, 101.0402' }],
    })).toEqual([{ posicao: '101.0401', saldo: null }, { posicao: '101.0402', saldo: null }]);
  });
});
