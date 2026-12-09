/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Lista do Cadastro de Itens: tudo o que tem saldo, mais o que já teve e
 * zerou, mais o que o aparelho já mostrava — item que apareceu não some.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../db/supabaseClient', () => ({ supabase: null }));
vi.mock('../db/localDb', () => ({ localDb: {} }));

import {
  calcularSaldoMaterialEstoque, ehSemLocalComSaldo, filtrarEAgruparZl0024Consumiveis, montarListaCatalogo, projetoForaDoCatalogo, rotuloDepositoCatalogo, sinonimosBuscaCatalogo,
  type ItemConsumivelZl0024, type MaterialVistoCatalogo,
} from './almoxCatalogoApi';
import type { EstoqueItem } from '../types';

const linhaZl = (p: Partial<EstoqueItem>): EstoqueItem => ({
  material: '1430880', deposito: '0004', quantidade: 14, umb: 'UN',
  txt_breve_material: 'INTERRUPTOR BOSCH', grp_mercad: 'E02005006', grupo_mercadorias: 'PECAS', tipo_material: 'Peças',
  ...p,
} as EstoqueItem);

const visto = (codigo: string, descricao = 'ITEM ZERADO'): MaterialVistoCatalogo => ({
  codigo_sap: codigo, descricao, texto_tecnico: null, grp_mercad: 'M14001001', grupo_mercadorias: 'ABRASIVOS', umb: 'UN',
});

describe('montarListaCatalogo', () => {
  it('peça com saldo (não consumível) entra no catálogo', () => {
    const atuais = filtrarEAgruparZl0024Consumiveis([linhaZl({})], [], [], false);
    const lista = montarListaCatalogo(atuais, [], [], []);
    expect(lista.map(i => i.codigo_sap)).toEqual(['1430880']);
    expect(lista[0].saldo_total).toBe(14);
  });

  it('item que zerou continua, com saldo 0, e não duplica o que tem saldo', () => {
    const atuais = filtrarEAgruparZl0024Consumiveis([linhaZl({})], [], [], false);
    const lista = montarListaCatalogo(atuais, [visto('1430880'), visto('1111111')], [], []);
    expect(lista.map(i => i.codigo_sap)).toEqual(['1430880', '1111111']);
    expect(lista[1]).toMatchObject({ descricao: 'ITEM ZERADO', saldo_total: 0, depositos: [] });
  });

  it('mantém o que o aparelho já mostrava e deixa de fora item de projeto guardado no aparelho', () => {
    const anterior = [
      { codigo_sap: '2222222', descricao: 'ANTIGO', saldo_total: 5, depositos: ['0001'] } as ItemConsumivelZl0024,
      { codigo_sap: '100000000000020580', descricao: 'PARAFUSO TORRE', saldo_total: 9, depositos: ['0001'] } as ItemConsumivelZl0024,
    ];
    const lista = montarListaCatalogo([], [], anterior, []);
    expect(lista.map(i => i.codigo_sap)).toEqual(['2222222']);
    expect(lista[0].saldo_total).toBe(0);
  });

  it('código de projeto que o gatilho guardou (tinta do 0200 que zerou) continua no catálogo', () => {
    const lista = montarListaCatalogo([], [visto('100000000000020506', 'T 08080 DILUENTE PU HEMPELTHINNER')], [], []);
    expect(lista.map(i => i.codigo_sap)).toEqual(['100000000000020506']);
    expect(lista[0].saldo_total).toBe(0);
  });

  it('classifica o item zerado pela taxonomia do grupo', () => {
    const lista = montarListaCatalogo([], [visto('3333333')], [], [
      { codigo: 'M14001001', denominacao: 'ABRASIVOS', classificacao_nivel1: 'CONSUMÍVEL', classificacao_nivel2: 'MRO - Manutenção' },
    ]);
    expect(lista[0].classificacao_nivel2).toBe('MRO - Manutenção');
  });
});

