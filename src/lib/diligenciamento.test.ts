import { describe, expect, it } from 'vitest';
import type { AlmoxarifadoChegada, CidadeForn, DiligenciamentoItem, EnrichedSAPRecord, PrazoTransporte } from '../types';
import {
  agruparPorPo, filtrarItensDiligenciamento, filtrarItensPorTransportadoras, filtrarPedidos,
  indexarCidadesPorCodigo, intervaloSemanaCorrente, itemAtendeFiltroFatTransportadora,
  itemAtendeFiltroPromessa, itemEhColetaDaSemana, montarItens,
  normalizarChaveTransportadora, ordenarPedidos, pedidoVencido, resolverPrazoDias,
  somarDiasCorridos, transportadorasConhecidas, ufDoFornecedor,
} from './diligenciamento';

function registro(over: Partial<EnrichedSAPRecord> = {}): EnrichedSAPRecord {
  const base = {
    ri: 'r1', requisicao_de_compra: '3000123', item_reqc: '00010',
    material_code: 'MAT-1', texto_breve: 'Parafuso', qtd_requisicao: 10, unidade_medida: 'UN',
    grupo_comprador: '314', data_solicitacao: '2026-08-01', data_remessa: '',
    requisitante_name: 'Ana', tipo_documento: 'ZR01', codigo_de_eliminacao: false,
    presente_ultima_carga: true, campos_extras: {},
    documento_compra: '4500001', fornecedor_code: 'F1', fornecedor_name: 'Fornecedor SP',
    data_pedido: '2026-08-05', data_entrega_sap: '2026-08-10', data_migo: undefined,
    preco_unitario: 10, valor_total: 100,
    natureza: 'Consumo', status_requisicao: 'Processado', lead_time_compras_meta: 0,
    dias_em_aberto: 0, atraso_comprador: 0, faixa_atraso: '', alerta: '', status_atualizado: '',
    ...over,
  } as EnrichedSAPRecord;
  // A chave da linha é item de RM + pedido; nos testes ela sai do par, como a view faz.
  return { ...base, ri_po: over.ri_po || `${base.ri}-${base.documento_compra || 'SEM-PO'}` };
}

const semDiligenciamento = new Map<string, DiligenciamentoItem>();
const semChegadas = new Map<string, AlmoxarifadoChegada>();
const semCidades = new Map<string, CidadeForn>();
const semRegiao = new Map<string, string>();

describe('normalização de transportadora', () => {
  it('ignora caixa, espaços nas pontas e espaços duplicados', () => {
    expect(normalizarChaveTransportadora('  Braspress   Log ')).toBe('braspress log');
    expect(normalizarChaveTransportadora('BRASPRESS LOG')).toBe(normalizarChaveTransportadora('braspress log'));
  });

  it('dedupa transportadoras já digitadas, mantendo a grafia mais recente', () => {
    const itens: DiligenciamentoItem[] = [
      { ri_po: 'a-1', ri: 'a', transportadora: 'braspress', updated_at: '2026-08-01T00:00:00Z' },
      { ri_po: 'b-1', ri: 'b', transportadora: 'Braspress', updated_at: '2026-08-05T00:00:00Z' },
      { ri_po: 'c-1', ri: 'c', transportadora: 'Jamef', updated_at: '2026-08-02T00:00:00Z' },
    ];
    expect(transportadorasConhecidas(itens)).toEqual(['Braspress', 'Jamef']);
  });
});

describe('UF do fornecedor', () => {
  it('prioriza o cadastro validado sobre a UF bruta do pedido', () => {
    const cidades = indexarCidadesPorCodigo([{ forn_codigo: 'F1', estado_uf: 'SP' } as CidadeForn]);
    expect(ufDoFornecedor('F1', 'BA', cidades)).toBe('SP');
  });

  it('cai para a UF bruta quando o fornecedor não está cadastrado', () => {
    expect(ufDoFornecedor('F9', 'ba', new Map())).toBe('BA');
  });

  it('ignora UF inválida (código numérico de região estrangeira)', () => {
    expect(ufDoFornecedor('F9', '120', new Map())).toBe('');
  });
});

