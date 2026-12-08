/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// 1. Roles and Permissions
export type Role =
  | 'admin'
  | 'visualizador'
  | 'solicitante'
  // Opera a fila coletiva: vê e responde todas as solicitações abertas, não só
  // as próprias — é o que o separa de `solicitante`.
  | 'requisitante'
  | 'gestor'
  | 'comprador'
  | 'coordenador_suprimentos'
  | 'atendente'
  | 'pendente';

export type UserStatus = 'pendente' | 'ativo' | 'inativo';

export interface Sector {
  id: string;
  name: string;
  is_support: boolean;
  helpdesk_enabled: boolean;
  /**
   * Código de quatro letras da área no SAP (`ALMO`, `MANU`…), usado para
   * cruzar com `vw_demandas.area_solicitante` e dizer "sua área já pediu
   * este item". Nulo nos setores cuja correspondência não foi confirmada, e
   * em 31% das RMs a própria área vem vazia — por isso o sinal só aparece
   * quando há dado, e nunca como "0x".
   */
  sap_area_code?: string;
}

export interface Profile {
  id: string;
  email: string;
  name: string;
  cargo: string;
  sector_id: string;
  roles: Role[];
  status: UserStatus;
  created_at: string;
  // Número do grupo de compras SAP (ex.: 314, 358) atribuído ao usuário pelo
  // admin, usado para identificar de qual grupo ele é o comprador responsável.
  grupo_compras?: string | null;
  // Override de acesso a páginas/feature flags por usuário, definido pelo
  // admin em "Módulos de acesso". Só chaves desviadas do padrão do perfil
  // aparecem aqui — chave ausente = segue o defaultRoles da página.
  page_access?: Record<string, boolean>;
  // Setores solicitantes (Sector.id) que este usuário pode aprovar
  // solicitações de compra, definido pelo admin na coluna "Aprovador" de
  // Gestão de Usuários. É a única regra que decide quem vê/aprova cada
  // solicitação em Approvals — admin e coordenador_suprimentos continuam
  // aprovando tudo independente desta lista.
  aprovador_setores?: string[];
  // Pedidos de avaliação de fornecedor (Ava. Fornecedor › Indicar avaliador)
  // ainda sem resposta. Mantido por trigger no banco; > 0 abre Pendências.
  sup_aval_indicacoes_pendentes?: number;
  // Marca se este usuário deve ser notificado de novas solicitações de
  // Cadastro SAP, definido no mesmo modal de "Aprovador". Aditivo: soma com
  // a notificação automática por role (coordenador_suprimentos/comprador),
  // não a substitui.
  aprovador_cadastro_sap?: boolean;
  // Setores (Sector.id) cujos quadros do módulo Demandas este usuário enxerga
  // além do próprio setor, definidos pelo admin no modal de Governança. Só
  // amplia a visão de um gestor — admin vê todos os quadros de qualquer jeito.
  demandas_setores?: string[];
  // Dicionário de tours guiados já vistos pelo usuário (ex.: { 'nova-solicitacao': true }),
  // persistido no Supabase para não reabrir o tour quando o cache do navegador for limpo.
  tours_seen?: Record<string, boolean>;
  // Quando true, o usuário é forçado a definir uma nova senha pessoal no próximo
  // login (popup bloqueante). Ativado pelo admin ao usar "Resetar senha" em
  // Gestão de Usuários; limpado automaticamente assim que o usuário grava a
  // nova senha.
  must_change_password?: boolean;
  // Acesso criado pelo admin para quem não tem e-mail: o login é o
  // identificador `nome.sobrenome` e o endereço guardado no Auth é interno
  // (`@sisten.local`). Recuperação de senha por e-mail não se aplica — a
  // redefinição passa pelo administrador.
  login_sem_email?: boolean;
  // Preferências customizadas de notificação (JSON serializado contendo categorias ativas)
  notification_preferences?: string | null;
}

export interface UserNotificationPreferences {
  channel: 'in-app' | 'both';
  chamados_novos: boolean;
  chamados_atualizacoes: boolean;
  chamados_status: boolean;
  compras_solicitacoes: boolean;
  compras_aprovacoes: boolean;
  compras_rastreio: boolean;
  compras_cadastros_sap: boolean;
  compras_abrir_rm: boolean;
  ssma_mencoes_rid: boolean;
  ssma_demandas_area: boolean;
  ssma_conclusao_rid: boolean;
  demandas_atribuicao: boolean;
  demandas_prazos: boolean;
  portaria_alertas: boolean;
  formularios_campo: boolean;
  alertas_criticos: boolean;
}

export interface ActivityLog {
  id: string;
  user_id: string;
  user_name: string;
  email: string;
  module: string;
  action: string;
  details: string;
  created_at: string;
}

export interface UserBuyerGroup {
  id: string;
  user_id: string;
  group_code: string; // E.g., 314, 358, 447, 575, 588, 602, 610
  is_primary: boolean;
}

export interface Material {
  id: string;
  material_code: string; // 8 digits
  description: string;
  technical_text?: string;
  category: string;
  company: 'TEN2' | 'AG' | 'AMBAS';
  unit: string; // UN, KG, M, L, M2, etc.
  centro?: string;
  eliminacao?: string;
  elim_nivel_centro?: string;
  status_geral?: string;
  status_centro?: string;
  status_sap?: 'Ativo' | 'Obsoleto';
  modificado_por?: string;
  tipo_material?: string;
  tipo_material_desc?: string;
  codigo_controle?: string;
  categoria_item?: string;
  indicador_s?: string;
  grupo_mercadoria_codigo?: string;
  grupo_mercadoria_desc?: string;
  denominacao?: string;
  material_basico?: string;
  classe_fiscal?: string;
  unidade_medida_alt?: string;
  classe_avaliacao?: string;
  numero_pf?: string;
  idioma?: string;
  pais?: string;
  criado_em?: string;
  ultima_modificacao?: string;
  is_active: boolean;
  created_at: string;
  imported_at?: string;
}

export interface MaterialCategory {
  id: string;
  name: string;
  keywords: string[];
}

// 3. Request Engine
export type RequestType = 'compra' | 'cadastro_sap' | 'chamado';

export type RequestStatus =
  | 'rascunho'
  | 'pendente'
  | 'aprovada'
  | 'rejeitada'
  | 'em_revisao'
  | 'aberto'
  | 'em_atendimento'
  | 'aguardando_solicitante'
  | 'resolvido'
  | 'fechado'
  | 'reaberto'
  | 'cancelada'
  // Andamento pós-aprovação de compra, atualizado automaticamente a partir
  // dos dados do SAP (ME5A/ME2L/ZL0132) — ver `lib/statusAutomaticoCompra.ts`.
  | 'em_cotacao'
  | 'pedido_emitido'
  | 'concluida';

export interface RequestItem {
  id: string;
  request_id: string;
  description: string;
  sap_code?: string; // Optional, can trigger autocomplete
  has_no_sap_code: boolean;
  is_generic?: boolean;
  /** Serviço já executado, aberto só para regularizar (exige documento anexado). */
  regularizacao_servico?: boolean;
  sugere_estoque_minimo?: boolean;
  /** Compra direta: setor (cadastro de setores do RH, o da ASE) que recebe o material. */
  setor_destinatario?: string | null;
  observation?: string;
  reference_link?: string;
  quantity: number;
  unit: string;
  brand?: string;
  is_similar_allowed?: boolean;
  suggested_supplier?: string;
  estimated_value: number;
}

export interface RequestAttachment {
  id: string;
  request_id: string;
  // Preenchido nos anexos de item de compra; nulo no Cadastro SAP, que não tem
  // itens. Ver documentos/superpowers/specs/2026-07-28-anexos-imagens-design.md
  request_item_id?: string;
  // Código SAP do item vinculado (RequestItem.sap_code), copiado no upload.
  // Direto aqui — sem depender de join com request_items — para permitir
  // consultar "anexos já enviados para este material" de forma barata,
  // como base de um futuro banco de imagens por material_code.
  material_code?: string;
  name: string;
  url: string; // caminho no bucket (mesmo valor de storage_path)
  storage_path?: string;
  mime_type?: string;
  size: number; // tamanho após a compressão — é o que trafega
  size_original?: number; // tamanho do arquivo escolhido, para exibir a economia
  uploaded_by?: string;
  created_at: string;
}

export interface RequestComment {
  id: string;
  request_id: string;
  user_id: string;
  user_name: string;
  user_roles: Role[];
  content: string;
  is_internal: boolean; // Only visible to coordinators/buyers/atendentes
  created_at: string;
}

export interface RequestStatusHistory {
  id: string;
  request_id: string;
  from_status: RequestStatus;
  to_status: RequestStatus;
  user_id: string;
  user_name: string;
  comment?: string;
  created_at: string;
}

export interface Request {
  id: string;
  number: string; // 7 digits, first digit is criticality scale
  type: RequestType;
  status: RequestStatus;
  criticality: number; // 1-5
  solicitante_id: string;
  solicitante_name: string;
  solicitante_sector_id: string;
  created_at: string;
  updated_at: string;
  data_necessidade?: string; // S2
  comprador_id?: string; // S1
  tipo_compra?: 'Estoque' | 'Direta' | 'Serviço'; // S1
  justificativa?: string;
  local?: string; // Specific to Helpdesk
  category_id?: string; // Specific to Helpdesk
  target_sector_id?: string; // Helpdesk sector target or sap registration target
  registration_type?: 'Item' | 'Fornecedor'; // Item vs Fornecedor
  // Cadastro SAP (Item): fabricante do material. Cadastro SAP (Fornecedor):
  // CNPJ ou site corporativo — o form reaproveita o mesmo campo pros dois.
  brand?: string;
  // Cadastro SAP (Item): fornecedor de referência sugerido. (Fornecedor):
  // representante/contato em texto livre, quando não há campos estruturados.
  suggested_supplier?: string;
  linked_rm_number?: string; // 10-digit RM reference from SAP
  rating?: number; // 1-5 for resolved tickets
  rating_comment?: string;
  atendente_id?: string; // helpdesk/sap cadastro assigned agent
  atendente_name?: string;
  first_response_at?: string;
  resolved_at?: string;
  paused_minutes?: number;
  last_paused_at?: string;
  representante_nome?: string;
  representante_cargo?: string;
  representante_telefone?: string;
  representante_email?: string;
  // Específicos do chamado com destino Jurídico (ver lib/juridico.ts). Nulos
  // em todo o resto — não vale a pena uma tabela própria para 2 campos de um
  // único destino de chamado.
  contrato_tipo?: string;
  fornecedor_terceiro?: string;
  // Prazo de conclusão definido manualmente no quadro Kanban (Contratos >
  // Demandas). Genérico em `requests`, nulo em todo o resto.
  prazo_conclusao?: string | null;
  // Título curto e editável, mostrado no card do Kanban. Opcional na criação;
  // sem ele o card cai para `category_id` como rótulo.
  titulo?: string | null;
  // Específicos de Cadastro SAP (Fornecedor e conclusão):
  fornecedor_operacao?: 'novo' | 'atualizacao';
  codigo_fornecedor_sap?: string;
  codigo_sap_gerado?: string;
  // Cadastro SAP: nº do chamado aberto pelo atendente em plataforma externa
  // (Astrein, service desk da controladoria...). Texto livre, opcional —
  // registra "onde acompanhar lá fora" sem garimpar a conversa.
  ticket_externo?: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  description: string;
  type: 'info' | 'success' | 'alert' | 'critical';
  is_read: boolean;
  request_id?: string;
  request_number?: string;
  created_at: string;
  // Identificador de contexto genérico (sem FK), para notificações de
  // domínios que não são "requests" — ex.: "rastreio:<ri>" para mensagens
  // do Rastreio Compras. request_id não serve: tem FK para requests(id).
  context_key?: string | null;
}

// Mensagem de conversa de um item de compra (pagina Rastreio Compras).
// Thread identificada por `ri` (requisicao + item).
export interface RastreioMensagem {
  id: string;
  ri: string;
  rm?: string;
  autor_id: string;
  autor_nome: string;
  autor_role?: string;
  mensagem: string;
  created_at: string;
}

// Pedido de priorizacao de um item de compra, na mesma escala de
// criticidade (1-5) usada em Nova Solicitacao. Mantém histórico — o nível
// atual de um item é o registro mais recente por `ri`.
export interface RastreioPrioridade {
  id: string;
  ri: string;
  rm?: string;
  nivel: number; // 1-5
  solicitante_id: string;
  solicitante_nome: string;
  created_at: string;
}

// Chegada física no almoxarifado de um item com PO emitida mas ainda sem
// MIGO lançado no SAP. Ver db/sql/tables/almoxarifado_chegadas.sql.
export interface AlmoxarifadoChegada {
  /**
   * Chave da linha: item de RM + pedido (`<ri>-<doc_compra>`). A chegada é do
   * PEDIDO — uma mesma RM/item comprada em dois POs chega em dois momentos.
   */
  ri_po: string;
  ri: string;
  /** Pedido a que esta chegada se refere. */
  doc_compra?: string | null;
  rm?: string;
  data_chegada: string; // yyyy-MM-dd
  registrado_por_id: string;
  registrado_por_nome: string;
  created_at: string;
  updated_at: string;
}

export type ItemStatus =
  | 'Aguardando Cotação'
  | 'Cotação enviada'
  | 'Análise de Cotações'
  // Chamado de validação técnica aberto ao gestor da área (sup_validacao_tecnica).
  | 'Validação Técnica'
  | 'Aguardando Aprovação PO'
  // Compra fechada fora do SAP (ex.: número da compra do Mercado Livre gravado).
  | 'Comprado'
  // Compra do ML com a loja já cadastrada como fornecedor no SAP: falta o PO.
  | 'Aguardando PO'
  | 'Pedido Enviado'
  | 'Aguardando Coleta'
  | 'Em rota de entrega'
  | 'Entregue'
  | 'Inativo'
  | 'Aguardando Solicitante';

// 4. SAP Panel (ME5A and ZL0132 Integration)
export interface SAPRequisicao {
  ri: string; // requisicao_de_compra + item_reqc — NÃO é único: um item pode ter vários POs
  /**
   * Chave única da linha: `<ri>-<documento_compra>` (ou `<ri>-SEM-PO`).
   * Um item de RM pode ter sido comprado em mais de um pedido — quantidade
   * dividida entre fornecedores, saldo, reemissão — e cada pedido é uma linha
   * própria nas telas. Use SEMPRE `ri_po` como identidade de linha (React key,
   * seleção, chegada, diligenciamento); `ri` continua identificando o ITEM DA
   * RM, que é a quem pertencem observação, status e promessa de entrega.
   */
  ri_po: string;
  requisicao_de_compra: string; // 10 digits
  item_reqc: string; // 5 digits
  material_code: string;
  texto_breve: string;
  qtd_requisicao: number;
  unidade_medida: string;
  grupo_comprador: string; // 314, 358, 447, 575, 588, 602, 610...
  /**
   * Grupo de mercadoria do SAP (prefixos B/E/M/S, ex.: `M08018002`). Vem da
   * view e chega ao registro pelo spread de `normalizeRequisicaoRow`; a
   * descrição legível sai de `cadastro_grupo_mercadoria`.
   */
  grupo_de_mercadorias?: string;
  data_solicitacao: string;
  data_remessa: string;
  requisitante_name: string;
  area_solicitante?: string;
  tipo_documento: string; // ZR01, ZR02, ZR03...
  /**
   * Categoria do item no SAP. `D` = item de contrato: o fornecimento já está
   * amarrado a um contrato guarda-chuva, então não é uma compra a cotar nem
   * uma RM esperando pedido — a Central de Compras trata como já atendida.
   */
  categoria_do_item?: string | null;
  codigo_de_eliminacao: boolean;
  /** Coluna "Concluída" da ME5A: `X` = RM encerrada no SAP (sai da Central de Compras). */
  concluida?: string | null;
  presente_ultima_carga: boolean;
  campos_extras: Record<string, any>;

