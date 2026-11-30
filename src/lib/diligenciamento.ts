/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Painel de Diligenciamento (Suprimentos) — regras de negócio.
 *
 * Fonte dos pedidos: `localDb.getEnrichedSAPRequisicoes()`, o mesmo dado já
 * usado por Rastreio Compras e pela chegada no almoxarifado — junta
 * requisição (ME5A) e pedido (ZL0132/sap_zl0132_po) por RI, já resolvendo
 * eliminação de linha (eflag_e='L') e o PO mais recente por RI. Não
 * recompomos essa junção aqui: reaproveitar evita duplicar uma lógica cheia
 * de casos de borda (RM de serviço, PO vindo do ME5A, offline/semente).
 *
 * O que é digitado pelo comprador (transportadora, faturamento, previsão
 * manual) fica em `sup_diligenciamento_itens`, por item (`ri`) — o envio pode
 * ser separado mesmo dentro de um único pedido. O prazo de trânsito por
 * origem fica em `sup_prazos_transporte`, chaveado por (UF, transportadora),
 * com cascata para o padrão da UF e depois o padrão global.
 *
 * Decisão de produto: NÃO usamos `sup_fretes` (a tabela do Estimador de
 * Frete) como fonte deste prazo — o diligenciamento precisa de um prazo que
 * o comprador ajuste sozinho, sem depender do cadastro de frete. Ver
 * `src/data/diretrizes.ts`.
 *
 * A tela agrupa por PO; este arquivo faz a agregação e todos os cálculos —
 * a view só desenha e delega leitura/escrita a `diligenciamentoApi.ts`.
 */

import { AlmoxarifadoChegada, CidadeForn, DiligenciamentoItem, EnrichedSAPRecord, PrazoTransporte } from '../types';
import { isServicoItem } from './rastreio';
import { ehItemDeContrato } from './contratoPedido';
import { normalizePoNumber, type ResumoBahiaSulPorPo } from './bahiasul';
import { dataHojeLocal } from './dataLocal';

/**
 * Item que não conta como "sem MIGO": remessa final dada (CRF) ou pedido de contrato
 * (call-off, que o comprador não diligencia por aqui).
 */
export function foraDeSemMigo(r: EnrichedSAPRecord): boolean {
  return temRemessaFinal(r) || ehItemDeContrato(r);
}

/** CRF = 'X' na ZL0132: o fornecedor deu a remessa final, então o PO não fica mais "sem MIGO". */
export function temRemessaFinal(r: { crf_po?: string | null }): boolean {
  return String(r.crf_po ?? '').trim().toUpperCase() === 'X';
}

/** Nome canônico da transportadora no cadastro (`sup_transportadoras`). */
export const TRANSPORTADORA_BAHIA_SUL = 'Bahia Sul';

/* Normalização de transportadora -------------------------------------------- */