describe('cascata de prazo de trânsito', () => {
  const prazos: PrazoTransporte[] = [
    { id: '1', uf: 'SP', transportadora: 'braspress', dias_corridos: 8 },
    { id: '2', uf: 'SP', transportadora: '', dias_corridos: 6 },
    { id: '3', uf: '', transportadora: '', dias_corridos: 15 },
  ];

  it('usa a linha exata (UF + transportadora) quando existe', () => {
    expect(resolverPrazoDias('SP', 'Braspress', prazos)).toBe(8);
  });

  it('cai para o padrão da UF quando a transportadora não tem linha própria', () => {
    expect(resolverPrazoDias('SP', 'Jamef', prazos)).toBe(6);
  });

  it('cai para o padrão global quando a UF não está cadastrada', () => {
    expect(resolverPrazoDias('BA', 'Jamef', prazos)).toBe(15);
  });

  it('retorna null quando nem o padrão global existe', () => {
    expect(resolverPrazoDias('BA', 'Jamef', [])).toBeNull();
  });
});

describe('soma de dias corridos', () => {
  it('soma dias simples', () => {
    expect(somarDiasCorridos('2026-08-10', 8)).toBe('2026-08-18');
  });

  it('atravessa virada de mês', () => {
    expect(somarDiasCorridos('2026-08-28', 8)).toBe('2026-09-05');
  });

  it('atravessa virada de ano', () => {
    expect(somarDiasCorridos('2026-12-28', 8)).toBe('2027-01-05');
  });
});

