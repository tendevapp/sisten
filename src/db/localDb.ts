/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { 
  Profile, Sector, Material, Request, RequestItem, RequestComment, 
  RequestStatusHistory, RequestAttachment, Notification, SAPRequisicao,
  SAPPedido, SAPObsHistory, SAPImportLog, UserBuyerGroup, RequestStatus, Role, RequestType,
  ActivityLog, EnrichedSAPRecord, ItemStatus, PedidoForn, ContatoFornecedor, CidadeForn, HistoricoPedidoView,

  RastreioMensagem, RastreioPrioridade, AlmoxarifadoChegada, EstoqueItem, EstoqueAnalise, GrupoMercadoria, ContratoME3N,
  ContratoDetalhes, ContratoTipo, ContratoAnexo, AuditoriaCompra, AuditoriaHistoricoMaterial, FeedbackReport, FeedbackLogEntry,
  MB51MovEstoque, MB51ImportMode, MB51Classificado, EstoqueCamadaFifo, EstoqueGiro, EstoqueReposicao,
  BahiaSulEntrega
} from '../types';
import { priorityMeta } from '../lib/rastreio';
import {
  calcularEstagioCompraPorSap, normalizarRm, proximoStatusAutomaticoCompra, comentarioStatusAutomaticoCompra,
  ESTAGIOS_AUTOMATICOS_COMPRA,
} from '../lib/statusAutomaticoCompra';
import { CompradorInfo } from '../lib/demandas';
import { limparCacheBusca, sanitizeTechnicalText } from '../lib/materiais';
import { canAccessPage } from '../lib/pages';
import { NOME_SETOR_JURIDICO } from '../lib/juridico';
import { erroTrocaSenhaSemResposta, interpretarErroTrocaSenha, type ResultadoTrocaSenha } from '../lib/trocaSenha';
import { isSuprimentosSector } from '../lib/supPendenciasProcessamento';
import { formatDateTimeBR } from '../lib/format';
import { INITIAL_SECTORS } from '../data/sectors';
import { generateMaterials, getAutoCategory } from '../data/materials';
import { generateSAPSeedData } from '../data/sapData';
import { supabase } from './supabaseClient';
import { emailDeLogin, ehEmailInterno, usuarioLoginValido } from '../lib/loginSemEmail';
import { FBL1N_COLUMNS, mapFbl1nRow } from '../lib/fbl1n';
import { MB51_COLUMNS, mapMb51Row, parseMb51Number, periodoMb51, separarNovasMb51 } from '../lib/mb51';
import { enviarEmLotesParalelos } from '../lib/lotesParalelos';
import { ZL0170_COLUMNS, mapZl0170Row } from '../lib/zl0170Miro';
import { ZF0076_COLUMNS, mapZf0076Row } from '../lib/zf0076NfPo';
import { ZL0136_COLUMNS, mapZl0136Row } from '../lib/zl0136Nf';
import { parseBahiaSulRows, resumirBahiaSulPorPo, normalizePoNumber } from '../lib/bahiasul';
import { PreparedAttachment } from '../lib/imageCompression';
import { gerarUUID, novoItemId } from '../lib/ids';
import { emailDominioPermitido, MSG_DOMINIO_NAO_PERMITIDO } from '../lib/authDomains';
import { descreverAlteracoesCompra, resumoAlteracoes } from '../lib/solicitacoesDiff';
import { reabrirSolicitacaoPorRequestId } from '../lib/almoxarifadoRmApi';
import { entries as idbEntries, set as idbSet, del as idbDel } from 'idb-keyval';
import { dataHojeLocal } from '../lib/dataLocal';
import { buscarPorChave, buscarPorGrupo } from '../lib/paginacaoChave';
import { buscarTudo } from '../lib/buscarTudo';
import { TABELA_DA_TAREFA_PEQUENA, deveBaixarTabelaPequena } from '../lib/sincronizacaoPequenas';
import { maisRecente, mesclarNotificacoes, precisaLeituraCompleta } from '../lib/notificacoesDelta';
import { liberadoEm, type AdiamentoDownload } from '../lib/espalhamentoDownload';
import { maiorIdMb51, mesclarMb51, planoMb51, type MetaMb51 } from '../lib/mb51Incremental';
import { precisaBaixar } from '../lib/releituraForcada';
import {
  STATUS_DERIVADOS_DO_ATRASO, alertaAtrasoComprador, diasUteisEntre, faixaAtrasoComprador, statusPorAtraso,
} from '../lib/diasUteis';

/** Bucket privado dos anexos de solicitação. Leitura só por URL assinada. */
const ATTACHMENTS_BUCKET = 'request-attachments';

/** Bucket privado dos prints anexados a reportes de bug. Leitura só por URL assinada. */
const FEEDBACK_BUCKET = 'feedback-screenshots';

/** Validade da URL assinada de um anexo: 1 hora. */
const SIGNED_URL_TTL_SEGUNDOS = 3600;

/**
 * Pedidos de 2026 da view `vw_sap_pedidos_enriquecidos`, numa ordem única.
 * A ordem era só por `ri`, que se repete: um item de RM com dois pedidos tem
 * duas linhas. Com OFFSET, a linha da divisa entre páginas podia vir duas
 * vezes ou nenhuma. `(ri, doc_compra, itm_liberacao)` é a chave única da
 * ZL0132 (índice `pedidosforn_ri_doc_item_unique`).
 */
const filtroPedidosEnriquecidos = (q: any) => q
  .gte('data_rc', '2026-01-01')
  .order('ri', { ascending: true })
  .order('doc_compra', { ascending: true })
  .order('itm_liberacao', { ascending: true });


class LocalDatabase {
  // Espelho em memória de tudo que está no IndexedDB. Toda leitura (getStorageItem)
  // e escrita (setStorageItem) passa por aqui, mantendo a API síncrona usada em toda
  // a aplicação mesmo com uma persistência assíncrona por trás.
  private cache = new Map<string, any>();
  private pageCache = new Map<string, any>();
  private listeners = new Set<() => void>();
  // Ouvintes de "dados reimportados por outro usuário": disparados quando um sync
  // automático (polling/foco) detecta que o carimbo remoto de um dataset pesado
  // subiu acima do que este navegador tem em cache. A UI usa isso para oferecer
  // um recarregamento (ver DataUpdateModal). Separado de `listeners` porque estes
  // últimos rodam a cada sync e só querem redesenhar telas de leitura.
  private dataUpdateListeners = new Set<(datasets: string[]) => void>();
  // Maior versão já anunciada por dataset nesta sessão — evita reabrir o modal a
  // cada polling de 5 min enquanto o dataset não estiver em cache local (bases
  // sob demanda, cujo meta só é atualizado quando a tela correspondente é aberta).
  private announcedDataVersions = new Map<string, number>();
  // Bases com versão nova esperando a vez deste aparelho (ver espalhamentoDownload.ts).
  private adiamentosDownload = new Map<string, AdiamentoDownload>();
  private timerAdiamento: { alvo: number; id: ReturnType<typeof setTimeout> } | null = null;
  // A primeira sincronização da sessão só estabelece a linha de base: qualquer
  // defasagem aí é "dados que mudaram desde a última visita", não "mudaram
  // enquanto eu estava com a tela aberta". O modal de recarregamento só interessa
  // no segundo caso, então só passa a disparar a partir do 2º sync.
  private hasSyncedThisSession = false;
  // URLs assinadas de anexo, por caminho no bucket. Só em memória: uma URL
  // assinada expira, então persisti-la no IndexedDB só geraria link quebrado.
  private signedUrlCache = new Map<string, { url: string; expiresAt: number }>();
  private readonly migratedFlagKey = '__sisten_idb_migrated__';
  private syncPromise: Promise<void> | null = null;

  // TTL mínimo entre syncs não-forçados: sem isso, boot + polling de 5 min +
  // focus/visibilitychange + troca de rota podiam disparar vários syncs
  // completos por minuto (cada um com ~14 requests). Ver plano de egress, P1.
  private lastSyncAt = 0;
  private readonly syncTTLMs = 60_000;
  // Tabelas pequenas sem gate de versão (setores, perfis, solicitações...) só
  // são rebaixadas a cada 15 min. O poll de 5 min e o retorno à aba passam a
  // custar 1 request (os marcadores de versão) quando nada pesado mudou — em
  // 28/10/2026 a sincronização geral sozinha fazia ~40 mil requests/dia.
  private lastPequenasAt = 0;
  private readonly pequenasTTLMs = 15 * 60_000;
  // Notificações: Header e Início pedem juntos; uma busca serve aos dois.
  private notificacoesEmCurso: Promise<void> | null = null;
  private notificacoesAt = 0;
  /** Última leitura completa das notificações e de quem (ver lib/notificacoesDelta.ts). */
  private notificacoesCompletaEm: number | null = null;
  private notificacoesUsuario: string | null = null;
  private notificacoesDesde: string | null = null;

  // Resolvida assim que o cache em memória estiver populado (a partir do IndexedDB,
  // com migração de dados legados do localStorage se necessário). App.tsx aguarda
  // apenas isto — não a sincronização com o Supabase — antes de renderizar.
  public readonly ready: Promise<void>;

  private sectorsKey = 'sisten_sectors';
  private profilesKey = 'sisten_profiles';
  private materialsKey = 'sisten_materials';
  private requestsKey = 'sisten_requests';
  private requestItemsKey = 'sisten_request_items';
  private attachmentsKey = 'sisten_attachments';
  private commentsKey = 'sisten_comments';
  private historyKey = 'sisten_history';
  private notificationsKey = 'sisten_notifications';
  private requisicoesKey = 'sisten_requisicoes';
  private pedidosKey = 'sisten_pedidos';
  private obsHistoryKey = 'sisten_obs_history';
  // Até onde o histórico de observações já foi baixado (ver syncObsHistory).
  private obsHistoryMarcaKey = 'sisten_obs_history_marca';
  private importLogsKey = 'sisten_import_logs';
  private buyerGroupsKey = 'sisten_buyer_groups';
  private compradoresKey = 'sisten_compradores';
  private prioridadesKey = 'sisten_rastreio_prioridades';
  private chegadasAlmoxarifadoKey = 'sisten_almoxarifado_chegadas';
  private logsKey = 'sisten_activity_logs';
  private favoritesKey = 'sisten_favorites';
  private sequencesKey = 'sisten_sequences';
  private pedidosFornKey = 'sisten_pedidos_forn';
  private contatosKey = 'sisten_contatos';
  private cidadeFornKey = 'sisten_cidadeforn';
  private gruposMercadoriaKey = 'sisten_grupos_mercadoria';
  private estoqueKey = 'sisten_estoque';
  private estoqueAnaliseKey = 'sisten_estoque_analise';
  private contratosKey = 'sisten_contratos';
  private contratosDetalhesKey = 'sisten_contratos_detalhes';
  private contratoAnexosKey = 'sisten_contrato_anexos';
  private tabelaFreteKey = 'sisten_tabela_frete';
  private mb51Key = 'sisten_mb51';
  private mb51MetaKey = 'sisten_mb51_meta';
  private camadasFifoKey = 'sisten_camadas_fifo';
  private giroEstoqueKey = 'sisten_giro_estoque';
  private reposicaoKey = 'sisten_reposicao';

  // Cache versionado: prefixo das chaves que guardam o "carimbo" local de cada
  // dataset pesado (versão + data da última importação + data do último download).
  private datasetMetaPrefix = 'sisten_dsmeta_';

  // Mapa dataset lógico -> chave de armazenamento local, usado pelo gate de versão.
  // É um método (não campo) para não referenciar as chaves antes de sua
  // inicialização na ordem de declaração dos campos da classe.
  //
  // ATENÇÃO: estes rótulos ('requisicoes', 'pedidos', 'pedidosforn') são
  // anteriores à reestruturação de nomenclatura do banco e NÃO são nomes de
  // tabela — as fontes hoje são `vw_sap_requisicoes_enriquecidas`,
  // `vw_sap_pedidos_enriquecidos` e `sap_zl0132_po`. Renomeá-los aqui não é
  // cosmético: a RPC `bump_dataset_version` grava esta mesma string no
  // servidor, então trocar um rótulo sem migrar as linhas de versão faria todo
  // cliente ver um dataset desconhecido e rebaixar as bases inteiras de novo.
  private storageKeyFor(dataset: string): string {
    const map: Record<string, string> = {
      materials: this.materialsKey,
      requisicoes: this.requisicoesKey,
      pedidos: this.pedidosKey,
      historico_pedidos: this.historicoPedidosKey,
      pedidosforn: this.pedidosFornKey,
      contatos: this.contatosKey,
      cidadeforn: this.cidadeFornKey,
      tabela_frete: this.tabelaFreteKey,
    };
    return map[dataset];
  }

  private historicoPedidosKey = 'sisten_historico_pedidos';
  // Auditoria de preços (vw_auditoria_compras): as compras de 2026 com a
  // referência histórica corrigida pelo IPCA ao lado. ~750 linhas. Não entra na
  // sincronização periódica — a aba busca sob demanda, como Estoque, porque só
  // uma tela consome e o dado só muda quando entra importação nova de pedidos.
  private auditoriaComprasKey = 'sisten_auditoria_compras';
  // Cache separado: histórico de fornecedores restrito aos materiais com
  // requisição "Sem PO" em aberto (view vw_historico_fornecedores_sem_po).
  // Usado pela tela "Central de Compras" para sugerir fornecedores sem
  // precisar baixar o histórico completo de compras nem cortar por data.
  private historicoSemPOKey = 'sisten_historico_sem_po';

  // Current logged in user profile (saved in session/localStorage)
  private currentUserKey = 'sisten_current_user';

  constructor() {
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    if (typeof indexedDB !== 'undefined') {
      try {
        const allEntries = await idbEntries<string, any>();
        allEntries.forEach(([key, value]) => this.cache.set(String(key), value));
      } catch (err) {
        console.warn('Não foi possível carregar o cache do IndexedDB. Iniciando com armazenamento vazio.', err);
      }
    }

    await this.migrateFromLocalStorageIfNeeded();
    this.initialize();
  }

  // Migração única de dados de versões anteriores do app, que guardavam tudo em
  // localStorage (síncrono, cota de poucos MB). Copia cada chave para o cache/IndexedDB
  // e limpa o localStorage para liberar a cota do navegador.
  private async migrateFromLocalStorageIfNeeded(): Promise<void> {
    if (typeof localStorage === 'undefined' || this.cache.has(this.migratedFlagKey)) return;

    const legacyKeys = Object.keys(localStorage).filter(k => k !== 'theme');
    for (const key of legacyKeys) {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null) continue;
        this.cache.set(key, parsed);
        await idbSet(key, parsed);
      } catch {
        // Valor legado não era JSON válido; ignora.
      }
    }
    legacyKeys.forEach(k => localStorage.removeItem(k));

    this.cache.set(this.migratedFlagKey, true);
    await idbSet(this.migratedFlagKey, true);
  }

  // Permite que a UI seja avisada quando dados novos chegarem em segundo plano
  // (ex.: ao final da sincronização com o Supabase), sem precisar bloquear o render inicial.
  public subscribe(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  private notifyListeners(): void {
    this.listeners.forEach(cb => cb());
  }

  // Avisa a UI quando um sync automático descobre que um administrador reimportou
  // uma base SAP desde o último download deste navegador. Recebe a lista de
  // datasets afetados. Nunca dispara no clique manual de "Atualizar" (o usuário
  // já sabe que pediu dados novos).
  public subscribeDataUpdate(callback: (datasets: string[]) => void): () => void {
    this.dataUpdateListeners.add(callback);
    return () => this.dataUpdateListeners.delete(callback);
  }

  private notifyDataUpdate(datasets: string[]): void {
    this.dataUpdateListeners.forEach(cb => cb(datasets));
  }

  // Cada tabela é sincronizada de forma independente e em paralelo (Promise.allSettled):
  // uma falha isolada (ex.: uma view indisponível) não deve mais abortar a sincronização
  // das demais tabelas, e o tempo total passa a ser o da tabela mais lenta, não a soma de todas.
  /**
   * @param force Ignora o gate de versão e rebaixa as bases pesadas mesmo que o
   * carimbo local esteja igual ao remoto. Usado pelos botões "Atualizar" das
   * telas: sem isso o clique não trazia nada quando a versão não havia mudado —
   * e o usuário não tinha como escapar de um cache local corrompido ou de um
   * dado corrigido no banco sem passar por uma reimportação.
   * @param datasets Quando informado junto de `force`, restringe o bypass do
   * gate de versão a esses datasets (os demais continuam respeitando o
   * carimbo normalmente). Usado pelos botões "Atualizar" de telas que só
   * precisam de uma base específica — sem isso, um clique forçava o
   * re-download de TODAS as bases pesadas (ex.: `cidadeforn`, 26 MB) mesmo
   * quando só uma mudou.
   */
  public async syncFromSupabase(force = false, datasets?: string[]): Promise<void> {
    if (!supabase) {
      console.warn('Sincronização com o Supabase ignorada: cliente não inicializado.');
      return;
    }

    const currentUser = this.getCurrentUser();
    if (!currentUser) {
      console.log('Sincronização com o Supabase ignorada: nenhum usuário autenticado.');
      return;
    }

    // TTL mínimo entre syncs não-forçados: absorve o polling + focus/visibility
    // + troca de rota disparando em sequência rápida (ver plano de egress, P1).
    if (!force && Date.now() - this.lastSyncAt < this.syncTTLMs) {
      return;
    }

    if (this.syncPromise) {
      // Num sync forçado, espera o que está em andamento (pode ser um sync
      // gated, que não baixaria nada) e só então roda o download completo.
      if (!force) return this.syncPromise;
      await this.syncPromise.catch(() => {});
    }

    this.syncPromise = (async () => {
      this.lastSyncAt = Date.now();
      try {

        // Carimbos de versão (1 request leve). As bases pesadas abaixo só são
        // rebaixadas quando a versão muda; as tabelas pequenas/interativas
        // (requests, notifications, etc.) continuam sincronizando normalmente.
        const markers = await this.fetchRemoteMarkers();

        // Datasets que um administrador reimportou desde o último download deste
        // navegador: o carimbo remoto está acima do que temos em cache. Só em
        // sync automático — num sync forçado o próprio usuário pediu os dados
        // novos e não precisa de aviso. A notificação sai depois que as tarefas
        // abaixo atualizam o cache local (ver notifyDataUpdate no fim do try).
        // O aviso só sai depois das tarefas: base ainda esperando a vez deste
        // aparelho (download espalhado) não é anunciada antes de chegar.
        const candidatosAviso: Array<[string, number]> = [];
        if (!force && markers && this.hasSyncedThisSession) {
          markers.forEach((marker, dataset) => {
            const meta = this.getDatasetMeta(dataset);
            // Sem meta: este navegador nunca baixou o dataset (nada em cache para
            // ficar velho). Sem cache real: idem — needsSync já vai baixá-lo.
            if (!meta || !this.cache.has(this.storageKeyFor(dataset))) return;
            const alreadyAnnounced = this.announcedDataVersions.get(dataset) ?? 0;
            if (marker.version > meta.version && marker.version > alreadyAnnounced) {
              candidatosAviso.push([dataset, marker.version]);
            }
          });
        }

        // Envelopa uma tarefa de sync pesada num gate de versão: se o cache local
        // já estiver na versão corrente, não baixa nada. Com `datasets` informado,
        // o force só se aplica aos datasets listados.
        const gated = (dataset: string, task: () => Promise<void>): (() => Promise<void>) => async () => {
          const storageKey = this.storageKeyFor(dataset);
          const forceThis = force && (!datasets || datasets.includes(dataset));
          if (!forceThis && !this.needsSync(dataset, storageKey, markers)) {
            return;
          }
          if (!forceThis && this.downloadAdiado(dataset, storageKey, markers)) {
            return;
          }
          await task();
          this.commitDatasetMeta(dataset, markers);
          this.adiamentosDownload.delete(dataset);
        };

        // Rodada das tabelas pequenas: no 1º sync da sessão, no forçado, ou a
        // cada `pequenasTTLMs`.
        const rodarPequenas = force || !this.hasSyncedThisSession || Date.now() - this.lastPequenasAt >= this.pequenasTTLMs;
        if (rodarPequenas) this.lastPequenasAt = Date.now();
        const pequena = (task: () => Promise<void>): (() => Promise<void>) => async () => {
          if (rodarPequenas) await task();
        };
        // Pequena com versão: na rodada de 15 min, só baixa se a tabela mudou
        // desde o último download deste aparelho (gatilho no banco sobe a
        // versão a cada gravação — ver lib/sincronizacaoPequenas.ts).
        const pequenaVersionada = (tarefa: string, storageKey: string, task: () => Promise<void>): (() => Promise<void>) => async () => {
          const tabela = TABELA_DA_TAREFA_PEQUENA[tarefa];
          const baixar = deveBaixarTabelaPequena({
            rodadaDasPequenas: rodarPequenas,
            forcar: !!force && (!datasets || datasets.includes(tarefa)),
            temCache: this.cache.has(storageKey),
            versaoLocal: this.getDatasetMeta(tabela)?.version ?? null,
            versaoServidor: markers?.get(tabela)?.version ?? null,
          });
          if (!baixar) return;
          await task();
          this.commitDatasetMeta(tabela, markers);
        };
        // Bases SAP pesadas baixadas nesta rodada (versão mudou): decide se o
        // status automático das compras precisa ser recalculado.
        let baixouSap = false;
        const gatedSap = (dataset: string, task: () => Promise<void>) => gated(dataset, async () => { baixouSap = true; await task(); });

        const tasks: Array<[string, () => Promise<void>]> = [
          ['sectors', pequenaVersionada('sectors', this.sectorsKey, () => this.syncSectors())],
          ['profiles', pequenaVersionada('profiles', this.profilesKey, () => this.syncProfiles())],
          ['buyer_groups', pequenaVersionada('buyer_groups', this.buyerGroupsKey, () => this.syncBuyerGroups())],
          ['sup_compradores', pequenaVersionada('sup_compradores', this.compradoresKey, () => this.syncSimpleTable('sup_compradores', this.compradoresKey, true, undefined, 'grupo_compras'))],
          ['sup_rastreio_prioridades', pequenaVersionada('sup_rastreio_prioridades', this.prioridadesKey, () => this.syncSimpleTable('sup_rastreio_prioridades', this.prioridadesKey, true, undefined, 'id'))],
          ['almoxarifado_chegadas', pequenaVersionada('almoxarifado_chegadas', this.chegadasAlmoxarifadoKey, () => this.syncSimpleTable('almoxarifado_chegadas', this.chegadasAlmoxarifadoKey, true, undefined, 'ri_po'))],
          ['sup_fretes', pequenaVersionada('sup_fretes', this.tabelaFreteKey, () => this.syncSimpleTable('sup_fretes', this.tabelaFreteKey, true, undefined, 'id'))],
          // 'materials' saiu da sincronização geral: o catálogo tem ~172k linhas e é
          // consultado direto no Supabase por toda tela que precisa dele (busca,
          // autocomplete). Baixar o catálogo inteiro para o cache local a cada sessão
          // era o maior consumidor de egress do projeto.
          // Ordena por `ri_po`, não por `ri`: um item de RM com dois pedidos tem duas
          // linhas com o mesmo `ri`, e ordenar por coluna não única pode pular ou
          // repetir linhas entre páginas de 1000.
          // Lê a cópia pronta da view (`sap_requisicoes_enriquecidas_sync`,
          // migration 20261124190000): a página da view reordenava ~10 MB em
          // disco a cada 1.000 linhas (10–24 s sob carga; banco caiu em 24/11);
          // a da cópia é leitura da PK (~2 ms). Mesmas colunas e linhas.
          ['vw_sap_requisicoes_enriquecidas', gatedSap('requisicoes', () => this.syncSimpleTable('sap_requisicoes_enriquecidas_sync', this.requisicoesKey, true, q => q.gte('data_da_solicitacao', '2026-01-01'), 'ri_po', true))],
          ['vw_sap_pedidos_enriquecidos', gatedSap('pedidos', () => this.syncSimpleTable('vw_sap_pedidos_enriquecidos', this.pedidosKey, true, filtroPedidosEnriquecidos))],
          // Estas três fazem merge em vez de substituir: o motor de solicitações
          // ainda é local-first (só a criação sobe; status, atendente e
          // comentários seguem locais). Com `syncSimpleTable`, a primeira linha
          // inserida no servidor faria o download apagar tudo que existe só no
          // cache do usuário — inclusive as mutações que ainda não migraram.
          ['requests', pequenaVersionada('requests', this.requestsKey, () => this.syncMergedTable('core_solicitacoes', this.requestsKey))],
          ['request_items', pequenaVersionada('request_items', this.requestItemsKey, () => this.syncMergedTable('core_solicitacoes_itens', this.requestItemsKey))],
          ['request_attachments', pequenaVersionada('request_attachments', this.attachmentsKey, () => this.syncMergedTable('core_solicitacoes_anexos', this.attachmentsKey))],
          // Também por merge, pelo mesmo motivo das demais tabelas de
          // solicitação: substituir o array local apagaria comentários e
          // transições que ainda não conseguiram subir.
          ['request_comments', pequenaVersionada('request_comments', this.commentsKey, () => this.syncMergedTable('core_solicitacoes_comentarios', this.commentsKey))],
          ['request_status_history', pequenaVersionada('request_status_history', this.historyKey, () => this.syncMergedTable('core_solicitacoes_historico_status', this.historyKey))],
          // Notificações saíram daqui: o Header busca as 100 mais recentes do
          // usuário (`refreshNotificationsFromSupabase`) e este download, de
          // todas, sobrescrevia aquele cache a cada sync.
          // import_logs tem uma coluna pesada (ignored_rows, jsonb) que sozinha já
          // passou de 12 MB no banco; baixá-la inteira em todo sync (a cada troca de
          // rota / foco / polling) é o maior consumidor de egress medido no projeto.
          // syncImportLogs baixa só colunas leves + contagens, e apenas os N logs
          // mais recentes — o detalhe completo é buscado sob demanda (ver
          // fetchImportLogDetail), quando o usuário expande um log no AdminPanel.
          ['import_logs', pequena(() => this.syncImportLogs())],
          ['obs_historico', pequena(() => this.syncObsHistory())],
          // core_logs_atividade saiu: está vazia no banco e custava 1 request
          // por sync de cada usuário.
          ['sequences', pequena(() => this.syncSequences())],
          ['sap_zl0132_po', gatedSap('pedidosforn', () => this.syncSimpleTable('sap_zl0132_po', this.pedidosFornKey, true, q => q.gte('data_rc', '2026-01-01'), 'id'))],
          // vw_historico_pedidos saiu da sincronização geral em 28/10/2026: é uma
          // view agregada (~63 mil linhas) paginada por OFFSET, então cada página
          // recalcula a view inteira (~10 s cada). Depois de uma importação, todo
          // usuário logado — inclusive quem nunca abre as telas que a usam —
          // rebaixava as 63 páginas ao mesmo tempo, e isso travou o banco. As
          // telas que precisam dela (Histórico de Pedidos, Análise/Recorrência/
          // Preço Médio de Suprimentos, Mapa Comparativo) já chamam
          // `fetchHistoricoPedidos`, que baixa sob demanda com o mesmo gate.
          ['contatos', gated('contatos', () => this.syncSimpleTable('sup_fornecedores_contatos', this.contatosKey, true, undefined, 'id'))],
          ['cidadeforn', gated('cidadeforn', () => this.syncSimpleTable('sup_fornecedores_cidades', this.cidadeFornKey, true, undefined, 'id', true))],
          // Cadastro de referência pequeno (~1,4 mil linhas) e estático: decodifica
          // o grupo de mercadoria do SAP para a descrição exibida na Central
          // Compras. Resolvido no cliente porque acrescentar a coluna em
          // `vw_sap_requisicoes_enriquecidas` significaria reescrever uma definição de
          // 15 KB com 81 dependências.
          ['cadastro_grupo_mercadoria', pequenaVersionada('cadastro_grupo_mercadoria', this.gruposMercadoriaKey, () => this.syncSimpleTable('cadastro_grupo_mercadoria', this.gruposMercadoriaKey, true, undefined, 'codigo'))],
        ];


        const results = await Promise.allSettled(tasks.map(([, task]) => task()));
        results.forEach((result, idx) => {
          if (result.status === 'rejected') {
            console.error(`Falha ao sincronizar "${tasks[idx][0]}" com o Supabase:`, result.reason);
          }
        });

        // Depende de 'requisicoes' (vw_sap_requisicoes_enriquecidas) e 'requests'/
        // 'request_items' já sincronizados acima — por isso roda depois do
        // Promise.allSettled, não dentro dele. Uma falha aqui (ex.: RLS barrando
        // a consulta de processos de cotação para este perfil) não deve derrubar
        // o resto da sincronização.
        // Só quando algo que ele usa pode ter mudado (base SAP rebaixada ou
        // solicitações relidas): cada execução consulta os processos de
        // cotação de todas as RMs candidatas (sup_cotacao_processo_itens).
        try {
          if (baixouSap || rodarPequenas) await this.aplicarStatusAutomaticoComprasSap();
        } catch (e) {
          console.error('Falha ao aplicar status automático das compras via SAP.', e);
        }

        this.notifyListeners();

        // Avisa a UI (modal de recarregamento) depois das tarefas acima: as bases
        // que entram na sincronização geral (pedidos, requisições…) já foram
        // rebaixadas aqui, então o "Recarregar agora" só remonta a tela; as bases
        // sob demanda (estoque, contas a pagar…) são rebaixadas pela própria tela
        // ao recarregar.
        const staleDatasets: string[] = [];
        for (const [dataset, versao] of candidatosAviso) {
          if (this.adiamentosDownload.has(dataset)) continue;
          staleDatasets.push(dataset);
          this.announcedDataVersions.set(dataset, versao);
        }
        if (staleDatasets.length > 0) {
          this.notifyDataUpdate(staleDatasets);
        }
        this.hasSyncedThisSession = true;
      } finally {
        this.syncPromise = null;
      }
    })();

    return this.syncPromise;
  }

  private async syncSectors(): Promise<void> {
    const { data: sectors, error } = await supabase.from('core_setores').select('*');
    if (error) throw error;
    if (sectors && sectors.length > 0) {
      const existingNames = new Set(sectors.map(s => s.name.trim().toLowerCase()));
      const missing = INITIAL_SECTORS.filter(s => !existingNames.has(s.name.trim().toLowerCase()));
      if (missing.length > 0) {
        let maxId = 0;
        sectors.forEach(s => {
          const n = parseInt(s.id, 10);
          if (!isNaN(n) && n > maxId) maxId = n;
        });
        const toInsert = missing.map(m => {
          maxId += 1;
          return { ...m, id: String(maxId) };
        });
        await supabase.from('core_setores').upsert(toInsert).catch(() => null);
        const merged = [...sectors, ...toInsert];
        this.setStorageItem(this.sectorsKey, merged);
      } else {
        this.setStorageItem(this.sectorsKey, sectors);
      }
    } else {
      await supabase.from('core_setores').upsert(INITIAL_SECTORS);
      this.setStorageItem(this.sectorsKey, INITIAL_SECTORS);
    }
  }

  private async syncProfiles(): Promise<void> {
    const { data: profiles, error } = await supabase.from('core_perfis').select('*');
    if (error) throw error;
    if (profiles && profiles.length > 0) {
      const mappedProfiles = profiles.map(p => ({
        ...p,
        name: (p.name || '').trim().toUpperCase(),
        roles: p.roles || [],
        tours_seen: p.tours_seen || {},
      }));
      this.setStorageItem(this.profilesKey, mappedProfiles);
    }
  }

  private async syncBuyerGroups(): Promise<void> {
    const { data: buyerGroups, error } = await supabase.from('core_grupos_compradores').select('*');
    if (error) throw error;
    if (buyerGroups && buyerGroups.length > 0) {
      this.setStorageItem(this.buyerGroupsKey, buyerGroups);
    }
  }

  private async syncMaterials(): Promise<void> {
    // O gate de versão (syncFromSupabase) já decide quando este download pesado
    // do catálogo (~180k linhas) deve ocorrer: apenas na primeira vez ou quando
    // a versão do dataset 'materials' muda após uma importação.
    const materials = await this.fetchAllFromTable<any>('sap_zl0169_162_catalogo', '*', 1000, undefined, 'id');
    if (materials && materials.length > 0) {
      this.setStorageItem(this.materialsKey, materials);
    } else {
      const generated = generateMaterials();
      for (let i = 0; i < generated.length; i += 50) {
        await supabase.from('sap_zl0169_162_catalogo').upsert(generated.slice(i, i + 50));
      }
      this.setStorageItem(this.materialsKey, generated);
    }
  }

  private async syncSimpleTable(
    table: string,
    storageKey: string,
    alwaysSet: boolean = false,
    filterFn?: (query: any) => any,
    orderCol?: string,
    /** `orderCol` é única e indexada: pagina pela chave em vez de OFFSET (tabela grande). */
    porChave = false
  ): Promise<void> {
    const rows = porChave && orderCol
      ? await this.fetchAllPorChave<any>(table, orderCol, filterFn)
      : await this.fetchAllFromTable<any>(table, '*', 1000, filterFn, orderCol);
    if (alwaysSet || (rows && rows.length > 0)) {
      this.setStorageItem(storageKey, rows || []);
    }
  }

  /**
   * Igual a `syncSimpleTable`, mas preserva as linhas que só existem no cache
   * local — o remoto vence quando os dois lados têm o mesmo `id`.
   *
   * Necessário para as tabelas de solicitação enquanto o motor for local-first:
   * `syncSimpleTable` reescreve o array inteiro assim que o servidor devolve
   * qualquer linha, o que apagaria as solicitações e mutações que ainda não
   * sobem (ver o design doc de anexos, seção "O risco que isso esconde").
   */
  private async syncMergedTable(table: string, storageKey: string): Promise<void> {
    const rows = await this.fetchAllFromTable<any>(table, '*', 1000, undefined, 'id');
    if (!rows) return;

    const idsRemotos = new Set(rows.map(r => r.id));
    const locais = this.getStorageItem<any[]>(storageKey, []);
    const somenteLocais = locais.filter(l => l && !idsRemotos.has(l.id));

    this.setStorageItem(storageKey, [...rows, ...somenteLocais]);
  }

  /**
   * Histórico de observações do comprador. A tabela só recebe INSERT, então
   * depois do primeiro download basta buscar o que o servidor recebeu desde a
   * última vez (`recebido_em`, hora do servidor — `created_at` vem do aparelho
   * e, na fila offline, chega com hora antiga). Antes, cada aparelho baixava as
   * ~6 mil linhas a cada 15 min: 7,7 mil chamadas por dia.
   *
   * Baixa tudo de novo uma vez por dia, por segurança (linha apagada à mão no
   * banco, cache corrompido).
   */
  private async syncObsHistory(): Promise<void> {
    const mapear = (oh: any) => {
      let comment = '';
      let deliveryDate = '';
      try {
        const val = JSON.parse(oh.valor_novo || '{}');
        comment = val.obs || '';
        deliveryDate = val.date || '';
      } catch {
        comment = oh.valor_novo || '';
      }
      return {
        id: oh.id,
        ri: oh.ri,
        obs_comprador: comment,
        data_entrega_prevista: deliveryDate,
        user_name: oh.user_name,
        created_at: oh.created_at
      };
    };
    const maiorRecebido = (linhas: any[], atual: string | null): string | null =>
      linhas.reduce<string | null>((max, l) => (l.recebido_em && (!max || l.recebido_em > max) ? l.recebido_em : max), atual);

    const marca = this.getStorageItem<{ recebidoEm: string | null; completoEm: string } | null>(this.obsHistoryMarcaKey, null);
    const locais = this.getStorageItem<any[]>(this.obsHistoryKey, []);
    const completoRecente = !!marca && Date.now() - Date.parse(marca.completoEm) < 24 * 60 * 60_000;

    if (marca?.recebidoEm && completoRecente && locais.length > 0) {
      // Folga de 2 min: uma transação que começou antes e terminou depois da
      // última leitura tem recebido_em anterior à marca.
      const desde = new Date(Date.parse(marca.recebidoEm) - 120_000).toISOString();
      const novas = await this.fetchAllFromTable<any>('sap_requisicoes_observacoes', '*', 1000, q => q.gt('recebido_em', desde), 'id');
      if (novas.length === 0) return;
      const ids = new Set(novas.map(n => n.id));
      this.setStorageItem(this.obsHistoryKey, [...locais.filter(l => !ids.has(l.id)), ...novas.map(mapear)]);
      this.setStorageItem(this.obsHistoryMarcaKey, { ...marca, recebidoEm: maiorRecebido(novas, marca.recebidoEm) });
      return;
    }

    const dbObsHistory = await this.fetchAllPorChave<any>('sap_requisicoes_observacoes', 'id');
    if (dbObsHistory && dbObsHistory.length > 0) {
      this.setStorageItem(this.obsHistoryKey, dbObsHistory.map(mapear));
      this.setStorageItem(this.obsHistoryMarcaKey, {
        recebidoEm: maiorRecebido(dbObsHistory, null),
        completoEm: new Date().toISOString(),
      });
    }
  }

  private async syncSequences(): Promise<void> {
    const dbSequences = await this.fetchAllFromTable<any>('sequences', '*', 1000, undefined, 'key');
    if (dbSequences && dbSequences.length > 0) {
      const seqs: Record<string, number> = {};
      dbSequences.forEach(s => { seqs[s.key] = s.value; });
      this.setStorageItem(this.sequencesKey, seqs);
    }
  }

  // `null`/`undefined` guardado conta como ausente: aparelhos com dados de
  // versões antigas têm chaves gravadas como `null` (ex.: localStorage com
  // "null" migrado para o IndexedDB), e devolver esse `null` no lugar do
  // padrão `[]` derrubava a inicialização (`.some` de null) e o app não abria.
  public getStorageItem<T>(key: string, defaultValue: T): T {
    const valor = this.cache.get(key);
    return valor === null || valor === undefined ? defaultValue : (valor as T);
  }

  // Grava no cache em memória de forma síncrona (o chamador enxerga o valor
  // imediatamente) e persiste no IndexedDB em segundo plano, sem bloquear a thread
  // principal e sem a cota de ~5-10MB do localStorage.
  public setStorageItem<T>(key: string, value: T): void {
    this.cache.set(key, value);
    if (typeof indexedDB !== 'undefined') {
      idbSet(key, value).catch(err => {
        console.warn(`Não foi possível persistir "${key}" no IndexedDB.`, err);
      });
    }
  }

  public getPageCache<T>(pageKey: string, defaultValue: T): T {
    return this.pageCache.has(pageKey) ? (this.pageCache.get(pageKey) as T) : defaultValue;
  }

  public setPageCache<T>(pageKey: string, value: T): void {
    this.pageCache.set(pageKey, value);
  }

  public clearAllPageCachesExcept(exceptPageKey: string): void {
    const keysToKeep = [exceptPageKey];
    for (const key of Array.from(this.pageCache.keys())) {
      if (!keysToKeep.includes(key)) {
        this.pageCache.delete(key);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Cache versionado por importação — "baixar uma vez, revalidar barato".
  //
  // Cada base pesada guarda localmente um carimbo (versão + datas). Antes de
  // rebaixar, o app compara a versão local com a versão remota (1 request leve
  // para toda a tabela dataset_versions). Se forem iguais e houver cache, não
  // baixa nada. Isso corta o egress recorrente de boot/navegação.
  // ---------------------------------------------------------------------------

  private datasetMetaKey(dataset: string): string {
    return `${this.datasetMetaPrefix}${dataset}`;
  }

  private getDatasetMeta(dataset: string): { version: number; updatedAt: string | null; fetchedAt: string } | null {
    return this.getStorageItem<{ version: number; updatedAt: string | null; fetchedAt: string } | null>(
      this.datasetMetaKey(dataset),
      null
    );
  }

  // Cache curto dos carimbos remotos: syncFromSupabase, fetchHistoricoPedidos,
  // fetchHistoricoFornecedoresSemPO e bumpDatasetVersion chamavam
  // fetchRemoteMarkers cada um por conta própria — várias requests idênticas
  // em sequência rápida (ex.: abrir uma tela logo após o boot). 30s é curto o
  // bastante para nunca mascarar uma importação real (que já dá um bump
  // explícito e busca markers frescos via forceRefresh).
  private markersCache: { data: Map<string, { version: number; updatedAt: string | null }> | null; ts: number } | null = null;
  private readonly markersCacheTTLMs = 30_000;

  // Busca todos os carimbos remotos de uma vez (1 request, poucas linhas).
  // Retorna null quando a tabela ainda não existe (modo degradado seguro).
  private async fetchRemoteMarkers(forceRefresh = false): Promise<Map<string, { version: number; updatedAt: string | null }> | null> {
    if (!supabase) return null;
    if (!forceRefresh && this.markersCache && Date.now() - this.markersCache.ts < this.markersCacheTTLMs) {
      return this.markersCache.data;
    }
    try {
      const { data, error } = await supabase.from('ops_dataset_versoes').select('dataset, version, updated_at');
      if (error) throw error;
      const map = new Map<string, { version: number; updatedAt: string | null }>();
      (data || []).forEach((r: any) => map.set(r.dataset, { version: Number(r.version), updatedAt: r.updated_at ?? null }));
      this.markersCache = { data: map, ts: Date.now() };
      return map;
    } catch (err) {
      console.warn('Tabela dataset_versions indisponível; sincronizando em modo degradado.', err);
      return null;
    }
  }

  // Decide se um dataset precisa ser rebaixado.
  // Sem carimbo remoto: baixa só se não houver cache local (baixa uma vez e mantém).
  // Com carimbo: baixa apenas quando a versão remota difere da local.
  private needsSync(
    dataset: string,
    storageKey: string,
    markers: Map<string, { version: number; updatedAt: string | null }> | null
  ): boolean {
    const hasCache = this.cache.has(storageKey);
    const meta = this.getDatasetMeta(dataset);
    // O carimbo local (meta) só é gravado após um download real bem-sucedido do
    // Supabase (commitDatasetMeta). Sua AUSÊNCIA significa que o "cache" atual é
    // apenas o dado semente (seed) pré-carregado no boot por initialize() — que
    // precisa ser substituído pelos dados reais, inclusive em modo degradado
    // (dataset_versions indisponível). Antes, a mera existência de cache (o seed)
    // satisfazia hasCache e o download real nunca acontecia: a tela ficava presa
    // nas ~99 linhas do mock em vez das milhares de linhas reais.
    if (!meta || !hasCache) return true;
    const marker = markers?.get(dataset);
    if (!marker) return false; // modo degradado, mas já temos um download real
    return marker.version !== meta.version;
  }

  /**
   * Versão nova de uma base que o aparelho já tem: espera a vez dele em vez de
   * baixar junto com todo mundo (ver `lib/espalhamentoDownload.ts`). Devolve
   * true enquanto deve esperar e agenda uma sincronização para quando liberar.
   */
  private downloadAdiado(
    dataset: string,
    storageKey: string,
    markers: Map<string, { version: number; updatedAt: string | null }> | null,
  ): boolean {
    const marker = markers?.get(dataset);
    const meta = this.getDatasetMeta(dataset);
    // Primeiro download do aparelho (ou cache semente): não espera.
    if (!marker || !meta || !this.cache.has(storageKey)) return false;
    let adiamento = this.adiamentosDownload.get(dataset);
    if (!adiamento) {
      adiamento = { fracao: Math.random(), vistoEm: Date.now() };
      this.adiamentosDownload.set(dataset, adiamento);
    }
    const quando = liberadoEm(marker.updatedAt, adiamento);
    if (quando === null || quando <= Date.now()) return false;
    this.agendarSyncAdiado(quando);
    return true;
  }

  private agendarSyncAdiado(quando: number): void {
    if (this.timerAdiamento && this.timerAdiamento.alvo <= quando) return;
    if (this.timerAdiamento) clearTimeout(this.timerAdiamento.id);
    const id = setTimeout(() => {
      this.timerAdiamento = null;
      // Aba escondida: o retorno à aba (focus/visibilitychange) sincroniza.
      if (typeof document !== 'undefined' && document.hidden) return;
      this.syncFromSupabase().catch(err => console.warn('Falha na sincronização adiada:', err));
    }, Math.max(0, quando - Date.now()) + 2_000);
    this.timerAdiamento = { alvo: quando, id };
  }

  // Persiste o carimbo local após um download bem-sucedido.
  private commitDatasetMeta(
    dataset: string,
    markers: Map<string, { version: number; updatedAt: string | null }> | null
  ): void {
    const marker = markers?.get(dataset);
    const now = new Date().toISOString();
    this.setStorageItem(this.datasetMetaKey(dataset), {
      version: marker?.version ?? 0,
      updatedAt: marker?.updatedAt ?? now,
      fetchedAt: now,
    });
  }

  // Data/hora em que a base foi atualizada pela última vez (última importação SAP),
  // para exibição nas telas ("Dados atualizados em: ..."). Busca preferencialmente
  // a data da última importação SAP da planilha de referência correspondente ao dataset.
  public getDatasetUpdatedAt(dataset: string): string | null {
    if (!dataset) return null;

    const datasetTypeMap: Record<string, string[]> = {
      'estoque': ['ZL0024'],
      'zl0024': ['ZL0024'],
      'contratos': ['ME3N', 'ME3M'],
      'me3n_contratos': ['ME3N', 'ME3M'],
      'me3m_contratos': ['ME3N', 'ME3M'],
      'fbl1n_c_pagar': ['FBL1N'],
      'contas_pagar': ['FBL1N'],
      'requisicoes': ['ME5A', 'ZL0132'],
      'pedidos': ['ZL0132', 'HISTORICO_FORNECEDORES'],
      'historico_pedidos': ['ZL0132', 'HISTORICO_FORNECEDORES'],
      'pedidosforn': ['ZL0132', 'HISTORICO_FORNECEDORES'],
      'materials': ['MATERIAIS', 'CATALOGO'],
      'tabela_frete': ['TABELA_FRETE', 'FRETE'],
      'contatos': ['CONTATOS'],
      'cidadeforn': ['CIDADE_FORN', 'ENDERECOS_FORNECEDORES'],
      'mb51_mov_estoque': ['MB51'],
      'mb51': ['MB51'],
      'movimentacoes_estoque': ['MB51'],
      'movimentacoes': ['MB51'],
    };

    const targetTypes = datasetTypeMap[dataset.toLowerCase()] || [];

    // 1. Tenta buscar nos logs de importação SAP gravados
    const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
    let latestLogDate: string | null = null;
    if (logs && logs.length > 0 && targetTypes.length > 0) {
      const matchingLogs = logs.filter(l => l.type && targetTypes.includes(String(l.type).toUpperCase()));
      if (matchingLogs.length > 0) {
        matchingLogs.forEach(l => {
          if (l.created_at && (!latestLogDate || l.created_at > latestLogDate)) {
            latestLogDate = l.created_at;
          }
        });
      }
    }

    // 2. Tenta buscar no carimbo de versão remota/local (updatedAt)
    const meta = this.getDatasetMeta(dataset);
    const metaUpdatedAt = meta?.updatedAt || null;

    // Retorna a data mais recente entre a importação SAP e o carimbo de versão
    if (latestLogDate && metaUpdatedAt) {
      return latestLogDate > metaUpdatedAt ? latestLogDate : metaUpdatedAt;
    }

    return latestLogDate || metaUpdatedAt || meta?.fetchedAt || null;
  }

  // Retorna os detalhes de atualização: data do download do banco local, data do último upload de importação SAP e a tag da planilha (ex.: ME5A, ZL0024, ME3N, FBL1N).
  public getDatasetUpdateDetails(dataset: string): { dbUpdatedAt: string | null; sapImportAt: string | null; sapTag: string } {
    if (!dataset) {
      return { dbUpdatedAt: null, sapImportAt: null, sapTag: 'SAP' };
    }

    const defaultTags: Record<string, string> = {
      'estoque': 'ZL0024',
      'zl0024': 'ZL0024',
      'contratos': 'ME3N',
      'me3n_contratos': 'ME3N',
      'me3m_contratos': 'ME3N',
      'fbl1n_c_pagar': 'FBL1N',
      'contas_pagar': 'FBL1N',
      'requisicoes': 'ME5A',
      'pedidos': 'ZL0132',
      'historico_pedidos': 'ZL0132',
      'pedidosforn': 'ZL0132',
      'materials': 'MATERIAIS',
      'tabela_frete': 'FRETE',
      'contatos': 'CONTATOS',
      'cidadeforn': 'ENDEREÇOS',
      'mb51_mov_estoque': 'MB51',
      'mb51': 'MB51',
      'movimentacoes': 'MB51',
      'movimentacoes_estoque': 'MB51',
    };

    const datasetTypeMap: Record<string, string[]> = {
      'estoque': ['ZL0024'],
      'zl0024': ['ZL0024'],
      'contratos': ['ME3N', 'ME3M'],
      'me3n_contratos': ['ME3N', 'ME3M'],
      'me3m_contratos': ['ME3N', 'ME3M'],
      'fbl1n_c_pagar': ['FBL1N'],
      'contas_pagar': ['FBL1N'],
      'requisicoes': ['ME5A', 'ZL0132'],
      'pedidos': ['ZL0132', 'HISTORICO_FORNECEDORES'],
      'historico_pedidos': ['ZL0132', 'HISTORICO_FORNECEDORES'],
      'pedidosforn': ['ZL0132', 'HISTORICO_FORNECEDORES'],
      'materials': ['MATERIAIS', 'CATALOGO'],
      'tabela_frete': ['TABELA_FRETE', 'FRETE'],
      'contatos': ['CONTATOS'],
      'cidadeforn': ['CIDADE_FORN', 'ENDERECOS_FORNECEDORES'],
      'mb51_mov_estoque': ['MB51'],
      'mb51': ['MB51'],
      'movimentacoes_estoque': ['MB51'],
      'movimentacoes': ['MB51'],
    };

    const key = dataset.toLowerCase();
    const targetTypes = datasetTypeMap[key] || [];
    const defaultTag = defaultTags[key] || 'SAP';

    const meta = this.getDatasetMeta(dataset);
    const dbUpdatedAt = meta?.fetchedAt || meta?.updatedAt || null;

    const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
    let sapImportAt: string | null = null;
    let sapTag = defaultTag;

    if (logs && logs.length > 0 && targetTypes.length > 0) {
      const matchingLogs = logs.filter(l => l.type && targetTypes.includes(String(l.type).toUpperCase()));
      if (matchingLogs.length > 0) {
        let latestLog: SAPImportLog | null = null;
        matchingLogs.forEach(l => {
          if (l.created_at && (!latestLog || l.created_at > latestLog.created_at)) {
            latestLog = l;
          }
        });
        if (latestLog) {
          sapImportAt = (latestLog as SAPImportLog).created_at;
          sapTag = String((latestLog as SAPImportLog).type).toUpperCase();
        }
      }
    }

    if (!sapImportAt && meta?.updatedAt) {
      sapImportAt = meta.updatedAt;
    }

    return {
      dbUpdatedAt,
      sapImportAt,
      sapTag,
    };
  }

  // Gera o texto formatado para o badge de cabeçalho das telas:
  // "Banco de dados atualizado em: DD/MM/AAAA, HH:mm | ME5A: DD/MM/AAAA, HH:mm"
  public getDatasetUpdateBadge(dataset: string): string {
    const details = this.getDatasetUpdateDetails(dataset);
    const dbStr = details.dbUpdatedAt ? formatDateTimeBR(details.dbUpdatedAt) : null;
    const sapStr = details.sapImportAt ? formatDateTimeBR(details.sapImportAt) : null;
    const tag = details.sapTag || 'SAP';

    if (dbStr && sapStr) {
      return `Banco de dados atualizado em: ${dbStr} | ${tag}: ${sapStr}`;
    } else if (dbStr) {
      return `Banco de dados atualizado em: ${dbStr}`;
    } else if (sapStr) {
      return `Importação ${tag} atualizada em: ${sapStr}`;
    }
    return 'Dados atualizados recentemente';
  }

  // Incrementa a versão de um dataset no servidor (após uma importação) e alinha
  // o carimbo local, para que o próprio importador não rebaixe em seguida.
  public async bumpDatasetVersion(dataset: string, rowCount?: number): Promise<void> {
    if (!supabase) return;
    try {
      const user = this.getCurrentUser();
      await supabase.rpc('bump_dataset_version', {
        p_dataset: dataset,
        p_rows: rowCount ?? null,
        p_user: user?.name ?? null,
      });
      // forceRefresh: acabamos de incrementar a versão no servidor; um cache
      // de até 30s aqui faria o próprio importador ler o carimbo antigo e
      // achar (erradamente) que ainda precisa sincronizar de novo.
      const markers = await this.fetchRemoteMarkers(true);
      this.commitDatasetMeta(dataset, markers);
    } catch (err) {
      console.warn(`Falha ao incrementar a versão do dataset '${dataset}'.`, err);
    }
  }

  // Recalcula as materialized views derivadas de pedidosforn (mv_historico_pedidos e
  // mv_pedido_atual_por_ri, via a RPC refresh_historico_pedidos). É chamada logo após
  // toda importação SAP que grava em pedidosforn, ANTES de reidratar as views enriquecidas
  // e de bumpar as versões dos datasets — se isso falhar silenciosamente, os clientes
  // acabam cacheando a versão nova do dataset com dados antigos da mat view (PO some/não
  // aparece até a próxima importação). Por isso tenta de novo uma vez e, se persistir,
  // propaga o erro em vez de deixar a importação seguir com cache desatualizado para todos.
  private async refreshPedidosMatViews(): Promise<void> {
    if (!supabase) return;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { error } = await supabase.rpc('refresh_historico_pedidos');
        if (error) {
          const errMsg = error.message || error.details || error.hint || (typeof error === 'object' ? JSON.stringify(error) : String(error));
          throw new Error(errMsg);
        }
        return;
      } catch (err: any) {
        const msg = err?.message || err?.details || err?.hint || (typeof err === 'object' ? JSON.stringify(err) : String(err));
        if (attempt === 2) {
          console.warn(`Aviso: Não foi possível recalcular a materialized view do histórico (refresh_historico_pedidos): ${msg}`);
          return;
        }
        console.warn(`Tentativa ${attempt} de recalcular materialized view do histórico falhou (${msg}). Tentando novamente...`);
      }
    }
  }

  /**
   * Recalcula a parte SAP de `vw_sap_requisicoes_enriquecidas` (pedido ZL0132,
   * fallback ME2L, totais por RI), que fica materializada em
   * `private.mv_sap_requisicoes_po` desde 11/11/2026 — calculá-la a cada
   * página era 71% do tempo do banco. Chamar depois de gravar a ME5A e antes
   * de reler a view. ZL0132/ME2L não precisam: `refresh_historico_pedidos`
   * já recalcula. O bump de 'requisicoes' também recalcula, então uma falha
   * aqui só deixa o cache de quem importou para trás até a próxima carga.
   */
  private async refreshRequisicoesPo(): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.rpc('refresh_sap_requisicoes_po' as any);
    if (error) console.warn('Falha ao recalcular os pedidos das requisições (refresh_sap_requisicoes_po):', error);
  }

  /**
   * Atualiza os sinais que a busca de material mostra — saldo, RM aberta,
   * pedido a caminho. Eles vivem numa materialized view; sem este refresh ela
   * congela na data de criação, e saldo velho é pior que saldo nenhum, porque
   * parece conferido.
   *
   * Falha aqui não desfaz a importação: os dados já entraram, e a próxima
   * carga corrige o sinal.
   */
  private async refreshMaterialSinais(): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.rpc('refresh_material_sinais');
    if (error) console.warn('Falha ao atualizar os sinais de material:', error);
    // O catálogo acabou de mudar; o que a busca guardou em memória virou
    // resposta velha. Só o cache é descartado — nada é rebuscado agora.
    limparCacheBusca();
  }

  /**
   * Refaz a foto do Controle de Estoque / Dossiê (materialized views). Não
   * espera: o recálculo leva alguns segundos no banco e a importação já
   * terminou; se falhar, o pg_cron refaz em até 30 min.
   */
  private refreshControleEstoque(): void {
    if (!supabase) return;
    void supabase.rpc('refresh_almox_controle_estoque' as any).then(({ error }) => {
      if (error) console.warn('Falha ao recalcular o controle de estoque:', error);
    });
  }

  // Check and run seeds
  private initialize() {
    // 1. Sectors
    if (!this.cache.has(this.sectorsKey)) {
      this.setStorageItem(this.sectorsKey, INITIAL_SECTORS);
    }

    // 2. Sequences
    if (!this.cache.has(this.sequencesKey)) {
      this.setStorageItem(this.sequencesKey, { '1': 1000, '2': 1000, '3': 1000, '4': 1000, '5': 1000 });
    }

    // 3. Profiles Seed
    if (!this.cache.has(this.profilesKey)) {
      const seededProfiles: Profile[] = [
        {
          id: 'u1',
          email: 'admin@ten.com.br',
          name: 'Administrador TEN',
          cargo: 'Administrador do Sistema',
          sector_id: '16', // Diretoria
          roles: ['admin', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u2',
          email: 'coord@ten.com.br',
          name: 'Coordenador de Suprimentos',
          cargo: 'Coordenador Geral',
          sector_id: '5', // Suprimentos
          roles: ['coordenador_suprimentos', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u3',
          email: 'gestor1@ten.com.br',
          name: 'Gestor Diretoria',
          cargo: 'Diretor de Operações',
          sector_id: '16', // Diretoria
          roles: ['gestor', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u4',
          email: 'gestor2@ten.com.br',
          name: 'Gestor Produção',
          cargo: 'Gerente de Produção',
          sector_id: '14', // Produção
          roles: ['gestor', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u5',
          email: 'comprador1@ten.com.br',
          name: 'Comprador 314',
          cargo: 'Comprador Pleno',
          sector_id: '5', // Suprimentos
          roles: ['comprador', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u6',
          email: 'comprador2@ten.com.br',
          name: 'Comprador 358',
          cargo: 'Comprador Sênior',
          sector_id: '5', // Suprimentos
          roles: ['comprador', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u7',
          email: 'comprador3@ten.com.br',
          name: 'Comprador 447',
          cargo: 'Comprador Júnior',
          sector_id: '5', // Suprimentos
          roles: ['comprador', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u8',
          email: 'atendente1@ten.com.br',
          name: 'Suporte TI',
          cargo: 'Analista de Infraestrutura',
          sector_id: '9', // TI
          roles: ['atendente', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u9',
          email: 'atendente2@ten.com.br',
          name: 'Atendente Facilities',
          cargo: 'Auxiliar de Manutenção',
          sector_id: '3', // Facilities
          roles: ['atendente', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u10',
          email: 'solicitante1@ten.com.br',
          name: 'Solicitante Diretoria',
          cargo: 'Assistente Administrativo',
          sector_id: '16', // Diretoria
          roles: ['solicitante', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u11',
          email: 'solicitante2@ten.com.br',
          name: 'Solicitante Manutenção',
          cargo: 'Planejador de Manutenção',
          sector_id: '15', // Manutenção
          roles: ['solicitante', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u12',
          email: 'solicitante3@ten.com.br',
          name: 'Solicitante Qualidade',
          cargo: 'Inspetor de Qualidade',
          sector_id: '11', // Qualidade
          roles: ['solicitante', 'visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: '2026-01-01T08:00:00-03:00'
        },
        {
          id: 'u13',
          email: 'usuario.pendente@ten.com.br',
          name: 'Usuário Novo Pendente',
          cargo: 'Estagiário Almoxarifado',
          sector_id: '2', // Almoxarifado
          roles: ['visualizador'],
          page_access: {},
          status: 'pendente',
          created_at: '2026-07-04T12:00:00-03:00'
        }
      ];
      this.setStorageItem(this.profilesKey, seededProfiles);
    }

    // 4. Buyer Groups Seed
    if (!this.cache.has(this.buyerGroupsKey)) {
      const buyerGroups: UserBuyerGroup[] = [
        { id: 'bg1', user_id: 'u5', group_code: '314', is_primary: true },
        { id: 'bg2', user_id: 'u6', group_code: '358', is_primary: true },
        { id: 'bg3', user_id: 'u7', group_code: '447', is_primary: true },
        { id: 'bg4', user_id: 'u2', group_code: '575', is_primary: true }
      ];
      this.setStorageItem(this.buyerGroupsKey, buyerGroups);
    }

    if (!this.cache.has(this.compradoresKey)) {
      const seededCompradores: CompradorInfo[] = [
        { grupo_compras: '314', nome_comprador: 'Comprador 314' },
        { grupo_compras: '358', nome_comprador: 'Comprador 358' },
        { grupo_compras: '447', nome_comprador: 'Comprador 447' },
        { grupo_compras: '575', nome_comprador: 'Comprador 575' },
        { grupo_compras: '602', nome_comprador: 'Jamille' },
        { grupo_compras: '610', nome_comprador: 'Giulia' }
      ];
      this.setStorageItem(this.compradoresKey, seededCompradores);
    }

    // 5. Materials Catalog Seed (exactly 200)
    if (!this.cache.has(this.materialsKey)) {
      this.setStorageItem(this.materialsKey, generateMaterials());
    }

    // 6. SAP Data (ME5A and ZL0132) Seed
    if (!this.cache.has(this.requisicoesKey) || !this.cache.has(this.pedidosKey)) {
      const sapSeed = generateSAPSeedData();
      this.setStorageItem(this.requisicoesKey, sapSeed.requisicoes);
      this.setStorageItem(this.pedidosKey, sapSeed.pedidos);
    }

    // 7. Limpeza de dados de demonstração (legado): solicitações fictícias
    // (r1..r13 e afins) eram semeadas aqui no primeiro carregamento. O merge
    // de sync (`syncMergedTable`) só soma linhas remotas às locais e nunca
    // remove uma linha local sem par remoto, então esses IDs fixos ficavam
    // para sempre em "Minhas Solicitações", misturados com dados reais.
    // Roda sempre (não só quando `requestsKey` está vazio) para também
    // limpar quem já tinha esses registros presos no localStorage.
    this.purgeLegacyDemoRequests();
  }

  private purgeLegacyDemoRequests(): void {
    const idsLegado = new Set([
      'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13',
      // Solicitacoes de teste canceladas de Cadastro SAP
      'r_gmqh8xknn', 'r_v8c2luqc0', 'r_iwwmjr7f9', 'r_6ihbsxr2g', 'r_ph6cxgc0s',
      'r_zz97gskoo', 'r_lhrwz4741', 'r_12pfyc93y', 'r_cf55708fl'
    ]);
    const itemIdsLegado = new Set(['ri1', 'ri2', 'ri3', 'ri4']);
    const historyIdsLegado = new Set(['h1', 'h2', 'h3', 'h4']);
    const commentIdsLegado = new Set(['c1']);

    const requests = this.getStorageItem<Request[]>(this.requestsKey, []);
    if (requests.some(r => idsLegado.has(r.id))) {
      this.setStorageItem(this.requestsKey, requests.filter(r => !idsLegado.has(r.id)));
    }

    const items = this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);
    if (items.some(i => itemIdsLegado.has(i.id) || idsLegado.has(i.request_id))) {
      this.setStorageItem(this.requestItemsKey, items.filter(i => !itemIdsLegado.has(i.id) && !idsLegado.has(i.request_id)));
    }

    const history = this.getStorageItem<RequestStatusHistory[]>(this.historyKey, []);
    if (history.some(h => historyIdsLegado.has(h.id) || idsLegado.has(h.request_id))) {
      this.setStorageItem(this.historyKey, history.filter(h => !historyIdsLegado.has(h.id) && !idsLegado.has(h.request_id)));
    }

    const comments = this.getStorageItem<RequestComment[]>(this.commentsKey, []);
    if (comments.some(c => commentIdsLegado.has(c.id) || idsLegado.has(c.request_id))) {
      this.setStorageItem(this.commentsKey, comments.filter(c => !commentIdsLegado.has(c.id) && !idsLegado.has(c.request_id)));
    }

    const attachments = this.getStorageItem<any[]>(this.attachmentsKey, []);
    if (attachments.some(a => idsLegado.has(a.request_id))) {
      this.setStorageItem(this.attachmentsKey, attachments.filter(a => !idsLegado.has(a.request_id)));
    }

    const notifs = this.getStorageItem<any[]>(this.notificationsKey, []);
    if (notifs.some(n => idsLegado.has(n.request_id))) {
      this.setStorageItem(this.notificationsKey, notifs.filter(n => !idsLegado.has(n.request_id)));
    }
  }

  // Auth Methods
  public async login(email: string, pass: string): Promise<Profile | string> {
    if (!supabase) return 'Supabase não inicializado';
    
    try {
      // Quem não tem e-mail entra com o identificador `nome.sobrenome`; o
      // domínio interno é colado aqui para o Auth, que só sabe autenticar por
      // e-mail. Quem digitou um e-mail de verdade passa direto.
      const identificador = emailDeLogin(email);

      const { data, error } = await supabase.auth.signInWithPassword({
        email: identificador,
        password: pass,
      });

      if (error) {
        if (error.message.includes('Invalid login credentials')) {
          return ehEmailInterno(identificador)
            ? 'Usuário ou senha incorretos.'
            : 'E-mail corporativo ou senha incorretos.';
        }
        return error.message;
      }

      if (!data.user) {
        return 'Falha ao recuperar informações do usuário.';
      }

      // Buscar perfil correspondente na tabela profiles
      const { data: profile, error: profileError } = await supabase
        .from('core_perfis')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profileError) {
        console.error('Erro ao buscar perfil no Supabase:', profileError);
        return 'Erro ao recuperar perfil do usuário.';
      }

      let mappedProfile: Profile;

      if (!profile) {
        // Se o profile não foi criado pelo trigger, tentamos criar um perfil padrão ativo como visualizador
        const newProfile: Profile = {
          id: data.user.id,
          email: data.user.email || identificador,
          name: data.user.user_metadata?.name || 'Novo Usuário',
          cargo: data.user.user_metadata?.cargo || '',
          sector_id: data.user.user_metadata?.sector_id || '1',
          roles: ['visualizador'],
          page_access: {},
          status: 'ativo',
          created_at: new Date().toISOString()
        };

        const { error: insertError } = await supabase
          .from('core_perfis')
          .insert(newProfile);

        if (insertError) {
          console.error('Erro ao inserir perfil padrão:', insertError);
          // Sem o perfil gravado no Supabase, o login seguiria com um id que não
          // existe em `profiles` — FKs (comprador_id, solicitante_id, etc.) e
          // sanitizeRequestRow descartariam silenciosamente esse usuário depois.
          await supabase.auth.signOut();
          return 'Erro ao criar perfil do usuário. Tente novamente ou procure o administrador.';
        }

        mappedProfile = newProfile;
      } else {
        mappedProfile = {
          ...profile,
          roles: profile.roles || [],
          page_access: profile.page_access || {},
          tours_seen: profile.tours_seen || {},
        };
      }

      if (mappedProfile.status === 'pendente') {
        await supabase.auth.signOut();
        return 'Cadastro realizado. Aguarde a autorização do administrador.';
      }
      if (mappedProfile.status === 'inativo') {
        await supabase.auth.signOut();
        return 'Conta inativa. Procure o administrador.';
      }

      // Salvar no local storage / cache
      this.setStorageItem(this.currentUserKey, mappedProfile);
      this.logActivity(mappedProfile.id, 'Autenticação', 'Login', `Usuário ${mappedProfile.name} efetuou login com sucesso.`);
      
      // Salvar os perfis locais atualizados
      const profiles = this.getStorageItem<Profile[]>(this.profilesKey, []);
      const idx = profiles.findIndex(p => p.id === mappedProfile.id);
      if (idx !== -1) {
        profiles[idx] = mappedProfile;
      } else {
        profiles.push(mappedProfile);
      }
      this.setStorageItem(this.profilesKey, profiles);

      return mappedProfile;
    } catch (err: any) {
      console.error('Falha de comunicação com o Supabase no Login:', err);
      return 'Erro interno de comunicação com o banco de dados.';
    }
  }

  public async signup(name: string, email: string, sector_id: string, cargo: string, password?: string): Promise<string> {
    if (!supabase) return 'Supabase não inicializado';

    // Cadastro restrito aos domínios corporativos (ver lib/authDomains.ts).
    // Repetido aqui, não só na tela, para a regra valer em qualquer chamada.
    if (!emailDominioPermitido(email)) return MSG_DOMINIO_NAO_PERMITIDO;

    const normalizedName = (name || '').trim().toUpperCase();

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.toLowerCase(),
        password: password || 'ten123',
        options: {
          data: {
            name: normalizedName,
            cargo: (cargo || '').trim(),
            sector_id
          }
        }
      });

      if (error) {
        return error.message;
      }

      if (!data.user) {
        return 'Falha ao criar cadastro.';
      }

      // Desconectar o usuário imediatamente para evitar login automático do Supabase
      await supabase.auth.signOut();

      this.logActivity('sistema', 'Autenticação', 'Solicitação de Cadastro', `Novo usuário ${name} (${email}) aguardando aprovação.`);
      this.notifyAndreNewUser(name, email);
      return 'sucesso';
    } catch (err: any) {
      console.error('Falha ao registrar usuário no Supabase:', err);
      return 'Erro interno de comunicação com o banco de dados.';
    }
  }

  public async logout(): Promise<void> {
    const user = this.getCurrentUser();
    if (user) {
      this.logActivity(user.id, 'Autenticação', 'Logout', `Usuário ${user.name} efetuou logout.`);
    }
    this.cache.delete(this.currentUserKey);
    await idbDel(this.currentUserKey).catch(err => {
      console.warn('Não foi possível remover o usuário atual do IndexedDB.', err);
    });
    // Fotos guardadas para os PDFs não ficam para o próximo usuário do aparelho.
    // Import dinâmico: o módulo das fotos traz o pdf-lib, que não precisa
    // entrar no pacote inicial só por causa do logout.
    await import('../lib/pdfExport/fotosPdf')
      .then(m => m.limparCacheFotosPdf())
      .catch(err => console.warn('Não foi possível limpar as fotos guardadas para PDF.', err));
    if (supabase) {
      await supabase.auth.signOut().catch(err => {
        console.error('Erro no signOut do Supabase:', err);
      });
    }
  }

  public async resetPasswordForEmail(email: string): Promise<string> {
    if (!supabase) return 'Supabase não inicializado';
    try {
      // O GoTrue/Supabase Auth rejeita redirectTo contendo fragmentos com hash (#).
      // Usamos a origem base; o Supabase anexa automaticamente os tokens no hash (#access_token=...&type=recovery).
      const redirectTo = `${window.location.origin}/`;
      const { error } = await supabase.auth.resetPasswordForEmail(email.toLowerCase(), {
        redirectTo
      });
      if (error) {
        return error.message;
      }
      return 'sucesso';
    } catch (err: any) {
      console.error('Erro ao solicitar recuperação de senha:', err);
      return 'Erro de comunicação com o servidor.';
    }
  }

  public getCurrentUser(): Profile | null {
    const user = this.getStorageItem<Profile | null>(this.currentUserKey, null);
    if (user && (user.status === 'pendente' || user.status === 'inativo')) {
      this.cache.delete(this.currentUserKey);
      idbDel(this.currentUserKey).catch(() => {});
      return null;
    }
    return user;
  }

  public setCurrentUser(user: Profile | null): void {
    if (user) {
      this.setStorageItem(this.currentUserKey, user);
    } else {
      this.cache.delete(this.currentUserKey);
      idbDel(this.currentUserKey).catch(err => {
        console.warn('Não foi possível remover o usuário atual do IndexedDB.', err);
      });
    }
  }

  public switchUser(userId: string): Profile | null {
    const users = this.getStorageItem<Profile[]>(this.profilesKey, []);
    const user = users.find(u => u.id === userId);
    if (user) {
      this.setStorageItem(this.currentUserKey, user);
      this.logActivity(user.id, 'Autenticação', 'Alternar Usuário', `Alternou para o perfil de ${user.name}.`);
      return user;
    }
    return null;
  }

  // Profiles & RBAC Management
  public getProfiles(): Profile[] {
    return this.getStorageItem<Profile[]>(this.profilesKey, []);
  }

  public updateProfileStatus(userId: string, status: 'ativo' | 'inativo', roles: Role[]): void {
    const users = this.getStorageItem<Profile[]>(this.profilesKey, []);
    const idx = users.findIndex(u => u.id === userId);
    if (idx !== -1) {
      const oldStatus = users[idx].status;
      users[idx].status = status;
      users[idx].roles = roles;
      this.setStorageItem(this.profilesKey, users);

      const actingUser = this.getCurrentUser();
      this.logActivity(
        actingUser?.id || 'admin', 
        'Administração', 
        'Editar Perfil', 
        `Perfil de ${users[idx].name} alterado para status ${status} com papéis [${roles.join(', ')}].`
      );

      // Create notification
      this.createNotification(
        userId, 
        'Status do Perfil Atualizado', 
        `Seu acesso foi alterado para ${status.toUpperCase()} e seus papéis foram definidos como: ${roles.join(', ')}.`, 
        'info'
      );

      // If updating currently logged in user, refresh local storage session
      if (actingUser && actingUser.id === userId) {
        this.setStorageItem(this.currentUserKey, users[idx]);
      }
    }
  }

  public async updatePageAccess(userId: string, pageId: string, allowed: boolean | null): Promise<void> {
    const users = this.getStorageItem<Profile[]>(this.profilesKey, []);
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return;

    const current = { ...(users[idx].page_access || {}) };
    if (allowed === null) {
      delete current[pageId];
    } else {
      current[pageId] = allowed;
    }
    users[idx].page_access = current;
    this.setStorageItem(this.profilesKey, users);

    const actingUser = this.getCurrentUser();
    this.logActivity(
      actingUser?.id || 'admin',
      'Administração',
      'Editar Módulos de Acesso',
      `Acesso de ${users[idx].name} à página "${pageId}" alterado para ${allowed === null ? 'padrão do perfil' : (allowed ? 'liberado' : 'bloqueado')}.`
    );

    if (actingUser && actingUser.id === userId) {
      this.setStorageItem(this.currentUserKey, users[idx]);
    }

    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const { error } = await supabase
      .from('core_perfis')
      .update({ page_access: current })
      .eq('id', userId);
    if (error) throw error;
  }

  // Restaura o override de acesso do usuário inteiro de uma vez (page_access = {}),
  // com um único UPDATE no Supabase. Evita a race condition de disparar N updates
  // paralelos (um por página) na mesma coluna JSON, cuja ordem de conclusão não é
  // garantida e podia deixar o remoto com um snapshot intermediário em vez de {}.
  public async resetAllPageAccess(userId: string): Promise<void> {
    const users = this.getStorageItem<Profile[]>(this.profilesKey, []);
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return;

    users[idx].page_access = {};
    this.setStorageItem(this.profilesKey, users);

    const actingUser = this.getCurrentUser();
    this.logActivity(
      actingUser?.id || 'admin',
      'Administração',
      'Editar Módulos de Acesso',
      `Acesso de ${users[idx].name} restaurado ao padrão do perfil em todas as páginas.`
    );

    if (actingUser && actingUser.id === userId) {
      this.setStorageItem(this.currentUserKey, users[idx]);
    }

    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const { error } = await supabase
      .from('core_perfis')
      .update({ page_access: {} })
      .eq('id', userId);
    if (error) throw error;
  }

  // Substitui o page_access inteiro do usuário de uma vez (um único UPDATE),
  // usado ao espelhar os módulos de acesso de outro usuário.
  public async replacePageAccess(userId: string, pageAccess: Record<string, boolean>, origemNome: string): Promise<void> {
    const users = this.getStorageItem<Profile[]>(this.profilesKey, []);
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return;

    users[idx].page_access = { ...pageAccess };
    this.setStorageItem(this.profilesKey, users);

    const actingUser = this.getCurrentUser();
    this.logActivity(
      actingUser?.id || 'admin',
      'Administração',
      'Editar Módulos de Acesso',
      `Módulos de acesso de ${users[idx].name} espelhados de ${origemNome}.`
    );

    if (actingUser && actingUser.id === userId) {
      this.setStorageItem(this.currentUserKey, users[idx]);
    }

    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const { error } = await supabase
      .from('core_perfis')
      .update({ page_access: pageAccess })
      .eq('id', userId);
    if (error) throw error;
  }

  /**
   * Atualiza os overrides de módulos de acesso para múltiplos usuários simultaneamente.
   * `updates` contém as páginas e seus respectivos estados (`true`, `false`, ou `null` para restaurar padrão).
   */
  public async updateBulkPageAccess(userIds: string[], updates: Record<string, boolean | null>): Promise<void> {
    if (userIds.length === 0 || Object.keys(updates).length === 0) return;

    const users = this.getStorageItem<Profile[]>(this.profilesKey, []);
    const actingUser = this.getCurrentUser();

    for (const userId of userIds) {
      const idx = users.findIndex(u => u.id === userId);
      if (idx === -1) continue;

      const current = { ...(users[idx].page_access || {}) };
      for (const [pageId, allowed] of Object.entries(updates)) {
        if (allowed === null) {
          delete current[pageId];
        } else {
          current[pageId] = allowed;
        }
      }
      users[idx].page_access = current;

      if (actingUser && actingUser.id === userId) {
        this.setStorageItem(this.currentUserKey, users[idx]);
      }

      if (supabase) {
        await supabase
          .from('core_perfis')
          .update({ page_access: current })
          .eq('id', userId);
      }
    }

    this.setStorageItem(this.profilesKey, users);
    this.logActivity(
      actingUser?.id || 'admin',
      'Administração',
      'Edição em Massa de Módulos de Acesso',
      `Módulos de acesso atualizados em lote para ${userIds.length} usuário(s).`
    );
  }

  public hasPermission(user: Profile, module: string, action: string): boolean {
    if (user.roles.includes('admin')) return true;

    // RBAC mapping based on spec
    const rolePermissions: Record<Role, string[]> = {
      admin: ['*'],
      visualizador: [
        'materiais.visualizar', 
        'solicitacoes.visualizar_proprias'
      ],
      solicitante: [
        'materiais.visualizar',
        'solicitacoes.criar',
        'solicitacoes.visualizar_proprias'
      ],
      // O que separa o requisitante do solicitante: opera a fila coletiva —
      // vê e responde todas as solicitações abertas, não só as próprias.
      requisitante: [
        'materiais.visualizar',
        'solicitacoes.criar',
        'solicitacoes.visualizar_proprias',
        'solicitacoes.visualizar_todas',
        'solicitacoes.responder'
      ],
      gestor: [
        'materiais.visualizar', 
        'solicitacoes.criar', 
        'solicitacoes.visualizar_proprias',
        'compras.aprovar_setor', 
        'compras.visualizar_setor'
      ],
      comprador: [
        'materiais.visualizar',
        'solicitacoes.criar',
        'solicitacoes.visualizar_proprias',
        'compras.vincular_rm',
        'sap.visualizar_painel',
        'sap.editar_campos_comprador',
        'cadastro_sap.atender',
        'sap.fornecedores',
        'almoxarifado.visualizar'
      ],
      coordenador_suprimentos: [
        'materiais.visualizar', 
        'solicitacoes.criar', 
        'solicitacoes.visualizar_proprias',
        'sap.visualizar_painel', 
        'sap.editar_campos_comprador', 
        'sap.editar_todos_grupos', 
        'sap.importar', 
        'sap.dashboards', 
        'sap.gerenciar_grupos',
        'sap.exportar',
        'cadastro_sap.atender',
        'sap.fornecedores',
        'almoxarifado.visualizar'
      ],
      atendente: [
        'materiais.visualizar', 
        'solicitacoes.criar', 
        'solicitacoes.visualizar_proprias',
        'chamados.atender_setor'
      ],
      pendente: []
    };

    const permString = `${module}.${action}`;
    
    // Combine all user roles permissions
    const userPerms = user.roles.flatMap(role => rolePermissions[role] || []);
    return userPerms.includes('*') || userPerms.includes(permString);
  }

  // Sectors Management
  public getSectors(): Sector[] {
    const stored = this.getStorageItem<Sector[]>(this.sectorsKey, INITIAL_SECTORS) || [];
    const storedNames = new Set(stored.map(s => s.name.trim().toLowerCase()));
    const missing = INITIAL_SECTORS.filter(s => !storedNames.has(s.name.trim().toLowerCase()));
    let list = stored;
    if (missing.length > 0) {
      list = [...stored, ...missing];
      this.setStorageItem(this.sectorsKey, list);
    }
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  public updateSector(sectorId: string, isSupport: boolean, helpdeskEnabled: boolean): void {
    const sectors = this.getSectors();
    const idx = sectors.findIndex(s => s.id === sectorId);
    if (idx !== -1) {
      sectors[idx].is_support = isSupport;
      sectors[idx].helpdesk_enabled = helpdeskEnabled;
      this.setStorageItem(this.sectorsKey, sectors);

      const user = this.getCurrentUser();
      this.logActivity(user?.id || 'admin', 'Administração', 'Editar Setor', `Setor ${sectors[idx].name} editado (Suporte: ${isSupport}, Helpdesk: ${helpdeskEnabled}).`);
    }
  }

  // Activity Logging
  public logActivity(userId: string, module: string, action: string, details: string): void {
    const logs = this.getStorageItem<ActivityLog[]>(this.logsKey, []);
    const userProfile = this.getProfiles().find(u => u.id === userId);
    
    const newLog: ActivityLog = {
      id: 'l_' + Math.random().toString(36).substr(2, 9),
      user_id: userId,
      user_name: userProfile ? userProfile.name : (userId === 'sistema' ? 'SISTEMA' : 'Anônimo'),
      email: userProfile ? userProfile.email : '',
      module,
      action,
      details,
      created_at: new Date().toISOString()
    };
    logs.unshift(newLog);
    this.setStorageItem(this.logsKey, logs.slice(0, 500)); // Cap logs to last 500 entries
  }

  public getActivityLogs(): ActivityLog[] {
    return this.getStorageItem<ActivityLog[]>(this.logsKey, []);
  }

  // Buyer Groups
  public getBuyerGroups(): UserBuyerGroup[] {
    return this.getStorageItem<UserBuyerGroup[]>(this.buyerGroupsKey, []);
  }

  // Cadastro de compradores por grupo de compras SAP (grupo_compras, nome,
  // login SAP e e-mail do usuário SISTEN correspondente). Fonte primária para
  // rotear notificações de mensagens ao comprador responsável pelo grupo.
  public getCompradores(): CompradorInfo[] {
    const list = this.getStorageItem<CompradorInfo[]>(this.compradoresKey, [
      { grupo_compras: '314', nome_comprador: 'Comprador 314' },
      { grupo_compras: '358', nome_comprador: 'Comprador 358' },
      { grupo_compras: '447', nome_comprador: 'Comprador 447' },
      { grupo_compras: '575', nome_comprador: 'Comprador 575' },
      { grupo_compras: '602', nome_comprador: 'Jamille' },
      { grupo_compras: '610', nome_comprador: 'Giulia' }
    ]);
    let filteredList = list.filter(c => c.grupo_compras !== '588' && c.grupo_compras !== '602');
    if (!filteredList.some(c => c.grupo_compras === '610')) {
      filteredList.push({ grupo_compras: '610', nome_comprador: 'Giulia' });
    }
    if (filteredList.length !== list.length || !list.some(c => c.grupo_compras === '610')) {
      this.setStorageItem(this.compradoresKey, filteredList);
    }
    return filteredList;
  }

  // Pedidos de priorização feitos sobre itens de compra (Rastreio Compras),
  // todos os registros (histórico completo, não só o mais recente por RI).
  public getRastreioPrioridades(): RastreioPrioridade[] {
    return this.getStorageItem<RastreioPrioridade[]>(this.prioridadesKey, []);
  }

  // Chegadas físicas registradas pelo almoxarifado para itens sem MIGO
  // (ver db/sql/tables/almoxarifado_chegadas.sql). Uma linha por `ri`.
  public getAlmoxarifadoChegadas(): AlmoxarifadoChegada[] {
    return this.getStorageItem<AlmoxarifadoChegada[]>(this.chegadasAlmoxarifadoKey, []);
  }

  // Indexado por `ri_po` (item de RM + pedido): a chegada é do pedido, então
  // dois POs do mesmo item chegam — e são marcados — separadamente. Linhas
  // gravadas antes da quebra por PO caem no fallback `<ri>-SEM-PO`.
  public getAlmoxarifadoChegadasMap(): Map<string, AlmoxarifadoChegada> {
    return new Map(this.getAlmoxarifadoChegadas().map(c => [c.ri_po || `${c.ri}-SEM-PO`, c]));
  }

  public getBuyerGroupsForUser(userId: string): UserBuyerGroup[] {
    return this.getBuyerGroups().filter(bg => bg.user_id === userId);
  }

  public updateBuyerGroups(userId: string, groups: string[], primaryGroup: string): void {
    let allGroups = this.getBuyerGroups();
    
    // Filter out user's current groups
    allGroups = allGroups.filter(bg => bg.user_id !== userId);
    
    // Add new ones
    groups.forEach((g, idx) => {
      allGroups.push({
        id: `bg_${userId}_${idx}`,
        user_id: userId,
        group_code: g,
        is_primary: g === primaryGroup
      });
    });

    this.setStorageItem(this.buyerGroupsKey, allGroups);
    const actingUser = this.getCurrentUser();
    const userProfile = this.getProfiles().find(u => u.id === userId);
    this.logActivity(
      actingUser?.id || 'admin', 
      'Suprimentos', 
      'Grupos de Compras', 
      `Associou o comprador ${userProfile?.name} aos grupos [${groups.join(', ')}] sendo ${primaryGroup} o principal.`
    );
  }

  // Materials full-text and filters
  public getMaterials(): Material[] {
    return this.getStorageItem<Material[]>(this.materialsKey, []);
  }

  public searchMaterials(query: string, category: string, company: string, onlyFavorites: boolean, userId: string): Material[] {
    let list = this.getMaterials().filter(m => m.is_active);
    
    if (category && category !== 'Todas') {
      list = list.filter(m => m.category === category);
    }
    
    if (company && company !== 'Todas') {
      list = list.filter(m => m.company === company || m.company === 'AMBAS');
    }

    if (onlyFavorites) {
      const favorites = this.getFavorites(userId);
      list = list.filter(m => favorites.includes(m.material_code));
    }

    if (query) {
      // Split query by whitespace, filter items that contain all chunks (AND operation as requested)
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      list = list.filter(m => {
        const fullText = `${m.material_code} ${m.description} ${m.technical_text || ''}`.toLowerCase();
        return terms.every(term => fullText.includes(term));
      });
    }

    return list;
  }

  public toggleFavorite(userId: string, materialCode: string): void {
    const favs = this.getFavorites(userId);
    const idx = favs.indexOf(materialCode);
    if (idx !== -1) {
      favs.splice(idx, 1);
    } else {
      favs.push(materialCode);
    }
    const key = `${this.favoritesKey}_${userId}`;
    this.setStorageItem(key, favs);
  }

  public getFavorites(userId: string): string[] {
    const key = `${this.favoritesKey}_${userId}`;
    return this.getStorageItem<string[]>(key, []);
  }

  // PostgREST limita cada select a um máximo de linhas (geralmente 1000) mesmo sem
  // filtro. Para tabelas grandes (catálogo de materiais com 180k+ linhas) é preciso
  // paginar com .range() até esgotar os resultados.
  // `orderCol`: chave (idealmente única) usada para ordenar antes de paginar.
  // Sem ORDER BY o Postgres não garante ordem estável entre requests .range()
  // separados — em tabelas com mais de uma página (>1000 linhas) isso pode
  // pular ou repetir linhas entre uma página e outra. Passe a PK (ou coluna
  // única equivalente) sempre que a tabela tiver mais de ~1000 linhas.
  private async fetchAllFromTable<T>(
    table: string,
    selectCols: string = '*',
    pageSize = 1000,
    filterFn?: (query: any) => any,
    orderCol?: string
  ): Promise<T[]> {
    const allRows: T[] = [];
    let from = 0;
    while (true) {
      let query = supabase.from(table).select(selectCols);
      if (filterFn) {
        query = filterFn(query);
      }
      if (orderCol) {
        query = query.order(orderCol, { ascending: true });
      }
      const { data, error } = await query.range(from, from + pageSize - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...(data as T[]));
      if (data.length < pageSize) break;
      from += pageSize;
    }
    return allRows;
  }

  /**
   * Como `fetchAllFromTable`, mas pagina pela chave (`chave > último`) em vez
   * de OFFSET — ver lib/paginacaoChave.ts. `chave` precisa ser única, não nula
   * e indexada (ex.: `id`).
   */
  private async fetchAllPorChave<T>(table: string, chave: string, filterFn?: (query: any) => any): Promise<T[]> {
    const sb = supabase as any;
    return buscarPorChave<T>((depois, limite) => {
      let query = sb.from(table).select('*');
      if (filterFn) query = filterFn(query);
      if (depois !== null) query = query.gt(chave, depois);
      return query.order(chave, { ascending: true }).limit(limite);
    }, (linha: any) => linha[chave]);
  }

  /**
   * Requisições de 2026 lidas da cópia pronta da view
   * (`sap_requisicoes_enriquecidas_sync`), pela chave `ri_po`.
   *
   * Os importadores releem as requisições logo depois de gravar, que é quando
   * o banco está mais carregado. Ler a view ali (OFFSET, ~10 MB reordenados
   * por página) foi a consulta que mais pesou no minuto anterior à queda de
   * 24/11. A cópia é atualizada no fim de `refresh_sap_requisicoes_po`, que
   * todos os importadores chamam antes de reler: a ME5A direto e a
   * ZL0132/ME2L via `refresh_historico_pedidos`.
   */
  private baixarRequisicoesEnriquecidas(): Promise<any[]> {
    return this.fetchAllPorChave<any>('sap_requisicoes_enriquecidas_sync', 'ri_po', q => q.gte('data_da_solicitacao', '2026-01-01'));
  }

  /**
   * `vw_historico_pedidos` inteira (~62 mil linhas). Não tem coluna única
   * simples — a chave é material + fornecedor + CNPJ + pedido —, então pagina
   * pelo `material` (índice da MV) fechando cada página no fim de um material.
   * Antes ia por OFFSET e sem ORDER BY: a última página custava 286 ms (pela
   * chave, 9 ms) e a ordem entre páginas não era garantida.
   */
  private async baixarHistoricoPedidos(): Promise<HistoricoPedidoView[]> {
    const view = 'vw_historico_pedidos';
    const sb = supabase as any;
    const doGrupo = (montar: (q: any) => any) => buscarTudo<HistoricoPedidoView>((de, ate) =>
      montar(sb.from(view).select('*'))
        .order('cod_forn', { ascending: true, nullsFirst: false })
        .order('cnpj', { ascending: true, nullsFirst: false })
        .order('doc_compra', { ascending: true, nullsFirst: false })
        .range(de, ate));
    const comMaterial = await buscarPorGrupo<HistoricoPedidoView>({
      paginaDesde: (desde, inclusivo, limite) => {
        let query = sb.from(view).select('*').not('material', 'is', null);
        if (desde !== null) query = inclusivo ? query.gte('material', desde) : query.gt('material', desde);
        return query.order('material', { ascending: true }).limit(limite);
      },
      grupoInteiro: (material) => doGrupo((q) => q.eq('material', material)),
      chave: (linha) => String(linha.material),
    });
    const semMaterial = await doGrupo((q) => q.is('material', null));
    return [...comMaterial, ...semMaterial];
  }

  public async importMaterials(
    materials: Omit<Material, 'id' | 'is_active' | 'created_at'>[],
    filename?: string,
    onProgress?: (progress: number, message?: string) => void
  ): Promise<{ read: number; inserted: number; updated: number; deactivated: number; syncFailed: number }> {
    const user = this.getCurrentUser();
    // Deduplica por material_code (última ocorrência prevalece)
    const dedupedMaterials = new Map<string, Omit<Material, 'id' | 'is_active' | 'created_at'>>();
    materials.forEach(m => {
      if (m.material_code) dedupedMaterials.set(m.material_code, m);
    });

    const itemsToImport = Array.from(dedupedMaterials.values());
    let inserted = 0;
    let updated = 0;
    let syncFailed = 0;

    // A importação é autorizada pela RLS a partir do usuário autenticado
    // (admin ou coordenador de suprimentos). Não use o cliente de serviço,
    // que pode não existir no browser e não carrega a sessão do usuário.
    const client = supabase;
    const BATCH_SIZE = 1000;
    const totalBatches = Math.ceil(itemsToImport.length / BATCH_SIZE);

    for (let i = 0; i < itemsToImport.length; i += BATCH_SIZE) {
      const chunk = itemsToImport.slice(i, i + BATCH_SIZE);
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;

      if (onProgress) {
        const pct = Math.round((i / itemsToImport.length) * 85);
        onProgress(pct, `Importando materiais ZL0169 no Supabase (lote ${batchNum}/${totalBatches})...`);
      }

      try {
        const codes = chunk.map(c => c.material_code);

        // 1. Busca registros existentes para preservar o que já foi cadastrado (ex: technical_text, created_at, id)
        let existingMap = new Map<string, any>();
        if (client) {
          const { data: existingRows } = await client
            .from('sap_zl0169_162_catalogo')
            .select('id, material_code, technical_text, created_at')
            .in('material_code', codes);

          existingMap = new Map((existingRows || []).map((r: any) => [r.material_code, r]));
        }

        const normalizeDateForDb = (val: any): string | null => {
          if (!val) return null;
          const s = String(val).trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
          if (/^\d{4,5}(\.\d+)?$/.test(s)) {
            const num = Number(s);
            if (!isNaN(num) && num > 1000 && num < 100000) {
              const d = new Date(Math.round((num - 25569) * 86400 * 1000));
              if (!isNaN(d.getTime())) {
                return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
              }
            }
          }
          return null;
        };

        // 2. Prepara batch completo com ID e todos os 26 campos SAP
        const batch = chunk.map(m => {
          const prev = existingMap.get(m.material_code);
          return {
            id: prev?.id || ('m_' + Math.random().toString(36).substr(2, 9)),
            material_code: m.material_code,
            description: m.description,
            technical_text: sanitizeTechnicalText(m.technical_text || prev?.technical_text) || null,
            category: m.category || getAutoCategory(m.description),
            company: m.company || 'TEN2',
            unit: m.unit || 'UN',
            centro: m.centro || null,
            eliminacao: m.eliminacao || null,
            elim_nivel_centro: m.elim_nivel_centro || null,
            status_geral: m.status_geral || null,
            status_centro: m.status_centro || null,
            modificado_por: m.modificado_por || null,
            tipo_material: m.tipo_material || null,
            tipo_material_desc: m.tipo_material_desc || null,
            codigo_controle: m.codigo_controle || null,
            categoria_item: m.categoria_item || null,
            indicador_s: m.indicador_s || null,
            grupo_mercadoria_codigo: m.grupo_mercadoria_codigo || null,
            grupo_mercadoria_desc: m.grupo_mercadoria_desc || null,
            denominacao: m.denominacao || null,
            material_basico: m.material_basico || null,
            classe_fiscal: m.classe_fiscal || null,
            unidade_medida_alt: m.unidade_medida_alt || null,
            classe_avaliacao: m.classe_avaliacao || null,
            numero_pf: m.numero_pf || null,
            idioma: m.idioma || null,
            pais: m.pais || null,
            criado_em: normalizeDateForDb(m.criado_em),
            ultima_modificacao: normalizeDateForDb(m.ultima_modificacao),
            is_active: true,
            created_at: prev?.created_at || new Date().toISOString(),
            imported_at: new Date().toISOString()
          };
        });

        if (client) {
          const { error: upsertErr } = await client
            .from('sap_zl0169_162_catalogo')
            .upsert(batch, { onConflict: 'material_code' });

          if (upsertErr) throw upsertErr;
        }

        const newCount = batch.filter(b => !existingMap.has(b.material_code)).length;
        inserted += newCount;
        updated += (batch.length - newCount);
      } catch (err) {
        syncFailed += chunk.length;
        console.error(`Falha ao sincronizar lote de materiais ZL0169 com o Supabase:`, err);
      }
    }

    if (onProgress) {
      onProgress(92, 'Sincronizando cache local e versão do dataset...');
    }

    // Limpa cache de busca em memória
    limparCacheBusca();

    // Atualiza cache local parcial se houver itens no localStorage
    try {
      const localMaterials = this.getStorageItem<Material[]>(this.materialsKey, []);
      if (localMaterials && localMaterials.length > 0) {
        const itemMap = new Map(itemsToImport.map(it => [it.material_code, it]));
        const nextLocal = localMaterials.map(m => {
          const incoming = itemMap.get(m.material_code);
          if (incoming) {
            return {
              ...m,
              ...incoming,
              is_active: true
            };
          }
          return m;
        });
        this.setStorageItem(this.materialsKey, nextLocal);
      }
    } catch (err) {
      console.warn('Não foi possível atualizar o cache local de materiais:', err);
    }

    // Sincroniza log de importação no Supabase
    try {
      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ZL0169',
        user_name: user?.name || 'Sistema',
        filename: filename || 'export_zl0169.xlsx',
        records_read: materials.length,
        records_inserted: inserted,
        records_updated: updated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: [],
        columns_new: [],
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: [],
        created_at: new Date().toISOString()
      };
      if (client) {
        await client.from('ops_importacoes').insert(logObj);
      }
      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs.slice(0, 50));
    } catch (logErr) {
      console.warn('Erro ao inserir log de importação ZL0169:', logErr);
    }

    // Incrementa a versão do dataset para que os demais clientes rebaixem o catálogo
    await this.bumpDatasetVersion('materials', itemsToImport.length);

    this.logActivity(
      user?.id || 'admin',
      'Catálogo SAP',
      'Importar ZL0169',
      `Importou ZL0169 (${filename || 'planilha'}). Lidos: ${materials.length}, Inseridos: ${inserted}, Atualizados: ${updated}, Falhas de sync: ${syncFailed}.`
    );

    if (onProgress) {
      onProgress(100, 'Importação ZL0169 concluída com sucesso!');
    }

    return { read: materials.length, inserted, updated, deactivated: 0, syncFailed };
  }

  /**
   * Importação de Textos Técnicos / Longos do SAP (Transação ZL0162).
   * Vincula pelo código do material na tabela materials e atualiza a coluna technical_text.
   */
  public async importZL0162(
    items: { material_code: string; technical_text: string; description?: string }[],
    filename?: string,
    onProgress?: (progress: number, message?: string) => void
  ): Promise<{ read: number; updated: number; notFound: number; syncFailed: number }> {
    const user = this.getCurrentUser();
    let updated = 0;
    let notFound = 0;
    let syncFailed = 0;

    // Deduplica por material_code preservando o último texto não vazio
    const dedupedMap = new Map<string, { material_code: string; technical_text: string }>();
    items.forEach(it => {
      const code = String(it.material_code || '').trim();
      const tech = sanitizeTechnicalText(it.technical_text);
      if (!code) return;
      if (!dedupedMap.has(code) || tech) {
        dedupedMap.set(code, { material_code: code, technical_text: tech });
      }
    });

    // A RPC valida o papel do usuário autenticado; use o cliente de sessão.
    const client = supabase;
    const itemsToUpdate = Array.from(dedupedMap.values());
    const BATCH_SIZE = 2000;
    const totalBatches = Math.ceil(itemsToUpdate.length / BATCH_SIZE);

    for (let i = 0; i < itemsToUpdate.length; i += BATCH_SIZE) {
      const batch = itemsToUpdate.slice(i, i + BATCH_SIZE);
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;

      if (onProgress) {
        const pct = Math.round((i / itemsToUpdate.length) * 88);
        onProgress(pct, `Atualizando textos técnicos ZL0162 no Supabase (lote ${batchNum}/${totalBatches})...`);
      }

      try {
        if (client) {
          const { data, error } = await client.rpc('atualizar_textos_tecnicos_zl0162', {
            p_itens: batch
          });

          if (error) throw error;
          if (data) {
            updated += Number(data.atualizados || 0);
            notFound += Number(data.nao_encontrados || 0);
          }
        }
      } catch (err) {
        console.error(`Erro ao atualizar lote ${batchNum} da ZL0162 no Supabase:`, err);
        syncFailed += batch.length;
      }
    }

    if (onProgress) {
      onProgress(94, 'Sincronizando cache local e versão do dataset...');
    }

    // Limpa cache de busca em memória
    limparCacheBusca();

    // Atualiza cache local se houver
    try {
      const localMaterials = this.getStorageItem<Material[]>(this.materialsKey, []);
      if (localMaterials && localMaterials.length > 0) {
        const itemMap = new Map(itemsToUpdate.map(it => [it.material_code, it.technical_text]));
        let localUpdated = 0;
        const nextLocal = localMaterials.map(m => {
          if (itemMap.has(m.material_code)) {
            localUpdated++;
            return {
              ...m,
              technical_text: itemMap.get(m.material_code) || m.technical_text
            };
          }
          return m;
        });
        if (localUpdated > 0) {
          this.setStorageItem(this.materialsKey, nextLocal);
        }
      }
    } catch (e) {
      console.warn('Erro ao atualizar cache local de materiais para ZL0162:', e);
    }

    // Sincroniza log de importação no Supabase
    try {
      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ZL0162',
        user_name: user?.name || 'Sistema',
        filename: filename || 'export_zl0162.xlsx',
        records_read: items.length,
        records_inserted: 0,
        records_updated: updated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: [],
        columns_new: [],
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: [],
        created_at: new Date().toISOString()
      };
      if (supabase) {
        await supabase.from('ops_importacoes').insert(logObj);
      }
      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs.slice(0, 50));
    } catch (logErr) {
      console.warn('Erro ao inserir log de importação ZL0162:', logErr);
    }

    // Incrementa versão do dataset
    try {
      await this.bumpDatasetVersion('materials');
    } catch (e) {
      console.warn('Falha ao atualizar dataset_version para materials:', e);
    }

    // Registra log de auditoria
    this.logActivity(
      user?.id || 'admin',
      'Catálogo SAP',
      'Importar ZL0162',
      `Importou ZL0162 (${filename || 'planilha'}). Lidos: ${items.length}, Atualizados no catálogo: ${updated}, Não encontrados: ${notFound}, Falhas de sync: ${syncFailed}.`
    );

    if (onProgress) {
      onProgress(100, 'Atualização de textos técnicos (ZL0162) concluída!');
    }

    return { read: items.length, updated, notFound, syncFailed };
  }

  /**
   * Obtém os maiores códigos de material cadastrados no Supabase para as 2 faixas
   * do SAP (padrão de 7 dígitos e longo de 18 dígitos iniciados em 100000),
   * além do total de itens e última inclusão.
   */
  public async getCatalogCodeStats(): Promise<{
    maxStandard7d: string | null;
    maxLong18d: string | null;
    maxAsset4: string | null;
    totalMaterials: number;
    lastCreatedAt: string | null;
  }> {
    try {
      const { data: bruto, error } = await supabase.rpc('obter_maiores_codigos_catalogo');
      // A RPC devolve json; o tipo gerado é Json genérico.
      const data = bruto as {
        max_padrao_7d?: string | null;
        max_longo_18d?: string | null;
        max_ativo_4?: string | null;
        total_materiais?: number;
        ultimo_cadastro?: string | null;
      } | null;
      if (!error && data) {
        return {
          maxStandard7d: data.max_padrao_7d || null,
          maxLong18d: data.max_longo_18d || null,
          maxAsset4: data.max_ativo_4 || null,
          totalMaterials: data.total_materiais || 0,
          lastCreatedAt: data.ultimo_cadastro || null,
        };
      }
      if (error) {
        console.warn('RPC obter_maiores_codigos_catalogo retornou erro, usando fallback direto:', error);
      }
    } catch (err) {
      console.warn('Falha ao chamar RPC obter_maiores_codigos_catalogo; usando fallback:', err);
    }

    // Fallback caso a RPC não esteja disponível
    try {
      const [standardRes, longRes, assetRes, countRes] = await Promise.all([
        supabase
          .from('sap_zl0169_162_catalogo')
          .select('material_code')
          .gte('material_code', '1000000')
          .lt('material_code', '2000000')
          .order('material_code', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('sap_zl0169_162_catalogo')
          .select('material_code')
          .gte('material_code', '100000000000000000')
          .like('material_code', '100000%')
          .order('material_code', { ascending: false })
          .limit(1)
          .maybeSingle(),
        // Ativos: 5 dígitos começando em 4 (40000–49999)
        supabase
          .from('sap_zl0169_162_catalogo')
          .select('material_code')
          .gte('material_code', '40000')
          .lt('material_code', '50000')
          .like('material_code', '_____')
          .order('material_code', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('sap_zl0169_162_catalogo')
          .select('id', { count: 'exact', head: true }),
      ]);

      return {
        maxStandard7d: standardRes.data?.material_code || null,
        maxLong18d: longRes.data?.material_code || null,
        maxAsset4: assetRes.data?.material_code || null,
        totalMaterials: countRes.count || 0,
        lastCreatedAt: null,
      };
    } catch (err) {
      console.error('Erro no fallback de estatísticas de códigos do catálogo:', err);
      return {
        maxStandard7d: null,
        maxLong18d: null,
        maxAsset4: null,
        totalMaterials: 0,
        lastCreatedAt: null,
      };
    }
  }

  // Notifications
  public notifyAndreNewUser(userName: string, userEmail: string): void {
    const profiles = this.getProfiles();
    // Procura por perfis correspondentes a André (por nome ou email)
    const andreUsers = profiles.filter(
      u => u.name.toLowerCase().includes('andre') || u.email.toLowerCase().includes('andre')
    );
    
    // Se não encontrar perfil específico com 'andre', notifica usuários admin como fallback
    const targets = andreUsers.length > 0 ? andreUsers : profiles.filter(u => u.roles.includes('admin'));
    const uniqueIds = Array.from(new Set(targets.map(u => u.id)));

    uniqueIds.forEach(userId => {
      this.createNotification(
        userId,
        'Novo Cadastro no Sistema',
        `O usuário ${userName} (${userEmail}) realizou um novo cadastro no sistema e aguarda aprovação.`,
        'info'
      );
    });
  }

  // Destinatários de notificação de Cadastro SAP: role coordenador_suprimentos/
  // comprador (regra atual) somado aos usuários marcados manualmente como
  // aprovador de Cadastro SAP — aditivo, deduplicado por id.
  private getCadastroSapNotificationRecipients(): Profile[] {
    const all = this.getProfiles();
    const byId = new Map<string, Profile>();
    all
      .filter(u => u.roles.includes('coordenador_suprimentos') || u.roles.includes('comprador') || u.aprovador_cadastro_sap || canAccessPage(u, 'sup_cadastros_sap'))
      .forEach(u => byId.set(u.id, u));
    return Array.from(byId.values());
  }

  // Destinatários do aviso "tem demanda no Abrir RM": quem enxerga a tela de
  // Abrir RM (admin, comprador, coordenador de suprimentos e qualquer usuário
  // com a página liberada — tipicamente o almoxarifado). Deduplicado por id.
  private getAbrirRmNotificationRecipients(): Profile[] {
    const byId = new Map<string, Profile>();
    this.getProfiles()
      .filter(u => canAccessPage(u, 'almox_abrir_rm'))
      .forEach(u => byId.set(u.id, u));
    return Array.from(byId.values());
  }

  public createNotification(userId: string, title: string, description: string, type: Notification['type'], reqId?: string, reqNo?: string): void {
    const notifications = this.getStorageItem<Notification[]>(this.notificationsKey, []);
    const newNotif: Notification = {
      id: 'n_' + Math.random().toString(36).substr(2, 9),
      user_id: userId,
      title,
      description,
      type,
      is_read: false,
      request_id: reqId,
      request_number: reqNo,
      created_at: new Date().toISOString()
    };
    notifications.unshift(newNotif);
    this.setStorageItem(this.notificationsKey, notifications.slice(0, 100)); // Cap to 100

    if (supabase) {
      supabase.from('core_notificacoes').insert([{
        id: newNotif.id,
        user_id: newNotif.user_id,
        title: newNotif.title,
        description: newNotif.description,
        type: newNotif.type,
        is_read: newNotif.is_read,
        request_id: newNotif.request_id || null,
        request_number: newNotif.request_number || null,
        created_at: newNotif.created_at
      }]).then(({ error }) => {
        if (error) console.error('Falha ao persistir notificação no Supabase:', error);
      }).catch(err => console.error('Erro ao inserir notificação no Supabase:', err));
    }
  }

  public getNotifications(userId: string): Notification[] {
    return this.getStorageItem<Notification[]>(this.notificationsKey, []).filter(n => n.user_id === userId);
  }

  public markNotificationAsRead(notifId: string): void {
    const notifications = this.getStorageItem<Notification[]>(this.notificationsKey, []);
    const idx = notifications.findIndex(n => n.id === notifId);
    if (idx !== -1) {
      notifications[idx].is_read = true;
      this.setStorageItem(this.notificationsKey, notifications);
      // Persiste no Supabase — o sync de notificações substitui o cache local,
      // então sem isso o "lido" voltaria a "não lido" na próxima sincronização.
      const nid = notifications[idx].id;
      (async () => {
        try { if (supabase) await supabase.from('core_notificacoes').update({ is_read: true }).eq('id', nid); }
        catch (e) { console.error('Falha ao marcar notificação como lida no Supabase:', e); }
      })();
    }
  }

  /**
   * Marca várias notificações como lidas de uma vez.
   *
   * Uma chamada ao Supabase por lote (`in`), não uma por notificação: o botão
   * "marcar todas" com 40 pendências acumuladas dispararia 40 requisições.
   */
  public markNotificationsAsRead(notifIds: string[]): void {
    if (notifIds.length === 0) return;
    const alvo = new Set(notifIds);
    const notifications = this.getStorageItem<Notification[]>(this.notificationsKey, []);

    const pendentes = notifications.filter(n => alvo.has(n.id) && !n.is_read).map(n => n.id);
    if (pendentes.length === 0) return;

    this.setStorageItem(
      this.notificationsKey,
      notifications.map(n => (alvo.has(n.id) ? { ...n, is_read: true } : n)),
    );

    (async () => {
      try { if (supabase) await supabase.from('core_notificacoes').update({ is_read: true }).in('id', pendentes); }
      catch (e) { console.error('Falha ao marcar notificações como lidas no Supabase:', e); }
    })();
  }

  /** Marca como lidas todas as notificações não lidas do usuário. */
  public markAllNotificationsAsRead(userId: string): void {
    const ids = this.getNotifications(userId).filter(n => !n.is_read).map(n => n.id);
    this.markNotificationsAsRead(ids);
  }

  /**
   * Marca como lidas as notificações do usuário ligadas a uma solicitação.
   *
   * Abrir a solicitação e ler o que mudou é o mesmo ato de "dar ciência" — sem
   * isto o sino continuaria acusando pendência de algo que a pessoa acabou de
   * ler, que é justamente o ruído que faz o badge perder o sentido.
   */
  public markRequestNotificationsAsRead(userId: string, requestId: string): void {
    const ids = this.getNotifications(userId)
      .filter(n => !n.is_read && n.request_id === requestId)
      .map(n => n.id);
    this.markNotificationsAsRead(ids);
  }

  // ============================================================
  // Rastreio Compras — mensagens (conversas) e notificações
  // ============================================================

  // Marcador usado no campo request_id das notificações de mensagens, para o
  // Header distinguir e rotear para a página Rastreio Compras.
  private RASTREIO_NOTIF_PREFIX = 'rastreio:';

  // Busca leve das notificações do próprio usuário (RLS filtra por auth.uid()).
  // Chamada periodicamente pelo Header para que mensagens novas apareçam sem
  // depender de um sync completo de dados.
  public async refreshNotificationsFromSupabase(): Promise<void> {
    // Header e Início chamam ao mesmo tempo: uma busca em curso serve aos
    // dois, e outra dentro de 20 s devolve o cache.
    if (this.notificacoesEmCurso) return this.notificacoesEmCurso;
    if (Date.now() - this.notificacoesAt < 20_000) return;
    this.notificacoesEmCurso = this.buscarNotificacoes().finally(() => {
      this.notificacoesAt = Date.now();
      this.notificacoesEmCurso = null;
    });
    return this.notificacoesEmCurso;
  }

  private async buscarNotificacoes(): Promise<void> {
    try {
      if (!supabase) return;
      const user = this.getCurrentUser();
      if (!user) return;
      // Delta: só as criadas depois da mais recente do aparelho; completa a cada
      // 10 min e na troca de usuário (o cache é um só no aparelho).
      const atuais = this.getStorageItem<Notification[]>(this.notificationsKey, []);
      const completa = this.notificacoesUsuario !== user.id || !this.notificacoesDesde || precisaLeituraCompleta({
        temCache: atuais.length > 0, ultimaCompletaEm: this.notificacoesCompletaEm, agora: Date.now(),
      });
      // Marcador vem só do que o servidor devolveu: notificação criada no
      // aparelho (hora local, às vezes adiantada) faria o delta pular as do servidor.
      const desde = completa ? null : this.notificacoesDesde;
      let consulta = supabase
        .from('core_notificacoes')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (desde) consulta = consulta.gt('created_at', desde);
      const { data, error } = await consulta;
      if (error || !data) return;
      if (desde) {
        if (data.length) {
          this.setStorageItem(this.notificationsKey, mesclarNotificacoes(atuais as any, data as any, 100) as Notification[]);
          this.notificacoesDesde = maisRecente([...data as any, { id: '', created_at: desde }]);
        }
      } else {
        this.setStorageItem(this.notificationsKey, data as Notification[]);
        this.notificacoesCompletaEm = Date.now();
        this.notificacoesUsuario = user.id;
        // Sem nenhuma notificação: fica sem marcador e a próxima é completa de novo (barata).
        this.notificacoesDesde = maisRecente(data as any);
      }
    } catch (e) {
      console.warn('Falha ao atualizar notificações:', e);
    }
  }

  public async fetchRastreioMensagens(ri: string): Promise<RastreioMensagem[]> {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('sup_rastreio_mensagens')
      .select('*')
      .eq('ri', ri)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []) as RastreioMensagem[];
  }

  // Insere notificações (uma por destinatário) diretamente no Supabase.
  // A política de INSERT permite gravar para qualquer user_id; cada destinatário
  // só lê as próprias (RLS de SELECT por auth.uid()).
  //
  // `contextKey` é um identificador livre (sem FK) usado por notificações que
  // não se referem a uma linha de `requests` — ex.: mensagens do Rastreio
  // Compras. NÃO usar `request_id` para isso: a coluna tem foreign key para
  // requests(id) e o insert falha (violação de FK) para qualquer valor que
  // não seja um id real de requests. Essa falha é assíncrona e não lança na
  // UI, então passou despercebida até ser diagnosticada via banco.
  private async insertNotifications(
    userIds: string[], title: string, description: string,
    type: Notification['type'], contextKey: string, reqNo?: string
  ): Promise<void> {
    if (!supabase || userIds.length === 0) return;
    const rows = userIds.map(uid => ({
      id: 'n_' + Math.random().toString(36).substr(2, 9),
      user_id: uid,
      title,
      description,
      type,
      is_read: false,
      request_id: null,
      context_key: contextKey,
      request_number: reqNo ?? null,
      created_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from('core_notificacoes').insert(rows);
    if (error) console.error('Falha ao inserir notificações de mensagem (Rastreio Compras):', error);
  }

  // Resolve o(s) comprador(es) responsável(is) por um grupo de compras SAP,
  // unindo todas as fontes disponíveis (mais robusto que depender de uma só):
  //  1) cadastro de compradores (compradores.grupo_compras -> email -> profile);
  //  2) grupo de compras atribuído direto ao perfil (Admin > Usuários);
  //  3) fallback: associação manual comprador <-> grupo (tela Grupos Comprador),
  //     usada só se as duas primeiras fontes não encontrarem ninguém.
  // Reutilizado tanto para notificar mensagens quanto pedidos de prioridade.
  private resolveCompradorIdsForGrupo(grupoComprador: string, excludeId?: string): string[] {
    const set = new Set<string>();
    const profiles = this.getProfiles();

    const emailsPorGrupo = this.getCompradores()
      .filter(c => c.grupo_compras === grupoComprador && c.email)
      .map(c => (c.email as string).trim().toLowerCase());
    profiles
      .filter(p => emailsPorGrupo.includes((p.email || '').trim().toLowerCase()))
      .forEach(p => set.add(p.id));

    profiles
      .filter(p => (p.grupo_compras || '').trim() === grupoComprador)
      .forEach(p => set.add(p.id));

    if (set.size === 0) {
      this.getBuyerGroups()
        .filter(bg => bg.group_code === grupoComprador)
        .forEach(bg => { if (bg.user_id) set.add(bg.user_id); });
    }

    const ativos = new Set(profiles.filter(p => p.status === 'ativo').map(p => p.id));
    return Array.from(set).filter(id => ativos.has(id) && id !== excludeId);
  }

  // Resolve os destinatários da notificação de uma nova mensagem:
  //  - todos os outros participantes que já escreveram na thread; e
  //  - se o autor não é comprador e nenhum comprador participou ainda, o(s)
  //    comprador(es) responsável(is) pelo grupo do item (ver
  //    resolveCompradorIdsForGrupo).
  private resolveRastreioRecipients(
    autorId: string, autorEhComprador: boolean,
    participantes: string[], grupoComprador?: string
  ): string[] {
    const set = new Set<string>();
    participantes.forEach(id => { if (id && id !== autorId) set.add(id); });

    const compradorNoThread = this.getProfiles().some(
      p => participantes.includes(p.id) && p.roles.includes('comprador')
    );
    if (!autorEhComprador && !compradorNoThread && grupoComprador) {
      this.resolveCompradorIdsForGrupo(grupoComprador, autorId).forEach(id => set.add(id));
    }
    // Só usuários ativos.
    const ativos = new Set(this.getProfiles().filter(p => p.status === 'ativo').map(p => p.id));
    return Array.from(set).filter(id => ativos.has(id));
  }

  // Envia uma mensagem na thread do item e dispara as notificações.
  public async sendRastreioMensagem(
    ri: string, mensagem: string,
    ctx: { rm?: string; descricao?: string; grupoComprador?: string; participantesPrevios: string[] }
  ): Promise<RastreioMensagem> {
    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const user = this.getCurrentUser();
    if (!user) throw new Error('Usuário não autenticado.');
    // Só a role 'comprador' de fato representa o comprador responsável por um
    // grupo. 'admin' e 'coordenador_suprimentos' não devem pular o roteamento
    // por grupo: um admin escrevendo a primeira mensagem em um item ainda
    // precisa notificar o comprador responsável pelo grupo daquele item.
    const autorEhComprador = user.roles.includes('comprador');
    const autorRole = user.roles[0] || '';

    const row: RastreioMensagem = {
      id: 'rm_' + Math.random().toString(36).substr(2, 9),
      ri,
      rm: ctx.rm,
      autor_id: user.id,
      autor_nome: user.name,
      autor_role: autorRole,
      mensagem: mensagem.trim(),
      created_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('sup_rastreio_mensagens').insert({
      id: row.id, ri: row.ri, rm: row.rm ?? null,
      autor_id: row.autor_id, autor_nome: row.autor_nome, autor_role: row.autor_role ?? null,
      mensagem: row.mensagem, created_at: row.created_at,
    });
    if (error) throw error;

    // Notifica destinatários (não bloqueia o retorno).
    const recipients = this.resolveRastreioRecipients(user.id, autorEhComprador, ctx.participantesPrevios, ctx.grupoComprador);
    const preview = row.mensagem.length > 90 ? row.mensagem.slice(0, 90) + '…' : row.mensagem;
    const title = `Nova mensagem — RM ${ctx.rm || row.rm || ri}`;
    const desc = `${user.name}: ${preview}`;
    this.insertNotifications(recipients, title, desc, 'info', `${this.RASTREIO_NOTIF_PREFIX}${ri}`, ctx.rm)
      .catch(err => console.error('Falha ao notificar destinatários da mensagem:', err));

    return row;
  }

  // Registra um pedido de priorização sobre um item (RI), na escala de
  // criticidade 1-5, e notifica o(s) comprador(es) responsável(is) pelo
  // grupo do item. Mantém histórico — cada chamada cria um novo registro,
  // permitindo reforçar/escalar a prioridade ao longo do tempo.
  public async setRastreioPrioridade(
    ri: string, rm: string | undefined, nivel: number, grupoComprador?: string
  ): Promise<RastreioPrioridade> {
    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const user = this.getCurrentUser();
    if (!user) throw new Error('Usuário não autenticado.');
    if (!Number.isInteger(nivel) || nivel < 1 || nivel > 5) throw new Error('Nível de prioridade inválido.');

    const row: RastreioPrioridade = {
      id: 'rp_' + Math.random().toString(36).substr(2, 9),
      ri, rm,
      nivel,
      solicitante_id: user.id,
      solicitante_nome: user.name,
      created_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('sup_rastreio_prioridades').insert({
      id: row.id, ri: row.ri, rm: row.rm ?? null, nivel: row.nivel,
      solicitante_id: row.solicitante_id, solicitante_nome: row.solicitante_nome,
      created_at: row.created_at,
    });
    if (error) throw error;

    // Atualiza o cache local imediatamente, sem esperar o próximo sync — assim
    // a tela Itens Sem PO já reflete o pedido recém-feito.
    const cached = this.getRastreioPrioridades();
    cached.push(row);
    this.setStorageItem(this.prioridadesKey, cached);

    // Notifica o(s) comprador(es) responsável(is) pelo grupo do item.
    if (grupoComprador) {
      const recipients = this.resolveCompradorIdsForGrupo(grupoComprador, user.id);
      const meta = priorityMeta(nivel);
      const title = `Prioridade solicitada — RM ${rm || ri}: Grau ${nivel}`;
      const desc = `${user.name} pediu prioridade Grau ${nivel} (${meta.label})`;
      this.insertNotifications(recipients, title, desc, nivel >= 4 ? 'alert' : 'info', `${this.RASTREIO_NOTIF_PREFIX}${ri}`, rm)
        .catch(err => console.error('Falha ao notificar comprador sobre prioridade:', err));
    }

    return row;
  }

  // Marca em lote a chegada física no almoxarifado de 1+ linhas (mesma data
  // para todos). A identidade é `ri_po` — item de RM + pedido: uma RM comprada
  // em dois POs chega em dois momentos, e marcar um não marca o outro. Upsert:
  // marcar de novo uma linha já chegada apenas atualiza a data.
  // Ver db/sql/tables/almoxarifado_chegadas.sql.
  public async setAlmoxarifadoChegada(
    riPos: string[],
    dataChegada: string,
    usuarioOpt?: { id: string; name: string }
  ): Promise<void> {
    if (!supabase) throw new Error('Sem conexão com o servidor.');
    if (riPos.length === 0) return;
    const user = usuarioOpt || this.getCurrentUser();
    if (!user) throw new Error('Usuário não autenticado.');

    const porRiPo = new Map(this.getEnrichedSAPRequisicoes().map(r => [r.ri_po, r]));
    const now = new Date().toISOString();
    const rows: AlmoxarifadoChegada[] = riPos.map(riPo => {
      const reg = porRiPo.get(riPo);
      const partes = riPo.split('-');
      return {
        ri_po: riPo,
        // Sem registro em cache (recorte filtrado), o `ri` sai da própria chave:
        // `ri_po` é `<ri>-<PO>` e o `ri` nunca contém hífen.
        ri: reg?.ri || partes[0],
        doc_compra: reg?.documento_compra || (partes.length > 1 ? partes.slice(1).join('-') : null),
        rm: reg?.requisicao_de_compra || null,
        data_chegada: dataChegada,
        registrado_por_id: user.id,
        registrado_por_nome: user.name,
        created_at: now,
        updated_at: now,
      };
    });

    const { error } = await supabase.from('almoxarifado_chegadas').upsert(
      rows.map(r => ({
        ri_po: r.ri_po, ri: r.ri, doc_compra: r.doc_compra ?? null,
        rm: r.rm ?? null, data_chegada: r.data_chegada,
        registrado_por_id: r.registrado_por_id, registrado_por_nome: r.registrado_por_nome,
        updated_at: r.updated_at,
      })),
      { onConflict: 'ri_po' }
    );
    if (error) throw error;

    // Atualiza o cache local imediatamente, sem esperar o próximo sync.
    const cached = this.getAlmoxarifadoChegadas();
    const porChave = new Map(cached.map(c => [c.ri_po || `${c.ri}-SEM-PO`, c]));
    rows.forEach(r => porChave.set(r.ri_po, { ...porChave.get(r.ri_po), ...r, created_at: porChave.get(r.ri_po)?.created_at ?? r.created_at }));
    this.setStorageItem(this.chegadasAlmoxarifadoKey, Array.from(porChave.values()));

    this.logActivity(
      user.id, 'Rastreio Compras', 'Marcar Chegada Almoxarifado',
      `${user.name} marcou chegada em ${dataChegada} para ${riPos.length} item(ns): ${riPos.join(', ')}.`
    );
  }

  // Desfaz a marcação de chegada de uma linha (ex.: marcada por engano).
  public async removeAlmoxarifadoChegada(riPo: string): Promise<void> {
    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const user = this.getCurrentUser();
    if (!user) throw new Error('Usuário não autenticado.');
    const { error } = await supabase.from('almoxarifado_chegadas').delete().eq('ri_po', riPo);
    if (error) throw error;

    const cached = this.getAlmoxarifadoChegadas().filter(c => (c.ri_po || `${c.ri}-SEM-PO`) !== riPo);
    this.setStorageItem(this.chegadasAlmoxarifadoKey, cached);

    this.logActivity(
      user.id, 'Rastreio Compras', 'Desfazer Chegada Almoxarifado',
      `${user.name} desfez a chegada no almoxarifado do item ${riPo}.`
    );
  }

  // Conjunto de `ri` com mensagens não lidas para o usuário (a partir das
  // notificações locais marcadas como rastreio: e não lidas).
  public getUnreadRastreioRis(userId: string): Set<string> {
    const prefix = this.RASTREIO_NOTIF_PREFIX;
    const ris = this.getStorageItem<Notification[]>(this.notificationsKey, [])
      .filter(n => n.user_id === userId && !n.is_read && (n.context_key || '').startsWith(prefix))
      .map(n => (n.context_key || '').slice(prefix.length));
    return new Set(ris);
  }

  // Marca como lidas (local + Supabase) todas as notificações de mensagens do
  // `ri` para o usuário — chamado ao abrir a conversa.
  public markRastreioThreadRead(ri: string, userId: string): void {
    const prefix = this.RASTREIO_NOTIF_PREFIX;
    const target = `${prefix}${ri}`;
    const notifs = this.getStorageItem<Notification[]>(this.notificationsKey, []);
    const affected: string[] = [];
    let changed = false;
    notifs.forEach(n => {
      if (n.user_id === userId && !n.is_read && n.context_key === target) {
        n.is_read = true; changed = true; affected.push(n.id);
      }
    });
    if (changed) this.setStorageItem(this.notificationsKey, notifs);
    if (affected.length > 0) {
      (async () => {
        try { if (supabase) await supabase.from('core_notificacoes').update({ is_read: true }).in('id', affected); }
        catch (e) { console.warn('Falha ao marcar thread como lida no Supabase:', e); }
      })();
    }
  }

  // Request Sequences & Numbers
  /**
   * Gera o número via RPC atômica (`proximo_numero_solicitacao`) — um simples
   * incremento local, por mais que fosse sincronizado com `sequences` na
   * entrada, colidia sempre que dois clientes geravam o "próximo" número a
   * partir do mesmo valor-base: o segundo a publicar batia em
   * `requests_number_key` (23505) e a solicitação ficava presa só localmente.
   * Sem Supabase (modo offline/demo), cai no incremento local antigo, que
   * nesse caso não tem concorrência real para colidir.
   */
  private async generateRequestNumber(criticality: number): Promise<string> {
    if (supabase) {
      const { data, error } = await supabase.rpc('proximo_numero_solicitacao', { p_criticidade: criticality });
      if (!error && typeof data === 'string') return data;
      console.error('Falha ao gerar número da solicitação via RPC; usando contador local.', error);
    }

    const seqs = this.getStorageItem<Record<string, number>>(this.sequencesKey, { '1': 1000, '2': 1000, '3': 1000, '4': 1000, '5': 1000 });
    const nextSeq = (seqs[criticality.toString()] || 1000) + 1;
    seqs[criticality.toString()] = nextSeq;
    this.setStorageItem(this.sequencesKey, seqs);

    // Number format: Criticality + 6 digit sequence = 7 digits total
    return `${criticality}${nextSeq.toString().padStart(6, '0')}`;
  }

  // Request Management
  public getRequests(): Request[] {
    return this.getStorageItem<Request[]>(this.requestsKey, []);
  }

  public getRequestItems(reqId: string): RequestItem[] {
    return this.getStorageItem<RequestItem[]>(this.requestItemsKey, []).filter(item => item.request_id === reqId);
  }

  /** Todos os itens de solicitação em cache. Mesmo motivo de `getAllRequestComments`. */
  public getAllRequestItems(): RequestItem[] {
    return this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);
  }

  public getRequestHistory(reqId: string): RequestStatusHistory[] {
    return this.getStorageItem<RequestStatusHistory[]>(this.historyKey, []).filter(h => h.request_id === reqId);
  }

  public getRequestComments(reqId: string): RequestComment[] {
    return this.getStorageItem<RequestComment[]>(this.commentsKey, []).filter(c => c.request_id === reqId);
  }

  /**
   * Todos os comentários em cache, sem filtro por solicitação.
   *
   * A Central de Solicitações precisa saber, para dezenas de solicitações de
   * uma vez, quem falou por último — chamar `getRequestComments` numa por uma
   * varreria o array inteiro a cada item. Aqui o chamador varre uma vez e
   * monta o índice que precisa.
   */
  public getAllRequestComments(): RequestComment[] {
    return this.getStorageItem<RequestComment[]>(this.commentsKey, []);
  }

  /** Todo o histórico de status em cache. Mesmo motivo de `getAllRequestComments`. */
  public getAllRequestHistory(): RequestStatusHistory[] {
    return this.getStorageItem<RequestStatusHistory[]>(this.historyKey, []);
  }

  public async addRequestComment(reqId: string, content: string, isInternal: boolean): Promise<void> {
    const user = this.getCurrentUser();
    if (!user) return;

    const comments = this.getStorageItem<RequestComment[]>(this.commentsKey, []);
    const newComment: RequestComment = {
      id: 'c_' + gerarUUID(),
      request_id: reqId,
      user_id: user.id,
      user_name: user.name,
      user_roles: user.roles,
      content,
      is_internal: isInternal,
      created_at: new Date().toISOString()
    };
    comments.push(newComment);
    this.setStorageItem(this.commentsKey, comments);

    await this.publishChildRow('core_solicitacoes_comentarios', newComment);

    // Se for chamado ou cadastro_sap em "aguardando_solicitante", resposta do solicitante reativa o atendimento
    const requests = this.getRequests();
    const reqIdx = requests.findIndex(r => r.id === reqId);
    if (reqIdx !== -1 && (requests[reqIdx].type === 'chamado' || requests[reqIdx].type === 'cadastro_sap') && requests[reqIdx].status === 'aguardando_solicitante') {
      const solicitante = requests[reqIdx].solicitante_id;
      if (user.id === solicitante) {
        const reactivated = await this.transitionRequestStatus(reqId, 'em_atendimento', 'Solicitante respondeu ao chamado, SLA retomado.');
        if (!reactivated) console.error(`Falha ao reativar SLA da solicitação #${requests[reqIdx].number} após resposta do solicitante.`);
      }
    }
  }

  /**
   * Assíncrona porque, além de gravar no cache local, publica a solicitação no
   * Supabase — sem isso o anexo subiria para um servidor onde a solicitação-pai
   * não existe, e ninguém além do autor veria a imagem. Rascunho não sobe: é
   * privado de quem está preenchendo.
   *
   * Falha de rede não derruba a criação: a solicitação continua válida no cache
   * local e o sync por merge (`syncMergedTable`) garante que ela não seja
   * apagada por não existir no servidor.
   */
  public async submitRequest(
    draft: Partial<Request> & { items?: Omit<RequestItem, 'id' | 'request_id'>[] },
    isDraft: boolean
  ): Promise<Request> {
    const user = this.getCurrentUser();
    if (!user) throw new Error('Não autenticado');

    const requests = this.getRequests();
    const allItems = this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);

    let existingId = draft.id;
    let request: Request;

    const initialStatusMap: Record<RequestType, RequestStatus> = {
      compra: 'pendente',
      cadastro_sap: 'aberto',
      chamado: 'aberto'
    };

    const status = isDraft ? 'rascunho' as RequestStatus : initialStatusMap[draft.type || 'compra'];

    if (existingId) {
      // Update existing rascunho
      const idx = requests.findIndex(r => r.id === existingId);
      if (idx === -1) throw new Error('Solicitação não encontrada');
      
      const prev = requests[idx];
      let number = prev.number;
      if (!isDraft && (!number || number.startsWith('draft'))) {
        number = await this.generateRequestNumber(draft.criticality || prev.criticality || 1);
      }

      request = {
        ...prev,
        ...draft,
        status,
        number,
        updated_at: new Date().toISOString()
      } as Request;

      requests[idx] = request;
    } else {
      // Create new
      const id = 'r_' + Math.random().toString(36).substr(2, 9);
      const number = isDraft ? 'draft_' + Math.random().toString(36).substr(2, 6) : await this.generateRequestNumber(draft.criticality || 1);

      request = {
        id,
        number,
        type: draft.type || 'compra',
        status,
        criticality: draft.criticality || 1,
        solicitante_id: user.id,
        solicitante_name: user.name,
        solicitante_sector_id: user.sector_id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        data_necessidade: draft.data_necessidade,
        comprador_id: draft.comprador_id,
        tipo_compra: draft.tipo_compra,
        justificativa: draft.justificativa,
        local: draft.local,
        category_id: draft.category_id,
        target_sector_id: draft.target_sector_id,
        registration_type: draft.registration_type,
        brand: draft.brand,
        suggested_supplier: draft.suggested_supplier,
        representante_nome: draft.representante_nome,
        representante_cargo: draft.representante_cargo,
        representante_telefone: draft.representante_telefone,
        representante_email: draft.representante_email,
        contrato_tipo: draft.contrato_tipo,
        fornecedor_terceiro: draft.fornecedor_terceiro,
        titulo: draft.titulo,
        fornecedor_operacao: draft.fornecedor_operacao,
        codigo_fornecedor_sap: draft.codigo_fornecedor_sap,
        codigo_sap_gerado: draft.codigo_sap_gerado,
        paused_minutes: 0
      } as Request;

      requests.push(request);
    }

    this.setStorageItem(this.requestsKey, requests);

    // Re-create items if provided
    if (draft.items) {
      // Filter out items of this request
      const filteredItems = allItems.filter(item => item.request_id !== request.id);

      // O id do item precisa ser estável: os anexos apontam para ele
      // (`request_attachments.request_item_id`), e derivá-lo do índice fazia o
      // vínculo escorregar sempre que um item era removido ou reordenado numa
      // edição. Item que já tem id conserva o seu; item novo ganha um próprio.
      const newItems = draft.items.map(item => ({
        ...item,
        id: (item as Partial<RequestItem>).id || novoItemId(),
        request_id: request.id
      })) as RequestItem[];

      this.setStorageItem(this.requestItemsKey, [...filteredItems, ...newItems]);
    }

    // Status History log if not rascunho
    if (!isDraft) {
      this.logStatusChange(request.id, 'rascunho', status, user.id, user.name, 'Solicitação criada no sistema.');
      this.logActivity(user.id, 'Solicitações', 'Criar Solicitação', `Criou a solicitação #${request.number} (${request.type}).`);

      // Publica a solicitação no Supabase ANTES de notificar: notifications.request_id
      // tem FK para requests(id), e disparar a notificação antes da solicitação
      // existir no banco faz o insert falhar (silenciosamente, só um console.warn),
      // deixando quem deveria ser avisado sem notificação nenhuma.
      await this.publishRequest(request);

      // Trigger approvals notification
      if (request.type === 'compra') {
        // Find users assigned as approvers of the applicant's sector
        const allUsers = this.getProfiles();
        const sectorManagers = allUsers.filter(u => u.aprovador_setores?.includes(request.solicitante_sector_id));

        sectorManagers.forEach(mgr => {
          this.createNotification(
            mgr.id,
            'Nova Compra Pendente de Aprovação',
            `A solicitação #${request.number} de ${request.solicitante_name} está aguardando sua análise.`,
            request.criticality >= 4 ? 'critical' : 'info',
            request.id,
            request.number
          );
        });

        // Alerta SESMT (EHS) if sector is Health/Safety or if any specific criteria is met
        if (request.criticality === 5 && (user.sector_id === '12' || user.sector_id === '13')) {
          const ehsStaff = allUsers.filter(u => u.sector_id === '12' || u.sector_id === '13');
          ehsStaff.forEach(staff => {
            this.createNotification(
              staff.id,
              '🚨 CRÍTICO: Demanda SESMT com Criticidade Parada',
              `A compra #${request.number} de criticidade 5 exige atenção imediata da saúde/segurança.`,
              'critical',
              request.id,
              request.number
            );
          });
        }
      } else if (request.type === 'cadastro_sap') {
        // Send to Suprimentos (por role) + usuários marcados como aprovador de Cadastro SAP
        this.getCadastroSapNotificationRecipients().forEach(cc => {
          this.createNotification(
            cc.id,
            'Novo Cadastro SAP Solicitado',
            `A solicitação de Cadastro SAP #${request.number} está aberta na fila geral.`,
            request.criticality >= 4 ? 'alert' : 'info',
            request.id,
            request.number
          );
        });
      } else if (request.type === 'chamado') {
        // Setor Jurídico: além do atendente do setor (se houver), notifica
        // quem o admin marcou em Módulos de Acesso — o time jurídico não
        // necessariamente tem sector_id/role 'atendente' configurado.
        const destino = this.getSectors().find(s => s.id === request.target_sector_id);
        const recipients = new Map<string, Profile>();
        this.getProfiles()
          .filter(u => u.sector_id === request.target_sector_id && u.roles.includes('atendente'))
          .forEach(u => recipients.set(u.id, u));
        if (destino?.name === NOME_SETOR_JURIDICO) {
          this.getProfiles()
            .filter(u => canAccessPage(u, 'juridico_notificar'))
            .forEach(u => recipients.set(u.id, u));
        }
        // Suprimentos: o time que dá baixa nas pendências de processamento não
        // usa necessariamente role 'atendente' — alcança pela gate da tela.
        if (isSuprimentosSector(destino)) {
          this.getProfiles()
            .filter(u => canAccessPage(u, 'sup_pendencias_processamento'))
            .forEach(u => recipients.set(u.id, u));
        }
        recipients.forEach(att => {
          this.createNotification(
            att.id,
            'Novo Chamado de Suporte',
            `O chamado #${request.number} (${request.category_id}) foi aberto para seu setor.`,
            request.criticality >= 4 ? 'critical' : 'info',
            request.id,
            request.number
          );
        });
      }
    }

    return request;
  }

  /**
   * Publica a solicitação e seus itens no Supabase.
   *
   * As demais mutações do motor (status, atendente, comentários, avaliação)
   * seguem locais por enquanto — migrá-las é trabalho próprio. Na prática isso
   * significa que outro usuário vê a solicitação e os anexos, mas não vê as
   * mudanças de status feitas por terceiros.
   */
  /**
   * Salva a edição de uma solicitação feita pelo próprio autor.
   *
   * Método próprio em vez de mais um modo no `submitRequest`: a edição tem
   * efeitos que a criação não tem — devolver a solicitação para aprovação,
   * perder o atendente, reconciliar itens e avisar quem já estava trabalhando
   * nela. Misturar os dois tornaria ambos difíceis de ler.
   *
   * @param novoStatus Para onde a solicitação volta (ver `statusAposEdicao`).
   * @returns Erro em texto quando a edição é recusada; null em caso de sucesso.
   */
  public async saveRequestEdit(
    reqId: string,
    campos: Partial<Request>,
    itens: (Omit<RequestItem, 'request_id'> & { id?: string })[] | undefined,
    novoStatus: RequestStatus
  ): Promise<string | null> {
    const user = this.getCurrentUser();
    if (!user) return 'Não autenticado.';

    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return 'Solicitação não encontrada.';

    const anterior = requests[idx];
    if (anterior.solicitante_id !== user.id) return 'Apenas quem abriu a solicitação pode editá-la.';

    const statusAnterior = anterior.status;
    // Só para diff: item, quantidade e os demais campos monitorados por
    // `descreverAlteracoesCompra` só existem em compra.
    const itensAnteriores = anterior.type === 'compra' ? this.getRequestItems(reqId) : [];
    // Remove campos agregados (ex: items) do objeto da solicitação, pois os itens
    // são gerenciados e armazenados separadamente em requestItemsKey e core_solicitacoes_itens.
    const { items: _payloadItems, ...camposLimpos } = (campos as Record<string, unknown>);

    const atualizada: Request = {
      ...anterior,
      ...camposLimpos,
      status: novoStatus,
      updated_at: new Date().toISOString(),
    };

    // Voltando para a fila, quem atendia não está mais designado — senão a
    // solicitação reapareceria como "em atendimento" por alguém que já
    // encerrou a participação dela.
    if (novoStatus === 'aberto') {
      atualizada.atendente_id = undefined;
      atualizada.atendente_name = undefined;
    }

    requests[idx] = atualizada;
    this.setStorageItem(this.requestsKey, requests);

    if (itens) await this.reconciliarItens(atualizada, itens);

    // O que mudou, em português — pronto tanto para o histórico de status
    // quanto para a notificação de quem aprova e para a reabertura automática
    // da exportação de RM, mais abaixo. Só compra tem os campos monitorados.
    const mudancas = atualizada.type === 'compra'
      ? descreverAlteracoesCompra(anterior, itensAnteriores, atualizada, itens || [])
      : [];
    const resumo = resumoAlteracoes(mudancas);
    const tagAlteracao = `Alterada por ${user.name}: ${resumo}`;

    await this.publishRequestRow(atualizada);
    await this.logStatusChange(
      reqId, statusAnterior, novoStatus, user.id, user.name,
      atualizada.type === 'compra'
        ? `Solicitação editada pelo solicitante. ${tagAlteracao}`
        : 'Solicitação editada pelo solicitante.'
    );
    this.logActivity(user.id, 'Solicitações', 'Editar Solicitação', `Editou a solicitação #${atualizada.number}.`);

    // Editar depois de aprovada desfaz a aprovação, e o comprador pode já ter
    // trabalhado nela. Sem este aviso, esse trabalho evaporaria em silêncio.
    if (statusAnterior === 'aprovada') {
      const destinatarios = this.getProfiles().filter(u =>
        u.aprovador_setores?.includes(atualizada.solicitante_sector_id) ||
        u.id === atualizada.comprador_id
      );
      destinatarios.forEach(d => this.createNotification(
        d.id,
        `Solicitação aprovada foi editada: #${atualizada.number}`,
        `${tagAlteracao}. A solicitação voltou para aprovação — confira antes de seguir.`,
        'alert',
        atualizada.id,
        atualizada.number
      ));

      // Se já tinha saído numa planilha de RM, essa exportação não vale mais:
      // reabre sozinha e o almoxarife vê a solicitação no grupo "Editar no
      // SAP" da fila, com o que mudou — sem isso ele veria "Exportada" numa
      // solicitação que já não bate com o que foi para o SAP. `resumo` (sem
      // o "Alterada por NOME:") porque quem reabriu e quando já são colunas
      // próprias da marca; a tela remonta as duas coisas. Best-effort: falha
      // aqui não pode impedir a edição, que já está salva.
      reabrirSolicitacaoPorRequestId(reqId, { id: user.id, nome: user.name }, resumo)
        .catch(err => console.warn('Não foi possível reabrir a exportação de RM após a edição:', err));
    } else if (novoStatus === 'pendente') {
      const gestores = this.getProfiles().filter(u =>
        u.aprovador_setores?.includes(atualizada.solicitante_sector_id)
      );
      gestores.forEach(g => this.createNotification(
        g.id,
        `Solicitação editada aguarda aprovação: #${atualizada.number}`,
        `${tagAlteracao}. A solicitação #${atualizada.number} voltou para sua análise.`,
        atualizada.criticality >= 4 ? 'critical' : 'info',
        atualizada.id,
        atualizada.number
      ));
    } else if (atualizada.type === 'cadastro_sap' && novoStatus === 'aberto') {
      this.getCadastroSapNotificationRecipients().forEach(r => this.createNotification(
        r.id,
        `Cadastro SAP editado aguarda atendimento: #${atualizada.number}`,
        `${atualizada.solicitante_name} editou a solicitação de Cadastro SAP #${atualizada.number}, que voltou para a fila.`,
        atualizada.criticality >= 4 ? 'alert' : 'info',
        atualizada.id,
        atualizada.number
      ));
    }

    this.notifyListeners();
    return null;
  }

  /**
   * Reconcilia os itens de uma solicitação editada, por id.
   *
   * Os anexos de um item removido não são apagados: passam para o nível da
   * solicitação (`request_item_id = null`). Nada se perde, nada fica apontando
   * para item inexistente, e não é preciso policy de DELETE no Storage.
   */
  private async reconciliarItens(
    request: Request,
    itens: (Omit<RequestItem, 'request_id'> & { id?: string })[]
  ): Promise<void> {
    const todos = this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);
    const anteriores = todos.filter(i => i.request_id === request.id);

    const finais = itens.map(i => ({
      ...i,
      id: i.id || novoItemId(),
      request_id: request.id,
    })) as RequestItem[];

    const idsFinais = new Set(finais.map(i => i.id));
    const removidos = anteriores.filter(i => !idsFinais.has(i.id));

    this.setStorageItem(this.requestItemsKey, [
      ...todos.filter(i => i.request_id !== request.id),
      ...finais,
    ]);

    // Anexos dos itens removidos sobem para o nível da solicitação.
    if (removidos.length > 0) {
      const idsRemovidos = new Set(removidos.map(i => i.id));
      const anexos = this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, []);
      const reapontados = anexos.map(a =>
        a.request_item_id && idsRemovidos.has(a.request_item_id)
          ? { ...a, request_item_id: undefined }
          : a
      );
      this.setStorageItem(this.attachmentsKey, reapontados);

      if (supabase) {
        try {
          await supabase.from('core_solicitacoes_anexos')
            .update({ request_item_id: null })
            .in('request_item_id', [...idsRemovidos]);
          // `publishRequest` só faz upsert; sem este delete o item removido
          // continuaria vivo no servidor e voltaria no próximo sync.
          await supabase.from('core_solicitacoes_itens').delete().in('id', [...idsRemovidos]);
        } catch (err) {
          console.error('Falha ao remover itens da solicitação no Supabase.', err);
        }
      }
    }

    if (supabase && finais.length > 0) {
      try {
        const { error } = await supabase.from('core_solicitacoes_itens').upsert(finais, { onConflict: 'id' });
        if (error) throw error;
      } catch (err) {
        console.error('Falha ao publicar os itens da solicitação no Supabase.', err);
      }
    }
  }

  /**
   * Publica só a linha da solicitação, sem os itens — é o que as mutações de
   * status e atendente precisam, e evita reescrever os itens a cada transição.
   *
   * Sanear os campos aqui é obrigatório: as colunas de data no Postgres não
   * aceitam a string vazia que o formulário entrega quando o campo não se
   * aplica, e `solicitante_id`/`comprador_id`/`atendente_id` têm FK para
   * `profiles` — o seletor de comprador cai no código do grupo de compras
   * (ex.: "314") quando o grupo não tem usuário vinculado, e código de grupo
   * não é id de perfil.
   */
  private sanitizeRequestRow(request: Request): Record<string, unknown> {
    const row: Record<string, unknown> = { ...request };
    // Campos que não existem na tabela core_solicitacoes (são tabelas separadas ou dados transientes)
    delete row.items;
    delete row.anexos;
    delete row.attachments;
    delete row.comments;
    delete row.status_history;

    for (const campo of ['data_necessidade', 'first_response_at', 'resolved_at', 'last_paused_at', 'linked_rm_number', 'prazo_conclusao', 'titulo', 'fornecedor_operacao', 'codigo_fornecedor_sap', 'codigo_sap_gerado', 'ticket_externo']) {
      if (row[campo] === '') row[campo] = null;
    }

    const idsDePerfil = new Set(this.getProfiles().map(p => p.id));
    for (const campo of ['solicitante_id', 'comprador_id', 'atendente_id']) {
      if (row[campo] && !idsDePerfil.has(row[campo] as string)) {
        // Não é necessariamente um id inválido: pode ser só o cache local de perfis
        // desatualizado (usuário criado recentemente, sync ainda não rodou). Zerar
        // sem avisar faz o campo sumir silenciosamente do Supabase mesmo quando o
        // valor selecionado na tela era válido — loga para dar visibilidade.
        console.warn(`sanitizeRequestRow: ${campo}="${row[campo]}" não está no cache local de perfis; campo será enviado como null.`);
        row[campo] = null;
      }
    }
    return row;
  }

  private async publishRequestRow(request: Request): Promise<boolean> {
    if (!supabase) return false;

    try {
      const { error } = await supabase.from('core_solicitacoes').upsert(this.sanitizeRequestRow(request), { onConflict: 'id' });
      if (error) throw error;
      return true;
    } catch (err: any) {
      // 23505 em requests_number_key: sobra de um número gerado localmente (modo
      // offline, ou de antes da RPC atômica existir) que colidiu com uma
      // solicitação já publicada por outra sessão. Gera um número novo e tenta
      // de novo uma vez — sem isso a solicitação fica presa localmente para
      // sempre, e toda ação que depende dela publicada primeiro (ex.: anexos)
      // falha para sempre junto.
      if (err?.code === '23505' && String(err?.message || '').includes('requests_number_key')) {
        try {
          const novoNumero = await this.generateRequestNumber(request.criticality || 1);
          request.number = novoNumero;
          const requests = this.getStorageItem<Request[]>(this.requestsKey, []);
          const idx = requests.findIndex(r => r.id === request.id);
          if (idx !== -1) { requests[idx].number = novoNumero; this.setStorageItem(this.requestsKey, requests); }

          const { error: retryErr } = await supabase.from('core_solicitacoes').upsert(this.sanitizeRequestRow(request), { onConflict: 'id' });
          if (retryErr) throw retryErr;
          this.notifyListeners();
          return true;
        } catch (retryErr) {
          console.error(`Falha ao publicar a solicitação #${request.number} no Supabase mesmo após renumerar.`, retryErr);
          return false;
        }
      }

      console.error(`Falha ao publicar a solicitação #${request.number} no Supabase.`, err);
      return false;
    }
  }

  private async publishRequest(request: Request): Promise<boolean> {
    if (!supabase) return false;

    try {
      if (!(await this.publishRequestRow(request))) return false;

      const itens = this.getStorageItem<RequestItem[]>(this.requestItemsKey, [])
        .filter(i => i.request_id === request.id);

      if (itens.length > 0) {
        const { error: itensErr } = await supabase
          .from('core_solicitacoes_itens')
          .upsert(itens, { onConflict: 'id' });
        if (itensErr) throw itensErr;
      }

      return true;
    } catch (err) {
      console.error(`Falha ao publicar a solicitação #${request.number} no Supabase.`, err);
      return false;
    }
  }

  /**
   * Avança sozinho o status das compras já aprovadas, a partir do que o SAP
   * (ME5A/ME2L/ZL0132, via `vw_sap_requisicoes_enriquecidas`) e o módulo de
   * Cotações já sabem — sem isso, `request.status` trava em `aprovada` para
   * sempre e o stepper da Central de Solicitações nunca mostra "Em cotação",
   * "Pedido emitido" ou "Entregue" (ver `lib/statusAutomaticoCompra.ts` para a
   * regra pura e os testes).
   *
   * Roda a cada sincronização (best-effort, client-side): não há um job de
   * servidor vigiando isso, então a atualização só acontece quando alguém com
   * sessão aberta sincroniza. Aceitável para este primeiro corte — múltiplas
   * sessões convergem para o mesmo resultado, nunca regridem, e o pior caso é
   * a solicitação demorar até a próxima sincronização de alguém para "andar".
   */
  private async aplicarStatusAutomaticoComprasSap(): Promise<void> {
    const candidatos = this.getRequests().filter(r =>
      r.type === 'compra' &&
      ESTAGIOS_AUTOMATICOS_COMPRA.includes(r.status) &&
      !!r.linked_rm_number && r.linked_rm_number.trim().length > 0
    );
    if (candidatos.length === 0) return;

    const registrosPorRm = new Map<string, EnrichedSAPRecord[]>();
    this.getEnrichedSAPRequisicoes().forEach(rec => {
      const chave = normalizarRm(rec.requisicao_de_compra);
      if (!chave) return;
      const lista = registrosPorRm.get(chave);
      if (lista) lista.push(rec); else registrosPorRm.set(chave, [rec]);
    });

    // Consulta enxuta (só a coluna `rm`, só as RMs em jogo): "abriu processo de
    // cotação" mora numa tabela write-heavy do módulo de Cotações, fora do
    // cache geral do localDb (ver comentário no topo de `cotacoesApi.ts`).
    // RLS pode negar a um perfil sem acesso ao módulo — trata como "sem
    // cotação" e segue: outra sessão com permissão fecha essa lacuna depois.
    //
    // Manda a RM como foi digitada E normalizada (sem zero à esquerda): o
    // `.in()` é comparação exata no servidor, e `linked_rm_number` (digitado à
    // mão em Abrir RM) e `sup_cotacao_processo_itens.rm` (copiado da ME5A)
    // nem sempre têm o mesmo zero-padding.
    const rmsCandidatas = Array.from(new Set(
      candidatos.flatMap(r => [r.linked_rm_number!.trim(), normalizarRm(r.linked_rm_number)])
    ));
    let rmsComCotacao = new Set<string>();
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('sup_cotacao_processo_itens')
          .select('rm')
          .in('rm', rmsCandidatas);
        if (!error && data) {
          rmsComCotacao = new Set(data.map((d: any) => normalizarRm(d.rm)).filter(Boolean));
        }
      } catch (e) {
        console.warn('Falha ao consultar processos de cotação para status automático de compras.', e);
      }
    }

    for (const request of candidatos) {
      const chave = normalizarRm(request.linked_rm_number);
      const registros = registrosPorRm.get(chave) || [];
      const estagio = calcularEstagioCompraPorSap(registros, rmsComCotacao.has(chave));
      const proximo = proximoStatusAutomaticoCompra(request.status, estagio);
      if (!proximo) continue;

      await this.transitionRequestStatus(request.id, proximo, comentarioStatusAutomaticoCompra(proximo));
    }
  }

  /**
   * Assíncrona porque publica a transição no Supabase: sem isso, o gestor
   * aprova e ninguém mais fica sabendo — cada usuário veria um status diferente
   * da mesma solicitação. Ver o design da página Solicitações.
   */
  public async transitionRequestStatus(reqId: string, toStatus: RequestStatus, comment?: string, codigoSapGerado?: string, actorId?: string): Promise<boolean> {
    const user = this.getCurrentUser() || (actorId ? this.getProfiles().find(u => u.id === actorId) : null);
    if (!user) return false;

    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const request = requests[idx];
    const fromStatus = request.status;
    const prevUpdatedAt = request.updated_at;
    const prevFirstResponseAt = request.first_response_at;
    const prevResolvedAt = request.resolved_at;
    const prevCodigoSapGerado = request.codigo_sap_gerado;
    const prevCodigoFornecedorSap = request.codigo_fornecedor_sap;
    const prevAtendenteId = request.atendente_id;
    const prevAtendenteName = request.atendente_name;

    request.status = toStatus;
    request.updated_at = new Date().toISOString();

    if (!request.atendente_id && actorId && ['em_atendimento', 'aguardando_solicitante', 'resolvido'].includes(toStatus)) {
      const atendenteUser = this.getProfiles().find(u => u.id === actorId);
      if (atendenteUser) {
        request.atendente_id = actorId;
        request.atendente_name = atendenteUser.name;
      }
    }

    if (toStatus === 'em_atendimento' && !request.first_response_at) {
      request.first_response_at = new Date().toISOString();
    }

    if (toStatus === 'resolvido') {
      request.resolved_at = new Date().toISOString();
      if (codigoSapGerado) {
        request.codigo_sap_gerado = codigoSapGerado;
        if (request.registration_type === 'Fornecedor' || !request.registration_type) {
          request.codigo_fornecedor_sap = codigoSapGerado;
        }
      }
    }

    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(request);
    if (!published) {
      // Reverte o cache local: sem isso o autor da acao veria o novo status
      // enquanto o Supabase (fonte de verdade para os demais usuarios) manteve o antigo.
      const revertRequests = this.getRequests();
      const revertIdx = revertRequests.findIndex(r => r.id === reqId);
      if (revertIdx !== -1) {
        revertRequests[revertIdx].status = fromStatus;
        revertRequests[revertIdx].updated_at = prevUpdatedAt;
        revertRequests[revertIdx].first_response_at = prevFirstResponseAt;
        revertRequests[revertIdx].resolved_at = prevResolvedAt;
        revertRequests[revertIdx].codigo_sap_gerado = prevCodigoSapGerado;
        revertRequests[revertIdx].codigo_fornecedor_sap = prevCodigoFornecedorSap;
        revertRequests[revertIdx].atendente_id = prevAtendenteId;
        revertRequests[revertIdx].atendente_name = prevAtendenteName;
        this.setStorageItem(this.requestsKey, revertRequests);
      }
      return false;
    }

    await this.logStatusChange(reqId, fromStatus, toStatus, user.id, user.name, comment);
    this.logActivity(user.id, 'Solicitações', 'Alteração de Status', `Transicionou #${request.number} de ${fromStatus} para ${toStatus}.`);

    // Notify owner
    this.createNotification(
      request.solicitante_id,
      `Status Atualizado: #${request.number}`,
      `Sua solicitação foi alterada para: ${toStatus.toUpperCase()}.${comment ? ` Motivo: ${comment}` : ''}`,
      toStatus === 'rejeitada' ? 'alert' : (toStatus === 'resolvido' ? 'success' : 'info'),
      request.id,
      request.number
    );

    // Compra aprovada pelo gestor: o almoxarifado tem uma demanda nova para
    // virar RM. Sem este aviso a fila de "Abrir RM" só é vista quando alguém
    // abre a tela por conta própria. Compras de serviço não geram RM no almoxarifado.
    const ehServico = (request.tipo_compra || '')
      .trim()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase() === 'servico';

    if (toStatus === 'aprovada' && fromStatus !== 'aprovada' && request.type === 'compra' && !ehServico) {
      this.getAbrirRmNotificationRecipients().forEach(d => this.createNotification(
        d.id,
        `Abrir RM: nova demanda #${request.number}`,
        `A solicitação de compra #${request.number} de ${request.solicitante_name} foi aprovada pelo gestor e está pronta para virar RM no SAP.`,
        request.criticality >= 4 ? 'alert' : 'info',
        request.id,
        request.number
      ));
    }

    this.notifyListeners();
    return true;
  }

  private async logStatusChange(
    reqId: string, from_status: RequestStatus, to_status: RequestStatus,
    userId: string, userName: string, comment?: string
  ): Promise<void> {
    const history = this.getStorageItem<RequestStatusHistory[]>(this.historyKey, []);
    const registro: RequestStatusHistory = {
      id: 'h_' + gerarUUID(),
      request_id: reqId,
      from_status,
      to_status,
      user_id: userId,
      user_name: userName,
      comment,
      created_at: new Date().toISOString()
    };
    history.push(registro);
    this.setStorageItem(this.historyKey, history);

    await this.publishChildRow('core_solicitacoes_historico_status', registro);
  }

  /**
   * Permite que o aprovador altere uma decisao tomada previamente ou redecida a compra,
   * registrando o log completo com justificativa/parecer no historico de status.
   */
  public async updateApproverDecision(
    reqId: string,
    newStatus: RequestStatus,
    userId: string,
    justificativa: string
  ): Promise<boolean> {
    const user = this.getCurrentUser() || this.getProfiles().find(u => u.id === userId);
    if (!user) return false;

    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const request = requests[idx];
    const fromStatus = request.status;
    const prevUpdatedAt = request.updated_at;

    request.status = newStatus;
    request.updated_at = new Date().toISOString();

    requests[idx] = request;
    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(request);
    if (!published) {
      const revertRequests = this.getRequests();
      const revertIdx = revertRequests.findIndex(r => r.id === reqId);
      if (revertIdx !== -1) {
        revertRequests[revertIdx].status = fromStatus;
        revertRequests[revertIdx].updated_at = prevUpdatedAt;
        this.setStorageItem(this.requestsKey, revertRequests);
      }
      return false;
    }

    const rotuloStatusFn = (s: RequestStatus): string => {
      const rotulos: Record<string, string> = {
        pendente: 'Aguardando aprovação',
        aprovada: 'Aprovada',
        em_revisao: 'Em revisão',
        rejeitada: 'Rejeitada',
        cancelada: 'Cancelada',
      };
      return rotulos[s] || s;
    };

    const rotuloAnterior = rotuloStatusFn(fromStatus);
    const rotuloNovo = rotuloStatusFn(newStatus);
    const motivoTexto = justificativa.trim();
    const comentario = `[Decisão alterada] De "${rotuloAnterior}" para "${rotuloNovo}". ${motivoTexto ? `Justificativa: ${motivoTexto}` : ''}`.trim();

    await this.logStatusChange(reqId, fromStatus, newStatus, user.id, user.name, comentario);
    this.logActivity(
      user.id,
      'Solicitações',
      'Edição de Decisão',
      `Alterou a decisão da solicitação #${request.number} de ${rotuloAnterior} para ${rotuloNovo}. ${motivoTexto ? `Motivo: ${motivoTexto}` : ''}`.trim()
    );

    this.createNotification(
      request.solicitante_id,
      `Decisão Alterada: #${request.number}`,
      `O aprovador ${user.name} alterou a decisão para: ${rotuloNovo}.${motivoTexto ? ` Motivo: ${motivoTexto}` : ''}`,
      newStatus === 'rejeitada' || newStatus === 'cancelada' ? 'alert' : (newStatus === 'aprovada' ? 'success' : 'info'),
      request.id,
      request.number
    );

    this.notifyListeners();
    return true;
  }

  /**
   * Cancela a solicitacao (pelo solicitante ou aprovador/admin), exigindo o motivo
   * e registrando o log completo no historico.
   */
  public async cancelRequest(
    reqId: string,
    userId: string,
    motivo: string
  ): Promise<boolean> {
    const user = this.getCurrentUser() || this.getProfiles().find(u => u.id === userId);
    if (!user) return false;

    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const request = requests[idx];
    const fromStatus = request.status;
    const prevUpdatedAt = request.updated_at;

    request.status = 'cancelada';
    request.updated_at = new Date().toISOString();

    requests[idx] = request;
    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(request);
    if (!published) {
      const revertRequests = this.getRequests();
      const revertIdx = revertRequests.findIndex(r => r.id === reqId);
      if (revertIdx !== -1) {
        revertRequests[revertIdx].status = fromStatus;
        revertRequests[revertIdx].updated_at = prevUpdatedAt;
        this.setStorageItem(this.requestsKey, revertRequests);
      }
      return false;
    }

    const motivoTexto = motivo.trim();
    const comentario = `Solicitação cancelada. Motivo: ${motivoTexto}`;

    await this.logStatusChange(reqId, fromStatus, 'cancelada', user.id, user.name, comentario);
    this.logActivity(
      user.id,
      'Solicitações',
      'Cancelamento',
      `Cancelou a solicitação #${request.number}. Motivo: ${motivoTexto}`
    );

    if (request.solicitante_id !== user.id) {
      this.createNotification(
        request.solicitante_id,
        `Solicitação Cancelada: #${request.number}`,
        `Sua solicitação foi cancelada por ${user.name}. Motivo: ${motivoTexto}`,
        'alert',
        request.id,
        request.number
      );
    }

    this.notifyListeners();
    return true;
  }

  /**
   * Exclui uma solicitacao definitivamente (Supabase + cache local).
   * Usado para solicitacoes de teste, canceladas ou sob demanda administrativa.
   */
  public async deleteRequest(reqId: string): Promise<boolean> {
    const user = this.getCurrentUser();
    const requests = this.getRequests();
    const req = requests.find(r => r.id === reqId);
    if (!req) return false;

    // 1. Remove do Supabase
    if (supabase) {
      try {
        await supabase.from('core_notificacoes').delete().eq('request_id', reqId);
        await supabase.from('core_solicitacoes_historico_status').delete().eq('request_id', reqId);
        await supabase.from('core_solicitacoes_comentarios').delete().eq('request_id', reqId);
        await supabase.from('core_solicitacoes_anexos').delete().eq('request_id', reqId);
        await supabase.from('core_solicitacoes_itens').delete().eq('request_id', reqId);
        await supabase.from('sup_pend_processamento_nf').delete().eq('request_id', reqId);
        const { error } = await supabase.from('core_solicitacoes').delete().eq('id', reqId);
        if (error) {
          console.error('Falha ao excluir solicitacao no Supabase:', error);
          return false;
        }
      } catch (err) {
        console.error('Erro ao excluir solicitacao no Supabase:', err);
        return false;
      }
    }

    // 2. Remove do cache local / IndexedDB
    this.setStorageItem(this.requestsKey, requests.filter(r => r.id !== reqId));

    const items = this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);
    this.setStorageItem(this.requestItemsKey, items.filter(i => i.request_id !== reqId));

    const comments = this.getStorageItem<RequestComment[]>(this.commentsKey, []);
    this.setStorageItem(this.commentsKey, comments.filter(c => c.request_id !== reqId));

    const history = this.getStorageItem<RequestStatusHistory[]>(this.historyKey, []);
    this.setStorageItem(this.historyKey, history.filter(h => h.request_id !== reqId));

    const attachments = this.getStorageItem<any[]>(this.attachmentsKey, []);
    this.setStorageItem(this.attachmentsKey, attachments.filter(a => a.request_id !== reqId));

    const notifications = this.getStorageItem<any[]>(this.notificationsKey, []);
    if (notifications.some(n => n.request_id === reqId)) {
      this.setStorageItem(this.notificationsKey, notifications.filter(n => n.request_id !== reqId));
    }

    if (user) {
      this.logActivity(
        user.id,
        'Solicitacoes',
        'Exclusao',
        `Excluiu a solicitacao #${req.number}`
      );
    }

    this.notifyListeners();
    return true;
  }

  /**
   * Publica uma linha filha de solicitação (histórico ou comentário).
   *
   * Nenhuma das duas tabelas tem FK, então a linha sobe mesmo que a
   * solicitação-pai ainda não tenha subido. Falha de rede é registrada e não
   * desfaz a escrita local: o sync por merge preserva a linha no cache.
   */
  private async publishChildRow(
    tabela: 'core_solicitacoes_historico_status' | 'core_solicitacoes_comentarios',
    row: RequestStatusHistory | RequestComment
  ): Promise<void> {
    if (!supabase) return;

    try {
      const { error } = await supabase.from(tabela).insert(row);
      if (error) throw error;
    } catch (err) {
      console.error(`Falha ao publicar em "${tabela}" no Supabase.`, err);
    }
  }

  public async assignAtendente(reqId: string, atendenteId: string, name: string): Promise<boolean> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const prevAtendenteId = requests[idx].atendente_id;
    const prevAtendenteName = requests[idx].atendente_name;
    const prevStatus = requests[idx].status;
    const prevFirstResponseAt = requests[idx].first_response_at;
    const prevUpdatedAt = requests[idx].updated_at;

    requests[idx].atendente_id = atendenteId;
    requests[idx].atendente_name = name;
    requests[idx].status = 'em_atendimento';
    if (!requests[idx].first_response_at) {
      requests[idx].first_response_at = new Date().toISOString();
    }
    requests[idx].updated_at = new Date().toISOString();
    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(requests[idx]);
    if (!published) {
      const revertRequests = this.getRequests();
      const revertIdx = revertRequests.findIndex(r => r.id === reqId);
      if (revertIdx !== -1) {
        revertRequests[revertIdx].atendente_id = prevAtendenteId;
        revertRequests[revertIdx].atendente_name = prevAtendenteName;
        revertRequests[revertIdx].status = prevStatus;
        revertRequests[revertIdx].first_response_at = prevFirstResponseAt;
        revertRequests[revertIdx].updated_at = prevUpdatedAt;
        this.setStorageItem(this.requestsKey, revertRequests);
      }
      return false;
    }

    await this.logStatusChange(reqId, prevStatus, 'em_atendimento', atendenteId, name, 'Atendimento assumido pelo profissional.');
    this.notifyListeners();
    return true;
  }

  /**
   * Nº do ticket que o atendente de Cadastro SAP abriu numa plataforma externa
   * (Astrein, service desk da controladoria...). Texto livre e opcional: passar
   * vazio limpa o vínculo. Não mexe em status nem SLA — é só rastreabilidade.
   */
  public async updateCadastroSapTicketExterno(reqId: string, ticket: string | null): Promise<boolean> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const prev = requests[idx].ticket_externo;
    const prevUpdatedAt = requests[idx].updated_at;
    const valorLimpo = ticket?.trim() || undefined;
    if (valorLimpo === prev) return true;

    requests[idx] = { ...requests[idx], ticket_externo: valorLimpo, updated_at: new Date().toISOString() };
    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(requests[idx]);
    if (!published) {
      const revert = this.getRequests();
      const ri = revert.findIndex(r => r.id === reqId);
      if (ri !== -1) {
        revert[ri] = { ...revert[ri], ticket_externo: prev, updated_at: prevUpdatedAt };
        this.setStorageItem(this.requestsKey, revert);
      }
      return false;
    }

    const user = this.getCurrentUser();
    this.logActivity(
      user?.id || 'admin',
      'Suprimentos',
      valorLimpo ? 'Ticket Externo' : 'Ticket Externo (removido)',
      valorLimpo
        ? `Registrou o ticket externo "${valorLimpo}" na solicitação #${requests[idx].number}.`
        : `Removeu o ticket externo da solicitação #${requests[idx].number}.`,
    );
    this.notifyListeners();
    return true;
  }

  /**
   * Atualiza o codigo SAP gerado / codigo de fornecedor SAP de uma solicitacao de cadastro SAP.
   * Permite registrar ou retificar o codigo inclusive apos a conclusao/fechamento da demanda.
   */
  public async updateCadastroSapCodigo(reqId: string, codigoSap: string | null): Promise<boolean> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const prevGerado = requests[idx].codigo_sap_gerado;
    const prevFornecedor = requests[idx].codigo_fornecedor_sap;
    const prevUpdatedAt = requests[idx].updated_at;
    const valorLimpo = codigoSap?.trim() || undefined;

    const isFornecedor = requests[idx].registration_type === 'Fornecedor' || !requests[idx].registration_type;

    requests[idx] = {
      ...requests[idx],
      codigo_sap_gerado: valorLimpo,
      codigo_fornecedor_sap: isFornecedor ? valorLimpo : requests[idx].codigo_fornecedor_sap,
      updated_at: new Date().toISOString(),
    };
    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(requests[idx]);
    if (!published) {
      const revert = this.getRequests();
      const ri = revert.findIndex(r => r.id === reqId);
      if (ri !== -1) {
        revert[ri] = {
          ...revert[ri],
          codigo_sap_gerado: prevGerado,
          codigo_fornecedor_sap: prevFornecedor,
          updated_at: prevUpdatedAt,
        };
        this.setStorageItem(this.requestsKey, revert);
      }
      return false;
    }

    const user = this.getCurrentUser();
    this.logActivity(
      user?.id || 'admin',
      'Suprimentos',
      'Codigo SAP',
      valorLimpo
        ? `Atualizou o codigo SAP para "${valorLimpo}" na solicitacao #${requests[idx].number}.`
        : `Removeu o codigo SAP da solicitacao #${requests[idx].number}.`,
    );
    this.notifyListeners();
    return true;
  }

  public async finalizarServicoComRm(reqId: string, numeroRm: string): Promise<void> {
    const { data, error } = await supabase.rpc('finalizar_servico_rm_sap', {
      p_request_id: reqId, p_numero_rm: numeroRm,
    }).single();
    if (error || !data) throw new Error(error?.message || 'Não foi possível registrar a RM.');

    const comentario = data as RequestComment;
    this.setStorageItem(this.commentsKey, [
      ...this.getAllRequestComments().filter(c => c.id !== comentario.id), comentario,
    ]);
    // Espelha o que a RPC gravou: a RM conclui o serviço e registra quem finalizou.
    const user = this.getCurrentUser();
    const agora = new Date().toISOString();
    this.setStorageItem(this.requestsKey, this.getRequests().map(r => {
      if (r.id !== reqId) return r;
      const jaConcluida = r.status === 'concluida';
      return {
        ...r,
        linked_rm_number: numeroRm,
        status: 'concluida' as RequestStatus,
        atendente_id: jaConcluida ? (r.atendente_id ?? user?.id) : user?.id,
        atendente_name: jaConcluida ? (r.atendente_name ?? user?.name) : user?.name,
        resolved_at: jaConcluida ? (r.resolved_at ?? agora) : agora,
        updated_at: agora,
      };
    }));
    this.notifyListeners();
  }

  public async updateLinkedRM(reqId: string, rmNumber: string | null): Promise<boolean> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const prevLinked = requests[idx].linked_rm_number;
    const prevUpdatedAt = requests[idx].updated_at;
    const valorLimpo = rmNumber?.trim() || null;

    if ((valorLimpo || undefined) === prevLinked) return true;

    const now = new Date().toISOString();
    requests[idx] = {
      ...requests[idx],
      linked_rm_number: valorLimpo || undefined,
      updated_at: now,
    };
    this.setStorageItem(this.requestsKey, requests);

    let published = await this.publishRequestRow(requests[idx]);
    if (!published && supabase) {
      try {
        const { error } = await supabase
          .from('core_solicitacoes')
          .update({
            linked_rm_number: valorLimpo,
            updated_at: now,
          })
          .eq('id', reqId);
        if (!error) {
          published = true;
        } else {
          console.error('Falha ao atualizar linked_rm_number diretamente no Supabase:', error);
        }
      } catch (err) {
        console.error('Exceção ao atualizar linked_rm_number diretamente:', err);
      }
    }

    if (!published) {
      const revert = this.getRequests();
      const ri = revert.findIndex(r => r.id === reqId);
      if (ri !== -1) {
        revert[ri] = {
          ...revert[ri],
          linked_rm_number: prevLinked,
          updated_at: prevUpdatedAt,
        };
        this.setStorageItem(this.requestsKey, revert);
      }
      return false;
    }

    const user = this.getCurrentUser();
    if (valorLimpo) {
      this.logActivity(user?.id || 'admin', 'Suprimentos', 'Vincular RM', `Vinculou a RM #${valorLimpo} à solicitação #${requests[idx].number}.`);
    } else {
      this.logActivity(user?.id || 'admin', 'Suprimentos', 'Desvincular RM', `Removeu o vínculo de RM da solicitação #${requests[idx].number}.`);
    }

    this.notifyListeners();
    return true;
  }

  // SAP ME5A/ZL0132 Operational methods
  private normalizeRequisicaoRow(r: any): SAPRequisicao {
    return {
      ...r,
      requisicao_de_compra: r.requisicao_de_compra || '',
      item_reqc: r.item_reqc || '',
      // Cache gravado antes da quebra por PO (e as sementes offline) não têm
      // `ri_po`; deriva do par ri+PO para a identidade de linha nunca faltar.
      ri_po: r.ri_po || `${r.ri || ''}-${String(r.documento_compra || r.doc_compra || '').trim() || 'SEM-PO'}`,
      material_code: r.material_code || r.material || '',
      texto_breve: r.texto_breve || '',
      qtd_requisicao: r.qtd_requisicao !== undefined ? Number(r.qtd_requisicao) : Number(r.qtd_solicitada || 0),
      unidade_medida: r.unidade_medida || r.unidade_de_medida || 'UN',
      grupo_comprador: r.grupo_comprador || r.grupo_de_compradores || '',
      data_solicitacao: r.data_solicitacao || r.data_da_solicitacao || '',
      data_remessa: r.data_remessa || r.data_de_remessa || '',
      requisitante_name: r.requisitante_name || r.requisitante || '',
      tipo_documento: r.tipo_documento || r.tipo_de_documento || 'ZR01',
      codigo_de_eliminacao: r.codigo_de_eliminacao !== undefined ? r.codigo_de_eliminacao : (r.eliminado || false),
      presente_ultima_carga: r.presente_ultima_carga !== undefined ? r.presente_ultima_carga : true,
      pedido: r.pedido || '',
      item_status: r.item_status || 'Aguardando Cotação',
      item_status_updated_at: r.item_status_updated_at || '',
      item_status_updated_by: r.item_status_updated_by || ''
    };
  }

  public getRequisicoes(): SAPRequisicao[] {
    const raw = this.getStorageItem<any[]>(this.requisicoesKey, []);
    return raw.map(r => this.normalizeRequisicaoRow(r));
  }

  // Chave de uma linha de PO na ZL0132: RM+item, pedido e ITEM DO PEDIDO (Itm).
  // O mesmo PO pode atender o mesmo item de RM em duas linhas (mesmo material a
  // preços diferentes), então (ri, doc_compra) sozinho não identifica a linha —
  // espelha a constraint pedidosforn_ri_doc_item_unique.
  private chaveLinhaPedido(ri: any, doc: any, itm: any): string {
    return `${ri ?? ''}_${doc ?? ''}_${String(itm ?? '').trim()}`;
  }

  // Junta duas linhas de PO do mesmo item de RM: soma quantidades e valores e
  // calcula o preço médio ponderado pela quantidade, por unidade (preço / "por"),
  // para não misturar linhas cotadas por 1, 100 ou 1000.
  private consolidarLinhasPedido(a: any, b: any): any {
    const num = (v: any): number | null => (v === undefined || v === null || v === '' ? null : Number(v));
    const soma = (x: any, y: any): number | null => {
      const nx = num(x);
      const ny = num(y);
      return nx === null && ny === null ? null : (nx ?? 0) + (ny ?? 0);
    };
    const porDe = (l: any): number => {
      const n = Number(String(l.por ?? '').replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? n : 1;
    };
    const qa = num(a.qtd_pedido) ?? 0;
    const qb = num(b.qtd_pedido) ?? 0;
    const pa = num(a.preco_liquido_unit);
    const pb = num(b.preco_liquido_unit);
    const porA = porDe(a);
    const porB = porDe(b);
    const qtdTotal = qa + qb;
    const mesmoPor = porA === porB;

    let preco: number | null = pa ?? pb;
    if (qtdTotal > 0 && pa !== null && pb !== null) {
      const porUnidade = ((pa / porA) * qa + (pb / porB) * qb) / qtdTotal;
      preco = Math.round(porUnidade * (mesmoPor ? porA : 1) * 1e6) / 1e6;
    }

    // Entregue só quando todas as linhas têm MIGO; parcial segue pendente.
    const migo = a.data_migo && b.data_migo
      ? (String(a.data_migo) > String(b.data_migo) ? a.data_migo : b.data_migo)
      : null;

    return {
      ...a,
      qtd_pedido: soma(a.qtd_pedido, b.qtd_pedido),
      qtd_fornecida: soma(a.qtd_fornecida, b.qtd_fornecida),
      valor_em_brl: soma(a.valor_em_brl, b.valor_em_brl),
      valor_liquido: soma(a.valor_liquido, b.valor_liquido),
      preco_liquido_unit: preco,
      por: mesmoPor ? a.por : '1',
      data_migo: migo,
      dt_remessa: String(a.dt_remessa || '') >= String(b.dt_remessa || '') ? a.dt_remessa : b.dt_remessa,
    };
  }

  private normalizePedidoRow(p: any): SAPPedido {
    return {
      ...p,
      documento_compra: p.documento_compra || p.doc_compra || '',
      item_pedido: p.item_pedido || p.item || '',
      fornecedor_code: p.fornecedor_code || p.fornecedor_codigo || '',
      fornecedor_name: p.fornecedor_name || p.fornecedor_nome || '',
      data_pedido: p.data_pedido || p.data_doc || '',
      data_entrega_sap: p.data_entrega_sap || p.dt_remessa || '',
      valor_brl: p.valor_brl !== undefined ? Number(p.valor_brl) : (p.valor_em_brl !== undefined ? Number(p.valor_em_brl) : Number(p.valor_liquido || 0)),
      preco_liquido: p.preco_liquido !== undefined ? Number(p.preco_liquido) : (p.preco_liquido_unit !== undefined ? Number(p.preco_liquido_unit) : Number(p.valor_liquido || 0)),
      eflag_e: p.eflag_e || p.campos_extras?.eflag_e || '',
    };
  }

  private normalizePedidoFornRow(p: any): PedidoForn {
    const fornecedor_codigo = p.fornecedor_codigo || p.cod_forn || '';
    const cnpj_fornecedor = p.cnpj_fornecedor || p.cnpj || '';
    const fornecedor_name = p.fornecedor_name || p.fornecedor || '';
    const preco_liquido = p.preco_liquido !== undefined && p.preco_liquido !== null
      ? Number(p.preco_liquido)
      : (p.preco_liquido_unit !== undefined && p.preco_liquido_unit !== null
         ? Number(p.preco_liquido_unit)
         : Number(p.valor_liquido || 0));
    const data_pedido = p.data_pedido || p.data_doc || '';

    return {
      ...p,
      ri: p.ri || '',
      documento_compra: p.documento_compra || p.doc_compra || '',
      item_pedido: p.item_pedido || p.item || '',
      fornecedor_code: fornecedor_codigo,
      fornecedor_name: fornecedor_name,
      data_pedido: data_pedido,
      data_entrega_sap: p.data_entrega_sap || p.dt_remessa || '',
      valor_brl: p.valor_brl !== undefined ? Number(p.valor_brl) : (p.valor_em_brl !== undefined ? Number(p.valor_em_brl) : preco_liquido),
      preco_liquido: preco_liquido,
      eflag_e: p.eflag_e || p.campos_extras?.eflag_e || '',
      
      // Campos antigos para retrocompatibilidade
      cod_forn: fornecedor_codigo,
      cnpj: cnpj_fornecedor,
      fornecedor: fornecedor_name
    };
  }

  public getPedidos(): SAPPedido[] {
    const raw = this.getStorageItem<any[]>(this.pedidosKey, []);
    const rawPedsForn = this.getStorageItem<any[]>(this.pedidosFornKey, []);
    const eliminatedSet = new Set<string>();

    rawPedsForn.forEach(pf => {
      const eflag = String(pf.eflag_e || pf.campos_extras?.eflag_e || pf['E'] || pf['E.'] || '').trim().toUpperCase();
      if (eflag === 'L') {
        if (pf.ri) eliminatedSet.add(String(pf.ri).trim());
        if (pf.doc_compra) eliminatedSet.add(String(pf.doc_compra).trim());
        if (pf.documento_compra) eliminatedSet.add(String(pf.documento_compra).trim());
      }
    });

    return raw
      .map(p => this.normalizePedidoRow(p))
      .filter(p => {
        const eflag = String(p.eflag_e || p.campos_extras?.eflag_e || '').trim().toUpperCase();
        if (eflag === 'L') return false;
        if (p.ri && eliminatedSet.has(String(p.ri).trim())) return false;
        if (p.documento_compra && eliminatedSet.has(String(p.documento_compra).trim())) return false;
        return true;
      });
  }

  public getPedidosForn(): PedidoForn[] {
    const raw = this.getStorageItem<any[]>(this.pedidosFornKey, []);
    return raw
      .map(p => this.normalizePedidoFornRow(p))
      .filter(p => {
        const eflag = String(p.eflag_e || (p as any).campos_extras?.eflag_e || '').trim().toUpperCase();
        return eflag !== 'L';
      });
  }

  // Linhas já agregadas pela view vw_historico_pedidos (fornecedor + pedido, CRF = 'x').
  public getHistoricoPedidos(): HistoricoPedidoView[] {
    return this.getStorageItem<HistoricoPedidoView[]>(this.historicoPedidosKey, []);
  }

  // Retorna o histórico usando cache versionado: só rebaixa a view do Supabase
  // quando a versão do dataset mudou (nova importação) ou quando forçado pelo
  // botão "Atualizar". Caso contrário devolve o cache local (0 egress).
  public async fetchHistoricoPedidos(force = false): Promise<HistoricoPedidoView[]> {
    if (!supabase) return this.getHistoricoPedidos();
    try {
      const markers = await this.fetchRemoteMarkers();
      if (!force && !this.needsSync('historico_pedidos', this.historicoPedidosKey, markers)) {
        return this.getHistoricoPedidos();
      }
      const rows = await this.baixarHistoricoPedidos();
      this.setStorageItem(this.historicoPedidosKey, rows);
      this.commitDatasetMeta('historico_pedidos', markers);
      return rows;
    } catch (err) {
      console.warn('Falha ao sincronizar histórico; usando cache local.', err);
      return this.getHistoricoPedidos();
    }
  }

  // Posição de estoque (ZL0024). Diferente das views pesadas, a tabela `estoque`
  // é pequena (~2 mil linhas) e não entra na sincronização periódica: a tela do
  // Almoxarifado busca sob demanda. Cacheia em memória para não refazer a query
  // a cada navegação na mesma sessão; `force` (botão "Atualizar") ignora o cache.
  public getEstoque(): EstoqueItem[] {
    return this.getStorageItem<EstoqueItem[]>(this.estoqueKey, []);
  }

  public async fetchEstoque(force = false): Promise<EstoqueItem[]> {
    if (!supabase) return this.getEstoque();
    // O boot repõe a memória a partir do IndexedDB, então "ter cache" não quer
    // dizer "desta sessão": sem conferir a versão da importação, o aparelho
    // ficava com a ZL0024 do primeiro download até alguém tocar em Atualizar
    // (o Inventário dizia "não está na ZL0024" para item com saldo).
    const markers = await this.fetchRemoteMarkers(force);
    // Forçar (abrir o Balcão, Atualizar) também respeita o carimbo: a ZL0024 só
    // muda por importação — ver lib/releituraForcada.ts (27/11/2026).
    if (!precisaBaixar({
      versaoMudou: this.needsSync('estoque', this.estoqueKey, markers),
      forcar: force,
      baixadoEm: this.getDatasetMeta('estoque')?.fetchedAt ?? null,
      agora: Date.now(),
    })) {
      return this.getEstoque();
    }
    try {
      const rows = await this.fetchAllFromTable<EstoqueItem>('sap_zl0024_stk', '*', 1000, undefined, 'id');
      this.setStorageItem(this.estoqueKey, rows);
      this.commitDatasetMeta('estoque', markers);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar a posição de estoque; usando cache local.', err);
      return this.getEstoque();
    }
  }

  // Enriquecimento por material (último preço pago), lido de vw_estoque_analise.
  // Mesma política de `fetchEstoque`: busca sob demanda, cache em memória por
  // sessão, e fora do `syncFromSupabase` para não cobrar egress de quem nunca
  // abre o módulo. Em falha devolve o cache local — quem consome detecta a lista
  // vazia e degrada só o painel que depende dela.
  public getEstoqueAnalise(): EstoqueAnalise[] {
    return this.getStorageItem<EstoqueAnalise[]>(this.estoqueAnaliseKey, []);
  }

  public async fetchEstoqueAnalise(force = false): Promise<EstoqueAnalise[]> {
    if (!supabase) return this.getEstoqueAnalise();
    if (!force && this.cache.has(this.estoqueAnaliseKey)) {
      return this.getEstoqueAnalise();
    }
    try {
      const rows = await this.fetchAllFromTable<EstoqueAnalise>('vw_estoque_analise', '*', 1000);
      this.setStorageItem(this.estoqueAnaliseKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar a análise de estoque; usando cache local.', err);
      return this.getEstoqueAnalise();
    }
  }

  // Movimentações de Estoque (MB51) e as análises derivadas. Mesma política de
  // `fetchEstoque`: busca sob demanda, cache em memória por sessão, fora do
  // `syncFromSupabase` para não cobrar egress de quem nunca abre o módulo.
  //
  // A leitura vem de `vw_mb51_classificado`, não da tabela crua: a view já traz
  // a descrição do TMV e a categoria funcional do movimento. O join TMV ->
  // descrição costumava ser feito em memória aqui; passou para o banco porque
  // as views de FIFO e giro precisam da mesma classificação e ela não pode
  // divergir entre as duas camadas.
  public getMb51(): MB51Classificado[] {
    return this.getStorageItem<MB51Classificado[]>(this.mb51Key, []);
  }

  // `force` (Atualizar, depois de importar) não rebaixa tudo: confere o carimbo
  // e baixa só as linhas novas — ver lib/mb51Incremental.ts (27/11/2026).
  public async fetchMb51(force = false): Promise<MB51Classificado[]> {
    if (!supabase) return this.getMb51();
    const temCache = this.cache.has(this.mb51Key);
    if (!force && temCache) {
      return this.getMb51();
    }
    try {
      const meta = this.getStorageItem<MetaMb51 | null>(this.mb51MetaKey, null);
      const markers = await this.fetchRemoteMarkers(true).catch(() => null);
      const versaoRemota = markers?.get('mb51_mov_estoque')?.version ?? null;
      const plano = planoMb51({ temCache, meta, versaoRemota, agora: Date.now() });
      if (plano === 'usar_cache') return this.getMb51();

      if (plano === 'delta' && meta) {
        const novas = await this.fetchAllPorChave<MB51Classificado>('vw_mb51_classificado', 'id', q => q.gt('id', meta.maiorId));
        const juntas = mesclarMb51(this.getMb51(), novas);
        const { count, error } = await supabase.from('vw_mb51_classificado').select('id', { count: 'exact', head: true });
        // Contagem diferente: alguma linha saiu (ou o delta falhou) — baixa tudo abaixo.
        if (!error && count === juntas.length) {
          this.setStorageItem(this.mb51Key, juntas);
          this.setStorageItem<MetaMb51>(this.mb51MetaKey, { versao: versaoRemota, maiorId: maiorIdMb51(juntas), completoEm: meta.completoEm });
          return juntas;
        }
      }

      const rows = await this.fetchAllPorChave<MB51Classificado>('vw_mb51_classificado', 'id');
      this.setStorageItem(this.mb51Key, rows);
      this.setStorageItem<MetaMb51>(this.mb51MetaKey, { versao: versaoRemota, maiorId: maiorIdMb51(rows), completoEm: new Date().toISOString() });
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar as movimentações de estoque (MB51); usando cache local.', err);
      return this.getMb51();
    }
  }

  // Camadas FIFO (vw_estoque_camadas_fifo): ~4 mil linhas. Sustenta as abas de
  // Idade do Estoque e Urgência de Compra.
  public getCamadasFifo(): EstoqueCamadaFifo[] {
    return this.getStorageItem<EstoqueCamadaFifo[]>(this.camadasFifoKey, []);
  }

  public async fetchCamadasFifo(force = false): Promise<EstoqueCamadaFifo[]> {
    if (!supabase) return this.getCamadasFifo();
    if (!force && this.cache.has(this.camadasFifoKey)) {
      return this.getCamadasFifo();
    }
    try {
      const rows = await this.fetchAllFromTable<EstoqueCamadaFifo>('vw_estoque_camadas_fifo', '*', 1000);
      this.setStorageItem(this.camadasFifoKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar as camadas FIFO de estoque; usando cache local.', err);
      return this.getCamadasFifo();
    }
  }

  // Giro e cobertura por material (vw_estoque_giro): ~2,1 mil linhas.
  public getGiroEstoque(): EstoqueGiro[] {
    return this.getStorageItem<EstoqueGiro[]>(this.giroEstoqueKey, []);
  }

  public async fetchGiroEstoque(force = false): Promise<EstoqueGiro[]> {
    if (!supabase) return this.getGiroEstoque();
    if (!force && this.cache.has(this.giroEstoqueKey)) {
      return this.getGiroEstoque();
    }
    try {
      const rows = await this.fetchAllFromTable<EstoqueGiro>('vw_estoque_giro', '*', 1000);
      this.setStorageItem(this.giroEstoqueKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar o giro de estoque; usando cache local.', err);
      return this.getGiroEstoque();
    }
  }

  // Base de reposição (vw_estoque_reposicao): um registro por material com o
  // consumo medido na janela de PRODUÇÃO e o lead time real. ~2,1 mil linhas.
  public getReposicao(): EstoqueReposicao[] {
    return this.getStorageItem<EstoqueReposicao[]>(this.reposicaoKey, []);
  }

  public async fetchReposicao(force = false): Promise<EstoqueReposicao[]> {
    if (!supabase) return this.getReposicao();
    if (!force && this.cache.has(this.reposicaoKey)) {
      return this.getReposicao();
    }
    try {
      const rows = await this.fetchAllFromTable<EstoqueReposicao>('vw_estoque_reposicao', '*', 1000);
      this.setStorageItem(this.reposicaoKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar a base de reposição; usando cache local.', err);
      return this.getReposicao();
    }
  }

  // Contratos (ME3N). Mesma política de `fetchEstoque`: tabela "foto do
  // momento", busca sob demanda, cache em memória por sessão. Tenta
  // `me3n_contratos` com fallback para `me3m_contratos` (nome antigo), espelhando
  // o fallback de leitura já usado em `importME3NRaw`.
  public getContratos(): ContratoME3N[] {
    return this.getStorageItem<ContratoME3N[]>(this.contratosKey, []);
  }

  public async fetchContratos(force = false): Promise<ContratoME3N[]> {
    if (!supabase) return this.getContratos();
    if (!force && this.cache.has(this.contratosKey)) {
      return this.getContratos();
    }
    try {
      let rows: ContratoME3N[];
      try {
        rows = await this.fetchAllFromTable<ContratoME3N>('sap_me3n_contrato', '*', 1000, undefined, 'id');
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (err?.code === '42P01' || msg.includes('does not exist') || msg.includes('not find')) {
          rows = await this.fetchAllFromTable<ContratoME3N>('me3m_contratos', '*', 1000, undefined, 'id');
        } else {
          throw err;
        }
      }
      this.setStorageItem(this.contratosKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar contratos (ME3N); usando cache local.', err);
      return this.getContratos();
    }
  }

  // Campos complementares de contrato (gestor, escopo, parcela, modalidade,
  // vigência em texto livre, status) — mora em `contratos_detalhes`, separada
  // de `me3n_contratos`, para sobreviver a reimportações ME3N. Mesma política
  // de cache das demais tabelas pequenas.
  public getContratosDetalhes(): ContratoDetalhes[] {
    return this.getStorageItem<ContratoDetalhes[]>(this.contratosDetalhesKey, []);
  }

  public async fetchContratosDetalhes(force = false): Promise<ContratoDetalhes[]> {
    if (!supabase) return this.getContratosDetalhes();
    if (!force && this.cache.has(this.contratosDetalhesKey)) {
      return this.getContratosDetalhes();
    }
    try {
      const rows = await this.fetchAllFromTable<ContratoDetalhes>('contratos_detalhes', '*', 1000);
      this.setStorageItem(this.contratosDetalhesKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar os detalhes de contratos; usando cache local.', err);
      return this.getContratosDetalhes();
    }
  }

  /** Upsert de um contrato inteiro — a tela sempre envia o formulário completo. */
  public async saveContratoDetalhes(patch: ContratoDetalhes): Promise<ContratoDetalhes> {
    if (!supabase) throw new Error('Sem conexão com o servidor.');
    const user = this.getCurrentUser();
    const row: ContratoDetalhes = {
      ...patch,
      updated_by: user?.name || 'Sistema',
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('contratos_detalhes').upsert(row, { onConflict: 'documento_compras' });
    if (error) throw error;

    const lista = this.getContratosDetalhes().filter(d => d.documento_compras !== row.documento_compras);
    lista.push(row);
    this.setStorageItem(this.contratosDetalhesKey, lista);
    this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Editar Contrato', `Editou os dados complementares do contrato ${row.documento_compras}.`);
    return row;
  }

  /** Atualiza especificamente o Tipo de um contrato (PJ, Serviço, Material). */
  public async updateContratoTipo(documentoCompras: string, tipo: ContratoTipo | null): Promise<ContratoDetalhes> {
    const existentes = this.getContratosDetalhes().find(d => d.documento_compras === documentoCompras);
    const patch: ContratoDetalhes = {
      documento_compras: documentoCompras,
      ...(existentes || {}),
      tipo,
    };
    return this.saveContratoDetalhes(patch);
  }

  // Anexos de contrato. Mesmo bucket dos anexos de solicitação
  // (`request-attachments`), caminho próprio (`contratos/<documento>/...`) —
  // evita precisar de bucket e policy de Storage novos.
  public getContratoAnexos(documentoCompras: string): ContratoAnexo[] {
    return this.getStorageItem<ContratoAnexo[]>(this.contratoAnexosKey, [])
      .filter(a => a.documento_compras === documentoCompras);
  }

  public async fetchContratoAnexos(force = false): Promise<ContratoAnexo[]> {
    if (!supabase) return this.getStorageItem<ContratoAnexo[]>(this.contratoAnexosKey, []);
    if (!force && this.cache.has(this.contratoAnexosKey)) {
      return this.getStorageItem<ContratoAnexo[]>(this.contratoAnexosKey, []);
    }
    try {
      const rows = await this.fetchAllFromTable<ContratoAnexo>('contrato_anexos', '*', 1000);
      this.setStorageItem(this.contratoAnexosKey, rows);
      return rows;
    } catch (err) {
      console.warn('Falha ao buscar os anexos de contratos; usando cache local.', err);
      return this.getStorageItem<ContratoAnexo[]>(this.contratoAnexosKey, []);
    }
  }

  public async uploadContratoAnexos(
    documentoCompras: string,
    prepared: PreparedAttachment[]
  ): Promise<{ uploaded: number; failed: string[] }> {
    const failed: string[] = [];
    let uploaded = 0;
    if (prepared.length === 0) return { uploaded, failed };
    if (!supabase) return { uploaded, failed: prepared.map(p => p.name) };

    const user = this.getCurrentUser();
    const lista = this.getStorageItem<ContratoAnexo[]>(this.contratoAnexosKey, []);

    for (const p of prepared) {
      try {
        const ext = p.name.split('.').pop() || 'bin';
        const path = `contratos/${documentoCompras}/${gerarUUID()}.${ext}`;

        const { error: upErr } = await supabase.storage
          .from(ATTACHMENTS_BUCKET)
          .upload(path, p.blob, { contentType: p.mimeType, upsert: false });
        if (upErr) throw upErr;

        const row: ContratoAnexo = {
          id: gerarUUID(),
          documento_compras: documentoCompras,
          name: p.name,
          storage_path: path,
          mime_type: p.mimeType,
          size: p.sizeCompressed,
          uploaded_by: user?.id,
          created_at: new Date().toISOString(),
        };

        const { error: dbErr } = await supabase.from('contrato_anexos').insert(row);
        if (dbErr) throw dbErr;

        lista.push(row);
        uploaded++;
      } catch (err) {
        console.error(`Falha ao enviar o anexo "${p.name}".`, err);
        failed.push(p.name);
      }
    }

    this.setStorageItem(this.contratoAnexosKey, lista);
    if (uploaded > 0) {
      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Anexar Documento', `Anexou ${uploaded} documento(s) ao contrato ${documentoCompras}.`);
    }
    return { uploaded, failed };
  }

  public async deleteContratoAnexo(anexoId: string): Promise<string | null> {
    if (!supabase) return 'Sem conexão com o servidor.';
    const lista = this.getStorageItem<ContratoAnexo[]>(this.contratoAnexosKey, []);
    const anexo = lista.find(a => a.id === anexoId);
    if (!anexo) return 'Anexo não encontrado.';

    try {
      const { error: storageErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove([anexo.storage_path]);
      if (storageErr) console.error(`Falha ao remover o arquivo "${anexo.storage_path}" do Storage.`, storageErr);

      const { error: dbErr } = await supabase.from('contrato_anexos').delete().eq('id', anexoId);
      if (dbErr) throw dbErr;
    } catch (err) {
      console.error('Falha ao excluir o anexo do contrato.', err);
      return 'Não foi possível excluir o anexo. Tente novamente.';
    }

    this.signedUrlCache.delete(anexo.storage_path);
    this.setStorageItem(this.contratoAnexosKey, lista.filter(a => a.id !== anexoId));
    const user = this.getCurrentUser();
    this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Excluir Anexo', `Excluiu o anexo "${anexo.name}" do contrato ${anexo.documento_compras}.`);
    return null;
  }

  // Linhas da view enxuta vw_historico_fornecedores_sem_po (só materiais com
  // requisição "Sem PO" em aberto). Ver comentário de historicoSemPOKey.
  public getHistoricoFornecedoresSemPO(): HistoricoPedidoView[] {
    return this.getStorageItem<HistoricoPedidoView[]>(this.historicoSemPOKey, []);
  }

  // Como a view já filtra pelos materiais em aberto (conjunto pequeno), não é
  // preciso cortar por data: baixa o histórico completo desses materiais,
  // incluindo compras antigas — que é justamente o que a tela de compras
  // precisa para sugerir fornecedores quando ainda não há PO.
  public async fetchHistoricoFornecedoresSemPO(force = false): Promise<HistoricoPedidoView[]> {
    if (!supabase) return this.getHistoricoFornecedoresSemPO();
    try {
      const markers = await this.fetchRemoteMarkers();
      // Meta própria ('historico_sem_po'), independente da meta de
      // 'historico_pedidos' — são caches locais distintos e não podem
      // compartilhar o mesmo carimbo de "última sincronização", senão um
      // rebaixa e "adianta o relógio" do outro sem realmente atualizá-lo.
      // A versão comparada, porém, é a de 'historico_pedidos' (mesma origem
      // de dados, bumped nas importações de ZL0132/pedidosforn).
      const metaDataset = 'historico_sem_po';
      const hasCache = this.cache.has(this.historicoSemPOKey);
      const meta = this.getDatasetMeta(metaDataset);
      const marker = markers?.get('historico_pedidos');
      const upToDate = !!meta && hasCache && (!marker || meta.version === marker.version);
      if (!force && upToDate) {
        return this.getHistoricoFornecedoresSemPO();
      }
      const rows = await this.fetchAllFromTable<HistoricoPedidoView>('vw_historico_fornecedores_sem_po');
      this.setStorageItem(this.historicoSemPOKey, rows);
      const now = new Date().toISOString();
      this.setStorageItem(this.datasetMetaKey(metaDataset), {
        version: marker?.version ?? 0,
        updatedAt: marker?.updatedAt ?? now,
        fetchedAt: now,
      });
      return rows;
    } catch (err) {
      console.warn('Falha ao sincronizar histórico de fornecedores (Sem PO); usando cache local.', err);
      return this.getHistoricoFornecedoresSemPO();
    }
  }

  // Auditoria de preços: uma linha por compra de 2026 com a referência do
  // material corrigida pelo IPCA (vw_auditoria_compras).
  public getAuditoriaCompras(): AuditoriaCompra[] {
    return this.getStorageItem<AuditoriaCompra[]>(this.auditoriaComprasKey, []);
  }

  /**
   * Rebaixa a auditoria só quando a origem mudou. Meta própria
   * ('auditoria_compras') pelo mesmo motivo de `historico_sem_po`: caches
   * distintos não podem compartilhar carimbo de sincronização, senão um
   * "adianta o relógio" do outro. A versão comparada é a de
   * 'historico_pedidos', que é a mesma origem (pedidosforn) e já é incrementada
   * nas importações.
   *
   * A referência também muda quando o IBGE publica um mês novo, mas isso não
   * mexe na versão do dataset. Por isso o botão "Atualizar" da aba passa
   * `force` — é o caminho para pegar IPCA novo sem esperar importação.
   */
  public async fetchAuditoriaCompras(force = false): Promise<AuditoriaCompra[]> {
    if (!supabase) return this.getAuditoriaCompras();
    try {
      const markers = await this.fetchRemoteMarkers();
      const metaDataset = 'auditoria_compras';
      const hasCache = this.cache.has(this.auditoriaComprasKey);
      const meta = this.getDatasetMeta(metaDataset);
      const marker = markers?.get('historico_pedidos');
      const upToDate = !!meta && hasCache && (!marker || meta.version === marker.version);
      if (!force && upToDate) {
        return this.getAuditoriaCompras();
      }
      const rows = await this.fetchAllFromTable<AuditoriaCompra>('vw_auditoria_compras');
      this.setStorageItem(this.auditoriaComprasKey, rows);
      const now = new Date().toISOString();
      this.setStorageItem(this.datasetMetaKey(metaDataset), {
        version: marker?.version ?? 0,
        updatedAt: marker?.updatedAt ?? now,
        fetchedAt: now,
      });
      return rows;
    } catch (err) {
      console.warn('Falha ao sincronizar a auditoria de preços; usando cache local.', err);
      return this.getAuditoriaCompras();
    }
  }

  /**
   * As compras passadas de UM material, já corrigidas — o drill-down que torna
   * a mediana conferível.
   *
   * Buscado sob demanda e não sincronizado: são 6,5 mil linhas no total, e o
   * usuário abre um punhado delas por sessão. Baixar todas para exibir cinco é
   * o tipo de egress que a otimização do projeto existe para evitar.
   */
  public async fetchAuditoriaHistoricoMaterial(material: string): Promise<AuditoriaHistoricoMaterial[]> {
    if (!supabase || !material) return [];
    try {
      const { data, error } = await supabase
        .from('vw_auditoria_historico_material')
        .select('*')
        .eq('material', material)
        .order('data_doc', { ascending: false });
      if (error) throw error;
      return (data || []) as AuditoriaHistoricoMaterial[];
    } catch (err) {
      console.warn(`Falha ao buscar o histórico do material ${material}.`, err);
      return [];
    }
  }

  public getContatosForn(): ContatoFornecedor[] {
    return this.getStorageItem<ContatoFornecedor[]>(this.contatosKey, []);
  }

  // Chamado após cadastrar/editar um contato: rebaixa apenas a tabela de
  // contatos (leve) e incrementa a versão do dataset, em vez de disparar o
  // sync completo de todas as tabelas. Alinha o carimbo local e avisa os demais
  // clientes (que rebaixarão contatos na próxima abertura).
  public async syncContatos(): Promise<void> {
    if (!supabase) return;
    try {
      await this.syncSimpleTable('sup_fornecedores_contatos', this.contatosKey, true);
      await this.bumpDatasetVersion('contatos', this.getContatosForn().length);
      this.notifyListeners();
    } catch (err) {
      console.warn('Falha ao sincronizar contatos após escrita.', err);
    }
  }

  // Preço unitário de um pedido = preço líquido (por base de preço) dividido
  // pela coluna "Por" do SAP (Preiseinheit). Ex.: preço 177,63 "por" 100 →
  // 1,7763/unidade. "Por" vazio/ausente/não-numérico é tratado como 1.
  private precoUnitarioDoPedido(ped?: Partial<SAPPedido>): number | undefined {
    if (!ped || ped.preco_liquido === undefined || ped.preco_liquido === null || isNaN(ped.preco_liquido)) return undefined;
    const porNum = Number(String(ped.por ?? '').trim().replace(',', '.'));
    const divisor = isNaN(porNum) || porNum === 0 ? 1 : porNum;
    return ped.preco_liquido / divisor;
  }

  public getEnrichedSAPRequisicoes(): EnrichedSAPRecord[] {
    const reqs = this.getRequisicoes().filter(r => !r.codigo_de_eliminacao);
    // Cache local 'pedidos', alimentado por `vw_sap_pedidos_enriquecidos` (ver
    // a tarefa de sync homônima). Só é consultado no ramo offline/semente mais
    // abaixo — online, quem manda é o que o servidor já computou.
    // Não confundir com a tabela `pedidos` do Supabase, que é resquício da
    // reestruturação de 27/08/2026 e não alimenta mais nada deste caminho.
    const peds = this.getPedidos();
    const pedsMap = new Map(peds.map(p => [p.ri, p]));

    // O cache 'pedidosforn' (ZL0132, hoje `sap_zl0132_po`) é a fonte
    // autoritativa do número do PO. O servidor
    // (`vw_sap_requisicoes_enriquecidas` → mv_pedido_atual_por_ri) já faz o
    // JOIN correto. O cliente DEVE confiar em raw.documento_compra e NÃO
    // sobrescrever com o cache 'pedidos'.
    // Aqui apenas: (a) construir set de eliminados para verificação local de eflag_e='L'
    //              (b) manter mapa de pedidosForn ativo por RI para fallback offline e dados financeiros.
    const rawPedsForn = this.getStorageItem<any[]>(this.pedidosFornKey, []);
    const eliminatedCompositeKeys = new Set<string>();
    // Indexado por RI+PO, não só por RI: um item de RM pode ter vários pedidos,
    // e cada linha da tela precisa do SEU pedido (fornecedor, quantidade,
    // preço), não do mais recente do item.
    const pedsFornByRiDoc = new Map<string, any>();
    // Fallback offline: o PO mais recente do RI, para quando o servidor não
    // trouxe `documento_compra` na linha (cache de semente).
    const pedsFornByRi = new Map<string, any>();

    rawPedsForn.forEach(pf => {
      const eflag = String(pf.eflag_e || pf.campos_extras?.eflag_e || pf['E'] || pf['E.'] || '').trim().toUpperCase();
      const doc = String(pf.doc_compra || pf.documento_compra || '').trim();
      const ri = String(pf.ri || '').trim();
      if (eflag === 'L') {
        if (ri && doc) eliminatedCompositeKeys.add(ri + '_' + doc);
      } else {
        // Mesmo PO pode ter várias linhas (Itm) para o mesmo item de RM:
        // consolida somando quantidade/valor, com preço médio ponderado —
        // mesma regra da mv_pedidos_por_ri no servidor.
        if (ri && doc) {
          const k = ri + '_' + doc;
          const anterior = pedsFornByRiDoc.get(k);
          pedsFornByRiDoc.set(k, anterior ? this.consolidarLinhasPedido(anterior, pf) : pf);
        }
        // Manter o registro mais recente por RI (data_doc DESC)
        if (ri) {
          const existing = pedsFornByRi.get(ri);
          const pfDate = String(pf.data_doc || '');
          const exDate = existing ? String(existing.data_doc || '') : '';
          if (!existing || pfDate > exDate) pedsFornByRi.set(ri, pf);
        }
      }
    });

    // Linha eliminada só derruba o par RI+PO quando NÃO sobrou linha ativa nele
    // (o PO pode ter um Itm cancelado e outro vivo para o mesmo item de RM).
    pedsFornByRiDoc.forEach((_, k) => eliminatedCompositeKeys.delete(k));


    return reqs.map(r => {
      // raw.documento_compra vem de `vw_sap_requisicoes_enriquecidas` (JOIN com sap_zl0132_po via mv_pedidos_por_ri).
      // É a fonte correta. Fallback para modo offline/semente: cache local da pedidosforn.
      const raw = r as any;
      const rawDocCompra = String(raw.documento_compra || '').trim();
      const localPf = pedsFornByRi.get(String(r.ri || '').trim());
      const localDocCompra = String(localPf?.doc_compra || localPf?.documento_compra || '').trim();

      // RM de serviço (começa com "17"): o PO muitas vezes não chega via ZL0132/pedidosforn,
      // mas já vem preenchido no próprio ME5A (coluna "Pedido"). Usar como último fallback,
      // só quando servidor/pedidosforn não encontraram PO nenhum para essa RM.
      const isServicoRM = String(r.requisicao_de_compra || '').trim().startsWith('17');
      const pedidoME5A = isServicoRM ? String((r as any).pedido || '').trim() : '';

      // PO efetivo: servidor tem precedência; fallback para pedidosForn local (offline);
      // por último, para RM de serviço, o número de pedido informado no próprio ME5A.
      const docCompra = rawDocCompra || localDocCompra || pedidoME5A;

      // Verificacao de eliminacao: eflag_e = 'L' na pedidosForn (por RI+doc —
      // eflag_e e por linha do pedido, nao pelo PO inteiro, e um mesmo numero
      // de PO pode ter itens ativos e itens cancelados) ou informado na view (eflag_po).
      const isDocEliminated = (raw.eflag_po && String(raw.eflag_po).trim().toUpperCase() === 'L')
        || !!(docCompra && r.ri && eliminatedCompositeKeys.has(String(r.ri).trim() + '_' + docCompra));

      // is_contrato: identificacao via categoria_do_item='D' foi removida.
      // A origem contrato agora e determinada exclusivamente pelo contrato_po preenchido
      // (EKPO-KONNR da ZL0132), normalizado em src/lib/contratoPedido.ts.
      const isContrato = false;

      const hasPO = !!docCompra
        && docCompra !== '—' && docCompra !== '0'
        && docCompra !== 'undefined' && docCompra !== 'null'
        && !isDocEliminated;

      // Para contrato sem pedido casado, não há linha de PO de onde tirar
      // preço/quantidade — os campos financeiros ficam vazios, como já ficavam.
      const temDocReal = hasPO && !!docCompra && !isDocEliminated;

      // Dados do pedido DESTA linha. A view já traz preço/quantidade do PO
      // (preco_unit_po, valor_po, qtd_po); o cache local da ZL0132, casado por
      // RI+PO, cobre o modo offline e as linhas de semente.
      const activePf = temDocReal
        ? (pedsFornByRiDoc.get(String(r.ri || '').trim() + '_' + docCompra) || localPf)
        : undefined;
      // Contrato guarda-chuva do PO (EKPO-KONNR). A view enriquecida expõe
      // `contrato_po`; enquanto a migration que a alimenta não estiver
      // aplicada, o valor vem da própria linha da ZL0132 no cache local, que
      // sempre carregou a coluna. `'0'`/vazio significam "sem contrato" e são
      // normalizados em `src/lib/contratoPedido.ts`.
      const contrato_po = hasPO ? (raw.contrato_po ?? activePf?.contrato ?? undefined) : undefined;
      const item_contrato_po = hasPO ? (raw.item_contrato_po ?? activePf?.item_contrato ?? undefined) : undefined;
      const tipo_doc_po = hasPO ? (raw.tipo_doc_po ?? activePf?.tipo_doc_compra ?? undefined) : undefined;

      const precoUnitDaView = raw.preco_unit_po !== undefined && raw.preco_unit_po !== null
        ? this.precoUnitarioDoPedido({ preco_liquido: Number(raw.preco_unit_po), por: raw.por_po } as any)
        : undefined;
      const preco_unitario = hasPO
        ? (precoUnitDaView ?? (activePf ? this.precoUnitarioDoPedido(this.normalizePedidoFornRow(activePf)) : undefined))
        : undefined;
      const valorDaView = raw.valor_po !== undefined && raw.valor_po !== null ? Number(raw.valor_po) : undefined;
      const valor_total = hasPO
        ? (valorDaView ?? (activePf
            ? (activePf.valor_em_brl !== undefined && activePf.valor_em_brl !== null
                ? Number(activePf.valor_em_brl)
                : activePf.valor_liquido !== undefined && activePf.valor_liquido !== null
                  ? Number(activePf.valor_liquido)
                  : undefined)
            : undefined))
        : undefined;
      const qtd_po = hasPO
        ? (raw.qtd_po !== undefined && raw.qtd_po !== null
            ? Number(raw.qtd_po)
            : (activePf?.qtd_pedido !== undefined && activePf?.qtd_pedido !== null ? Number(activePf.qtd_pedido) : undefined))
        : undefined;
      // Entrega parcial: a ZL0132 diz quanto de cada pedido já foi fornecido.
      // Vem como string do PostgREST (numeric), então converte aqui — comparar
      // string com número marcaria item completo como parcial.
      const numeroOuIndef = (v: any): number | undefined =>
        v === undefined || v === null || v === '' ? undefined : Number(v);
      const qtd_fornecida_po = hasPO
        ? (numeroOuIndef(raw.qtd_fornecida_po) ?? numeroOuIndef(activePf?.qtd_fornecida))
        : undefined;

      if (raw.status_requisicao === 'Sem PO' || raw.status_requisicao === 'Processado') {
        // Modo online: servidor já computou status e métricas usando pedidosforn.
        // Confiar em raw.*; apenas recalcular status_requisicao considerando eliminação local.
        const status_requisicao = hasPO ? 'Processado' : 'Sem PO';

        // Dias do processo em dias úteis, refeitos com a data de HOJE: a cópia
        // da view só é baixada a cada importação SAP e os dias ficariam
        // parados na data da carga. Mesma regra de core_dias_uteis no banco.
        const hojeLocal = dataHojeLocal();
        const meta = Number(raw.lead_time_compras_meta);
        const metaValida = Number.isFinite(meta) ? meta : 30;
        const dias_em_aberto = diasUteisEntre(r.data_solicitacao, hojeLocal);
        const atraso_comprador = Math.max(0, diasUteisEntre(r.data_solicitacao, raw.data_migo || hojeLocal) - metaValida);
        const statusServidor = hasPO
          ? raw.status_atualizado
          : (raw.status_atualizado === 'Concluído' ? 'No Prazo' : raw.status_atualizado);
        const status_atualizado = STATUS_DERIVADOS_DO_ATRASO.has(String(statusServidor ?? ''))
          ? statusPorAtraso(atraso_comprador)
          : statusServidor;

        return {
          ...r,
          // Campos do PO: raw vem do servidor (já de pedidosforn via mv_pedido_atual_por_ri)
          item_pedido: hasPO ? (raw.item_pedido || activePf?.item || undefined) : undefined,
          fornecedor_code: hasPO ? (raw.fornecedor_code || activePf?.fornecedor_codigo || undefined) : undefined,
          fornecedor_name: hasPO ? (raw.fornecedor_name || activePf?.fornecedor_nome || undefined) : undefined,
          data_pedido: hasPO ? (raw.data_pedido || activePf?.data_doc || undefined) : undefined,
          data_entrega_sap: hasPO ? (raw.data_entrega_sap || activePf?.dt_remessa || undefined) : undefined,
          documento_compra: temDocReal ? docCompra : null,
          is_contrato: isContrato,
          contrato_po,
          item_contrato_po,
          tipo_doc_po,
          criado_por_pedido: hasPO ? (raw.criado_por_pedido || activePf?.criado_por_pedido || undefined) : undefined,
          data_migo: hasPO ? (raw.data_migo || activePf?.data_migo || undefined) : undefined,
          crf_po: hasPO ? (raw.crf_po || undefined) : undefined,
          preco_unitario,
          valor_total,
          qtd_po,
          qtd_fornecida_po,
          qtd_pedida_total: numeroOuIndef(raw.qtd_pedida_total),
          qtd_fornecida_total: numeroOuIndef(raw.qtd_fornecida_total),
          unidade_po: hasPO ? (raw.unidade_po || activePf?.unidade_medida_pedido || undefined) : undefined,
          total_pos: typeof raw.total_pos === 'number' ? raw.total_pos : (hasPO ? 1 : 0),
          natureza: raw.natureza,
          status_requisicao,
          lead_time_compras_meta: raw.lead_time_compras_meta,
          dias_em_aberto,
          atraso_comprador,
          faixa_atraso: faixaAtrasoComprador(atraso_comprador),
          alerta: alertaAtrasoComprador(atraso_comprador, raw.natureza),
          status_atualizado
        } as EnrichedSAPRecord;
      }

      // Modo offline/semente: raw.status_requisicao não veio do servidor.
      // Recalcular localmente; o cache 'pedidos' entra como fallback de dados de entrega.
      const ped = pedsMap.get(r.ri);
      const p = (hasPO ? (ped || {}) : {}) as Partial<SAPPedido>;

      // Derived nature mapping
      let natureza = 'Outros';
      const td = r.tipo_documento ? r.tipo_documento.toUpperCase().trim() : '';
      if (td === 'ZR01') natureza = 'Normal';
      else if (td === 'ZR02') natureza = 'Urgente';
      else if (td === 'ZR03') natureza = 'Máquina Parada';
      else if (td === 'ZR04') natureza = 'Equipamento pesado';
      else if (td === 'ZR05') natureza = 'Exportação normal';
      else if (td === 'ZR06') natureza = 'Exportação urgente';
      else if (td === 'ZR07') natureza = 'Exportação máquina parada';
      else if (td === 'ZR08') natureza = 'Exportação equipamento pesado';
      else if (td === 'ZR09') natureza = 'Orçamento';
      else if (td === 'ZR10') natureza = 'Subempreitada';
      else if (td === 'ZR11') natureza = 'Serviço - Normal';
      else if (td === 'ZR16') natureza = 'Serviço - Urgente';
      else if (td === 'ZR17') natureza = 'Serviço - MP';

      // Status: DEVE VIR DA PEDIDOSFORN
      const status_requisicao = hasPO ? 'Processado' : 'Sem PO';

      // Lead time meta (in days)
      let lead_time_compras_meta = 30;
      const natureLower = natureza.toLowerCase();
      if (natureLower.includes('urgente')) {
        lead_time_compras_meta = 6;
      } else if (natureLower.includes('máquina parada') || natureLower.includes('mp')) {
        lead_time_compras_meta = 2;
      } else if (natureLower.includes('normal')) {
        lead_time_compras_meta = 15;
      }

      // Check delivery details
      const data_migo = hasPO
        ? (p.campos_extras?.data_migo || p.campos_extras?.['data_migo'] || (p as any).data_migo || activePf?.data_migo)
        : undefined;
      const status_entrega = data_migo ? 'Entregue' : 'Não Entregue';
      const isDelivered = status_entrega === 'Entregue';

      // Dias úteis (seg–sex, sem feriados nacionais) — mesma regra do banco.
      const data_referencia_prazo: string = hasPO && isDelivered && data_migo
        ? String(data_migo)
        : hasPO && (p.data_pedido || activePf?.data_doc)
        ? String(p.data_pedido || activePf?.data_doc)
        : dataHojeLocal();

      const dias_em_aberto = diasUteisEntre(r.data_solicitacao, data_referencia_prazo);
      const atraso_comprador = Math.max(0, dias_em_aberto - lead_time_compras_meta);
      const faixa_atraso = faixaAtrasoComprador(atraso_comprador);
      const alerta = alertaAtrasoComprador(atraso_comprador, natureza);

      let status_atualizado = 'No Prazo';
      if (status_requisicao === 'Processado' && isDelivered) {
        status_atualizado = 'Concluído';
      } else if (r.campos_extras?.['status_processamento'] === 'A' || r.campos_extras?.status_processamento === 'A' || (r as any).status_processamento === 'A') {
        status_atualizado = 'Em Cotação';
      } else {
        status_atualizado = statusPorAtraso(atraso_comprador);
      }

      return {
        ...r,
        item_pedido: hasPO ? (p.item_pedido || activePf?.item || undefined) : undefined,
        fornecedor_code: hasPO ? (p.fornecedor_code || activePf?.fornecedor_codigo || undefined) : undefined,
        fornecedor_name: hasPO ? (p.fornecedor_name || activePf?.fornecedor_nome || undefined) : undefined,
        data_pedido: hasPO ? (p.data_pedido || activePf?.data_doc || undefined) : undefined,
        data_entrega_sap: hasPO ? (p.data_entrega_sap || activePf?.dt_remessa || undefined) : undefined,
        documento_compra: temDocReal ? docCompra : null,
        is_contrato: isContrato,
        contrato_po,
        item_contrato_po,
        tipo_doc_po,
        criado_por_pedido: hasPO ? ((p as any).criado_por_pedido || activePf?.criado_por_pedido || undefined) : undefined,
        data_migo,
        preco_unitario,
        valor_total: hasPO ? (p.valor_brl || valor_total) : undefined,
        qtd_po,
        qtd_fornecida_po,
        qtd_pedida_total: numeroOuIndef(raw.qtd_pedida_total),
        qtd_fornecida_total: numeroOuIndef(raw.qtd_fornecida_total),
        unidade_po: hasPO ? (raw.unidade_po || activePf?.unidade_medida_pedido || undefined) : undefined,
        total_pos: typeof raw.total_pos === 'number' ? raw.total_pos : (hasPO ? 1 : 0),
        natureza,
        status_requisicao,
        lead_time_compras_meta,
        dias_em_aberto,
        atraso_comprador,
        faixa_atraso,
        alerta,
        status_atualizado
      } as EnrichedSAPRecord;
    });
  }


  public isValidStatusTransition(from: ItemStatus | undefined | null | '', to: ItemStatus): boolean {
    if (!from) return true; // Inicialmente vazio aceita qualquer primeiro status
    
    const f = String(from).trim().toLowerCase();
    const t = String(to).trim().toLowerCase();
    
    if (t === 'inativo' || f === 'inativo') return true;
    if (t === 'aguardando solicitante' || f === 'aguardando solicitante') return true;

    const transitions: Record<string, string[]> = {
      'aguardando cotação': ['cotação enviada'],
      'cotação enviada': ['análise de cotações', 'aguardando cotação'],
      'análise de cotações': ['aguardando aprovação po', 'cotação enviada'],
      'aguardando aprovação po': ['pedido enviado', 'análise de cotações'],
      'pedido enviado': ['aguardando coleta', 'aguardando aprovação po'],
      'aguardando coleta': ['em rota de entrega', 'pedido enviado'],
      'em rota de entrega': ['entregue', 'aguardando coleta'],
      'entregue': ['inativo'],
      'inativo': [],
      'aguardando solicitante': []
    };

    return transitions[f]?.includes(t) || false;
  }

  public async updateBuyerFields(ri: string, obs: string, deliveryDate: string, itemStatus?: ItemStatus | ''): Promise<boolean> {
    const reqs = this.getRequisicoes();
    const idx = reqs.findIndex(r => r.ri === ri);
    if (idx !== -1) {
      const user = this.getCurrentUser();
      const userName = user?.name || 'Sistema';

      const prevObs = reqs[idx].obs_comprador || '';
      const prevDate = reqs[idx].data_entrega_prevista || '';
      const prevStatus = reqs[idx].item_status || null;
      const prevObsUpdatedAt = reqs[idx].obs_updated_at;
      const prevObsUpdatedBy = reqs[idx].obs_updated_by;
      const prevStatusUpdatedAt = reqs[idx].item_status_updated_at;
      const prevStatusUpdatedBy = reqs[idx].item_status_updated_by;

      reqs[idx].obs_comprador = obs;
      reqs[idx].data_entrega_prevista = deliveryDate;
      reqs[idx].obs_updated_at = new Date().toISOString();
      reqs[idx].obs_updated_by = userName;

      let statusChanged = false;
      if (itemStatus !== undefined && itemStatus !== prevStatus) {
        reqs[idx].item_status = itemStatus || undefined;
        reqs[idx].item_status_updated_at = new Date().toISOString();
        reqs[idx].item_status_updated_by = userName;
        statusChanged = true;
      }

      this.setStorageItem(this.requisicoesKey, reqs);

      // Save to history local
      const hist = this.getStorageItem<SAPObsHistory[]>(this.obsHistoryKey, []);
      const ohId = 'oh_' + Math.random().toString(36).substr(2, 9);
      hist.push({
        id: ohId,
        ri,
        obs_comprador: obs,
        data_entrega_prevista: deliveryDate,
        item_status: reqs[idx].item_status,
        user_name: userName,
        created_at: new Date().toISOString()
      });
      this.setStorageItem(this.obsHistoryKey, hist);

      try {
          const updatePayload: any = {
            obs_comprador: obs,
            data_entrega_prevista: deliveryDate || null,
            obs_updated_at: new Date().toISOString(),
            obs_updated_by: userName
          };

          if (statusChanged) {
            updatePayload.item_status = reqs[idx].item_status || null;
            updatePayload.item_status_updated_at = new Date().toISOString();
            updatePayload.item_status_updated_by = userName;
          }

          // `.select('ri')` porque a RLS de sap_me5a_rc não dá erro para quem não
          // pode gravar: o UPDATE só afeta 0 linhas e pareceria salvo.
          const { data: gravadas, error: updateErr } = await supabase.from('sap_me5a_rc').update(updatePayload).eq('ri', ri).select('ri');
          if (updateErr) throw updateErr;
          if (!gravadas || gravadas.length === 0) throw new Error(`Sem permissão para gravar a requisição ${ri} (RLS).`);

          // Registra histórico detalhado
          await supabase.from('sap_requisicoes_observacoes').insert({
            id: ohId,
            ri,
            campo_alterado: statusChanged ? 'item_status' : 'obs_comprador_e_data_entrega',
            valor_anterior: JSON.stringify({ obs: prevObs, date: prevDate, status: prevStatus }),
            valor_novo: JSON.stringify({ obs, date: deliveryDate, status: reqs[idx].item_status || null }),
            user_name: userName,
            created_at: new Date().toISOString()
          });

          // Rebaixa só a linha alterada (não a view inteira, ~657kB) e mescla no
          // cache local pelo 'ri' — uma edição pontual não justifica reler toda a
          // base de requisições em aberto.
          const { data: updatedRow } = await supabase
            .from('vw_sap_requisicoes_enriquecidas')
            .select('*')
            .eq('ri', ri)
            .maybeSingle();
          if (updatedRow) {
            const mapped = {
              ...updatedRow,
              tipo_documento: updatedRow.tipo_de_documento,
              requisitante_name: updatedRow.requisitante,
              qtd_requisicao: updatedRow.qtd_solicitada,
              unidade_medida: updatedRow.unidade_de_medida,
              grupo_comprador: updatedRow.grupo_de_compradores,
              data_solicitacao: updatedRow.data_da_solicitacao,
              data_remessa: updatedRow.remessas_de_ate,
              material_code: updatedRow.material,
              item_status: updatedRow.item_status || 'Aguardando Cotação',
              item_status_updated_at: updatedRow.item_status_updated_at || '',
              item_status_updated_by: updatedRow.item_status_updated_by || ''
            };
            const latestReqs = this.getRequisicoes();
            const latestIdx = latestReqs.findIndex(r => r.ri === ri);
            if (latestIdx !== -1) {
              latestReqs[latestIdx] = mapped as any;
            } else {
              latestReqs.push(mapped as any);
            }
            this.setStorageItem(this.requisicoesKey, latestReqs);
          }

          return true;
      } catch (e) {
        console.error("Erro ao sincronizar updateBuyerFields no Supabase:", e);

        // Reverte o cache local: sem isso a tela mostraria "salvo" enquanto o
        // Supabase (fonte de verdade para outros usuários) ficou com o valor antigo.
        const revertReqs = this.getRequisicoes();
        const revertIdx = revertReqs.findIndex(r => r.ri === ri);
        if (revertIdx !== -1) {
          revertReqs[revertIdx].obs_comprador = prevObs;
          revertReqs[revertIdx].data_entrega_prevista = prevDate;
          revertReqs[revertIdx].obs_updated_at = prevObsUpdatedAt;
          revertReqs[revertIdx].obs_updated_by = prevObsUpdatedBy;
          revertReqs[revertIdx].item_status = prevStatus || undefined;
          revertReqs[revertIdx].item_status_updated_at = prevStatusUpdatedAt;
          revertReqs[revertIdx].item_status_updated_by = prevStatusUpdatedBy;
          this.setStorageItem(this.requisicoesKey, revertReqs);
        }

        return false;
      }
    }
    return false;
  }

  // Autoria usada quando quem preencheu o campo foi a automação, não o comprador.
  public static readonly AUTO_FILL_AUTHOR = 'Sistema (Automático)';

  /**
   * Preenchimento automático dos campos do comprador (Central de Compras):
   * item que já tem PO emitida entra como "Pedido Enviado" e, quando ainda sem
   * promessa de entrega, recebe a data estimada pelo lead time de rota.
   *
   * Diferente de `updateBuyerFields`, grava apenas os campos informados e não
   * refaz o SELECT da linha a cada item — aqui podem ser centenas de itens de
   * uma vez. A autoria fica como AUTO_FILL_AUTHOR para separar, no histórico,
   * o que foi automático do que o comprador digitou.
   */
  public async applyAutoBuyerFields(
    entries: { ri: string; itemStatus?: ItemStatus; deliveryDate?: string }[]
  ): Promise<{ ok: number; failed: string[] }> {
    const pendentes = entries.filter(e => e.itemStatus || e.deliveryDate);
    if (pendentes.length === 0) return { ok: 0, failed: [] };

    const author = LocalDatabase.AUTO_FILL_AUTHOR;
    const now = new Date().toISOString();
    const reqs = this.getRequisicoes();
    const idxByRi = new Map(reqs.map((r, i) => [r.ri, i]));
    const hist = this.getStorageItem<SAPObsHistory[]>(this.obsHistoryKey, []);

    // Estado anterior por item, para reverter o cache local do que falhar no Supabase.
    const anteriores = new Map<string, { status?: ItemStatus; statusAt?: string; statusBy?: string; date?: string; obsAt?: string; obsBy?: string }>();
    const aplicados: { entry: typeof pendentes[number]; histId: string }[] = [];

    pendentes.forEach(entry => {
      const idx = idxByRi.get(entry.ri);
      if (idx === undefined) return;
      const req = reqs[idx];
      anteriores.set(entry.ri, {
        status: req.item_status,
        statusAt: req.item_status_updated_at,
        statusBy: req.item_status_updated_by,
        date: req.data_entrega_prevista,
        obsAt: req.obs_updated_at,
        obsBy: req.obs_updated_by
      });

      if (entry.itemStatus) {
        req.item_status = entry.itemStatus;
        req.item_status_updated_at = now;
        req.item_status_updated_by = author;
      }
      if (entry.deliveryDate) {
        req.data_entrega_prevista = entry.deliveryDate;
        req.obs_updated_at = now;
        req.obs_updated_by = author;
      }

      const histId = 'oh_' + Math.random().toString(36).substr(2, 9);
      hist.push({
        id: histId,
        ri: entry.ri,
        obs_comprador: req.obs_comprador || '',
        data_entrega_prevista: req.data_entrega_prevista || '',
        item_status: req.item_status,
        user_name: author,
        created_at: now
      });
      aplicados.push({ entry, histId });
    });

    if (aplicados.length === 0) return { ok: 0, failed: [] };
    this.setStorageItem(this.requisicoesKey, reqs);
    this.setStorageItem(this.obsHistoryKey, hist);

    // Rede em blocos: uma linha por UPDATE (valores diferentes por item), mas
    // no máximo BLOCO em voo para não estourar a conexão com o Supabase.
    const BLOCO = 25;
    const failed: string[] = [];
    for (let i = 0; i < aplicados.length; i += BLOCO) {
      const bloco = aplicados.slice(i, i + BLOCO);
      const results = await Promise.all(bloco.map(async ({ entry }) => {
        const payload: any = {};
        if (entry.itemStatus) {
          payload.item_status = entry.itemStatus;
          payload.item_status_updated_at = now;
          payload.item_status_updated_by = author;
        }
        if (entry.deliveryDate) {
          payload.data_entrega_prevista = entry.deliveryDate;
          payload.obs_updated_at = now;
          payload.obs_updated_by = author;
        }
        const { error } = await supabase.from('sap_me5a_rc').update(payload).eq('ri', entry.ri);
        return !error;
      }));
      bloco.forEach(({ entry }, j) => { if (!results[j]) failed.push(entry.ri); });
    }

    const gravados = aplicados.filter(a => !failed.includes(a.entry.ri));

    // Histórico detalhado só do que realmente persistiu.
    if (gravados.length > 0) {
      try {
        await supabase.from('sap_requisicoes_observacoes').insert(
          gravados.map(({ entry, histId }) => ({
            id: histId,
            ri: entry.ri,
            campo_alterado: 'preenchimento_automatico_po',
            valor_anterior: JSON.stringify({
              status: anteriores.get(entry.ri)?.status ?? null,
              date: anteriores.get(entry.ri)?.date ?? null
            }),
            valor_novo: JSON.stringify({
              status: entry.itemStatus ?? null,
              date: entry.deliveryDate ?? null
            }),
            user_name: author,
            created_at: now
          }))
        );
      } catch (e) {
        console.warn('Falha ao registrar histórico do preenchimento automático.', e);
      }
    }

    // Reverte no cache local o que não foi aceito pelo Supabase, para a tela
    // não mostrar como salvo algo que os outros usuários não enxergam.
    if (failed.length > 0) {
      const latest = this.getRequisicoes();
      failed.forEach(ri => {
        const idx = latest.findIndex(r => r.ri === ri);
        const prev = anteriores.get(ri);
        if (idx === -1 || !prev) return;
        latest[idx].item_status = prev.status;
        latest[idx].item_status_updated_at = prev.statusAt;
        latest[idx].item_status_updated_by = prev.statusBy;
        latest[idx].data_entrega_prevista = prev.date;
        latest[idx].obs_updated_at = prev.obsAt;
        latest[idx].obs_updated_by = prev.obsBy;
      });
      this.setStorageItem(this.requisicoesKey, latest);
    }

    return { ok: gravados.length, failed };
  }

  /**
   * Atualiza o status dos itens da Central de Compras para "Análise de Cotações"
   * quando um processo de cotação é criado com esses itens.
   */
  public async atualizarStatusItensCotacao(ris: string[], autor?: string): Promise<{ ok: number; failed: string[] }> {
    const risUnicos = Array.from(new Set(ris.filter(Boolean)));
    if (risUnicos.length === 0) return { ok: 0, failed: [] };

    const author = autor || this.getCurrentUser()?.name || 'Sistema';
    const now = new Date().toISOString();
    const reqs = this.getRequisicoes();
    const idxByRi = new Map(reqs.map((r, i) => [r.ri, i]));
    const hist = this.getStorageItem<SAPObsHistory[]>(this.obsHistoryKey, []);

    const anteriores = new Map<string, { status?: ItemStatus; statusAt?: string; statusBy?: string }>();
    const aplicados: { ri: string; histId: string }[] = [];

    risUnicos.forEach(ri => {
      const idx = idxByRi.get(ri);
      if (idx !== undefined) {
        const req = reqs[idx];
        anteriores.set(ri, {
          status: req.item_status,
          statusAt: req.item_status_updated_at,
          statusBy: req.item_status_updated_by,
        });
        req.item_status = 'Análise de Cotações';
        req.item_status_updated_at = now;
        req.item_status_updated_by = author;
      }

      const histId = 'oh_' + Math.random().toString(36).substr(2, 9);
      hist.push({
        id: histId,
        ri,
        obs_comprador: reqs[idx]?.obs_comprador || '',
        data_entrega_prevista: reqs[idx]?.data_entrega_prevista || '',
        item_status: 'Análise de Cotações',
        user_name: author,
        created_at: now,
      });
      aplicados.push({ ri, histId });
    });

    this.setStorageItem(this.requisicoesKey, reqs);
    this.setStorageItem(this.obsHistoryKey, hist);

    // Atualiza no Supabase em lotes de 25
    const BLOCO = 25;
    const failed: string[] = [];
    for (let i = 0; i < aplicados.length; i += BLOCO) {
      const bloco = aplicados.slice(i, i + BLOCO);
      const chunkRis = bloco.map(b => b.ri);
      try {
        const { error } = await supabase
          .from('sap_me5a_rc')
          .update({
            item_status: 'Análise de Cotações',
            item_status_updated_at: now,
            item_status_updated_by: author,
          })
          .in('ri', chunkRis);
        if (error) {
          console.warn('Erro ao atualizar sap_me5a_rc para Análise de Cotações:', error);
          failed.push(...chunkRis);
        }
      } catch (err) {
        console.warn('Falha na requisição de atualização para Análise de Cotações:', err);
        failed.push(...chunkRis);
      }
    }

    const gravados = aplicados.filter(a => !failed.includes(a.ri));
    if (gravados.length > 0) {
      try {
        await supabase.from('sap_requisicoes_observacoes').insert(
          gravados.map(({ ri, histId }) => ({
            id: histId,
            ri,
            campo_alterado: 'item_status',
            valor_anterior: JSON.stringify({
              status: anteriores.get(ri)?.status ?? null,
            }),
            valor_novo: JSON.stringify({
              status: 'Análise de Cotações',
            }),
            user_name: author,
            created_at: now,
          }))
        );
      } catch (e) {
        console.warn('Falha ao registrar histórico de status de cotação:', e);
      }
    }

    // Reverte em caso de falha no Supabase
    if (failed.length > 0) {
      const latest = this.getRequisicoes();
      failed.forEach(ri => {
        const idx = latest.findIndex(r => r.ri === ri);
        const prev = anteriores.get(ri);
        if (idx === -1 || !prev) return;
        latest[idx].item_status = prev.status;
        latest[idx].item_status_updated_at = prev.statusAt;
        latest[idx].item_status_updated_by = prev.statusBy;
      });
      this.setStorageItem(this.requisicoesKey, latest);
    }

    return { ok: gravados.length, failed };
  }

  /**
   * "Confirmar data" da Central de Compras: copia a `data_entrega_prevista`
   * atual (valor de trabalho, possivelmente auto-preenchido pela remessa do PO)
   * para `data_entrega_confirmada` — a única data que o Rastreio Compras exibe.
   *
   * Não mexe em `data_entrega_prevista` nem no status: se o comprador editar a
   * previsão depois, a confirmada fica defasada até ele confirmar de novo, e o
   * Rastreio segue mostrando o último valor confirmado (estável).
   */
  /**
   * Grava a previsão de chegada (prevista + confirmada) via RPC `security definer`:
   * a RLS de sap_me5a_rc só deixa comprador/coordenador/admin escrever, mas
   * quem usa o Diligenciamento também precisa atualizar essa data. A RPC não
   * toca em observação nem status.
   */
  public async gravarPrevisaoEntrega(ri: string, data: string): Promise<boolean> {
    const reqs = this.getRequisicoes();
    const idx = reqs.findIndex(r => r.ri === ri);
    if (idx === -1) return false;
    const prevPrevista = reqs[idx].data_entrega_prevista || '';
    const prevConfirmada = reqs[idx].data_entrega_confirmada || '';

    reqs[idx].data_entrega_prevista = data;
    reqs[idx].data_entrega_confirmada = data;
    this.setStorageItem(this.requisicoesKey, reqs);

    const { error } = await (supabase.rpc as any)('gravar_previsao_rastreio', { p_ri: ri, p_data: data });
    if (error) {
      console.error('Erro ao gravar a previsão no Supabase:', error);
      const revert = this.getRequisicoes();
      const rIdx = revert.findIndex(r => r.ri === ri);
      if (rIdx !== -1) {
        revert[rIdx].data_entrega_prevista = prevPrevista;
        revert[rIdx].data_entrega_confirmada = prevConfirmada || undefined;
        this.setStorageItem(this.requisicoesKey, revert);
      }
      return false;
    }
    return true;
  }

  public async confirmDeliveryDate(ri: string): Promise<boolean> {
    const reqs = this.getRequisicoes();
    const idx = reqs.findIndex(r => r.ri === ri);
    if (idx === -1) return false;

    const dataConfirmar = reqs[idx].data_entrega_prevista || '';
    if (!dataConfirmar) return false;

    const user = this.getCurrentUser();
    const userName = user?.name || 'Sistema';
    const now = new Date().toISOString();
    const anterior = reqs[idx].data_entrega_confirmada || '';
    if (anterior === dataConfirmar) return true; // já confirmada nesse valor

    reqs[idx].data_entrega_confirmada = dataConfirmar;
    this.setStorageItem(this.requisicoesKey, reqs);

    const histId = 'oh_' + Math.random().toString(36).substr(2, 9);
    const hist = this.getStorageItem<SAPObsHistory[]>(this.obsHistoryKey, []);
    hist.push({
      id: histId,
      ri,
      obs_comprador: reqs[idx].obs_comprador || '',
      data_entrega_prevista: dataConfirmar,
      item_status: reqs[idx].item_status,
      user_name: userName,
      created_at: now
    });
    this.setStorageItem(this.obsHistoryKey, hist);

    try {
      const { data: gravadas, error } = await supabase
        .from('sap_me5a_rc')
        .update({ data_entrega_confirmada: dataConfirmar } as any)
        .eq('ri', ri)
        .select('ri');
      if (error) throw error;
      if (!gravadas || gravadas.length === 0) throw new Error(`Sem permissão para confirmar a requisição ${ri} (RLS).`);

      await supabase.from('sap_requisicoes_observacoes').insert({
        id: histId,
        ri,
        campo_alterado: 'data_entrega_confirmada',
        valor_anterior: JSON.stringify({ data_entrega_confirmada: anterior || null }),
        valor_novo: JSON.stringify({ data_entrega_confirmada: dataConfirmar }),
        user_name: userName,
        created_at: now
      });

      return true;
    } catch (e) {
      console.error('Erro ao confirmar a data de entrega no Supabase:', e);
      const revert = this.getRequisicoes();
      const rIdx = revert.findIndex(r => r.ri === ri);
      if (rIdx !== -1) {
        revert[rIdx].data_entrega_confirmada = anterior || undefined;
        this.setStorageItem(this.requisicoesKey, revert);
      }
      return false;
    }
  }

  // Busca leve (poucas colunas) dos campos editáveis pelo comprador
  // (status, previsão de entrega, observação) direto do Supabase, e mescla
  // no cache local por 'ri'. Diferente do sync completo (gated por
  // dataset_versions, só disparado em reimportações), este método roda a
  // cada carregamento da tela "Itens sem PO" para que edições feitas por
  // outros usuários apareçam sem depender de um novo import de dados SAP.
  public async refreshBuyerFieldsFromSupabase(): Promise<boolean> {
    try {
      const rows = await this.fetchAllFromTable<{
        ri: string;
        item_status: ItemStatus | null;
        item_status_updated_at: string | null;
        item_status_updated_by: string | null;
        obs_comprador: string | null;
        data_entrega_prevista: string | null;
        data_entrega_confirmada: string | null;
        obs_updated_at: string | null;
        obs_updated_by: string | null;
      }>(
        'sap_me5a_rc',
        'ri,item_status,item_status_updated_at,item_status_updated_by,obs_comprador,data_entrega_prevista,data_entrega_confirmada,obs_updated_at,obs_updated_by',
        1000,
        q => q.gte('data_da_solicitacao', '2026-01-01'),
        'ri'
      );

      const updatesByRi = new Map(rows.map(r => [r.ri, r]));
      const localReqs = this.getStorageItem<any[]>(this.requisicoesKey, []);
      const merged = localReqs.map(r => {
        const upd = updatesByRi.get(r.ri);
        if (!upd) return r;
        return {
          ...r,
          item_status: upd.item_status || r.item_status,
          item_status_updated_at: upd.item_status_updated_at || r.item_status_updated_at,
          item_status_updated_by: upd.item_status_updated_by || r.item_status_updated_by,
          obs_comprador: upd.obs_comprador ?? r.obs_comprador,
          data_entrega_prevista: upd.data_entrega_prevista ?? r.data_entrega_prevista,
          data_entrega_confirmada: upd.data_entrega_confirmada ?? r.data_entrega_confirmada,
          obs_updated_at: upd.obs_updated_at || r.obs_updated_at,
          obs_updated_by: upd.obs_updated_by || r.obs_updated_by
        };
      });

      this.setStorageItem(this.requisicoesKey, merged);
      return true;
    } catch (e) {
      console.error("Erro ao atualizar status/obs/data de entrega a partir do Supabase:", e);
      return false;
    }
  }

  public getObsHistory(ri: string): SAPObsHistory[] {
    return this.getStorageItem<SAPObsHistory[]>(this.obsHistoryKey, []).filter(h => h.ri === ri);
  }

  // Grava, de forma assíncrona (fire-and-forget, mesmo padrão de
  // updateBuyerFields), um registro de envio de cotação por item+fornecedor.
  // Log append-only: usado só para avisar o comprador "cotação já enviada
  // antes" na tela de texto da cotação, não bloqueia nem precisa de retorno.
  public logCotacaoEnviada(entries: { ri: string; rm: string; codForn: string; fornecedorNome: string }[]): void {
    if (entries.length === 0) return;

    const user = this.getCurrentUser();
    const userId = user?.id || 'sistema';
    const userName = user?.name || 'Sistema';
    const nowIso = new Date().toISOString();

    const rows = entries.map(e => ({
      id: 'ch_' + Math.random().toString(36).substr(2, 9),
      ri: e.ri,
      rm: e.rm,
      cod_forn: e.codForn,
      fornecedor_nome: e.fornecedorNome,
      user_id: userId,
      user_name: userName,
      created_at: nowIso
    }));

    (async () => {
      try {
        const { error } = await supabase.from('sup_cotacao_historico').insert(rows);
        if (error) throw error;
      } catch (e) {
        console.error('Erro ao gravar histórico de cotação enviada no Supabase:', e);
      }
    })();
  }

  // Schema tolerant columns definitions
  // Apelido usado na aplicação -> coluna crua do ME5A/Supabase. Usado na
  // reimportação para manter os dois lados em sincronia (ver importME5ARaw).
  private ME5A_ALIASES: Array<[string, string]> = [
    ['tipo_documento', 'tipo_de_documento'],
    ['requisitante_name', 'requisitante'],
    ['material_code', 'material'],
    ['unidade_medida', 'unidade_de_medida'],
    ['grupo_comprador', 'grupo_de_compradores'],
    ['data_solicitacao', 'data_da_solicitacao'],
    ['data_remessa', 'remessas_de_ate'],
  ];

  private ME5A_COLUMNS = [
    { header: 'Tipo de documento', field: 'tipo_de_documento' },
    { header: 'Requisição de compra', field: 'requisicao_de_compra' },
    { header: 'Item ReqC', field: 'item_reqc' },
    { header: 'Data da solicitação', field: 'data_da_solicitacao' },
    { header: 'Requisitante', field: 'requisitante' },
    { header: 'Área Solicitante', field: 'area_solicitante' },
    { header: 'Material', field: 'material' },
    { header: 'Texto breve', field: 'texto_breve' },
    { header: 'Qtd.solicitada', field: 'qtd_solicitada' },
    { header: 'Unidade de medida', field: 'unidade_de_medida' },
    { header: 'Status processamento', field: 'status_processamento' },
    { header: 'Código de eliminação', field: 'codigo_de_eliminacao' },
    { header: 'Categoria do item', field: 'categoria_do_item' },
    { header: 'Ctg.class.cont.', field: 'ctg_class_cont' },
    { header: 'Tipo data de remessa', field: 'tipo_data_de_remessa' },
    { header: 'Remessas (de/até)', field: 'remessas_de_ate' },
    { header: 'Grupo de mercadorias', field: 'grupo_de_mercadorias' },
    { header: 'Centro', field: 'centro' },
    { header: 'Depósito', field: 'deposito' },
    { header: 'Grupo de compradores', field: 'grupo_de_compradores' },
    { header: 'Nº acompanhamento', field: 'n_acompanhamento' },
    { header: 'Fornecedor fixo', field: 'fornecedor_fixo' },
    { header: 'Centro fornecedor', field: 'centro_fornecedor' },
    { header: 'Organiz.compras', field: 'organiz_compras' },
    { header: 'Contrato básico', field: 'contrato_basico' },
    { header: 'It.contrato superior', field: 'it_contrato_superior' },
    { header: 'Nº de ReqsC.', field: 'n_de_reqsc' },
    { header: 'Criado por', field: 'criado_por' },
    { header: 'Data do pedido', field: 'data_do_pedido' },
    { header: 'Moeda', field: 'moeda' },
    { header: 'Pedido', field: 'pedido' },
    { header: 'Item do pedido', field: 'item_do_pedido' },
    { header: 'Apelido', field: 'apelido' },
    { header: 'Aplicação', field: 'aplicacao' },
    { header: 'Data de remessa', field: 'data_de_remessa' },
    { header: 'Código de bloqueio', field: 'codigo_de_bloqueio' },
    { header: 'Código de liberação', field: 'codigo_de_liberacao' },
    { header: 'Concluída', field: 'concluida' },
    { header: 'Data da liberação', field: 'data_da_liberacao' },
    { header: 'Data pedido origem', field: 'data_pedido_origem' },
    { header: 'Descrição do grupo de compradores', field: 'descricao_do_grupo_de_compradores' },
    { header: 'Marca da peça', field: 'marca_da_peca' },
    { header: 'Modelo', field: 'modelo' },
    { header: 'Nº material fornecedor', field: 'n_material_fornecedor' },
    { header: 'Nº peça fabricante', field: 'n_peca_fabricante' },
    { header: 'Nome do fornecedor', field: 'nome_do_fornecedor' },
    { header: 'Peça original', field: 'peca_original' },
    { header: 'Quantidade pedida', field: 'quantidade_pedida' },
    { header: 'Sugestão local compra', field: 'sugestao_local_compra' },
    { header: 'Tipo de transporte', field: 'tipo_de_transporte' },
    { header: 'Requisição Externa', field: 'requisicao_externa' }
  ];

  private PEDIDOSFORN_COLUMNS = [
    { header: 'Material', field: 'material' },
    { header: 'TxtBreve', field: 'txt_breve' },
    { header: 'Cod Forn', field: 'cod_forn' },
    { header: 'CNPJ', field: 'cnpj' },
    { header: 'Fornecedor', field: 'fornecedor' },
    { header: 'Rg', field: 'regiao_uf' },
    { header: 'Data', field: 'data_pedido' },
    { header: 'Preço Líquido', field: 'preco_liquido' }
  ];

  private CONTATOS_COLUMNS = [
    { header: 'N° VENDOR', field: 'cod_vendor' },
    { header: 'FORNECEDORES', field: 'fornecedor' },
    { header: 'Contato', field: 'nome_contato' },
    { header: 'NOME FANTASIA', field: 'nome_fantasia' },
    { header: 'TELEFONE', field: 'telefone' },
    { header: 'E-MAIL', field: 'email' },
    { header: 'CLASSIFICAÇÃO', field: 'classificacao' }
  ];

  private CIDADEFORN_COLUMNS = [
    { header: 'Fornecedor', field: 'forn_codigo' },
    { header: 'Nome do fornecedor', field: 'forn_nome' },
    { header: 'Rua', field: 'rua' },
    { header: 'País', field: 'pais' },
    { header: 'Código postal', field: 'codigo_postal' },
    { header: 'Local', field: 'localidade' },
    { header: 'Rg', field: 'estado_uf' }
  ];


  private ESTOQUE_COLUMNS = [
    { header: 'Cen.', field: 'centro' },
    { header: 'Dep.', field: 'deposito' },
    { header: 'Tipo de material', field: 'tipo_material' },
    { header: 'Material', field: 'material' },
    { header: 'Referência Fabricante', field: 'referencia_fabricante' },
    { header: 'TxtBreveMaterial', field: 'txt_breve_material' },
    { header: 'Stock UL (Dep)', field: 'quantidade' },
    { header: 'UMB', field: 'umb' },
    { header: 'PMM', field: 'preco_medio' },
    { header: 'Val.Total (depósito)', field: 'valor_total' },
    { header: 'GrpMercad', field: 'grp_mercad' },
    { header: 'Class. Item', field: 'class_item' },
    { header: 'Grupo de mercadorias', field: 'grupo_mercadorias' },
    { header: 'Grupo de mercadorias', field: 'aplicacao' },
    { header: 'Texto Pedido Compra', field: 'texto_pedido_compra' },
    { header: 'Nome 1', field: 'empresa' },
    { header: 'Pos.dpst.', field: 'posicao_estoque' }
  ];

  private ME3N_COLUMNS = [
    { header: 'Documento de compras', field: 'documento_compras' },
    { header: 'Data do documento', field: 'data_documento' },
    { header: 'Fornecedor/centro fornecedor', field: 'fornecedor' },
    { header: 'Centro', field: 'centro' },
    { header: 'Item', field: 'item' },
    { header: 'Material', field: 'material' },
    { header: 'Texto breve', field: 'texto_breve' },
    { header: 'Qtd.solicit.anterior', field: 'qtd_solicit_anterior' },
    { header: 'Unidade de preço', field: 'unidade_preco' },
    { header: 'Preço líquido', field: 'preco_liquido' },
    { header: 'Valor solicitado', field: 'valor_solicitado' },
    { header: 'Valor efetivo', field: 'valor_efetivo' },
    { header: 'Qtd.prev.pendente', field: 'qtd_prev_pendente' },
    { header: 'Valor pendente', field: 'valor_pendente' },
    { header: 'a ser fornecida (quantidade)', field: 'a_fornecer_qtd' },
    { header: 'a ser fornecido (valor', field: 'a_fornecer_valor' },
    { header: 'Ãinda a faturar (quantidade)', field: 'ainda_faturar_qtd' },
    { header: 'Ainda a faturar (valor)', field: 'ainda_faturar_valor' },
    { header: 'Fim da validade', field: 'fim_validade' },
    { header: 'Início per.validade', field: 'inicio_validade' },
    { header: 'Código de eliminação', field: 'codigo_eliminacao' },
    { header: 'UM pedido', field: 'um_pedido' },
    { header: 'Moeda', field: 'moeda' },
    { header: 'Estado de liberação', field: 'estado_liberacao' },
    { header: 'Código de liberação', field: 'codigo_liberacao' },
    { header: 'Valor líquido pedido', field: 'valor_liquido_pedido' },
    { header: 'Requisitante', field: 'requisitante' },
    { header: 'Histórico pedido/docum.SolRem.', field: 'historico_pedido' },
    { header: 'Criado por', field: 'criado_por' },
    { header: 'Tipo', field: 'tipo' }
  ];

  private ME2L_COLUMNS = [
    { header: 'Organiz.compras', field: 'organizacao_compras' },
    { header: 'Centro', field: 'centro' },
    { header: 'Material', field: 'material' },
    { header: 'Texto breve', field: 'texto_breve' },
    { header: 'Código de eliminação', field: 'codigo_eliminacao' },
    { header: 'Depósito', field: 'deposito' },
    { header: 'Data do documento', field: 'data_documento' },
    { header: 'Nº acompanhamento', field: 'n_acompanhamento' },
    { header: 'Requisição de compra', field: 'requisicao_compra' },
    { header: 'Documento de compras', field: 'documento_compras' },
    { header: 'Fornecedor/centro fornecedor', field: 'fornecedor' },
    { header: 'Requisitante', field: 'requisitante' },
    { header: 'Criado por', field: 'criado_por' },
    { header: 'Qtd.do pedido', field: 'qtd_pedido' },
    { header: 'a ser fornecida (quantidade)', field: 'a_fornecer_qtd' },
    { header: 'UM pedido', field: 'um_pedido' },
    { header: 'Valor líquido pedido', field: 'valor_liquido_pedido' },
    { header: 'Moeda', field: 'moeda' },
    { header: 'Unidade de preço', field: 'unidade_preco' },
    { header: 'Contrato básico', field: 'contrato_basico' },
    { header: 'Grupo de liberação', field: 'grupo_liberacao' },
    { header: 'Código de imposto', field: 'codigo_imposto' },
    { header: 'Código de liberação', field: 'codigo_liberacao' },
    { header: 'Grupo de mercadorias', field: 'grupo_mercadorias' }
  ];

  private ZL0132_COLUMNS = [
    { header: 'Nº acomp.', field: 'n_acomp' },
    { header: 'Eflag_e', field: 'eflag_e' },
    { header: 'E', field: 'eflag_e' },
    { header: 'E.', field: 'eflag_e' },
    { header: 'ReqC', field: 'reqc' },
    { header: 'Data RC', field: 'data_rc' },
    { header: 'TpDc', field: 'tpdc' },
    { header: 'Requisitante', field: 'requisitante' },
    { header: 'Criado por', field: 'criado_por_rc' },
    { header: 'Item', field: 'item' },
    { header: 'Material', field: 'material' },
    { header: 'TxtBreve', field: 'txt_breve' },
    { header: 'TMatt', field: 'tmatt' },
    { header: 'GrpMercads.', field: 'grp_mercads' },
    { header: 'Emprempr', field: 'empremp' },
    { header: 'Cen.cen', field: 'cen_cen' },
    { header: 'Dep.dep', field: 'dep_dep' },
    { header: 'Tipo', field: 'tipo_doc_compra' },
    { header: 'Doc.compra', field: 'doc_compra' },
    { header: 'Criado por', field: 'criado_por_pedido' },
    { header: 'Data doc.', field: 'data_doc' },
    { header: 'Dt.remessa', field: 'dt_remessa' },
    { header: 'data migo', field: 'data_migo' },
    { header: 'EstLiber', field: 'est_liber' },
    { header: 'Estr.', field: 'estr' },
    { header: 'Código de liberação documento de compra', field: 'codigo_liberacao_doc_compra' },
    { header: 'Itm', field: 'itm_liberacao' },
    { header: 'Criado por', field: 'criado_por_liberacao' },
    { header: 'Qtd.pedido', field: 'qtd_pedido' },
    { header: 'por', field: 'por' },
    { header: 'Qtd.fornecida', field: 'qtd_fornecida' },
    { header: 'CRF', field: 'crf' },
    { header: 'UMP', field: 'ump_1' },
    { header: 'Unidade de medida do pedido', field: 'unidade_medida_pedido' },
    { header: 'Preço líq.', field: 'preco_liquido_unit' },
    { header: 'Moeda', field: 'moeda_1' },
    { header: 'VALOR EM BRL', field: 'valor_em_brl' },
    { header: 'Moeda', field: 'moeda_2' },
    { header: 'UMP', field: 'ump_2' },
    { header: 'Valor líquido', field: 'valor_liquido' },
    { header: 'Fornecedor', field: 'fornecedor_codigo' },
    { header: 'Nº ID fiscal 1', field: 'cnpj_fornecedor' },
    { header: 'Nome 1', field: 'fornecedor_nome' },
    { header: 'Rg', field: 'regiao_uf' },
    { header: 'Req Cot', field: 'req_cotacao' },
    { header: 'Data PC_SC', field: 'data_pc_sc' },
    { header: 'Item RC Cot', field: 'item_rc_cotacao' },
    { header: 'UPP', field: 'upp' },
    { header: 'Valor efetivo', field: 'valor_efetivo' },
    { header: 'Moeda', field: 'moeda_3' },
    { header: 'Doc.compra', field: 'doc_compra_ref' },
    { header: 'Itm', field: 'itm_ref' },
    { header: 'FtF', field: 'ftf' },
    { header: 'Ps.', field: 'posicao' },
    { header: 'CONDIÇÃO PAGAMENTO', field: 'condicao_pagamento' },
    { header: 'Criado por', field: 'criado_por_condicao' },
    { header: 'Modif.em', field: 'modificado_em' },
    { header: 'Contr.', field: 'contrato' },
    { header: 'Item', field: 'item_contrato' },
    { header: 'CnLcrParcs', field: 'cn_lcr_parcs' },
    { header: 'Ctg', field: 'categoria' },
    { header: 'GCm', field: 'grupo_mercadoria_curto' },
    { header: 'CI', field: 'ci' },
    { header: 'Unidade de medida básica', field: 'unidade_medida_basica' },
    { header: 'UMP', field: 'ump_3' }
  ];

  // Planilhas importadas podem trazer múltiplos e-mails/telefones em uma única
  // célula usando separadores variados (",", "/", quebra de linha). Normaliza
  // tudo para o formato "; " usado pelo restante do app (tela de Fornecedores,
  // Histórico de Pedidos, etc.).
  private normalizeMultiValue(raw: any): string | null {
    const value = String(raw || '').trim();
    if (!value) return null;
    const parts = value.split(/[;,/\n]+/).map(v => v.trim()).filter(Boolean);
    return parts.length ? parts.join('; ') : null;
  }

  private reconcileSchema(headers: string[], expectedColumns: { header: string; field: string }[]): {
    mappedFields: (string | null)[];
    missingColumns: string[];
    newColumns: string[];
  } {
    const mappedFields: (string | null)[] = [];
    const missingColumns: string[] = [];
    const newColumns: string[] = [];

    const expectedOccurrences: Record<string, { field: string; used: boolean }[]> = {};
    expectedColumns.forEach(col => {
      const key = col.header.toLowerCase().trim();
      if (!expectedOccurrences[key]) {
        expectedOccurrences[key] = [];
      }
      expectedOccurrences[key].push({ field: col.field, used: false });
    });

    const sentOccurrences: Record<string, number> = {};

    headers.forEach(h => {
      const key = h ? h.toLowerCase().trim() : '';
      if (!key) {
        mappedFields.push(null);
        return;
      }

      if (expectedOccurrences[key]) {
        if (sentOccurrences[key] === undefined) {
          sentOccurrences[key] = 0;
        }
        const occurrenceIndex = sentOccurrences[key];
        const match = expectedOccurrences[key][occurrenceIndex];
        if (match) {
          mappedFields.push(match.field);
          match.used = true;
          sentOccurrences[key]++;
        } else {
          mappedFields.push(null);
          newColumns.push(h);
        }
      } else {
        mappedFields.push(null);
        newColumns.push(h);
      }
    });

    expectedColumns.forEach(col => {
      const key = col.header.toLowerCase().trim();
      const list = expectedOccurrences[key];
      const unused = list.find(item => !item.used);
      if (unused) {
        missingColumns.push(col.header);
        unused.used = true;
      }
    });

    return { mappedFields, missingColumns, newColumns };
  }

  // Raw arrays parsing and uploading
  public async importME5ARaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.ME5A_COLUMNS);

    const reqColIdx = mappedFields.findIndex(f => f === 'requisicao_de_compra');
    const itemColIdx = mappedFields.findIndex(f => f === 'item_reqc');

    if (reqColIdx === -1 || itemColIdx === -1) {
      throw new Error('Formato rejeitado: Colunas obrigatórias do SAP (Requisição de compra e Item ReqC) não encontradas.');
    }

    // Busca as requisições atuais diretamente do Supabase (fonte de verdade),
    // pois o cache local pode estar incompleto ou desatualizado (ex.: import
    // feito por outro usuário/dispositivo, ou cache limpo no navegador). Sem
    // isso, requisições já existentes pareceriam "novas" para esta reimportação:
    // o campo obs_comprador do comprador seria apagado e, caso a chave `ri`
    // não seja de fato única no banco, a linha seria duplicada em vez de
    // atualizada.
    let current = this.getRequisicoes();
    try {
      const remoteReqs = await this.fetchAllFromTable<any>('sap_me5a_rc', '*', 1000, q => q.gte('data_da_solicitacao', '2026-01-01'), 'ri');
      if (remoteReqs.length > 0) current = remoteReqs.map(r => this.normalizeRequisicaoRow(r));
    } catch (err) {
      console.warn('Não foi possível buscar as requisições atuais do Supabase antes da importação; usando cache local.', err);
    }
    onProgress?.(10);
    const currentMap = new Map(current.map(r => [r.ri, r]));
    const existingRMs = new Set(current.map(r => r.requisicao_de_compra));
    const user = this.getCurrentUser();

    let inserted = 0;
    let updated = 0;
    let eliminated = 0;
    let unchanged = 0;

    const quantityChanges: any[] = [];
    const newRisDetail: SAPImportLog['new_ris'] = [];
    const newReqsMap = new Map<string, SAPRequisicao>();
    const importedRIs = new Set<string>();
    const ignoredRows: any[] = [];

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const reqNo = String(row[reqColIdx] || '').trim();
      const itemNo = String(row[itemColIdx] || '').trim().padStart(5, '0');
      if (!reqNo || !itemNo || reqNo === 'undefined' || itemNo === '00000') {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: reqNo ? `ReqC: ${reqNo}, Item: ${itemNo}` : 'N/A',
          reason: 'Chave de Requisição (ReqC) ou Item de Requisição inválido/vazio'
        });
        return;
      }

      const ri = reqNo + itemNo;
      importedRIs.add(ri);

      const existing = currentMap.get(ri);

      const record: any = {};
      const campos_extras: Record<string, any> = {};

      row.forEach((val, colIdx) => {
        const field = mappedFields[colIdx];
        const header = headers[colIdx];
        if (field) {
          if (field === 'qtd_solicitada' || field === 'n_de_reqsc' || field === 'quantidade_pedida' || field === 'tempo_procmto_em') {
            record[field] = val !== '' ? Number(val) : 0;
          } else if (field === 'codigo_de_eliminacao') {
            record[field] = val === 'X' || val === 'x' || val === true || val === 'true';
          } else if (field === 'data_da_solicitacao' || field === 'remessas_de_ate' || field === 'data_do_pedido' || field === 'data_de_remessa' || field === 'data_da_liberacao' || field === 'data_pedido_origem') {
            if (val) {
              if (typeof val === 'number') {
                const dateObj = new Date((val - 25569) * 86400 * 1000);
                record[field] = dateObj.toISOString().split('T')[0];
              } else {
                record[field] = String(val).split('T')[0];
              }
            } else {
              record[field] = null;
            }
          } else {
            record[field] = String(val).trim();
          }
        } else if (header) {
          campos_extras[header] = val;
        }
      });

      const isEliminated = record.codigo_de_eliminacao === true;

      if (existing) {
        const oldQty = existing.qtd_requisicao;
        const newQty = record.qtd_solicitada;
        if (oldQty !== newQty) {
          quantityChanges.push({
            ri,
            item: `${reqNo}/${itemNo}`,
            oldQty,
            newQty
          });
        }

        const merged: any = {
          ...existing,
          ...record,
          qtd_requisicao: record.qtd_solicitada,
          presente_ultima_carga: true,
          eliminado: isEliminated,
          campos_extras: { ...existing.campos_extras, ...campos_extras }
        };
        // O registro existente carrega os apelidos normalizados (grupo_comprador,
        // material_code, ...) e sobrevive ao spread do `record`, que traz apenas os
        // nomes crus do SAP. Como a gravação prioriza o apelido, um valor alterado
        // no ME5A — típico do grupo de compradores, que muda de dono — seria
        // descartado. Por isso os apelidos são redefinidos a cada importação.
        this.ME5A_ALIASES.forEach(([alias, raw]) => {
          if (raw in record) merged[alias] = record[raw];
        });
        newReqsMap.set(ri, merged);
        updated++;
      } else {
        newReqsMap.set(ri, {
          ri,
          ...record,
          qtd_requisicao: record.qtd_solicitada,
          obs_comprador: '',
          data_entrega_prevista: '',
          presente_ultima_carga: true,
          eliminado: isEliminated,
          campos_extras
        } as any);
        inserted++;
        if (!isEliminated) {
          newRisDetail!.push({
            ri,
            requisicao_de_compra: reqNo,
            item_reqc: itemNo,
            material: record.material || '',
            texto_breve: record.texto_breve || '',
            requisitante: record.requisitante || '',
            qtd_solicitada: record.qtd_solicitada || 0,
            grupo_comprador: record.grupo_de_compradores || '',
            is_new_rm: !existingRMs.has(reqNo)
          });
        }
      }
    });

    const missingRIsList: string[] = [];
    current.forEach(existing => {
      if (!importedRIs.has(existing.ri)) {
        newReqsMap.set(existing.ri, {
          ...existing,
          presente_ultima_carga: false
        });
        missingRIsList.push(existing.ri);
        eliminated++;
      }
    });

    const newReqsArray = Array.from(newReqsMap.values());
    this.setStorageItem(this.requisicoesKey, newReqsArray);

    try {
      const dbRows = newReqsArray.map(r => ({
        ri: r.ri,
        tipo_de_documento: r.tipo_documento || (r as any).tipo_de_documento || null,
        requisicao_de_compra: r.requisicao_de_compra,
        item_reqc: r.item_reqc,
        data_da_solicitacao: r.data_solicitacao || (r as any).data_da_solicitacao || null,
        requisitante: r.requisitante_name || (r as any).requisitante || null,
        area_solicitante: (r as any).area_solicitante || null,
        material: r.material_code || (r as any).material || null,
        texto_breve: r.texto_breve,
        qtd_solicitada: r.qtd_requisicao,
        unidade_de_medida: r.unidade_medida || (r as any).unidade_de_medida || null,
        status_processamento: (r as any).status_processamento || null,
        codigo_de_eliminacao: r.codigo_de_eliminacao || false,
        categoria_do_item: (r as any).categoria_do_item || null,
        ctg_class_cont: (r as any).ctg_class_cont || null,
        tipo_data_de_remessa: (r as any).tipo_data_de_remessa || null,
        remessas_de_ate: r.data_remessa || (r as any).remessas_de_ate || null,
        grupo_de_mercadorias: (r as any).grupo_de_mercadorias || null,
        centro: (r as any).centro || null,
        deposito: (r as any).deposito || null,
        grupo_de_compradores: r.grupo_comprador || (r as any).grupo_de_compradores || null,
        n_acompanhamento: (r as any).n_acompanhamento || null,
        fornecedor_fixo: (r as any).fornecedor_fixo || null,
        centro_fornecedor: (r as any).centro_fornecedor || null,
        organiz_compras: (r as any).organiz_compras || null,
        contrato_basico: (r as any).contrato_basico || null,
        it_contrato_superior: (r as any).it_contrato_superior || null,
        n_de_reqsc: (r as any).n_de_reqsc || null,
        criado_por: (r as any).criado_por || null,
        data_do_pedido: (r as any).data_do_pedido || null,
        moeda: (r as any).moeda || null,
        pedido: (r as any).pedido || null,
        item_do_pedido: (r as any).item_do_pedido || null,
        apelido: (r as any).apelido || null,
        aplicacao: (r as any).aplicacao || null,
        data_de_remessa: (r as any).data_de_remessa || null,
        codigo_de_bloqueio: (r as any).codigo_de_bloqueio || null,
        codigo_de_liberacao: (r as any).codigo_de_liberacao || null,
        concluida: (r as any).concluida || null,
        data_da_liberacao: (r as any).data_da_liberacao || null,
        data_pedido_origem: (r as any).data_pedido_origem || null,
        descricao_do_grupo_de_compradores: (r as any).descricao_do_grupo_de_compradores || null,
        marca_da_peca: (r as any).marca_da_peca || null,
        modelo: (r as any).modelo || null,
        n_material_fornecedor: (r as any).n_material_fornecedor || null,
        n_peca_fabricante: (r as any).n_peca_fabricante || null,
        nome_do_fornecedor: (r as any).nome_do_fornecedor || null,
        peca_original: (r as any).peca_original || null,
        quantidade_pedida: (r as any).quantidade_pedida || null,
        sugestao_local_compra: (r as any).sugestao_local_compra || null,
        tempo_procmto_em: (r as any).tempo_procmto_em || null,
        tipo_de_transporte: (r as any).tipo_de_transporte || null,
        requisicao_externa: (r as any).requisicao_externa || null,
        
        obs_comprador: r.obs_comprador || null,
        data_entrega_prevista: r.data_entrega_prevista || null,
        presente_ultima_carga: r.presente_ultima_carga,
        eliminado: (r as any).eliminado || false,
        campos_extras: r.campos_extras || {},
        obs_updated_at: r.obs_updated_at || null,
        obs_updated_by: r.obs_updated_by || null
      }));

      const totalBatches = Math.ceil(dbRows.length / 50) || 1;
      for (let i = 0; i < dbRows.length; i += 50) {
        const { error } = await supabase.from('sap_me5a_rc').upsert(dbRows.slice(i, i + 50), { onConflict: 'ri' });
        if (error) throw error;
        const batchIndex = Math.floor(i / 50) + 1;
        onProgress?.(10 + Math.round((batchIndex / totalBatches) * 75));
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ME5A',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: inserted,
        records_updated: updated,
        records_unchanged: unchanged,
        records_eliminated: eliminated,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: quantityChanges,
        missing_ris: missingRIsList,
        new_ris: newRisDetail,
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };
      // A parte SAP da view é materializada: recalcula antes de reler a view
      // e antes dos sinais de material, que leem a view (via vw_demandas).
      await this.refreshRequisicoesPo();
      await this.refreshMaterialSinais();
      this.refreshControleEstoque();
      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(90);

      const updatedReqs = await this.baixarRequisicoesEnriquecidas();
      if (updatedReqs) {
        const mappedReqs = updatedReqs.map(ur => ({
          ...ur,
          tipo_documento: ur.tipo_de_documento,
          requisitante_name: ur.requisitante,
          qtd_requisicao: ur.qtd_solicitada,
          unidade_medida: ur.unidade_de_medida,
          grupo_comprador: ur.grupo_de_compradores,
          data_solicitacao: ur.data_da_solicitacao,
          data_remessa: ur.remessas_de_ate,
          material_code: ur.material
        }));
        this.setStorageItem(this.requisicoesKey, mappedReqs);
      }

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('requisicoes', this.getRequisicoes().length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar ME5A', `Importou ME5A (${filename}). Lidos: ${dataRows.length}, novos: ${inserted}.`);
      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação ME5A no Supabase:', e);
      throw e;
    }
  }

  public async importZL0132Raw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.ZL0132_COLUMNS);

    const reqColIdx = mappedFields.findIndex(f => f === 'reqc');
    const itemColIdx = mappedFields.findIndex(f => f === 'item');
    const itmLiberacaoColIdx = mappedFields.findIndex(f => f === 'itm_liberacao');
    const itemRcCotIdx = mappedFields.findIndex(f => f === 'item_rc_cotacao');
    // o cabecalho no Excel pode ser 'E' (abreviado) ou 'Eflag_e' (nome completo)
    const eflagColByField = mappedFields.findIndex(f => f === 'eflag_e');
    const eflagColByHeader = headers.findIndex(h => h.trim().toUpperCase() === 'E' || h.trim().toUpperCase() === 'EFLAG_E');
    const eflagColIdx = eflagColByField !== -1 ? eflagColByField : eflagColByHeader;

    if (reqColIdx === -1 || (itemColIdx === -1 && itmLiberacaoColIdx === -1 && itemRcCotIdx === -1)) {
      throw new Error('Formato rejeitado: Colunas obrigatórias do Pedido SAP (ReqC e Item/Itm ou Item RC Cot) não encontradas.');
    }

    // Busca os pedidos atuais diretamente do Supabase (fonte de verdade),
    // sem filtro de data para garantir que registros mais antigos ou sem data_rc
    // também sejam atualizados no banco quando excluídos/modificados no SAP.
    let current = this.getPedidos();
    try {
      // Tabela inteira (~68 mil linhas, todos os anos): pela chave, não por
      // OFFSET — a página 68 obrigava o banco a pular 67 mil linhas.
      const remotePeds = await this.fetchAllPorChave<any>('sap_zl0132_po', 'id');
      if (remotePeds.length > 0) current = remotePeds.map(p => this.normalizePedidoRow(p));
    } catch (err) {
      console.warn('Não foi possível buscar os pedidos atuais (sap_zl0132_po) do Supabase antes da importação; usando cache local.', err);
    }
    onProgress?.(10);
    const currentMap = new Map<string, any>();
    current.forEach(p => {
      if (p.ri) {
        currentMap.set(p.ri, p);
        if (p.documento_compra) {
          currentMap.set(this.chaveLinhaPedido(p.ri, p.documento_compra, (p as any).itm_liberacao), p);
        }
      }
    });
    const user = this.getCurrentUser();

    let inserted = 0;
    let updated = 0;
    const quantityChanges: any[] = [];
    const ignoredRows: any[] = [];

    const newPedidosMap = new Map<string, SAPPedido>();

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const reqNo = String(row[reqColIdx] || '').trim();
      const useItemRcCot = itemRcCotIdx !== -1 && row[itemRcCotIdx] !== undefined && row[itemRcCotIdx] !== '';
      const useItmLiberacao = itmLiberacaoColIdx !== -1 && row[itmLiberacaoColIdx] !== undefined && row[itmLiberacaoColIdx] !== '';
      const targetItemIdx = useItemRcCot ? itemRcCotIdx : (useItmLiberacao ? itmLiberacaoColIdx : itemColIdx);
      const itemNo = String(row[targetItemIdx] || '').trim().padStart(5, '0');
      if (!reqNo || !itemNo || reqNo === 'undefined' || itemNo === '00000') {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: reqNo ? `ReqC: ${reqNo}, Item: ${itemNo}` : 'N/A',
          reason: 'Chave de Requisição (ReqC) ou Item de Requisição inválido/vazio'
        });
        return;
      }

      const ri = reqNo + itemNo;

      // detecta pedidos excluidos (Eflag_e = 'L')
      let isExcludedPO = false;
      let eflagVal = '';
      if (eflagColIdx !== -1 && row[eflagColIdx] !== undefined && row[eflagColIdx] !== null) {
        eflagVal = String(row[eflagColIdx]).trim().toUpperCase();
      }

      if (eflagVal !== 'L') {
        row.slice(0, 10).forEach((cVal, cIdx) => {
          const s = String(cVal || '').trim().toUpperCase();
          if (s === 'L') {
            const h = String(headers[cIdx] || '').trim().toUpperCase();
            if (h === 'E' || h === 'E.' || h === 'EFLAG_E' || h === 'EFLAG' || h.includes('ELIMIN')) {
              eflagVal = 'L';
            }
          }
        });
      }

      if (eflagVal === 'L') {
        isExcludedPO = true;
        ignoredRows.push({
          row: fileRowIndex,
          identifier: ri,
          reason: 'Pedido excluído no SAP (Eflag_e = L)'
        });
      }

      const record: any = {};
      const campos_extras: Record<string, any> = {};

      row.forEach((val, colIdx) => {
        const field = mappedFields[colIdx];
        const header = headers[colIdx];
        if (field) {
          if (field === 'qtd_pedido' || field === 'qtd_fornecida' || field === 'preco_liquido_unit' || field === 'valor_em_brl' || field === 'valor_liquido' || field === 'valor_efetivo') {
            record[field] = val !== '' ? Number(val) : 0;
          } else if (field === 'data_rc' || field === 'data_doc' || field === 'dt_remessa' || field === 'data_migo' || field === 'data_pc_sc' || field === 'modificado_em') {
            if (val) {
              if (typeof val === 'number') {
                const dateObj = new Date((val - 25569) * 86400 * 1000);
                record[field] = dateObj.toISOString().split('T')[0];
              } else {
                record[field] = String(val).split('T')[0];
              }
            } else {
              record[field] = null;
            }
          } else {
            record[field] = String(val).trim();
          }
        } else if (header) {
          campos_extras[header] = val;
        }
      });

      if (isExcludedPO || eflagVal === 'L') {
        record.eflag_e = 'L';
        campos_extras.eflag_e = 'L';
      } else if (eflagVal) {
        record.eflag_e = eflagVal;
        campos_extras.eflag_e = eflagVal;
      }

      const docCompraVal = record.doc_compra || '';
      const compositeKey = this.chaveLinhaPedido(ri, docCompraVal, record.itm_liberacao);
      const existing = currentMap.get(compositeKey) || currentMap.get(ri);

      if (newPedidosMap.has(compositeKey)) {
        const existingInBatch = newPedidosMap.get(compositeKey)!;
        const currentDataDoc = record.data_doc ? new Date(record.data_doc).getTime() : 0;
        const existingDataDoc = existingInBatch.data_pedido ? new Date(existingInBatch.data_pedido).getTime() : 0;
        const currentElim = record.eflag_e === 'L' || isExcludedPO;
        const existingElim = existingInBatch.eflag_e === 'L';

        // Quando o SAP cancela a linha do PO e a recria, o ZL0132 traz duas
        // linhas com o mesmo (ReqC+item, Doc.compra, Itm do pedido) — uma com
        // E='L', outra ativa — e a tabela só guarda uma (índice único
        // ri+doc_compra+itm_liberacao). A linha ATIVA sempre vence a excluída;
        // só quando as duas têm o mesmo status é que a data do documento
        // desempata (comportamento anterior). Itens de pedido DIFERENTES do
        // mesmo PO e da mesma RM (mesmo material comprado a preços distintos)
        // não caem aqui: a chave inclui o Itm, então as duas linhas entram.
        const shouldReplace = existingElim !== currentElim
          ? (existingElim && !currentElim)
          : (currentDataDoc > existingDataDoc);

        ignoredRows.push({
          row: fileRowIndex,
          identifier: ri + ' (PO: ' + docCompraVal + ')',
          reason: `Registro com chave RI e PO duplicada no arquivo. Mantida a linha ativa (ou, se ambas iguais, a de data mais recente).`
        });

        if (shouldReplace) {
          newPedidosMap.set(compositeKey, {
            ri,
            documento_compra: docCompraVal,
            item_pedido: record.item || '00010',
            fornecedor_code: record.fornecedor_codigo || '300001',
            fornecedor_name: record.fornecedor_nome || 'Fornecedor SAP',
            data_pedido: record.data_doc || '',
            data_entrega_sap: record.dt_remessa || '',
            eflag_e: record.eflag_e || (isExcludedPO ? 'L' : undefined),
            campos_extras: { ...campos_extras, ...record }
          });
        }
      } else {
        const poObj = {
          ri,
          documento_compra: docCompraVal,
          item_pedido: record.item || '00010',
          fornecedor_code: record.fornecedor_codigo || '300001',
          fornecedor_name: record.fornecedor_nome || 'Fornecedor SAP',
          data_pedido: record.data_doc || '',
          data_entrega_sap: record.dt_remessa || '',
          eflag_e: record.eflag_e || (isExcludedPO ? 'L' : undefined),
          campos_extras: { ...campos_extras, ...record }
        };

        if (existing) {
          const oldQty = existing.campos_extras?.qtd_pedido || (existing as any).qtd_pedido;
          const newQty = record.qtd_pedido;
          if (oldQty !== undefined && oldQty !== null && oldQty !== newQty) {
            quantityChanges.push({
              ri,
              item: `${reqNo}/${itemNo}`,
              oldQty,
              newQty
            });
          }
          updated++;
        } else {
          inserted++;
        }

        newPedidosMap.set(compositeKey, poObj);
      }
    });

    const newPedidosArray = Array.from(newPedidosMap.values());
    const mergedPedidosMap = new Map(current.map(p => [this.chaveLinhaPedido(p.ri, p.documento_compra, (p as any).itm_liberacao), p]));
    newPedidosArray.forEach(p => {
      mergedPedidosMap.set(this.chaveLinhaPedido(p.ri, p.documento_compra, p.campos_extras?.itm_liberacao), p);
    });
    const finalPedidosArray = Array.from(mergedPedidosMap.values());
    this.setStorageItem(this.pedidosKey, finalPedidosArray);

    const generateUUID = gerarUUID;

    try {
      const usedIdsInBatch = new Set<string>();
      const dbRows = newPedidosArray.map(p => {
        const extr = p.campos_extras || {};
        const docCompraVal = p.documento_compra || extr.doc_compra || '';
        const compositeKey = this.chaveLinhaPedido(p.ri, docCompraVal, extr.itm_liberacao);
        let existing = currentMap.get(compositeKey);
        if (!existing || (existing.id && usedIdsInBatch.has(existing.id))) {
          existing = currentMap.get(p.ri);
        }

        let assignedId = (existing && existing.id && !usedIdsInBatch.has(existing.id))
          ? existing.id
          : generateUUID();
        usedIdsInBatch.add(assignedId);

        const mergedExtras = existing && existing.campos_extras 
          ? { ...existing.campos_extras, ...extr }
          : extr;

        const eflagFinal = p.eflag_e || extr.eflag_e || (extr['E'] ? String(extr['E']).trim().toUpperCase() : null) || (extr['E.'] ? String(extr['E.']).trim().toUpperCase() : null) || null;

        return {
          ri: p.ri,
          n_acomp: extr.n_acomp || null,
          eflag_e: eflagFinal,
          reqc: extr.reqc || null,
          data_rc: extr.data_rc || null,
          tpdc: extr.tpdc || null,
          requisitante: extr.requisitante || null,
          criado_por_rc: extr.criado_por_rc || null,
          item: p.item_pedido || extr.item || null,
          material: extr.material || null,
          txt_breve: extr.txt_breve || null,
          tmatt: extr.tmatt || null,
          grp_mercads: extr.grp_mercads || null,
          empremp: extr.empremp || null,
          cen_cen: extr.cen_cen || null,
          dep_dep: extr.dep_dep || null,
          tipo_doc_compra: extr.tipo_doc_compra || null,
          doc_compra: p.documento_compra,
          criado_por_pedido: extr.criado_por_pedido || null,
          data_doc: p.data_pedido || null,
          dt_remessa: p.data_entrega_sap || null,
          data_migo: extr.data_migo || null,
          est_liber: extr.est_liber || null,
          estr: extr.estr || null,
          codigo_liberacao_doc_compra: extr.codigo_liberacao_doc_compra || null,
          itm_liberacao: extr.itm_liberacao || null,
          criado_por_liberacao: extr.criado_por_liberacao || null,
          qtd_pedido: extr.qtd_pedido || null,
          por: extr.por || null,
          qtd_fornecida: extr.qtd_fornecida || null,
          crf: extr.crf || null,
          ump_1: extr.ump_1 || null,
          unidade_medida_pedido: extr.unidade_medida_pedido || null,
          preco_liquido_unit: extr.preco_liquido_unit || null,
          moeda_1: extr.moeda_1 || null,
          valor_em_brl: extr.valor_em_brl || null,
          moeda_2: extr.moeda_2 || null,
          ump_2: extr.ump_2 || null,
          valor_liquido: extr.valor_liquido || null,
          fornecedor_codigo: p.fornecedor_code,
          cnpj_fornecedor: extr.cnpj_fornecedor || null,
          fornecedor_nome: p.fornecedor_name,
          regiao_uf: extr.regiao_uf || null,
          req_cotacao: extr.req_cotacao || null,
          data_pc_sc: extr.data_pc_sc || null,
          item_rc_cotacao: extr.item_rc_cotacao || null,
          upp: extr.upp || null,
          valor_efetivo: extr.valor_efetivo || null,
          moeda_3: extr.moeda_3 || null,
          doc_compra_ref: extr.doc_compra_ref || null,
          itm_ref: extr.itm_ref || null,
          ftf: extr.ftf || null,
          posicao: extr.posicao || null,
          condicao_pagamento: extr.condicao_pagamento || null,
          criado_por_condicao: extr.criado_por_condicao || null,
          modificado_em: extr.modificado_em || null,
          contrato: extr.contrato || null,
          item_contrato: extr.item_contrato || null,
          cn_lcr_parcs: extr.cn_lcr_parcs || null,
          categoria: extr.categoria || null,
          grupo_mercadoria_curto: extr.grupo_mercadoria_curto || null,
          ci: extr.ci || null,
          unidade_medida_basica: extr.unidade_medida_basica || null,
          ump_3: extr.ump_3 || null,
          // Todo campo mapeado já vira sua própria coluna acima; gravar o blob
          // inteiro de novo em campos_extras só duplicava a linha (chegou a ~96MB
          // de redundância pura na tabela). Mantido vazio.
          campos_extras: {},
          updated_at: new Date().toISOString()
        };
      });

      const totalBatches = Math.ceil(dbRows.length / 50) || 1;
      for (let i = 0; i < dbRows.length; i += 50) {
        const { error } = await supabase.from('sap_zl0132_po').upsert(dbRows.slice(i, i + 50), { onConflict: 'ri,doc_compra,itm_liberacao' });
        if (error) throw error;
        const batchIndex = Math.floor(i / 50) + 1;
        onProgress?.(10 + Math.round((batchIndex / totalBatches) * 75));
      }

      // Atualiza cidadeforn.estado_uf a partir da coluna Rg da ZL0132.
      // A ZL0132 e a fonte primaria do estado do fornecedor - mais confiavel que
      // qualquer outra planilha porque vem do cadastro do fornecedor no SAP.
      // Deduplica por fornecedor_codigo e grava so UF validas (2 letras),
      // ignorando codigos numericos de regioes estrangeiras (ex: 120 = Qingdao).
      const ufPorForn = new Map();
      for (const row of dbRows) {
        const cod = row.fornecedor_codigo;
        const uf = row.regiao_uf;
        if (cod && uf && /^[A-Za-z]{2}$/.test(uf) && !ufPorForn.has(cod)) {
          ufPorForn.set(cod, uf.toUpperCase());
        }
      }
      if (ufPorForn.size > 0) {
        const cidadeUfRows = Array.from(ufPorForn.entries()).map(([forn_codigo, estado_uf]) => ({
          forn_codigo,
          estado_uf,
          updated_at: new Date().toISOString()
        }));
        for (let i = 0; i < cidadeUfRows.length; i += 100) {
          // onConflict so atualiza estado_uf no registro existente, nao cria
          // novos registros - um fornecedor sem linha na cidadeforn tera o
          // estado lido via regiao_uf da propria view pelo dashboard.
          await supabase
            .from('sup_fornecedores_cidades')
            .upsert(cidadeUfRows.slice(i, i + 100), { onConflict: 'forn_codigo' })
            .catch(() => { /* nao bloqueia importacao se cidadeforn nao tiver o fornecedor */ });
        }
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ZL0132',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: inserted,
        records_updated: updated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: quantityChanges,
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };
      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(90);

      // Sincroniza a tabela local de pedidosforn e vw_historico_pedidos
      await this.syncSimpleTable('sap_zl0132_po', this.pedidosFornKey, true, q => q.gte('data_rc', '2026-01-01'), 'id');
      // refresh_historico_pedidos também recalcula a parte SAP das requisições;
      // os sinais de material vêm depois porque leem essa view.
      await this.refreshPedidosMatViews();
      await this.refreshMaterialSinais();
      this.refreshControleEstoque();
      this.setStorageItem(this.historicoPedidosKey, await this.baixarHistoricoPedidos());

      const updatedReqs = await this.baixarRequisicoesEnriquecidas();
      const updatedPeds = await this.fetchAllFromTable<any>('vw_sap_pedidos_enriquecidos', '*', 1000, filtroPedidosEnriquecidos);

      if (updatedReqs) {
        const mappedReqs = updatedReqs.map(ur => ({
          ...ur,
          tipo_documento: ur.tipo_de_documento,
          requisitante_name: ur.requisitante,
          qtd_requisicao: ur.qtd_solicitada,
          unidade_medida: ur.unidade_de_medida,
          grupo_comprador: ur.grupo_de_compradores,
          data_solicitacao: ur.data_da_solicitacao,
          data_remessa: ur.remessas_de_ate,
          material_code: ur.material
        }));
        this.setStorageItem(this.requisicoesKey, mappedReqs);
      }
      if (updatedPeds) {
        this.setStorageItem(this.pedidosKey, updatedPeds);
      }

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('requisicoes', this.getRequisicoes().length);
      await this.bumpDatasetVersion('pedidos', this.getPedidos().length);
      await this.bumpDatasetVersion('pedidosforn', this.getStorageItem<any[]>(this.pedidosFornKey, []).length);
      await this.bumpDatasetVersion('historico_pedidos', this.getHistoricoPedidos().length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar ZL0132', `Importou ZL0132 (${filename}). Lidos: ${dataRows.length}.`);
      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação ZL0132 no Supabase:', e);
      throw e;
    }
  }

  public async importPedidosForn(
    rawRows: any[][], 
    filename: string,
    onProgress?: (percent: number, message?: string) => void
  ): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }

    const generateUUID = gerarUUID;

    onProgress?.(2, 'Lendo cabeçalhos e reconciliando schema...');
    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.ZL0132_COLUMNS);

    const reqColIdx = mappedFields.findIndex(f => f === 'reqc');
    const itemColIdx = mappedFields.findIndex(f => f === 'item');
    const itmLiberacaoColIdx = mappedFields.findIndex(f => f === 'itm_liberacao');
    const itemRcCotIdx = mappedFields.findIndex(f => f === 'item_rc_cotacao');
    const docCompraColIdx = mappedFields.findIndex(f => f === 'doc_compra');
    // o cabecalho no Excel pode ser 'E' (abreviado) ou 'Eflag_e' (nome completo)
    const eflagColByField = mappedFields.findIndex(f => f === 'eflag_e');
    const eflagColByHeader = headers.findIndex(h => h.trim().toUpperCase() === 'E' || h.trim().toUpperCase() === 'EFLAG_E');
    const eflagColIdx = eflagColByField !== -1 ? eflagColByField : eflagColByHeader;

    if (reqColIdx === -1 || (itemColIdx === -1 && itmLiberacaoColIdx === -1 && itemRcCotIdx === -1)) {
      throw new Error('Formato rejeitado: Colunas obrigatórias (ReqC e Item/Itm ou Item RC Cot) não encontradas.');
    }

    const user = this.getCurrentUser();
    let inserted = 0;
    let updated = 0;
    const quantityChanges: any[] = [];
    const ignoredRows: any[] = [];

    // 1. Passo de pré-mapeamento e coleta dos RIs do arquivo
    onProgress?.(5, 'Pré-mapeando linhas e gerando chaves RIs...');
    const rawRecordsToProcess: any[] = [];
    const risNoArquivo: string[] = [];

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const reqNo = String(row[reqColIdx] || '').trim();
      const useItemRcCot = itemRcCotIdx !== -1 && row[itemRcCotIdx] !== undefined && row[itemRcCotIdx] !== '';
      const useItmLiberacao = itmLiberacaoColIdx !== -1 && row[itmLiberacaoColIdx] !== undefined && row[itmLiberacaoColIdx] !== '';
      const targetItemIdx = useItemRcCot ? itemRcCotIdx : (useItmLiberacao ? itmLiberacaoColIdx : itemColIdx);
      const itemNo = String(row[targetItemIdx] || '').trim().padStart(5, '0');

      if (!reqNo || !itemNo || reqNo === 'undefined' || itemNo === '00000') {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: reqNo ? `ReqC: ${reqNo}, Item: ${itemNo}` : 'N/A',
          reason: 'Chave de Requisição (ReqC) ou Item de Requisição inválido/vazio'
        });
        return;
      }

      const ri = reqNo + itemNo;

      // Detecta registros com flag de exclusão (Eflag_e = L)
      if (eflagColIdx !== -1) {
        const eflagVal = String(row[eflagColIdx] || '').trim().toUpperCase();
        if (eflagVal === 'L') {
          ignoredRows.push({
            row: fileRowIndex,
            identifier: ri,
            reason: 'Pedido excluído no SAP (Eflag_e = L)'
          });
        }
      }

      const docCompra = docCompraColIdx !== -1 ? String(row[docCompraColIdx] || '').trim() : '';

      rawRecordsToProcess.push({ fileRowIndex, ri, row, reqNo, itemNo, docCompra });
      risNoArquivo.push(ri);
    });

    // 2. Buscar no Supabase apenas os registros de pedidosforn correspondentes aos RIs do arquivo
    // Usamos lotes de 400 RIs por requisição e executamos de 10 em 10 em paralelo para não exceder limites de URI ou taxa de API
    let existingMap = new Map<string, any>();
    if (risNoArquivo.length > 0) {
      try {
        const batchSize = 400;
        const concurrency = 10;
        const allExistingRows: any[] = [];
        
        const allBatches: string[][] = [];
        for (let i = 0; i < risNoArquivo.length; i += batchSize) {
          allBatches.push(risNoArquivo.slice(i, i + batchSize));
        }

        for (let i = 0; i < allBatches.length; i += concurrency) {
          const currentBatchIdx = Math.min(i + concurrency, allBatches.length);
          const percent = 10 + Math.floor((i / allBatches.length) * 20);
          onProgress?.(
            percent,
            `Verificando duplicidades no banco: RIs ${i * batchSize + 1} a ${Math.min(currentBatchIdx * batchSize, risNoArquivo.length)} de ${risNoArquivo.length}...`
          );

          const group = allBatches.slice(i, i + concurrency);
          const promises = group.map(batch =>
            supabase
              .from('sap_zl0132_po')
              .select('id, ri, doc_compra, itm_liberacao, campos_extras, qtd_pedido')
              .in('ri', batch)
          );
          
          const results = await Promise.all(promises);
          for (const res of results) {
            if (res.error) throw res.error;
            if (res.data) {
              allExistingRows.push(...res.data);
            }
          }
        }
        
        if (allExistingRows.length > 0) {
          allExistingRows.forEach(r => {
            if (r.ri) {
              existingMap.set(r.ri, r);
              if (r.doc_compra) {
                existingMap.set(this.chaveLinhaPedido(r.ri, r.doc_compra, r.itm_liberacao), r);
              }
            }
          });
        }
      } catch (err) {
        console.warn('Erro ao buscar pedidosforn existentes no Supabase, usando verificação em memória local.', err);
      }
    }

    const newPedidosMap = new Map<string, any>();

    // 3. Processar as linhas mapeando os valores
    onProgress?.(32, 'Processando dados da planilha e identificando alterações de quantidade...');
    rawRecordsToProcess.forEach(({ fileRowIndex, ri, row, reqNo, itemNo, docCompra }) => {
      const record: any = {};
      const campos_extras: Record<string, any> = {};

      row.forEach((val, colIdx) => {
        const field = mappedFields[colIdx];
        const header = headers[colIdx];
        if (field) {
          if (field === 'qtd_pedido' || field === 'qtd_fornecida' || field === 'preco_liquido_unit' || field === 'valor_em_brl' || field === 'valor_liquido' || field === 'valor_efetivo') {
            record[field] = val !== '' ? Number(val) : 0;
          } else if (field === 'data_rc' || field === 'data_doc' || field === 'dt_remessa' || field === 'data_migo' || field === 'data_pc_sc' || field === 'modificado_em') {
            if (val) {
              if (typeof val === 'number') {
                const dateObj = new Date((val - 25569) * 86400 * 1000);
                record[field] = dateObj.toISOString().split('T')[0];
              } else {
                record[field] = String(val).split('T')[0];
              }
            } else {
              record[field] = null;
            }
          } else {
            record[field] = String(val).trim();
          }
        } else if (header) {
          campos_extras[header] = val;
        }
      });

      let eflagVal = eflagColIdx !== -1 && row[eflagColIdx] !== undefined && row[eflagColIdx] !== null
        ? String(row[eflagColIdx]).trim().toUpperCase()
        : '';

      if (eflagVal !== 'L') {
        row.slice(0, 10).forEach((cVal, cIdx) => {
          const s = String(cVal || '').trim().toUpperCase();
          if (s === 'L') {
            const h = String(headers[cIdx] || '').trim().toUpperCase();
            if (h === 'E' || h === 'E.' || h === 'EFLAG_E' || h === 'EFLAG' || h.includes('ELIMIN')) {
              eflagVal = 'L';
            }
          }
        });
      }

      if (eflagVal === 'L') {
        record.eflag_e = 'L';
        campos_extras.eflag_e = 'L';
      } else if (eflagVal) {
        record.eflag_e = eflagVal;
        campos_extras.eflag_e = eflagVal;
      }

      const docCompraVal = record.doc_compra || docCompra || '';
      const compositeKey = this.chaveLinhaPedido(ri, docCompraVal, record.itm_liberacao);
      const existing = existingMap.get(compositeKey) || existingMap.get(ri);

      if (newPedidosMap.has(compositeKey)) {
        const existingInBatch = newPedidosMap.get(compositeKey)!;
        const currentDataDoc = record.data_doc ? new Date(record.data_doc).getTime() : 0;
        const existingDataDoc = existingInBatch.data_pedido ? new Date(existingInBatch.data_pedido).getTime() : 0;
        const currentElim = record.eflag_e === 'L';
        const existingElim = existingInBatch.eflag_e === 'L';

        // Linha ativa sempre vence a excluída (E='L'); só com o mesmo status é
        // que a data do documento desempata. Ver comentário em importZL0132Raw:
        // PO cancelado e recriado gera duas linhas ZL0132 com o mesmo
        // (ReqC+item, Doc.compra, Itm) e a tabela só guarda uma.
        const shouldReplace = existingElim !== currentElim
          ? (existingElim && !currentElim)
          : (currentDataDoc > existingDataDoc);

        ignoredRows.push({
          row: fileRowIndex,
          identifier: ri + ' (PO: ' + docCompraVal + ')',
          reason: `Registro com chave RI e PO duplicada no arquivo. Mantida a linha ativa (ou, se ambas iguais, a de data mais recente).`
        });

        if (shouldReplace) {
          newPedidosMap.set(compositeKey, {
            ri,
            material: record.material || null,
            txt_breve: record.txt_breve || null,
            fornecedor_codigo: record.fornecedor_codigo || null,
            cnpj_fornecedor: record.cnpj_fornecedor || null,
            fornecedor_name: record.fornecedor_nome || null,
            regiao_uf: record.regiao_uf || null,
            data_pedido: record.data_doc || null,
            eflag_e: record.eflag_e || null,
            campos_extras: { ...campos_extras, ...record },
            record
          });
        }
      } else {
        const poObj = {
          ri,
          material: record.material || null,
          txt_breve: record.txt_breve || null,
          fornecedor_codigo: record.fornecedor_codigo || null,
          cnpj_fornecedor: record.cnpj_fornecedor || null,
          fornecedor_name: record.fornecedor_nome || null,
          regiao_uf: record.regiao_uf || null,
          data_pedido: record.data_doc || null,
          eflag_e: record.eflag_e || null,
          campos_extras: { ...campos_extras, ...record },
          record
        };

        if (existing) {
          const oldQty = existing.campos_extras?.qtd_pedido || existing.qtd_pedido;
          const newQty = record.qtd_pedido;
          if (oldQty !== undefined && oldQty !== null && oldQty !== newQty) {
            quantityChanges.push({
              ri,
              item: `${reqNo}/${itemNo}`,
              oldQty,
              newQty
            });
          }
          updated++;
        } else {
          inserted++;
        }

        newPedidosMap.set(compositeKey, poObj);
      }
    });

    // 4. Montar os dados de banco finais
    onProgress?.(38, 'Montando objetos de banco finais...');
    const usedIdsInBatch = new Set<string>();
    const dbRowsToUpsert = Array.from(newPedidosMap.values()).map(p => {
      const extr = p.campos_extras || {};
      const docCompraVal = p.record?.doc_compra || extr.doc_compra || '';
      const compositeKey = this.chaveLinhaPedido(p.ri, docCompraVal, extr.itm_liberacao);
      let existing = existingMap.get(compositeKey);
      if (!existing || (existing.id && usedIdsInBatch.has(existing.id))) {
        existing = existingMap.get(p.ri);
      }

      let assignedId = (existing && existing.id && !usedIdsInBatch.has(existing.id))
        ? existing.id
        : generateUUID();
      usedIdsInBatch.add(assignedId);
      
      // Mescla com campos_extras antigos se o registro já existia para preservar dados históricos
      const mergedExtras = existing && existing.campos_extras 
        ? { ...existing.campos_extras, ...extr }
        : extr;

      const eflagFinal = p.eflag_e || extr.eflag_e || (extr['E'] ? String(extr['E']).trim().toUpperCase() : null) || (extr['E.'] ? String(extr['E.']).trim().toUpperCase() : null) || null;

      return {
        ri: p.ri,
        n_acomp: extr.n_acomp || null,
        eflag_e: eflagFinal,
        reqc: extr.reqc || null,
        data_rc: extr.data_rc || null,
        tpdc: extr.tpdc || null,
        requisitante: extr.requisitante || null,
        criado_por_rc: extr.criado_por_rc || null,
        item: p.item_pedido || extr.item || null,
        material: p.material,
        txt_breve: p.txt_breve,
        tmatt: extr.tmatt || null,
        grp_mercads: extr.grp_mercads || null,
        empremp: extr.empremp || null,
        cen_cen: extr.cen_cen || null,
        dep_dep: extr.dep_dep || null,
        tipo_doc_compra: extr.tipo_doc_compra || null,
        doc_compra: extr.doc_compra || null,
        criado_por_pedido: extr.criado_por_pedido || null,
        data_doc: p.data_pedido,
        dt_remessa: extr.dt_remessa || null,
        data_migo: extr.data_migo || null,
        est_liber: extr.est_liber || null,
        estr: extr.estr || null,
        codigo_liberacao_doc_compra: extr.codigo_liberacao_doc_compra || null,
        itm_liberacao: extr.itm_liberacao || null,
        criado_por_liberacao: extr.criado_por_liberacao || null,
        qtd_pedido: extr.qtd_pedido || null,
        por: extr.por || null,
        qtd_fornecida: extr.qtd_fornecida || null,
        crf: extr.crf || null,
        ump_1: extr.ump_1 || null,
        unidade_medida_pedido: extr.unidade_medida_pedido || null,
        preco_liquido_unit: extr.preco_liquido_unit || null,
        moeda_1: extr.moeda_1 || null,
        valor_em_brl: extr.valor_em_brl || null,
        moeda_2: extr.moeda_2 || null,
        ump_2: extr.ump_2 || null,
        valor_liquido: extr.valor_liquido || null,
        fornecedor_codigo: p.fornecedor_codigo,
        cnpj_fornecedor: p.cnpj_fornecedor,
        fornecedor_nome: p.fornecedor_name,
        regiao_uf: p.regiao_uf,
        req_cotacao: extr.req_cotacao || null,
        data_pc_sc: extr.data_pc_sc || null,
        item_rc_cotacao: extr.item_rc_cotacao || null,
        upp: extr.upp || null,
        valor_efetivo: extr.valor_efetivo || null,
        moeda_3: extr.moeda_3 || null,
        doc_compra_ref: extr.doc_compra_ref || null,
        itm_ref: extr.itm_ref || null,
        ftf: extr.ftf || null,
        posicao: extr.posicao || null,
        condicao_pagamento: extr.condicao_pagamento || null,
        criado_por_condicao: extr.criado_por_condicao || null,
        contrato: extr.contrato || null,
        item_contrato: extr.item_contrato || null,
        cn_lcr_parcs: extr.cn_lcr_parcs || null,
        categoria: extr.categoria || null,
        grupo_mercadoria_curto: extr.grupo_mercadoria_curto || null,
        ci: extr.ci || null,
        unidade_medida_basica: extr.unidade_medida_basica || null,
        ump_3: extr.ump_3 || null,
        // Ver comentário equivalente em importZL0132Raw: campos_extras duplicava
        // colunas já mapeadas acima e inflava a tabela; mantido vazio.
        campos_extras: {},
        updated_at: new Date().toISOString()
      };
    });

    try {
      // 5. Enviar upsert apenas dos registros da planilha (lotes de 300 para evitar timeout)
      for (let i = 0; i < dbRowsToUpsert.length; i += 300) {
        const nextBatchLimit = Math.min(i + 300, dbRowsToUpsert.length);
        const percent = 40 + Math.floor((i / dbRowsToUpsert.length) * 50);
        onProgress?.(
          percent,
          `Enviando lotes para o banco: salvando registros ${i + 1} a ${nextBatchLimit} de ${dbRowsToUpsert.length}...`
        );
        const { error } = await supabase
          .from('sap_zl0132_po')
          .upsert(dbRowsToUpsert.slice(i, i + 300), { onConflict: 'ri,doc_compra,itm_liberacao' });
        if (error) throw error;
      }

      // 6. Gravar log da importação
      onProgress?.(92, 'Gravando logs de importação e auditoria...');
      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'PEDIDOSFORN',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: inserted,
        records_updated: updated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: quantityChanges,
        missing_ris: [],
        created_at: new Date().toISOString(),
        ignored_rows: ignoredRows
      };

      await supabase.from('ops_importacoes').insert(logObj);
      
      // Sincroniza a tabela local e recalcula a materialized view do Histórico de Pedidos
      onProgress?.(95, 'Sincronizando cache local...');
      await this.syncSimpleTable('sap_zl0132_po', this.pedidosFornKey, true, q => q.gte('data_rc', '2026-01-01'), 'id');
      // Também recalcula a parte SAP das requisições (mv_sap_requisicoes_po).
      await this.refreshPedidosMatViews();
      // "Pedido a caminho" da busca de material vem da ZL0132; o recálculo
      // ficava de fora desta carga quando levava 17 s (hoje ~3 s).
      await this.refreshMaterialSinais();
      this.setStorageItem(this.historicoPedidosKey, await this.baixarHistoricoPedidos());

      // sap_zl0132_po alimenta vw_sap_pedidos_enriquecidos/vw_sap_requisicoes_enriquecidas (status_requisicao,
      // documento_compra, data_pedido, criado_por_pedido) — sem reidratar e bumpar 'requisicoes'/
      // 'pedidos' aqui, essa importação atualiza o PO no Supabase mas nenhum cliente (nem o que
      // importou) nota, porque o gate de sincronização só olha a versão de 'requisicoes'.
      onProgress?.(96, 'Atualizando requisições e pedidos com os novos POs...');
      const updatedReqs = await this.baixarRequisicoesEnriquecidas();
      const updatedPeds = await this.fetchAllFromTable<any>('vw_sap_pedidos_enriquecidos', '*', 1000, filtroPedidosEnriquecidos);

      if (updatedReqs) {
        const mappedReqs = updatedReqs.map(ur => ({
          ...ur,
          tipo_documento: ur.tipo_de_documento,
          requisitante_name: ur.requisitante,
          qtd_requisicao: ur.qtd_solicitada,
          unidade_medida: ur.unidade_de_medida,
          grupo_comprador: ur.grupo_de_compradores,
          data_solicitacao: ur.data_da_solicitacao,
          data_remessa: ur.remessas_de_ate,
          material_code: ur.material
        }));
        this.setStorageItem(this.requisicoesKey, mappedReqs);
      }
      if (updatedPeds) {
        this.setStorageItem(this.pedidosKey, updatedPeds);
      }

      await this.bumpDatasetVersion('pedidosforn', this.getStorageItem<any[]>(this.pedidosFornKey, []).length);
      await this.bumpDatasetVersion('historico_pedidos', this.getHistoricoPedidos().length);
      await this.bumpDatasetVersion('requisicoes', this.getRequisicoes().length);
      await this.bumpDatasetVersion('pedidos', this.getPedidos().length);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      this.logActivity(
        user?.id || 'sistema',
        'Suprimentos',
        'Importar Historico Fornecedores',
        `Importou Historico Fornecedores (${filename}). Lidos: ${dataRows.length}. Novos: ${inserted}. Atualizados: ${updated}.`
      );

      onProgress?.(100, 'Importação concluída com sucesso!');
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de pedidosforn no Supabase:', e);
      throw e;
    }
  }

  public async importContatos(rawRows: any[][], filename: string): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.CONTATOS_COLUMNS);

    const vendorColIdx = mappedFields.findIndex(f => f === 'cod_vendor');

    if (vendorColIdx === -1) {
      throw new Error('Formato rejeitado: Coluna obrigatória "N° Vendor" não encontrada.');
    }

    const user = this.getCurrentUser();
    let inserted = 0;
    let updated = 0;
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    const fornColIdx = mappedFields.findIndex(f => f === 'fornecedor');
    const contatoColIdx = mappedFields.findIndex(f => f === 'nome_contato');
    const nomeFantasiaColIdx = mappedFields.findIndex(f => f === 'nome_fantasia');
    const telColIdx = mappedFields.findIndex(f => f === 'telefone');
    const emailColIdx = mappedFields.findIndex(f => f === 'email');
    const classColIdx = mappedFields.findIndex(f => f === 'classificacao');

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const codVendor = String(row[vendorColIdx] || '').trim();

      if (!codVendor) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Código do Fornecedor (N° Vendor) vazio.'
        });
        return;
      }

      dbRows.push({
        cod_vendor: codVendor,
        fornecedor: fornColIdx !== -1 ? String(row[fornColIdx] || '').trim() : null,
        nome_contato: contatoColIdx !== -1 ? String(row[contatoColIdx] || '').trim() : null,
        nome_fantasia: nomeFantasiaColIdx !== -1 ? String(row[nomeFantasiaColIdx] || '').trim() : null,
        telefone: telColIdx !== -1 ? this.normalizeMultiValue(row[telColIdx]) : null,
        email: emailColIdx !== -1 ? this.normalizeMultiValue(row[emailColIdx]) : null,
        classificacao: classColIdx !== -1 ? String(row[classColIdx] || '').trim() : null,
        updated_at: new Date().toISOString()
      });
    });

    // Deduplica os contatos em memória antes de enviar para o Supabase
    const uniqueDbRowsMap = new Map<string, any>();
    dbRows.forEach(item => {
      uniqueDbRowsMap.set(item.cod_vendor, item);
    });
    const finalDbRows = Array.from(uniqueDbRowsMap.values());

    try {
      for (let i = 0; i < finalDbRows.length; i += 50) {
        const { error } = await supabase.from('sup_fornecedores_contatos').upsert(finalDbRows.slice(i, i + 50), { onConflict: 'cod_vendor' });
        if (error) throw error;
      }

      inserted = finalDbRows.length;

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'CONTATOS',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: inserted,
        records_updated: updated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        created_at: new Date().toISOString(),
        ignored_rows: ignoredRows
      };

      await supabase.from('ops_importacoes').insert(logObj);
      await this.syncSimpleTable('sup_fornecedores_contatos', this.contatosKey, true);
      await this.bumpDatasetVersion('contatos', this.getContatosForn().length);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Contatos Fornecedores', `Importou Contatos Fornecedores (${filename}). Lidos: ${dataRows.length}, salvos: ${dbRows.length}.`);

      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de contatos no Supabase:', e);
      throw e;
    }
  }

  public getCidadeForn(): CidadeForn[] {
    return this.getStorageItem<CidadeForn[]>(this.cidadeFornKey, []);
  }

  public getGruposMercadoria(): GrupoMercadoria[] {
    return this.getStorageItem<GrupoMercadoria[]>(this.gruposMercadoriaKey, []);
  }

  public async importCidadeForn(rawRows: any[][], filename: string): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.CIDADEFORN_COLUMNS);

    const fornCodColIdx = mappedFields.findIndex(f => f === 'forn_codigo');
    if (fornCodColIdx === -1) {
      throw new Error('Formato rejeitado: Coluna obrigatória "Fornecedor" não encontrada.');
    }

    const user = this.getCurrentUser();
    let inserted = 0;
    let updated = 0;
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    const fornNomeColIdx = mappedFields.findIndex(f => f === 'forn_nome');
    const ruaColIdx = mappedFields.findIndex(f => f === 'rua');
    const paisColIdx = mappedFields.findIndex(f => f === 'pais');
    const codPostalColIdx = mappedFields.findIndex(f => f === 'codigo_postal');
    const localidadeColIdx = mappedFields.findIndex(f => f === 'localidade');
    const estadoUfColIdx = mappedFields.findIndex(f => f === 'estado_uf');

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const fornCodigo = String(row[fornCodColIdx] || '').trim();

      if (!fornCodigo) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Código do Fornecedor (Fornecedor) vazio.'
        });
        return;
      }

      const rawUf = estadoUfColIdx !== -1 ? String(row[estadoUfColIdx] || '').trim() : null;
      // So grava estado_uf se for UF brasileira valida (2 letras) para nao
      // sobrescrever com codigos numericos de fornecedores estrangeiros
      const estadoUf = rawUf && /^[A-Za-z]{2}$/.test(rawUf) ? rawUf.toUpperCase() : null;

      dbRows.push({
        forn_codigo: fornCodigo,
        forn_nome: fornNomeColIdx !== -1 ? String(row[fornNomeColIdx] || '').trim() : null,
        rua: ruaColIdx !== -1 ? String(row[ruaColIdx] || '').trim() : null,
        pais: paisColIdx !== -1 ? String(row[paisColIdx] || '').trim() : null,
        codigo_postal: codPostalColIdx !== -1 ? String(row[codPostalColIdx] || '').trim() : null,
        localidade: localidadeColIdx !== -1 ? String(row[localidadeColIdx] || '').trim() : null,
        estado_uf: estadoUf,
        updated_at: new Date().toISOString()
      });
    });

    // Deduplica em memória pelo código do fornecedor
    const uniqueDbRowsMap = new Map<string, any>();
    dbRows.forEach(item => {
      uniqueDbRowsMap.set(item.forn_codigo, item);
    });
    const finalDbRows = Array.from(uniqueDbRowsMap.values());

    try {
      for (let i = 0; i < finalDbRows.length; i += 50) {
        const batch = finalDbRows.slice(i, i + 50);
        let { error } = await supabase.from('sup_fornecedores_cidades').upsert(batch, { onConflict: 'forn_codigo' });
        if (error) {
          // Se falhar o upsert por causa do onConflict ou RLS/permissão do upsert, tenta o insert direto
          const { error: insertErr } = await supabase.from('sup_fornecedores_cidades').insert(batch);
          if (insertErr) {
            console.error('Erro no Supabase ao salvar cidadeforn:', insertErr);
            throw new Error(`Erro no Supabase: ${insertErr.message || 'Falha de permissão RLS ou chave única na tabela cidadeforn'}`);
          }
        }
      }




      inserted = finalDbRows.length;

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'CIDADEFORN',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: inserted,
        records_updated: updated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        created_at: new Date().toISOString(),
        ignored_rows: ignoredRows
      };

      await supabase.from('ops_importacoes').insert(logObj);
      await this.syncSimpleTable('sup_fornecedores_cidades', this.cidadeFornKey, true, undefined, 'id', true);
      await this.bumpDatasetVersion('cidadeforn', this.getCidadeForn().length);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Cidades Fornecedores', `Importou Endereços/Cidades Fornecedores (${filename}). Lidos: ${dataRows.length}, salvos: ${dbRows.length}.`);

      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de cidadeforn no Supabase:', e);
      throw e;
    }
  }


  // Posição de estoque (ZL0024): é uma foto do momento, não um histórico
  // incremental — diferente das demais importações SAP, a carga mais recente
  // é sempre a única fonte de verdade. Por isso substitui o conteúdo inteiro
  // da tabela (delete + insert) em vez de comparar/mesclar com o que já existe.
  public async importZL0024Raw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.ESTOQUE_COLUMNS);

    const materialColIdx = mappedFields.findIndex(f => f === 'material');
    if (materialColIdx === -1) {
      throw new Error('Formato rejeitado: Coluna obrigatória "Material" não encontrada.');
    }

    const colIdx = (field: string) => mappedFields.findIndex(f => f === field);
    // A importação APAGA a ZL0024 inteira antes de gravar: arquivo errado zera o
    // saldo de todo o almoxarifado. Em 09/12/2026 a MB51 entrou aqui (só "Material"
    // casou) e a requisição salva no intervalo ficou "Sem saldo ZL0024" com 26 UN
    // no SAP. Sem depósito e quantidade não é ZL0024 — recusa antes de apagar.
    const faltandoEssenciais = [
      ['deposito', 'Dep.'],
      ['quantidade', 'Stock UL (Dep)'],
    ].filter(([campo]) => colIdx(campo) === -1).map(([, rotulo]) => rotulo);
    if (faltandoEssenciais.length > 0) {
      throw new Error(
        `Formato rejeitado: este arquivo não parece a ZL0024 — faltam as colunas ${faltandoEssenciais.join(' e ')}. ` +
        'Nada foi apagado; confira se não é outro relatório (ex.: MB51).',
      );
    }
    const centroColIdx = colIdx('centro');
    const depositoColIdx = colIdx('deposito');
    const tipoMaterialColIdx = colIdx('tipo_material');
    const refFabricanteColIdx = colIdx('referencia_fabricante');
    const txtBreveColIdx = colIdx('txt_breve_material');
    const quantidadeColIdx = colIdx('quantidade');
    const umbColIdx = colIdx('umb');
    const precoMedioColIdx = colIdx('preco_medio');
    const valorTotalColIdx = colIdx('valor_total');
    const grpMercadColIdx = colIdx('grp_mercad');
    const classItemColIdx = colIdx('class_item');
    const grupoMercadoriasColIdx = colIdx('grupo_mercadorias');
    const aplicacaoColIdx = colIdx('aplicacao');
    const textoPedidoCompraColIdx = colIdx('texto_pedido_compra');
    const empresaColIdx = colIdx('empresa');
    let posicaoEstoqueColIdx = colIdx('posicao_estoque');
    if (posicaoEstoqueColIdx === -1) {
      // Fallback para variacoes de cabecalho da posicao de deposito / prateleira fisica
      posicaoEstoqueColIdx = headers.findIndex(h => {
        const norm = h.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return (
          norm === 'pos.dpst.' ||
          norm === 'pos.dpst' ||
          norm === 'pos. dpst.' ||
          norm === 'pos. dpst' ||
          norm === 'posicao_estoque' ||
          norm === 'posicao estoque' ||
          norm === 'posicao de estoque' ||
          norm === 'posicao deposito' ||
          norm === 'posicao no deposito' ||
          norm === 'pos. deposito' ||
          norm === 'pos.deposito'
        );
      });
      if (posicaoEstoqueColIdx !== -1) {
        const matchedHeader = headers[posicaoEstoqueColIdx];
        const newIdx = newColumns.indexOf(matchedHeader);
        if (newIdx !== -1) newColumns.splice(newIdx, 1);
      }
    }

    // Pos.dpst. e a localizacao fisica na prateleira: e opcional para manter compatibilidade
    // com bases legadas do SAP que foram exportadas sem essa coluna.
    const missingPosIdx = missingColumns.indexOf('Pos.dpst.');
    if (missingPosIdx !== -1) {
      missingColumns.splice(missingPosIdx, 1);
    }

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    const strAt = (row: any[], idx: number) => idx !== -1 ? String(row[idx] ?? '').trim() || null : null;
    const numAt = (row: any[], idx: number) => idx !== -1 ? (Number(row[idx]) || 0) : null;

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const material = strAt(row, materialColIdx);

      if (!material) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Material vazio.'
        });
        return;
      }

      dbRows.push({
        centro: strAt(row, centroColIdx),
        deposito: strAt(row, depositoColIdx),
        tipo_material: strAt(row, tipoMaterialColIdx),
        material,
        referencia_fabricante: strAt(row, refFabricanteColIdx),
        txt_breve_material: strAt(row, txtBreveColIdx),
        quantidade: numAt(row, quantidadeColIdx),
        umb: strAt(row, umbColIdx),
        preco_medio: numAt(row, precoMedioColIdx),
        valor_total: numAt(row, valorTotalColIdx),
        grp_mercad: strAt(row, grpMercadColIdx),
        class_item: strAt(row, classItemColIdx),
        grupo_mercadorias: strAt(row, grupoMercadoriasColIdx),
        aplicacao: strAt(row, aplicacaoColIdx),
        texto_pedido_compra: strAt(row, textoPedidoCompraColIdx),
        empresa: strAt(row, empresaColIdx),
        posicao_estoque: strAt(row, posicaoEstoqueColIdx),
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    try {
      const { count: previousCount } = await supabase
        .from('sap_zl0024_stk')
        .select('id', { count: 'exact', head: true });

      const { error: deleteError } = await supabase.from('sap_zl0024_stk').delete().gte('id', 0);
      if (deleteError) throw deleteError;
      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const { error } = await supabase.from('sap_zl0024_stk').insert(dbRows.slice(i, i + 500));
        if (error) throw error;
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ZL0024',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: previousCount || 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await this.refreshMaterialSinais();
      this.refreshControleEstoque();
      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('estoque', dbRows.length);
      // A importação grava só no servidor: a cópia deste aparelho ainda é a
      // ZL0024 anterior. O bump alinha o carimbo local (pensado para importações
      // que já atualizam o cache), e com isso fetchEstoque via "mesma versão,
      // baixada agora" e segurava a cópia velha por 30 min no aparelho de quem
      // importou — Balcão, Inventário e Cadastro de Itens com saldo antigo logo
      // depois de subir a planilha pela tela de Estoque (09/12/2026). Sem
      // carimbo, a próxima leitura rebaixa.
      this.setStorageItem(this.datasetMetaKey('estoque'), null);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Posição de Estoque', `Importou Posição de Estoque ZL0024 (${filename}). Lidos: ${dataRows.length}, substituídos: ${previousCount || 0}, novos: ${dbRows.length}.`);

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de posição de estoque (ZL0024) no Supabase:', e);
      throw e;
    }
  }

  // Contas a Pagar (FBL1N): assim como ZL0024/estoque, é uma foto do momento
  // (partidas em aberto/compensadas na data da extração) — não um histórico
  // incremental. Cada carga substitui integralmente o conteúdo anterior.
  public async importFBL1NRaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, FBL1N_COLUMNS);

    if (!mappedFields.includes('numero_documento') || !mappedFields.includes('empresa')) {
      throw new Error('Formato rejeitado: Colunas obrigatórias do SAP ("Nº documento" e "Empresa") não encontradas.');
    }

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const { record, camposExtras } = mapFbl1nRow(headers, mappedFields, row);

      if (!record.numero_documento || !record.empresa) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: record.numero_documento || 'N/A',
          reason: 'Nº documento ou Empresa vazio.'
        });
        return;
      }

      dbRows.push({
        ...record,
        campos_extras: Object.keys(camposExtras).length ? camposExtras : null,
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    try {
      const { count: previousCount } = await supabase
        .from('sap_fbl1n_pagar')
        .select('id', { count: 'exact', head: true });

      const { error: deleteError } = await supabase.from('sap_fbl1n_pagar').delete().gte('id', 0);
      if (deleteError) throw deleteError;
      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const { error } = await supabase.from('sap_fbl1n_pagar').insert(dbRows.slice(i, i + 500));
        if (error) throw error;
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'FBL1N',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: previousCount || 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('fbl1n_c_pagar', dbRows.length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Contas a Pagar', `Importou Contas a Pagar FBL1N (${filename}). Lidos: ${dataRows.length}, substituídos: ${previousCount || 0}, novos: ${dbRows.length}.`);

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de contas a pagar (FBL1N) no Supabase:', e);
      throw e;
    }
  }

  // ZF0076 (Notas fiscais x Pedidos de Compra): relatório SAP de fotografia
  // da relação entre documentos fiscais, pedidos e itens. A carga inteira
  // substitui a anterior porque o export não fornece uma chave histórica
  // confiável para sincronização incremental.
  public async importZF0076Raw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(row => row.some(cell => cell !== ''));
    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, ZF0076_COLUMNS);

    if (!mappedFields.includes('documento_compra') || !mappedFields.includes('item_pedido')) {
      throw new Error('Formato rejeitado: Colunas obrigatórias do SAP ("Doc.compra" e "Itm") não encontradas.');
    }

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const { record, camposExtras } = mapZf0076Row(headers, mappedFields, row);

      if (!record.documento_compra || !record.item_pedido) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: record.documento_compra || 'N/A',
          reason: 'Doc.compra ou Itm vazio; linha de totalização/rodapé ignorada.'
        });
        return;
      }

      dbRows.push({
        ...record,
        campos_extras: Object.keys(camposExtras).length ? camposExtras : null,
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    try {
      const targetTable = 'sap_zf0076_nf_po' as const;
      const { count: previousCount } = await supabase
        .from(targetTable)
        .select('id', { count: 'exact', head: true });

      const { error: deleteError } = await supabase.from(targetTable).delete().gte('id', 0);
      if (deleteError) throw deleteError;
      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const { error } = await supabase.from(targetTable).insert(dbRows.slice(i, i + 500));
        if (error) throw error;
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const logObj = {
        id: 'il_' + Math.random().toString(36).substr(2, 9),
        type: 'ZF0076',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: previousCount || 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('zf0076_nf_po', dbRows.length);
      this.logActivity(
        user?.id || 'sistema',
        'Financeiro',
        'Importar Notas Fiscais ZF0076',
        `Importou ZF0076 (${filename}). Lidos: ${dataRows.length}, substituídos: ${previousCount || 0}, novos: ${dbRows.length}.`,
      );

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação ZF0076 no Supabase:', e);
      throw e;
    }
  }

  // ZL0136 (Notas fiscais): relatório SAP de fotografia dos documentos fiscais
  // e seus valores tributários. Cada arquivo substitui integralmente o snapshot
  // anterior; a linha final de totalização, sem número de documento, é ignorada.
  public async importZL0136Raw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(row => row.some(cell => cell !== ''));
    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, ZL0136_COLUMNS);

    if (!mappedFields.includes('numero_documento_nove_posicoes')) {
      throw new Error('Formato rejeitado: Coluna obrigatória do SAP ("Número de documento de nove posições") não encontrada.');
    }

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const { record, camposExtras } = mapZl0136Row(headers, mappedFields, row);

      if (!record.numero_documento_nove_posicoes) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Número de documento vazio; linha de totalização/rodapé ignorada.'
        });
        return;
      }

      dbRows.push({
        ...record,
        campos_extras: Object.keys(camposExtras).length ? camposExtras : null,
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    try {
      const targetTable = 'sap_zl0136_nf' as const;
      const { count: previousCount } = await supabase
        .from(targetTable)
        .select('id', { count: 'exact', head: true });

      const { error: deleteError } = await supabase.from(targetTable).delete().gte('id', 0);
      if (deleteError) throw deleteError;
      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const { error } = await supabase.from(targetTable).insert(dbRows.slice(i, i + 500));
        if (error) throw error;
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const logObj = {
        id: 'il_' + Math.random().toString(36).substr(2, 9),
        type: 'ZL0136',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: previousCount || 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('zl0136_nf', dbRows.length);
      this.logActivity(
        user?.id || 'sistema',
        'Financeiro',
        'Importar Notas Fiscais ZL0136',
        `Importou ZL0136 (${filename}). Lidos: ${dataRows.length}, substituídos: ${previousCount || 0}, novos: ${dbRows.length}.`,
      );

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação ZL0136 no Supabase:', e);
      throw e;
    }
  }

  // ZL0170 (Reconciliação Pedido x MIGO x MIRO): assim como FBL1N/ZL0024, é uma
  // "foto" pontual do estado das faturas recebidas por pedido — não um
  // histórico incremental. Cada carga substitui integralmente o conteúdo
  // anterior. É essa tabela que permite achar a qual Pedido (PO) uma fatura
  // MIRO/nota fiscal se refere (join por `doc_miro` ou `numero_doc_contabil`).
  public async importZL0170MiroRaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, ZL0170_COLUMNS);

    if (!mappedFields.includes('numero_pedido') || !mappedFields.includes('item')) {
      throw new Error('Formato rejeitado: Colunas obrigatórias do SAP ("Nº Pedido" e "Itm") não encontradas.');
    }

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const { record, camposExtras } = mapZl0170Row(headers, mappedFields, row);

      if (!record.numero_pedido || !record.item) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: record.numero_pedido || 'N/A',
          reason: 'Nº Pedido ou Itm vazio.'
        });
        return;
      }

      dbRows.push({
        ...record,
        campos_extras: Object.keys(camposExtras).length ? camposExtras : null,
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    try {
      const { count: previousCount } = await supabase
        .from('sap_zl0170_miro')
        .select('id', { count: 'exact', head: true });

      const { error: deleteError } = await supabase.from('sap_zl0170_miro').delete().gte('id', 0);
      if (deleteError) throw deleteError;
      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const { error } = await supabase.from('sap_zl0170_miro').insert(dbRows.slice(i, i + 500));
        if (error) throw error;
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ZL0170',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: previousCount || 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('zl0170_miro', dbRows.length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Reconciliação PO x MIGO x MIRO', `Importou ZL0170 (${filename}). Lidos: ${dataRows.length}, substituídos: ${previousCount || 0}, novos: ${dbRows.length}.`);

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de reconciliação Pedido x MIGO x MIRO (ZL0170) no Supabase:', e);
      throw e;
    }
  }

  /**
   * Importação da transação SAP MB51 (Movimentações de Estoque).
   * @param rawRows Linhas cruas da planilha (matriz com headers na linha 0).
   * @param filename Nome do arquivo importado.
   * @param mode 'upsert' (apenas novos/atualização incremental) ou 'replace' (substituição total).
   * @param onProgress Callback de progresso (0 a 100).
   */
  public async importMB51Raw(
    rawRows: any[][],
    filename: string,
    mode: MB51ImportMode = 'upsert',
    onProgress?: (percent: number) => void
  ): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    // Mapeamento flexível com suporte a aliases
    const mappedFields: (string | null)[] = [];
    const newColumns: string[] = [];
    const matchedFieldSet = new Set<string>();

    headers.forEach(h => {
      const clean = h ? h.toLowerCase().trim() : '';
      if (!clean) {
        mappedFields.push(null);
        return;
      }
      const match = MB51_COLUMNS.find(c => 
        c.header.toLowerCase().trim() === clean || 
        c.aliases?.some(a => a.toLowerCase().trim() === clean)
      );
      if (match) {
        mappedFields.push(match.field);
        matchedFieldSet.add(match.field);
      } else {
        mappedFields.push(null);
        newColumns.push(h);
      }
    });

    const missingColumns = MB51_COLUMNS
      .filter(c => !matchedFieldSet.has(c.field))
      .map(c => c.header);

    if (!mappedFields.includes('doc_material')) {
      throw new Error('Formato rejeitado: Coluna obrigatória do SAP ("Doc.material") não encontrada.');
    }

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];
    const occurrenceTracker = new Map<string, number>();

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const { record, camposExtras } = mapMb51Row(headers, mappedFields, row, occurrenceTracker);

      if (!record.doc_material) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: record.material || 'N/A',
          reason: 'Doc.material vazio.'
        });
        return;
      }

      dbRows.push({
        ...record,
        campos_extras: Object.keys(camposExtras).length ? camposExtras : null,
        imported_at: new Date().toISOString()
      });
    });

    if (dbRows.length === 0) {
      throw new Error('Nenhum registro válido encontrado para importação na planilha.');
    }

    onProgress?.(10);

    try {
      let recordsInserted = 0;
      let recordsUpdated = 0;
      let recordsUnchanged = 0;
      let recordsEliminated = 0;

      if (mode === 'replace') {
        // Modo Substituição Total: Delete de tudo + Upsert em lotes
        const { count: previousCount } = await supabase
          .from('sap_mb51_mov')
          .select('id', { count: 'exact', head: true });

        const { error: deleteError } = await supabase.from('sap_mb51_mov').delete().gte('id', 0);
        if (deleteError) throw deleteError;
        recordsEliminated = previousCount || 0;
        onProgress?.(20);

        const totalBatches = Math.ceil(dbRows.length / 500) || 1;
        for (let i = 0; i < dbRows.length; i += 500) {
          const batch = dbRows.slice(i, i + 500);
          const { error } = await supabase
            .from('sap_mb51_mov')
            .upsert(batch, { onConflict: 'chave_unica' });
          if (error) throw error;
          recordsInserted += batch.length;
          const batchIndex = Math.floor(i / 500) + 1;
          onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
        }
      } else {
        // Só novos. Movimento da MB51 não muda depois de lançado (estorno é outro
        // documento): pergunta ao banco, numa resposta só, quais chaves do período
        // da planilha já existem e manda só o resto — antes regravava tudo
        // (22.127 linhas lidas para 14 novas). ignoreDuplicates (ON CONFLICT DO
        // NOTHING) cobre quem importar ao mesmo tempo, sem regravar.
        onProgress?.(12);
        let novas = dbRows;
        const periodo = periodoMb51(dbRows);
        if (periodo) {
          const { data: chaves, error: erroChaves } = await (supabase.rpc as any)('mb51_chaves_no_periodo', { p_de: periodo.de, p_ate: periodo.ate });
          if (erroChaves) {
            console.warn('[MB51] Sem a lista de chaves gravadas; enviando tudo (sem regravar):', erroChaves);
          } else {
            const separadas = separarNovasMb51(dbRows, new Set<string>((chaves as string[]) ?? []));
            novas = separadas.novas;
            recordsUnchanged = separadas.jaGravadas;
          }
        }
        onProgress?.(25);

        await enviarEmLotesParalelos(novas, async (lote) => {
          const { error } = await supabase
            .from('sap_mb51_mov')
            .upsert(lote, { onConflict: 'chave_unica', ignoreDuplicates: true });
          if (error) throw error;
        }, {
          tamanho: 1000,
          paralelo: 3,
          onAvanco: (enviados, total) => onProgress?.(25 + Math.round((enviados / Math.max(total, 1)) * 65)),
        });
        recordsInserted = novas.length;
        // Sem a lista de chaves, quem já existia foi ignorado no banco e não dá para separar.
        if (!periodo || recordsUnchanged === 0) recordsUnchanged = dbRows.length - novas.length;
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj: SAPImportLog = {
        id: logId,
        type: 'MB51',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: recordsInserted,
        records_updated: recordsUpdated,
        records_unchanged: recordsUnchanged,
        records_eliminated: recordsEliminated,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj);
      this.setStorageItem(this.importLogsKey, logs);

      // Sem linha nova nada mudou: não faz os aparelhos ressincronizarem nem refaz o Controle de Estoque.
      if (mode === 'replace' || recordsInserted > 0) {
        await this.bumpDatasetVersion('mb51_mov_estoque', dbRows.length);
        this.refreshControleEstoque();
      }

      this.logActivity(
        user?.id || 'sistema',
        'Suprimentos',
        'Importar MB51',
        `Importou Movimentações de Estoque MB51 (${filename}) [Modo: ${mode === 'replace' ? 'Substituição Total' : 'Só novos'}]. Lidos: ${dataRows.length}, novos: ${recordsInserted}, já gravados: ${recordsUnchanged}, eliminados: ${recordsEliminated}.`
      );

      onProgress?.(100);
      return logObj;
    } catch (e) {
      console.error('Erro ao salvar importação de movimentação de estoque (MB51) no Supabase:', e);
      throw e;
    }
  }

  /**
   * Importação de dados de entregas da transportadora Bahia Sul (CTe).
   * Faz o parsing automático, valida as colunas e executa upsert em lote por chave_unica no Supabase.
   */
  public async importBahiaSulRaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(5);

    const { validRows, totalRows, errors } = parseBahiaSulRows(rawRows);
    if (errors.length > 0 && validRows.length === 0) {
      throw new Error(`Erro na importação da Bahia Sul: ${errors.join(' ')}`);
    }

    if (validRows.length === 0) {
      throw new Error('Nenhum registro válido de CTe/entrega encontrado na planilha.');
    }

    onProgress?.(20);

    const user = this.getCurrentUser();

    try {
      const { count: countBefore } = await supabase
        .from('sup_bahiasul_entregas')
        .select('id', { count: 'exact', head: true });

      const batchSize = 300;
      const totalBatches = Math.ceil(validRows.length / batchSize) || 1;

      for (let i = 0; i < validRows.length; i += batchSize) {
        const batch = validRows.slice(i, i + batchSize).map(r => ({
          ...r,
          imported_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }));

        const { error } = await supabase
          .from('sup_bahiasul_entregas')
          .upsert(batch, { onConflict: 'chave_unica' });

        if (error) {
          console.error('Erro ao enviar lote Bahia Sul para o Supabase:', error);
          throw new Error(`Falha no Supabase ao salvar lote ${Math.floor(i / batchSize) + 1}: ${error.message}`);
        }

        const batchIndex = Math.floor(i / batchSize) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const { count: countAfter } = await supabase
        .from('sup_bahiasul_entregas')
        .select('id', { count: 'exact', head: true });

      const recordsInserted = Math.max(0, (countAfter || 0) - (countBefore || 0));
      const recordsUpdated = Math.max(0, validRows.length - recordsInserted);

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj: SAPImportLog = {
        id: logId,
        type: 'BAHIASUL',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: totalRows,
        records_inserted: recordsInserted,
        records_updated: recordsUpdated,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: [],
        columns_new: [],
        quantity_changes: [],
        missing_ris: [],
        created_at: new Date().toISOString()
      };

      try {
        await supabase.from('ops_importacoes').insert(logObj);
      } catch {
        // Fallback silencioso se a tabela ops_importacoes nao tiver a coluna/enum atualizado
      }

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj);
      this.setStorageItem(this.importLogsKey, logs);

      this.logActivity(
        user?.id || 'sistema',
        'Suprimentos',
        'Importar Bahia Sul',
        `Importou Entregas Bahia Sul (${filename}). Lidos: ${totalRows}, novos CTe: ${recordsInserted}, atualizados: ${recordsUpdated}.`
      );

      onProgress?.(100);
      return logObj;
    } catch (e: any) {
      console.error('Erro na importação da Bahia Sul:', e);
      throw e;
    }
  }

  /**
   * Retorna os registros de entregas da transportadora Bahia Sul.
   */
  public async getBahiaSulEntregas(options?: { pedido?: string; nf?: string; limit?: number }): Promise<BahiaSulEntrega[]> {
    let query = supabase
      .from('sup_bahiasul_entregas')
      .select('*')
      .order('emissao', { ascending: false });

    if (options?.pedido) {
      query = query.eq('nro_pedido', options.pedido);
    }
    if (options?.nf) {
      query = query.ilike('nfs_embarcadas', `%${options.nf}%`);
    }
    if (options?.limit) {
      query = query.limit(options.limit);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Erro ao buscar entregas da Bahia Sul no Supabase:', error);
      return [];
    }
    return (data || []) as BahiaSulEntrega[];
  }

  /**
   * Atualiza ou vincula o número do pedido de compra SAP em um CTe da Bahia Sul.
   * `origem` registra COMO o número chegou ali ('sugestao' = PO sugerido e
   * confirmado no painel, 'manual' = digitado). Ver a migration
   * 20260909160000_bahiasul_vinculo_po_confirmado.sql.
   */
  public async updateBahiaSulPedido(
    chaveUnica: string,
    nroPedido: string,
    origem: 'sugestao' | 'manual' = 'manual',
  ): Promise<boolean> {
    const limpo = nroPedido.trim();
    const user = this.getCurrentUser();
    // `vinculo_*` ainda não estão em database.types.ts (migration
    // 20260909160000) — cast até o arquivo de tipos ser regerado, mesmo padrão
    // de diligenciamentoApi.ts.
    const patch: Record<string, unknown> = {
      nro_pedido: limpo || null,
      vinculo_origem: limpo ? origem : null,
      vinculo_confirmado_em: limpo ? new Date().toISOString() : null,
      vinculo_confirmado_por: limpo ? (user?.name || null) : null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase
      .from('sup_bahiasul_entregas')
      .update(patch as never)
      .eq('chave_unica', chaveUnica);

    if (error) {
      console.error('Erro ao vincular pedido SAP na entrega Bahia Sul:', error);
      throw error;
    }
    return true;
  }

  /**
   * Vincula em lote CTes ao PO sugerido pelo Sisten (`vinculo_origem =
   * 'sugestao'`). Usado pelo painel Bahia Sul para confirmar automaticamente
   * as sugestões de confiança alta/média ao abrir a tela — o comprador ainda
   * pode editar/trocar depois. Devolve quantos foram gravados.
   */
  public async vincularBahiaSulSugeridos(
    pares: Array<{ chaveUnica: string; nroPedido: string }>,
  ): Promise<number> {
    if (pares.length === 0) return 0;
    let ok = 0;
    for (const p of pares) {
      try {
        await this.updateBahiaSulPedido(p.chaveUnica, p.nroPedido, 'sugestao');
        ok++;
      } catch (e) {
        console.error('Falha ao vincular sugestão Bahia Sul', p.chaveUnica, e);
      }
    }
    return ok;
  }

  /**
   * Lança a chegada no almoxarifado dos itens sem MIGO cujo PO tem um CTe da
   * Bahia Sul já "ENTREGUE" e com `nro_pedido` confirmado. Data = `entrega`
   * (descarga no destino) ou, na falta, `chegada` do CTe.
   *
   * Não sobrescreve chegada já registrada (o almoxarife pode ter marcado uma
   * data diferente à mão). Item de serviço (RM começa com 17) fica de fora —
   * não é carga física. Devolve o que foi aplicado e o que foi pulado, para o
   * painel avisar o usuário antes/depois do clique.
   */
  public async aplicarChegadasBahiaSulNoAlmox(): Promise<{
    aplicadas: number;
    pulados: number;
    pedidos: string[];
  }> {
    const entregas = await this.getBahiaSulEntregas();
    const resumo = resumirBahiaSulPorPo(entregas);
    const registros = this.getEnrichedSAPRequisicoes();
    const jaChegaram = this.getAlmoxarifadoChegadasMap();

    const registrosPorPo = new Map<string, typeof registros>();
    for (const r of registros) {
      const chave = normalizePoNumber(r.documento_compra);
      if (!chave) continue;
      const lista = registrosPorPo.get(chave);
      if (lista) lista.push(r); else registrosPorPo.set(chave, [r]);
    }

    const porData = new Map<string, string[]>(); // data -> riPos
    const pedidosTocados = new Set<string>();
    let pulados = 0;

    for (const [chavePo, info] of resumo) {
      if (!info.entregue || !info.dataChegadaFisica) continue;
      const doPo = registrosPorPo.get(chavePo);
      if (!doPo) continue;

      for (const r of doPo) {
        const rm = String(r.requisicao_de_compra || r.ri || '').trim().replace(/^0+/, '');
        const eServico = rm.startsWith('17');
        const semMigo = !r.data_migo || !/^\d{4}-\d{2}-\d{2}/.test(String(r.data_migo));
        if (eServico || !semMigo) continue;
        if (jaChegaram.has(r.ri_po)) { pulados++; continue; }

        const lista = porData.get(info.dataChegadaFisica);
        if (lista) lista.push(r.ri_po); else porData.set(info.dataChegadaFisica, [r.ri_po]);
        pedidosTocados.add(info.documentoCompra);
      }
    }

    let aplicadas = 0;
    for (const [data, riPos] of porData) {
      if (riPos.length === 0) continue;
      await this.setAlmoxarifadoChegada(riPos, data);
      aplicadas += riPos.length;
    }

    return { aplicadas, pulados, pedidos: Array.from(pedidosTocados) };
  }

  // Contratos (ME3N): upsert por (documento_compras, item) — atualiza o que
  // mudou, insere o que é novo, e nunca apaga. Diferente de ZL0024/estoque
  // (foto do momento, delete+insert): aqui a tela de Contratos guarda campos
  // complementares em `contratos_detalhes`/`contrato_anexos` amarrados ao
  // `documento_compras`, e um delete+insert quebraria essa referência a cada
  // reimportação.
  public async importME3NRaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.ME3N_COLUMNS);

    const documentoColIdx = mappedFields.findIndex(f => f === 'documento_compras');
    if (documentoColIdx === -1) {
      throw new Error('Formato rejeitado: Coluna obrigatória "Documento de compras" não encontrada.');
    }

    const colIdx = (field: string, aliases: string[] = []) => {
      let idx = mappedFields.findIndex(f => f === field);
      if (idx !== -1) return idx;
      for (const alias of aliases) {
        const aliasKey = alias.toLowerCase().trim();
        idx = headers.findIndex(h => h && h.toLowerCase().trim() === aliasKey);
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const dataDocumentoColIdx = colIdx('data_documento', ['data do documento', 'data documento', 'data doc', 'data doc.', 'dt.documento']);
    const fornecedorColIdx = colIdx('fornecedor');
    const centroColIdx = colIdx('centro');
    const itemColIdx = colIdx('item');
    const materialColIdx = colIdx('material');
    const textoBreveColIdx = colIdx('texto_breve');
    const qtdSolicitAnteriorColIdx = colIdx('qtd_solicit_anterior');
    const unidadePrecoColIdx = colIdx('unidade_preco');
    const precoLiquidoColIdx = colIdx('preco_liquido');
    const valorSolicitadoColIdx = colIdx('valor_solicitado');
    const valorEfetivoColIdx = colIdx('valor_efetivo');
    const qtdPrevPendenteColIdx = colIdx('qtd_prev_pendente');
    const valorPendenteColIdx = colIdx('valor_pendente');
    const aFornecerQtdColIdx = colIdx('a_fornecer_qtd');
    const aFornecerValorColIdx = colIdx('a_fornecer_valor');
    const aindaFaturarQtdColIdx = colIdx('ainda_faturar_qtd');
    const aindaFaturarValorColIdx = colIdx('ainda_faturar_valor');
    const fimValidadeColIdx = colIdx('fim_validade', ['fim da validade', 'fim de validade', 'fim validade', 'fim per.validade', 'fim per. validade', 'fim do período de validade', 'dt.fim validade', 'data fim validade', 'data fim']);
    const inicioValidadeColIdx = colIdx('inicio_validade', ['início per.validade', 'inicio per.validade', 'início validade', 'inicio validade', 'início per. validade', 'início do período de validade', 'dt.início validade', 'data início validade', 'data inicio validade', 'data inicio']);
    const codigoEliminacaoColIdx = colIdx('codigo_eliminacao');
    const umPedidoColIdx = colIdx('um_pedido');
    const moedaColIdx = colIdx('moeda');
    const estadoLiberacaoColIdx = colIdx('estado_liberacao');
    const codigoLiberacaoColIdx = colIdx('codigo_liberacao');
    const valorLiquidoPedidoColIdx = colIdx('valor_liquido_pedido');
    const requisitanteColIdx = colIdx('requisitante');
    const historicoPedidoColIdx = colIdx('historico_pedido');
    const criadoPorColIdx = colIdx('criado_por');
    const tipoColIdx = colIdx('tipo', ['tipo', 'tipo contrato', 'tipo de contrato', 'categoria', 'tipo doc', 'tipo documento']);

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    const strAt = (row: any[], idx: number) => idx !== -1 ? String(row[idx] ?? '').trim() || null : null;
    const numAt = (row: any[], idx: number) => idx !== -1 ? (Number(row[idx]) || 0) : null;

    const dateAt = (row: any[], idx: number): string | null => {
      if (idx === -1) return null;
      const raw = row[idx];
      if (raw === null || raw === undefined || raw === '') return null;

      if (typeof raw === 'number') {
        if (isNaN(raw) || raw <= 0) return null;
        const dateObj = new Date((raw - 25569) * 86400 * 1000);
        return isNaN(dateObj.getTime()) ? null : dateObj.toISOString().split('T')[0];
      }

      if (raw instanceof Date) {
        return isNaN(raw.getTime()) ? null : raw.toISOString().split('T')[0];
      }

      const str = String(raw).trim();
      if (!str) return null;

      // Formato YYYY-MM-DD
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        return str.substring(0, 10);
      }

      // Formato BR: DD/MM/YYYY, DD.MM.YYYY ou DD-MM-YYYY
      const brMatch = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
      if (brMatch) {
        const day = brMatch[1].padStart(2, '0');
        const month = brMatch[2].padStart(2, '0');
        const year = brMatch[3];
        return `${year}-${month}-${day}`;
      }

      const d = new Date(str);
      return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : null;
    };

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const documentoCompras = strAt(row, documentoColIdx);

      if (!documentoCompras) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Documento de compras vazio.'
        });
        return;
      }

      dbRows.push({
        documento_compras: documentoCompras,
        data_documento: dateAt(row, dataDocumentoColIdx),
        fornecedor: strAt(row, fornecedorColIdx),
        centro: strAt(row, centroColIdx),
        item: strAt(row, itemColIdx),
        material: strAt(row, materialColIdx),
        texto_breve: strAt(row, textoBreveColIdx),
        qtd_solicit_anterior: numAt(row, qtdSolicitAnteriorColIdx),
        unidade_preco: strAt(row, unidadePrecoColIdx),
        preco_liquido: numAt(row, precoLiquidoColIdx),
        valor_solicitado: numAt(row, valorSolicitadoColIdx),
        valor_efetivo: numAt(row, valorEfetivoColIdx),
        qtd_prev_pendente: numAt(row, qtdPrevPendenteColIdx),
        valor_pendente: numAt(row, valorPendenteColIdx),
        a_fornecer_qtd: numAt(row, aFornecerQtdColIdx),
        a_fornecer_valor: numAt(row, aFornecerValorColIdx),
        ainda_faturar_qtd: numAt(row, aindaFaturarQtdColIdx),
        ainda_faturar_valor: numAt(row, aindaFaturarValorColIdx),
        fim_validade: dateAt(row, fimValidadeColIdx),
        inicio_validade: dateAt(row, inicioValidadeColIdx),
        codigo_eliminacao: strAt(row, codigoEliminacaoColIdx),
        um_pedido: strAt(row, umPedidoColIdx),
        moeda: strAt(row, moedaColIdx),
        estado_liberacao: strAt(row, estadoLiberacaoColIdx),
        codigo_liberacao: strAt(row, codigoLiberacaoColIdx),
        valor_liquido_pedido: numAt(row, valorLiquidoPedidoColIdx),
        requisitante: strAt(row, requisitanteColIdx),
        historico_pedido: strAt(row, historicoPedidoColIdx),
        criado_por: strAt(row, criadoPorColIdx),
        tipo: strAt(row, tipoColIdx),
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    const isTableMissingError = (err: any) => {
      if (!err) return false;
      const code = String(err.code || '');
      const status = err.status || err.statusCode;
      const msg = String(err.message || '').toLowerCase();
      return status === 404 || code === 'PGRST204' || code === '42P01' || msg.includes('not find') || msg.includes('does not exist');
    };

    try {
      // Tenta a nova tabela me3n_contratos com fallback transparente para me3m_contratos se necessário
      let targetTable = 'sap_me3n_contrato';

      // Chaves já existentes (documento_compras + item), para diferenciar
      // inserção de atualização e apontar o que saiu do arquivo — sem apagar
      // nada: o upsert abaixo só toca as linhas que vieram nesta importação.
      let existingRes = await supabase.from(targetTable).select('documento_compras, item');
      if (isTableMissingError(existingRes.error)) {
        targetTable = 'me3m_contratos';
        existingRes = await supabase.from(targetTable).select('documento_compras, item');
      }
      const chave = (doc: string, item: string | null) => `${doc}||${item ?? ''}`;
      const existingKeys = new Set<string>();
      (existingRes.data || []).forEach((r: any) => existingKeys.add(chave(r.documento_compras, r.item)));

      const newKeys = new Set<string>();
      let recordsInserted = 0;
      let recordsUpdated = 0;
      dbRows.forEach(r => {
        const k = chave(r.documento_compras, r.item);
        newKeys.add(k);
        if (existingKeys.has(k)) recordsUpdated++; else recordsInserted++;
      });
      let recordsEliminated = 0;
      existingKeys.forEach(k => { if (!newKeys.has(k)) recordsEliminated++; });

      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const batch = dbRows.slice(i, i + 500);
        const { error } = await supabase.from(targetTable).upsert(batch, { onConflict: 'documento_compras,item' });
        if (error) {
          if (isTableMissingError(error) && targetTable === 'sap_me3n_contrato') {
            targetTable = 'me3m_contratos';
            const retryUpsert = await supabase.from(targetTable).upsert(batch, { onConflict: 'documento_compras,item' });
            if (retryUpsert.error) throw retryUpsert.error;
          } else {
            throw error;
          }
        }
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ME3N',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: recordsInserted,
        records_updated: recordsUpdated,
        records_unchanged: 0,
        records_eliminated: recordsEliminated,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('contratos', dbRows.length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Contratos', `Importou Contratos ME3N (${filename}). Lidos: ${dataRows.length}, novos: ${recordsInserted}, atualizados: ${recordsUpdated}, ausentes neste arquivo: ${recordsEliminated}.`);

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de contratos (ME3N) no Supabase:', e);
      throw e;
    }
  }

  // Alias para retrocompatibilidade
  public async importME3MRaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    return this.importME3NRaw(rawRows, filename, onProgress);
  }

  public async importME2LRaw(rawRows: any[][], filename: string, onProgress?: (percent: number) => void): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }
    onProgress?.(0);

    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.ME2L_COLUMNS);

    const documentoColIdx = mappedFields.findIndex(f => f === 'documento_compras');
    if (documentoColIdx === -1) {
      throw new Error('Formato rejeitado: Coluna obrigatória "Documento de compras" não encontrada.');
    }

    const colIdx = (field: string) => mappedFields.findIndex(f => f === field);

    // "Nº acompanhamento" só vem preenchido numa fração das linhas do
    // relatório real (a maioria é branco) — não é chave de linha, é só um
    // campo informativo quando presente.
    const nAcompColIdx = colIdx('n_acompanhamento');
    const organizacaoComprasColIdx = colIdx('organizacao_compras');
    const centroColIdx = colIdx('centro');
    const materialColIdx = colIdx('material');
    const textoBreveColIdx = colIdx('texto_breve');
    const codigoEliminacaoColIdx = colIdx('codigo_eliminacao');
    const depositoColIdx = colIdx('deposito');
    const dataDocumentoColIdx = colIdx('data_documento');
    const requisicaoCompraColIdx = colIdx('requisicao_compra');
    const fornecedorColIdx = colIdx('fornecedor');
    const requisitanteColIdx = colIdx('requisitante');
    const criadoPorColIdx = colIdx('criado_por');
    const qtdPedidoColIdx = colIdx('qtd_pedido');
    const aFornecerQtdColIdx = colIdx('a_fornecer_qtd');
    const umPedidoColIdx = colIdx('um_pedido');
    const valorLiquidoPedidoColIdx = colIdx('valor_liquido_pedido');
    const moedaColIdx = colIdx('moeda');
    const unidadePrecoColIdx = colIdx('unidade_preco');
    const contratoBasicoColIdx = colIdx('contrato_basico');
    const grupoLiberacaoColIdx = colIdx('grupo_liberacao');
    const codigoImpostoColIdx = colIdx('codigo_imposto');
    const codigoLiberacaoColIdx = colIdx('codigo_liberacao');
    const grupoMercadoriasColIdx = colIdx('grupo_mercadorias');

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    const strAt = (row: any[], idx: number) => idx !== -1 ? String(row[idx] ?? '').trim() || null : null;
    const numAt = (row: any[], idx: number) => idx !== -1 ? parseMb51Number(row[idx]) : null;

    const dateAt = (row: any[], idx: number): string | null => {
      if (idx === -1) return null;
      const raw = row[idx];
      if (raw === null || raw === undefined || raw === '') return null;

      if (typeof raw === 'number') {
        if (isNaN(raw) || raw <= 0) return null;
        const dateObj = new Date((raw - 25569) * 86400 * 1000);
        return isNaN(dateObj.getTime()) ? null : dateObj.toISOString().split('T')[0];
      }

      if (raw instanceof Date) {
        return isNaN(raw.getTime()) ? null : raw.toISOString().split('T')[0];
      }

      const str = String(raw).trim();
      if (!str) return null;

      // Formato YYYY-MM-DD
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        return str.substring(0, 10);
      }

      // Formato BR: DD/MM/YYYY, DD.MM.YYYY ou DD-MM-YYYY
      const brMatch = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
      if (brMatch) {
        const day = brMatch[1].padStart(2, '0');
        const month = brMatch[2].padStart(2, '0');
        const year = brMatch[3];
        return `${year}-${month}-${day}`;
      }

      const d = new Date(str);
      return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : null;
    };

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const documentoCompras = strAt(row, documentoColIdx);

      if (!documentoCompras) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Documento de compras vazio.'
        });
        return;
      }

      dbRows.push({
        organizacao_compras: strAt(row, organizacaoComprasColIdx),
        centro: strAt(row, centroColIdx),
        material: strAt(row, materialColIdx),
        texto_breve: strAt(row, textoBreveColIdx),
        codigo_eliminacao: strAt(row, codigoEliminacaoColIdx),
        deposito: strAt(row, depositoColIdx),
        data_documento: dateAt(row, dataDocumentoColIdx),
        n_acompanhamento: strAt(row, nAcompColIdx),
        requisicao_compra: strAt(row, requisicaoCompraColIdx),
        documento_compras: documentoCompras,
        fornecedor: strAt(row, fornecedorColIdx),
        requisitante: strAt(row, requisitanteColIdx),
        criado_por: strAt(row, criadoPorColIdx),
        qtd_pedido: numAt(row, qtdPedidoColIdx),
        a_fornecer_qtd: numAt(row, aFornecerQtdColIdx),
        um_pedido: strAt(row, umPedidoColIdx),
        valor_liquido_pedido: numAt(row, valorLiquidoPedidoColIdx),
        moeda: strAt(row, moedaColIdx),
        unidade_preco: strAt(row, unidadePrecoColIdx),
        contrato_basico: strAt(row, contratoBasicoColIdx),
        grupo_liberacao: strAt(row, grupoLiberacaoColIdx),
        codigo_imposto: strAt(row, codigoImpostoColIdx),
        codigo_liberacao: strAt(row, codigoLiberacaoColIdx),
        grupo_mercadorias: strAt(row, grupoMercadoriasColIdx),
        imported_at: new Date().toISOString()
      });
    });

    onProgress?.(10);

    try {
      const targetTable = 'sap_me2l_pedido';

      // Substituição total: a ME2L não tem um número de item de PO nem uma
      // chave de linha confiável (Nº acompanhamento vem em branco na maioria
      // das linhas reais), então cada importação é uma "foto" completa e
      // substitui integralmente a anterior — mesmo padrão do ZL0170/FBL1N.
      const { count: previousCount } = await supabase
        .from(targetTable)
        .select('id', { count: 'exact', head: true });

      const { error: deleteError } = await supabase.from(targetTable).delete().gte('id', 0);
      if (deleteError) throw deleteError;
      onProgress?.(20);

      const totalBatches = Math.ceil(dbRows.length / 500) || 1;
      for (let i = 0; i < dbRows.length; i += 500) {
        const { error } = await supabase.from(targetTable).insert(dbRows.slice(i, i + 500));
        if (error) throw error;
        const batchIndex = Math.floor(i / 500) + 1;
        onProgress?.(20 + Math.round((batchIndex / totalBatches) * 70));
      }

      // vw_sap_pedidos_enriquecidos usa sap_me2l_pedido como fallback de
      // "contrato" para POs que já existem na ZL0132 (ver migration
      // me2l_fallback_contrato_pedido_existente). Essa view alimenta a
      // materialized view mv_pedidos_por_ri, que só reflete a mudança após
      // refresh — sem isso, o fallback só apareceria na próxima importação
      // da ZL0132.
      await this.refreshPedidosMatViews();

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'ME2L',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: previousCount || 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        ignored_rows: ignoredRows,
        created_at: new Date().toISOString()
      };

      await supabase.from('ops_importacoes').insert(logObj);
      onProgress?.(95);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('pedidos_me2l', dbRows.length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Pedidos ME2L', `Importou Pedidos de Compra ME2L (${filename}). Lidos: ${dataRows.length}, substituídos: ${previousCount || 0}, novos: ${dbRows.length}.`);

      onProgress?.(100);
      return logObj as any;
    } catch (e) {
      console.error('Erro ao salvar importação de pedidos (ME2L) no Supabase:', e);
      throw e;
    }
  }

  // Métodos antigos legados
  public importME5A(rows: any[], filename: string): SAPImportLog {
    const headers = Object.keys(rows[0] || {});
    const rawRows = [headers, ...rows.map(r => headers.map(h => r[h]))];
    this.importME5ARaw(rawRows, filename).catch(console.error);
    return {
      id: 'il_' + Math.random().toString(36).substr(2, 9),
      type: 'ME5A',
      user_name: 'Sistema',
      filename,
      records_read: rows.length,
      records_inserted: rows.length,
      records_updated: 0,
      records_unchanged: 0,
      records_eliminated: 0,
      columns_missing: [],
      columns_new: [],
      created_at: new Date().toISOString()
    };
  }

  private TABELA_FRETE_COLUMNS = [
    { header: 'ORIGEM', field: 'origem' },
    { header: 'UF', field: 'uf' },
    { header: 'DESTINO', field: 'destino' },
    { header: 'ROTAS', field: 'rotas' },
    { header: '1 - 10 kg', field: 'kg_1_10' },
    { header: '11 - 20 kg', field: 'kg_11_20' },
    { header: '21 - 30 kg', field: 'kg_21_30' },
    { header: '31 - 50 kg', field: 'kg_31_50' },
    { header: '51 - 70 kg', field: 'kg_51_70' },
    { header: '71 - 100 kg', field: 'kg_71_100' },
    { header: 'Acima de 100 kg', field: 'kg_acima_100' },
    { header: 'LEAD-TIME ENTREGA', field: 'lead_time_entrega' },
    { header: 'AD. VALORES', field: 'ad_valores' },
    { header: 'GRIS', field: 'gris' },
    { header: 'GR', field: 'gris' },
    { header: 'Pedagio a cada fração de 100kg', field: 'pedagio_fracao_100kg' },
    { header: 'CAT', field: 'cat' },
    { header: 'ITR/TAS', field: 'itr_tas' },
    { header: 'Taxa Fixa ITR/ REDESPACHO', field: 'taxa_fixa_itr_redespacho' },
    { header: 'FIORINO', field: 'fiorino' },
    { header: '3/4 (ate 2,5 ton)', field: 'veiculo_3_4_ate_2_5t' },
    { header: 'TOCO (ate 5,5 ton)', field: 'toco_ate_5_5t' },
    { header: 'TRUCK (até 14 ton)', field: 'truck_ate_14t' },
    { header: 'CARRETA (ate 25ton)', field: 'carreta_ate_25t' },
    { header: 'CARRETA (acima 27001 ton)', field: 'carreta_acima_27t' },
    { header: 'LEAD TIME ENTREGA', field: 'lead_time_entrega_2' },
    { header: 'ICMS APLICADO', field: 'icms_aplicado' }
  ];

  public getTabelaFrete(): any[] {
    return this.getStorageItem<any[]>(this.tabelaFreteKey, []);
  }

  public async importTabelaFreteRaw(
    rawRows: any[][],
    filename: string,
    onProgress?: (percent: number, message?: string) => void
  ): Promise<SAPImportLog> {
    if (rawRows.length < 2) {
      throw new Error('Formato rejeitado: Linhas insuficientes no arquivo.');
    }

    onProgress?.(5, 'Reconciliando colunas da Tabela de Frete...');
    const headers = rawRows[0].map(h => String(h || '').trim());
    const dataRows = rawRows.slice(1).filter(r => r.some(c => c !== ''));

    const { mappedFields, missingColumns, newColumns } = this.reconcileSchema(headers, this.TABELA_FRETE_COLUMNS);

    const colIdx = (field: string) => mappedFields.findIndex(f => f === field);

    const ltIndices: number[] = [];
    headers.forEach((h, idx) => {
      const cleanH = h.toLowerCase().trim();
      if (cleanH.includes('lead-time') || cleanH.includes('lead time')) {
        ltIndices.push(idx);
      }
    });

    const origemIdx = colIdx('origem');
    const ufIdx = colIdx('uf');
    const destinoIdx = colIdx('destino');
    const rotasIdx = colIdx('rotas');
    const kg1_10Idx = colIdx('kg_1_10');
    const kg11_20Idx = colIdx('kg_11_20');
    const kg21_30Idx = colIdx('kg_21_30');
    const kg31_50Idx = colIdx('kg_31_50');
    const kg51_70Idx = colIdx('kg_51_70');
    const kg71_100Idx = colIdx('kg_71_100');
    const kgAcima100Idx = colIdx('kg_acima_100');
    const lt1Idx = colIdx('lead_time_entrega') !== -1 ? colIdx('lead_time_entrega') : (ltIndices[0] ?? -1);
    const adValoresIdx = colIdx('ad_valores');
    const grisIdx = colIdx('gris');
    const pedagioIdx = colIdx('pedagio_fracao_100kg');
    const catIdx = colIdx('cat');
    const itrTasIdx = colIdx('itr_tas');
    const taxaFixaItrIdx = colIdx('taxa_fixa_itr_redespacho');
    const fiorinoIdx = colIdx('fiorino');
    const v3_4Idx = colIdx('veiculo_3_4_ate_2_5t');
    const tocoIdx = colIdx('toco_ate_5_5t');
    const truckIdx = colIdx('truck_ate_14t');
    const carreta25tIdx = colIdx('carreta_ate_25t');
    const carretaAcima27tIdx = colIdx('carreta_acima_27t');
    const lt2Idx = colIdx('lead_time_entrega_2') !== -1 ? colIdx('lead_time_entrega_2') : (ltIndices[1] ?? -1);
    const icmsIdx = colIdx('icms_aplicado');

    const user = this.getCurrentUser();
    const dbRows: any[] = [];
    const ignoredRows: any[] = [];

    const parseNum = (val: any): number => {
      if (val === null || val === undefined || val === '') return 0;
      if (typeof val === 'number') return isNaN(val) ? 0 : val;
      let str = String(val).trim().replace(/R\$\s?/, '').replace(/%\s?/, '').replace(/\s/g, '');
      if (!str) return 0;
      if (str.includes(',') && str.includes('.')) {
        str = str.replace(/\./g, '').replace(',', '.');
      } else if (str.includes(',')) {
        str = str.replace(',', '.');
      }
      const n = parseFloat(str);
      return isNaN(n) ? 0 : n;
    };

    const strVal = (row: any[], idx: number) => idx !== -1 ? String(row[idx] ?? '').trim() : '';

    dataRows.forEach((row, index) => {
      const fileRowIndex = index + 2;
      const origem = strVal(row, origemIdx);
      const destino = strVal(row, destinoIdx);

      if (!origem && !destino) {
        ignoredRows.push({
          row: fileRowIndex,
          identifier: 'N/A',
          reason: 'Linha sem Origem e sem Destino.'
        });
        return;
      }

      dbRows.push({
        origem,
        uf: strVal(row, ufIdx),
        destino,
        rotas: strVal(row, rotasIdx),
        kg_1_10: parseNum(row[kg1_10Idx]),
        kg_11_20: parseNum(row[kg11_20Idx]),
        kg_21_30: parseNum(row[kg21_30Idx]),
        kg_31_50: parseNum(row[kg31_50Idx]),
        kg_51_70: parseNum(row[kg51_70Idx]),
        kg_71_100: parseNum(row[kg71_100Idx]),
        kg_acima_100: parseNum(row[kgAcima100Idx]),
        lead_time_entrega: strVal(row, lt1Idx),
        ad_valores: parseNum(row[adValoresIdx]),
        gris: grisIdx !== -1 ? parseNum(row[grisIdx]) : 0.5,
        pedagio_fracao_100kg: parseNum(row[pedagioIdx]),
        cat: parseNum(row[catIdx]),
        itr_tas: parseNum(row[itrTasIdx]),
        taxa_fixa_itr_redespacho: parseNum(row[taxaFixaItrIdx]),
        fiorino: parseNum(row[fiorinoIdx]),
        veiculo_3_4_ate_2_5t: parseNum(row[v3_4Idx]),
        toco_ate_5_5t: parseNum(row[tocoIdx]),
        truck_ate_14t: parseNum(row[truckIdx]),
        carreta_ate_25t: parseNum(row[carreta25tIdx]),
        carreta_acima_27t: parseNum(row[carretaAcima27tIdx]),
        lead_time_entrega_2: strVal(row, lt2Idx),
        icms_aplicado: strVal(row, icmsIdx),
        updated_at: new Date().toISOString()
      });
    });

    onProgress?.(30, `Preparando ${dbRows.length} registros de frete para envio ao Supabase...`);

    try {
      if (supabase) {
        const { error: deleteError } = await supabase.from('sup_fretes').delete().neq('origem', '___INVALID_KEY___');
        if (deleteError) console.warn('Aviso ao limpar tabela_frete anterior:', deleteError.message);

        for (let i = 0; i < dbRows.length; i += 50) {
          const pct = Math.floor(30 + ((i / dbRows.length) * 60));
          onProgress?.(pct, `Salvando lote ${Math.floor(i / 50) + 1}...`);
          const { error } = await supabase.from('sup_fretes').insert(dbRows.slice(i, i + 50));
          if (error) throw error;
        }
      }

      const logId = 'il_' + Math.random().toString(36).substr(2, 9);
      const logObj = {
        id: logId,
        type: 'TABELA_FRETE',
        user_name: user?.name || 'Sistema',
        filename,
        records_read: dataRows.length,
        records_inserted: dbRows.length,
        records_updated: 0,
        records_unchanged: 0,
        records_eliminated: 0,
        columns_missing: missingColumns,
        columns_new: newColumns,
        quantity_changes: [],
        missing_ris: [],
        created_at: new Date().toISOString(),
        ignored_rows: ignoredRows
      };

      if (supabase) {
        await supabase.from('ops_importacoes').insert(logObj);
      }

      this.setStorageItem(this.tabelaFreteKey, dbRows);

      const logs = this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
      logs.unshift(logObj as any);
      this.setStorageItem(this.importLogsKey, logs);

      await this.bumpDatasetVersion('tabela_frete', dbRows.length);

      this.logActivity(user?.id || 'sistema', 'Suprimentos', 'Importar Tabela de Frete', `Importou Tabela de Frete (${filename}). Lidos: ${dataRows.length}, salvos: ${dbRows.length}.`);

      onProgress?.(100, 'Importação concluída com sucesso!');
      return logObj as any;
    } catch (e: any) {
      console.error('Erro ao importar Tabela de Frete no Supabase:', e);
      throw e;
    }
  }

  // Sem chamador de UI desde que o Painel SAP foi absorvido pela Central
  // Compras. Não é perda: o upload de ZL0132 do AdminPanel (`importPedidosForn`)
  // grava em `sap_zl0132_po`, que é a fonte autoritativa do PO e de onde o
  // cache 'pedidos' também é reidratado.
  public importZL0132(rows: any[], filename: string): SAPImportLog {
    const headers = Object.keys(rows[0] || {});
    const rawRows = [headers, ...rows.map(r => headers.map(h => r[h]))];
    this.importZL0132Raw(rawRows, filename).catch(console.error);
    return {
      id: 'il_' + Math.random().toString(36).substr(2, 9),
      type: 'ZL0132',
      user_name: 'Sistema',
      filename,
      records_read: rows.length,
      records_inserted: rows.length,
      records_updated: 0,
      records_unchanged: 0,
      records_eliminated: 0,
      columns_missing: [],
      columns_new: [],
      created_at: new Date().toISOString()
    };
  }


  public getImportLogs(): SAPImportLog[] {
    return this.getStorageItem<SAPImportLog[]>(this.importLogsKey, []);
  }

  public getLatestImportLog(type: string): SAPImportLog | null {
    const logs = this.getImportLogs();
    const target = type.toUpperCase();
    return logs.find(l => String(l.type).toUpperCase() === target) || null;
  }

  public async fetchLatestImportLog(type: string): Promise<SAPImportLog | null> {
    const local = this.getLatestImportLog(type);
    if (!supabase) return local;
    try {
      const { data, error } = await supabase
        .from('ops_importacoes')
        .select('id,type,filename,user_name,created_at,records_read,records_inserted,records_updated,records_unchanged,records_eliminated,columns_new,columns_missing,quantity_changes,ignored_rows_count,missing_ris_count')
        .eq('type', type.toUpperCase())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const logs = this.getImportLogs();
        const existingIdx = logs.findIndex(l => l.id === data.id);
        if (existingIdx === -1) {
          logs.unshift(data as SAPImportLog);
        } else {
          logs[existingIdx] = { ...logs[existingIdx], ...(data as SAPImportLog) };
        }
        this.setStorageItem(this.importLogsKey, logs);
        return data as SAPImportLog;
      }
      return local;
    } catch (err) {
      console.warn(`Falha ao buscar ultimo log de importacao do tipo ${type}`, err);
      return local;
    }
  }

  // Busca leve dos logs de importação: sem `ignored_rows`/`missing_ris` (jsonb
  // que concentra quase todo o peso da tabela — ver plano de egress, P0) e
  // limitada aos 50 mais recentes. `ignored_rows_count`/`missing_ris_count`
  // (colunas geradas no banco) permitem manter os badges "N ignorados" na
  // listagem sem baixar o conteúdo completo.
  private async syncImportLogs(): Promise<void> {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('ops_importacoes')
      .select('id,type,filename,user_name,created_at,records_read,records_inserted,records_updated,records_unchanged,records_eliminated,columns_new,columns_missing,quantity_changes,ignored_rows_count,missing_ris_count')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    this.setStorageItem(this.importLogsKey, data || []);
  }

  // Busca sob demanda o conteúdo pesado (`ignored_rows`, `missing_ris`) de UM
  // log de importação — chamada quando o usuário expande a linha no AdminPanel,
  // em vez de baixar isso para todos os logs em todo sync.
  public async fetchImportLogDetail(id: string): Promise<{ ignored_rows: SAPImportLog['ignored_rows']; missing_ris: string[]; new_ris: SAPImportLog['new_ris'] } | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('ops_importacoes')
      .select('ignored_rows, missing_ris, new_ris')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data as { ignored_rows: SAPImportLog['ignored_rows']; missing_ris: string[]; new_ris: SAPImportLog['new_ris'] } | null;
  }

  // --- SYSTEM UTILITY ADDITIONS ---

  public async updateUserStatus(userId: string, status: 'ativo' | 'rejeitado' | 'inativo'): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const prevStatus = users[idx].status;
    const prevRoles = users[idx].roles;

    users[idx].status = status as any;
    if (status === 'ativo' && users[idx].roles.includes('pendente')) {
      users[idx].roles = ['visualizador'];
    }
    this.setStorageItem(this.profilesKey, users);

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({
          status: status,
          roles: users[idx].roles
        })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar status do usuário no Supabase:', error.message, error.details || '', error);
        // Reverte o cache local: sem isso o admin veria a mudança como aplicada
        // enquanto o Supabase (visto por todos os outros usuários) mantém o valor antigo.
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].status = prevStatus;
          revertUsers[revertIdx].roles = prevRoles;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        return false;
      }
    }

    this.logActivity('admin', 'Administração', 'Aprovar Usuário', `Usuário ${users[idx].name} status atualizado para ${status}.`);
    return true;
  }

  public async updateUserRole(userId: string, role: string): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const prevRoles = users[idx].roles;
    const prevStatus = users[idx].status;

    users[idx].roles = [role as any];
    if (users[idx].status === 'pendente' && role !== 'pendente') {
      users[idx].status = 'ativo';
    }
    this.setStorageItem(this.profilesKey, users);

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({
          roles: [role],
          status: users[idx].status
        })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar papéis do usuário no Supabase:', error.message, error.details || '', error);
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].roles = prevRoles;
          revertUsers[revertIdx].status = prevStatus;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        return false;
      }
    }

    this.logActivity('admin', 'Administração', 'Editar Perfil', `Perfil de ${users[idx].name} alterado para papel ${role}.`);
    return true;
  }

  public async updateUserSector(userId: string, sectorId: string | null): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const normalizedSectorId = sectorId && String(sectorId).trim() !== '' ? String(sectorId).trim() : null;
    const prevSectorId = users[idx].sector_id;
    users[idx].sector_id = normalizedSectorId || undefined as any;
    this.setStorageItem(this.profilesKey, users);

    // Also update in session if it's the current user
    const currentUser = this.getCurrentUser();
    if (currentUser && currentUser.id === userId) {
      currentUser.sector_id = normalizedSectorId || undefined as any;
      this.setStorageItem(this.currentUserKey, currentUser);
    }

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({
          sector_id: normalizedSectorId
        })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar setor do usuário no Supabase:', error.message, error.details || '', error);
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].sector_id = prevSectorId;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        if (currentUser && currentUser.id === userId) {
          currentUser.sector_id = prevSectorId;
          this.setStorageItem(this.currentUserKey, currentUser);
        }
        return false;
      }
    }

    const sectorName = normalizedSectorId ? (this.getSectors().find(s => s.id === normalizedSectorId)?.name || normalizedSectorId) : 'Nenhum';
    this.logActivity('admin', 'Administração', 'Editar Perfil', `Setor de ${users[idx].name} alterado para ${sectorName}.`);
    return true;
  }

  /**
   * Cria acesso para quem não tem e-mail (Painel Admin > Usuários > Novo
   * usuário). O identificador `nome.sobrenome` vira
   * `nome.sobrenome@sisten.local` no Supabase Auth; nada é enviado por
   * e-mail, o usuário já nasce ativo e com `must_change_password`, então a
   * senha provisória digitada pelo admin só serve para o primeiro login.
   *
   * Criar usuário já confirmado exige a Admin API, que só roda na Edge Function
   * `admin-criar-usuario`: ela guarda a service_role no servidor e confere o
   * papel `admin` do chamador. O navegador não tem service_role.
   */
  public async criarUsuarioSemEmail(params: {
    nome: string;
    usuario: string;
    senha: string;
    cargo?: string;
    sectorId?: string | null;
    role?: string;
  }): Promise<{ profile: Profile | null; erro: string | null }> {
    if (!supabase) return { profile: null, erro: 'Supabase não inicializado.' };

    const nome = (params.nome || '').trim().toUpperCase();
    const usuario = (params.usuario || '').trim().toLowerCase();
    const senha = params.senha || '';

    if (nome.length < 3) return { profile: null, erro: 'Informe o nome completo do usuário.' };
    if (!usuarioLoginValido(usuario)) {
      return { profile: null, erro: 'Identificador inválido. Use o padrão nome.sobrenome, só letras minúsculas, números e ponto.' };
    }
    if (senha.length < 6) return { profile: null, erro: 'A senha provisória deve ter pelo menos 6 caracteres.' };

    // 1a. Edge Function (não depende de service_role no navegador).
    try {
      const { data, error } = await supabase.functions.invoke('admin-criar-usuario', {
        body: {
          nome,
          usuario,
          senha,
          cargo: (params.cargo || '').trim(),
          sectorId: params.sectorId ?? null,
          role: params.role || 'visualizador',
        },
      });
      if (!error && (data as any)?.ok && (data as any)?.profile) {
        const perfil = (data as any).profile as Profile;
        const perfis = this.getProfiles();
        perfis.push(perfil);
        this.setStorageItem(this.profilesKey, perfis);
        this.logActivity(
          'admin',
          'Administração',
          'Novo Usuário',
          `Acesso sem e-mail criado para ${nome} (${usuario}). Troca de senha obrigatória no primeiro login.`,
        );
        return { profile: perfil, erro: null };
      }
      if (error) {
        const contexto = (error as any)?.context;
        const corpo = typeof contexto?.json === 'function' ? await contexto.json().catch(() => null) : null;
        const status = contexto?.status ?? (error as any)?.status;
        // 404/erro de transporte = função não publicada → segue para o fallback.
        const funcaoAusente =
          status === 404 ||
          (error as any)?.name === 'FunctionsFetchError' ||
          /not found|failed to (send|fetch)/i.test(error.message || '');
        if (!funcaoAusente) {
          return { profile: null, erro: (corpo?.error as string | undefined) || error.message || 'Falha ao criar o usuário no servidor.' };
        }
      }
    } catch (e) {
      console.warn('admin-criar-usuario indisponível, tentando via Admin API direta:', e);
    }

    // Criar usuário já confirmado exige a Admin API, que só roda no servidor
    // (Edge Function): o navegador não guarda service_role.
    return {
      profile: null,
      erro: 'Criação de usuário indisponível: publique a Edge Function admin-criar-usuario (npx supabase functions deploy admin-criar-usuario).',
    };
  }

  // Reset de senha forçado pelo admin (Painel de Administração > Usuários).
  // O admin define uma senha provisória; ela é gravada no Supabase Auth via
  // Admin API e o perfil é marcado com must_change_password para obrigar o
  // usuário a criar a própria senha logo após o próximo login.
  //
  // Roda na Edge Function `admin-reset-password`, que guarda a service_role só
  // no servidor e confere o papel `admin` do chamador. Retorna 'sucesso' ou uma
  // mensagem.
  public async adminResetUserPassword(userId: string, newPassword: string): Promise<string> {
    if (!newPassword || newPassword.length < 6) {
      return 'A senha provisória deve ter pelo menos 6 caracteres.';
    }
    if (!supabase) return 'Supabase não inicializado.';

    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return 'Usuário não encontrado.';

    // 1a. Tenta pela Edge Function (não depende de service_role no client).
    try {
      const { data, error } = await supabase.functions.invoke('admin-reset-password', {
        body: { userId, newPassword },
      });
      if (!error && (data as any)?.ok) {
        users[idx].must_change_password = true;
        this.setStorageItem(this.profilesKey, users);
        this.logActivity('admin', 'Administração', 'Resetar Senha', `Senha de ${users[idx].name} redefinida pelo admin. Troca obrigatória no próximo login.`);
        return 'sucesso';
      }
      if (error) {
        const contexto = (error as any)?.context;
        const corpo = typeof contexto?.json === 'function' ? await contexto.json().catch(() => null) : null;
        const status = contexto?.status ?? (error as any)?.status;
        const msg = corpo?.error as string | undefined;
        // 404/erro de transporte = função não publicada → segue para o fallback.
        const funcaoAusente =
          status === 404 ||
          (error as any)?.name === 'FunctionsFetchError' ||
          /not found|failed to (send|fetch)/i.test(error.message || '');
        if (!funcaoAusente) {
          return msg || error.message || 'Falha ao redefinir a senha no servidor.';
        }
      }
    } catch (e) {
      console.warn('admin-reset-password indisponível, tentando via Admin API direta:', e);
    }

    // A Admin API só roda no servidor (Edge Function): o navegador não guarda
    // service_role. Sem a função publicada não há como redefinir a senha.
    return 'Redefinição de senha indisponível: publique a Edge Function admin-reset-password (npx supabase functions deploy admin-reset-password).';
  }

  // Define o grupo de compras SAP (ex.: 314, 358) associado a este usuário,
  // editável na tela de Gestão de Usuários (Admin). Vazio remove a associação.
  public async updateUserGrupoCompras(userId: string, grupoCompras: string): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const prevValue = users[idx].grupo_compras;
    const value = grupoCompras.trim() || null;
    users[idx].grupo_compras = value;
    this.setStorageItem(this.profilesKey, users);

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({ grupo_compras: value })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar grupo de compras no Supabase:', error.message, error.details || '', error);
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].grupo_compras = prevValue;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        return false;
      }
    }

    this.logActivity('admin', 'Administração', 'Editar Perfil', `Grupo de compras de ${users[idx].name} definido como "${value ?? '—'}".`);
    return true;
  }

  // Define a lista de setores solicitantes que este usuário pode aprovar
  // (solicitações de compra), editável na coluna "Aprovador" de Gestão de
  // Usuários. É a única regra usada em Approvals/notificações para decidir
  // quem vê e é notificado de cada solicitação.
  public async updateUserAprovadorSetores(userId: string, sectorIds: string[]): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const prevSectorIds = users[idx].aprovador_setores;
    users[idx].aprovador_setores = sectorIds;
    this.setStorageItem(this.profilesKey, users);

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({ aprovador_setores: sectorIds })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar setores de aprovação no Supabase:', error.message, error.details || '', error);
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].aprovador_setores = prevSectorIds;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        return false;
      }
    }

    this.logActivity('admin', 'Administração', 'Editar Perfil', `Setores de aprovação de ${users[idx].name} atualizados (${sectorIds.length} setor(es)).`);
    return true;
  }

  // Define os setores cujos quadros do módulo Demandas este usuário enxerga
  // além do próprio setor, editável no modal de Governança de Gestão de
  // Usuários. Só amplia a visão de um gestor — admin vê todos de qualquer forma.
  public async updateUserDemandasSetores(userId: string, sectorIds: string[]): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const prevSectorIds = users[idx].demandas_setores;
    users[idx].demandas_setores = sectorIds;
    this.setStorageItem(this.profilesKey, users);

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({ demandas_setores: sectorIds })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar setores de Demandas no Supabase:', error.message, error.details || '', error);
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].demandas_setores = prevSectorIds;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        return false;
      }
    }

    this.logActivity('admin', 'Administração', 'Editar Perfil', `Setores de Demandas de ${users[idx].name} atualizados (${sectorIds.length} setor(es)).`);
    return true;
  }

  // Marca/desmarca este usuário como aprovador de Cadastro SAP, editável no
  // mesmo modal "Aprovador" de Gestão de Usuários. Aditivo: soma com a
  // notificação automática por role (coordenador_suprimentos/comprador) em
  // submitRequest/saveRequestEdit, não a substitui.
  public async updateUserAprovadorCadastroSap(userId: string, value: boolean): Promise<boolean> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return false;

    const prevValue = users[idx].aprovador_cadastro_sap;
    users[idx].aprovador_cadastro_sap = value;
    this.setStorageItem(this.profilesKey, users);

    if (supabase) {
      const client = supabase;
      const { error } = await client.from('core_perfis')
        .update({ aprovador_cadastro_sap: value })
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar aprovador de Cadastro SAP no Supabase:', error.message, error.details || '', error);
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].aprovador_cadastro_sap = prevValue;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        return false;
      }
    }

    this.logActivity('admin', 'Administração', 'Editar Perfil', `${users[idx].name} ${value ? 'marcado' : 'desmarcado'} como aprovador de Cadastro SAP.`);
    return true;
  }

  // Persiste que o usuário já viu um tour guiado específico (ex.: 'nova-solicitacao'),
  // gravando no cache local do usuário logado e na coluna tours_seen da tabela profiles.
  public async markTourSeen(tourId: string): Promise<boolean> {
    const user = this.getCurrentUser();
    if (!user) return false;

    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === user.id);

    const currentTours: Record<string, boolean> = {
      ...(user.tours_seen || {}),
      ...(idx !== -1 ? users[idx].tours_seen || {} : {}),
      [tourId]: true,
    };

    user.tours_seen = currentTours;
    this.setStorageItem(this.currentUserKey, user);

    if (idx !== -1) {
      users[idx].tours_seen = currentTours;
      this.setStorageItem(this.profilesKey, users);
    }

    if (supabase) {
      try {
        const { error } = await supabase
          .from('core_perfis')
          .update({ tours_seen: currentTours })
          .eq('id', user.id);

        if (error) {
          console.warn('Coluna tours_seen indisponível em profiles ou erro ao atualizar no Supabase:', error);
          await supabase.auth.updateUser({
            data: { tours_seen: currentTours }
          }).catch(console.error);
        }
      } catch (err) {
        console.warn('Erro ao persistir tour visto no Supabase:', err);
      }
    }
    return true;
  }

  public toggleSectorSupport(sectorId: string): void {
    const sectors = this.getSectors();
    const idx = sectors.findIndex(s => s.id === sectorId);
    if (idx !== -1) {
      sectors[idx].is_support = !sectors[idx].is_support;
      this.setStorageItem(this.sectorsKey, sectors);
    }
  }

  public toggleSectorHelpdesk(sectorId: string): void {
    const sectors = this.getSectors();
    const idx = sectors.findIndex(s => s.id === sectorId);
    if (idx !== -1) {
      sectors[idx].helpdesk_enabled = !sectors[idx].helpdesk_enabled;
      this.setStorageItem(this.sectorsKey, sectors);
    }
  }

  public bulkUpsertMaterials(items: any[]): void {
    const current = this.getStorageItem<Material[]>(this.materialsKey, []);
    items.forEach(item => {
      const existingIdx = current.findIndex(m => m.material_code === item.material_code);
      const newMat: Material = {
        id: 'mat_' + Math.random().toString(36).substr(2, 9),
        material_code: item.material_code,
        description: item.description,
        technical_text: item.technical_text,
        category: item.category,
        company: item.company || 'TEN2',
        unit: item.unit || 'UN',
        is_active: true,
        created_at: new Date().toISOString()
      };
      if (existingIdx !== -1) {
        current[existingIdx] = { ...current[existingIdx], ...newMat, id: current[existingIdx].id };
      } else {
        current.push(newMat);
      }
    });
    this.setStorageItem(this.materialsKey, current);
  }

  public async updateRequestStatus(reqId: string, status: RequestStatus, actorId?: string, comment?: string): Promise<boolean> {
    if (status === 'em_atendimento' && actorId) {
      const user = this.getProfiles().find(u => u.id === actorId);
      if (user) {
        return await this.assignAtendente(reqId, actorId, user.name);
      }
    }
    return await this.transitionRequestStatus(reqId, status, comment, undefined, actorId);
  }

  /** Prazo de conclusão do quadro Kanban (Contratos > Demandas). `prazo` em ISO (YYYY-MM-DD) ou null para limpar. */
  public async updateRequestPrazoConclusao(reqId: string, prazo: string | null): Promise<void> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return;

    requests[idx] = { ...requests[idx], prazo_conclusao: prazo, updated_at: new Date().toISOString() };
    this.setStorageItem(this.requestsKey, requests);
    await this.publishRequestRow(requests[idx]);
    this.notifyListeners();
  }

  /** Título editável do card do Kanban (Contratos > Demandas). */
  public async updateRequestTitulo(reqId: string, titulo: string): Promise<void> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return;

    requests[idx] = { ...requests[idx], titulo: titulo || null, updated_at: new Date().toISOString() };
    this.setStorageItem(this.requestsKey, requests);
    await this.publishRequestRow(requests[idx]);
    this.notifyListeners();
  }

  /**
   * Altera campos de uma solicitação sem mexer no status, deixando o que mudou
   * no histórico. Usado na edição dos chamados ao Suprimentos pela área que os
   * abriu (o editor pode ser um colega de setor, não o solicitante — que então
   * é avisado). Sem `campos`, só registra o histórico.
   */
  public async registrarEdicaoSolicitacao(
    reqId: string,
    campos: Partial<Pick<Request, 'criticality' | 'justificativa'>>,
    comentario: string,
  ): Promise<boolean> {
    const user = this.getCurrentUser();
    if (!user) return false;
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const anterior = requests[idx];
    if (Object.keys(campos).length > 0) {
      requests[idx] = { ...anterior, ...campos, updated_at: new Date().toISOString() };
      this.setStorageItem(this.requestsKey, requests);
      if (!(await this.publishRequestRow(requests[idx]))) {
        const revert = this.getRequests();
        const i = revert.findIndex(r => r.id === reqId);
        if (i !== -1) { revert[i] = anterior; this.setStorageItem(this.requestsKey, revert); }
        return false;
      }
    }

    await this.logStatusChange(reqId, anterior.status, anterior.status, user.id, user.name, comentario);
    if (anterior.solicitante_id !== user.id) {
      this.createNotification(
        anterior.solicitante_id,
        `Chamado alterado: #${anterior.number}`,
        `${user.name} alterou o seu chamado. ${comentario}`,
        'info',
        anterior.id,
        anterior.number,
      );
    }
    this.notifyListeners();
    return true;
  }

  public async transferTicketSector(reqId: string, sectorId: string, userId: string): Promise<boolean> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx === -1) return false;

    const oldSector = requests[idx].target_sector_id;
    const prevUpdatedAt = requests[idx].updated_at;
    requests[idx].target_sector_id = sectorId;
    requests[idx].updated_at = new Date().toISOString();
    this.setStorageItem(this.requestsKey, requests);

    const published = await this.publishRequestRow(requests[idx]);
    if (!published) {
      const revertRequests = this.getRequests();
      const revertIdx = revertRequests.findIndex(r => r.id === reqId);
      if (revertIdx !== -1) {
        revertRequests[revertIdx].target_sector_id = oldSector;
        revertRequests[revertIdx].updated_at = prevUpdatedAt;
        this.setStorageItem(this.requestsKey, revertRequests);
      }
      return false;
    }

    const userProfile = this.getProfiles().find(u => u.id === userId);
    const sector = this.getSectors().find(s => s.id === sectorId);
    this.logActivity(userId, 'Helpdesk', 'Transferência de Setor', `Transferiu o chamado #${requests[idx].number} do setor ${oldSector} para o setor ${sector?.name}.`);

    await this.logStatusChange(reqId, requests[idx].status, requests[idx].status, userId, userProfile?.name || 'Técnico', `Chamado transferido para a fila de ${sector?.name}.`);

    this.notifyListeners();
    return true;
  }

  public async addComment(reqId: string, userId: string, text: string, type: string): Promise<void> {
    const user = this.getProfiles().find(u => u.id === userId);
    if (!user) return;
    const comments = this.getStorageItem<RequestComment[]>(this.commentsKey, []);
    const novo: RequestComment = {
      id: 'c_' + gerarUUID(),
      request_id: reqId,
      user_id: userId,
      user_name: user.name,
      user_roles: user.roles,
      content: text,
      is_internal: type === 'internal',
      created_at: new Date().toISOString()
    };
    comments.push(novo);
    this.setStorageItem(this.commentsKey, comments);

    await this.publishChildRow('core_solicitacoes_comentarios', novo);
  }

  /* Anexos ---------------------------------------------------------------- */

  /**
   * @param itemId Quando informado, devolve só os anexos daquele item de compra.
   *   Omitido, devolve todos os da solicitação (é o caso do Cadastro SAP, que
   *   não tem itens, e da galeria geral em Minhas Solicitações).
   */
  /** Todos os anexos em cache (fotos por material na Central de Compras). */
  public getAllAttachments(): RequestAttachment[] {
    return this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, []);
  }

  public getAttachments(reqId: string, itemId?: string): RequestAttachment[] {
    const list = this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, []);
    const daSolicitacao = list.filter(a => a.request_id === reqId);
    return itemId ? daSolicitacao.filter(a => a.request_item_id === itemId) : daSolicitacao;
  }

  /**
   * Anexos já enviados para o mesmo código SAP, em qualquer solicitação —
   * base para um futuro banco de imagens: ao digitar o código na Nova
   * Solicitação, sugerir a foto de uma solicitação anterior para o mesmo
   * material em vez do usuário precisar tirar/anexar de novo.
   *
   * Mais recente primeiro. Não filtra por tipo de arquivo (PDF entra junto);
   * quem consome decide se quer só imagem via `mime_type`.
   */
  public getAttachmentsByMaterialCode(materialCode: string): RequestAttachment[] {
    if (!materialCode) return [];
    const allItems = this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);
    const itemsMap = new Map(allItems.map(i => [i.id, i]));

    return this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, [])
      .filter(a => {
        if (a.material_code === materialCode) return true;
        if (a.request_item_id && itemsMap.get(a.request_item_id)?.sap_code === materialCode) return true;
        return false;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  /**
   * Indica se o anexo foi vinculado originalmente a um item marcado como generico.
   */
  public isAttachmentFromGenericItem(attachment: RequestAttachment): boolean {
    if (attachment.name === 'Uso Genérico' || attachment.name.startsWith('Uso Genérico')) {
      return true;
    }
    if (attachment.request_item_id) {
      const allItems = this.getStorageItem<RequestItem[]>(this.requestItemsKey, []);
      const item = allItems.find(i => i.id === attachment.request_item_id);
      if (item?.is_generic) return true;
    }
    return false;
  }

  /**
   * Sobe os anexos já comprimidos para o Storage e grava a metadata.
   *
   * Uma falha isolada não aborta as demais: neste ponto a solicitação já foi
   * criada, e perder um anexo não pode desfazê-la. Os nomes que falharam voltam
   * para a UI avisar o usuário.
   */
  public async uploadAttachments(
    reqId: string,
    entries: { prepared: PreparedAttachment; requestItemId?: string }[]
  ): Promise<{ uploaded: number; failed: string[] }> {
    const failed: string[] = [];
    let uploaded = 0;

    if (entries.length === 0) return { uploaded, failed };
    if (!supabase) {
      return { uploaded, failed: entries.map(e => e.prepared.name) };
    }

    // `request_attachments.request_id` tem FK para `requests`: sem a
    // solicitação publicada, o insert da metadata falha depois que os bytes já
    // foram para o Storage, deixando arquivo órfão. Publicar antes cobre também
    // o anexo tardio em solicitação antiga, criada quando nada subia.
    const parente = this.getRequests().find(r => r.id === reqId);
    if (!parente || !(await this.publishRequest(parente))) {
      console.error(`Anexos não enviados: a solicitação ${reqId} não pôde ser publicada no Supabase.`);
      return { uploaded, failed: entries.map(e => e.prepared.name) };
    }

    const user = this.getCurrentUser();
    const list = this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, []);
    // Base para o material_code do anexo: os itens já foram gravados neste
    // ponto (uploadAttachments roda depois de submitRequest/saveRequestEdit).
    const itensDaSolicitacao = this.getRequestItems(reqId);

    for (const { prepared, requestItemId } of entries) {
      try {
        const itemVinculado = itensDaSolicitacao.find(i => i.id === requestItemId);
        const materialCode = itemVinculado?.sap_code || undefined;
        const ehGenerico = Boolean(itemVinculado?.is_generic) || prepared.name === 'Uso Genérico';

        // Prefixo por solicitação para que uma futura policy de Storage por dono
        // possa ser escrita sem precisar mover arquivo.
        const extOriginal = prepared.name.includes('.')
          ? prepared.name.split('.').pop()
          : (prepared.mimeType === 'application/pdf' ? 'pdf' : 'jpg');
        const ext = extOriginal || 'bin';
        const path = `${reqId}/${requestItemId || '_geral'}/${gerarUUID()}.${ext}`;

        const { error: upErr } = await supabase.storage
          .from(ATTACHMENTS_BUCKET)
          .upload(path, prepared.blob, { contentType: prepared.mimeType, upsert: false });
        if (upErr) throw upErr;

        const row: RequestAttachment = {
          id: 'att_' + gerarUUID(),
          request_id: reqId,
          request_item_id: requestItemId,
          material_code: materialCode,
          name: ehGenerico ? 'Uso Genérico' : prepared.name,
          url: path,
          storage_path: path,
          mime_type: prepared.mimeType,
          size: prepared.sizeCompressed,
          size_original: prepared.sizeOriginal,
          uploaded_by: user?.id,
          created_at: new Date().toISOString()
        };

        const { error: dbErr } = await supabase.from('core_solicitacoes_anexos').insert(row);
        if (dbErr) throw dbErr;

        list.push(row);
        uploaded++;
      } catch (err) {
        console.error(`Falha ao enviar o anexo "${prepared.name}".`, err);
        failed.push(prepared.name);
      }
    }

    this.setStorageItem(this.attachmentsKey, list);
    this.notifyListeners();
    return { uploaded, failed };
  }

  /**
   * Vincula à solicitação um anexo que já existe no Storage (foto do banco de
   * imagens, achada por `getAttachmentsByMaterialCode`) — sem reenviar bytes.
   * Cria uma linha nova em `request_attachments` apontando para o mesmo
   * `storage_path` do anexo de origem, então o mesmo arquivo passa a ser
   * referenciado por mais de uma solicitação/item.
   *
   * `deleteAttachment` sabe checar essa duplicidade antes de apagar o objeto
   * do Storage — ver ali.
   */
  public async linkExistingAttachments(
    reqId: string,
    entries: { attachment: RequestAttachment; requestItemId?: string }[]
  ): Promise<{ linked: number; failed: string[] }> {
    const failed: string[] = [];
    let linked = 0;

    if (entries.length === 0) return { linked, failed };
    if (!supabase) return { linked, failed: entries.map(e => e.attachment.name) };

    const parente = this.getRequests().find(r => r.id === reqId);
    if (!parente || !(await this.publishRequest(parente))) {
      console.error(`Anexos não vinculados: a solicitação ${reqId} não pôde ser publicada no Supabase.`);
      return { linked, failed: entries.map(e => e.attachment.name) };
    }

    const user = this.getCurrentUser();
    const list = this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, []);
    const itensDaSolicitacao = this.getRequestItems(reqId);

    for (const { attachment: origem, requestItemId } of entries) {
      try {
        const itemVinculado = itensDaSolicitacao.find(i => i.id === requestItemId);
        const ehGenerico = Boolean(itemVinculado?.is_generic) || origem.name === 'Uso Genérico' || this.isAttachmentFromGenericItem(origem);

        const row: RequestAttachment = {
          id: 'att_' + gerarUUID(),
          request_id: reqId,
          request_item_id: requestItemId,
          material_code: origem.material_code,
          name: ehGenerico ? 'Uso Genérico' : origem.name,
          url: origem.url,
          storage_path: origem.storage_path || origem.url,
          mime_type: origem.mime_type,
          size: origem.size,
          size_original: origem.size_original,
          uploaded_by: user?.id,
          created_at: new Date().toISOString()
        };

        const { error: dbErr } = await supabase.from('core_solicitacoes_anexos').insert(row);
        if (dbErr) throw dbErr;

        list.push(row);
        linked++;
      } catch (err) {
        console.error(`Falha ao vincular o anexo "${origem.name}".`, err);
        failed.push(origem.name);
      }
    }

    this.setStorageItem(this.attachmentsKey, list);
    this.notifyListeners();
    return { linked, failed };
  }

  /**
   * Exclui um anexo — arquivo no Storage e registro.
   *
   * Definitiva: não há soft delete nem lixeira. Só o autor da solicitação pode
   * excluir; a policy do bucket é permissiva para autenticado, como as demais
   * do projeto, então este é o gate que vale.
   *
   * Se o objeto já não estiver no Storage, o registro é apagado assim mesmo: o
   * que não pode sobreviver é a linha sem o arquivo, que viraria miniatura
   * quebrada para sempre.
   *
   * @returns Erro em texto quando recusada; null em caso de sucesso.
   */
  public async deleteAttachment(anexoId: string): Promise<string | null> {
    const user = this.getCurrentUser();
    if (!user) return 'Não autenticado.';
    if (!supabase) return 'Sem conexão com o servidor.';

    const lista = this.getStorageItem<RequestAttachment[]>(this.attachmentsKey, []);
    const anexo = lista.find(a => a.id === anexoId);
    if (!anexo) return 'Anexo não encontrado.';

    const solicitacao = this.getRequests().find(r => r.id === anexo.request_id);
    if (!solicitacao) return 'Solicitação não encontrada.';
    if (solicitacao.solicitante_id !== user.id) {
      return 'Apenas quem abriu a solicitação pode excluir seus anexos.';
    }

    const caminho = anexo.storage_path || anexo.url;
    // `linkExistingAttachments` faz mais de uma linha apontar para o mesmo
    // arquivo (foto reaproveitada do banco de imagens em outro item/solicitação).
    // Apagar o objeto do Storage aqui quebraria a miniatura de quem mais o usa.
    const compartilhadoComOutraLinha = lista.some(a => a.id !== anexoId && (a.storage_path || a.url) === caminho);

    try {
      if (!compartilhadoComOutraLinha) {
        // Falha aqui não interrompe: o registro precisa sair de qualquer forma,
        // senão a tela continuaria mostrando um anexo que o usuário mandou apagar.
        const { error: storageErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove([caminho]);
        if (storageErr) console.error(`Falha ao remover o arquivo "${caminho}" do Storage.`, storageErr);
      }

      const { error: dbErr } = await supabase.from('core_solicitacoes_anexos').delete().eq('id', anexoId);
      if (dbErr) throw dbErr;
    } catch (err) {
      console.error('Falha ao excluir o anexo.', err);
      return 'Não foi possível excluir o anexo. Tente novamente.';
    }

    this.signedUrlCache.delete(caminho);
    this.setStorageItem(this.attachmentsKey, lista.filter(a => a.id !== anexoId));
    this.logActivity(user.id, 'Solicitações', 'Excluir Anexo', `Excluiu o anexo "${anexo.name}" da solicitação #${solicitacao.number}.`);
    this.notifyListeners();
    return null;
  }

  /**
   * URL assinada para exibir um anexo do bucket privado.
   *
   * Cacheada em memória por caminho: a galeria re-renderiza a cada tecla digitada
   * na tela, e assinar de novo a cada render seria uma request por miniatura. O
   * TTL do cache é metade do da assinatura, para nunca entregar uma URL que
   * expire enquanto está na tela.
   */
  public async getAttachmentUrl(path: string): Promise<string | null> {
    if (!supabase || !path) return null;

    const cached = this.signedUrlCache.get(path);
    if (cached && cached.expiresAt > Date.now()) return cached.url;

    const { data, error } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SEGUNDOS);

    if (error || !data?.signedUrl) {
      console.error('Falha ao gerar URL do anexo.', error);
      return null;
    }

    this.signedUrlCache.set(path, {
      url: data.signedUrl,
      expiresAt: Date.now() + (SIGNED_URL_TTL_SEGUNDOS / 2) * 1000
    });
    return data.signedUrl;
  }

  /**
   * Envia um reporte de bug/sugestão. Sobe o print (quando houver) primeiro;
   * só insere a linha da tabela depois — sem FK entre os dois, essa ordem
   * evita uma linha "órfã" apontando para um arquivo que falhou ao subir.
   */
  public async submitFeedbackReport(input: {
    type: 'bug' | 'sugestao';
    description: string;
    pagePath: string;
    screenshotBlob?: Blob | null;
    consoleLogs: FeedbackLogEntry[];
    errorStack?: string;
  }): Promise<boolean> {
    if (!supabase) return false;
    const user = this.getCurrentUser();
    if (!user) return false;

    const id = gerarUUID();
    let screenshotPath: string | null = null;

    if (input.screenshotBlob) {
      const path = `${id}/screenshot.webp`;
      const { error: upErr } = await supabase.storage
        .from(FEEDBACK_BUCKET)
        .upload(path, input.screenshotBlob, { contentType: input.screenshotBlob.type || 'image/webp', upsert: false });
      if (upErr) {
        console.error('Falha ao enviar o print do reporte.', upErr);
      } else {
        screenshotPath = path;
      }
    }

    const row: FeedbackReport = {
      id,
      type: input.type,
      status: 'novo',
      description: input.description,
      page_path: input.pagePath,
      user_id: user.id,
      user_name: user.name,
      user_email: user.email,
      screenshot_path: screenshotPath,
      console_logs: input.consoleLogs,
      error_stack: input.errorStack || null,
      user_agent: navigator.userAgent,
      admin_notes: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error: dbErr } = await supabase.from('ops_feedback').insert(row);
    if (dbErr) {
      console.error('Falha ao registrar o reporte.', dbErr);
      return false;
    }

    // Notifica todos os administradores ativos sobre o novo reporte
    try {
      let adminIds = this.getProfiles()
        .filter(p => p.roles.includes('admin') && p.status === 'ativo')
        .map(p => p.id);

      if (adminIds.length === 0 && supabase) {
        const { data: dbAdmins } = await supabase
          .from('core_perfis')
          .select('id')
          .contains('roles', ['admin'])
          .eq('status', 'ativo');
        if (dbAdmins && dbAdmins.length > 0) {
          adminIds = dbAdmins.map(a => a.id);
        }
      }

      if (adminIds.length > 0) {
        const typeLabel = input.type === 'bug' ? 'Bug Reportado' : 'Nova Sugestão';
        const title = `Novo Reporte: ${typeLabel}`;
        const preview = input.description.length > 90 ? input.description.slice(0, 90) + '…' : input.description;
        const desc = `${user.name} (${input.pagePath}): ${preview}`;
        const contextKey = `feedback:${id}`;
        const notifType = input.type === 'bug' ? 'alert' : 'info';

        await this.insertNotifications(adminIds, title, desc, notifType, contextKey);

        if (adminIds.includes(user.id)) {
          const notifications = this.getStorageItem<Notification[]>(this.notificationsKey, []);
          const localNotif: Notification = {
            id: 'n_' + Math.random().toString(36).substr(2, 9),
            user_id: user.id,
            title,
            description: desc,
            type: notifType,
            is_read: false,
            context_key: contextKey,
            created_at: new Date().toISOString(),
          };
          notifications.unshift(localNotif);
          this.setStorageItem(this.notificationsKey, notifications.slice(0, 100));
          this.notifyListeners();
        }
      }
    } catch (notifErr) {
      console.error('Falha ao gerar notificações de reporte para admins:', notifErr);
    }

    return true;
  }

  /** Busca sob demanda para o painel admin — não entra no ciclo de sync geral (baixo volume, só admin lê). */
  public async getFeedbackReports(): Promise<FeedbackReport[]> {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('ops_feedback')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Falha ao carregar reportes.', error);
      return [];
    }
    return (data || []) as FeedbackReport[];
  }

  public async updateFeedbackReport(id: string, patch: { status?: FeedbackReport['status']; admin_notes?: string }): Promise<boolean> {
    if (!supabase) return false;
    const { error } = await supabase
      .from('ops_feedback')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) {
      console.error('Falha ao atualizar o reporte.', error);
      return false;
    }
    return true;
  }

  /** URL assinada do print de um reporte — mesmo cache em memória e TTL dos anexos de solicitação. */
  public async getFeedbackScreenshotUrl(path: string): Promise<string | null> {
    if (!supabase || !path) return null;

    const cached = this.signedUrlCache.get(path);
    if (cached && cached.expiresAt > Date.now()) return cached.url;

    const { data, error } = await supabase.storage
      .from(FEEDBACK_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SEGUNDOS);

    if (error || !data?.signedUrl) {
      console.error('Falha ao gerar URL do print.', error);
      return null;
    }

    this.signedUrlCache.set(path, {
      url: data.signedUrl,
      expiresAt: Date.now() + (SIGNED_URL_TTL_SEGUNDOS / 2) * 1000
    });
    return data.signedUrl;
  }

  // Profile Management methods
  public async updateProfileFields(userId: string, name: string, cargo: string, sector_id?: string): Promise<Profile | null> {
    const users = this.getProfiles();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return null;

    const prevName = users[idx].name;
    const prevCargo = users[idx].cargo;
    const prevSectorId = users[idx].sector_id;

    const upperName = (name || '').trim().toUpperCase();
    const cleanCargo = (cargo || '').trim();

    const normalizedSectorId = sector_id !== undefined
      ? (sector_id && String(sector_id).trim() !== '' ? String(sector_id).trim() : null)
      : undefined;

    users[idx].name = upperName;
    users[idx].cargo = cleanCargo;
    if (normalizedSectorId !== undefined) {
      users[idx].sector_id = normalizedSectorId || undefined as any;
    }
    this.setStorageItem(this.profilesKey, users);

    // Also update in session if it's the current user
    const currentUser = this.getCurrentUser();
    if (currentUser && currentUser.id === userId) {
      currentUser.name = upperName;
      currentUser.cargo = cleanCargo;
      if (normalizedSectorId !== undefined) {
        currentUser.sector_id = normalizedSectorId || undefined as any;
      }
      this.setStorageItem(this.currentUserKey, currentUser);
    }

    if (supabase) {
      const client = supabase;
      const payload: Record<string, any> = { name: upperName, cargo: cleanCargo };
      if (normalizedSectorId !== undefined) {
        payload.sector_id = normalizedSectorId;
      }
      const { error } = await client.from('core_perfis')
        .update(payload)
        .eq('id', userId);

      if (error) {
        console.error('Erro ao sincronizar dados do perfil no Supabase:', error.message, error.details || '', error);
        // Reverte cache local e sessão: sem isso o usuário veria o novo nome/cargo
        // aplicado enquanto o Supabase mantém o valor antigo.
        const revertUsers = this.getProfiles();
        const revertIdx = revertUsers.findIndex(u => u.id === userId);
        if (revertIdx !== -1) {
          revertUsers[revertIdx].name = prevName;
          revertUsers[revertIdx].cargo = prevCargo;
          revertUsers[revertIdx].sector_id = prevSectorId;
          this.setStorageItem(this.profilesKey, revertUsers);
        }
        if (currentUser && currentUser.id === userId) {
          currentUser.name = prevName;
          currentUser.cargo = prevCargo;
          currentUser.sector_id = prevSectorId;
          this.setStorageItem(this.currentUserKey, currentUser);
        }
        return null;
      }
    }

    this.logActivity(userId, 'Perfil', 'Atualização', `Nome atualizado para "${name}" e cargo para "${cargo}".`);
    return users[idx];
  }

  /**
   * Grava a nova senha no Supabase Auth. Senha igual à atual (ex.: manter a
   * provisória do reset) conta como feita — ver lib/trocaSenha.ts.
   */
  public async changePassword(newPass: string): Promise<ResultadoTrocaSenha> {
    if (!supabase) return { ok: false, erro: 'Servidor indisponível.' };
    try {
      const { error } = await supabase.auth.updateUser({ password: newPass });
      if (error) console.error('Erro ao atualizar senha no Supabase Auth:', error);
      const resultado = interpretarErroTrocaSenha(error);
      if (!resultado.ok) return resultado;
      const user = this.getCurrentUser();
      if (user) {
        this.logActivity(
          user.id, 'Perfil', 'Alterar Senha',
          resultado.mantida ? 'Senha mantida (igual à atual).' : 'Senha de usuário alterada com sucesso.',
        );

        // Se havia um reset forçado pelo admin pendente, a exigência é cumprida
        // agora que o usuário definiu a própria senha — limpa a flag no cache,
        // na sessão e no Supabase para o popup não reaparecer.
        if (user.must_change_password) {
          user.must_change_password = false;
          this.setStorageItem(this.currentUserKey, user);

          const profiles = this.getProfiles();
          const idx = profiles.findIndex(p => p.id === user.id);
          if (idx !== -1) {
            profiles[idx].must_change_password = false;
            this.setStorageItem(this.profilesKey, profiles);
          }

          const { error: clearError } = await supabase.from('core_perfis')
            .update({ must_change_password: false })
            .eq('id', user.id);
          if (clearError) {
            console.error('Erro ao limpar must_change_password no Supabase:', clearError);
          }
        }
      }
      return resultado;
    } catch (err) {
      console.error('Falha de comunicação ao alterar senha:', err);
      return erroTrocaSenhaSemResposta();
    }
  }

  public getNotificationPreferences(userId: string): 'in-app' | 'both' {
    const prefs = this.getStorageItem<Record<string, 'in-app' | 'both'>>('sisten_notification_prefs', {});
    return prefs[userId] || 'in-app';
  }

  public setNotificationPreferences(userId: string, pref: 'in-app' | 'both'): void {
    const prefs = this.getStorageItem<Record<string, 'in-app' | 'both'>>('sisten_notification_prefs', {});
    prefs[userId] = pref;
    this.setStorageItem('sisten_notification_prefs', prefs);
    this.logActivity(userId, 'Perfil', 'Notificações', `Preferências de notificação definidas para "${pref}".`);
  }

  public async evaluateTicket(reqId: string, rating: number, comment?: string): Promise<boolean> {
    const requests = this.getRequests();
    const idx = requests.findIndex(r => r.id === reqId);
    if (idx !== -1) {
      requests[idx].rating = rating;
      if (comment) {
        requests[idx].rating_comment = comment;
      }
      if (requests[idx].status === 'resolvido') {
        requests[idx].status = 'fechado';
      }
      requests[idx].updated_at = new Date().toISOString();
      this.setStorageItem(this.requestsKey, requests);
      
      const user = this.getCurrentUser();
      this.logActivity(user?.id || 'sistema', 'Helpdesk', 'Avaliar Chamado', `Chamado #${requests[idx].number} avaliado com ${rating} estrelas.`);
      
      // Also write as system comment
      await this.addRequestComment(reqId, `Chamado avaliado pelo solicitante: ${rating} / 5 estrelas.${comment ? ` Detalhes: "${comment}"` : ''}`, false);
      await this.publishRequestRow(requests[idx]);
      this.notifyListeners();
      return true;
    }
    return false;
  }
}

export const localDb = new LocalDatabase();
