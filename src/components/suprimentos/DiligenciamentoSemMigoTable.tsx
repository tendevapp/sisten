/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Diligenciamento — conteúdo da aba "Sem MIGO" da Central de Compras.
 *
 * Existia como página própria (`/suprimentos/diligenciamento`); virou parte
 * da Central de Compras porque "Sem MIGO" já É o recorte de pedidos emitidos
 * e ainda sem chegada — não fazia sentido ter dois lugares para a mesma
 * pergunta ("o que já comprei e ainda não chegou?"). O botão "Sem MIGO" em
 * `Compras.tsx` agora renderiza esta tabela no lugar da grade de cartões/
 * fornecedores (que serve a um problema diferente: achar fornecedor para
 * item ainda SEM pedido).
 *
 * Uma linha por item (RI), não por PO agrupado: no recorte típico de "Sem
 * MIGO" um PO tem poucos itens, e a tabela plana bate com o que o comprador
 * já está acostumado a ver nas outras visões desta mesma tela.
 *
 * Duas apresentações do mesmo dado: tabela densa no desktop (`hidden md:*`) e
 * cartões no mobile (`md:hidden`) — a tabela tem colunas demais para caber
 * num telefone sem virar rolagem horizontal infinita.
 *
 * Seleção múltipla: o comprador marca vários itens e aplica transportadora,
 * data de faturamento e/ou previsão de uma vez (barra de ação em lote) — é o
 * caso comum de "um caminhão levou a carga de cinco pedidos".
 *
 * `registros` já chega filtrado pela busca e pelos demais filtros da Central
 * de Compras (RM, comprador, alerta, grupo de mercadoria, prioridade,
 * promessa) — esta tabela não duplica esses controles, só acrescenta
 * transportadora, faturamento, previsão e o estado de chegada do Rastreio.
 *
 * Regras e cálculos em `lib/diligenciamento.ts`; leitura/escrita das tabelas
 * novas em `lib/diligenciamentoApi.ts`.
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Boxes, Calendar, Check, ChevronDown, ChevronRight, Copy, ExternalLink, Layers, Loader2, Mail, PackageCheck, Settings2, Truck, X } from 'lucide-react';
import { localDb } from '../../db/localDb';
import { AlmoxarifadoChegada, BahiaSulEntrega, DiligenciamentoItem, EnrichedSAPRecord, PrazoTransporte, Profile, Transportadora } from '../../types';
import { resumirBahiaSulPorPo } from '../../lib/bahiasul';
import { useToast } from '../ui/Toast';
import { formatBRL, formatDateBR } from '../../lib/format';
import { numeroContratoPO } from '../../lib/contratoPedido';
import { TableBody, TableEmpty, TableHeadRow, TableShell, TableSkeleton, Td, Th, Tr } from '../ui/DataTable';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../ui/Modal';
import MultiSelectFilter from '../ui/MultiSelectFilter';
import DateRangeFilter, { type DateRangeValue } from '../ui/DateRangeFilter';
import {
  ItemDiligenciamento, dataValida, ehSedexColeta, filtrarItensDiligenciamento, indexarCidadesPorCodigo,
  intervaloSemanaCorrente, itemEhColetaDaSemana, montarItens,
  type FiltroChegadaRastreio,
  normalizarChaveTransportadora, resolverPrazoDias, somarDiasCorridos, transportadorasConhecidas,
} from '../../lib/diligenciamento';
import { montarMailtoComConfig, obterConfigEmail } from '../../lib/emailConfigApi';
// O teto prático do `mailto:` no Windows não é específico da expedição — é do
// handler do sistema. Uma lista de coleta com muitos itens estoura fácil, e aí
// o corpo vai para a área de transferência em vez de ser truncado em silêncio.
import { cabeNoMailto } from '../../lib/expedicaoEmail';
import {
  ASSUNTO_COLETA_PADRAO, CHAVE_CONFIG_COLETA, DESTINATARIO_COLETA_PADRAO, LinhaColeta,
  montarAssuntoColeta, montarCorpoColeta, resolverDadosFornecedor, RastreioColetaPendente,
} from '../../lib/coletaEmail';
import {
  PatchDiligenciamentoItem,
  gravarPrevisaoNoRastreio, listarDiligenciamentoItens, listarPrazosTransporte,
  listarTransportadoras, regiaoUfBrutaPorRi, salvarDiligenciamentoItens, salvarPrazoTransporte,
  excluirPrazoTransporte, trocarTransportadora,
} from '../../lib/diligenciamentoApi';
import CobrancaPoModal from './CobrancaPoModal';
import { dataHojeLocal } from '../../lib/dataLocal';

interface Props {
  registros: EnrichedSAPRecord[];
  chegadasMap: Map<string, AlmoxarifadoChegada>;
  user: Profile;
  promessaFilter?: { from?: string; to?: string; preset?: string };
  onCountChange?: (count: number) => void;
}

/** Valor sentinela do filtro: itens que ainda não têm transportadora atribuída. */
const SEM_TRANSPORTADORA = '__sem__';

const campo: React.CSSProperties = {
  borderColor: 'var(--hairline)',
  background: 'var(--surface-card)',
  color: 'var(--ink-primary)',
  outlineColor: 'var(--brand)',
};

/**
 * Botao de copia rapida discreto e com stopPropagation para nunca
 * abrir modais ou colapsar acordions ao copiar PO ou RM.
 */
function BotaoCopiar({
  texto,
  rotulo,
  className = '',
  size = 'sm',
}: {
  texto: string;
  rotulo: string;
  className?: string;
  size?: 'xs' | 'sm';
}) {
  const [copiado, setCopiado] = useState(false);

  const handleCopiar = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch (err) {
      console.error('Falha ao copiar:', err);
    }
  };

  const iconSize = size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const padding = size === 'xs' ? 'p-0.5' : 'p-1';

  return (
    <button
      type="button"
      onClick={handleCopiar}
      className={`inline-flex items-center justify-center rounded transition-colors cursor-pointer shrink-0 ${padding} ${
        copiado
          ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
          : 'text-slate-500 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10'
      } ${className}`}
      title={copiado ? 'Copiado!' : `Copiar ${rotulo} (${texto})`}
      aria-label={copiado ? `${rotulo} copiado` : `Copiar ${rotulo} ${texto}`}
    >
      {copiado ? <Check className={`${iconSize} text-emerald-600 dark:text-emerald-400`} /> : <Copy className={iconSize} />}
    </button>
  );
}