describe('montarItens', () => {
  it('associa o rastreio ao item de cada PO, inclusive quando a mesma RI está em dois pedidos', () => {
    const registros = [registro(), registro({ documento_compra: '4500002' })];
    const dilig = new Map<string, DiligenciamentoItem>([
      ['r1-4500001', { ri: 'r1', ri_po: 'r1-4500001', transportadora: 'SEDEX - COLETA', codigo_rastreio: 'AA123BR' }],
      ['r1-4500002', { ri: 'r1', ri_po: 'r1-4500002', transportadora: 'SEDEX - COLETA' }],
    ]);
    expect(montarItens(registros, dilig, semChegadas, semCidades, semRegiao, []).map(i => i.codigoRastreio))
      .toEqual(['AA123BR', '']);
  });

  it('exclui item sem PO, item com PO cancelado/eliminado, item já com MIGO e RM de serviço', () => {
    const registros = [
      registro({ ri: 'sem-po', documento_compra: undefined }),
      registro({ ri: 'sem-po-status', documento_compra: '4500001', status_requisicao: 'Sem PO' }),
      registro({ ri: 'eliminado-eflag', documento_compra: '4500002', eflag_po: 'L' }),
      registro({ ri: 'com-migo', data_migo: '2026-08-15' }),
      registro({ ri: 'servico', requisicao_de_compra: '1700045' }),
      registro({ ri: 'ok' }),
    ];
    const itens = montarItens(registros, semDiligenciamento, semChegadas, semCidades, semRegiao, []);
    expect(itens.map(i => i.ri)).toEqual(['ok']);
  });

  it('tira o item com remessa final (CRF = X) mesmo sem MIGO', () => {
    const registros = [registro({ ri: 'crf', crf_po: 'X' }), registro({ ri: 'ok' })];
    const itens = montarItens(registros, semDiligenciamento, semChegadas, semCidades, semRegiao, []);
    expect(itens.map(i => i.ri)).toEqual(['ok']);
  });

  it('calcula a previsão como remessa + prazo quando há prazo cadastrado', () => {
    const prazos: PrazoTransporte[] = [{ id: '1', uf: 'SP', transportadora: '', dias_corridos: 8 }];
    const cidades = indexarCidadesPorCodigo([{ forn_codigo: 'F1', estado_uf: 'SP' } as CidadeForn]);
    const [item] = montarItens([registro()], semDiligenciamento, semChegadas, cidades, semRegiao, prazos);
    expect(item.grupoComprador).toBe('314');
    expect(item.previsaoCalculada).toBe('2026-08-18');
    expect(item.previsaoEfetiva).toBe('2026-08-18');
    expect(item.motivoSemPrevisao).toBeUndefined();
  });

  it('sem remessa, não inventa previsão e explica o motivo', () => {
    const [item] = montarItens(
      [registro({ data_entrega_sap: '' })], semDiligenciamento, semChegadas, semCidades, semRegiao, [],
    );
    expect(item.previsaoCalculada).toBeNull();
    expect(item.previsaoEfetiva).toBeNull();
    expect(item.motivoSemPrevisao).toBe('sem_remessa');
  });

  it('com remessa mas sem prazo cadastrado para a UF, explica o motivo', () => {
    const [item] = montarItens([registro()], semDiligenciamento, semChegadas, semCidades, semRegiao, []);
    expect(item.previsaoCalculada).toBeNull();
    expect(item.motivoSemPrevisao).toBe('sem_prazo');
  });

  it('previsão manual sobrepõe a calculada', () => {
    const prazos: PrazoTransporte[] = [{ id: '1', uf: '', transportadora: '', dias_corridos: 8 }];
    const dilig = new Map<string, DiligenciamentoItem>([
      ['r1-4500001', { ri_po: 'r1-4500001', ri: 'r1', previsao_manual: '2026-09-01' }],
    ]);
    const [item] = montarItens([registro()], dilig, semChegadas, semCidades, semRegiao, prazos);
    expect(item.previsaoCalculada).toBe('2026-08-18');
    expect(item.previsaoEfetiva).toBe('2026-09-01');
    expect(item.motivoSemPrevisao).toBeUndefined();
  });

  it('marca chegou quando existe registro em almoxarifado_chegadas para a linha', () => {
    const chegadas = new Map<string, AlmoxarifadoChegada>([
      ['r1-4500001', { ri_po: 'r1-4500001', ri: 'r1', data_chegada: '2026-08-12' } as AlmoxarifadoChegada],
    ]);
    const [item] = montarItens([registro()], semDiligenciamento, chegadas, semCidades, semRegiao, []);
    expect(item.chegou).toBe(true);
    expect(item.dataChegada).toBe('2026-08-12');
  });

  it('carrega observacao de obs_comprador do registro SAP e suporta sobreposição de diligenciamento', () => {
    const [itemSemDilig] = montarItens([registro({ obs_comprador: 'Urgente para montagem' })], semDiligenciamento, semChegadas, semCidades, semRegiao, []);
    expect(itemSemDilig.observacao).toBe('Urgente para montagem');

    const diligComObs = new Map<string, DiligenciamentoItem>([
      ['r1-4500001', { ri_po: 'r1-4500001', ri: 'r1', observacao: 'Previsão confirmada por fone' }],
    ]);
    const [itemComDilig] = montarItens([registro({ obs_comprador: 'Urgente' })], diligComObs, semChegadas, semCidades, semRegiao, []);
    expect(itemComDilig.observacao).toBe('Previsão confirmada por fone');
  });

  it('mesmo item de RM comprado em dois POs rende uma linha por pedido', () => {
    const registros = [
      registro({ ri_po: 'r1-4500001', documento_compra: '4500001', qtd_po: 1, valor_total: 100 }),
      registro({ ri_po: 'r1-4500002', documento_compra: '4500002', qtd_po: 4, valor_total: 400 }),
    ];
    const itens = montarItens(registros, semDiligenciamento, semChegadas, semCidades, semRegiao, []);
    expect(itens.map(i => i.docCompra)).toEqual(['4500001', '4500002']);
    // Quantidade é a do pedido, não a da RM inteira.
    expect(itens.map(i => i.quantidade)).toEqual([1, 4]);
    expect(agruparPorPo(itens).map(p => p.docCompra)).toEqual(['4500001', '4500002']);
  });

  it('chegada de um PO não marca o outro PO do mesmo item de RM', () => {
    const registros = [
      registro({ ri_po: 'r1-4500001', documento_compra: '4500001' }),
      registro({ ri_po: 'r1-4500002', documento_compra: '4500002' }),
    ];
    const chegadas = new Map<string, AlmoxarifadoChegada>([
      ['r1-4500001', { ri_po: 'r1-4500001', ri: 'r1', data_chegada: '2026-08-12' } as AlmoxarifadoChegada],
    ]);
    const itens = montarItens(registros, semDiligenciamento, chegadas, semCidades, semRegiao, []);
    expect(itens.map(i => i.chegou)).toEqual([true, false]);
  });
});

