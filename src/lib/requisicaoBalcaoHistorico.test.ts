import { describe, expect, it } from 'vitest';
import {
  buscaNoHistorico, faixaForaDaLista, filtrarExportacoesBalcao, lotesNoPeriodo, mesclarRequisicoes,
} from './requisicaoBalcaoHistorico';

describe('buscaNoHistorico', () => {
  it('código RQB, com ou sem hífen, completo ou pelo começo', () => {
    expect(buscaNoHistorico('RQB-101126-17')).toEqual({ tipo: 'codigo', prefixo: 'RQB-101126-17' });
    expect(buscaNoHistorico(' rqb-101126-1 ')).toEqual({ tipo: 'codigo', prefixo: 'RQB-101126-1' });
    expect(buscaNoHistorico('RQB101126')).toEqual({ tipo: 'codigo', prefixo: 'RQB-101126' });
    expect(buscaNoHistorico('RQB-101126-')).toEqual({ tipo: 'codigo', prefixo: 'RQB-101126-' });
  });

  it('doc. SAP pelos dígitos; material (7) e texto ficam na lista', () => {
    expect(buscaNoHistorico('4904120006')).toEqual({ tipo: 'doc', doc: '4904120006' });
    expect(buscaNoHistorico('1443652')).toBeNull();
    expect(buscaNoHistorico('RQB-1')).toBeNull();
    expect(buscaNoHistorico('adriano')).toBeNull();
    expect(buscaNoHistorico('')).toBeNull();
  });
});

describe('faixaForaDaLista', () => {
  const desde = '2026-11-11';
  it('lista completa ou período vazio: nada a buscar', () => {
    expect(faixaForaDaLista({ base: 'criacao', de: '2026-11-01', ate: '' }, '')).toBeNull();
    expect(faixaForaDaLista({ base: 'criacao', de: '', ate: '' }, desde)).toBeNull();
  });
  it('período todo depois do corte: a lista já tem', () => {
    expect(faixaForaDaLista({ base: 'criacao', de: '2026-11-12', ate: '' }, desde)).toBeNull();
  });
  it('busca só a parte anterior, com o dia do corte', () => {
    expect(faixaForaDaLista({ base: 'criacao', de: '2026-11-10', ate: '2026-11-19' }, desde)).toEqual({ de: '2026-11-10', ate: desde });
    expect(faixaForaDaLista({ base: 'criacao', de: '2026-11-11', ate: '' }, desde)).toEqual({ de: desde, ate: desde });
    expect(faixaForaDaLista({ base: 'criacao', de: '', ate: '2026-10-31' }, desde)).toEqual({ de: '', ate: '2026-10-31' });
  });
  it('base exportação vai pelos lotes', () => {
    expect(faixaForaDaLista({ base: 'exportacao', de: '2026-11-10', ate: '' }, desde)).toBeNull();
  });
});

describe('lotesNoPeriodo', () => {
  const lotes = [
    { id: 'a', created_at: '2026-11-19T19:26:05Z' },
    { id: 'b', created_at: '2026-11-11T13:27:21Z' },
  ];
  it('pelo dia local da exportação', () => {
    expect(lotesNoPeriodo({ base: 'exportacao', de: '2026-11-19', ate: '2026-11-19' }, lotes)).toEqual(['a']);
    expect(lotesNoPeriodo({ base: 'criacao', de: '2026-11-19', ate: '' }, lotes)).toEqual([]);
  });
});