export default function DiligenciamentoSemMigoTable({ registros, chegadasMap, user, promessaFilter, onCountChange }: Props) {
  const toast = useToast();

  const [diligItensRaw, setDiligItensRaw] = useState<DiligenciamentoItem[]>([]);
  const [prazos, setPrazos] = useState<PrazoTransporte[]>([]);
  const [transportadorasCad, setTransportadorasCad] = useState<Transportadora[]>([]);
  const [bahiaSulEntregas, setBahiaSulEntregas] = useState<BahiaSulEntrega[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [prazosAberto, setPrazosAberto] = useState(false);

  // Seleção múltipla (apenas itens ainda não chegados são selecionáveis).
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [loteTransp, setLoteTransp] = useState('');
  const [loteCodigo, setLoteCodigo] = useState('');
  const [edicaoSedex, setEdicaoSedex] = useState<{ item: ItemDiligenciamento; nome: string; codigo: string } | null>(null);
  const [salvandoSedex, setSalvandoSedex] = useState(false);
  const [loteFat, setLoteFat] = useState('');
  const [lotePrev, setLotePrev] = useState('');
  const [loteObs, setLoteObs] = useState('');
  const [obsLocal, setObsLocal] = useState<Record<string, string>>({});
  const [aplicandoLote, setAplicandoLote] = useState(false);
  const [salvandoColetaRiPo, setSalvandoColetaRiPo] = useState<string | null>(null);
  const [enviandoColeta, setEnviandoColeta] = useState(false);
  const [modalColeta, setModalColeta] = useState<{ corpo: string; mailtoEmBranco: string } | null>(null);

  /**
   * Filtro por transportadora com seleção múltipla — o comprador pode marcar
   * uma ou várias transportadoras (ou "Sem transportadora").
   * Vazio (Set vazio) = Todas as transportadoras.
   */
  const [transpFilter, setTranspFilter] = useState<Set<string>>(new Set());

  /**
   * Filtro por data de faturamento da transportadora.
   */
  const [fatTranspFilter, setFatTranspFilter] = useState<DateRangeValue>({ from: '', to: '', preset: 'all' });

  /** Coluna "Chegada (Rastreio)": pendente = o almoxarifado ainda não registrou a chegada física. */
  const [chegadaFilter, setChegadaFilter] = useState<FiltroChegadaRastreio>('todas');
  const chegadaFilterId = useId();

  const cidades = useMemo(() => localDb.getCidadeForn(), []);
  const cidadesPorCodigo = useMemo(() => indexarCidadesPorCodigo(cidades), [cidades]);
  const contatos = useMemo(() => localDb.getContatosForn(), []);
  const regiaoUfMap = useMemo(() => regiaoUfBrutaPorRi(), []);
  // Chaveado por `ri_po` (item de RM + pedido): diligenciamento e chegada são
  // do PEDIDO, e um item comprado em dois POs tem uma linha para cada.
  const diligPorRi = useMemo(() => new Map(diligItensRaw.map(i => [i.ri_po, i])), [diligItensRaw]);
  // Índice por linha para não varrer `registros` a cada linha (era O(n²) no render).
  const regPorRi = useMemo(() => new Map(registros.map(r => [r.ri_po, r])), [registros]);

  // Estado do modal de cobranca de PO para o fornecedor
  const [cobrancaPo, setCobrancaPo] = useState<{
    docCompra: string;
    fornecedorNome: string;
    fornecedorCode: string;
  } | null>(null);

  const carregarDiligenciamento = async () => {
    try {
      const [itens, listaPrazos, listaTransp, entregasBS] = await Promise.all([
        listarDiligenciamentoItens(), listarPrazosTransporte(), listarTransportadoras(),
        localDb.getBahiaSulEntregas(),
      ]);
      setDiligItensRaw(itens);
      setPrazos(listaPrazos);
      setTransportadorasCad(listaTransp);
      setBahiaSulEntregas(entregasBS);
    } catch (e) {
      console.error('Falha ao carregar diligenciamento:', e);
      toast.error('Não foi possível carregar transportadoras e prazos. Tente recarregar a página.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregarDiligenciamento(); }, []);

  // Resumo por PO das entregas Bahia Sul já vinculadas — sugere transportadora
  // e previsão (prv_chegada do CTe) para itens sem MIGO ainda sem escolha do comprador.
  const bahiaSulPorPo = useMemo(() => resumirBahiaSulPorPo(bahiaSulEntregas), [bahiaSulEntregas]);

  const itens = useMemo(
    () => montarItens(registros, diligPorRi, chegadasMap, cidadesPorCodigo, regiaoUfMap, prazos, bahiaSulPorPo),
    [registros, diligPorRi, chegadasMap, cidadesPorCodigo, regiaoUfMap, prazos, bahiaSulPorPo],
  );

  // A previsão vinda do CTe Bahia Sul (prv_chegada) precisa aparecer também nas
  // outras telas de Compras (grade, Rastreio). Uma vez por carga, grava em
  // `data_entrega_prevista`/`data_entrega_confirmada` os itens cuja previsão do
  // CTe ainda não está refletida. O comprador pode reajustar depois.
  const propagouBahiaSul = useRef(false);
  useEffect(() => {
    if (propagouBahiaSul.current || carregando) return;
    const pendentes = itens.filter(it =>
      it.origemBahiaSul && dataValida(it.previsaoBahiaSul) &&
      (regPorRi.get(it.riPo)?.data_entrega_confirmada || '') !== it.previsaoBahiaSul,
    );
    propagouBahiaSul.current = true;
    if (pendentes.length === 0) return;
    (async () => {
      let ok = 0;
      for (const it of pendentes) {
        const { falhas } = await gravarPrevisaoNoRastreio([it.ri], it.previsaoBahiaSul as string);
        if (falhas.length === 0) ok++;
      }
      if (ok > 0) toast.success(`Previsão do CTe Bahia Sul propagada para ${ok} item(ns) da Central de Compras.`);
    })();
  }, [carregando, itens, regPorRi, toast]);

  const itensOrdenados = useMemo(() => [...itens].sort((a, b) => {
    if (a.previsaoEfetiva && b.previsaoEfetiva) return a.previsaoEfetiva < b.previsaoEfetiva ? -1 : 1;
    if (a.previsaoEfetiva) return -1;
    if (b.previsaoEfetiva) return 1;
    return a.docCompra.localeCompare(b.docCompra);
  }), [itens]);

  const hojeISO = useMemo(() => dataHojeLocal(), []);
  const semanaAtual = useMemo(() => intervaloSemanaCorrente(hojeISO), [hojeISO]);

  /**
   * Recorte base = fila ordenada filtrada por transportadora (seleção múltipla),
   * promessa/previsão de entrega e data de faturamento da transportadora.
   */
  const itensBase = useMemo(() => {
    return filtrarItensDiligenciamento(itensOrdenados, {
      transportadoras: transpFilter,
      sentinelaSemTransportadora: SEM_TRANSPORTADORA,
      promessa: promessaFilter,
      fatTransportadora: fatTranspFilter,
      chegada: chegadaFilter,
      hojeISO,
    });
  }, [itensOrdenados, transpFilter, promessaFilter, fatTranspFilter, chegadaFilter, hojeISO]);

  // Quantos itens do recorte (sem o filtro de chegada) ainda esperam a chegada física.
  const qtdSemChegada = useMemo(
    () => filtrarItensDiligenciamento(itensOrdenados, {
      transportadoras: transpFilter,
      sentinelaSemTransportadora: SEM_TRANSPORTADORA,
      promessa: promessaFilter,
      fatTransportadora: fatTranspFilter,
      chegada: 'pendente',
      hojeISO,
    }).length,
    [itensOrdenados, transpFilter, promessaFilter, fatTranspFilter, hojeISO],
  );

  /**
   * Resumo da fila — o comprador precisa saber, antes de rolar a tabela,
   * quantos itens estão vencidos, quantos não têm previsão nenhuma e quanto
   * valor ainda está em trânsito. Calculado sobre os itens do recorte base
   * para manter as métricas globais visíveis ao filtrar por um dos balões.
   */
  const resumo = useMemo(() => {
    let pendentes = 0, vencidos = 0, semPrevisao = 0, coletasSemana = 0, valorTransito = 0;
    for (const it of itensBase) {
      if (it.chegou) continue;
      pendentes++;
      valorTransito += it.valor || 0;
      if (!it.previsaoEfetiva) semPrevisao++;
      else if (it.previsaoEfetiva < hojeISO) vencidos++;
      if (itemEhColetaDaSemana(it, hojeISO)) coletasSemana++;
    }
    return { pendentes, vencidos, semPrevisao, coletasSemana, valorTransito };
  }, [itensBase, hojeISO]);

  /**
   * Filtro rápido ao clicar nos balões de resumo (ex.: vencidos, sem previsão ou coletas da semana).
   */
  const [filtroRapido, setFiltroRapido] = useState<'vencidos' | 'sem_previsao' | 'coletas_semana' | null>(null);

  // Se o filtro rápido estiver ativo mas a quantidade correspondente cair para 0, reseta para ver tudo.
  useEffect(() => {
    if (filtroRapido === 'vencidos' && resumo.vencidos === 0) {
      setFiltroRapido(null);
    } else if (filtroRapido === 'sem_previsao' && resumo.semPrevisao === 0) {
      setFiltroRapido(null);
    } else if (filtroRapido === 'coletas_semana' && resumo.coletasSemana === 0) {
      setFiltroRapido(null);
    }
  }, [filtroRapido, resumo.vencidos, resumo.semPrevisao, resumo.coletasSemana]);

  /**
   * Recorte visível final = itensBase com aplicação de filtro rápido dos balões (se ativo).
   * Tudo abaixo (seleção, tabela, cartões e contagem) trabalha em cima dele,
   * para que "selecionar todos" nunca marque um item que o comprador não está vendo.
   */
  const itensVisiveis = useMemo(() => {
    if (!filtroRapido) return itensBase;
    return filtrarItensDiligenciamento(itensBase, {
      apenasVencidos: filtroRapido === 'vencidos',
      apenasSemPrevisao: filtroRapido === 'sem_previsao',
      apenasColetasSemana: filtroRapido === 'coletas_semana',
      hojeISO,
    });
  }, [itensBase, filtroRapido, hojeISO]);

  useEffect(() => {
    onCountChange?.(itensVisiveis.length);
  }, [itensVisiveis.length, onCountChange]);

  const itensPorRi = useMemo(() => new Map(itensVisiveis.map(i => [i.riPo, i])), [itensVisiveis]);

  /**
   * Opções de transportadora: cadastro ativo (`sup_transportadoras`) primeiro,
   * mais o que já foi digitado à mão nos itens — dedup por chave normalizada.
   */
  const opcoesTransportadora = useMemo(() => {
    const porChave = new Map<string, string>();
    for (const t of transportadorasCad) {
      if (t.ativo) porChave.set(normalizarChaveTransportadora(t.nome), t.nome.trim());
    }
    for (const nome of transportadorasConhecidas(diligItensRaw)) {
      const chave = normalizarChaveTransportadora(nome);
      if (!porChave.has(chave)) porChave.set(chave, nome);
    }
    return Array.from(porChave.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [transportadorasCad, diligItensRaw]);

  /** Opções exibidas no filtro múltiplo de transportadora, incluindo a opção sentinela. */
  const opcoesFiltroTransp = useMemo(() => {
    return [SEM_TRANSPORTADORA, ...opcoesTransportadora];
  }, [opcoesTransportadora]);

  const selecionaveis = useMemo(() => itensVisiveis.filter(i => !i.chegou), [itensVisiveis]);
  const todosSelecionados = selecionaveis.length > 0 && selecionaveis.every(i => selecionados.has(i.riPo));

  // Solta da seleção itens que saíram do recorte (mudança de filtro) ou já chegaram.
  useEffect(() => {
    setSelecionados(prev => {
      const validos = new Set(selecionaveis.map(i => i.riPo));
      let mudou = false;
      const proximo = new Set<string>();
      for (const ri of prev) { if (validos.has(ri)) proximo.add(ri); else mudou = true; }
      return mudou ? proximo : prev;
    });
  }, [selecionaveis]);

  /* Agrupamento por PO ---------------------------------------------------- */

  const [agruparPorPo, setAgruparPorPo] = useState<boolean>(() => {
    return localStorage.getItem('sisten_sem_migo_agrupar_po') === 'true';
  });

  const handleAgruparPorPoChange = (val: boolean) => {
    setAgruparPorPo(val);
    localStorage.setItem('sisten_sem_migo_agrupar_po', String(val));
  };

  const [poColapsados, setPoColapsados] = useState<Record<string, boolean>>({});

  const alternarColapsoPo = (docCompra: string) => {
    setPoColapsados(prev => ({ ...prev, [docCompra]: !prev[docCompra] }));
  };

  /* Seleção --------------------------------------------------------------- */

  const alternarSel = (ri: string) => setSelecionados(prev => {
    const proximo = new Set(prev);
    proximo.has(ri) ? proximo.delete(ri) : proximo.add(ri);
    return proximo;
  });

  const alternarSelTodos = () => setSelecionados(
    todosSelecionados ? new Set() : new Set(selecionaveis.map(i => i.riPo)),
  );

  const alternarSelPo = (itensPo: ItemDiligenciamento[]) => {
    const selecionaveisPo = itensPo.filter(i => !i.chegou);
    if (selecionaveisPo.length === 0) return;
    const todosMarcados = selecionaveisPo.every(i => selecionados.has(i.riPo));
    setSelecionados(prev => {
      const proximo = new Set(prev);
      if (todosMarcados) {
        selecionaveisPo.forEach(i => proximo.delete(i.riPo));
      } else {
        selecionaveisPo.forEach(i => proximo.add(i.riPo));
      }
      return proximo;
    });
  };

  const limparSelecao = () => {
    setSelecionados(new Set());
    setLoteCodigo('');
    setLoteTransp(''); setLoteFat(''); setLotePrev(''); setLoteObs('');
  };

  /**
   * Consolidação dos itens por Pedido de Compra (PO).
   * Todos os itens do mesmo pedido pertencem ao mesmo fornecedor.
   */
  const pedidosAgrupados = useMemo(() => {
    if (!agruparPorPo) return [];
    const mapa = new Map<string, {
      docCompra: string;
      reg?: EnrichedSAPRecord;
      fornecedorNome: string;
      fornecedorCode: string;
      dataPedido: string;
      contrato?: string;
      grupoComprador?: string;
      itens: ItemDiligenciamento[];
      valorTotal: number;
      rms: string[];
      temVencido: boolean;
      todosChegaram: boolean;
      selecionaveisCount: number;
      marcadosCount: number;
    }>();

    for (const item of itensVisiveis) {
      let grupo = mapa.get(item.docCompra);
      const reg = regPorRi.get(item.riPo);
      const contrato = reg ? numeroContratoPO(reg) : undefined;
      const rm = reg?.requisicao_de_compra;

      if (!grupo) {
        grupo = {
          docCompra: item.docCompra,
          reg,
          fornecedorNome: reg?.fornecedor_name || '—',
          fornecedorCode: reg?.fornecedor_code || '',
          dataPedido: reg?.data_pedido || '',
          contrato,
          grupoComprador: item.grupoComprador,
          itens: [],
          valorTotal: 0,
          rms: [],
          temVencido: false,
          todosChegaram: true,
          selecionaveisCount: 0,
          marcadosCount: 0,
        };
        mapa.set(item.docCompra, grupo);
      }

      grupo.itens.push(item);
      grupo.valorTotal += (item.valor || 0);

      if (rm && !grupo.rms.includes(rm)) {
        grupo.rms.push(rm);
      }

      if (!item.chegou) {
        grupo.todosChegaram = false;
        grupo.selecionaveisCount += 1;
        if (selecionados.has(item.riPo)) {
          grupo.marcadosCount += 1;
        }
        if (item.previsaoEfetiva && item.previsaoEfetiva < hojeISO) {
          grupo.temVencido = true;
        }
      }
    }

    return Array.from(mapa.values());
  }, [agruparPorPo, itensVisiveis, regPorRi, selecionados, hojeISO]);

  /* Ações ------------------------------------------------------------------- */

  const propagarPrevisaoParaRastreio = async (item: ItemDiligenciamento, novaTransportadora?: string, novaPrevisaoManual?: string): Promise<boolean> => {
    const transportadora = novaTransportadora ?? item.transportadora;
    // Prioridade: o que foi digitado agora → previsão manual salva → previsão do
    // CTe Bahia Sul (prv_chegada) → cálculo remessa + prazo abaixo.
    let efetiva: string | null = novaPrevisaoManual !== undefined
      ? (novaPrevisaoManual || null)
      : (item.previsaoManual || item.previsaoBahiaSul || null);

    if (!efetiva && item.dataRemessa) {
      const reg = regPorRi.get(item.riPo);
      const uf = cidadesPorCodigo.get(reg?.fornecedor_code || '')?.estado_uf || regiaoUfMap.get(item.ri) || '';
      const dias = resolverPrazoDias(uf, transportadora, prazos);
      if (dias !== null) efetiva = somarDiasCorridos(item.dataRemessa, dias);
    }
    if (!efetiva || !dataValida(efetiva)) return true;

    const { falhas } = await gravarPrevisaoNoRastreio([item.ri], efetiva);
    if (falhas.length > 0) {
      toast.error('A previsão foi salva aqui, mas não foi possível atualizar o Rastreio Compras (sem permissão de comprador?).');
      return false;
    }
    return true;
  };

  const gravarTransportadora = async (item: ItemDiligenciamento, novoNome: string, codigo: string | null) => {
    const docs = new Map([[item.riPo, item.docCompra]]);
    const usuario = { id: user.id, nome: user.name };
    try {
      if (ehSedexColeta(item.transportadora) && ehSedexColeta(novoNome)) {
        await salvarDiligenciamentoItens([item.riPo], docs, { transportadora: novoNome, codigo_rastreio: codigo }, usuario);
      } else {
        await trocarTransportadora([item.riPo], docs, novoNome, codigo, usuario);
        await propagarPrevisaoParaRastreio(item, novoNome, undefined);
      }
      await carregarDiligenciamento();
      return true;
    } catch (e) {
      console.error('Falha ao salvar transportadora:', e);
      toast.error('Não foi possível salvar a transportadora.');
      return false;
    }
  };

  const salvarTransportadora = (item: ItemDiligenciamento, nome: string) => {
    if (ehSedexColeta(nome)) {
      setEdicaoSedex({ item, nome, codigo: item.codigoRastreio });
    } else {
      void gravarTransportadora(item, nome, null);
    }
  };

  const salvarFaturamento = async (item: ItemDiligenciamento, data: string) => {
    try {
      await salvarDiligenciamentoItens(
        [item.riPo], new Map([[item.riPo, item.docCompra]]), { data_faturamento_transportadora: data || null },
        { id: user.id, nome: user.name },
      );
      await carregarDiligenciamento();
      toast.success('Data de faturamento salva.');
    } catch (e) {
      console.error('Falha ao salvar faturamento:', e);
      toast.error('Não foi possível salvar a data de faturamento.');
    }
  };

  const salvarPrevisaoManual = async (item: ItemDiligenciamento, data: string) => {
    try {
      await salvarDiligenciamentoItens(
        [item.riPo], new Map([[item.riPo, item.docCompra]]), { previsao_manual: data || null },
        { id: user.id, nome: user.name },
      );
      const refletiu = await propagarPrevisaoParaRastreio(item, undefined, data);
      await carregarDiligenciamento();
      toast.success(refletiu ? 'Previsão atualizada — já refletida no Rastreio Compras.' : 'Previsão salva.');
    } catch (e) {
      console.error('Falha ao salvar previsão manual:', e);
      toast.error('Não foi possível salvar a previsão.');
    }
  };

  const salvarObservacao = async (item: ItemDiligenciamento, novaObs: string) => {
    const reg = regPorRi.get(item.riPo);
    setObsLocal(prev => ({ ...prev, [item.ri]: novaObs }));
    if (reg) reg.obs_comprador = novaObs;
    item.observacao = novaObs;
    try {
      await localDb.updateBuyerFields(item.ri, novaObs, reg?.data_entrega_prevista || '');
      toast.success('Observação salva.');
    } catch (e) {
      console.error('Falha ao salvar observação:', e);
      toast.error('Não foi possível salvar a observação.');
    }
  };

  const alternarColetado = async (item: ItemDiligenciamento) => {
    if (salvandoColetaRiPo === item.riPo) return;
    const proximo = !item.coletado;
    setSalvandoColetaRiPo(item.riPo);
    try {
      await salvarDiligenciamentoItens(
        [item.riPo],
        new Map([[item.riPo, item.docCompra]]),
        proximo
          ? {
              coletado: true,
              coletado_em: new Date().toISOString(),
              coletado_por_id: user.id,
              coletado_por_nome: user.name,
            }
          : {
              coletado: false,
              coletado_em: null,
              coletado_por_id: null,
              coletado_por_nome: null,
            },
        { id: user.id, nome: user.name },
      );
      await carregarDiligenciamento();
      toast.success(proximo ? 'Item marcado como coletado.' : 'Marcação de coleta removida.');
    } catch (e) {
      console.error('Falha ao atualizar status de coleta:', e);
      toast.error('Não foi possível atualizar o status de coleta.');
    } finally {
      setSalvandoColetaRiPo(null);
    }
  };

  /**
   * Lista de coleta: o que a logística precisa para ir buscar o material no
   * fornecedor. Sai pelo Outlook (`mailto:`), com destinatário e assunto vindos
   * do painel Admin › E-mails (gatilho `coleta_jacobina`) — quem recebe muda
   * sem depender de deploy.
   */
  const enviarListaColeta = async () => {
    const selecionadosItens = selecionaveis.filter(i => selecionados.has(i.riPo));
    if (selecionadosItens.length === 0) return;

    if (ehSedexColeta(loteTransp)) {
      toast.error('Aplique a transportadora e o código aos itens selecionados antes de gerar a lista.');
      return;
    }
    setEnviandoColeta(true);
    try {
      const linhas: LinhaColeta[] = selecionadosItens.map(item => {
        const reg = regPorRi.get(item.riPo);
        const rm = reg?.requisicao_de_compra
          ? `${reg.requisicao_de_compra}${reg.item_reqc ? ` / ${reg.item_reqc}` : ''}`
          : '';
        const dadosForn = resolverDadosFornecedor({
          fornecedorNome: reg?.fornecedor_name || '',
          fornecedorCodigo: reg?.fornecedor_code || '',
          contatos,
          cidadesPorCodigo,
          cidadesLista: cidades,
        });

        return {
          transportadora: item.transportadora,
          codigoRastreio: item.codigoRastreio,
          dataColeta: item.previsaoEfetiva,
          fornecedor: reg?.fornecedor_name || '',
          fornecedorCodigo: reg?.fornecedor_code || '',
          nomeFantasia: dadosForn.nomeFantasia,
          razaoSocial: dadosForn.razaoSocial,
          endereco: dadosForn.endereco,
          telefone: dadosForn.telefone,
          rm,
          po: item.docCompra,
          codigoItem: item.material,
          material: item.descricao,
          quantidade: item.quantidade ?? null,
          unidade: item.unidade || null,
          valor: item.valor ?? null,
        };
      });

      // A transportadora só entra no assunto quando a lista inteira é de uma só
      // — misturar duas numa coleta é possível, e nesse caso o assunto omite.
      const chaves = new Set(selecionadosItens.map(i => normalizarChaveTransportadora(i.transportadora || '')));
      const transportadora = chaves.size === 1 ? (selecionadosItens[0].transportadora || '').trim() : '';

      const corpo = montarCorpoColeta({ linhas, transportadora, solicitante: user.name });
      const config = await obterConfigEmail(CHAVE_CONFIG_COLETA);
      const assunto = montarAssuntoColeta({
        assuntoBase: config?.assunto_padrao || ASSUNTO_COLETA_PADRAO,
        transportadora,
        quantidadeItens: linhas.length,
      });
      const destinatarios = config?.destinatarios || DESTINATARIO_COLETA_PADRAO;

      const mailto = montarMailtoComConfig({
        destinatarios, copia: config?.copia, copiaOculta: config?.copia_oculta, assunto, corpo,
      });

      if (cabeNoMailto(mailto)) {
        window.location.href = mailto;
      } else {
        const mailtoEmBranco = montarMailtoComConfig({
          destinatarios, copia: config?.copia, copiaOculta: config?.copia_oculta, assunto, corpo: '',
        });
        await navigator.clipboard.writeText(corpo).catch(() => null);
        window.location.href = mailtoEmBranco;
        setModalColeta({ corpo, mailtoEmBranco });
        toast.warning('Lista longa demais para o preenchimento automático: o conteúdo foi copiado — cole no Outlook com Ctrl+V.');
      }
    } catch (e) {
      if (e instanceof RastreioColetaPendente) {
        toast.error(e.message);
        return;
      }
      console.error('Falha ao montar a lista de coleta:', e);
      toast.error('Não foi possível montar o e-mail da lista de coleta.');
    } finally {
      setEnviandoColeta(false);
    }
  };

  /**
   * Aplica em lote os campos preenchidos na barra de ação a todos os itens
   * selecionados. Campos vazios não são tocados. Trocar a transportadora sem
   * informar previsão limpa a previsão manual (mesma regra da edição por
   * linha — ver `trocarTransportadora`), deixando o cálculo assumir.
   */
  const aplicarLote = async () => {
    const selecionadosItens = selecionaveis.filter(i => selecionados.has(i.riPo));
    const riPos = selecionadosItens.map(i => i.riPo);
    // A promessa de entrega é do ITEM da RM (mora na ME5A), então o Rastreio
    // recebe os `ri` — sem repetir o mesmo item quando dois POs dele entram no lote.
    const ris = Array.from(new Set(selecionadosItens.map(i => i.ri)));
    if (riPos.length === 0) return;

    const patch: PatchDiligenciamentoItem = {};
    if (loteTransp.trim()) {
      if (ehSedexColeta(loteTransp) && !loteCodigo.trim()) {
        toast.error('Informe o Código de Rastreio para aplicar SEDEX - COLETA.');
        return;
      }
      patch.transportadora = loteTransp.trim();
      patch.codigo_rastreio = ehSedexColeta(loteTransp) ? loteCodigo.trim() : null;
    }
    if (loteFat) patch.data_faturamento_transportadora = loteFat;
    if (lotePrev) patch.previsao_manual = lotePrev;
    if (patch.transportadora && !lotePrev) patch.previsao_manual = null;

    if (Object.keys(patch).length === 0 && !loteObs) {
      toast.error('Preencha transportadora, faturamento, previsão e/ou observação para aplicar.');
      return;
    }

    setAplicandoLote(true);
    try {
      if (Object.keys(patch).length > 0) {
        const docPorRi = new Map(riPos.map(riPo => [riPo, itensPorRi.get(riPo)?.docCompra || '']));
        await salvarDiligenciamentoItens(riPos, docPorRi, patch, { id: user.id, nome: user.name });

        if (lotePrev) {
          const { falhas } = await gravarPrevisaoNoRastreio(ris, lotePrev);
          if (falhas.length > 0) {
            toast.error(`Previsão salva, mas ${falhas.length} item(ns) não atualizaram o Rastreio Compras.`);
          }
        }
      }

      if (loteObs) {
        for (const it of selecionadosItens) {
          const reg = regPorRi.get(it.riPo);
          await localDb.updateBuyerFields(it.ri, loteObs, reg?.data_entrega_prevista || '');
          if (reg) reg.obs_comprador = loteObs;
          it.observacao = loteObs;
        }
        setObsLocal(prev => {
          const next = { ...prev };
          for (const it of selecionadosItens) next[it.ri] = loteObs;
          return next;
        });
      }

      toast.success(`${riPos.length} item(ns) atualizados.`);
      limparSelecao();
      await carregarDiligenciamento();
    } catch (e) {
      console.error('Falha ao aplicar edição em lote:', e);
      toast.error('Não foi possível aplicar a edição em lote.');
    } finally {
      setAplicandoLote(false);
    }
  };

  /* Desenho ------------------------------------------------------------------- */

  if (carregando) return <TableSkeleton columns={11} rows={6} />;

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          Previsão = remessa do pedido + prazo de trânsito por UF/transportadora. Editar aqui atualiza o Rastreio Compras.
        </p>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => handleAgruparPorPoChange(!agruparPorPo)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border rounded-xl text-xs font-bold transition-all h-9 cursor-pointer active:scale-95 ${
              agruparPorPo
                ? 'bg-blue-50 dark:bg-blue-950/40 text-[#0056c6] dark:text-blue-400 border-blue-200 dark:border-blue-900/60 shadow-xs'
                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
            }`}
            style={!agruparPorPo ? { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' } : undefined}
            title={agruparPorPo ? 'Voltar para a visualização por item' : 'Agrupar itens por Pedido de Compra (PO)'}
          >
            <Boxes className="h-4 w-4" />
            <span>{agruparPorPo ? 'Ver por Item' : 'Agrupar por PO'}</span>
          </button>
          <MultiSelectFilter
            label="Transportadora"
            icon={Truck}
            allLabel="Todas as transportadoras"
            options={opcoesFiltroTransp}
            selected={transpFilter}
            onChange={setTranspFilter}
            renderOption={o => (o === SEM_TRANSPORTADORA ? 'Sem transportadora' : o)}
            searchable={true}
            panelClassName="w-80"
            className="shrink-0 min-w-[200px]"
          />
          <DateRangeFilter
            label="Fat. Transportadora"
            icon={Calendar}
            allLabel="Todas as datas"
            value={fatTranspFilter}
            onChange={setFatTranspFilter}
            className="shrink-0 min-w-[170px]"
          />
          <div className="relative shrink-0">
            <label htmlFor={chegadaFilterId} className="sr-only">Chegada (Rastreio)</label>
            <PackageCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
            <select
              id={chegadaFilterId}
              value={chegadaFilter}
              onChange={e => setChegadaFilter(e.target.value as FiltroChegadaRastreio)}
              title="Chegada física registrada pelo almoxarifado no Rastreio Compras"
              className={`h-9 cursor-pointer appearance-none rounded-xl border pl-9 pr-8 text-xs font-bold ${
                chegadaFilter !== 'todas' ? 'bg-blue-50 dark:bg-blue-950/40 text-[#0056c6] dark:text-blue-400 border-blue-200 dark:border-blue-900/60' : ''
              }`}
              style={chegadaFilter === 'todas' ? { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' } : undefined}
            >
              <option value="todas">Chegada: todas</option>
              <option value="pendente">Pendentes de chegada ({qtdSemChegada})</option>
              <option value="chegou">Já chegaram, sem MIGO</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
          </div>
          <button
            type="button"
            onClick={() => setPrazosAberto(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
            style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' }}
          >
            <Settings2 className="h-3.5 w-3.5" /> Prazos de trânsito
          </button>
        </div>
      </div>

      {resumo.pendentes > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <ResumoStat
              rotulo="Pendentes"
              valor={String(resumo.pendentes)}
              ativo={filtroRapido === null}
              onClick={filtroRapido !== null ? () => setFiltroRapido(null) : undefined}
              title={filtroRapido ? 'Clique para exibir todos os itens pendentes' : 'Exibindo todos os itens pendentes'}
            />
            <ResumoStat
              rotulo="Vencidos"
              valor={String(resumo.vencidos)}
              cor={resumo.vencidos > 0 ? 'var(--status-critical)' : undefined}
              ativo={filtroRapido === 'vencidos'}
              onClick={resumo.vencidos > 0 ? () => setFiltroRapido(prev => prev === 'vencidos' ? null : 'vencidos') : undefined}
              title={resumo.vencidos > 0 ? (filtroRapido === 'vencidos' ? 'Clique para remover o filtro de vencidos' : 'Clique para filtrar apenas os itens vencidos') : 'Nenhum item vencido'}
            />
            <ResumoStat
              rotulo="Sem previsão"
              valor={String(resumo.semPrevisao)}
              cor={resumo.semPrevisao > 0 ? 'var(--status-warning)' : undefined}
              ativo={filtroRapido === 'sem_previsao'}
              onClick={resumo.semPrevisao > 0 ? () => setFiltroRapido(prev => prev === 'sem_previsao' ? null : 'sem_previsao') : undefined}
              title={resumo.semPrevisao > 0 ? (filtroRapido === 'sem_previsao' ? 'Clique para remover o filtro de sem previsão' : 'Clique para filtrar apenas os itens sem previsão') : 'Nenhum item sem previsão'}
            />
            <ResumoStat
              rotulo="Coletas da semana"
              valor={String(resumo.coletasSemana)}
              cor={resumo.coletasSemana > 0 ? 'var(--series-1)' : undefined}
              ativo={filtroRapido === 'coletas_semana'}
              onClick={resumo.coletasSemana > 0 ? () => setFiltroRapido(prev => prev === 'coletas_semana' ? null : 'coletas_semana') : undefined}
              title={
                resumo.coletasSemana > 0
                  ? (filtroRapido === 'coletas_semana'
                    ? 'Clique para remover o filtro de coletas da semana'
                    : `Clique para filtrar itens com Fat. Transportadora na semana corrente (${formatDateBR(semanaAtual.inicio)} a ${formatDateBR(semanaAtual.fim)})`)
                  : `Nenhum item com Fat. Transportadora na semana corrente (${formatDateBR(semanaAtual.inicio)} a ${formatDateBR(semanaAtual.fim)})`
              }
            />
            <ResumoStat rotulo="Valor em trânsito" valor={formatBRL(resumo.valorTransito)} />
          </div>

          {filtroRapido && (
            <div
              className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold animate-in fade-in"
              style={{
                background: filtroRapido === 'vencidos'
                  ? 'color-mix(in srgb, var(--status-critical) 12%, var(--surface-card))'
                  : filtroRapido === 'coletas_semana'
                  ? 'color-mix(in srgb, var(--series-1) 12%, var(--surface-card))'
                  : 'color-mix(in srgb, var(--status-warning) 12%, var(--surface-card))',
                border: `1px solid color-mix(in srgb, ${
                  filtroRapido === 'vencidos'
                    ? 'var(--status-critical)'
                    : filtroRapido === 'coletas_semana'
                    ? 'var(--series-1)'
                    : 'var(--status-warning)'
                } 30%, transparent)`,
                color: 'var(--ink-primary)',
              }}
            >
              <div className="flex items-center gap-2">
                {filtroRapido === 'coletas_semana' ? (
                  <Truck className="h-4 w-4 shrink-0" style={{ color: 'var(--series-1)' }} />
                ) : (
                  <AlertTriangle className={`h-4 w-4 shrink-0 ${filtroRapido === 'vencidos' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`} />
                )}
                <span>
                  Filtrando por{' '}
                  <strong>
                    {filtroRapido === 'vencidos'
                      ? 'itens com previsão vencida'
                      : filtroRapido === 'coletas_semana'
                      ? `coletas da semana (${formatDateBR(semanaAtual.inicio)} a ${formatDateBR(semanaAtual.fim)})`
                      : 'itens sem previsão de entrega'}
                  </strong>{' '}
                  ({itensVisiveis.length} {itensVisiveis.length === 1 ? 'item localizado' : 'itens localizados'})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFiltroRapido(null)}
                className="inline-flex items-center gap-1 text-xs font-bold underline hover:opacity-80 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" /> Limpar filtro
              </button>
            </div>
          )}
        </div>
      )}

      {selecionados.size > 0 && (
        <BarraLote
          quantidade={selecionados.size}
          opcoes={opcoesTransportadora}
          transp={loteTransp} setTransp={nome => { setLoteTransp(nome); if (!ehSedexColeta(nome)) setLoteCodigo(''); }}
          codigo={loteCodigo} setCodigo={setLoteCodigo}
          fat={loteFat} setFat={setLoteFat}
          prev={lotePrev} setPrev={setLotePrev}
          obs={loteObs} setObs={setLoteObs}
          aplicando={aplicandoLote}
          onAplicar={aplicarLote}
          onLimpar={limparSelecao}
          enviandoColeta={enviandoColeta}
          onEnviarColeta={enviarListaColeta}
        />
      )}

      {itensVisiveis.length === 0 ? (
        <TableEmpty icon={Truck} title="Nenhum item sem MIGO neste recorte" hint="Ajuste a busca ou os filtros acima." />
      ) : (
        <>
          {/* Desktop: tabela densa ou agrupada por PO ----------------------- */}
          <div className="hidden md:block">
            {agruparPorPo ? (
              <div className="space-y-3">
                {pedidosAgrupados.map(po => {
                  const colapsado = !!poColapsados[po.docCompra];
                  const todosMarcados = po.selecionaveisCount > 0 && po.marcadosCount === po.selecionaveisCount;
                  const algumMarcado = po.marcadosCount > 0 && !todosMarcados;

                  return (
                    <div
                      key={po.docCompra}
                      className="rounded-xl border transition-all overflow-hidden"
                      style={{
                        borderColor: po.temVencido
                          ? 'var(--status-critical)'
                          : todosMarcados
                          ? 'var(--brand)'
                          : 'var(--hairline)',
                        background: 'var(--surface-card)',
                      }}
                    >
                      {/* Cabecalho consolidado do PO */}
                      <div
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                        style={{
                          background: 'var(--surface-raised)',
                          borderBottom: colapsado ? 'none' : '1px solid var(--hairline)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar todos os itens do PO ${po.docCompra}`}
                            checked={todosMarcados}
                            ref={el => { if (el) el.indeterminate = algumMarcado; }}
                            disabled={po.selecionaveisCount === 0}
                            onChange={() => alternarSelPo(po.itens)}
                            className="h-4 w-4 cursor-pointer align-middle disabled:opacity-40"
                            style={{ accentColor: 'var(--brand)' }}
                          />
                          <button
                            type="button"
                            onClick={() => alternarColapsoPo(po.docCompra)}
                            className="p-1 -ml-1 rounded hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                            style={{ color: 'var(--ink-primary)' }}
                            title={colapsado ? 'Expandir itens do pedido' : 'Recolher itens do pedido'}
                            aria-label={colapsado ? `Expandir PO ${po.docCompra}` : `Recolher PO ${po.docCompra}`}
                          >
                            {colapsado ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </button>

                          <div className="inline-flex items-center gap-1 select-text">
                            <span className="font-mono text-sm font-bold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
                              PO {po.docCompra}
                            </span>
                            <BotaoCopiar texto={po.docCompra} rotulo="PO" size="xs" />
                          </div>

                          {po.contrato && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1 select-text"
                              style={{
                                color: 'var(--series-5)',
                                background: 'color-mix(in srgb, var(--series-5) 12%, var(--surface-card))',
                                border: '1px solid color-mix(in srgb, var(--series-5) 25%, transparent)',
                              }}
                              title={`Pedido vinculado ao Contrato ${po.contrato}`}
                            >
                              <span>Contrato {po.contrato}</span>
                              <BotaoCopiar texto={po.contrato} rotulo="Contrato" size="xs" />
                            </span>
                          )}

                          {po.grupoComprador && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-mono font-bold"
                              style={{
                                background: 'color-mix(in srgb, var(--brand) 10%, var(--surface-card))',
                                color: 'var(--ink-primary)',
                                border: '1px solid var(--hairline)',
                              }}
                              title={`Comprador: ${po.grupoComprador}`}
                            >
                              Comp. {po.grupoComprador}
                            </span>
                          )}

                          {po.rms.length > 0 && (
                            <div className="flex items-center gap-1 text-xs select-text" style={{ color: 'var(--ink-muted)' }}>
                              <span>RM</span>
                              {po.rms.map((rmNum, idx) => (
                                <span key={rmNum} className="inline-flex items-center gap-0.5 font-mono">
                                  <span>{rmNum}{idx < po.rms.length - 1 ? ',' : ''}</span>
                                  <BotaoCopiar texto={rmNum} rotulo="RM" size="xs" />
                                </span>
                              ))}
                            </div>
                          )}

                          {po.dataPedido && (
                            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                              · Pedido: {formatDateBR(po.dataPedido)}
                            </span>
                          )}
                        </div>

                        {/* Fornecedor consolidado */}
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-semibold truncate max-w-xs" style={{ color: 'var(--ink-primary)' }} title={po.fornecedorNome}>
                            {po.fornecedorNome}
                            {po.fornecedorCode && (
                              <span className="ml-1 text-[11px] font-normal" style={{ color: 'var(--ink-muted)' }}>
                                ({po.fornecedorCode})
                              </span>
                            )}
                          </span>
                        </div>

                        {/* Valor, itens e botao de cobranca */}
                        <div className="flex items-center gap-3">
                          <div className="text-right text-xs">
                            <span style={{ color: 'var(--ink-muted)' }}>
                              {po.itens.length} {po.itens.length === 1 ? 'item' : 'itens'} ·{' '}
                            </span>
                            <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>
                              {formatBRL(po.valorTotal)}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setCobrancaPo({
                              docCompra: po.docCompra,
                              fornecedorNome: po.fornecedorNome,
                              fornecedorCode: po.fornecedorCode,
                            })}
                            title={`Cobrar fornecedor sobre o PO ${po.docCompra}`}
                            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-bold cursor-pointer transition-all hover:opacity-90 active:scale-95"
                            style={{
                              borderColor: 'var(--brand)',
                              color: 'var(--brand)',
                              background: 'color-mix(in srgb, var(--brand) 8%, var(--surface-card))',
                            }}
                          >
                            <Mail className="h-3 w-3" />
                            Cobrar PO
                          </button>
                        </div>
                      </div>

                      {/* Tabela dos itens do PO (clean, sem redundancia de fornecedor/comprador/PO) */}
                      {!colapsado && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr style={{ background: 'var(--surface-card)', borderBottom: '1px solid var(--hairline)' }}>
                                <Th style={{ width: 40 }}>
                                  <span className="sr-only">Seleção</span>
                                </Th>
                                <Th label="Item / RM" />
                                <Th label="Código" />
                                <Th label="Descrição do Material" />
                                <Th label="Comprador" align="center" />
                                <Th label="Qtd / Un." align="center" />
                                <Th label="Valor" align="right" />
                                <Th label="Remessa & Previsão" />
                                <Th label="Fat. Transportadora" />
                                <Th label="Transportadora" />
                                <Th label="Observação" className="min-w-[160px]" />
                                <Th label="Chegada (Rastreio)" />
                                <Th label="Ações" />
                              </tr>
                            </thead>
                            <TableBody>
                              {po.itens.map(item => {
                                const vencido = !item.chegou && !!item.previsaoEfetiva && item.previsaoEfetiva < hojeISO;
                                const reg = regPorRi.get(item.riPo);
                                const marcado = selecionados.has(item.riPo);

                                return (
                                  <Tr key={item.riPo} accent={vencido ? 'var(--status-critical)' : (marcado ? 'var(--brand)' : undefined)}>
                                    <Td style={{ width: 40 }}>
                                      <input
                                        type="checkbox"
                                        aria-label={`Selecionar item ${item.material} do PO ${item.docCompra}`}
                                        checked={marcado}
                                        disabled={item.chegou}
                                        onChange={() => alternarSel(item.riPo)}
                                        className="h-3.5 w-3.5 cursor-pointer align-middle disabled:opacity-40"
                                        style={{ accentColor: 'var(--brand)' }}
                                      />
                                    </Td>
                                    <Td mono className="text-[11px] select-text" style={{ color: 'var(--ink-secondary)' }}>
                                      {reg?.requisicao_de_compra ? (
                                        <span className="inline-flex items-center gap-1">
                                          <span>RM {reg.requisicao_de_compra}</span>
                                          <BotaoCopiar texto={reg.requisicao_de_compra} rotulo="RM" size="xs" />
                                        </span>
                                      ) : '—'}
                                      {reg?.item_reqc && ` / it. ${reg.item_reqc}`}
                                    </Td>
                                    <Td mono className="font-semibold">{item.material}</Td>
                                    <Td className="max-w-md" truncate title={item.descricao}>
                                      {item.descricao}
                                    </Td>
                                    <Td align="center">
                                      {item.grupoComprador ? (
                                        <span
                                          className="inline-block rounded px-1.5 py-0.5 text-[11px] font-mono font-bold"
                                          style={{
                                            background: 'color-mix(in srgb, var(--brand) 10%, var(--surface-raised))',
                                            color: 'var(--ink-primary)',
                                            border: '1px solid var(--hairline)',
                                          }}
                                          title={`Grupo Comprador: ${item.grupoComprador}`}
                                        >
                                          {item.grupoComprador}
                                        </span>
                                      ) : (
                                        <span style={{ color: 'var(--ink-muted)' }}>—</span>
                                      )}
                                    </Td>
                                    <Td align="center" mono>
                                      {item.quantidade != null ? item.quantidade : '—'}{' '}
                                      <span className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>{item.unidade}</span>
                                    </Td>
                                    <Td numeric className="font-semibold">
                                      {formatBRL(item.valor)}
                                    </Td>
                                    <Td>
                                      <PrevisaoCelula item={item} vencido={vencido} onAbrirPrazos={() => setPrazosAberto(true)} onSalvar={salvarPrevisaoManual} />
                                    </Td>
                                    <Td>
                                      <CampoDataSalvar
                                        rotulo={`Faturamento da transportadora — PO ${item.docCompra} item ${item.material}`}
                                        valor={item.faturamentoTransportadora || ''}
                                        disabled={item.chegou}
                                        onSalvar={data => salvarFaturamento(item, data)}
                                      />
                                    </Td>
                                    <Td>
                                      <CampoTransportadora
                                        valor={item.transportadora}
                                        codigo={item.codigoRastreio}
                                        opcoes={opcoesTransportadora}
                                        desabilitado={item.chegou}
                                        onSalvar={nome => salvarTransportadora(item, nome)}
                                      />
                                    </Td>
                                    <Td className="min-w-[160px] max-w-xs">
                                      <CampoObservacao
                                        valor={obsLocal[item.ri] ?? item.observacao ?? reg?.obs_comprador ?? ''}
                                        desabilitado={item.chegou}
                                        onSalvar={texto => salvarObservacao(item, texto)}
                                      />
                                    </Td>
                                    <Td>
                                      <EstadoChegada item={item} />
                                    </Td>
                                    <Td>
                                      <BotaoColetado
                                        item={item}
                                        salvando={salvandoColetaRiPo === item.riPo}
                                        onAlternar={() => alternarColetado(item)}
                                      />
                                    </Td>
                                  </Tr>
                                );
                              })}
                            </TableBody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <TableShell maxHeight="72vh">
                <table className="w-full text-left text-xs border-collapse">
                  <TableHeadRow>
                    <Th stickyLeft>
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os itens pendentes"
                        checked={todosSelecionados}
                        ref={el => { if (el) el.indeterminate = !todosSelecionados && selecionados.size > 0; }}
                        onChange={alternarSelTodos}
                        className="h-3.5 w-3.5 cursor-pointer align-middle"
                        style={{ accentColor: 'var(--brand)' }}
                      />
                    </Th>
                    <Th label="PO" />
                    <Th label="Código" />
                    <Th label="Material" />
                    <Th label="Fornecedor" />
                    <Th label="Comprador" align="center" />
                    <Th label="Pedido / Valor" />
                    <Th label="Remessa & Previsão" />
                    <Th label="Fat. Transportadora" />
                    <Th label="Transportadora" />
                    <Th label="Observação" className="min-w-[160px]" />
                    <Th label="Chegada (Rastreio)" />
                    <Th label="Ações" />
                  </TableHeadRow>
                  <TableBody>
                    {itensVisiveis.map(item => {
                      const vencido = !item.chegou && !!item.previsaoEfetiva && item.previsaoEfetiva < hojeISO;
                      const reg = regPorRi.get(item.riPo);
                      const marcado = selecionados.has(item.riPo);

                      return (
                        <Tr key={item.riPo} accent={vencido ? 'var(--status-critical)' : (marcado ? 'var(--brand)' : undefined)}>
                          <Td stickyLeft>
                            <input
                              type="checkbox"
                              aria-label={`Selecionar PO ${item.docCompra}`}
                              checked={marcado}
                              disabled={item.chegou}
                              onChange={() => alternarSel(item.riPo)}
                              className="h-3.5 w-3.5 cursor-pointer align-middle disabled:opacity-40"
                              style={{ accentColor: 'var(--brand)' }}
                            />
                          </Td>
                          <Td strong mono className="text-sm select-text">
                            <div className="flex items-center gap-1">
                              <span>{item.docCompra}</span>
                              <BotaoCopiar texto={item.docCompra} rotulo="PO" size="xs" />
                            </div>
                            {reg?.requisicao_de_compra && (
                              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-normal" style={{ color: 'var(--ink-muted)' }}>
                                <span>RM {reg.requisicao_de_compra}</span>
                                <BotaoCopiar texto={reg.requisicao_de_compra} rotulo="RM" size="xs" />
                                {reg?.item_reqc && <span>· item {reg.item_reqc}</span>}
                              </div>
                            )}
                            {/* PO nascido de contrato guarda-chuva: a cobrança
                                muda de interlocutor (gestor do contrato, não
                                cotação), então o número aparece junto do PO. */}
                            {reg && numeroContratoPO(reg) && (
                              <span
                                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold"
                                style={{ color: 'var(--series-5)' }}
                                title={`Pedido colocado por referência ao contrato ${numeroContratoPO(reg)}`}
                              >
                                <span>Contrato {numeroContratoPO(reg)}</span>
                                <BotaoCopiar texto={numeroContratoPO(reg)!} rotulo="Contrato" size="xs" />
                              </span>
                            )}
                          </Td>
                          <Td mono>{item.material}</Td>
                          <Td truncate title={item.descricao}>{item.descricao}</Td>
                          <Td truncate title={reg?.fornecedor_name}>
                            {reg?.fornecedor_name || '—'}
                            {reg?.fornecedor_code && (
                              <span className="ml-1 text-[10px]" style={{ color: 'var(--ink-muted)' }}>({reg.fornecedor_code})</span>
                            )}
                          </Td>
                          <Td align="center">
                            {item.grupoComprador ? (
                              <span
                                className="inline-block rounded px-1.5 py-0.5 text-[11px] font-mono font-bold"
                                style={{
                                  background: 'color-mix(in srgb, var(--brand) 10%, var(--surface-raised))',
                                  color: 'var(--ink-primary)',
                                  border: '1px solid var(--hairline)',
                                }}
                                title={`Grupo Comprador: ${item.grupoComprador}`}
                              >
                                {item.grupoComprador}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--ink-muted)' }}>—</span>
                            )}
                          </Td>
                          <Td numeric>
                            {reg?.data_pedido ? formatDateBR(reg.data_pedido) : '—'}
                            <span className="mt-0.5 block font-bold" style={{ color: 'var(--ink-primary)' }}>{formatBRL(item.valor)}</span>
                          </Td>
                          <Td>
                            <PrevisaoCelula item={item} vencido={vencido} onAbrirPrazos={() => setPrazosAberto(true)} onSalvar={salvarPrevisaoManual} />
                          </Td>
                          <Td>
                            <CampoDataSalvar
                              rotulo={`Faturamento da transportadora — PO ${item.docCompra}`}
                              valor={item.faturamentoTransportadora || ''}
                              disabled={item.chegou}
                              onSalvar={data => salvarFaturamento(item, data)}
                            />
                          </Td>
                          <Td>
                            <CampoTransportadora
                              valor={item.transportadora}
                              codigo={item.codigoRastreio}
                              opcoes={opcoesTransportadora}
                              desabilitado={item.chegou}
                              onSalvar={nome => salvarTransportadora(item, nome)}
                            />
                          </Td>
                          <Td className="min-w-[160px] max-w-xs">
                            <CampoObservacao
                              valor={obsLocal[item.ri] ?? item.observacao ?? reg?.obs_comprador ?? ''}
                              desabilitado={item.chegou}
                              onSalvar={texto => salvarObservacao(item, texto)}
                            />
                          </Td>
                          <Td>
                            <EstadoChegada item={item} />
                          </Td>
                          <Td>
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setCobrancaPo({
                                  docCompra: item.docCompra,
                                  fornecedorNome: reg?.fornecedor_name || '',
                                  fornecedorCode: reg?.fornecedor_code || '',
                                })}
                                title={`Cobrar fornecedor sobre o PO ${item.docCompra}`}
                                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-bold cursor-pointer transition-all hover:opacity-90 active:scale-95"
                                style={{
                                  borderColor: 'var(--brand)',
                                  color: 'var(--brand)',
                                  background: 'color-mix(in srgb, var(--brand) 8%, var(--surface-card))',
                                }}
                              >
                                <Mail className="h-3 w-3" />
                                Cobrar
                              </button>
                              <BotaoColetado
                                item={item}
                                salvando={salvandoColetaRiPo === item.riPo}
                                onAlternar={() => alternarColetado(item)}
                              />
                            </div>
                          </Td>
                        </Tr>
                      );
                    })}
                  </TableBody>
                </table>
              </TableShell>
            )}
          </div>

          {/* Mobile: cartões --------------------------------------------------- */}
          <div className="space-y-2.5 md:hidden">
            {selecionaveis.length > 0 && (
              <button
                type="button"
                onClick={alternarSelTodos}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer"
                style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' }}
              >
                <input
                  type="checkbox" readOnly checked={todosSelecionados}
                  className="h-3.5 w-3.5 align-middle" style={{ accentColor: 'var(--brand)' }}
                />
                {todosSelecionados ? 'Desmarcar todos' : `Selecionar todos (${selecionaveis.length})`}
              </button>
            )}
            {agruparPorPo ? (
              <div className="space-y-3">
                {pedidosAgrupados.map(po => {
                  const colapsado = !!poColapsados[po.docCompra];
                  const todosMarcados = po.selecionaveisCount > 0 && po.marcadosCount === po.selecionaveisCount;
                  const algumMarcado = po.marcadosCount > 0 && !todosMarcados;

                  return (
                    <div
                      key={po.docCompra}
                      className="rounded-xl border overflow-hidden"
                      style={{
                        borderColor: po.temVencido
                          ? 'var(--status-critical)'
                          : todosMarcados
                          ? 'var(--brand)'
                          : 'var(--hairline)',
                        background: 'var(--surface-card)',
                      }}
                    >
                      {/* Cabecalho mobile do PO */}
                      <div className="p-3" style={{ background: 'var(--surface-raised)' }}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              aria-label={`Selecionar itens do PO ${po.docCompra}`}
                              checked={todosMarcados}
                              ref={el => { if (el) el.indeterminate = algumMarcado; }}
                              disabled={po.selecionaveisCount === 0}
                              onChange={() => alternarSelPo(po.itens)}
                              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer disabled:opacity-40"
                              style={{ accentColor: 'var(--brand)' }}
                            />
                            <div>
                              <div className="flex items-baseline gap-1.5 flex-wrap select-text">
                                <span className="font-mono text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
                                  PO {po.docCompra}
                                </span>
                                <BotaoCopiar texto={po.docCompra} rotulo="PO" size="xs" />
                                {po.grupoComprador && (
                                  <span
                                    className="rounded px-1 text-[10px] font-mono font-bold"
                                    style={{
                                      background: 'color-mix(in srgb, var(--brand) 10%, var(--surface-card))',
                                      color: 'var(--ink-primary)',
                                      border: '1px solid var(--hairline)',
                                    }}
                                  >
                                    Comp. {po.grupoComprador}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-semibold mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                                {po.fornecedorNome}
                              </div>
                              {po.rms.length > 0 && (
                                <div className="text-[11px] flex items-center gap-1 select-text" style={{ color: 'var(--ink-muted)' }}>
                                  <span>RM</span>
                                  {po.rms.map((rmNum, idx) => (
                                    <span key={rmNum} className="inline-flex items-center gap-0.5 font-mono">
                                      <span>{rmNum}{idx < po.rms.length - 1 ? ',' : ''}</span>
                                      <BotaoCopiar texto={rmNum} rotulo="RM" size="xs" />
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setCobrancaPo({
                                docCompra: po.docCompra,
                                fornecedorNome: po.fornecedorNome,
                                fornecedorCode: po.fornecedorCode,
                              })}
                              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold cursor-pointer"
                              style={{
                                borderColor: 'var(--brand)',
                                color: 'var(--brand)',
                                background: 'color-mix(in srgb, var(--brand) 8%, var(--surface-card))',
                              }}
                            >
                              <Mail className="h-3 w-3" /> Cobrar
                            </button>
                            <span className="text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>
                              {formatBRL(po.valorTotal)}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => alternarColapsoPo(po.docCompra)}
                          className="mt-2.5 w-full flex items-center justify-center gap-1 rounded-lg border py-1 text-xs font-semibold cursor-pointer"
                          style={{
                            borderColor: 'var(--hairline)',
                            background: 'var(--surface-card)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          {colapsado ? (
                            <>
                              <ChevronRight className="h-3.5 w-3.5" /> Ver {po.itens.length} item(ns)
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" /> Ocultar itens
                            </>
                          )}
                        </button>
                      </div>

                      {/* Itens do PO mobile */}
                      {!colapsado && (
                        <div className="divide-y p-2 space-y-2" style={{ borderColor: 'var(--hairline)' }}>
                          {po.itens.map(item => (
                            <ItemCard
                              key={item.riPo}
                              item={item}
                              reg={regPorRi.get(item.riPo)}
                              marcado={selecionados.has(item.riPo)}
                              onAlternarSel={() => alternarSel(item.riPo)}
                              vencido={!item.chegou && !!item.previsaoEfetiva && item.previsaoEfetiva < hojeISO}
                              opcoesTransportadora={opcoesTransportadora}
                              onAbrirPrazos={() => setPrazosAberto(true)}
                              onSalvarPrevisao={salvarPrevisaoManual}
                              onSalvarFaturamento={salvarFaturamento}
                              onSalvarTransportadora={salvarTransportadora}
                              valorObservacao={obsLocal[item.ri] ?? item.observacao ?? regPorRi.get(item.riPo)?.obs_comprador ?? ''}
                              onSalvarObservacao={salvarObservacao}
                              onCobrar={(doc, nome, code) => setCobrancaPo({ docCompra: doc, fornecedorNome: nome, fornecedorCode: code })}
                              salvandoColeta={salvandoColetaRiPo === item.riPo}
                              onAlternarColetado={() => alternarColetado(item)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              itensVisiveis.map(item => (
                <ItemCard
                  key={item.riPo}
                  item={item}
                  reg={regPorRi.get(item.riPo)}
                  marcado={selecionados.has(item.riPo)}
                  onAlternarSel={() => alternarSel(item.riPo)}
                  vencido={!item.chegou && !!item.previsaoEfetiva && item.previsaoEfetiva < hojeISO}
                  opcoesTransportadora={opcoesTransportadora}
                  onAbrirPrazos={() => setPrazosAberto(true)}
                  onSalvarPrevisao={salvarPrevisaoManual}
                  onSalvarFaturamento={salvarFaturamento}
                  onSalvarTransportadora={salvarTransportadora}
                  valorObservacao={obsLocal[item.ri] ?? item.observacao ?? regPorRi.get(item.riPo)?.obs_comprador ?? ''}
                  onSalvarObservacao={salvarObservacao}
                  onCobrar={(doc, nome, code) => setCobrancaPo({ docCompra: doc, fornecedorNome: nome, fornecedorCode: code })}
                  salvandoColeta={salvandoColetaRiPo === item.riPo}
                  onAlternarColetado={() => alternarColetado(item)}
                />
              ))
            )}
          </div>
        </>
      )}

      {prazosAberto && (
        <PrazosModal
          prazos={prazos}
          onClose={() => setPrazosAberto(false)}
          onSalvar={async (uf, transp, dias) => { await salvarPrazoTransporte(uf, transp, dias); await carregarDiligenciamento(); }}
          onExcluir={async id => { await excluirPrazoTransporte(id); await carregarDiligenciamento(); }}
        />
      )}

      {cobrancaPo && (
        <CobrancaPoModal
          docCompra={cobrancaPo.docCompra}
          fornecedorNome={cobrancaPo.fornecedorNome}
          fornecedorCode={cobrancaPo.fornecedorCode}
          itensPo={itens.filter(i => i.docCompra === cobrancaPo.docCompra)}
          registrosPo={registros.filter(r => r.documento_compra === cobrancaPo.docCompra)}
          contatos={contatos}
          user={user}
          onClose={() => setCobrancaPo(null)}
        />
      )}

      {edicaoSedex && (
        <Modal ariaLabel="Rastreio SEDEX - COLETA" layout="dialog" maxWidth="max-w-md"
          onClose={() => { if (!salvandoSedex) setEdicaoSedex(null); }}>
          <ModalHeader>SEDEX - COLETA</ModalHeader>
          <form onSubmit={async e => {
            e.preventDefault();
            if (salvandoSedex || !edicaoSedex.codigo.trim()) return;
            setSalvandoSedex(true);
            try {
              if (await gravarTransportadora(edicaoSedex.item, edicaoSedex.nome, edicaoSedex.codigo.trim())) setEdicaoSedex(null);
            } finally {
              setSalvandoSedex(false);
            }
          }}>
            <ModalBody>
              <p className="mb-3 text-sm">PO {edicaoSedex.item.docCompra} · {edicaoSedex.item.descricao}</p>
              <label className="flex flex-col gap-1 text-sm font-semibold">Código de Rastreio (obrigatório)
                <input autoFocus required disabled={salvandoSedex} value={edicaoSedex.codigo}
                  onChange={e => setEdicaoSedex({ ...edicaoSedex, codigo: e.target.value })}
                  className="rounded border px-3 py-2" style={campo} />
              </label>
            </ModalBody>
            <ModalFooter>
              <button type="button" disabled={salvandoSedex} onClick={() => setEdicaoSedex(null)}>Cancelar</button>
              <button type="submit" disabled={salvandoSedex || !edicaoSedex.codigo.trim()}
                className="rounded px-4 py-2 text-white disabled:opacity-50" style={{ background: 'var(--brand)' }}>
                {salvandoSedex ? 'Salvando…' : 'Salvar'}
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {modalColeta && (
        <ModalColetaTexto
          corpo={modalColeta.corpo}
          mailtoEmBranco={modalColeta.mailtoEmBranco}
          onClose={() => setModalColeta(null)}
        />
      )}
    </div>
  );
}

/* Peças ------------------------------------------------------------------- */

/** Número/valor único da faixa de resumo acima da tabela — suporta clique para filtrar. */
function ResumoStat({
  rotulo,
  valor,
  cor,
  ativo,
  onClick,
  title,
}: {
  rotulo: string;
  valor: string;
  cor?: string;
  ativo?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  const clicavel = !!onClick;
  return (
    <button
      type="button"
      disabled={!clicavel}
      onClick={onClick}
      title={title}
      className={`rounded-lg border px-3 py-2 text-left transition-all ${
        clicavel ? 'cursor-pointer active:scale-95' : 'cursor-default'
      } ${
        ativo
          ? 'ring-2 shadow-xs'
          : clicavel
          ? 'hover:border-slate-400 dark:hover:border-slate-600 hover:shadow-xs'
          : ''
      }`}
      style={{
        borderColor: ativo ? (cor || 'var(--brand)') : 'var(--hairline)',
        background: ativo
          ? (cor ? `color-mix(in srgb, ${cor} 10%, var(--surface-raised))` : 'color-mix(in srgb, var(--brand) 10%, var(--surface-raised))')
          : 'var(--surface-raised)',
        outline: 'none',
      }}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
          {rotulo}
        </span>
        {ativo && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
            style={{
              background: cor ? `color-mix(in srgb, ${cor} 20%, transparent)` : 'color-mix(in srgb, var(--brand) 20%, transparent)',
              color: cor || 'var(--brand)',
            }}
          >
            Filtrando
          </span>
        )}
      </div>
      <span className="mt-0.5 block text-lg font-black tabular" style={{ color: cor || 'var(--ink-primary)' }}>
        {valor}
      </span>
    </button>
  );
}

/** Barra de ação em lote — aparece quando há itens selecionados. */
function BarraLote({
  quantidade, opcoes, transp, setTransp, codigo, setCodigo, fat, setFat, prev, setPrev, obs, setObs, aplicando, onAplicar, onLimpar,
  enviandoColeta, onEnviarColeta,
}: {
  quantidade: number;
  opcoes: string[];
  transp: string; setTransp: (v: string) => void;
  codigo: string; setCodigo: (v: string) => void;
  fat: string; setFat: (v: string) => void;
  prev: string; setPrev: (v: string) => void;
  obs: string; setObs: (v: string) => void;
  aplicando: boolean;
  onAplicar: () => void;
  onLimpar: () => void;
  enviandoColeta: boolean;
  onEnviarColeta: () => void;
}) {
  const listId = useId();
  return (
    <div
      className="sticky top-0 z-10 rounded-xl border p-3 shadow-sm"
      style={{ borderColor: 'var(--brand)', background: 'var(--surface-raised)' }}
    >
      <div className="flex flex-wrap items-end gap-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>
          <Layers className="h-3.5 w-3.5" style={{ color: 'var(--brand)' }} />
          {quantidade} selecionado{quantidade > 1 ? 's' : ''}
        </span>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Transportadora</span>
          <input
            list={listId}
            value={transp}
            onChange={e => setTransp(e.target.value)}
            placeholder="Não alterar"
            className="h-8 w-44 rounded border px-2 text-xs"
            style={campo}
          />
          <datalist id={listId}>{opcoes.map(o => <option key={o} value={o} />)}</datalist>
        </label>
        {ehSedexColeta(transp) && (
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Código de Rastreio (obrigatório)
            <input required value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Código dos itens selecionados"
              className="h-8 rounded border px-2 text-xs" style={campo} />
          </label>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Fat. transp.</span>
          <input type="date" value={fat} onChange={e => setFat(e.target.value)} className="h-8 rounded border px-2 text-xs" style={campo} />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Previsão</span>
          <input type="date" value={prev} onChange={e => setPrev(e.target.value)} className="h-8 rounded border px-2 text-xs" style={campo} />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Observação</span>
          <input
            type="text"
            value={obs}
            onChange={e => setObs(e.target.value)}
            placeholder="Não alterar"
            className="h-8 w-44 rounded border px-2 text-xs"
            style={campo}
          />
        </label>

        <button
          type="button"
          onClick={onAplicar}
          disabled={aplicando}
          className="h-8 rounded-lg px-3.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
          style={{ background: 'var(--brand)' }}
        >
          {aplicando ? 'Aplicando…' : `Aplicar a ${quantidade}`}
        </button>
        <button
          type="button"
          onClick={onEnviarColeta}
          disabled={enviandoColeta || aplicando}
          title="Abre o Outlook com a lista dos itens marcados para a logística coletar"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-bold cursor-pointer disabled:opacity-50"
          style={{ borderColor: 'var(--brand)', color: 'var(--brand)', background: 'var(--surface-card)' }}
        >
          <Mail className="h-3.5 w-3.5" />
          {enviandoColeta ? 'Montando…' : 'Lista de coleta'}
        </button>

        <button
          type="button"
          onClick={onLimpar}
          className="h-8 rounded-lg px-3 text-xs font-bold cursor-pointer"
          style={{ color: 'var(--ink-muted)' }}
        >
          Limpar
        </button>
      </div>
      {transp && !prev && (
        <p className="mt-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          Trocar só a transportadora limpa a previsão manual dos itens — o cálculo (remessa + prazo) volta a valer.
        </p>
      )}
    </div>
  );
}

/** Bloco "Remessa / Previsão" reutilizado pela tabela e pelo cartão. */
function PrevisaoCelula({
  item, vencido, onAbrirPrazos, onSalvar,
}: {
  item: ItemDiligenciamento;
  vencido: boolean;
  onAbrirPrazos: () => void;
  onSalvar: (item: ItemDiligenciamento, data: string) => void;
}) {
  return (
    <>
      <span className="block" style={{ color: 'var(--ink-muted)' }}>
        Remessa: {item.dataRemessa ? formatDateBR(item.dataRemessa) : '—'}
      </span>
      {item.previsaoEfetiva ? (
        <span
          className="mt-0.5 inline-flex items-center gap-1 font-bold"
          style={{ color: vencido ? 'var(--status-critical)' : 'var(--brand-strong)' }}
          title={
            item.previsaoManual ? 'Previsão editada manualmente'
            : item.origemBahiaSul ? `Prev. chegada do CTe Bahia Sul${item.ctosBahiaSul?.length ? ` (${item.ctosBahiaSul.join(', ')})` : ''}`
            : 'Previsão calculada (remessa + prazo)'
          }
        >
          Prev.: {formatDateBR(item.previsaoEfetiva)}
          {item.origemBahiaSul && !item.previsaoManual && (
            <Truck className="h-3 w-3" style={{ color: 'var(--brand)' }} />
          )}
          {vencido && <AlertTriangle className="h-3 w-3" />}
        </span>
      ) : item.motivoSemPrevisao === 'sem_remessa' ? (
        <span className="mt-0.5 flex items-center gap-1 font-semibold" style={{ color: 'var(--status-warning)' }}>
          <AlertTriangle className="h-3 w-3" /> Sem remessa
        </span>
      ) : (
        <button
          type="button"
          onClick={onAbrirPrazos}
          className="mt-0.5 flex items-center gap-1 font-semibold underline decoration-dotted underline-offset-2 cursor-pointer"
          style={{ color: 'var(--status-warning)' }}
          title="Nenhum prazo de trânsito cadastrado para esta UF — clique para cadastrar"
        >
          <AlertTriangle className="h-3 w-3" /> Sem prazo p/ UF
        </button>
      )}
      <CampoDataSalvar
        className="mt-1"
        rotulo={`Previsão de chegada — PO ${item.docCompra}`}
        valor={item.previsaoEfetiva || ''}
        disabled={item.chegou}
        destaque={Boolean(item.previsaoManual)}
        onSalvar={data => onSalvar(item, data)}
      />
    </>
  );
}

/**
 * Data com botão de salvar: o ✓ aparece quando a data difere da gravada.
 * Enter salva, Esc desfaz. Antes salvava no blur — quem trocava a data e
 * clicava fora da linha (ou rolava a tabela) às vezes não via gravar.
 */
function CampoDataSalvar({
  valor, rotulo, disabled, destaque, className, onSalvar,
}: {
  valor: string;
  rotulo: string;
  disabled?: boolean;
  destaque?: boolean;
  className?: string;
  onSalvar: (data: string) => void | Promise<void>;
}) {
  const [data, setData] = useState(valor);
  const [salvando, setSalvando] = useState(false);
  // Gravou (ou recarregou a lista): o campo acompanha o valor novo.
  useEffect(() => { setData(valor); }, [valor]);

  const mudou = data !== valor;
  const salvar = async () => {
    if (!mudou || salvando) return;
    setSalvando(true);
    try {
      await onSalvar(data);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className={`flex items-center gap-1 ${className ?? ''}`}>
      <input
        type="date"
        aria-label={rotulo}
        value={data}
        disabled={disabled || salvando}
        onChange={e => setData(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); void salvar(); }
          if (e.key === 'Escape') { e.preventDefault(); setData(valor); }
        }}
        className="min-w-0 flex-1 rounded border px-1.5 py-1 text-[11px]"
        style={{ ...campo, borderColor: mudou ? 'var(--status-warning)' : destaque ? 'var(--brand)' : campo.borderColor }}
      />
      {mudou && !disabled && (
        <>
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={salvando}
            title="Salvar data"
            aria-label={`Salvar — ${rotulo}`}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-white disabled:opacity-60"
            style={{ background: 'var(--brand)' }}
          >
            {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          </button>
          {!salvando && (
            <button
              type="button"
              onClick={() => setData(valor)}
              title="Desfazer"
              aria-label={`Desfazer — ${rotulo}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border"
              style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Selo de chegada (Rastreio) — tabela e cartão. */
function EstadoChegada({ item }: { item: ItemDiligenciamento }) {
  if (item.chegou) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
        style={{ background: 'color-mix(in srgb, var(--status-good) 15%, transparent)', color: 'var(--status-good)' }}
      >
        <PackageCheck className="h-3 w-3" /> {formatDateBR(item.dataChegada)}
      </span>
    );
  }
  return <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>Pendente</span>;
}

/** Botao para sinalizar (ou desfazer) que o item ja foi coletado pela transportadora. */
function BotaoColetado({
  item,
  salvando,
  onAlternar,
}: {
  item: ItemDiligenciamento;
  salvando: boolean;
  onAlternar: () => void;
}) {
  const desabilitado = salvando || item.chegou;
  const detalhesColeta = item.coletado
    ? [
        item.coletadoPorNome ? `por ${item.coletadoPorNome}` : '',
        item.coletadoEm ? `em ${formatDateBR(item.coletadoEm.slice(0, 10))}` : '',
      ].filter(Boolean).join(' ')
    : '';

  const titulo = item.chegou
    ? (item.coletado ? `Coletado ${detalhesColeta}`.trim() : 'Item já chegou no almoxarifado')
    : item.coletado
      ? `Coletado${detalhesColeta ? ` ${detalhesColeta}` : ''} — clique para desmarcar`
      : 'Informar que o item já foi coletado';

  return (
    <button
      type="button"
      disabled={desabilitado}
      onClick={onAlternar}
      title={titulo}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-bold transition-all active:scale-95 disabled:opacity-50 ${
        desabilitado ? 'cursor-not-allowed' : 'cursor-pointer hover:opacity-90'
      }`}
      style={
        item.coletado
          ? {
              borderColor: 'var(--status-good)',
              color: 'var(--status-good)',
              background: 'color-mix(in srgb, var(--status-good) 12%, var(--surface-card))',
            }
          : {
              borderColor: 'var(--hairline-strong)',
              color: 'var(--ink-secondary)',
              background: 'var(--surface-card)',
            }
      }
    >
      {salvando ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : item.coletado ? (
        <Check className="h-3 w-3" />
      ) : (
        <Truck className="h-3 w-3" />
      )}
      {item.coletado ? 'Coletado' : 'Foi coletado'}
    </button>
  );
}

/** Cartão de um item — versão mobile da linha da tabela. */
function ItemCard({
  item, reg, marcado, onAlternarSel, vencido, opcoesTransportadora,
  onAbrirPrazos, onSalvarPrevisao, onSalvarFaturamento, onSalvarTransportadora,
  valorObservacao, onSalvarObservacao,
  onCobrar,
  salvandoColeta,
  onAlternarColetado,
}: {
  item: ItemDiligenciamento;
  reg?: EnrichedSAPRecord;
  marcado: boolean;
  onAlternarSel: () => void;
  vencido: boolean;
  opcoesTransportadora: string[];
  onAbrirPrazos: () => void;
  onSalvarPrevisao: (item: ItemDiligenciamento, data: string) => void;
  onSalvarFaturamento: (item: ItemDiligenciamento, data: string) => void;
  onSalvarTransportadora: (item: ItemDiligenciamento, nome: string) => void;
  valorObservacao: string;
  onSalvarObservacao: (item: ItemDiligenciamento, texto: string) => void;
  onCobrar: (docCompra: string, fornecedorNome: string, fornecedorCode: string) => void;
  salvandoColeta: boolean;
  onAlternarColetado: () => void;
}) {
  return (
    <div
      className="rounded-xl border p-3"
      style={{
        borderColor: vencido ? 'var(--status-critical)' : (marcado ? 'var(--brand)' : 'var(--hairline)'),
        background: 'var(--surface-card)',
      }}
    >
      <div className="flex items-start gap-2.5">
        <input
          type="checkbox"
          aria-label={`Selecionar PO ${item.docCompra}`}
          checked={marcado}
          disabled={item.chegou}
          onChange={onAlternarSel}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer disabled:opacity-40"
          style={{ accentColor: 'var(--brand)' }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-1 select-text">
              <span className="font-mono text-base font-bold" style={{ color: 'var(--ink-primary)' }}>{item.docCompra}</span>
              <BotaoCopiar texto={item.docCompra} rotulo="PO" size="xs" />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => onCobrar(item.docCompra, reg?.fornecedor_name || '', reg?.fornecedor_code || '')}
                title={`Cobrar fornecedor sobre o PO ${item.docCompra}`}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold cursor-pointer transition-all active:scale-95"
                style={{
                  borderColor: 'var(--brand)',
                  color: 'var(--brand)',
                  background: 'color-mix(in srgb, var(--brand) 8%, var(--surface-card))',
                }}
              >
                <Mail className="h-3 w-3" /> Cobrar
              </button>
              <BotaoColetado item={item} salvando={salvandoColeta} onAlternar={onAlternarColetado} />
              <EstadoChegada item={item} />
            </div>
          </div>
          <div className="flex items-center gap-1 text-xs select-text" style={{ color: 'var(--ink-muted)' }}>
            {reg?.requisicao_de_compra && (
              <span className="inline-flex items-center gap-0.5 font-mono">
                <span>RM {reg.requisicao_de_compra}</span>
                <BotaoCopiar texto={reg.requisicao_de_compra} rotulo="RM" size="xs" />
                {reg?.item_reqc && <span>· it. {reg.item_reqc}</span>}
              </span>
            )}
            {item.grupoComprador && <span>· Comp. {item.grupoComprador}</span>}
          </div>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        <div className="col-span-2">
          <span className="font-mono font-bold" style={{ color: 'var(--ink-primary)' }}>{item.material}</span>
          <span className="ml-1.5" style={{ color: 'var(--ink-secondary)' }}>{item.descricao}</span>
        </div>
        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Fornecedor</span>
          <span style={{ color: 'var(--ink-secondary)' }}>
            {reg?.fornecedor_name || '—'}
            {item.grupoComprador && (
              <span
                className="ml-1.5 inline-block rounded px-1 text-[10px] font-mono font-bold"
                style={{
                  background: 'color-mix(in srgb, var(--brand) 10%, var(--surface-raised))',
                  color: 'var(--ink-primary)',
                  border: '1px solid var(--hairline)',
                }}
              >
                Comp. {item.grupoComprador}
              </span>
            )}
          </span>
        </div>
        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Pedido / Valor</span>
          <span style={{ color: 'var(--ink-secondary)' }}>
            {reg?.data_pedido ? formatDateBR(reg.data_pedido) : '—'} · <strong style={{ color: 'var(--ink-primary)' }}>{formatBRL(item.valor)}</strong>
          </span>
        </div>
      </div>

      <div className="mt-2.5 space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--hairline)' }}>
        <div>
          <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Remessa &amp; Previsão</span>
          <PrevisaoCelula item={item} vencido={vencido} onAbrirPrazos={onAbrirPrazos} onSalvar={onSalvarPrevisao} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Fat. transportadora</span>
            <CampoDataSalvar
              rotulo={`Faturamento da transportadora — PO ${item.docCompra}`}
              valor={item.faturamentoTransportadora || ''}
              disabled={item.chegou}
              onSalvar={data => onSalvarFaturamento(item, data)}
            />
          </label>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Transportadora</span>
            <CampoTransportadora
              valor={item.transportadora}
              codigo={item.codigoRastreio}
              opcoes={opcoesTransportadora}
              desabilitado={item.chegou}
              onSalvar={nome => onSalvarTransportadora(item, nome)}
            />
          </div>
        </div>
        <div>
          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Observação</span>
            <CampoObservacao
              valor={valorObservacao}
              desabilitado={item.chegou}
              onSalvar={texto => onSalvarObservacao(item, texto)}
            />
          </label>
        </div>
      </div>
    </div>
  );
}

/**
 * Campo de transportadora: texto livre com sugestão do cadastro mestre e das
 * já digitadas (`<datalist>` nativo) e salvamento ao sair do campo, só quando
 * o valor de fato mudou.
 */
function CampoTransportadora({
  valor, codigo, opcoes, desabilitado, onSalvar,
}: { valor: string; codigo: string; opcoes: string[]; desabilitado: boolean; onSalvar: (nome: string) => void }) {
  const [rascunho, setRascunho] = useState(valor);
  const listId = useId();

  useEffect(() => setRascunho(valor), [valor]);

  return (
    <>
      <input
        type="text"
        list={listId}
        aria-label="Transportadora"
        value={rascunho}
        disabled={desabilitado}
        placeholder="Digite ou escolha…"
        onChange={e => {
          const nome = e.target.value;
          if (ehSedexColeta(nome) && !ehSedexColeta(valor)) {
            setRascunho(valor);
            onSalvar(nome.trim());
          } else {
            setRascunho(nome);
          }
        }}
        onBlur={() => {
          if (normalizarChaveTransportadora(rascunho) !== normalizarChaveTransportadora(valor)) onSalvar(rascunho.trim());
        }}
        className="w-full rounded border px-1.5 py-1 text-[11px]"
        style={campo}
      />
      <datalist id={listId}>
        {opcoes.map(o => <option key={o} value={o} />)}
      </datalist>
      {ehSedexColeta(valor) && (
        <button type="button" disabled={desabilitado} onClick={() => onSalvar(valor)}
          className="mt-1 block text-left text-xs underline" style={{ color: 'var(--brand)' }}>
          {codigo ? `Código de Rastreio: ${codigo}` : 'Informar Código de Rastreio (obrigatório)'}
        </button>
      )}
    </>
  );
}

/**
 * Campo de observação: texto livre salvo ao sair do campo (onBlur) ou pressionar Enter (sem Shift).
 * Suporta múltiplas linhas e quebra automática de texto para exibir o conteúdo por completo.
 */
function CampoObservacao({
  valor, desabilitado, onSalvar,
}: { valor: string; desabilitado?: boolean; onSalvar: (texto: string) => void }) {
  const [rascunho, setRascunho] = useState(valor);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setRascunho(valor), [valor]);

  const ajustarAltura = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const novaAltura = Math.min(140, Math.max(30, el.scrollHeight));
    el.style.height = `${novaAltura}px`;
  };

  useEffect(() => {
    ajustarAltura();
    window.addEventListener('resize', ajustarAltura);
    return () => window.removeEventListener('resize', ajustarAltura);
  }, [rascunho]);

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      aria-label="Observação"
      value={rascunho}
      disabled={desabilitado}
      placeholder="Observação…"
      title={rascunho || 'Observação'}
      onChange={e => {
        setRascunho(e.target.value);
        ajustarAltura();
      }}
      onBlur={() => {
        if (rascunho.trim() !== (valor || '').trim()) onSalvar(rascunho.trim());
      }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className="w-full min-w-[140px] max-w-sm rounded border px-2 py-1 text-[11px] leading-snug break-words whitespace-pre-wrap resize-y transition-[border-color,box-shadow] focus:ring-1 focus:ring-blue-500 disabled:opacity-70 disabled:cursor-not-allowed"
      style={{
        ...campo,
        wordBreak: 'break-word',
        overflowWrap: 'break-word',
      }}
    />
  );
}

function PrazosModal({
  prazos, onClose, onSalvar, onExcluir,
}: {
  prazos: PrazoTransporte[];
  onClose: () => void;
  onSalvar: (uf: string, transportadora: string, dias: number) => Promise<void>;
  onExcluir: (id: string) => Promise<void>;
}) {
  const toast = useToast();
  const [uf, setUf] = useState('');
  const [transportadora, setTransportadora] = useState('');
  const [dias, setDias] = useState('');
  const [salvando, setSalvando] = useState(false);

  const linhas = [...prazos].sort((a, b) => (a.uf + a.transportadora).localeCompare(b.uf + b.transportadora));

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const diasNum = Number(dias);
    if (uf && !/^[A-Za-z]{2}$/.test(uf)) {
      toast.error('UF deve ter 2 letras, ou fique em branco para o padrão global.');
      return;
    }
    if (!Number.isFinite(diasNum) || diasNum < 0) {
      toast.error('Informe um número de dias válido.');
      return;
    }
    setSalvando(true);
    try {
      await onSalvar(uf.trim(), transportadora.trim(), diasNum);
      setUf(''); setTransportadora(''); setDias('');
      toast.success('Prazo salvo.');
    } catch (err) {
      console.error('Falha ao salvar prazo de trânsito:', err);
      toast.error('Não foi possível salvar. Verifique se essa combinação de UF/transportadora já existe.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal onClose={onClose} maxWidth="max-w-lg" ariaLabel="Prazos de trânsito">
      <ModalHeader onClose={onClose}>
        <h3 className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>Prazos de trânsito</h3>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
          Dias corridos somados à remessa, por UF de origem e transportadora.
        </p>
      </ModalHeader>
      <ModalBody className="space-y-4">
        <form onSubmit={salvar} className="grid grid-cols-3 gap-2 rounded-lg border p-3" style={{ borderColor: 'var(--hairline)' }}>
          <div>
            <label className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>UF</label>
            <input
              value={uf} onChange={e => setUf(e.target.value.toUpperCase())} maxLength={2}
              placeholder="Global" className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={campo}
            />
          </div>
          <div>
            <label className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>Transportadora</label>
            <input
              value={transportadora} onChange={e => setTransportadora(e.target.value)}
              placeholder="Padrão da UF" className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={campo}
            />
          </div>
          <div>
            <label className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>Dias corridos</label>
            <input
              type="number" min={0} value={dias} onChange={e => setDias(e.target.value)}
              className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={campo}
            />
          </div>
          <button
            type="submit" disabled={salvando}
            className="col-span-3 mt-1 rounded-lg px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--brand)' }}
          >
            {salvando ? 'Salvando…' : 'Adicionar / atualizar'}
          </button>
        </form>

        <ul className="space-y-1.5">
          {linhas.length === 0 && (
            <p className="text-xs italic" style={{ color: 'var(--ink-muted)' }}>Nenhum prazo cadastrado ainda.</p>
          )}
          {linhas.map(p => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--hairline)' }}
            >
              <span>
                <strong>{p.uf || 'Qualquer UF'}</strong>
                {' · '}
                {p.transportadora || 'padrão da UF'}
                {' — '}
                <strong>{p.dias_corridos}</strong> dia(s)
              </span>
              <button
                type="button"
                onClick={() => onExcluir(p.id)}
                aria-label="Excluir prazo"
                className="cursor-pointer rounded p-1 hover:opacity-70"
                style={{ color: 'var(--status-critical)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </ModalBody>
      <ModalFooter>
        <button
          type="button" onClick={onClose}
          className="rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer"
          style={{ color: 'var(--ink-muted)' }}
        >
          Fechar
        </button>
      </ModalFooter>
    </Modal>
  );
}

/**
 * Janela suspensa para exibir e copiar o texto da lista de coleta quando o
 * conteúdo é longo demais para caber na URL do mailto:.
 */
function ModalColetaTexto({
  corpo, mailtoEmBranco, onClose,
}: {
  corpo: string;
  mailtoEmBranco: string;
  onClose: () => void;
}) {
  const [copiado, setCopiado] = useState(false);
  const toast = useToast();

  const handleCopiar = async () => {
    try {
      await navigator.clipboard.writeText(corpo);
      setCopiado(true);
      toast.success('Texto da lista de coleta copiado para a área de transferência!');
      setTimeout(() => setCopiado(false), 3000);
    } catch {
      toast.error('Não foi possível copiar automaticamente. Selecione o texto e use Ctrl+C.');
    }
  };

  return (
    <Modal onClose={onClose} maxWidth="max-w-3xl" ariaLabel="Lista de Coleta para E-mail">
      <ModalHeader onClose={onClose}>
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          <span className="font-bold text-slate-800 dark:text-slate-100">
            Lista de Coleta — Texto do E-mail
          </span>
        </div>
      </ModalHeader>
      <ModalBody>
        <div className="space-y-3.5">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">
                  Lista longa demais para o preenchimento automático pelo navegador
                </p>
                <p className="text-[11px] leading-relaxed opacity-95">
                  O Outlook foi aberto com o assunto e os destinatários. O conteúdo completo abaixo foi copiado para a sua área de transferência — basta clicar no corpo da mensagem no Outlook e colar com <kbd className="rounded border border-amber-300 bg-amber-100 px-1 py-0.5 font-mono text-[10px] font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-900/60 dark:text-amber-100">Ctrl+V</kbd>.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Texto formatado para envio:
              </span>
              <button
                type="button"
                onClick={handleCopiar}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white transition-colors cursor-pointer"
                style={{ background: copiado ? 'var(--status-good)' : 'var(--brand)' }}
              >
                {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiado ? 'Copiado!' : 'Copiar texto'}
              </button>
            </div>
            <textarea
              readOnly
              rows={14}
              value={corpo}
              onClick={(e) => (e.target as HTMLTextAreaElement).select()}
              className="w-full rounded-lg border p-3 font-mono text-xs leading-relaxed focus:outline-none"
              style={{
                borderColor: 'var(--hairline)',
                background: 'var(--surface-raised)',
                color: 'var(--ink-primary)',
              }}
            />
          </div>
        </div>
      </ModalBody>
      <ModalFooter>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <a
            href={mailtoEmBranco}
            className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
            style={{ color: 'var(--brand)' }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir janela do Outlook novamente
          </a>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopiar}
              className="rounded-lg border px-3.5 py-1.5 text-xs font-bold cursor-pointer"
              style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
            >
              Copiar texto
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              style={{ background: 'var(--brand)' }}
            >
              Fechar
            </button>
          </div>
        </div>
      </ModalFooter>
    </Modal>
  );
}