describe('agruparPorPo', () => {
  it('soma o valor dos itens e usa a remessa/previsão mais próxima do pedido', () => {
    const prazos: PrazoTransporte[] = [{ id: '1', uf: '', transportadora: '', dias_corridos: 8 }];
    const registros = [
      registro({ ri: 'i1', valor_total: 100, data_entrega_sap: '2026-08-20' }),
      registro({ ri: 'i2', valor_total: 50, data_entrega_sap: '2026-08-10' }),
    ];
    const itens = montarItens(registros, semDiligenciamento, semChegadas, semCidades, semRegiao, prazos);
    const [po] = agruparPorPo(itens);

    expect(po.docCompra).toBe('4500001');
    expect(po.valorTotal).toBe(150);
    expect(po.dataRemessa).toBe('2026-08-10');
    expect(po.previsaoMaisProxima).toBe('2026-08-18');
  });

  it('estado do pedido é pendente/parcial/chegou conforme os itens', () => {
    const chegadas = new Map<string, AlmoxarifadoChegada>([
      ['i1-4500001', { ri_po: 'i1-4500001', ri: 'i1', data_chegada: '2026-08-12' } as AlmoxarifadoChegada],
    ]);
    const registros = [registro({ ri: 'i1' }), registro({ ri: 'i2' })];
    const itens = montarItens(registros, semDiligenciamento, chegadas, semCidades, semRegiao, []);
    const [po] = agruparPorPo(itens);
    expect(po.estadoChegada).toBe('parcial');

    const [poTudoChegou] = agruparPorPo(
      montarItens(registros, semDiligenciamento,
        new Map([
          ['i1-4500001', chegadas.get('i1-4500001')!],
          ['i2-4500001', { ri_po: 'i2-4500001', ri: 'i2', data_chegada: '2026-08-13' } as AlmoxarifadoChegada],
        ]),
        semCidades, semRegiao, []),
    );
    expect(poTudoChegou.estadoChegada).toBe('chegou');
  });
});

describe('filtros e ordenação', () => {
  const prazos: PrazoTransporte[] = [{ id: '1', uf: '', transportadora: '', dias_corridos: 8 }];

  const pedidos = () => agruparPorPo(montarItens(
    [
      registro({ ri: 'a', documento_compra: '1', fornecedor_name: 'Alfa', data_entrega_sap: '2026-08-20' }),
      registro({ ri: 'b', documento_compra: '2', fornecedor_name: 'Beta', data_entrega_sap: '2026-08-10' }),
    ],
    semDiligenciamento, semChegadas, semCidades, semRegiao, prazos,
  ));

  it('busca por fornecedor ou número do PO', () => {
    const r = filtrarPedidos(pedidos(), { busca: 'beta', status: 'todos', transportadora: '', uf: '' });
    expect(r.map(p => p.docCompra)).toEqual(['2']);
  });

  it('ordena pela previsão mais próxima primeiro', () => {
    const r = ordenarPedidos(pedidos());
    expect(r.map(p => p.docCompra)).toEqual(['2', '1']);
  });

  it('pedido sem previsão vai para o fim da ordenação', () => {
    const semPrazo = agruparPorPo(montarItens(
      [registro({ ri: 'x', documento_compra: '9' })], semDiligenciamento, semChegadas, semCidades, semRegiao, [],
    ));
    const r = ordenarPedidos([...pedidos(), ...semPrazo]);
    expect(r[r.length - 1].docCompra).toBe('9');
  });
});

describe('pedidoVencido', () => {
  it('é vencido quando a previsão já passou e ainda não chegou', () => {
    const [po] = agruparPorPo(montarItens(
      [registro({ data_entrega_sap: '2026-08-01' })], semDiligenciamento, semChegadas, semCidades, semRegiao,
      [{ id: '1', uf: '', transportadora: '', dias_corridos: 1 }],
    ));
    expect(pedidoVencido(po, '2026-08-10')).toBe(true);
  });

  it('não é vencido depois de confirmada a chegada', () => {
    const chegadas = new Map<string, AlmoxarifadoChegada>([
      ['r1-4500001', { ri_po: 'r1-4500001', ri: 'r1', data_chegada: '2026-08-05' } as AlmoxarifadoChegada],
    ]);
    const [po] = agruparPorPo(montarItens(
      [registro({ data_entrega_sap: '2026-08-01' })], semDiligenciamento, chegadas, semCidades, semRegiao,
      [{ id: '1', uf: '', transportadora: '', dias_corridos: 1 }],
    ));
    expect(pedidoVencido(po, '2026-08-10')).toBe(false);
  });
});