  // Buyer updated operational fields
  obs_comprador?: string;
  /** Valor de trabalho da promessa de entrega (auto = remessa do PO + lead time, ou editado). */
  data_entrega_prevista?: string;
  /**
   * Promessa de entrega confirmada pelo comprador ("Confirmar data" na Central
   * de Compras). É a única data que o Rastreio Compras exibe — a `data_entrega_prevista`
   * não confirmada fica só na Central.
   */
  data_entrega_confirmada?: string;
  obs_updated_at?: string;
  obs_updated_by?: string;
  pedido?: string;
  item_status?: ItemStatus;
  item_status_updated_at?: string;
  item_status_updated_by?: string;
}

export interface EnrichedSAPRecord extends SAPRequisicao {
  /** 'X' quando a ZL0132 marca CRF (remessa final) em todas as linhas ativas do PO — tira o item de "sem MIGO". */
  crf_po?: string | null;
  /** Pedido eliminado no SAP (ZL0132 `eflag_e = L` / ME2L `L`) e nenhum PO ativo no item. Só informativo: o item segue na Central como "Sem PO". */
  po_eliminado?: boolean | null;
  documento_compra?: string;
  item_pedido?: string;
  fornecedor_code?: string;
  fornecedor_name?: string;
  data_pedido?: string;
  criado_por_pedido?: string; // login SAP de quem lançou o PO (ex.: ISANTOS) — usado para atribuir "pedido colocado" ao comprador
  data_entrega_sap?: string;
  data_migo?: string | null;
  // Preço do pedido, presente só em itens já processados (com PO). Vem do
  // pedido casado por `ri` (view_enriched_pedidos): preco_unitario = preço
  // líquido unitário; valor_total = valor líquido da linha em BRL.
  preco_unitario?: number;
  valor_total?: number;
  /** Quantidade deste pedido (a da RM inteira fica em `qtd_requisicao`). */
  qtd_po?: number;
  /** Quanto deste pedido já foi FORNECIDO (ZL0132). Menor que `qtd_po` = entrega parcial. */
  qtd_fornecida_po?: number;
  /** Soma pedida em todos os POs do item de RM. */
  qtd_pedida_total?: number;
  /** Soma fornecida em todos os POs do item de RM — comparada à qtd da RM diz se o item chegou inteiro. */
  qtd_fornecida_total?: number;
  /** Unidade de medida do pedido. */
  unidade_po?: string;
  /** Quantos pedidos existem para o mesmo item de RM (1 no caso comum). */
  total_pos?: number;
  /** Item de contrato (`categoria_do_item = 'D'`): entra como atendido, com o
   *  selo "Contrato" no lugar do número do pedido. */
  is_contrato?: boolean;
  /** Contrato guarda-chuva que originou o PO (`EKPO-KONNR`, coluna "Contr." da
   *  ZL0132). Preenchido = call-off de contrato; vazio = compra spot. Sinal
   *  diferente de `is_contrato`, que vem da categoria do item no ME5A —
   *  ver `src/lib/contratoPedido.ts`. */
  contrato_po?: string | null;
  /** Item do contrato correspondente a `contrato_po` (vem `'0'` quando não há). */
  item_contrato_po?: string | null;
  /** Tipo do documento de compra do PO (ZP01 Compra Local, ZP06 Serviço, ...). */
  tipo_doc_po?: string | null;
  natureza: string;
  status_requisicao: 'Sem PO' | 'Processado';
  lead_time_compras_meta: number;
  dias_em_aberto: number;
  atraso_comprador: number;
  faixa_atraso: string;
  alerta: string;
  status_atualizado: string;
}


export interface SAPPedido {
  ri: string; // Matches ME5A RI
  documento_compra: string; // PO number (10 digits)
  item_pedido: string;
  fornecedor_code: string;
  fornecedor_name: string;
  data_pedido: string;
  data_entrega_sap: string;
  criado_por_pedido?: string;
  valor_brl?: number;
  preco_liquido?: number;
  por?: string; // "Por" (Preiseinheit) do SAP: base de preço. Unitário = preco_liquido / por (vazio = 1).
  eflag_e?: string;
  campos_extras: Record<string, any>;
  // Campos crus da tabela `pedidos` preservados pelo `...p` de `normalizePedidoRow`,
  // usados pela sugestão de vínculo do painel Bahia Sul (ver `lib/bahiasul.ts`).
  cnpj_fornecedor?: string | null;
  cnpj?: string | null;
  data_doc?: string | null;
  data_migo?: string | null;
  valor_liquido?: number | null;
  material?: string | null;
  txt_breve?: string | null;
  qtd_pedido?: number | null;
}

export interface SAPObsHistory {
  id: string;
  ri: string;
  obs_comprador?: string;
  data_entrega_prevista?: string;
  item_status?: ItemStatus;
  user_name: string;
  created_at: string;
}

export interface CotacaoHistoricoEntry {
  id: string;
  ri: string;
  rm: string;
  cod_forn: string;
  fornecedor_nome: string;
  user_name: string;
  created_at: string;
}

export interface SAPImportLog {
  id: string;
  type: 'ME5A' | 'ZL0132' | 'PEDIDOSFORN' | 'CONTATOS' | 'ZL0024' | 'ME3N' | 'ME3M' | 'ME2L' | 'FBL1N' | 'ZF0076' | 'ZL0136' | 'MB51' | 'FRETE' | 'CADMATERIAIS' | 'ZL0170' | 'BAHIASUL';
  user_name: string;
  filename: string;
  records_read: number;
  records_inserted: number;
  records_updated: number;
  records_unchanged: number;
  records_eliminated: number;
  columns_missing: string[];
  columns_new: string[];
  quantity_changes?: any[];
  missing_ris?: string[];
  new_ris?: {
    ri: string;
    requisicao_de_compra: string;
    item_reqc: string;
    material: string;
    texto_breve: string;
    requisitante: string;
    qtd_solicitada: number;
    grupo_comprador: string;
    is_new_rm: boolean;
  }[];
  ignored_rows?: { row: number; identifier: string; reason: string }[];
  // Contagens (colunas geradas no banco) usadas quando o sync geral traz o log
  // sem `ignored_rows`/`missing_ris` — ver localDb.syncImportLogs.
  ignored_rows_count?: number;
  missing_ris_count?: number;
  created_at: string;
}

export interface PedidoForn extends SAPPedido {
  id: string;
  material: string;
  txt_breve?: string;
  regiao_uf?: string;
  qtd_pedido?: number;
  preco_liquido_unit?: number;
  valor_liquido?: number;
  // Campos antigos para retrocompatibilidade
  cod_forn?: string;
  cnpj?: string;
  fornecedor?: string;
  preco_liquido?: number;
  created_at: string;
  updated_at?: string;
}

// Linha da view vw_historico_pedidos: já agregada por fornecedor + pedido (CRF = 'x').
export interface HistoricoPedidoView {
  material: string;
  txt_breve?: string;
  cod_forn?: string;
  cnpj?: string;
  fornecedor?: string;
  regiao_uf?: string;
  /** Grupo de mercadoria do SAP (prefixos B/E/M/S, ex.: `B0101`). */
  grp_mercads?: string;
  /** Descrição amigável do grupo de mercadoria (da tabela cadastro_grupo_mercadoria, ex.: `EPI`, `TORRES/COLUNAS`). */
  grp_mercads_desc?: string;
  /**
   * Natureza do item, derivada do padrão do código de material: os de projeto
   * usam a faixa de 18 dígitos iniciada em 100000000; os demais são consumo.
   */
  tipo_item?: 'Projeto' | 'Consumo';
  doc_compra?: string;
  reqc?: string;
  data_doc?: string;
  qtd_pedido?: number;
  /** Quantidade já entregue (SAP). Base de `pedido_parcial`. */
  qtd_fornecida?: number;
  /**
   * true quando 0 < qtd_fornecida < qtd_pedido: a entrega ainda não fechou,
   * então valor e quantidade da linha podem mudar. A view inclui esses
   * pedidos (não só os com `crf='x'`, que o SAP só marca na entrega 100%) —
   * ver docs/superpowers/specs/2026-08-08-auditoria-precos-ipca-design.md.
   */
  pedido_parcial?: boolean;
  /**
   * Valor líquido do item **em BRL**. A view soma `pedidosforn.valor_em_brl`,
   * não `valor_liquido` — este último está na moeda original do pedido e
   * somá-lo misturava real, dólar e euro na mesma conta.
   */
  valor_liquido?: number;
  /** Preço unitário em BRL (valor_liquido / qtd_pedido). */
  preco_liquido_unit?: number;
  /** Contrato guarda-chuva do pedido (EKPO-KONNR). `null` = compra spot. */
  contrato?: string | null;
  /** Tipo do documento de compra (ZP01 Compra Local, ZP06 Serviço, ...). */
  tipo_doc_compra?: string | null;
  por?: string; // base de preço do SAP; unitário = preco_liquido_unit / por (vazio = 1)
  // Enriquecidos a partir do JOIN com contatos e cidadeforn.
  telefone?: string;
  email?: string;
  classificacao?: string;
  nome_fantasia?: string;
  pais?: string;
  cidade?: string;
  localidade?: string;
  /**
   * UF do fornecedor — vem de cidadeforn.estado_uf (preenchido na importação
   * ZL0132 via coluna Rg) com COALESCE para pedidosforn.regiao_uf.
   * Para fornecedores estrangeiros, regiao_uf pode ser código numérico da
   * região do país de origem, não uma UF brasileira.
   */
  estado_uf?: string;
  rua?: string;
  codigo_postal?: string;
  data_migo?: string | null;
  /** Área solicitante da RC de origem (sap_me5a_rc.area_solicitante), texto livre do SAP. */
  area_solicitante?: string;
  /** Classificação de categoria (cadastro_grupo_mercadoria), nível 1 — ex.: CONSUMÍVEL, ESTRUTURAL, SERVIÇO. */
  classificacao_nivel1?: string;
  /** Classificação de categoria, nível 2 — ex.: "EPI - Segurança", "MRO - Manutenção". */
  classificacao_nivel2?: string;
}


// ---------------------------------------------------------------------------
// Auditoria de preços — compras de 2026 contra o histórico corrigido pelo IPCA.
// Ver docs/superpowers/specs/2026-08-08-auditoria-precos-ipca-design.md.
// ---------------------------------------------------------------------------

/**
 * Quanto se pode confiar na referência de preço de um material.
 * 'Sem referência' não é um grau ruim — é a ausência de histórico do material,
 * e responde por 45% do valor comprado em 2026.
 */
export type ConfiancaBenchmark = 'Alta' | 'Média' | 'Baixa' | 'Sem referência';

/** Posição do preço pago contra a faixa P25–P75 do histórico corrigido. */
export type VereditoCompra = 'Bom' | 'Na faixa' | 'Atenção' | 'Sem referência';

/**
 * Uma linha de `vw_auditoria_compras`: uma compra de 2026 (material +
 * fornecedor + pedido, o mesmo grão de vw_historico_pedidos) com a referência
 * histórica corrigida ao lado.
 */
export interface AuditoriaCompra {
  material: string;
  txt_breve?: string;
  cod_forn?: string;
  fornecedor?: string;
  doc_compra?: string;
  rm?: string;
  grp_mercads?: string;
  grp_mercads_desc?: string;
  tipo_item?: 'Projeto' | 'Consumo';
  data_doc?: string;
  unidade?: string;
  qtd: number;
  /** Valor da compra em BRL (soma de valor_em_brl). */
  valor: number;
  /** valor / qtd — imune à base de preço `por` do SAP, que varia entre pedidos. */
  preco_unit: number;
  /**
   * true quando a entrega do pedido ainda não fechou (0 < qtd_fornecida < qtd).
   * A view inclui essas linhas — não só as com `crf='x'` — para pedidos em
   * andamento não sumirem da auditoria; o preço já é real, só a quantidade
   * final pode mudar até a entrega concluir.
   */
  pedido_parcial?: boolean;

  // Referência do material, nula quando não houve compra anterior a 2026.
  /** Compras históricas que formaram a referência. */
  n_compras?: number | null;
  primeira_compra?: string | null;
  ultima_compra?: string | null;
  qtd_mediana?: number | null;
  /** Percentis do preço unitário histórico, já corrigidos pelo IPCA até hoje. */
  ref_p25?: number | null;
  ref_p50?: number | null;
  ref_p75?: number | null;
  /** Desvio-padrão do log do preço histórico — o detector de item genérico. */
  sd_log?: number | null;

  confianca: ConfiancaBenchmark;
  veredito: VereditoCompra;
  /** preco_unit / ref_p50 − 1. */
  delta_pct?: number | null;
  /** (preco_unit − ref_p50) × qtd. Negativo = pagou menos que a referência. */
  delta_valor?: number | null;
  /** Quantidade fora de [qtd_mediana/3, qtd_mediana×3]: ganho pode ser de escala. */
  lote_atipico?: boolean;
  /** Último mês do IPCA usado na correção (o IBGE publica com ~10 dias de atraso). */
  ipca_mes_referencia?: string;
}

/**
 * Uma compra passada de um material auditado (`vw_auditoria_historico_material`).
 * Buscada sob demanda ao expandir a linha — são 6,5 mil registros no total, que
 * não justificam sincronização permanente. É o que torna a mediana conferível.
 */
export interface AuditoriaHistoricoMaterial {
  material: string;
  doc_compra?: string;
  cod_forn?: string;
  fornecedor?: string;
  data_doc?: string;
  qtd: number;
  valor: number;
  /** Preço unitário na moeda e no valor da época. */
  preco_unit: number;
  fator_ipca: number;
  preco_corrigido: number;
}


// Uma linha da tabela `estoque` (importação ZL0024 — posição de estoque).
export interface EstoqueItem {
  id: number;
  centro?: string;
  deposito?: string;
  tipo_material?: string;
  material?: string;
  referencia_fabricante?: string;
  txt_breve_material?: string;
  quantidade?: number;
  umb?: string;
  preco_medio?: number;
  valor_total?: number;
  grp_mercad?: string;
  class_item?: string;
  grupo_mercadorias?: string;
  aplicacao?: string;
  texto_pedido_compra?: string;
  empresa?: string;
  posicao_estoque?: string;
  imported_at?: string;
}

// Uma linha da view `vw_estoque_analise`: enriquecimento por material da posição
// de estoque com o último preço efetivamente pago. Agregado no Postgres porque o
// cache local de `pedidosforn` cobre apenas 2026 e a comparação precisa de todo
// o histórico.
export interface EstoqueAnalise {
  material: string;
  ultimo_preco_unit?: number | null;
  data_ultima_compra?: string | null;
  ultimo_fornecedor?: string | null;
}

export interface ContatoFornecedor {
  id: string;
  cod_vendor?: string | null;
  fornecedor?: string;
  nome_contato?: string; // Mantido por compatibilidade; usar representante_nome quando possível
  nome_fantasia?: string;
  telefone?: string; // Telefone geral da empresa
  email?: string; // E-mail geral da empresa
  cnpj?: string | null;
  cidade?: string;
  estado_uf?: string;
  representante_nome?: string;
  representante_cargo?: string;
  representante_telefone?: string;
  representante_email?: string;
  classificacao?: string;
  status?: string | null;
  created_at: string;
  updated_at?: string;
}

/** De onde veio a sugestão de fornecedor para um material da Central de Compras. */
export type OrigemFornecedor = 'PO' | 'COTACAO' | 'CATALOGO';