describe('mesclarRequisicoes', () => {
  it('a versão do banco vence e a ordem segue data e criação', () => {
    const lista = [
      { id: '1', data: '2026-11-19', created_at: '2026-11-19T10:00:00Z', doc_sap: null as string | null },
      { id: '2', data: '2026-11-18', created_at: '2026-11-18T10:00:00Z', doc_sap: null },
    ];
    const extras = [
      { id: '3', data: '2026-11-10', created_at: '2026-11-10T16:28:38Z', doc_sap: '4904120006' },
      { id: '2', data: '2026-11-18', created_at: '2026-11-18T10:00:00Z', doc_sap: '4904119999' },
    ];
    const r = mesclarRequisicoes(lista, extras);
    expect(r.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(r[1].doc_sap).toBe('4904119999');
    expect(mesclarRequisicoes(lista, [])).toBe(lista);
  });
});

describe('filtrarExportacoesBalcao', () => {
  const lotes = [
    {
      id: 'l1',
      arquivo: 'requisicao_balcao_20261128_0740.xlsx',
      exportado_por_nome: 'CELSO FERNANDO HENRIQUE SILVA',
      codigos: ['RQB-271126-16', 'RQB-271126-17', 'RQB-271126-45'],
      created_at: '2026-11-28T10:40:00Z',
    },
    {
      id: 'l2',
      arquivo: 'requisicao_balcao_20261127_1527.xlsx',
      exportado_por_nome: 'AYRON CLEBER ANGELINO MEDINA',
      codigos: ['RQB-061126-06', 'RQB-271126-07'],
      created_at: '2026-11-27T18:27:00Z',
    },
  ];

  const requisicoes = [
    {
      codigo: 'RQB-271126-45',
      exportacao_id: 'l1',
      colaborador_nome: 'JOÃO CARLOS',
      doc_sap: '4904999111',
      itens: [{ material: '1291809', descricao: 'DISCO DE CORTE 7 POL', doc_sap: '4904999111' }],
    },
  ];

  it('sem busca devolve todos os lotes sem codigos destacados', () => {
    const res = filtrarExportacoesBalcao(lotes, '   ', requisicoes);
    expect(res.map((r) => r.lote.id)).toEqual(['l1', 'l2']);
    expect(res[0].codigosEncontrados).toEqual([]);
  });

  it('localiza lote por codigo RQB (com ou sem hifen) e destaca o codigo encontrado', () => {
    const r1 = filtrarExportacoesBalcao(lotes, 'RQB-271126-45', requisicoes);
    expect(r1).toHaveLength(1);
    expect(r1[0].lote.id).toBe('l1');
    expect(r1[0].codigosEncontrados).toEqual(['RQB-271126-45']);

    const r2 = filtrarExportacoesBalcao(lotes, 'rqb27112617', requisicoes);
    expect(r2).toHaveLength(1);
    expect(r2[0].codigosEncontrados).toEqual(['RQB-271126-17']);
  });

  it('localiza por responsavel, data DD/MM/AAAA, colaborador, material ou doc SAP', () => {
    expect(filtrarExportacoesBalcao(lotes, 'ayron 27/11/2026', requisicoes).map((r) => r.lote.id)).toEqual(['l2']);

    const porMaterial = filtrarExportacoesBalcao(lotes, 'disco corte', requisicoes);
    expect(porMaterial).toHaveLength(1);
    expect(porMaterial[0].lote.id).toBe('l1');
    expect(porMaterial[0].codigosEncontrados).toEqual(['RQB-271126-45']);

    const porDoc = filtrarExportacoesBalcao(lotes, '4904999111', requisicoes);
    expect(porDoc).toHaveLength(1);
    expect(porDoc[0].codigosEncontrados).toEqual(['RQB-271126-45']);

    const porNomeComAcento = filtrarExportacoesBalcao(lotes, 'joao carlos', requisicoes);
    expect(porNomeComAcento).toHaveLength(1);
    expect(porNomeComAcento[0].codigosEncontrados).toEqual(['RQB-271126-45']);
  });

  it('combina responsavel + codigo especifico destacando o codigo encontrado', () => {
    const res = filtrarExportacoesBalcao(lotes, 'celso 271126-45', requisicoes);
    expect(res).toHaveLength(1);
    expect(res[0].lote.id).toBe('l1');
    expect(res[0].codigosEncontrados).toEqual(['RQB-271126-45']);
  });
});