describe('filtrarItensPorTransportadoras', () => {
  const criarItem = (riPo: string, transportadora: string) => ({
    riPo,
    ri: riPo,
    docCompra: '4500001',
    material: 'MAT-1',
    descricao: 'Desc',
    unidade: 'UN',
    transportadora,
    codigoRastreio: '',
    previsaoCalculada: null,
    previsaoEfetiva: null,
    chegou: false,
  });

  const itens = [
    criarItem('1', 'Braspress'),
    criarItem('2', 'TNT Mercúrio'),
    criarItem('3', 'Bahia Sul'),
    criarItem('4', ''), // Sem transportadora
    criarItem('5', '   '), // Sem transportadora (espaços em branco)
  ];

  it('retorna todos os itens quando a seleção for vazia', () => {
    expect(filtrarItensPorTransportadoras(itens, new Set())).toEqual(itens);
    expect(filtrarItensPorTransportadoras(itens, new Set([]))).toHaveLength(5);
  });

  it('filtra por uma única transportadora ignorando maiúsculas e minúsculas', () => {
    const res = filtrarItensPorTransportadoras(itens, new Set(['braspress']));
    expect(res.map(i => i.riPo)).toEqual(['1']);
  });

  it('filtra por múltiplas transportadoras selecionadas', () => {
    const res = filtrarItensPorTransportadoras(itens, new Set(['Braspress', 'Bahia Sul']));
    expect(res.map(i => i.riPo)).toEqual(['1', '3']);
  });

  it('filtra itens sem transportadora com o valor sentinela padrão __sem__', () => {
    const res = filtrarItensPorTransportadoras(itens, new Set(['__sem__']));
    expect(res.map(i => i.riPo)).toEqual(['4', '5']);
  });

  it('permite combinar itens sem transportadora com transportadoras selecionadas', () => {
    const res = filtrarItensPorTransportadoras(itens, new Set(['__sem__', 'TNT Mercúrio']));
    expect(res.map(i => i.riPo)).toEqual(['2', '4', '5']);
  });

  it('ignora variações de espaços adicionais na comparação', () => {
    const res = filtrarItensPorTransportadoras(itens, new Set(['  TNT   Mercúrio  ']));
    expect(res.map(i => i.riPo)).toEqual(['2']);
  });
});