export interface FornecedorMaterialRow {
  /** Origens da sugestão; ausente = só PO (linhas montadas antes da mescla). */
  origens?: OrigemFornecedor[];
  cod_forn: string;
  cnpj: string;
  fornecedor: string;
  nome_fantasia?: string;
  regiao_uf: string;
  pais?: string;
  cidade?: string;
  rua?: string;
  codigo_postal?: string;
  telefone: string;
  email: string;
  classificacao: string;
  ultima_data: string;
  preco_liquido?: number;
  data_migo?: string;
}


export interface MaterialFornecedoresGroup {
  codigo: string;
  descricao?: string;
  encontrado: boolean;
  fornecedores: FornecedorMaterialRow[];
}

/**
 * Cadastro de decodificação do grupo de mercadoria do SAP.
 *
 * Atenção: a tabela guarda a linha de cabeçalho da planilha de origem como se
 * fosse dado (`codigo = 'Grp.merc.'`). Ela não casa com nenhum código real, mas
 * qualquer lista montada a partir da tabela inteira precisa descartá-la.
 */
export interface GrupoMercadoria {
  codigo: string;
  denominacao?: string;
  /** Denominação 2 — é a exibida na Central Compras. */
  denominacao2?: string;
  classificacao_nivel1?: string;
  codigo_pai?: string;
}

// Uma linha da tabela `me3n_contratos` (importação ME3N) — um item de um
// contrato de fornecimento. Vários itens compartilham o mesmo
// `documento_compras`; vigência e fornecedor normalmente se repetem em todos.
export interface ContratoME3N {
  id: number;
  documento_compras: string;
  data_documento?: string | null;
  fornecedor?: string | null;
  centro?: string | null;
  item?: string | null;
  material?: string | null;
  texto_breve?: string | null;
  qtd_solicit_anterior?: number | null;
  unidade_preco?: string | null;
  preco_liquido?: number | null;
  valor_solicitado?: number | null;
  valor_efetivo?: number | null;
  qtd_prev_pendente?: number | null;
  valor_pendente?: number | null;
  a_fornecer_qtd?: number | null;
  a_fornecer_valor?: number | null;
  ainda_faturar_qtd?: number | null;
  ainda_faturar_valor?: number | null;
  fim_validade?: string | null;
  inicio_validade?: string | null;
  codigo_eliminacao?: string | null;
  um_pedido?: string | null;
  moeda?: string | null;
  estado_liberacao?: string | null;
  codigo_liberacao?: string | null;
  valor_liquido_pedido?: number | null;
  requisitante?: string | null;
  historico_pedido?: string | null;
  criado_por?: string | null;
  tipo?: string | null;
  imported_at?: string;
}

/** Rótulo livre — o SAP não padroniza; "Anual"/"Mensal"/"Por Demanda" são só sugestão na UI. */
export type ContratoModalidade = string;
export type ContratoStatus = 'Ativo' | 'Inativo' | 'Em Processamento';
export type ContratoTipo = 'PJ' | 'Serviço' | 'Material';

/**
 * Campos complementares de um contrato (ME3N), preenchidos manualmente por
 * quem gerencia o contrato — não vêm do SAP. Uma linha por `documento_compras`,
 * independente de quantos itens o contrato tenha. Sobrevive a reimportações do
 * ME3N porque mora numa tabela separada de `me3n_contratos`.
 */
export interface ContratoDetalhes {
  documento_compras: string;
  gestor?: string | null;
  escopo_servico?: string | null;
  po_pedido_compra?: string | null;
  codigo_fornecedor?: string | null;
  valor_parcela?: number | null;
  modalidade?: ContratoModalidade | null;
  vigencia_label?: string | null;
  status?: ContratoStatus | null;
  tipo?: ContratoTipo | string | null;
  updated_by?: string | null;
  updated_at?: string;
}

/** Documento anexado a um contrato (ME3N). Reaproveita o bucket de anexos de solicitação. */
export interface ContratoAnexo {
  id: string;
  documento_compras: string;
  name: string;
  storage_path: string;
  mime_type?: string;
  size: number;
  uploaded_by?: string;
  created_at: string;
}

/**
 * Diligenciamento de um item de pedido (RI) -- o que o comprador digita no
 * painel de Diligenciamento. Tudo que a ZL0132 ja fornece (fornecedor, valor,
 * remessa) NAO mora aqui; ver `src/lib/diligenciamento.ts`.
 */