describe('código de projeto e depósito de Segregados', () => {
  it('tinta com código de projeto entra quando está em Químicos (0200) ou Segregados (0300)', () => {
    expect(projetoForaDoCatalogo('100000000000044974', '0200')).toBe(false);
    expect(projetoForaDoCatalogo('100000000000044974', '300')).toBe(false);
    expect(projetoForaDoCatalogo('100000000000020580', '0001')).toBe(true);
    expect(projetoForaDoCatalogo('1430880', '0001')).toBe(false);
  });

  it('agrupa: HEMPADUR do 0200 entra, parafuso de projeto do 0001 fica fora', () => {
    const atuais = filtrarEAgruparZl0024Consumiveis([
      linhaZl({ material: '100000000000044974', deposito: '0200', quantidade: 163, txt_breve_material: 'HEMPADUR AVANTGUARD 750' }),
      linhaZl({ material: '100000000000020580', deposito: '0001', quantidade: 4171, txt_breve_material: 'SCR HEX CAP M12' }),
    ], [], [], false);
    expect(atuais.map(i => i.codigo_sap)).toEqual(['100000000000044974']);
  });

  it('segregado (0300) não soma no saldo: vai para saldo_segregado', () => {
    const [item] = filtrarEAgruparZl0024Consumiveis([
      linhaZl({ material: '1263205', deposito: '0200', quantidade: 4 }),
      linhaZl({ material: '1263205', deposito: '0300', quantidade: 11 }),
    ], [], [], false);
    // Segregado fica fora do saldo, mas o depósito continua listado (filtro).
    expect(item).toMatchObject({ saldo_total: 4, saldo_segregado: 11, depositos: ['0200', '0300'] });
  });

  it('item só no 0300 aparece com saldo 0 e o segregado à parte', () => {
    const [item] = filtrarEAgruparZl0024Consumiveis([
      linhaZl({ material: '1426486', deposito: '0300', quantidade: 6 }),
    ], [], [], false);
    expect(item).toMatchObject({ saldo_total: 0, saldo_segregado: 6, depositos: ['0300'] });
    expect(calcularSaldoMaterialEstoque([
      { material: '1426486', deposito: '0300', quantidade: 6 },
      { material: '1426486', deposito: '0001', quantidade: 2 },
    ] as any, '1426486')).toEqual({ saldo: 2, depositos: ['0300', '0001'] });
  });

  it('rótulo curto do depósito, sem o parêntese explicativo', () => {
    expect(rotuloDepositoCatalogo('0300')).toBe('0300 - Segregados');
    expect(rotuloDepositoCatalogo('0200')).toBe('0200 - Químicos');
    expect(rotuloDepositoCatalogo('9999')).toBe('9999');
  });
});

describe('sinônimos da busca do catálogo', () => {
  const acha = (descricao: string, termo: string) => sinonimosBuscaCatalogo(descricao).includes(termo);
  it('epóxi pela abreviação do SAP e pela marca', () => {
    expect(acha('08450 DILUENTE ZINCO EPOX HEMPEL THINNER', 'epoxi')).toBe(true);
    expect(acha('TINTA EPX PIS VM SG 3,6L', 'epoxi')).toBe(true);
    expect(acha('45889111500015 HEMPADUR MASTIC 45889', 'epoxi')).toBe(true);
  });
  it('PU, diluente, tinta e zinco', () => {
    expect(acha('5561910170175 HEMPATHANE HS 55619 RAL', 'pu')).toBe(true);
    expect(acha('5561910170175 HEMPATHANE HS 55619 RAL', 'tinta')).toBe(true);
    expect(acha('T 08080 DILUENTE PU HEMPELTHINNER', 'diluente')).toBe(true);
    expect(acha('COMPOSTO GALVANIZ FRIO ZN85% 300ML', 'zinco')).toBe(true);
  });
  it('não inventa: "PUNHO" não é PU, parafuso não ganha sinônimo', () => {
    expect(sinonimosBuscaCatalogo('PUNHO LUVA RASPA')).toBe('');
    expect(sinonimosBuscaCatalogo('PARAFUSO SEXT M12')).toBe('');
  });
});

describe('filtro Sem local', () => {
  it('pega só item com saldo na ZL0024 e sem nenhuma localização', () => {
    expect(ehSemLocalComSaldo({ saldo_total: 26 }, [])).toBe(true);
    // Com posição (digitada ou da ZL0024) sai do filtro.
    expect(ehSemLocalComSaldo({ saldo_total: 26 }, ['102.010100'])).toBe(false);
    // Zerado na ZL0024 não entra, mesmo sem posição.
    expect(ehSemLocalComSaldo({ saldo_total: 0 }, [])).toBe(false);
  });

  it('conta o saldo do Segregados, que fica fora do saldo_total', () => {
    expect(ehSemLocalComSaldo({ saldo_total: 0, saldo_segregado: 4 }, [])).toBe(true);
  });
});