describe('itemAtendeFiltroPromessa e filtrarItensDiligenciamento', () => {
  const itemAbril = {
    riPo: 'po-abril',
    ri: 'r-abril',
    docCompra: '4100445221',
    material: '1218465',
    descricao: 'Gas Dioxido Carbono',
    unidade: 'UN',
    transportadora: 'Braspress',
    codigoRastreio: '',
    previsaoCalculada: '2026-04-26',
    previsaoEfetiva: '2026-04-26',
    chegou: false,
  };

  const itemAgosto = {
    riPo: 'po-agosto',
    ri: 'r-agosto',
    docCompra: '4100445999',
    material: '1218999',
    descricao: 'Outro Material',
    unidade: 'UN',
    transportadora: 'Bahia Sul',
    codigoRastreio: '',
    previsaoCalculada: '2026-08-15',
    previsaoEfetiva: '2026-08-15',
    chegou: false,
  };

  const itemSemData = {
    riPo: 'po-sem-data',
    ri: 'r-sem-data',
    docCompra: '4100445000',
    material: '1218000',
    descricao: 'Item sem data',
    unidade: 'UN',
    transportadora: '',
    codigoRastreio: '',
    previsaoCalculada: null,
    previsaoEfetiva: null,
    chegou: false,
  };

  const lista = [itemAbril, itemAgosto, itemSemData];

  it('descarta itens fora do intervalo de promessa (ex.: previsão em abril quando filtro é ago-set)', () => {
    const filtroAgoSet = { from: '2026-08-03', to: '2026-09-15' };
    expect(itemAtendeFiltroPromessa(itemAbril, filtroAgoSet)).toBe(false);
    expect(itemAtendeFiltroPromessa(itemAgosto, filtroAgoSet)).toBe(true);
    expect(itemAtendeFiltroPromessa(itemSemData, filtroAgoSet)).toBe(false);

    const filtrados = filtrarItensDiligenciamento(lista, { promessa: filtroAgoSet });
    expect(filtrados.map(i => i.riPo)).toEqual(['po-agosto']);
  });

  it('filtra corretamente itens com preset sem_data e com_data', () => {
    expect(filtrarItensDiligenciamento(lista, { promessa: { preset: 'sem_data' } }).map(i => i.riPo)).toEqual(['po-sem-data']);
    expect(filtrarItensDiligenciamento(lista, { promessa: { preset: 'com_data' } }).map(i => i.riPo)).toEqual(['po-abril', 'po-agosto']);
  });

  it('combina seleção múltipla de transportadora com filtro de promessa', () => {
    const filtrados = filtrarItensDiligenciamento(lista, {
      transportadoras: new Set(['Bahia Sul']),
      promessa: { from: '2026-08-01', to: '2026-08-31' },
    });
    expect(filtrados.map(i => i.riPo)).toEqual(['po-agosto']);

    const semMatch = filtrarItensDiligenciamento(lista, {
      transportadoras: new Set(['Braspress']),
      promessa: { from: '2026-08-01', to: '2026-08-31' },
    });
    expect(semMatch).toHaveLength(0);
  });

  it('filtra apenas itens vencidos quando apenasVencidos for true', () => {
    const hoje = '2026-06-01';
    // itemAbril tem previsaoEfetiva 2026-04-26 (< hoje) e não chegou -> vencido
    // itemAgosto tem previsaoEfetiva 2026-08-15 (> hoje) -> futuro
    // itemSemData tem previsaoEfetiva null -> sem previsão
    const itemChegado = {
      ...itemAbril,
      riPo: 'po-chegado',
      chegou: true,
    };

    const resultado = filtrarItensDiligenciamento(
      [...lista, itemChegado],
      { apenasVencidos: true, hojeISO: hoje },
    );
    expect(resultado.map(i => i.riPo)).toEqual(['po-abril']);
  });

  it('filtra pela chegada registrada no Rastreio', () => {
    const itemChegado = { ...itemAbril, riPo: 'po-chegado', chegou: true };
    const todos = [...lista, itemChegado];
    expect(filtrarItensDiligenciamento(todos, { chegada: 'pendente' }).map(i => i.riPo)).not.toContain('po-chegado');
    expect(filtrarItensDiligenciamento(todos, { chegada: 'pendente' })).toHaveLength(lista.filter(i => !i.chegou).length);
    expect(filtrarItensDiligenciamento(todos, { chegada: 'chegou' }).map(i => i.riPo)).toEqual(['po-chegado']);
    expect(filtrarItensDiligenciamento(todos, { chegada: 'todas' })).toHaveLength(todos.length);
  });

  it('filtra apenas itens sem previsão quando apenasSemPrevisao for true', () => {
    const resultado = filtrarItensDiligenciamento(lista, { apenasSemPrevisao: true });
    expect(resultado.map(i => i.riPo)).toEqual(['po-sem-data']);
  });

  it('filtra corretamente por data de faturamento da transportadora (fatTransportadora)', () => {
    const itemFatJulho: any = {
      ...itemAbril,
      riPo: 'po-fat-julho',
      faturamentoTransportadora: '2026-07-15',
    };
    const itemFatAgosto: any = {
      ...itemAgosto,
      riPo: 'po-fat-agosto',
      faturamentoTransportadora: '2026-08-20',
    };
    const itemSemFat: any = {
      ...itemSemData,
      riPo: 'po-sem-fat',
      faturamentoTransportadora: undefined,
    };
    const itensFat = [itemFatJulho, itemFatAgosto, itemSemFat];

    // Sem filtro -> todos
    expect(filtrarItensDiligenciamento(itensFat, {})).toHaveLength(3);

    // Intervalo de datas
    const filtradosIntervalo = filtrarItensDiligenciamento(itensFat, {
      fatTransportadora: { from: '2026-08-01', to: '2026-08-31' },
    });
    expect(filtradosIntervalo.map(i => i.riPo)).toEqual(['po-fat-agosto']);

    // Preset sem_data
    const filtradosSemData = filtrarItensDiligenciamento(itensFat, {
      fatTransportadora: { preset: 'sem_data' },
    });
    expect(filtradosSemData.map(i => i.riPo)).toEqual(['po-sem-fat']);

    // Preset com_data
    const filtradosComData = filtrarItensDiligenciamento(itensFat, {
      fatTransportadora: { preset: 'com_data' },
    });
    expect(filtradosComData.map(i => i.riPo)).toEqual(['po-fat-julho', 'po-fat-agosto']);

    // Preset atrasadas em relação a hoje
    const filtradosAtrasadas = filtrarItensDiligenciamento(itensFat, {
      fatTransportadora: { preset: 'atrasadas' },
      hojeISO: '2026-08-01',
    });
    expect(filtradosAtrasadas.map(i => i.riPo)).toEqual(['po-fat-julho']);
  });

  it('calcula semana corrente (segunda a domingo) e filtra coletas da semana por Fat. Transportadora', () => {
    // 2026-11-30 e segunda; 2026-12-03 e quinta; 2026-12-06 e domingo -> mesma semana
    expect(intervaloSemanaCorrente('2026-11-30')).toEqual({ inicio: '2026-11-30', fim: '2026-12-06' });
    expect(intervaloSemanaCorrente('2026-12-03')).toEqual({ inicio: '2026-11-30', fim: '2026-12-06' });
    expect(intervaloSemanaCorrente('2026-12-06')).toEqual({ inicio: '2026-11-30', fim: '2026-12-06' });

    const segunda: any = { ...itemAbril, riPo: 'po-seg', faturamentoTransportadora: '2026-11-30', chegou: false };
    const sexta: any = { ...itemAbril, riPo: 'po-sex', faturamentoTransportadora: '2026-12-04', chegou: false };
    const domingoAnterior: any = { ...itemAbril, riPo: 'po-dom-ant', faturamentoTransportadora: '2026-11-29', chegou: false };
    const proximaSegunda: any = { ...itemAbril, riPo: 'po-prox-seg', faturamentoTransportadora: '2026-12-07', chegou: false };
    const semFat: any = { ...itemAbril, riPo: 'po-sem-fat', faturamentoTransportadora: undefined, chegou: false };
    const jaChegou: any = { ...itemAbril, riPo: 'po-chegou', faturamentoTransportadora: '2026-12-02', chegou: true };

    expect(itemEhColetaDaSemana(segunda, '2026-12-03')).toBe(true);
    expect(itemEhColetaDaSemana(domingoAnterior, '2026-12-03')).toBe(false);
    expect(itemEhColetaDaSemana(proximaSegunda, '2026-12-03')).toBe(false);
    expect(itemEhColetaDaSemana(semFat, '2026-12-03')).toBe(false);

    const filtrados = filtrarItensDiligenciamento(
      [segunda, sexta, domingoAnterior, proximaSegunda, semFat, jaChegou],
      { apenasColetasSemana: true, hojeISO: '2026-12-03' },
    );
    expect(filtrados.map(i => i.riPo)).toEqual(['po-seg', 'po-sex']);
  });

  it('carrega status coletado e metadados de auditoria em montarItens', () => {
    const dilig = new Map<string, DiligenciamentoItem>([
      ['r1-4500001', {
        ri_po: 'r1-4500001',
        ri: 'r1',
        coletado: true,
        coletado_em: '2026-11-30T11:00:00.000Z',
        coletado_por_nome: 'ANDRE',
      }],
    ]);
    const [item] = montarItens([registro()], dilig, semChegadas, semCidades, semRegiao, []);
    expect(item.coletado).toBe(true);
    expect(item.coletadoEm).toBe('2026-11-30T11:00:00.000Z');
    expect(item.coletadoPorNome).toBe('ANDRE');
  });
});