export interface DiligenciamentoItem {
  /** Chave: item de RM + pedido (`<ri>-<doc_compra>`) -- o diligenciamento e
   *  do PEDIDO, e um item comprado em dois POs tem uma linha para cada. */
  ri_po: string;
  ri: string;
  doc_compra?: string | null;
  transportadora?: string | null;
  codigo_rastreio?: string | null;
  data_faturamento_transportadora?: string | null;
  /** Sobrepoe a previsao calculada (remessa + prazo). NULL = usa o calculo. */
  previsao_manual?: string | null;
  observacao?: string | null;
  coletado?: boolean | null;
  coletado_em?: string | null;
  coletado_por_id?: string | null;
  coletado_por_nome?: string | null;
  atualizado_por_id?: string | null;
  atualizado_por_nome?: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * Prazo de transito (dias corridos) por UF de origem + transportadora,
 * mantido pelo comprador. `uf`/`transportadora` vazios sao os niveis
 * genericos da cascata -- ver `db/sql/tables/sup_prazos_transporte.sql`.
 */
export interface PrazoTransporte {
  id: string;
  uf: string;
  transportadora: string;
  dias_corridos: number;
  created_at?: string;
  updated_at?: string;
}

/**
 * Transportadora do cadastro mestre (`sup_transportadoras`), editavel em
 * Admin > Cadastros Gerais. Alimenta a lista de escolha da coluna
 * "Transportadora" do Diligenciamento. `Coleta`/`CIF` sao modalidades de
 * retirada, mas entram na mesma lista.
 */
export interface Transportadora {
  id: string;
  nome: string;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
}

/**
 * Vinculo entre Grupo de Mercadoria (SAP) e Codigo do Comprador.
 * Tabela `sup_grupo_comprador_mercadorias`.
 */
export interface GrupoCompradorMercadoria {
  id: string;
  grupo_compras: string;
  nome_comprador: string;
  grupo_mercadoria_codigo: string;
  grupo_mercadoria_nome: string;
  classificacao_nivel1?: string | null;
  classificacao_nivel2?: string | null;
  observacao?: string | null;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
  // Campos complementares de volume e historico
  total_pedidos?: number;
  total_valor?: number;
  total_requisicoes?: number;
}

/** Comprador cadastrado na tabela `sup_compradores` */
export interface CompradorCadastro {
  grupo_compras: string;
  nome_comprador: string;
  usuario_sistema: string;
  email: string;
  ativo?: boolean;
}

/**
 * Vínculo entre Setor Solicitante e Código do Comprador Responsável.
 * Tabela `sup_setor_compradores`.
 */
export interface SetorComprador {
  id: string;
  setor_id: string;
  setor_nome: string;
  grupo_compras: string;
  nome_comprador: string;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
}

/**
 * Grupo de Mercadoria (SAP) classificado em níveis hierárquicos.
 * Tabela `cadastro_grupo_mercadoria`.
 */
export interface CadastroGrupoMercadoria {
  codigo: string;
  denominacao: string;
  denominacao2?: string | null;
  classificacao_nivel1?: string | null;
  classificacao_nivel2?: string | null;
  codigo_pai?: string | null;
}

/**
 * Rubrica orçamentária (catálogo hierárquico). Tabela `fin_rubricas`.
 */
export interface FinRubrica {
  id: string;
  codigo: string;
  nome: string;
  rubrica_pai_id: string | null;
  ordem: number;
  created_at?: string;
  updated_at?: string;
}

/** Chave do de-para: fornecedor SAP, código de serviço SAP (NFS-e) ou grupo de mercadoria. */
export type FinRubricaTipoChave = 'fornecedor' | 'servico' | 'grupo_mercadoria';

/**
 * De-para item de NF -> rubrica. Tabela `fin_rubrica_mapeamentos`.
 */
export interface FinRubricaMapeamento {
  id: string;
  rubrica_id: string;
  tipo_chave: FinRubricaTipoChave;
  chave_valor: string;
  chave_descricao?: string | null;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CidadeForn {
  id?: string;
  forn_codigo: string;
  forn_nome?: string;
  rua?: string;
  pais?: string;
  codigo_postal?: string;
  localidade?: string;
  /** UF do fornecedor (ex: 'SP', 'BA'). Populado via importacao ZL0132 (coluna Rg). */
  estado_uf?: string;
  created_at?: string;
  updated_at?: string;
}

export interface TabelaFrete {
  id?: string;
  origem: string;
  uf: string;
  destino: string;
  rotas?: string;
  kg_1_10: number;
  kg_11_20: number;
  kg_21_30: number;
  kg_31_50: number;
  kg_51_70: number;
  kg_71_100: number;
  kg_acima_100: number;
  lead_time_entrega?: string;
  ad_valores: number;
  pedagio_fracao_100kg: number;
  gris?: number;
  cat: number;
  itr_tas: number;
  taxa_fixa_itr_redespacho: number;
  fiorino: number;
  veiculo_3_4_ate_2_5t: number;
  toco_ate_5_5t: number;
  truck_ate_14t: number;
  carreta_ate_25t: number;
  carreta_acima_27t: number;
  lead_time_entrega_2?: string;
  icms_aplicado?: string;
  created_at?: string;
  updated_at?: string;
}

export interface FeedbackLogEntry {
  level: 'error' | 'warn';
  message: string;
  timestamp: string;
}

export interface FeedbackReport {
  id: string;
  type: 'bug' | 'sugestao';
  status: 'novo' | 'em_analise' | 'resolvido' | 'arquivado';
  description: string;
  page_path: string;
  user_id: string | null;
  user_name: string;
  user_email: string | null;
  screenshot_path: string | null;
  console_logs: FeedbackLogEntry[] | null;
  error_stack: string | null;
  user_agent: string | null;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TipoMovEstoque {
  tmv: string;
  descricao?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type MB51ImportMode = 'upsert' | 'replace';

export interface MB51MovEstoque {
  id?: number | string;
  centro?: string | null;
  deposito?: string | null;
  referencia?: string | null;
  doc_material: string;
  pedido?: string | null;
  item?: string | null;
  material?: string | null;
  texto_breve_material?: string | null;
  qtd_um_registro?: number | null;
  unid_medida_basica?: string | null;
  montante_mi?: number | null;
  moeda?: string | null;
  texto_cabecalho_doc?: string | null;
  data_lancamento?: string | null;
  tipo_movimento?: string | null;
  hora_registro?: string | null;
  um_registro?: string | null;
  data_documento?: string | null;
  data_entrada?: string | null;
  fornecedor?: string | null;
  razao_social_fornecedor?: string | null;
  txt_tipo_movimento?: string | null;
  nome_usuario?: string | null;
  posicao_deposito?: string | null;
  elemento_pep?: string | null;
  imobilizado?: string | null;
  chave_unica?: string | null;
  campos_extras?: Record<string, any> | null;
  imported_at?: string;
  created_at?: string;
}

export interface TipoMovEstoque {
  tmv: string;
  descricao?: string | null;
}

/** Categoria funcional do tipo de movimento, atribuída por `vw_mb51_classificado`. */
export type CategoriaMovimento =
  | 'entrada_compra' | 'entrada_sem_pedido' | 'estorno_entrada'
  | 'consumo' | 'estorno_consumo'
  | 'devolucao_fornecedor' | 'estorno_devolucao'
  | 'saida_remessa' | 'estorno_remessa'
  | 'baixa_sucata' | 'estorno_sucata'
  | 'ajuste_inventario' | 'transferencia' | 'outros';

/**
 * Linha da MB51 já classificada pela view. `movimenta_estoque` é falso para
 * transferência interna, que gera par negativo/positivo e não altera o saldo
 * do almoxarifado — toda agregação de fluxo precisa filtrar por ele.
 */
export interface MB51Classificado {
  id: number;
  centro?: string | null;
  deposito?: string | null;
  doc_material: string;
  item?: string | null;
  pedido?: string | null;
  referencia?: string | null;
  material?: string | null;
  texto_breve_material?: string | null;
  qtd_um_registro?: number | null;
  unid_medida_basica?: string | null;
  montante_mi?: number | null;
  moeda?: string | null;
  data_lancamento?: string | null;
  data_documento?: string | null;
  data_entrada?: string | null;
  tipo_movimento?: string | null;
  fornecedor?: string | null;
  razao_social_fornecedor?: string | null;
  nome_usuario?: string | null;
  elemento_pep?: string | null;
  pep_nome?: string | null;
  pep_projeto?: string | null;
  pep_nivel?: number | null;
  chave_unica?: string | null;
  descricao_tipo_movimento: string;
  categoria: CategoriaMovimento;
  movimenta_estoque: boolean;
  sinal: 'entrada' | 'saida' | 'neutro';
}

/** Classificação da permanência de uma camada, atribuída pela view FIFO. */
export type ClassePermanencia =
  | 'legado_pre_reabertura' | 'em_estoque' | 'cross_dock'
  | 'saudavel' | 'antecipada' | 'consumo_saldo_anterior' | 'indeterminado';

/**
 * Camada de entrada casada por FIFO contra as saídas do mesmo material.
 * `legado = true` marca a camada de abertura sintética: o saldo que
 * atravessou a parada da fábrica (2023–2026) e não tem entrada registrada
 * na MB51. Nela `data_entrada` e `dias_em_estoque` são nulos de propósito.
 */
export interface EstoqueCamadaFifo {
  material: string;
  data_entrada?: string | null;
  legado: boolean;
  qtd_entrada?: number | null;
  preco_unit?: number | null;
  qtd_remanescente?: number | null;
  qtd_consumida?: number | null;
  valor_remanescente?: number | null;
  data_consumo_total?: string | null;
  dias_permanencia?: number | null;
  dias_em_estoque?: number | null;
  classe_permanencia: ClassePermanencia;
}

/**
 * Fatos de reposição por material, medidos sobre a janela de PRODUÇÃO
 * (a partir de 01/05/2026 — jan-abr foi comissionamento, não demanda real).
 * A política que transforma isso em sugestão de mínimo vive em
 * `src/lib/reposicao.ts`.
 */
export interface EstoqueReposicao {
  material: string;
  descricao?: string | null;
  grupo_mercadorias?: string | null;
  tipo_material?: string | null;
  umb?: string | null;
  saldo_atual?: number | null;
  valor_estoque?: number | null;
  preco_medio?: number | null;
  janela_inicio?: string | null;
  janela_fim?: string | null;
  janela_dias?: number | null;
  janela_periodos?: number | null;
  eventos_consumo: number;
  meses_com_consumo: number;
  consumo_total?: number | null;
  maior_lote?: number | null;
  media_lote?: number | null;
  dp_lote?: number | null;
  /** Percentis do tamanho de saída. A proteção usa o p90 — o máximo persegue outlier. */
  lote_p75?: number | null;
  lote_p90?: number | null;
  /** Fração do consumo total concentrada na maior retirada isolada (0..1). */
  concentracao_maior_lote?: number | null;
  primeiro_consumo?: string | null;
  ultimo_consumo?: string | null;
  consumo_diario?: number | null;
  /** Intervalo médio entre demandas (períodos ÷ períodos com demanda). */
  adi?: number | null;
  /** Quadrado do coeficiente de variação do tamanho do lote. */
  cv2?: number | null;
  lead_dias?: number | null;
  lead_dias_max?: number | null;
  lead_amostras: number;
  /** Falso quando o lead time caiu na mediana global por falta de histórico próprio. */
  lead_proprio: boolean;
}

/** Um registro por material: giro, cobertura e sinalizadores de estoque parado. */
export interface EstoqueGiro {
  material: string;
  descricao?: string | null;
  grupo_mercadorias?: string | null;
  tipo_material?: string | null;
  umb?: string | null;
  saldo_atual?: number | null;
  valor_estoque?: number | null;
  janela_inicio?: string | null;
  janela_fim?: string | null;
  janela_dias?: number | null;
  qtd_consumida?: number | null;
  valor_consumido?: number | null;
  eventos_consumo?: number | null;
  qtd_recebida?: number | null;
  ultima_entrada?: string | null;
  ultima_movimentacao?: string | null;
  dias_sem_movimento?: number | null;
  consumo_diario?: number | null;
  /** Nulo quando não houve consumo — cobertura infinita não é um número. */
  cobertura_dias?: number | null;
  giro_anualizado?: number | null;
  sem_consumo_na_janela: boolean;
  /** Saldo que atravessou a parada sem nenhuma movimentação desde a reabertura. */
  legado_intocado: boolean;
}

// =====================================================================
// Módulo de Análise e Mapa de Cotações
// =====================================================================

/**
 * Contrato com a Edge Function `extrair-cotacao`. Tudo `string | null` de
 * propósito: converter texto em número/data é regra determinística e
 * testável (src/lib/cotacoes.ts), não algo que se pede a um LLM estocástico.
 */
export interface ItemPropostaExtraido {
  Item_Numero: string | null;
  Codigo_Produto: string | null;
  Descricao_Produto: string | null;
  Marca_Fabricante: string | null;
  Unidade_Medida: string | null;
  NCM: string | null;
  CST: string | null;
  CFOP: string | null;
  Quantidade: string | null;
  Preco_Unitario: string | null;
  Preco_Total_Item: string | null;
  Aliquota_ICMS_Pct: string | null;
  Aliquota_PIS_Pct: string | null;
  Aliquota_COFINS_Pct: string | null;
  Aliquota_IPI_pct: string | null;
  /** Peso estimado por unidade, em kg — a IA deduz da descrição/embalagem; é o insumo do frete teórico. */
  Peso_Unitario_Kg: string | null;
  /** RI do item de RM que a IA reconheceu como sendo o mesmo material. */
  Vinculo_RI: string | null;
  /** O que a IA achou diferente entre o item cotado e o item de RM — uma frase curta por divergência. */
  Vinculo_Divergencias: string[] | null;
}

export interface PropostaExtraida {
  Arquivo_Origem: string | null;
  Numero_Proposta: string | null;
  Data_Emissao: string | null;
  Validade_Proposta: string | null;
  Fornecedor_Razao_Social: string | null;
  Fornecedor_CNPJ: string | null;
  Fornecedor_Inscricao_Estadual: string | null;
  Fornecedor_Cidade_UF: string | null;
  Fornecedor_Telefone: string | null;
  Vendedor_Nome: string | null;
  Vendedor_Email: string | null;
  Vendedor_Telefone: string | null;
  Cliente_Razao_Social: string | null;
  Cliente_CNPJ: string | null;
  Cliente_Inscricao_Estadual: string | null;
  Cliente_Cidade_UF: string | null;
  Condicao_Pagamento: string | null;
  Forma_Pagamento: string | null;
  Prazo_Entrega: string | null;
  Frete_Modalidade: string | null;
  Transportadora_Indicada: string | null;
  Faturamento_Minimo: string | null;
  Dados_Bancarios_PIX: string | null;
  Valor_Total_Orcamento: string | null;
  /** Valor de frete em reais, quando a proposta o destaca no texto (linha própria, somado ao total) — não a modalidade (CIF/FOB). `null` quando não há valor destacado. */
  Valor_Frete_Destacado: string | null;
  /** Desconto em reais que a proposta indica sobre o total (ou já convertido, se veio em percentual). `null` quando não há desconto. */
  Valor_Desconto: string | null;
  Observacoes_Gerais: string | null;
  itens: ItemPropostaExtraido[];
}

export type ExtracaoErroCodigo =
  | 'NAO_AUTENTICADO' | 'SEM_PERMISSAO' | 'ENTRADA_VAZIA' | 'ENTRADA_GRANDE'
  | 'CONFIG_AUSENTE' | 'PROVEDOR_LIMITE' | 'PROVEDOR_INDISPONIVEL'
  | 'PROVEDOR_TIMEOUT' | 'RESPOSTA_VAZIA' | 'RESPOSTA_TRUNCADA'
  | 'JSON_INVALIDO' | 'ERRO_INTERNO';

export interface ExtracaoUso {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface ExtracaoResposta {
  propostas: PropostaExtraida[];
  uso: ExtracaoUso | null;
  modelo: string;
  truncado: boolean;
  extracao_id: string;
  duracao_ms: number;
  custo_usd?: number | null;
  custo_brl?: number | null;
}

// ---------- Modelo persistido ----------

export type CotacaoProcessoStatus = 'aberto' | 'em_analise' | 'concluido' | 'cancelado';
export type FornecedorMatch = 'cnpj' | 'manual' | 'nao_encontrado';
/**
 * De onde veio o vínculo com o item de RM, em ordem crescente de confiança
 * para o revisor: `sugerido` (trigrama), `ia` (a extração reconheceu o
 * material), `aprendido` (memória confirmada por gente) e `manual` (alguém
 * escolheu na tela).
 */
export type VinculoOrigem = 'manual' | 'sugerido' | 'aprendido' | 'ia';

export interface CotacaoProcesso {
  id: string;
  numero: string;
  titulo: string | null;
  status: CotacaoProcessoStatus;
  observacoes: string | null;
  /** Tem item comprado pelo Mercado Livre — tag ML na Central de Compras. */
  mercado_livre?: boolean;
  criado_por: string | null;
  criado_por_nome: string;
  created_at: string;
  updated_at: string;
}

export interface CotacaoProcessoItem {
  id: string;
  processo_id: string;
  ri: string;
  rm: string | null;
  item_reqc: string | null;
  material_code: string | null;
  texto_breve: string | null;
  qtd_solicitada: number | null;
  unidade_medida: string | null;
  centro: string | null;
  deposito: string | null;
  /** Comprovação do Mercado Livre preservada ao incluir o item no processo. */
  comprovante_ml?: ArquivoOriginalCotacao | null;
  link_ml?: string | null;
  created_at: string;
}

/** Item de RM antes de virar `CotacaoProcessoItem` — o que a Central de Compras junta para a seleção. */
export interface CotacaoProcessoItemDraft {
  ri: string;
  rm: string | null;
  item_reqc: string | null;
  material_code: string | null;
  texto_breve: string | null;
  qtd_solicitada: number | null;
  unidade_medida: string | null;
  centro: string | null;
  deposito: string | null;
}

/** Um arquivo original de proposta no bucket `cotacoes-arquivos`. */
export interface ArquivoOriginalCotacao {
  nome: string;
  path: string;
  mime_type: string | null;
  tamanho_bytes: number | null;
}

export interface CotacaoProposta {
  id: string;
  processo_id: string;
  arquivo_origem: string | null;
  numero_proposta: string | null;
  data_emissao: string | null;
  validade_data: string | null;
  validade_texto: string | null;
  fornecedor_razao_social: string | null;
  fornecedor_cnpj: string | null;
  fornecedor_inscricao_estadual: string | null;
  fornecedor_cidade: string | null;
  fornecedor_uf: string | null;
  fornecedor_telefone: string | null;
  cod_vendor: string | null;
  contato_id: string | null;
  fornecedor_match: FornecedorMatch;
  vendedor_nome: string | null;
  vendedor_email: string | null;
  vendedor_telefone: string | null;
  cliente_razao_social: string | null;
  cliente_cnpj: string | null;
  cliente_inscricao_estadual: string | null;
  cliente_cidade: string | null;
  cliente_uf: string | null;
  condicao_pagamento: string | null;
  forma_pagamento: string | null;
  prazo_entrega_texto: string | null;
  prazo_entrega_dias: number | null;
  frete_modalidade: 'CIF' | 'FOB' | 'OUTRO' | null;
  transportadora_indicada: string | null;
  faturamento_minimo: number | null;
  dados_bancarios_pix: string | null;
  valor_total_orcamento: number | null;
  /** Valor do frete cotado — vem da extração por IA quando a proposta o destaca no texto, senão o comprador informa no mapa comparativo. */
  valor_frete: number | null;
  /** Desconto em reais que a proposta declara sobre o total — abatido de `totalComFrete` no mapa comparativo (ver `ResumoFornecedor.valorDesconto`). */
  valor_desconto: number | null;
  observacoes_gerais: string | null;
  campos_faltantes: string[];
  revisado: boolean;
  extracao_id: string | null;
  extraido_raw: PropostaExtraida | null;
  /** Caminho do PDF/imagem original no bucket `cotacoes-arquivos` — nulo em proposta colada manualmente ou salva antes desta funcionalidade. */
  arquivo_storage_path: string | null;
  arquivo_mime_type: string | null;
  arquivo_tamanho_bytes: number | null;
  /** Todos os arquivos originais (proposta de vários arquivos); o primeiro é o de `arquivo_storage_path`. */
  arquivos_originais?: ArquivoOriginalCotacao[];
  /** Markdown extraído do documento — cópia editável; ver `arquivo_markdown_editado_em`. */
  arquivo_markdown: string | null;
  /** `null` enquanto for a extração original, sem correção manual. */
  arquivo_markdown_editado_em: string | null;
  arquivo_markdown_editado_por: string | null;
  /** Rodada de negociação desta proposta para o fornecedor (1 = original, 2+ = renegociação). */
  rodada?: number;
  /** `true` na rodada vigente do fornecedor; `false` quando substituída por renegociação posterior. */
  ativa?: boolean;
  /** ID da proposta da rodada imediatamente anterior. */
  proposta_origem_id?: string | null;
  /** ID da proposta da rodada seguinte que substituiu esta. */
  substituida_por_id?: string | null;
  renegociada_em?: string | null;
  renegociada_por?: string | null;
  criado_por: string | null;
  criado_por_nome: string;
  created_at: string;
  updated_at: string;
  itens?: CotacaoPropostaItem[];
}

export interface CotacaoPropostaItem {
  id: string;
  proposta_id: string;
  processo_item_id: string | null;
  fora_escopo: boolean;
  vinculo_origem: VinculoOrigem;
  vinculo_score: number | null;
  ri: string | null;
  material_code: string | null;
  item_numero: number | null;
  codigo_produto: string | null;
  descricao_produto: string;
  marca_fabricante: string | null;
  unidade_medida: string | null;
  ncm: string | null;
  cst: string | null;
  cfop: string | null;
  quantidade: number | null;
  preco_unitario: number | null;
  preco_total_item: number | null;
  aliquota_icms_pct: number | null;
  aliquota_pis_pct: number | null;
  aliquota_cofins_pct: number | null;
  aliquota_ipi_pct: number | null;
  /** Item tirado do mapa pelo comprador — não vira linha, célula nem pedido. Ver `fora_escopo`, que é outra coisa. */
  desconsiderado: boolean;
  /** O que ficou diferente entre este item e o item de RM vinculado. */
  vinculo_divergencias: string[];
  peso_unitario_kg: number | null;
  peso_origem: 'ia' | 'manual' | null;
  /** Parcela do frete simulado (tabela Bahia Sul) atribuída a este item — só em proposta FOB. */
  frete_teorico: number | null;
  codigo_fiscal: string | null;
  preco_liquido_unitario: number | null;
  preco_liquido_total: number | null;
  /** Preço líquido + frete teórico: a composição do custo da compra deste item. */
  custo_total_item: number | null;
  campos_faltantes: string[];
  /** Comprador escolheu este item deste fornecedor no mapa comparativo. */
  mapa_selecionado: boolean;
  mapa_selecionado_em: string | null;
  mapa_selecionado_por: string | null;
  /** Justificativa do comprador ao escolher um item que não era a melhor oferta da linha. */
  mapa_observacao: string | null;
  extraido_raw: ItemPropostaExtraido | null;
  created_at: string;
}

// ---------- Estado de edição (só front) ----------

export interface CotacaoPropostaItemDraft {
  _key: string;
  processo_item_id: string | null;
  fora_escopo: boolean;
  vinculo_origem: VinculoOrigem;
  vinculo_score: number | null;
  ri: string | null;
  material_code: string | null;
  item_numero: number | null;
  codigo_produto: string | null;
  descricao_produto: string;
  marca_fabricante: string | null;
  unidade_medida: string | null;
  ncm: string | null;
  cst: string | null;
  cfop: string | null;
  quantidade: number | null;
  preco_unitario: number | null;
  preco_total_item: number | null;
  aliquota_icms_pct: number | null;
  aliquota_pis_pct: number | null;
  aliquota_cofins_pct: number | null;
  aliquota_ipi_pct: number | null;
  /** Ver `CotacaoPropostaItem.desconsiderado`. */
  desconsiderado: boolean;
  vinculo_divergencias: string[];
  peso_unitario_kg: number | null;
  peso_origem: 'ia' | 'manual' | null;
  frete_teorico: number | null;
  codigo_fiscal: string | null;
  preco_liquido_unitario: number | null;
  preco_liquido_total: number | null;
  custo_total_item: number | null;
  /** Só existe em item já salvo — o mapa comparativo carrega a decisão anterior do comprador. */
  mapa_selecionado?: boolean;
  /** Ver `CotacaoPropostaItem.mapa_observacao`. */
  mapa_observacao?: string | null;
  /** Metadado de conferência de renegociação (só front, antes de aceitar). */
  _reneg_origem?: 'renegociado' | 'mantido' | 'novo';
  _reneg_item_anterior_key?: string | null;
  extraido_raw: ItemPropostaExtraido;
}

export interface CotacaoPropostaDraft {
  _key: string;
  _salvo: boolean;
  /** Quando a IA extraiu esta proposta — `created_at` para as já salvas, timestamp local no momento da extração para as ainda em rascunho. Usado para ordenar (mais recente primeiro) e exibir na tela. */
  _extraido_em: string | null;
  arquivo_origem: string | null;
  numero_proposta: string | null;
  data_emissao: string | null;
  validade_data: string | null;
  validade_texto: string | null;
  fornecedor_razao_social: string | null;
  fornecedor_cnpj: string | null;
  fornecedor_inscricao_estadual: string | null;
  fornecedor_cidade: string | null;
  fornecedor_uf: string | null;
  fornecedor_telefone: string | null;
  cod_vendor: string | null;
  contato_id: string | null;
  fornecedor_match: FornecedorMatch;
  vendedor_nome: string | null;
  vendedor_email: string | null;
  vendedor_telefone: string | null;
  cliente_razao_social: string | null;
  cliente_cnpj: string | null;
  cliente_inscricao_estadual: string | null;
  cliente_cidade: string | null;
  cliente_uf: string | null;
  condicao_pagamento: string | null;
  forma_pagamento: string | null;
  prazo_entrega_texto: string | null;
  prazo_entrega_dias: number | null;
  frete_modalidade: 'CIF' | 'FOB' | 'OUTRO' | null;
  transportadora_indicada: string | null;
  faturamento_minimo: number | null;
  dados_bancarios_pix: string | null;
  valor_total_orcamento: number | null;
  /** Ver `CotacaoProposta.valor_frete`. */
  valor_frete: number | null;
  /** Ver `CotacaoProposta.valor_desconto`. */
  valor_desconto: number | null;
  observacoes_gerais: string | null;
  campos_faltantes: string[];
  revisado: boolean;
  extracao_id: string | null;
  extraido_raw: PropostaExtraida;
  /** Ver `CotacaoProposta.arquivo_storage_path` e vizinhos — mesmo significado. */
  arquivo_storage_path: string | null;
  arquivo_mime_type: string | null;
  arquivo_tamanho_bytes: number | null;
  arquivos_originais?: ArquivoOriginalCotacao[];
  arquivo_markdown: string | null;
  arquivo_markdown_editado_em: string | null;
  arquivo_markdown_editado_por: string | null;
  rodada?: number;
  ativa?: boolean;
  proposta_origem_id?: string | null;
  substituida_por_id?: string | null;
  renegociada_em?: string | null;
  renegociada_por?: string | null;
  itens: CotacaoPropostaItemDraft[];
}

export interface CampoFaltante {
  campo: string;
  rotulo: string;
  nivel: 'bloqueio' | 'aviso';
}

export interface ValidacaoProposta {
  bloqueios: CampoFaltante[];
  avisos: CampoFaltante[];
  preenchidos: number;
  total: number;
  divergenciaTotalPct: number | null;
}

export interface SugestaoVinculo {
  idx: number;
  processo_item_id: string;
  ri: string;
  texto_breve: string | null;
  material_code: string | null;
  score: number;
  origem: 'aprendido' | 'trigrama' | 'ia';
}

// ---------- Conversor Markdown: log de conversões ----------

/** Uma linha do histórico consultável de conversões — planilha/JSON/XML (via 'local', sem IA) ou PDF/imagem (via 'ia', ver converter-markdown-ia). */
export interface ConversaoMarkdownLog {
  id: string;
  user_id: string | null;
  user_name: string | null;
  nome_arquivo: string;
  formato: string;
  tamanho_bytes: number | null;
  via: 'local' | 'ia';
  modelo: string | null;
  caracteres: number | null;
  tokens: number | null;
  tokens_reais: boolean;
  custo_usd: number | null;
  duracao_ms: number | null;
  sucesso: boolean;
  erro_mensagem: string | null;
  markdown: string | null;
  created_at: string;
}

/** Linha de listagem do histórico — sem `markdown` (pode ser grande; a lista busca até centenas de linhas). Ver `ConversaoMarkdownLog` para o registro completo, buscado sob demanda ao abrir um item. */
export type ConversaoMarkdownResumo = Omit<ConversaoMarkdownLog, 'markdown'>;

// ---------- Formulário: Logística - Expedição ----------

/** Tramos da torre eólica que podem ser expedidos em um carregamento. */
export const TRAMOS = ['T1', 'T2', 'T3', 'T4', 'T5', 'Escada / Plataforma'] as const;
export type Tramo = typeof TRAMOS[number];

/**
 * As três marcações de tempo de um tramo, na ordem em que acontecem. O
 * formulário é preenchido aos poucos: portaria de manhã, pátio no meio do dia,
 * expedição à tarde — cada etapa aceita fotos próprias.
 */
export type EtapaExpedicao = 'chegada_portaria' | 'entrada_patio' | 'expedicao';

export interface ExpedicaoFoto {
  id: string;
  carregamento_id: string;
  tramo_id: string;
  etapa: EtapaExpedicao;
  storage_path: string;
  nome_arquivo: string | null;
  criado_por: string | null;
  created_at: string;
  /** Exclusão lógica — nulo = vigente. Ver src/lib/softDelete.ts. */
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export type TipoObservacaoTramo = 'justificativa_atraso' | 'ocorrencia' | 'observacao' | 'outro';

export interface ExpedicaoTramoEvidencia {
  id: string;
  nome_arquivo: string;
  storage_path: string;
  tipo?: string;
  tamanho?: number;
  url?: string;
  criado_em: string;
}

export interface ExpedicaoTramoObservacao {
  id: string;
  texto: string;
  tipo?: TipoObservacaoTramo;
  usuario_id: string;
  usuario_nome: string;
  criado_em: string;
  evidencias?: ExpedicaoTramoEvidencia[];
}

export interface ExpedicaoTramo {
  id: string;
  carregamento_id: string;
  ordem: number;
  tramo: Tramo;
  /** Número do tramo (4 dígitos). */
  numero_tramo?: string | null;
  /** Número da Nota Fiscal. */
  numero_nf?: string | null;
  motorista: string;
  /** CNH do motorista. */
  cnh?: string | null;
  cavalo_placa: string;
  cavalo_uf: string | null;
  carreta_placa: string;
  carreta_uf: string | null;
  dolly_placa: string;
  dolly_uf: string | null;
  /** ISO `YYYY-MM-DD` (coluna `date`), ou null enquanto não informada. */
  data: string | null;
  /** Datas de cada etapa (ISO `YYYY-MM-DD`), ou null caso não informadas. */
  data_chegada_portaria?: string | null;
  data_entrada_patio?: string | null;
  data_expedicao?: string | null;
  /** 'HH:MM' — null enquanto a etapa não aconteceu. */
  hora_chegada_portaria: string | null;
  hora_entrada_patio: string | null;
  hora_expedicao: string | null;
  /** Observação livre da etapa — o que explica o horário. */
  obs_chegada_portaria: string | null;
  obs_entrada_patio: string | null;
  obs_expedicao: string | null;
  /** Observações consolidadas / último apontamento da carreta. */
  observacoes?: string | null;
  /** Histórico completo de observações, justificativas e evidências. */
  historico_observacoes?: ExpedicaoTramoObservacao[] | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface ExpedicaoLogEnvio {
  tipo: 'expedicao_completa' | 'aviso_chegada';
  usuario_id: string;
  usuario_nome: string;
  enviado_em: string;
  assunto?: string;
  destinatarios?: string;
  detalhes?: string;
}

export interface ExpedicaoCarregamento {
  id: string;
  numero: string;
  empresa: string;
  observacoes: string | null;
  status: 'aberto' | 'enviado';
  enviado_em: string | null;
  enviado_por?: string | null;
  enviado_por_nome?: string | null;
  historico_envios?: ExpedicaoLogEnvio[] | null;
  criado_por: string;
  criado_por_nome: string;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

/** Carregamento com seus tramos e fotos já reunidos — o que a tela de edição manipula. */
export interface ExpedicaoCarregamentoCompleto extends ExpedicaoCarregamento {
  tramos: ExpedicaoTramo[];
  fotos: ExpedicaoFoto[];
}

/** Linha da listagem: o carregamento + o resumo de progresso, sem carregar as fotos. */
export interface ExpedicaoCarregamentoResumo extends ExpedicaoCarregamento {
  tramos: Pick<ExpedicaoTramo, 'id' | 'tramo' | 'numero_tramo' | 'motorista' | 'numero_nf' | 'cavalo_placa' | 'carreta_placa' | 'hora_chegada_portaria' | 'hora_entrada_patio' | 'hora_expedicao'>[];
  total_fotos: number;
}

// ---------- Módulo RH ----------

export interface RhSetor {
  id: string;
  nome: string;
  ativo: boolean;
  created_at: string;
}

export interface RhTurno {
  id: string;
  nome: string;
  created_at: string;
}

export interface RhPessoa {
  id: string;
  /** MATRÍCULA na planilha do RH; chave natural do cadastro. */
  registro: string;
  /** COLABORADOR. */
  nome: string;
  /** CHAVE DO NOME — nome curto usado nas planilhas do RH. */
  chave_nome: string | null;
  macroarea: string | null;
  area: string | null;
  subsetor: string | null;
  cargo: string | null;
  /** LIDERANÇA — quem responde pela pessoa. */
  lideranca: string | null;
  /** TURNO como texto da planilha (não é FK para `rh_turnos`). */
  turno: string | null;
  /** SITUAÇÃO como veio da planilha; `ativo` é o booleano derivado dela. */
  situacao: string | null;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  /** TIPO DE VÍNCULO — regime contratual: 'CLT' ou 'PJ'. */
  tipo_vinculo?: 'CLT' | 'PJ';
  /** Quem fez a última edição na tela de cadastro; nulo quando veio da carga. */
  atualizado_por: string | null;
}

export interface RhRota {
  id: string;
  funcionario: string;
  ponto_embarque: string;
  horario: string;
  contato: string | null;
  rota: string;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

/** Calendário de percentual de hora extra por dia (`06/01/2023` = 60%, etc.), importado de planilha. */
export interface RhHoraExtra {
  id: string;
  /** ISO `YYYY-MM-DD`. */
  dia: string;
  percentual_he: number;
  created_at: string;
}

export interface RhTreinamento {
  id: string;
  data_treinamento: string;
  dia_semana: string;
  semana: string;
  tipo_planejamento: 'P' | 'NP' | 'RP';
  treinamento: string;
  turma_horario: string;
  tipo_treinamento: 'B' | 'T.E' | 'T.L' | '';
  data_eficacia: string | null;
  realizado: boolean;
  criado_por: string | null;
  atualizado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em: string | null;
  excluido_por: string | null;
}

// ---------- Formulário: ASE - Hora Extra (FRM.RHU-0007) ----------

/**
 * Sem workflow de aprovação: o formulário só é visível para quem o admin
 * conceder acesso (`page_access['rh_ase_hora_extra']`), então preencher e
 * enviar já é a autorização. `RASCUNHO` permite continuar editando;
 * `ENVIADO` é o registro final (ainda pode virar `CANCELADO`).
 */
export type AseHoraExtraStatus = 'RASCUNHO' | 'ENVIADO' | 'CANCELADO';

export interface AseHoraExtraSolicitacao {
  id: string;
  codigo_formulario: string;
  numero_protocolo: string;
  solicitante_id: string | null;
  setor_id: string | null;
  turno_id: string | null;
  /** ISO `YYYY-MM-DD` — a "DATA" do formulário físico. */
  data_execucao: string;
  justificativa: string | null;
  status: AseHoraExtraStatus;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface AseHoraExtraItem {
  id: string;
  solicitacao_id: string;
  pessoa_id: string | null;
  registro: string;
  nome: string;
  cargo: string | null;
  transporte: boolean;
  refeicao: boolean;
  /** 'HH:MM'. */
  hora_entrada: string;
  hora_saida: string;
  intervalo_minutos: number;
  percentual_he: number | null;
  total_horas: number | null;
  observacao: string | null;
  rota_transporte?: string | null;
  ponto_embarque_transporte?: string | null;
  horario_embarque_transporte?: string | null;
  contato_transporte?: string | null;
  created_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

/** Solicitação + colaboradores + os cadastros já resolvidos (setor/turno por extenso) — o que a tela de edição manipula. */
export interface AseHoraExtraCompleta extends AseHoraExtraSolicitacao {
  itens: AseHoraExtraItem[];
  setor_nome: string | null;
  turno_nome: string | null;
  solicitante_nome: string | null;
}

// =====================================================================
// ---------- MÓDULO PORTARIA (FRM.SGP-0008/0011, 0009, 0020, 0010, 0013) ----------
// =====================================================================

export type PortTurno = 'MANHA' | 'TARDE' | 'NOITE' | 'DIURNO' | 'NOTURNO' | 'TURNO_A' | 'TURNO_B' | 'TURNO_C';

// 1. Controle de Equipamento e Ferramentas de Terceiros (FRM.SGP-0011)
export type PortEquipamentoStatus = 'NO_PATIO' | 'DEVOLVIDO' | 'RETIDO' | 'CANCELADO';

export interface PortControleEquipamento {
  id: string;
  codigo_formulario: string;
  numero_protocolo: string;
  data_entrada: string;
  data_saida: string | null;
  hora_entrada: string | null;
  hora_saida: string | null;
  nome_empresa: string;
  funcionario: string;
  descricao_materiais: string;
  responsavel: string | null;
  vigilante_entrada: string;
  vigilante_saida: string | null;
  status: PortEquipamentoStatus;
  observacoes: string | null;
  fotos?: PortAlcoolemiaFoto[];
  assinatura_responsavel?: string | null;
  assinatura_responsavel_em?: string | null;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

// 2. Registro de Chegada de Transportes (FRM.SGP-0009)
export type PortTransporteStatus = 'NO_PATIO' | 'FINALIZADO' | 'CANCELADO';

export interface PortRegistroTransporte {
  id: string;
  codigo_formulario: string;
  numero_protocolo: string;
  data: string;
  turno: PortTurno;
  vigilante: string;
  veiculo: string;
  placa: string;
  empresa: string;
  hora_chegada: string;
  hora_saida: string | null;
  motorista: string;
  /** Documento do motorista (opcional): CNH ou CPF. */
  motorista_doc_tipo?: 'CNH' | 'CPF' | null;
  motorista_documento?: string | null;
  /** Rota do transporte na portaria: R1, R2, R3. */
  rota: string | null;
  ocupacao: string | null;
  observacoes: string | null;
  status: PortTransporteStatus;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

// 3. Controle de Chegada e Saída de Carretas de Chapas (FRM.SGP-0020)
export type PortCarretaStatus = 'NO_PATIO' | 'DESCARREGANDO' | 'LIBERADO' | 'FINALIZADO' | 'CANCELADO';

export interface PortControleCarreta {
  id: string;
  codigo_formulario: string;
  numero_protocolo: string;
  empresa: string;
  placa_cavalo: string;
  placa_carreta: string;
  data_entrada: string;
  hora_entrada: string;
  nome_motorista: string;
  cpf_motorista: string | null;
  data_saida: string | null;
  hora_saida: string | null;
  ass_motorista: string | null;
  vigilante_entrada: string;
  vigilante_saida: string | null;
  numero_nf: string | null;
  peso_bruto: number | null;
  status: PortCarretaStatus;
  observacoes: string | null;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

// 4.1 Veículos Leves / Carros Alugados (Facilities)
export interface FacVeiculoLeve {
  id: string;
  modelo: string;
  placa: string;
  data_licenciamento: string | null;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

// 4. Relatório de Ocorrências da Portaria (FRM.SGP-0010)
export type PortRelatorioStatus = 'EM_ANDAMENTO' | 'CONCLUIDO' | 'PASSADO' | 'CANCELADO';
export type PortLocalSetor = 'PORTARIA' | 'RONDA_01' | 'RONDA_02' | 'PATIO_CHAPAS' | 'PATIO_TRAMOS' | 'FABRICA' | 'OUTRO';
export type PortSeveridade = 'INFO' | 'ALERTA' | 'GRAVE';

export type PortTipoRegistroOcorrencia =
  | 'ENTRADA_VEICULO'      // Veículo / Fornecedor / Prestador (com saída pendente)
  | 'VEICULO_LEVE'         // Carro alugado / Veículo leve da empresa
  | 'ENTRADA_VISITANTE'    // Visitante / Terceiro a Pé (com saída pendente)
  | 'SAIDA_COLABORADOR'    // Saída Temporária de Colaborador TEN (com retorno pendente)
  | 'ENTRADA_COLABORADOR'  // Entrada de Colaborador TEN (sem saída a registrar; pode trazer material)
  | 'RONDA_PATRIMONIAL'    // Ronda Patrimonial (texto livre + foto)
  | 'OCORRENCIA_GERAL'     // Ocorrência / Alerta / Evento (texto livre + foto)
  | 'OUTRO_REGISTRO';      // Outro Registro Geral (texto livre + foto)

export type PortStatusPermanencia = 'NO_PATIO' | 'FINALIZADO' | 'AGUARDANDO_RETORNO' | 'NAO_APLICA';

export interface PortPessoaVeiculoHistorico {
  id?: string;
  nome: string;
  empresa: string;
  cpf?: string;
  cnh?: string;
  placa?: string;
  placa_cavalo?: string;
  placa_carreta?: string;
  tipo_padrao?: PortTipoRegistroOcorrencia;
  funcao?: string;
  ultimo_acesso?: string;
}

export interface PortRelatorioOcorrencia {
  id: string;
  relatorio_id: string;
  horario: string;
  hora_saida?: string | null;
  vigilante_saida?: string | null;
  tipo_registro?: PortTipoRegistroOcorrencia;
  status_permanencia?: PortStatusPermanencia;
  local_setor: PortLocalSetor;
  descricao: string;
  severidade: PortSeveridade;
  vigilante: string;
  foto_url?: string | null;
  // Campos estruturados para reabertura e rastreio
  empresa?: string;
  nome_pessoa?: string;
  documento_cpf?: string;
  documento_cnh?: string;
  placa?: string;
  autorizado_por?: string;
  fara_briefing?: boolean;
  motivo_observacao?: string;
  pessoas?: {
    nome: string; cpf?: string; cnh?: string; funcao?: string;
    /** Marcada para o bafômetro na entrada; `alcoolemia_teste_id` = teste criado no livro. */
    fara_bafometro?: boolean;
    alcoolemia_teste_id?: string | null;
    /** Id em rh_pessoas (colaborador escolhido na busca do RH). */
    pessoa_id?: string | null;
  }[];
  veiculo_leve_id?: string | null;
  veiculo_leve_modelo?: string | null;
  condutor_pessoa_id?: string | null;
  condutor_origem?: 'rh_pessoas' | 'manual' | null;
  /** Fotos do lançamento (bucket port-ocorrencias). `foto_url` é o legado em base64. */
  fotos?: PortAlcoolemiaFoto[];
  /** Fotos das notas fiscais — entrada com entrega de material. */
  fotos_nf?: PortAlcoolemiaFoto[];
  entrega_material?: boolean;
  nf_verificada?: boolean;
  /** Entrega de material: a portaria indicou se vai para o Almoxarifado (abre ficha cega). Nulo = antigo. */
  vai_almoxarifado?: boolean | null;
  /** Coluna gerada: há foto antiga em `foto_url` (a lista não traz o base64). */
  tem_foto_legado?: boolean;
  created_at: string;
  updated_at?: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface PortRelatorioPortaria {
  id: string;
  codigo_formulario: string;
  numero_protocolo: string;
  data: string;
  turno: PortTurno;
  horario_inicio: string;
  horario_fim: string;
  vigilante_principal: string;
  vigilante_ronda01: string | null;
  vigilante_ronda02: string | null;
  status: PortRelatorioStatus;
  observacoes_gerais: string | null;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
  /** Plantão (Passagem de Plantão) dono do livro. Nulo nos livros antigos, que eram por dia. */
  plantao_id?: string | null;
  ocorrencias?: PortRelatorioOcorrencia[];
}

// 5. Lista de Presença - Briefing de Segurança (FRM.SGP-0013)
export type PortBriefingTipo = 'INTERNO' | 'EXTERNO';
export type PortBriefingStatus = 'ABERTA' | 'CONCLUIDA' | 'CANCELADA';

export interface PortBriefingParticipante {
  id: string;
  sessao_id: string;
  data: string;
  empresa: string;
  nome: string;
  cpf: string;
  funcao: string;
  /** Imagem (PNG base64). Ausente na lista de turmas: lá vale `assinado`. */
  assinatura_digital?: string | null;
  /** Coluna gerada no banco: tem assinatura. Use `participanteAssinou(p)`. */
  assinado?: boolean | null;
  hora_assinatura?: string | null;
  status_assinatura?: 'PENDENTE' | 'ASSINADA';
  validade_dias: number;
  created_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface PortBriefingSessao {
  id: string;
  codigo_formulario: string;
  numero_protocolo: string;
  tema_treinamento: string;
  tipo: PortBriefingTipo;
  data: string;
  instrutor_responsavel: string;
  conteudo_programatico: string;
  termo_responsabilidade: string;
  status: PortBriefingStatus;
  observacoes: string | null;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
  participantes?: PortBriefingParticipante[];
  /** Veio da lista de turmas: participantes sem a imagem da assinatura. */
  semAssinaturas?: boolean;
}

// 6. Materiais de Segurança Patrimonial & Passagem de Plantão (FRM.SGP-0010)
export type PortMaterialCategoria = 'ARMAMENTO' | 'PROTECAO' | 'COMUNICACAO' | 'MUNICAO' | 'EQUIPAMENTO';

export interface PortMaterialSeguranca {
  id: string;
  nome: string;
  quantidade_padrao: number;
  unidade: string;
  categoria: PortMaterialCategoria;
  ativo: boolean;
  ordem: number;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface PortItemConferido {
  material_id?: string;
  nome: string;
  quantidade_esperada: number;
  unidade: string;
  categoria?: PortMaterialCategoria;
  conferido: boolean;
  quantidade_conferida?: number;
  observacao?: string;
}

export type PortPassagemPlantaoStatus = 'EM_ANDAMENTO' | 'CONCLUIDO';

export interface PortPassagemPlantao {
  id: string;
  numero_protocolo: string;
  codigo_formulario: string;
  data: string;
  turno: string;
  horario_inicio: string;
  horario_fim: string;
  vigilante_preenchedor: string;
  vigilante_portaria: string;
  vigilante_ronda01: string | null;
  vigilante_ronda02: string | null;
  vigilante_anterior01: string | null;
  vigilante_anterior02: string | null;
  texto_declaracao: string | null;
  itens_conferidos: PortItemConferido[];
  status: PortPassagemPlantaoStatus;
  observacoes: string | null;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
  /** Encerramento: quando, quem e a nota (não sobrescreve `observacoes`). */
  encerrado_em?: string | null;
  encerrado_por?: string | null;
  observacoes_encerramento?: string | null;
  /** Plantão seguinte que recebeu este, quando encerrado ao abrir o próximo. */
  passado_para_id?: string | null;
}

// 6. Cadastro de Vigilantes (Portaria)
export interface PortVigilante {
  id: string;
  nome: string;
  matricula: string | null;
  empresa: string;
  funcao: string;
  turno_preferencial: string | null;
  data_admissao?: string | null;
  data_nascimento?: string | null;
  ativo: boolean;
  observacoes: string | null;
  criado_por?: string | null;
  created_at?: string;
  updated_at?: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

// 6.1. Teste de Alcoolemia (FRM.SGP-0015 / FRM.SOC-0042)
export type PortAlcoolemiaResultado = 'NEGATIVO' | 'POSITIVO' | 'RECUSA' | 'PENDENTE';
export type PortAlcoolemiaVinculo = 'TEN' | 'PJ';
export type PortAlcoolemiaRazao = 'ALEATORIO' | 'MOTIVADO' | 'POS_ACIDENTE';

export interface PortAlcoolemiaTeste {
  id: string;
  codigo_formulario: string;
  numero_protocolo?: string | null;
  data: string;
  horario: string;
  turno: string;
  tipo_vinculo: PortAlcoolemiaVinculo;
  pessoa_id?: string | null;
  matricula?: string | null;
  nome: string;
  empresa: string;
  cargo_funcao?: string | null;
  setor_area?: string | null;
  documento?: string | null;
  resultado: PortAlcoolemiaResultado;
  valor_medido: number;
  etilometro_codigo?: string | null;
  vigilante?: string | null;
  testemunha?: string | null;
  observacoes?: string | null;
  razao_teste?: PortAlcoolemiaRazao;
  local_teste?: string | null;
  /** Onde a aferição foi feita (PORTARIA = ETIL-02, SSMA = ETIL-01). Nulo enquanto pendente. */
  local_afericao?: 'PORTARIA' | 'SSMA' | null;
  examinador_nome?: string | null;
  examinador_cargo?: string | null;
  termo_assinado_fisicamente?: boolean;
  termo_impresso_em?: string | null;
  /** Fotos do teste (visor do etilômetro, termo…) no bucket `port-alcoolemia`. */
  fotos?: PortAlcoolemiaFoto[];
  /** Assinatura do sorteado (PNG em data URL, do SignaturePadModal). Nula enquanto não assinou. */
  assinatura_sorteado?: string | null;
  assinatura_sorteado_em?: string | null;
  criado_por?: string | null;
  criado_por_nome?: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface PortAlcoolemiaFoto {
  id: string;
  path: string;
  name: string;
  size: number;
  mime_type: string;
  created_at: string;
  /** URL assinada de leitura; expira — sempre reassinar a partir do `path`. */
  preview_url?: string;
}

// 7. Gestão de Envios de E-mails (Outlook / mailto)
export type EmailModulo = 'SUPRIMENTOS' | 'LOGISTICA' | 'PORTARIA' | 'RH' | 'HELPDESK' | 'GERAL';

export interface ConfigEnvioEmail {
  id: string;
  chave: string;
  nome: string;
  modulo: EmailModulo;
  descricao?: string | null;
  destinatarios: string; // E-mails separados por vírgula ou ponto e vírgula
  copia?: string | null; // CC
  copia_oculta?: string | null; // BCC
  assunto_padrao?: string | null;
  ativo: boolean;
  criado_por?: string | null;
  created_at?: string;
  updated_at?: string;
}

// 8. Chamado Suprimentos — pendências de processamento
export type SupPendenciaStatus = 'pendente' | 'concluido';
/**
 * `nfse` = relação de NFS-e; `documento` = lançamentos com erro/ação no SAP;
 * `ajuste_pedido` = chamado "Ajuste de Pedido" (demanda + NF + pedido + imagem).
 */
export type SupPendenciaModelo = 'nfse' | 'documento' | 'ajuste_pedido';

export interface SupPendenciaAcaoLog {
  /** 'status' = mudança do status do comprador (o "de → para" vai em `alteracoes`). */
  tipo: 'concluido' | 'reaberto' | 'criado' | 'editado' | 'status';
  usuario_id?: string | null;
  usuario_nome?: string | null;
  data_hora: string;
  resolucao?: string | null;
  motivo?: string | null;
  /** Só em 'editado': "Rótulo: antes → depois" de cada campo alterado. */
  alteracoes?: string[] | null;
}

export interface SupPendenciaProcessamentoNF {
  id: string;
  /** FK para core_solicitacoes(id) — o chamado que originou estas linhas. */
  request_id: string;
  /** SUP-DDMMAA-NN, o mesmo para todas as linhas do chamado. */
  protocolo: string;
  modelo: SupPendenciaModelo;
  /** Modelo `nfse`: nº da NFS-e. Modelo `documento`: nº do documento (9 pos.). */
  numero_nfse: string;
  data_emissao_nfse?: string | null;
  nome_fornecedor?: string | null;
  observacao?: string | null;
  /* Só no modelo `nfse` */
  nfse_cancelada?: string | null;
  fornecedor?: string | null;
  valor_nfse?: number | null;
  valor_nfse_raw?: string | null;
  mes_competencia?: string | null;
  /* Só no modelo `documento` */
  documento_status?: string | null;
  serie?: string | null;
  uf_emissor?: string | null;
  chegou?: string | null;
  documento_compras?: string | null;
  /** Modelo `documento`: nome do comprador que colocou o PO (gatilho no banco); sem PO na ZL0132, o da planilha. */
  comprador?: string | null;
  /** Perfil do comprador do PO (`sup_receb_comprador_do_po`); null = PO não encontrado. */
  comprador_id?: string | null;
  comprador_grupo?: string | null;
  /** Coluna COMPRADOR como veio na planilha colada. */
  comprador_planilha?: string | null;
  data_envio?: string | null;
  /* Só no modelo `ajuste_pedido` — caminhos das imagens no bucket request-attachments. */
  imagem_paths?: string[] | null;
  /** Primeira imagem (compat com o formato de imagem única). */
  imagem_path?: string | null;
  /* Classificação da demanda (categoria "Pendência de Processamento") — dados
     do chamado, repetidos em todas as linhas da submissão. */
  observacao_chamado?: string | null;
  classif_causa?: string | null;
  classif_responsavel?: string | null;
  classif_impacto?: string | null;
  classif_recorrencia?: string | null;
  status: SupPendenciaStatus;
  /** Onde a nota está enquanto não é baixada — ver `STATUS_COMPRADOR`. */
  status_comprador?: 'em_andamento' | 'central_fiscal' | 'com_ag' | 'devolvido_contab' | 'outro' | null;
  /** Descrição do status "Outro". */
  status_comprador_obs?: string | null;
  status_comprador_por?: string | null;
  status_comprador_em?: string | null;
  /** Nota do Suprimentos ao dar baixa na linha. */
  resolucao?: string | null;
  resolvido_por?: string | null;
  resolvido_em?: string | null;
  /** Historico completo de acoes (conclusoes, reaberturas, etc). */
  historico_acoes?: SupPendenciaAcaoLog[] | null;
  ordem: number;
  created_at: string;
}

/** Evidência anexada pelo comprador a uma nota (tabela `sup_pend_evidencias`). */
export interface SupPendenciaEvidencia {
  id: string;
  pendencia_id: string;
  request_id: string;
  tipo: 'texto' | 'arquivo';
  /** Texto colado (e-mail, comentário) — tipo 'texto'. */
  texto?: string | null;
  /** Caminho no bucket request-attachments — tipo 'arquivo'. */
  path?: string | null;
  nome_arquivo?: string | null;
  mime_type?: string | null;
  tamanho?: number | null;
  autor_id: string;
  autor_nome?: string | null;
  created_at: string;
}

// =====================================================================
// ---------- MÓDULO SUPRIMENTOS: ENTREGAS BAHIA SUL (CTE) ----------
// =====================================================================

export interface BahiaSulEntrega {
  id?: number;
  cto_documento: string | null;
  cto_filial: string | null;
  cto_serie: string | null;
  cto_numero: string;
  tpo_embarque: string | null;
  rmt_nome: string | null;
  rmt_cnpj: string | null;
  dst_nome: string | null;
  dst_cnpj: string | null;
  emissao: string | null; // ISO YYYY-MM-DD
  referencia: string | null;
  prz_contratado: string | null;
  embarque: string | null;
  prv_chegada: string | null;
  chegada: string | null;
  prv_entrega: string | null;
  entrega: string | null;
  situacao: string | null;
  org_cidade: string | null;
  dst_cidade: string | null;
  nfs_embarcadas: string | null;
  kgs_declarado: number | null;
  kgs_real: number | null;
  kgs_cubado: number | null;
  qtd_volumes: number | null;
  vlr_mercadoria: number | null;
  frt_cobrado: number | null;
  obs_diversos: string | null;
  nro_pedido: string | null;
  /** Procedência do `nro_pedido`: 'planilha' | 'sugestao' | 'manual'. Ver migration 20260909160000. */
  vinculo_origem?: 'planilha' | 'sugestao' | 'manual' | null;
  vinculo_confirmado_em?: string | null;
  vinculo_confirmado_por?: string | null;
  chave_unica: string;
  imported_at?: string;
  created_at?: string;
  updated_at?: string;
}

export type StatusAuditoriaFrete = 'conforme' | 'sobrepreco' | 'desconto' | 'sem_rota' | 'sem_cobranca';

export interface FreteCalculadoDetalhes {
  rotaEncontrada: TabelaFrete | null;
  pesoConsiderado: number;
  vlrMercadoria: number;
  modalidade: 'fracionado' | 'dedicado';
  faixaDesc: string;
  freteBase: number;
  adValoresPct: number;
  adValoresValor: number;
  grisPct: number;
  grisValor: number;
  pedagioTotal: number;
  fracoes100kg: number;
  cat: number;
  itrTas: number;
  taxaFixa: number;
  subtotalSemIcms: number;
  icmsPct: number;
  valorIcms: number;
  totalComIcms: number;
  frtCobrado: number;
  diferenca: number; // frtCobrado - totalComIcms (positivo = sobrepreço cobrado a maior)
  diferencaPct: number; // ((frtCobrado - totalComIcms) / totalComIcms) * 100
  statusAuditoria: StatusAuditoriaFrete;
}

// =====================================================================
// ---------- MÓDULO SSMA: REGISTRO DE IDENTIFICAÇÃO DE DESVIO (RID) ----------
// =====================================================================

export type SsmaEmpresa = 'TEN' | 'CONTRATADA';

export type SsmaRidStatus = 'REGISTRADO' | 'EM_TRATAMENTO' | 'CONCLUIDO' | 'CANCELADO';

export interface SsmaRidFoto {
  id: string;
  path: string;
  name: string;
  size: number;
  mime_type: string;
  preview_url?: string;
  tipo?: 'antes' | 'depois';
  created_at: string;
}

export type SsmaPlanoAcaoStatus = 'PENDENTE' | 'EM_ANDAMENTO' | 'CONCLUIDO';

export interface SsmaRidPlanoAcao {
  area_destino: string;
  descricao_demanda: string;
  responsaveis_mencionados: string[];
  prazo?: string | null;
  status: SsmaPlanoAcaoStatus;
  conclusao?: string | null;
  concluido_em?: string | null;
  concluido_por_nome?: string | null;
  atualizado_em?: string;
  atualizado_por?: string | null;
}

export interface SsmaRidDesvio {
  id: string;
  numero_registro: string;
  pessoa_id: string | null;
  nome_informante: string;
  matricula_informante: string | null;
  origem_informante: 'rh_pessoas' | 'manual';
  setor: string;
  data_registro: string; // YYYY-MM-DD
  semana: string;
  empresa: SsmaEmpresa;
  empresa_contratada_nome: string | null;
  area_desvio: string;
  area_desvio_outro: string | null;
  descricao_desvio: string;
  sanado_imediato: boolean;
  acao_imediata: string | null;
  acao_proposta: string | null;
  comunicado_responsavel_area: boolean;
  comunicado_seguranca: boolean;
  responsavel_seguranca_informado: string | null;
  comportamentos_inseguros: string[];
  condicoes_inseguras: string[];
  classificacao_outro: string | null;
  fotos: SsmaRidFoto[];
  status: SsmaRidStatus;
  parecer_ssma: string | null;
  plano_acao?: SsmaRidPlanoAcao | null;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

/**
 * Lançamento de acompanhamento de um RID não sanado de imediato: o que foi
 * feito depois da abertura. As fotos ficam em `SsmaRidDesvio.fotos`; aqui só
 * os ids das que entraram neste lançamento.
 */
export interface SsmaRidAtualizacao {
  id: string;
  desvio_id: string;
  texto: string;
  foto_ids: string[];
  criado_por: string | null;
  criado_por_nome: string | null;
  created_at: string;
}

export interface SsmaRidFiltros {
  termo?: string;
  setor?: string;
  semana?: string;
  empresa?: string;
  sanado?: 'todos' | 'sim' | 'nao';
  status?: string;
  dataInicio?: string;
  dataFim?: string;
}

export interface SsmaRidMetricas {
  total: number;
  sanadosImediato: number;
  pendentesTratamento: number;
  totalEstaSemana: number;
  taxaResolucaoImediata: number;
}

export interface SsmaFormPerguntaConfig {
  id: string;
  numero: number;
  campo: string;
  titulo: string;
  subtitulo: string;
  obrigatorio: boolean;
  ativo: boolean;
  tipo: 'texto' | 'autocomplete' | 'select' | 'data' | 'radio' | 'textarea' | 'boolean' | 'fotos' | 'checklist';
  opcoes?: string[];
}

export interface SsmaFormOpcoesConfig {
  empresas: string[];
  areas: string[];
  responsaveis_seguranca: string[];
  comportamentos_inseguros: string[];
  condicoes_inseguras: string[];
}

export interface SsmaFormConfig {
  id: string;
  titulo: string;
  descricao?: string | null;
  perguntas: SsmaFormPerguntaConfig[];
  opcoes: SsmaFormOpcoesConfig;
  atualizado_em?: string;
  atualizado_por?: string | null;
}

// ---------------------------------------------------------------------
// Qualidade — RNC (Relatório de Não Conformidade)
// ---------------------------------------------------------------------

export type QuaRncOrigem = 'PROCESSO' | 'FORNECEDOR';

export type QuaRncStatus = 'ABERTA' | 'EM_TRATAMENTO' | 'CONCLUIDA' | 'CANCELADA';

export type QuaAtividadeStatus = 'PENDENTE' | 'EM_ANDAMENTO' | 'CONCLUIDA';

/** Anexo de RNC ou de atividade do plano de ação — imagem comprimida ou PDF. */
export interface QuaRncAnexo {
  id: string;
  path: string;
  name: string;
  size: number;
  mime_type: string;
  preview_url?: string;
  created_at: string;
}

/**
 * Uma linha do plano de ação da RNC ("O quê / Quem / Quando / Início real /
 * Término real" do formulário de referência). `atrasada` é derivado no
 * cliente a partir de `quando_fim` x `termino_real`/hoje, não gravado.
 */
export interface QuaPlanoAcaoAtividade {
  id: string;
  sequencial: number;
  o_que: string;
  quem_id?: string | null;
  quem_nome: string;
  quando_inicio?: string | null;
  quando_fim?: string | null;
  inicio_real?: string | null;
  termino_real?: string | null;
  status: QuaAtividadeStatus;
  observacao?: string | null;
  anexos: QuaRncAnexo[];
  atualizado_em?: string;
  atualizado_por_nome?: string | null;
}

export interface QuaRnc {
  id: string;
  numero_registro: string;
  numero_rnc_externo: string | null;

  emissor_id: string | null;
  emissor_nome: string;
  data_emissao: string;
  data_ocorrencia: string | null;

  origem_nc: QuaRncOrigem;
  documento_origem: string | null;
  area_geradora: string | null;
  fornecedor: string | null;
  numero_pedido_compra: string | null;
  tipo_nc: string | null;
  cliente: string | null;
  projeto: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  tramo_sequencial: string | null;

  descricao: string;
  status: QuaRncStatus;

  anexos: QuaRncAnexo[];
  plano_acao: QuaPlanoAcaoAtividade[];

  criado_por: string | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

export interface QuaRncFiltros {
  termo?: string;
  status?: QuaRncStatus | 'TODOS';
  origem?: QuaRncOrigem | 'TODAS';
  fornecedor?: string;
  dataInicio?: string;
  dataFim?: string;
}

export interface QuaRncMetricas {
  total: number;
  abertas: number;
  emTratamento: number;
  concluidas: number;
  atividadesAtrasadas: number;
}

/** Campos que o usuário pode escolher incluir no relatório consolidado em PDF. */
export interface QuaRelatorioCampos {
  descricao: boolean;
  identificacao: boolean;
  planoAcao: boolean;
  fotos: boolean;
}

export type QuaChecklistResposta = 'OK' | 'NA' | 'NOK';
// RASCUNHO: inspetor preenchendo. AGUARDANDO_ASSINATURAS: fechado (conteúdo
// travado) e na fila de assinaturas. FINALIZADO: as 4 assinaturas coletadas.
export type QuaChecklistStatus = 'RASCUNHO' | 'AGUARDANDO_ASSINATURAS' | 'FINALIZADO';
export type QuaChecklistPapel = 'QUALIDADE' | 'PRODUCAO' | 'CLIENTE' | 'TRANSPORTADOR';
export type QuaChecklistAssinaturaTipo = 'DESENHO' | 'SELFIE';

export interface QuaChecklistItem {
  chave: string;
  numero: number;
  descricao: string;
}

export interface QuaChecklistFoto {
  id: string;
  checklist_id: string;
  item_chave: string;
  path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  preview_url?: string;
}

export interface QuaChecklistAssinatura {
  id: string;
  checklist_id: string;
  papel: QuaChecklistPapel;
  nome: string;
  tipo: QuaChecklistAssinaturaTipo;
  path: string;
  mime_type: string;
  created_at: string;
  /** Momento da captura da assinatura (data e hora). */
  assinado_em?: string | null;
  coletado_por_nome?: string | null;
  preview_url?: string;
}

export interface QuaChecklistExpedicao {
  id: string;
  codigo_registro: string;
  status: QuaChecklistStatus;
  cliente: string;
  projeto: string;
  tramo_sequencial: string;
  numero_serie: string;
  data_expedicao: string;
  site: string;
  inspetor_qualidade: string;
  etiqueta_secao: string;
  respostas: Record<string, QuaChecklistResposta | null>;
  observacoes: Record<string, { resposta: QuaChecklistResposta | null; texto: string }>;
  validacao_nomes: Record<QuaChecklistPapel, string>;
  fotos: QuaChecklistFoto[];
  assinaturas: QuaChecklistAssinatura[];
  criado_por: string | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
  fechado_por?: string | null;
  fechado_por_nome?: string | null;
  fechado_em?: string | null;
  finalizado_em?: string | null;
  excluido_em?: string | null;
}

// ---------------------------------------------------------------------
// Facilities — cadastros do módulo
// ---------------------------------------------------------------------

/**
 * Serviço prestado pelo Facilities. Alimenta o select "Categoria do
 * incidente/pedido" do chamado com destino Facilities em Nova Solicitação;
 * cadastrado em Facilities > Cadastros > Lista de Serviços.
 */
export interface FacServico {
  id: string;
  nome: string;
  descricao: string | null;
  ordem: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}


// ---------------------------------------------------------------------
// Almoxarifado — Abrir RM
// ---------------------------------------------------------------------

/**
 * Um lote exportado na tela Almoxarifado > Abrir RM: um arquivo, um
 * responsável, um instante. As solicitações que saíram nele ficam em
 * `AlmoxRmExportacaoSolicitacao`.
 */
export interface AlmoxRmExportacao {
  id: string;
  arquivo: string;
  exportado_por_id: string | null;
  exportado_por_nome: string;
  total_solicitacoes: number;
  total_itens: number;
  observacao?: string | null;
  /** Linhas da planilha como saíram (chave = cabeçalho). Null nos lotes anteriores ao snapshot. */
  linhas?: Record<string, string | number>[] | null;
  created_at: string;
}

/**
 * Marca de "esta solicitação já saiu numa planilha de RM". É o que o filtro
 * Exportadas/Não exportadas lê. A mesma solicitação pode ter mais de uma
 * linha — reexportar é legítimo e o histórico anterior fica.
 *
 * Reabrir não apaga a marca: carimba `reaberto_em`. A solicitação volta para
 * a fila (vale a marca vigente, sem carimbo) mas o registro de que ela já
 * saiu, por quem e quando, continua no histórico.
 *
 * A reabertura pode ser manual (o almoxarife, sem motivo) ou automática —
 * quando o solicitante edita uma solicitação já exportada, ela reabre sozinha
 * e `reaberto_motivo` traz o resumo do que mudou (ver
 * `lib/solicitacoesDiff.ts` e `saveRequestEdit` em `db/localDb.ts`).
 *
 * `concluido_em` fecha o ciclo de uma reabertura automática sem exigir nova
 * exportação: quem corrigiu a RM direto no SAP marca "Concluído" (em lote, se
 * quiser) e a marca sai do grupo "Editar no SAP" ativo para o histórico —
 * continua reaberta (`reaberto_em` não muda), só deixa de pedir ação.
 *
 * `liberado_exportar_em` é a outra saída do mesmo grupo: quando a edição
 * reabriu a solicitação mas a RM nunca chegou a ser criada no SAP, não há o
 * que corrigir lá — "Habilitar Exportar" tira o sinalizador de ajuste manual
 * e devolve a solicitação para a fila normal de exportação, como um
 * "Reabrir" comum.
 */
export interface AlmoxRmExportacaoSolicitacao {
  id: string;
  exportacao_id: string;
  request_id: string;
  request_number: string;
  total_itens: number;
  created_at: string;
  reaberto_em?: string | null;
  reaberto_por_id?: string | null;
  reaberto_por_nome?: string | null;
  reaberto_motivo?: string | null;
  concluido_em?: string | null;
  concluido_por_id?: string | null;
  concluido_por_nome?: string | null;
  liberado_exportar_em?: string | null;
  liberado_exportar_por_id?: string | null;
  liberado_exportar_por_nome?: string | null;
  /**
   * Solicitação cancelada ou excluída depois de exportada — carimbado pelo
   * gatilho `trg_core_solicitacoes_rm_encerrada`. A RM pode existir no SAP e
   * precisa ser eliminada lá; `sap_baixa_*` é a confirmação do almoxarifado.
   */
  solicitacao_situacao?: 'cancelada' | 'excluida' | null;
  solicitacao_situacao_em?: string | null;
  solicitacao_situacao_por_nome?: string | null;
  /** Número da RM no momento do cancelamento/exclusão (a excluída leva o vínculo embora). */
  rm_numero?: string | null;
  sap_baixa_em?: string | null;
  sap_baixa_por_id?: string | null;
  sap_baixa_por_nome?: string | null;
}

// =====================================================================
// Módulo Demandas — quadro de tarefas (Planner/Trello) por setor
// =====================================================================

export type DemStatus = 'nao_iniciado' | 'em_andamento' | 'concluida';
export type DemPrioridade = 'baixa' | 'media' | 'importante' | 'urgente';

/** Item de checklist dentro de um cartão. */
export interface DemChecklistItem {
  id: string;
  texto: string;
  feito: boolean;
}

/** Anexo de uma tarefa (arquivo no bucket privado `dem-anexos`). */
export interface DemAnexo {
  id: string;
  path: string;
  name: string;
  size: number;
  mime_type: string;
  created_at: string;
  /** URL assinada resolvida em runtime — não vem do banco. */
  preview_url?: string;
}

/** Quadro (projeto). Pertence a um setor; `membros_extra` são ids de perfis
 *  com quem o quadro foi compartilhado via @usuário. */
export interface DemQuadro {
  id: string;
  nome: string;
  descricao?: string | null;
  setor_id: string;
  cor?: string | null;
  membros_extra: string[];
  arquivado: boolean;
  ordem: number;
  criado_por?: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

/** Coluna de um quadro. */
export interface DemBucket {
  id: string;
  quadro_id: string;
  nome: string;
  ordem: number;
  /** Hex da cor de destaque da coluna; null = neutra. */
  cor?: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
}

/** Cartão. */
export interface DemTarefa {
  id: string;
  quadro_id: string;
  bucket_id?: string | null;
  titulo: string;
  descricao?: string | null;
  responsaveis: string[];
  data_inicio?: string | null;
  data_vencimento?: string | null;
  status: DemStatus;
  prioridade: DemPrioridade;
  checklist: DemChecklistItem[];
  anexos: DemAnexo[];
  ordem: number;
  concluida_em?: string | null;
  codigo?: string | null;
  criado_por?: string | null;
  created_at: string;
  updated_at: string;
  excluido_em?: string | null;
  excluido_por?: string | null;
}

/** Comentário ou linha de log de uma tarefa. */
export interface DemTarefaAtividade {
  id: string;
  tarefa_id: string;
  tipo: 'comentario' | 'sistema';
  texto: string;
  criado_por?: string | null;
  criado_por_nome?: string | null;
  created_at: string;
}

// =====================================================================
// Módulo Projetos: Estrutura BOM - GW_JACOBINA
// =====================================================================

export interface ProjBomGwjaco {
  id?: number;
  importacao_id: string;
  ordem: number;
  linha_origem: number;
  projeto: string;
  level: number | null;
  section: string | null;
  group: string | null;
  find_number: string | null;
  part_number: string | null;
  codigo_equivalente_qingdao: string | null;
  revision: string | null;
  description: string | null;
  descricao: string | null;
  quantity: number | null;
  each_weight_kg: number | null;
  total_weight_kg: number | null;
  uom: string | null;
  source: string | null;
  delivery_at: string | null;
  kit_atlanta: string | null;
  cod_sap: string | null;
  created_at?: string;
}

// =====================================================================
// Módulo Projetos: cadastro, estoque em dois estágios e formulários
//
// A BOM (`ProjBomGwjaco`) é engenharia e só leitura. O que segue é a camada
// operacional do almoxarifado — catálogo de itens, razão de movimento e os
// cinco formulários. Ver `src/lib/projetosApi.ts`.
// =====================================================================

export interface ProjSubprojeto {
  id: string;
  projeto: string;
  nome: string;
  pedido_compra: string | null;
  torres_previstas: number;
  torre_inicial: number;
  torre_final: number;
  ativo: boolean;
  ordem: number;
  observacao: string | null;
  created_at?: string;
}

/** Unidade física de tramo: `T1-3143` = tramo 1 da série 3143 (torre 1). */
export interface ProjTramoUnidade {
  id: string;
  projeto: string;
  torre_numero: number;
  tramo: string;
  secao: string;
  serie: number;
  subprojeto_id: string | null;
  status: 'pendente' | 'em_premontagem' | 'kit_pronto' | 'entregue';
  observacao: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Catálogo operacional: uma linha por part number normalizado. */
export interface ProjItem {
  id: string;
  projeto: string;
  part_number_norm: string;
  part_number: string;
  cod_sap: string | null;
  descricao: string | null;
  description: string | null;
  fornecedor: string | null;
  uom: string | null;
  peso_unitario_kg: number | null;
  /** Prateleira; preenchido pelo almoxarifado, não vem da BOM. */
  localizador: string | null;
  estoque_minimo: number;
  /** Fora do romaneio de ordens de pré-montagem (chapa/placa de aço, flange, cerca quadrada — gerido fora deste fluxo). */
  ignorar_premontagem: boolean;
  observacao: string | null;
  /** Cadastrado pela importação de recebimento: chegou, mas não existe na BOM. */
  fora_da_bom?: boolean;
  created_at?: string;
  updated_at?: string;
}

/** Linha da `vw_proj_bom_arvore` — a BOM com a hierarquia já resolvida. */
export interface ProjBomNo {
  id: number;
  ordem: number;
  projeto: string;
  level: number | null;
  parent_id: number | null;
  folha: boolean;
  secao: string | null;
  tramo: string | null;
  grupo: string | null;
  grupo_norm: string | null;
  find_number: string | null;
  part_number: string | null;
  part_number_norm: string | null;
  codigo_equivalente_qingdao: string | null;
  revision: string | null;
  description: string | null;
  descricao: string | null;
  qtd_por_torre: number | null;
  each_weight_kg: number | null;
  total_weight_kg: number | null;
  uom: string | null;
  fornecedor: string | null;
  delivery_at: string | null;
  subconjunto: string | null;
  cod_sap: string | null;
  caminho: string[];
  profundidade: number;
}

/** Linha da `vw_proj_saldo_almox` — posição do almoxarifado central. */
export interface ProjSaldoItem {
  projeto: string;
  item_id: string;
  part_number: string;
  part_number_norm: string;
  cod_sap: string | null;
  descricao: string | null;
  description: string | null;
  fornecedor: string | null;
  uom: string | null;
  localizador: string | null;
  estoque_minimo: number;
  entradas: number;
  saidas: number;
  refugo: number;
  saldo: number;
}

export type ProjTipoMovimento =
  | 'entrada_nf'
  | 'saida_premontagem'
  | 'retorno_premontagem'
  | 'saida_sobressalente'
  | 'ajuste';

/** Razão único. `quantidade` com sinal: + entrada, − saída. */
export interface ProjMovimento {
  id: string;
  projeto: string;
  tipo: ProjTipoMovimento;
  item_id: string;
  quantidade: number;
  documento_tipo: string | null;
  documento_id: string | null;
  documento_codigo: string | null;
  secao: string | null;
  tramo: string | null;
  tramo_unidade_id: string | null;
  bom_linha_id: number | null;
  origem_pai_pn: string | null;
  observacao: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  excluido_em: string | null;
  excluido_por: string | null;
  created_at: string;
}

export interface ProjNotaEntradaPai {
  id: string;
  nota_id: string;
  bom_linha_id: number | null;
  part_number: string | null;
  cod_sap: string | null;
  descricao: string | null;
  quantidade_recebida: number;
  explodir: boolean;
  torres_equivalentes: number | null;
  /** O conferente contou diferente da sugestão da explosão. */
  divergencia: boolean;
  created_at?: string;
}

export interface ProjNotaEntrada {
  id: string;
  projeto: string;
  codigo: string;
  data_entrada: string;
  numero_nf: string;
  fornecedor: string;
  subprojeto_id: string | null;
  observacao: string | null;
  total_itens: number;
  total_quantidade: number;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  excluido_em: string | null;
  excluido_por: string | null;
  created_at: string;
  pais?: ProjNotaEntradaPai[];
}

/** Romaneio congelado no momento da separação. */
export interface ProjOrdemItem {
  id: string;
  ordem_id: string;
  item_id: string;
  subconjunto: string | null;
  qtd_por_kit: number;
  qtd_total: number;
  localizador: string | null;
  saldo_no_momento: number | null;
  /** Marcado por quem separa fisicamente. Não debita por si só — só na confirmação da ordem. */
  separado: boolean;
  qtd_separada: number;
  separado_em: string | null;
  separado_por_nome: string | null;
  created_at?: string;
}

export interface ProjOrdemPremontagem {
  id: string;
  projeto: string;
  codigo: string;
  subprojeto_id: string | null;
  tramo: string;
  /** Fatia do romaneio do tramo (ex.: 'escada_acesso'), só para tramos com zona — ver projetosZonas.ts. Null = romaneio inteiro. */
  zona: string | null;
  quantidade_kits: number;
  status: 'em_processamento' | 'concluida' | 'cancelada';
  observacao: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  /** Quando o débito de estoque foi aplicado (ver o fluxo de separação em 2 etapas). Null = ainda em picking, sem nenhum débito. */
  separacao_confirmada_em: string | null;
  separacao_confirmada_por_nome: string | null;
  concluida_em: string | null;
  concluida_por_nome: string | null;
  excluido_em: string | null;
  excluido_por: string | null;
  created_at: string;
  itens?: ProjOrdemItem[];
  alvos?: { tramo_unidade_id: string }[];
  kits?: ProjKit[];
}

export interface ProjKit {
  id: string;
  projeto: string;
  /** `KIT-T1-3143` — a etiqueta física; kit pulmão: `KIT-OPM-271026-01-P1`. */
  rastreio: string;
  codigo: string | null;
  tramo: string;
  /** Null = kit pulmão (montado sem número de tramo); ganha o número na entrega à produção. */
  tramo_unidade_id: string | null;
  ordem_id: string | null;
  status: 'em_premontagem' | 'pronto' | 'entregue';
  qualidade_ok: boolean | null;
  nao_conformidade: string | null;
  observacao: string | null;
  concluido_em: string | null;
  concluido_por_nome: string | null;
  entrega_id: string | null;
  entregue_em: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  excluido_em: string | null;
  excluido_por: string | null;
  created_at: string;
}

export interface ProjEntregaProducao {
  id: string;
  projeto: string;
  codigo: string;
  data: string;
  turno: string | null;
  subprojeto_id: string | null;
  kit_id: string;
  tramo: string;
  /** Null = kit pulmão entregue sem número de tramo. */
  tramo_unidade_id: string | null;
  recebido_por_nome: string;
  observacao: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  excluido_em: string | null;
  excluido_por: string | null;
  created_at: string;
}

export interface ProjEvidencia {
  path: string;
  nome: string;
  tipo: string;
}

export interface ProjSobressalenteItem {
  id: string;
  sobressalente_id: string;
  item_id: string;
  quantidade: number;
  created_at?: string;
}

export interface ProjSobressalente {
  id: string;
  projeto: string;
  codigo: string;
  data: string;
  subprojeto_id: string | null;
  tramo: string | null;
  tramo_unidade_id: string | null;
  motivo: 'quebra_montagem' | 'deformacao_solda' | 'nc_fornecedor' | 'perda_extravio' | 'divergencia_bom' | 'divergencia_pagamento' | 'outros';
  motivo_detalhe: string | null;
  aprovador_nome: string;
  aprovador_id: string | null;
  status: 'solicitado' | 'aprovado' | 'recusado' | 'atendido';
  evidencias: ProjEvidencia[];
  observacao: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  excluido_em: string | null;
  excluido_por: string | null;
  created_at: string;
  itens?: ProjSobressalenteItem[];
}

// =====================================================================
// Financeiro > Faturamento GW Jacobina — `fin_fat_gwjaco`.
// Mesma chave torre+tramo de `ProjTramoUnidade`, lançada numa tabela própria
// do Financeiro. Ver `src/lib/finFaturamentoGwjacoApi.ts`.
// =====================================================================

export interface FinFatGwjaco {
  id: string;
  projeto: string;
  torre_numero: number;
  tramo: string;
  serie: number | null;
  tramo_id: string | null;
  codigo_cliente: string | null;
  projeto_codigo: string | null;
  /** Part number do tramo, trazido da planilha de importação. */
  part_number: string | null;
  nota_fiscal: string | null;
  data_faturado: string | null;
  semana_faturamento: number | null;
  data_expedido: string | null;
  data_tramos_previstos: string | null;
  /** Tramo travado (técnica, comercial, qualidade). Sai em laranja no painel. */
  restricao: boolean;
  observacao: string | null;
  criado_por_id: string | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinFatAlteracao {
  id: string;
  fat_id: string;
  alteracoes: { campo: string; de: string | null; para: string | null }[];
  resumo: string | null;
  alterado_por_id: string | null;
  alterado_por_nome: string | null;
  created_at: string;
}

// =====================================================================
// Financeiro > Estrutura PEP (WBS Element) — `fin_pep`.
// =====================================================================

export interface FinPep {
  id: string;
  centro_lucro: string | null;
  definicao_projeto: string | null;
  wbs_element: string;
  nome: string | null;
  nivel: number | null;
  unidade_medida: string | null;
  moeda: string | null;
  empresa: string | null;
  classificacao_contabil: string | null;
  elemento_faturamento: string | null;
  status: string | null;
  ifrs15_od: string | null;
  importado_em: string;
  importado_por: string | null;
  created_at: string;
  updated_at: string;
}

export type FinPepInput = Omit<FinPep, 'id' | 'created_at' | 'updated_at' | 'importado_em'> & {
  id?: string;
  created_at?: string;
  updated_at?: string;
  importado_em?: string;
};

// =====================================================================
// Almoxarifado > Controle de Estoque
// =====================================================================

export interface ControleEstoqueDeposito {
  deposito: string | null;
  saldo: number;
  valor: number;
  preco_medio_sap: number | null;
  inativo: boolean;
}

export interface ControleEstoqueMovimentoMensal {
  mes: string;
  entrada: number;
  consumo: number;
  valor_entrada: number;
  valor_consumo: number;
}

export interface ControleEstoqueRm {
  ri: string | null;
  requisicao: string | null;
  item: string | null;
  data: string | null;
  requisitante: string | null;
  quantidade: number | null;
  pedido: string | null;
  /** Item do pedido para o qual a RM virou compra (liga a RM à linha do pedido). */
  item_pedido: string | null;
  deposito: string | null;
}

/** Lançamento de recebimento da MB51 (101 entrada, 102 estorno). */
export interface ControleEstoqueEntrega {
  data: string | null;
  quantidade: number;
  tipo_movimento: string;
  documento: string | null;
}

export interface ControleEstoquePedido {
  ri: string | null;
  requisicao: string | null;
  pedido: string | null;
  item: string | null;
  data: string | null;
  remessa_prevista: string | null;
  data_migo: string | null;
  fornecedor: string | null;
  deposito: string | null;
  quantidade_pedida: number | null;
  quantidade_fornecida: number | null;
  quantidade_pendente: number;
  valor_brl: number | null;
  quantidade_recebida_mb51: number | null;
  ultima_data_recebimento: string | null;
  entregas: ControleEstoqueEntrega[];
}

export interface ControleEstoqueOpcaoTorre {
  projeto: string | null;
  quantidade_por_torre: number;
}

export interface ControleEstoqueItem {
  material: string;
  centro: string;
  descricao: string | null;
  categoria: string | null;
  aplicacao: string | null;
  tipo_material: string | null;
  tipo_gestao: string | null;
  umb: string | null;
  curva_abc: string | null;
  saldo_total: number;
  saldo_reposicao: number;
  valor_estoque: number;
  preco_medio_sap: number | null;
  quantidade_depositos: number;
  depositos: ControleEstoqueDeposito[];
  janela_inicio: string | null;
  janela_fim: string | null;
  dias_uteis: number | null;
  lead_time_dias: number | null;
  intervalo_compra_dias: number | null;
  entrada_quantidade: number;
  entrada_valor: number;
  baixa_direta_quantidade: number;
  baixa_direta_valor: number;
  producao_quantidade: number;
  producao_valor: number;
  consumo_total: number;
  consumo_valor: number;
  movimentos_mensais: ControleEstoqueMovimentoMensal[];
  rms_abertas: number;
  rm_quantidade: number;
  rms: ControleEstoqueRm[];
  pos_abertas: number;
  po_quantidade_pendente: number;
  quantidade_recebida: number;
  ultima_data_recebimento: string | null;
  pedidos: ControleEstoquePedido[];
  quantidade_por_torre: number | null;
  quantidade_projetos: number;
  opcoes_quantidade_por_torre: ControleEstoqueOpcaoTorre[];
  estoque_minimo_override: number | null;
  estoque_maximo_override: number | null;
  override_id: string | null;
  override_justificativa: string | null;
  override_updated_at: string | null;
  override_updated_by: string | null;
  tem_override: boolean;
  sisten_janela_inicio: string | null;
  sisten_janela_fim: string | null;
  sisten_consumo_total: number | null;
  sisten_consumo_diario: number | null;
  sisten_lote_p90: number | null;
  sisten_adi: number | null;
  sisten_cv2: number | null;
  sisten_lead_dias: number | null;
  sisten_lead_proprio: boolean | null;
  estoque_importado_em: string | null;
  movimentos_importados_em: string | null;
  ultimo_movimento: string | null;
  config_id: string | null;
  config_updated_at: string | null;
  /** Hora do último recálculo da materialized view (a "foto" que a tela mostra). */
  calculado_em?: string | null;
  /** Material zerado que saiu da ZL0024 e volta pela MB51 ou por RM/PO aberta. */
  fora_zl0024: boolean;
  /** Último lançamento na MB51 em qualquer data (não só na janela). */
  ultimo_movimento_geral: string | null;
}

export interface ControleEstoqueConfig {
  id: string;
  centro: string;
  janela_inicio: string;
  janela_fim: string | null;
  lead_time_padrao_dias: number;
  intervalo_compra_dias: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface ControleEstoqueOverride {
  id: string;
  material: string;
  centro: string;
  tipo_gestao: string | null;
  lead_time_dias: number | null;
  intervalo_compra_dias: number | null;
  estoque_minimo: number | null;
  estoque_maximo: number | null;
  quantidade_por_torre: number | null;
  justificativa: string;
  ativo: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface ControleEstoqueAuditoria {
  id: number;
  entidade: string;
  registro_id: string;
  acao: 'INSERT' | 'UPDATE';
  dados_anteriores: Record<string, unknown> | null;
  dados_novos: Record<string, unknown> | null;
  alterado_por: string | null;
  alterado_em: string;
}