/** Chave de comparação: sem espaços duplicados, sem diferença de caixa, "" para vazio. */
export function normalizarChaveTransportadora(nome: string | null | undefined): string {
  return (nome || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function ehSedexColeta(nome: string | null | undefined): boolean {
  return /^sedex\s*-\s*coleta$/i.test((nome || '').trim());
}

/**
 * Lista de transportadoras já usadas, para o autocompletar do campo — sem
 * tela de cadastro, a lista nasce do que foi digitado. Dedup por chave
 * normalizada; mantém a grafia mais recente entre as digitadas.
 */
export function transportadorasConhecidas(itens: DiligenciamentoItem[]): string[] {
  const porChave = new Map<string, { nome: string; em: string }>();
  for (const it of itens) {
    const nome = (it.transportadora || '').trim();
    if (!nome) continue;
    const chave = normalizarChaveTransportadora(nome);
    const em = it.updated_at || it.created_at || '';
    const atual = porChave.get(chave);
    if (!atual || em > atual.em) porChave.set(chave, { nome, em });
  }
  return Array.from(porChave.values())
    .map(v => v.nome)
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/* UF do fornecedor ----------------------------------------------------------- */

const UF_VALIDA = /^[A-Za-z]{2}$/;

export function indexarCidadesPorCodigo(cidades: CidadeForn[]): Map<string, CidadeForn> {
  return new Map(cidades.filter(c => c.forn_codigo).map(c => [c.forn_codigo, c]));
}

/**
 * UF do fornecedor: prioriza o cadastro validado (`cidadeforn.estado_uf`,
 * populado pela própria importação da ZL0132); cai para a UF bruta do
 * próprio pedido (`regiao_uf`) quando o fornecedor ainda não tem linha em
 * `cidadeforn` — mesma prioridade já usada em `lib/historicoAnalytics.ts`.
 */
export function ufDoFornecedor(
  fornecedorCode: string | undefined,
  regiaoUfBruta: string | undefined,
  cidadesPorCodigo: Map<string, CidadeForn>,
): string {
  const doCadastro = fornecedorCode ? cidadesPorCodigo.get(fornecedorCode)?.estado_uf : undefined;
  if (doCadastro && UF_VALIDA.test(doCadastro)) return doCadastro.toUpperCase();
  if (regiaoUfBruta && UF_VALIDA.test(regiaoUfBruta)) return regiaoUfBruta.toUpperCase();
  return '';
}

/* Prazo de trânsito (cascata) ------------------------------------------------ */

/**
 * Dias corridos de trânsito para (UF, transportadora), em cascata do mais
 * específico ao mais genérico:
 *   1) UF + transportadora exatos;
 *   2) UF com o padrão da UF (transportadora "");
 *   3) padrão global ("", "").
 * `null` quando nada casa — nem o padrão global está cadastrado.
 */
export function resolverPrazoDias(
  uf: string,
  transportadora: string,
  prazos: PrazoTransporte[],
): number | null {
  const ufN = (uf || '').toUpperCase();
  const transpN = normalizarChaveTransportadora(transportadora);

  const porChave = new Map(
    prazos.map(p => [`${p.uf.toUpperCase()}|${normalizarChaveTransportadora(p.transportadora)}`, p.dias_corridos]),
  );

  const exato = porChave.get(`${ufN}|${transpN}`);
  if (exato !== undefined) return exato;

  const padraoDaUf = porChave.get(`${ufN}|`);
  if (padraoDaUf !== undefined) return padraoDaUf;

  const global = porChave.get('|');
  return global !== undefined ? global : null;
}

/* Datas ----------------------------------------------------------------------- */

const DATA_ISO = /^\d{4}-\d{2}-\d{2}/;

export const dataValida = (v?: string | null): v is string => !!v && DATA_ISO.test(v);

/**
 * Soma dias corridos a uma data `YYYY-MM-DD` usando só os campos locais do
 * `Date` (getFullYear/getMonth/getDate) — nunca passa por `toISOString()` ao
 * formatar nem por `new Date("AAAA-MM-DD")` direto ao ler, os dois jeitos de
 * um dia recuar/avançar por fuso horário que `lib/format.ts` (`toDate`)
 * documenta.
 */
export function somarDiasCorridos(dataISO: string, dias: number): string {
  const [ano, mes, dia] = dataISO.slice(0, 10).split('-').map(Number);
  const d = new Date(ano, mes - 1, dia + dias);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/** Compara duas datas `YYYY-MM-DD` — comparação de string basta no formato ISO. */
export const antesDeHoje = (dataISO: string, hojeISO: string): boolean => dataISO < hojeISO;

/**
 * Intervalo da semana corrente (segunda a domingo) no formato `YYYY-MM-DD`,
 * seguindo a convencao semanal do SISTEN sem passar por `new Date(iso)` UTC.
 */
export function intervaloSemanaCorrente(hojeISO = dataHojeLocal()): { inicio: string; fim: string } {
  const [ano, mes, dia] = hojeISO.slice(0, 10).split('-').map(Number);
  const diaSemana = new Date(ano, mes - 1, dia).getDay(); // 0 = domingo, 1 = segunda ...
  const deslocamentoSegunda = (diaSemana + 6) % 7;
  const inicio = somarDiasCorridos(hojeISO, -deslocamentoSegunda);
  const fim = somarDiasCorridos(inicio, 6);
  return { inicio, fim };
}

/**
 * Retorna true quando a data `Fat. Transportadora` do item cai na semana corrente
 * (segunda a domingo).
 */
export function itemEhColetaDaSemana(
  item: Pick<ItemDiligenciamento, 'faturamentoTransportadora'>,
  hojeISO = dataHojeLocal(),
): boolean {
  if (!dataValida(item.faturamentoTransportadora)) return false;
  const data = item.faturamentoTransportadora.slice(0, 10);
  const { inicio, fim } = intervaloSemanaCorrente(hojeISO);
  return data >= inicio && data <= fim;
}

/* Item e pedido agregados ------------------------------------------------------ */

export type EstadoChegada = 'pendente' | 'parcial' | 'chegou';

export interface ItemDiligenciamento {
  /** Identidade da linha: item de RM + pedido. Um item comprado em dois POs
   *  aparece duas vezes na fila, uma por pedido. */
  riPo: string;
  ri: string;
  docCompra: string;
  material: string;
  descricao: string;
  quantidade?: number;
  unidade: string;
  valor?: number;
  transportadora: string;
  codigoRastreio: string;
  /** Código do grupo do comprador responsável (ex: 314, 358, 447). */
  grupoComprador?: string;
  faturamentoTransportadora?: string;
  previsaoManual?: string;
  observacao?: string;
  /** `data de remessa + prazo`; null quando falta remessa ou prazo cadastrado. */
  previsaoCalculada: string | null;
  /** `previsaoManual`, senão `previsaoCalculada` — o valor que a tela mostra. */
  previsaoEfetiva: string | null;
  /** Por que não há `previsaoCalculada` — a tela mostra o motivo, nunca inventa uma data. */
  motivoSemPrevisao?: 'sem_remessa' | 'sem_prazo';
  dataRemessa?: string;
  chegou: boolean;
  dataChegada?: string;
  coletado?: boolean;
  coletadoEm?: string;
  coletadoPorNome?: string;
  /**
   * Transportadora e previsão vieram de um CTe da Bahia Sul já vinculado a
   * este PO (o comprador ainda não digitou nada). É uma sugestão exibida —
   * `transportadora`/`previsaoEfetiva` já trazem o valor; ao salvar, vira
   * dado normal. `previsaoBahiaSul` é a `prv_chegada` do CTe.
   */
  origemBahiaSul?: boolean;
  previsaoBahiaSul?: string;
  /** CTes da Bahia Sul deste PO, para o comprador conferir a origem. */
  ctosBahiaSul?: string[];
}

export interface PedidoDiligenciamento {
  docCompra: string;
  fornecedorNome: string;
  fornecedorCode: string;
  uf: string;
  dataPedido?: string;
  valorTotal: number;
  /** Menor remessa entre os itens em aberto do PO — a próxima a chegar. */
  dataRemessa?: string;
  /** Menor previsão efetiva entre os itens — usada para ordenar a fila. */
  previsaoMaisProxima: string | null;
  estadoChegada: EstadoChegada;
  itens: ItemDiligenciamento[];
}

/** Campos de cabeçalho de PO carregados junto no item, para `agruparPorPo` não reabrir o registro original. */
interface ItemComPo extends ItemDiligenciamento {
  __fornecedorNome: string;
  __fornecedorCode: string;
  __uf: string;
  __dataPedido?: string;
}

/**
 * Monta os itens abertos de diligenciamento a partir do dado já enriquecido
 * do SAP (requisição + PO). Entram só os que têm PO emitida, ainda sem MIGO
 * (não chegou pelo SAP) e não são RM de serviço (chamado, não carga física —
 * transportadora não se aplica).
 *
 * `bahiaSulPorPo` (opcional): resumo por PO das entregas da Bahia Sul já
 * vinculadas (`lib/bahiasul.resumirBahiaSulPorPo`). Quando o comprador ainda
 * não escolheu transportadora e o PO tem um CTe da Bahia Sul, o item já vem
 * com `transportadora = 'Bahia Sul'` e a previsão = `prv_chegada` do CTe,
 * marcados como `origemBahiaSul` — é sugestão exibida, some ao salvar.
 */
export function montarItens(
  registros: EnrichedSAPRecord[],
  // Diligenciamento e chegada são do PEDIDO: indexados por `ri_po`, não por `ri`.
  diligenciamentoPorRi: Map<string, DiligenciamentoItem>,
  chegadasPorRi: Map<string, AlmoxarifadoChegada>,
  cidadesPorCodigo: Map<string, CidadeForn>,
  regiaoUfBrutaPorRi: Map<string, string>,
  prazos: PrazoTransporte[],
  bahiaSulPorPo?: Map<string, ResumoBahiaSulPorPo>,
): ItemDiligenciamento[] {
  return registros
    .filter(r => !!r.documento_compra && r.status_requisicao === 'Processado' && r.eflag_po !== 'L' && !dataValida(r.data_migo) && !foraDeSemMigo(r))
    .filter(r => !isServicoItem(r.requisicao_de_compra || r.ri))
    .map(r => {
      const dilig = diligenciamentoPorRi.get(r.ri_po);
      const bs = bahiaSulPorPo?.get(normalizePoNumber(r.documento_compra));

      // Transportadora: o que o comprador digitou; senão, "Bahia Sul" quando o
      // PO tem CTe vinculado (sugestão).
      const transportadoraDigitada = dilig?.transportadora || '';
      const origemBahiaSul = !transportadoraDigitada && !!bs;
      const transportadora = transportadoraDigitada || (origemBahiaSul ? TRANSPORTADORA_BAHIA_SUL : '');

      const uf = ufDoFornecedor(r.fornecedor_code, regiaoUfBrutaPorRi.get(r.ri), cidadesPorCodigo);
      const prazoDias = resolverPrazoDias(uf, transportadora, prazos);
      const remessa = dataValida(r.data_entrega_sap) ? r.data_entrega_sap : undefined;

      let previsaoCalculada: string | null = null;
      let motivoSemPrevisao: 'sem_remessa' | 'sem_prazo' | undefined;
      if (!remessa) motivoSemPrevisao = 'sem_remessa';
      else if (prazoDias === null) motivoSemPrevisao = 'sem_prazo';
      else previsaoCalculada = somarDiasCorridos(remessa, prazoDias);

      const previsaoManual = dataValida(dilig?.previsao_manual) ? (dilig!.previsao_manual as string) : undefined;

      // Previsão pela Bahia Sul: a prv_chegada do CTe entra no lugar do cálculo
      // (remessa + prazo) quando não há previsão manual nem transportadora digitada.
      const previsaoBahiaSul = origemBahiaSul && dataValida(bs?.previsaoChegada)
        ? (bs!.previsaoChegada as string)
        : undefined;
      if (previsaoBahiaSul) {
        previsaoCalculada = previsaoBahiaSul;
        motivoSemPrevisao = undefined;
      }

      const chegada = chegadasPorRi.get(r.ri_po);

      const item: ItemComPo = {
        riPo: r.ri_po,
        ri: r.ri,
        docCompra: r.documento_compra as string,
        material: r.material_code,
        descricao: r.texto_breve,
        // Quantidade DESTE pedido: a RM pode ter sido dividida em vários.
        quantidade: r.qtd_po ?? r.qtd_requisicao,
        unidade: r.unidade_medida,
        valor: r.valor_total,
        transportadora,
        codigoRastreio: dilig?.codigo_rastreio?.trim() || '',
        grupoComprador: r.grupo_comprador || undefined,
        faturamentoTransportadora: dataValida(dilig?.data_faturamento_transportadora)
          ? (dilig!.data_faturamento_transportadora as string)
          : undefined,
        previsaoManual,
        observacao: dilig?.observacao || r.obs_comprador || undefined,
        previsaoCalculada,
        previsaoEfetiva: previsaoManual || previsaoCalculada,
        motivoSemPrevisao: previsaoManual ? undefined : motivoSemPrevisao,
        dataRemessa: remessa,
        chegou: !!chegada,
        dataChegada: chegada?.data_chegada,
        coletado: Boolean(dilig?.coletado),
        coletadoEm: dilig?.coletado_em || undefined,
        coletadoPorNome: dilig?.coletado_por_nome || undefined,
        origemBahiaSul: origemBahiaSul || undefined,
        previsaoBahiaSul,
        ctosBahiaSul: origemBahiaSul ? bs!.ctos : undefined,
        __fornecedorNome: r.fornecedor_name || '',
        __fornecedorCode: r.fornecedor_code || '',
        __uf: uf,
        __dataPedido: dataValida(r.data_pedido) ? r.data_pedido : undefined,
      };

      return item;
    });
}

/** Agrupa os itens por PO e agrega os campos de cabeçalho — remessa e previsão usam a mais próxima. */
export function agruparPorPo(itens: ItemDiligenciamento[]): PedidoDiligenciamento[] {
  const porDoc = new Map<string, ItemComPo[]>();
  for (const it of itens as ItemComPo[]) {
    const lista = porDoc.get(it.docCompra) || [];
    lista.push(it);
    porDoc.set(it.docCompra, lista);
  }

  return Array.from(porDoc.entries()).map(([docCompra, itensDoPo]) => {
    const primeiro = itensDoPo[0];
    const valorTotal = itensDoPo.reduce((soma, it) => soma + (it.valor || 0), 0);

    const remessas = itensDoPo.map(it => it.dataRemessa).filter(dataValida);
    const dataRemessa = remessas.length > 0 ? [...remessas].sort()[0] : undefined;

    const previsoes = itensDoPo.map(it => it.previsaoEfetiva).filter(dataValida);
    const previsaoMaisProxima = previsoes.length > 0 ? [...previsoes].sort()[0] : null;

    const chegados = itensDoPo.filter(it => it.chegou).length;
    const estadoChegada: EstadoChegada =
      chegados === 0 ? 'pendente' : chegados === itensDoPo.length ? 'chegou' : 'parcial';

    return {
      docCompra,
      fornecedorNome: primeiro.__fornecedorNome,
      fornecedorCode: primeiro.__fornecedorCode,
      uf: primeiro.__uf,
      dataPedido: primeiro.__dataPedido,
      valorTotal,
      dataRemessa,
      previsaoMaisProxima,
      estadoChegada,
      itens: itensDoPo,
    };
  });
}

/* Filtros e ordenação ---------------------------------------------------------- */

export interface FiltrosDiligenciamento {
  busca: string;
  status: 'todos' | EstadoChegada;
  transportadora: string; // '' = todas
  uf: string; // '' = todas
  remessaDe?: string;
  remessaAte?: string;
}

export function filtrarPedidos(pedidos: PedidoDiligenciamento[], f: FiltrosDiligenciamento): PedidoDiligenciamento[] {
  const q = f.busca.trim().toLowerCase();

  return pedidos.filter(p => {
    if (f.status !== 'todos' && p.estadoChegada !== f.status) return false;
    if (f.uf && p.uf !== f.uf) return false;

    if (f.transportadora) {
      const chave = normalizarChaveTransportadora(f.transportadora);
      if (!p.itens.some(it => normalizarChaveTransportadora(it.transportadora) === chave)) return false;
    }

    if (f.remessaDe && (!p.dataRemessa || p.dataRemessa < f.remessaDe)) return false;
    if (f.remessaAte && (!p.dataRemessa || p.dataRemessa > f.remessaAte)) return false;

    if (q) {
      const casaCabecalho = p.docCompra.toLowerCase().includes(q) || p.fornecedorNome.toLowerCase().includes(q);
      const casaItem = p.itens.some(
        it => it.material.toLowerCase().includes(q) || it.descricao.toLowerCase().includes(q),
      );
      if (!casaCabecalho && !casaItem) return false;
    }

    return true;
  });
}

/** Quem chega primeiro aparece primeiro; sem previsão vai para o fim. */
export function ordenarPedidos(pedidos: PedidoDiligenciamento[]): PedidoDiligenciamento[] {
  return [...pedidos].sort((a, b) => {
    if (a.previsaoMaisProxima && b.previsaoMaisProxima) return a.previsaoMaisProxima < b.previsaoMaisProxima ? -1 : 1;
    if (a.previsaoMaisProxima) return -1;
    if (b.previsaoMaisProxima) return 1;
    return a.docCompra.localeCompare(b.docCompra);
  });
}

/** Pedido com previsão vencida e ainda sem chegada — para destacar na lista. */
export const pedidoVencido = (p: PedidoDiligenciamento, hojeISO: string): boolean =>
  p.estadoChegada !== 'chegou' && !!p.previsaoMaisProxima && antesDeHoje(p.previsaoMaisProxima, hojeISO);

export const ufsDisponiveis = (pedidos: PedidoDiligenciamento[]): string[] =>
  Array.from(new Set(pedidos.map(p => p.uf).filter(Boolean))).sort();

/**
 * Filtra itens de diligenciamento por uma seleção múltipla de transportadoras.
 *
 * - Se `transportadorasSelecionadas` for vazio (Set vazio), retorna a lista inteira sem restrições.
 * - Suporta valor sentinela (padrão '__sem__') para identificar itens que ainda não
 *   possuem transportadora atribuída.
 * - Para itens com transportadora, compara através de chave normalizada (insensível
 *   a caixa e espaços duplicados).
 */
export function filtrarItensPorTransportadoras(
  itens: ItemDiligenciamento[],
  transportadorasSelecionadas: Set<string>,
  sentinelaSemTransportadora = '__sem__',
): ItemDiligenciamento[] {
  if (!transportadorasSelecionadas || transportadorasSelecionadas.size === 0) {
    return itens;
  }

  const incluiSem = transportadorasSelecionadas.has(sentinelaSemTransportadora);
  const chavesSelecionadas = new Set<string>();
  for (const t of transportadorasSelecionadas) {
    if (t !== sentinelaSemTransportadora) {
      chavesSelecionadas.add(normalizarChaveTransportadora(t));
    }
  }

  return itens.filter(i => {
    const nome = (i.transportadora || '').trim();
    if (!nome) return incluiSem;
    return chavesSelecionadas.has(normalizarChaveTransportadora(nome));
  });
}

export interface FiltroPromessaValor {
  from?: string;
  to?: string;
  preset?: string;
}

/**
 * Verifica se um item de diligenciamento atende ao filtro de data de promessa/previsão de entrega.
 * Opera sobre a `previsaoEfetiva` calculada do item (a mesma data exibida na coluna Remessa & Previsão).
 */
export function itemAtendeFiltroPromessa(
  item: ItemDiligenciamento,
  filtro?: FiltroPromessaValor | null,
  hojeISO = dataHojeLocal(),
): boolean {
  if (!filtro) return true;
  const { from, to, preset } = filtro;
  const isActive = (preset && preset !== 'all') || Boolean(from) || Boolean(to);
  if (!isActive) return true;

  const data = item.previsaoEfetiva;

  if (preset === 'sem_data') {
    return !data;
  }
  if (preset === 'com_data' && !from && !to) {
    return Boolean(data);
  }
  if (preset === 'atrasadas') {
    if (!data) return false;
    return !item.chegou && data < hojeISO;
  }

  if ((from || to) && !data) {
    return false;
  }

  if (from && data < from) return false;
  if (to && data > to) return false;

  return true;
}

/**
 * Verifica se um item de diligenciamento atende ao filtro de data de faturamento da transportadora.
 * Opera sobre `item.faturamentoTransportadora` (formato ISO YYYY-MM-DD).
 */
export function itemAtendeFiltroFatTransportadora(
  item: ItemDiligenciamento,
  filtro?: FiltroPromessaValor | null,
  hojeISO = dataHojeLocal(),
): boolean {
  if (!filtro) return true;
  const { from, to, preset } = filtro;
  const isActive = (preset && preset !== 'all') || Boolean(from) || Boolean(to);
  if (!isActive) return true;

  const data = item.faturamentoTransportadora || null;

  if (preset === 'sem_data') {
    return !data;
  }
  if (preset === 'com_data' && !from && !to) {
    return Boolean(data);
  }
  if (preset === 'atrasadas') {
    if (!data) return false;
    return data < hojeISO;
  }

  if ((from || to) && !data) {
    return false;
  }

  if (from && data < from) return false;
  if (to && data > to) return false;

  return true;
}

/**
 * Recorte pela coluna "Chegada (Rastreio)": `pendente` = o almoxarifado ainda
 * não registrou a chegada física; `chegou` = já registrou, mas falta a MIGO.
 */
export type FiltroChegadaRastreio = 'todas' | 'pendente' | 'chegou';

/**
 * Filtra a lista de itens de diligenciamento por transportadoras (seleção múltipla),
 * intervalo de promessa/previsão de entrega, data de faturamento da transportadora,
 * itens vencidos ou itens sem previsão.
 */
export function filtrarItensDiligenciamento(
  itens: ItemDiligenciamento[],
  filtros: {
    transportadoras?: Set<string>;
    sentinelaSemTransportadora?: string;
    promessa?: FiltroPromessaValor | null;
    fatTransportadora?: FiltroPromessaValor | null;
    apenasVencidos?: boolean;
    apenasSemPrevisao?: boolean;
    apenasColetasSemana?: boolean;
    /** Chegada registrada pelo almoxarifado no Rastreio Compras. */
    chegada?: FiltroChegadaRastreio;
    hojeISO?: string;
  },
): ItemDiligenciamento[] {
  let resultado = itens;

  if (filtros.chegada === 'pendente') resultado = resultado.filter(item => !item.chegou);
  else if (filtros.chegada === 'chegou') resultado = resultado.filter(item => item.chegou);

  if (filtros.transportadoras && filtros.transportadoras.size > 0) {
    resultado = filtrarItensPorTransportadoras(
      resultado,
      filtros.transportadoras,
      filtros.sentinelaSemTransportadora,
    );
  }

  if (filtros.promessa) {
    const { from, to, preset } = filtros.promessa;
    const isActive = (preset && preset !== 'all') || Boolean(from) || Boolean(to);
    if (isActive) {
      const hoje = filtros.hojeISO || dataHojeLocal();
      resultado = resultado.filter(item => itemAtendeFiltroPromessa(item, filtros.promessa, hoje));
    }
  }

  if (filtros.fatTransportadora) {
    const { from, to, preset } = filtros.fatTransportadora;
    const isActive = (preset && preset !== 'all') || Boolean(from) || Boolean(to);
    if (isActive) {
      const hoje = filtros.hojeISO || dataHojeLocal();
      resultado = resultado.filter(item => itemAtendeFiltroFatTransportadora(item, filtros.fatTransportadora, hoje));
    }
  }

  if (filtros.apenasVencidos) {
    const hoje = filtros.hojeISO || dataHojeLocal();
    resultado = resultado.filter(item => !item.chegou && !!item.previsaoEfetiva && item.previsaoEfetiva < hoje);
  } else if (filtros.apenasSemPrevisao) {
    resultado = resultado.filter(item => !item.chegou && !item.previsaoEfetiva);
  } else if (filtros.apenasColetasSemana) {
    const hoje = filtros.hojeISO || dataHojeLocal();
    resultado = resultado.filter(item => !item.chegou && itemEhColetaDaSemana(item, hoje));
  }

  return resultado;
}
