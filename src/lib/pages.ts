/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Registro único de páginas e feature flags do SISTEN — fonte da verdade
// consumida por Sidebar (menu), App (gate de rota) e AdminPanel (painel de
// "Módulos de acesso"). Antes deste arquivo, Sidebar.tsx e App.tsx tinham
// checagens de acesso divergentes para a mesma rota (ex.: Fornecedores).

import type { LucideIcon } from 'lucide-react';
import {
  Home, Search, BarChart3, PlusCircle, List, FileCheck, Database,
  LayoutDashboard, Upload, Users, Shield, Map, Settings, KeyRound, Radio,
  Truck, PackageSearch, Building2, History, Route, Activity, Boxes, Info, Link2,
  ClipboardList, FileText, Receipt, Flag, BookOpen, ArrowLeftRight, CalendarDays,
  FileSpreadsheet, Cpu, ClipboardPlus, ReceiptText, Wrench, UserCog, Clock, Percent,
  ClipboardCheck, KanbanSquare, ListChecks, Factory, Calculator, Flame, Car, FolderTree, Timer, MonitorPlay, Scale, RefreshCcwDot, PackageX, ShieldAlert, Warehouse, GraduationCap, ListTodo, ShoppingCart,
  Award, Gauge,
} from 'lucide-react';
import { Profile, Role, Sector } from '../types';
import { INITIAL_SECTORS } from '../data/sectors';

export interface PageDef {
  /** Chave estável, usada como chave no JSON `profiles.page_access`. Nunca renomear. */
  id: string;
  group: string;
  label: string;
  /** Rota do menu/roteador. Ausente para feature flags (não são páginas). */
  path?: string;
  icon?: LucideIcon;
  /**
   * REGRA DE SEGURANÇA E GOVERNANÇA (AGENTS.md):
   * Novos módulos criados no SISTEN NUNCA devem ter liberação universal ('*').
   * Devem nascer desmarcados para o público geral (usar `defaultRoles: ['admin']` ou `defaultRoles: []`).
   * '*' é reservado estritamente para páginas universais e essenciais da aplicação (ex: Início).
   */
  defaultRoles: Role[] | '*';
  /** Página administrativa: sempre restrita a admin, sem checkbox editável no painel. */
  alwaysAdmin?: boolean;
  /**
   * Subpágina de outro item do menu: continua sendo rota e permissão própria,
   * mas não ganha botão no menu lateral. Valor = rota do item que acende
   * enquanto a subpágina está aberta.
   */
  menuPai?: string;
}

export const PAGES: PageDef[] = [
  { id: 'inicio', group: 'GERAL', label: 'Início', path: '/', icon: Home, defaultRoles: '*' },
  { id: 'formularios', group: 'GERAL', label: 'Formulários', path: '/formularios', icon: ClipboardPlus, defaultRoles: '*' },
  // Trilhas de treinamento por setor (hub igual ao de Formulários). Nasce
  // restrito (regra 4); o admin libera pela Gestão de Acessos. As sub-rotas
  // /treinamentos/setor e /treinamentos/trilha usam este mesmo `id` como gate.
  { id: 'treinamentos', group: 'GERAL', label: 'Treinamentos', path: '/treinamentos', icon: GraduationCap, defaultRoles: ['admin'] },
  { id: 'materiais_busca', group: 'GERAL', label: 'Catálogo SAP', path: '/materiais/busca', icon: Search, defaultRoles: '*' },
  { id: 'rastreio', group: 'GERAL', label: 'Rastreio Compras', path: '/rastreio', icon: Route, defaultRoles: '*' },
  { id: 'relatorios', group: 'GERAL', label: 'Relatórios', path: '/relatorios', icon: BarChart3, defaultRoles: '*' },
  // Pendências do setor do usuário: retiradas sem saldo (baixa no Almoxarifado
  // e aprovação dos gestores) e Processamento de NF (Suprimentos). Nasce só
  // admin (regra 4); quem tem alguma dessas pendências entra pela regra de
  // `canAccessPage` — os demais o admin libera na Gestão de Acessos.
  { id: 'geral_pendencias', group: 'GERAL', label: 'Pendências', path: '/pendencias', icon: ListTodo, defaultRoles: ['admin'] },
  // Processamento de NF saiu do menu de Suprimentos em 26/10/2026 e virou a aba
  // "Processamento de NF" de Pendências. O `id` é chave de `profiles.page_access`
  // e não muda; o endereço antigo continua abrindo a aba (notificações e e-mails
  // já enviados apontam para ele). Acesso: setor Suprimentos — ver canAccessPage.
  { id: 'sup_pendencias_processamento', group: 'GERAL', label: 'Pendências — Processamento de NF', path: '/suprimentos/pendencias-processamento', icon: ReceiptText, defaultRoles: ['admin'], menuPai: '/pendencias' },
  { id: 'sobre', group: 'GERAL', label: 'Sobre o SISTEN', path: '/sobre', icon: Info, defaultRoles: '*' },

  // Central de Solicitações: uma página só, com abas de escopo. Antes eram
  // três telas (Minhas, a fila coletiva e Aprovações) sobre a mesma tabela,
  // cada uma com o seu recorte — e ninguém sabia em qual procurar. Os ids
  // `sol_minhas`, `sol_todas` e `sol_aprovacoes` sobrevivem como permissões
  // (ver FEATURE_FLAGS): agora liberam abas, não páginas.
  { id: 'solicitacoes_home', group: 'SOLICITAÇÕES', label: 'Solicitações', path: '/solicitacoes', icon: ClipboardList, defaultRoles: '*' },
  { id: 'sol_nova', group: 'SOLICITAÇÕES', label: 'Nova Solicitação', path: '/solicitacoes/nova', icon: PlusCircle, defaultRoles: '*' },
  { id: 'sol_aprovacoes', group: 'SOLICITAÇÕES', label: 'Aprovações', path: '/solicitacoes/aprovacoes', icon: FileCheck, defaultRoles: ['gestor', 'admin', 'coordenador_suprimentos'] },

  // Módulo Demandas — quadro de tarefas (Planner/Trello) por setor. Grupo de
  // topo, visível para todos; sem hub próprio (o grupo lista os itens direto,
  // como GERAL). A visibilidade de cada quadro é por setor + compartilhamento
  // (ver lib/demandasAcesso.ts); o admin amplia a visão de um gestor pelo
  // campo "Setores de Demandas" no modal de Governança.
  { id: 'demandas', group: 'DEMANDAS', label: 'Demandas', path: '/demandas', icon: KanbanSquare, defaultRoles: '*' },
  { id: 'demandas_minhas', group: 'DEMANDAS', label: 'Minhas tarefas', path: '/demandas/minhas', icon: ListChecks, defaultRoles: '*' },

  { id: 'planejamento_home', group: 'PLANEJAMENTO', label: 'Planejamento', path: '/planejamento', icon: CalendarDays, defaultRoles: ['admin', 'coordenador_suprimentos'] },
  { id: 'planejamento_acompanhamento_geral', group: 'PLANEJAMENTO', label: 'Acompanhamento Geral', path: '/planejamento/acompanhamento-geral', icon: Activity, defaultRoles: ['admin', 'coordenador_suprimentos'] },
  { id: 'planejamento_acompanhamento_diario_tv', group: 'PLANEJAMENTO', label: 'Acomp Diário', path: '/planejamento/acompanhamento-diario-tv', icon: MonitorPlay, defaultRoles: ['admin', 'coordenador_suprimentos'] },
  // Controle de Entrega saiu da Produção (/producao/entrega) em 07/10/2026. O `id`
  // é chave de `profiles.page_access` e não muda: quem tinha acesso continua tendo.
  // Os dados ficam separados dos apontamentos da Produção (entrada própria).
  { id: 'prod_entrega', group: 'PLANEJAMENTO', label: 'Controle de Entrega', path: '/planejamento/controle-entrega', icon: KanbanSquare, defaultRoles: ['admin'] },

  { id: 'suprimentos_home', group: 'SUPRIMENTOS', label: 'Suprimentos', path: '/suprimentos', icon: PackageSearch, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_cadastros_sap', group: 'SUPRIMENTOS', label: 'Cadastros SAP', path: '/suprimentos/cadastros-sap', icon: KeyRound, defaultRoles: ['admin', 'coordenador_suprimentos', 'comprador'] },
  { id: 'sup_catalogos', group: 'SUPRIMENTOS', label: 'Catálogos', path: '/suprimentos/catalogos', icon: BookOpen, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  // `id` é chave de `profiles.page_access` e não muda; só o endereço saiu de
  // `/suprimentos/fornecedores-sem-po` (nome do recorte inicial) para
  // `/suprimentos/compras`. O antigo é redirecionado em App.tsx.
  { id: 'sup_central_compras', group: 'SUPRIMENTOS', label: 'Central Compras', path: '/suprimentos/compras', icon: PackageSearch, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_analise_cotacoes', group: 'SUPRIMENTOS', label: 'Análise de Cotações', path: '/suprimentos/cotacoes', icon: FileSpreadsheet, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  // Subpágina de Pendências (sem botão no menu; o PendenciasSubnav liga as duas): divergência/parcial da conferência do almoxarifado → devolutiva do comprador do PO.
  { id: 'sup_pendencias_recebimento', group: 'SUPRIMENTOS', label: 'Pendências de Recebimento', path: '/suprimentos/pendencias-recebimento', icon: PackageX, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'], menuPai: '/pendencias' },
  // Subpágina de Pendências: o que virou RNC (NCR do Recebimento) por decisão do comprador — acompanha a verificação com o fornecedor.
  { id: 'sup_pendencias_recebimento_rnc', group: 'SUPRIMENTOS', label: 'Pendências de Recebimento — RNC', path: '/suprimentos/pendencias-recebimento-rnc', icon: ShieldAlert, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'], menuPai: '/pendencias' },
  // Correção de incoerência: menu prometia coordenador_suprimentos, App.tsx
  // só liberava admin/comprador. Padrão alinhado ao menu (permissão sap.fornecedores).
  { id: 'sup_fornecedores', group: 'SUPRIMENTOS', label: 'Fornecedores', path: '/suprimentos/fornecedores', icon: Building2, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_estimador_frete', group: 'SUPRIMENTOS', label: 'Fretes', path: '/suprimentos/frete', icon: Truck, defaultRoles: ['admin', 'comprador'] },
  // Ocorrências por fornecimento (OCF) + avaliação anual FRM.SUP-0005 (AVF).
  // Nasce restrito (regra 4); o admin libera para os compradores na Gestão de Acessos.
  { id: 'sup_avaliacao_fornecedores', group: 'SUPRIMENTOS', label: 'Ava. Fornecedor', path: '/suprimentos/avaliacao-fornecedores', icon: Award, defaultRoles: ['admin'] },
  { id: 'sup_dashboards', group: 'SUPRIMENTOS', label: 'Dashboards', path: '/suprimentos/dashboards', icon: LayoutDashboard, defaultRoles: ['admin', 'coordenador_suprimentos'] },
  { id: 'sup_historico_cotacoes', group: 'SUPRIMENTOS', label: 'Histórico de Cotações', path: '/suprimentos/cotacoes/historico', icon: History, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_vinculos_cotacoes', group: 'SUPRIMENTOS', label: 'Vínculos & Auditoria de Cotações', path: '/suprimentos/cotacoes/vinculos', icon: Link2, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_historico', group: 'SUPRIMENTOS', label: 'Histórico', path: '/suprimentos/historico', icon: History, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_contratos', group: 'SUPRIMENTOS', label: 'Contratos', path: '/suprimentos/contratos', icon: FileText, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'sup_calc_impostos', group: 'SUPRIMENTOS', label: 'Calc Impostos', path: '/suprimentos/calc-impostos', icon: Calculator, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  // Diligenciamento não tem página/permissão própria: é o filtro "Sem MIGO"
  // dentro de Central de Compras (sup_central_compras), em
  // components/suprimentos/DiligenciamentoSemMigoTable.tsx.

  { id: 'almoxarifado_home', group: 'ALMOXARIFADO', label: 'Almoxarifado', path: '/almoxarifado', icon: Boxes, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'almox_abrir_rm', group: 'ALMOXARIFADO', label: 'Abrir RM', path: '/almoxarifado/abrir-rm', icon: ClipboardCheck, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'almox_estoque', group: 'ALMOXARIFADO', label: 'Estoque', path: '/almoxarifado/estoque', icon: Boxes, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'almox_movimentacoes', group: 'ALMOXARIFADO', label: 'Movimentações', path: '/almoxarifado/movimentacoes', icon: ArrowLeftRight, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'almox_consumo_semanal', group: 'ALMOXARIFADO', label: 'Consumo Semanal', path: '/almoxarifado/consumo-semanal', icon: CalendarDays, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'almox_controle_estoque', group: 'ALMOXARIFADO', label: 'Controle de Estoque', path: '/almoxarifado/controle-estoque', icon: Scale, defaultRoles: ['admin'] },
  // Novo módulo: nasce restrito (regra 4 do CLAUDE.md); o admin libera pela Gestão de Acessos.
  { id: 'almox_inventario_analise', group: 'ALMOXARIFADO', label: 'Inventário', path: '/almoxarifado/inventario-analise', icon: BarChart3, defaultRoles: ['admin'] },
  // Relatório da Requisição no Balcão × MB51 (auditoria do que foi exportado). Nasce restrito (regra 4).
  { id: 'almox_requisicao_balcao_relatorio', group: 'ALMOXARIFADO', label: 'Requisição no Balcão — Relatório', path: '/almoxarifado/requisicao-balcao-relatorio', icon: BarChart3, defaultRoles: ['admin'] },
  // Gemba: galpão em 3D com o lugar de cada item. Nasce restrito (regra 4).
  { id: 'almox_gemba', group: 'ALMOXARIFADO', label: 'Gemba', path: '/almoxarifado/gemba', icon: Warehouse, defaultRoles: ['admin'] },
  { id: 'almox_dashboards', group: 'ALMOXARIFADO', label: 'Dashboards', path: '/almoxarifado/dashboards', icon: LayoutDashboard, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  // Projetos entra com UMA linha no menu: o hub. As sub-rotas
  // (/almoxarifado/projetos/bom, /recebimento, /premontagem, /producao,
  // /posicao, /sobressalentes, /paineis) existem no switch do App.tsx e usam
  // este mesmo `id` como gate — mesmo desenho de
  // `/almoxarifado/movimentacoes/giro`. Oito itens de menu para um módulo só
  // afogariam o grupo.
  { id: 'almox_projetos', group: 'ALMOXARIFADO', label: 'Projetos', path: '/almoxarifado/projetos', icon: Factory, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },

  // Módulo Produção — liberação de qualidade da fabricação de torres (corte a
  // plasma, chanfro, calandra, solda e as etapas seguintes), migrado do
  // sistema NAV1 (TEN Nordeste). Sem role própria no catálogo hoje — acesso
  // ao hub fica com admin por padrão, e o admin libera usuário a usuário pelo
  // painel de Módulos de Acesso, mesmo desenho do RH/Facilities.
  { id: 'producao_home', group: 'PRODUÇÃO', label: 'Produção', path: '/producao', icon: Flame, defaultRoles: ['admin'] },
  { id: 'prod_lancamentos', group: 'PRODUÇÃO', label: 'Lançamentos', path: '/producao/lancamentos', icon: ClipboardPlus, defaultRoles: ['admin'] },
  { id: 'prod_apontamentos', group: 'PRODUÇÃO', label: 'Apontamentos', path: '/producao/apontamentos', icon: Timer, defaultRoles: ['admin'] },
  { id: 'prod_pendencias', group: 'PRODUÇÃO', label: 'Controle de Liberações', path: '/producao/pendencias', icon: ListChecks, defaultRoles: ['admin'] },
  { id: 'prod_consulta', group: 'PRODUÇÃO', label: 'Consulta', path: '/producao/consulta', icon: Search, defaultRoles: ['admin'] },
  { id: 'prod_expedicao', group: 'PRODUÇÃO', label: 'Plano de Expedição', path: '/producao/expedicao', icon: Truck, defaultRoles: [] },
  { id: 'prod_painel', group: 'PRODUÇÃO', label: 'Painel de Qualidade', path: '/producao/painel', icon: Activity, defaultRoles: ['admin'] },
  { id: 'prod_dashboards', group: 'PRODUÇÃO', label: 'Dashboards', path: '/producao/dashboards', icon: LayoutDashboard, defaultRoles: ['admin'] },
  { id: 'prod_cadastros', group: 'PRODUÇÃO', label: 'Cadastros de Qualidade', path: '/producao/cadastros', icon: Settings, defaultRoles: ['admin'] },

  // Módulo Qualidade — gestão de RNC (Relatório de Não Conformidade): abertura,
  // plano de ação com prazos/anexos e relatórios em PDF (FRM.QUA-0026).
  // Acesso padrão restrito a administradores (desmarcado para novos usuários).
  { id: 'qualidade_home', group: 'QUALIDADE', label: 'Qualidade', path: '/qualidade', icon: ClipboardCheck, defaultRoles: ['admin'] },
  { id: 'qualidade_equipamentos', group: 'QUALIDADE', label: 'Equipamentos', path: '/qualidade/equipamentos', icon: Wrench, defaultRoles: ['admin'] },
  { id: 'qualidade_rnc', group: 'QUALIDADE', label: 'Gestão de RNC', path: '/qualidade/rnc', icon: ClipboardCheck, defaultRoles: ['admin'] },
  { id: 'qualidade_expedicao', group: 'QUALIDADE', label: 'Checklist de Expedição', path: '/qualidade/expedicao', icon: ClipboardList, defaultRoles: ['admin'] },
  { id: 'qualidade_internos_mecanicos', group: 'QUALIDADE', label: 'Checklist Internos Mecânicos', path: '/qualidade/internos-mecanicos', icon: ClipboardList, defaultRoles: ['admin'] },

  // Módulo Facilities — tela inicial (hub) + páginas de cadastro e relatórios
  // alimentados pelos formulários de Portaria e RH/ASE. No Sidebar, o próprio
  // nome do grupo "FACILITIES" vira o botão para a tela inicial (ver GROUP_HOME
  // em Sidebar.tsx); os itens abaixo são as subpáginas expansíveis.
  { id: 'facilities', group: 'FACILITIES', label: 'Facilities', path: '/facilities', icon: Building2, defaultRoles: ['admin'] },
  { id: 'facilities_rotas', group: 'FACILITIES', label: 'Cadastro de Rotas', path: '/facilities/rotas', icon: Route, defaultRoles: ['admin'] },
  { id: 'facilities_materiais', group: 'FACILITIES', label: 'Materiais da Vigilância', path: '/facilities/materiais', icon: Shield, defaultRoles: ['admin'] },
  { id: 'facilities_vigilantes', group: 'FACILITIES', label: 'Vigilantes da Portaria', path: '/facilities/vigilantes', icon: Shield, defaultRoles: ['admin'] },
  { id: 'facilities_servicos', group: 'FACILITIES', label: 'Lista de Serviços', path: '/facilities/servicos', icon: Wrench, defaultRoles: ['admin'] },
  { id: 'facilities_veiculos_leves', group: 'FACILITIES', label: 'Veículos Leves', path: '/facilities/veiculos-leves', icon: Car, defaultRoles: ['admin'] },

  // Módulo RH — mesmo desenho do Facilities: o nome do grupo abre o hub e as
  // subpáginas são os cadastros das tabelas de RH. Acesso restrito a
  // administradores e a quem é do setor de RH (ver `canAccessPage`).
  { id: 'rh', group: 'RH', label: 'RH', path: '/rh', icon: UserCog, defaultRoles: ['admin'] },
  { id: 'rh_colaboradores', group: 'RH', label: 'Colaboradores', path: '/rh/colaboradores', icon: Users, defaultRoles: ['admin'] },
  { id: 'rh_setores_cad', group: 'RH', label: 'Setores do RH', path: '/rh/setores', icon: Map, defaultRoles: ['admin'] },
  { id: 'rh_turnos_cad', group: 'RH', label: 'Turnos', path: '/rh/turnos', icon: Clock, defaultRoles: ['admin'] },
  { id: 'rh_treinamentos_cad', group: 'RH', label: 'Treinamentos', path: '/rh/treinamentos', icon: CalendarDays, defaultRoles: ['admin'] },
  { id: 'rh_matriz_treinamentos', group: 'RH', label: 'Matriz de Treinamentos', path: '/rh/matriz-treinamentos', icon: ClipboardCheck, defaultRoles: ['admin'] },
  { id: 'rh_plano_treinamentos', group: 'RH', label: 'Plano de Treinamentos', path: '/rh/plano-treinamentos', icon: CalendarDays, defaultRoles: ['admin'] },
  { id: 'rh_cronograma_treinamentos', group: 'RH', label: 'Cronograma de Treinamentos', path: '/rh/cronograma-treinamentos', icon: CalendarDays, defaultRoles: ['admin'] },
  { id: 'rh_relatorios_treinamentos', group: 'RH', label: 'Indicadores de Treinamentos', path: '/rh/relatorio-treinamentos', icon: BarChart3, defaultRoles: ['admin'] },
  { id: 'rh_rotas_cad', group: 'RH', label: 'Rotas de Transporte', path: '/rh/rotas', icon: Route, defaultRoles: ['admin'] },
  { id: 'rh_percentual_he', group: 'RH', label: 'Percentual de Hora Extra', path: '/rh/percentual-he', icon: Percent, defaultRoles: ['admin'] },

  // Hub SSMA dentro de Formulários. Acesso padrão restrito a administradores,
  // devendo ser concedido na Gestão de Acessos (desmarcado para novos usuários).
  { id: 'ssma', group: 'SSMA', label: 'SSMA', path: '/ssma', icon: Shield, defaultRoles: ['admin'] },

  { id: 'financeiro_home', group: 'FINANCEIRO', label: 'Financeiro', path: '/financeiro', icon: Receipt, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'fin_contas_pagar', group: 'FINANCEIRO', label: 'Contas a Pagar', path: '/financeiro/contas-pagar', icon: Receipt, defaultRoles: ['admin'] },
  { id: 'fin_contas_pagar_analise', group: 'FINANCEIRO', label: 'Análise', path: '/financeiro/contas-pagar/analise', icon: BarChart3, defaultRoles: ['admin'] },
  { id: 'fin_analise_fornecedor_item', group: 'FINANCEIRO', label: 'Fornecedor × Item', path: '/financeiro/contas-pagar/analise/fornecedores-itens', icon: BarChart3, defaultRoles: ['admin'] },
  { id: 'fin_reconciliacao_pedidos', group: 'FINANCEIRO', label: 'Reconciliação PO x Pgto', path: '/financeiro/reconciliacao-pedidos', icon: FileCheck, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'fin_realizado_rubricas', group: 'FINANCEIRO', label: 'Realizado por Rubrica', path: '/financeiro/realizado-rubricas', icon: BarChart3, defaultRoles: ['admin'] },
  { id: 'fin_faturamento_gwjaco', group: 'FINANCEIRO', label: 'Faturamento GW Jacobina', path: '/financeiro/faturamento-gwjaco', icon: Receipt, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  { id: 'fin_pep', group: 'FINANCEIRO', label: 'Estrutura PEP', path: '/financeiro/pep', icon: FolderTree, defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'] },
  // Adiantamento das compras do Mercado Livre e baixas parciais por item. Nasce
  // só admin; o setor Financeiro/Contabilidade/Controladoria entra pela regra
  // do grupo FINANCEIRO em canAccessPage.
  { id: 'fin_mercado_livre', group: 'FINANCEIRO', label: 'Mercado Livre', path: '/financeiro/mercado-livre', icon: ShoppingCart, defaultRoles: ['admin'] },

  // O hub não pode usar `/helpdesk` (já é a tela de Atendimento), então navega
  // para `/helpdesk/inicio`.
  { id: 'helpdesk_home', group: 'HELPDESK', label: 'Helpdesk', path: '/helpdesk/inicio', icon: Radio, defaultRoles: ['atendente', 'admin'] },
  { id: 'helpdesk_atendimento', group: 'HELPDESK', label: 'Atendimento', path: '/helpdesk', icon: Radio, defaultRoles: ['atendente', 'admin'] },
  { id: 'helpdesk_relatorios', group: 'HELPDESK', label: 'Relatórios Helpdesk', path: '/helpdesk/relatorios', icon: BarChart3, defaultRoles: ['atendente', 'admin'] },

  { id: 'admin_home', group: 'ADMINISTRAÇÃO', label: 'Administração', path: '/admin', icon: Settings, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_uso', group: 'ADMINISTRAÇÃO', label: 'Uso do App', path: '/admin/uso', icon: Activity, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_equipes', group: 'ADMINISTRAÇÃO', label: 'Equipes', path: '/admin/equipes', icon: BarChart3, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_sincronizacao', group: 'ADMINISTRAÇÃO', label: 'Central de Sincronização', path: '/admin/sincronizacao', icon: RefreshCcwDot, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_desempenho', group: 'ADMINISTRAÇÃO', label: 'Monitor de Desempenho', path: '/admin/desempenho', icon: Gauge, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_usuarios', group: 'ADMINISTRAÇÃO', label: 'Usuários', path: '/admin/usuarios', icon: Users, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_cadastros', group: 'ADMINISTRAÇÃO', label: 'Cadastros Gerais', path: '/admin/cadastros', icon: Database, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_setores', group: 'ADMINISTRAÇÃO', label: 'Setores', path: '/admin/setores', icon: Map, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_permissoes', group: 'ADMINISTRAÇÃO', label: 'Permissões', path: '/admin/permissoes', icon: Shield, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  // Um só item de menu para a aba "Importação de Planilhas" — Suprimentos
  // (Catálogo + SAP), Almoxarifado, Financeiro e RH vivem todos empilhados
  // nessa mesma página agora (sem sub-abas), então três links de menu
  // apontando pro mesmo lugar (como havia antes) seria redundante.
  { id: 'admin_importacao_materiais', group: 'ADMINISTRAÇÃO', label: 'Importação de Planilhas', path: '/admin/importacao-materiais', icon: Upload, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_importar_sap_log', group: 'ADMINISTRAÇÃO', label: 'Log Importação SAP', path: '/suprimentos/importar/log', icon: List, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_grupos_comprador', group: 'ADMINISTRAÇÃO', label: 'Grupos Comprador', path: '/suprimentos/grupos-comprador', icon: Settings, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_rubricas_financeiro', group: 'ADMINISTRAÇÃO', label: 'Rubricas Financeiro', path: '/financeiro/rubricas', icon: Settings, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_exportar', group: 'ADMINISTRAÇÃO', label: 'Exportar', path: '/admin/exportar', icon: FileSpreadsheet, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_helpdesk_config', group: 'ADMINISTRAÇÃO', label: 'Config. Helpdesk', path: '/admin/helpdesk', icon: Settings, defaultRoles: ['admin', 'coordenador_suprimentos'], alwaysAdmin: true },
  { id: 'admin_feedback', group: 'ADMINISTRAÇÃO', label: 'Reportes', path: '/admin/feedback', icon: Flag, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_apis', group: 'ADMINISTRAÇÃO', label: 'Gestão de APIs & IA', path: '/admin/apis', icon: Cpu, defaultRoles: ['admin'], alwaysAdmin: true },
  { id: 'admin_diretrizes', group: 'ADMINISTRAÇÃO', label: 'Diretrizes', path: '/admin/diretrizes', icon: BookOpen, defaultRoles: ['admin'], alwaysAdmin: true },
];

export interface FormularioDef {
  /** Chave estável usada como chave no JSON `profiles.page_access` (ex: 'form_ssma_rid') */
  id: string;
  grupoId: string;
  label: string;
  codigo?: string;
  descricao: string;
  path: string;
  defaultRoles: Role[] | '*';
  setores?: {
    ids?: string[];
    keywords?: string[];
  };
  /** Se true, liberado universalmente para todos os usuários (inclusive qualquer visualizador) */
  universalParaVisualizador?: boolean;
}

export function formularioExclusivoSeguranca(id: string) {
  return id === 'form_ssma_isp' || id === 'form_ssma_ronda' || id === 'form_ssma_oc';
}

export const FORMULARIOS_DETALHADOS: FormularioDef[] = [
  // SSMA
  {
    id: 'form_ssma_oc',
    grupoId: 'ssma',
    label: 'Observação Comportamental',
    codigo: 'FRM.SEG-0042',
    descricao: 'Checklist de práticas e condições, registro de práticas seguras e desvios observados.',
    path: '/formularios/ssma-observacao-comportamental',
    defaultRoles: ['admin'],
    setores: { ids: ['13'] },
  },
  {
    id: 'form_ssma_ronda',
    grupoId: 'ssma',
    label: 'Ronda de Segurança do Trabalho',
    codigo: 'FRM.SEG-0041',
    descricao: 'Registro de rondas, irregularidades e boas práticas nas frentes de trabalho.',
    path: '/formularios/ssma-ronda',
    defaultRoles: ['admin'],
    setores: { ids: ['13'] },
  },
  {
    id: 'form_ssma_isp',
    grupoId: 'ssma',
    label: 'Inspeção de SST (ISP)',
    codigo: 'FRM.SEG-0036',
    descricao: 'Inspeção de segurança do trabalho e ações corretivas. Acesso da Segurança e dos administradores.',
    path: '/formularios/ssma-isp',
    defaultRoles: ['admin'],
    setores: { ids: ['13'] },
  },
  {
    id: 'form_ssma_rid',
    grupoId: 'ssma',
    label: 'RID - Identificação de Desvio',
    codigo: 'FRM.SSMA-0001',
    descricao: 'Registro e identificação de desvios comportamentais e condições inseguras',
    path: '/formularios/ssma-rid',
    defaultRoles: ['admin'],
    setores: {
      ids: ['12', '13'],
      keywords: ['ssma', 'saúde', 'saude', 'segurança', 'seguranca', 'meio ambiente'],
    },
  },
  {
    id: 'form_ssma_alcoolemia',
    grupoId: 'ssma',
    label: 'Alcoolemia & Termo Psicoativo',
    codigo: 'FRM.SOC-0042',
    descricao: 'Teste de alcoolemia por etilômetro e emissão de termo',
    path: '/formularios/ssma-alcoolemia',
    defaultRoles: ['admin'],
    setores: {
      ids: ['12', '13'],
      keywords: ['ssma', 'saúde', 'saude', 'segurança', 'seguranca', 'meio ambiente'],
    },
  },
  {
    id: 'form_ssma_ficha_epi',
    grupoId: 'ssma',
    label: 'Ficha de EPI',
    codigo: 'FRM.SEG-0008',
    descricao: 'Termo de responsabilidade de EPI com assinatura do colaborador e análise de consumo',
    path: '/formularios/ssma-ficha-epi',
    defaultRoles: ['admin'],
    setores: {
      ids: ['12', '13'],
      keywords: ['ssma', 'saúde', 'saude', 'segurança', 'seguranca', 'meio ambiente'],
    },
  },

  // PLANEJAMENTO
  // Aqui TEN Melhoria! é para toda a fábrica, como o RID: o padrão aqui fica
  // só admin (regra 4) e a liberação vem de page_access, gravada para todos os
  // perfis na migration 20261017120000_create_plan_kaizen.sql.
  {
    id: 'form_planejamento_kaizen',
    grupoId: 'planejamento',
    label: 'Aqui TEN Melhoria! (Kaizen)',
    codigo: 'FRM.PLN-0021',
    descricao: 'Desperdício ou problema, causa, melhoria implantada e resultado obtido, com fotos',
    path: '/formularios/planejamento-kaizen',
    defaultRoles: ['admin'],
  },

  // ALMOXARIFADO
  {
    id: 'form_almoxarifado_recebimento',
    grupoId: 'almoxarifado',
    label: 'Recebimento Físico, Ficha Cega e NCR',
    codigo: 'FRM.ALM-0001',
    descricao: 'Ficha cega de volumes, recebimento de materiais e não conformidades',
    path: '/formularios/almoxarifado',
    defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'],
    setores: {
      ids: ['2'],
      keywords: ['almoxarifado', 'almox'],
    },
  },
  {
    id: 'form_almoxarifado_requisicao_balcao',
    grupoId: 'almoxarifado',
    label: 'Requisição no Balcão',
    codigo: 'FRM.ALM-0014',
    descricao: 'Retirada de material do estoque (ZL0024) por colaborador e aplicação — saída ou transferência',
    path: '/formularios/almoxarifado-requisicao-balcao',
    defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'],
    setores: {
      ids: ['2'],
      keywords: ['almoxarifado', 'almox'],
    },
  },
  {
    // Nasce só admin + setor Almoxarifado (regra 4): quem mais precisar o
    // admin libera na Gestão de Acessos.
    id: 'form_almoxarifado_solicitacao_extra',
    grupoId: 'almoxarifado',
    label: 'Solicitação Extraordinária de Materiais Estruturais',
    codigo: 'FRM.ALM-0013',
    descricao: 'Saída de material ainda sem saldo na ZL0024 (NF não lançada), com motivo — a baixa é regularizada no SAP depois',
    path: '/formularios/almoxarifado-solicitacao-extra',
    defaultRoles: ['admin'],
    setores: {
      ids: ['2'],
      keywords: ['almoxarifado', 'almox'],
    },
  },
  {
    id: 'form_almoxarifado_inventario',
    grupoId: 'almoxarifado',
    label: 'Inventário Cíclico',
    codigo: 'FRM.ALM-0015',
    descricao: 'Contagem cega dos itens 80/20 comparada com o saldo da ZL0024, com recontagem e alerta de divergência',
    path: '/formularios/almoxarifado-inventario',
    defaultRoles: ['admin', 'comprador', 'coordenador_suprimentos'],
    setores: {
      ids: ['2'],
      keywords: ['almoxarifado', 'almox'],
    },
  },
  {
    // Espelho da Ficha de EPI do SSMA (mesma tela e mesmos dados): o almoxarifado
    // entrega o EPI e lança a ficha daqui, sem depender do acesso ao hub SSMA.
    id: 'form_almoxarifado_ficha_epi',
    grupoId: 'almoxarifado',
    label: 'Ficha de EPI',
    codigo: 'FRM.SEG-0008',
    descricao: 'Entrega de EPI pela matriz da função, com assinatura do colaborador e histórico de retiradas (espelho do SSMA)',
    path: '/formularios/almoxarifado-ficha-epi',
    defaultRoles: ['admin'],
    setores: {
      ids: ['2'],
      keywords: ['almoxarifado', 'almox'],
    },
  },
  {
    id: 'form_almoxarifado_cadastro_itens',
    grupoId: 'almoxarifado',
    label: 'Cadastro de Itens (Catálogo)',
    codigo: 'FRM.ALM-0016',
    descricao: 'Catálogo de materiais consumíveis da ZL0024 com Níveis 1 e 2, fotos e especificações técnicas para compras',
    path: '/formularios/almoxarifado-cadastro-itens',
    defaultRoles: ['admin'],
    setores: {
      ids: ['2'],
      keywords: ['almoxarifado', 'almox'],
    },
  },

  // PORTARIA & SEGURANÇA
  {
    id: 'form_portaria_plantao',
    grupoId: 'portaria',
    label: 'Passagem de Plantão & Custódia',
    codigo: 'FRM.SGP-0010',
    descricao: 'Recebimento de posto da vigilância e custódia de materiais',
    path: '/formularios/portaria-passagem-plantao',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },
  {
    id: 'form_portaria_relatorio',
    grupoId: 'portaria',
    label: 'Relatório de Ocorrências',
    codigo: 'FRM.SGP-0010',
    descricao: 'Livro digital de ocorrências de segurança da portaria',
    path: '/formularios/portaria-relatorio',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },
  {
    id: 'form_portaria_transportes',
    grupoId: 'portaria',
    label: 'Chegada de Transportes',
    codigo: 'FRM.SGP-0009',
    descricao: 'Registro de transportes coletivos, vans, carros e ônibus',
    path: '/formularios/portaria-transportes',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },
  {
    id: 'form_portaria_equipamentos',
    grupoId: 'portaria',
    label: 'Equipamentos de Terceiros',
    codigo: 'FRM.SGP-0011',
    descricao: 'Controle de entrada e saída de equipamentos e ferramentas',
    path: '/formularios/portaria-equipamentos',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },
  {
    id: 'form_portaria_carretas',
    grupoId: 'portaria',
    label: 'Carretas de Chapas',
    codigo: 'FRM.SGP-0020',
    descricao: 'Controle de entrada e saída de carretas de aço para a produção',
    path: '/formularios/portaria-carretas',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },
  {
    id: 'form_portaria_briefing',
    grupoId: 'portaria',
    label: 'Briefing de Segurança',
    codigo: 'FRM.SGP-0013',
    descricao: 'Lista de presença do briefing de integração com assinatura digital',
    path: '/formularios/portaria-briefing',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },
  {
    id: 'form_portaria_alcoolemia',
    grupoId: 'portaria',
    label: 'Teste de Alcoolemia (Portaria)',
    codigo: 'FRM.SGP-0015',
    descricao: 'Livro diário de sorteados e testes de etilômetro na portaria',
    path: '/formularios/portaria-alcoolemia',
    defaultRoles: ['admin'],
    setores: {
      ids: ['19', '13'],
      keywords: ['portaria', 'vigilância', 'vigilancia', 'segurança', 'seguranca'],
    },
  },

  // LOGÍSTICA & EXPEDIÇÃO
  {
    id: 'form_logistica_expedicao',
    grupoId: 'logistica',
    label: 'Registro de Expedição de Tramos',
    codigo: 'FRM.LOG-0001',
    descricao: 'Controle de carregamento de tramos e horários',
    path: '/formularios/logistica-expedicao',
    defaultRoles: ['admin'],
    setores: {
      ids: [],
      keywords: ['logística', 'logistica', 'expedição', 'expedicao'],
    },
  },
  {
    id: 'form_logistica_relatorio',
    grupoId: 'logistica',
    label: 'Relatório Lead Time de Expedição',
    codigo: 'FRM.LOG-0002',
    descricao: 'Relatório e gráficos de lead time de carregamento (SLA 24h)',
    path: '/formularios/logistica-expedicao/relatorio',
    defaultRoles: ['admin'],
    setores: {
      ids: [],
      keywords: ['logística', 'logistica', 'expedição', 'expedicao'],
    },
  },

  // RH & DEPARTAMENTO PESSOAL
  {
    id: 'form_rh_ase',
    grupoId: 'rh',
    label: 'ASE - Horas Extras',
    codigo: 'FRM.RHU-0007',
    descricao: 'Autorização de Serviços Extraordinários por setor e turno',
    path: '/formularios/rh-ase-hora-extra',
    defaultRoles: ['admin', 'gestor'],
    setores: {
      ids: ['1'],
      keywords: ['rh', 'recursos humanos', 'departamento pessoal'],
    },
  },
];

// Feature flags: sub-permissões que não são páginas próprias (sem path/icon),
// controladas pelo mesmo mecanismo de override em profiles.page_access.
export const FEATURE_FLAGS: PageDef[] = [
  // Cadastrar/editar trilhas e ver o progresso de todos os colaboradores —
  // checada também no banco (RLS de trein_trilhas e RPC trein_participantes).
  {
    id: 'trein_gerenciar',
    group: 'GERAL',
    label: 'Treinamentos: cadastrar trilhas e acompanhar o progresso de todos',
    defaultRoles: [],
  },
  {
    id: 'planejamento_acompanhamento_diario_editar',
    group: 'PLANEJAMENTO',
    label: 'Acomp Diario: editar metas e realizados',
    defaultRoles: [],
  },
  // Abas da Central de Solicitações. Continuam com o mesmo `id` de quando eram
  // páginas próprias, para que o `page_access` já gravado nos perfis siga
  // valendo — desmarcar aqui esconde a aba, como antes escondia o item de menu.
  {
    id: 'sol_minhas',
    group: 'SOLICITAÇÕES',
    label: 'Solicitações: aba "Minhas"',
    defaultRoles: '*',
  },
  {
    id: 'sol_todas',
    group: 'SOLICITAÇÕES',
    label: 'Solicitações: aba "Todas" (fila coletiva)',
    defaultRoles: ['requisitante', 'gestor', 'comprador', 'coordenador_suprimentos', 'admin'],
  },
  {
    id: 'rastreio_valores',
    group: 'DADOS SENSÍVEIS',
    label: 'Ver valores de compra (Rastreio Compras)',
    defaultRoles: ['comprador', 'coordenador_suprimentos', 'gestor', 'admin'],
  },
  // Sem role padrão: não existe um papel "almoxarifado" no sistema — o
  // acesso é concedido usuário a usuário pelo admin (Módulos de Acesso),
  // igual ao padrão já usado em `juridico_notificar` abaixo.
  {
    id: 'rastreio_almoxarifado',
    group: 'DADOS SENSÍVEIS',
    label: 'Marcar chegada no almoxarifado (Rastreio Compras)',
    defaultRoles: [],
  },
  // Sem role padrão: importar planilha SAP é ação de manutenção de base. Quem
  // vê Estoque/Movimentações não importa por padrão — o admin libera usuário a
  // usuário. Habilita os botões "Importar ZL0024" (Estoque) e "Importar MB51"
  // (Movimentações), que rodam o mesmo motor do painel administrativo.
  {
    id: 'almox_importar_planilhas',
    group: 'ALMOXARIFADO',
    label: 'Importar planilhas SAP (Estoque ZL0024 e Movimentações MB51)',
    defaultRoles: [],
  },
  // Controle de Estoque separa CONSULTAR de EDITAR: quem abre a página vê a faixa
  // da planilha e o mínimo SISTEN; alterar parâmetros globais e exceções por
  // material exige esta flag (espelha public.has_page_access no RLS). Sem role
  // padrão: o admin libera usuário a usuário.
  {
    id: 'almox_controle_estoque_editar',
    group: 'ALMOXARIFADO',
    label: 'Controle de Estoque: editar parâmetros e exceções',
    defaultRoles: [],
  },
  // Requisição no Balcão confirmada só é editada/excluída por quem a lançou
  // (ou o admin). Esta flag libera as de outras pessoas — espelhada no banco
  // (`alm_req_balcao_salvar`/`_excluir`, has_page_access). Sem role padrão.
  {
    id: 'almox_requisicao_balcao_editar_todas',
    group: 'ALMOXARIFADO',
    label: 'Requisição no Balcão: editar e excluir requisições de outras pessoas',
    defaultRoles: [],
  },
  // Projetos separa CONSULTAR de LANÇAR. Quem abre o módulo vê a BOM, a
  // posição e os painéis; movimentar estoque é ato de quem está no balcão, na
  // bancada ou na linha — três pessoas diferentes. Sem role padrão: o admin
  // libera usuário a usuário, como nas planilhas SAP acima.
  {
    id: 'proj_lancar_entrada',
    group: 'ALMOXARIFADO',
    label: 'Projetos: lançar entrada de NF (recebimento)',
    defaultRoles: [],
  },
  {
    id: 'proj_lancar_premontagem',
    group: 'ALMOXARIFADO',
    label: 'Projetos: separar romaneio e apontar pré-montagem',
    defaultRoles: [],
  },
  {
    id: 'proj_lancar_producao',
    group: 'ALMOXARIFADO',
    label: 'Projetos: entregar kit à produção',
    defaultRoles: [],
  },
  {
    id: 'proj_lancar_sobressalente',
    group: 'ALMOXARIFADO',
    label: 'Projetos: solicitar sobressalente / refugo',
    defaultRoles: [],
  },
  // Produção separa CONSULTAR de LANÇAR (mesmo desenho de
  // `proj_lancar_*` acima): quem abre o módulo vê fila e consulta; lançar
  // uma etapa é ato de quem está na máquina. Sem role padrão: o admin libera
  // usuário a usuário. Uma flag por etapa — Bloco 3+ acrescenta EVS/UT/Flange
  // aqui do mesmo jeito, sem mexer no restante do cadastro.
  {
    id: 'prod_lancar_corte',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar Corte a Plasma',
    defaultRoles: [],
  },
  {
    id: 'prod_lancar_chanfro',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar Chanfro',
    defaultRoles: [],
  },
  {
    id: 'prod_lancar_calandra',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar Calandra',
    defaultRoles: [],
  },
  {
    id: 'prod_lancar_solda',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar Solda SAW',
    defaultRoles: [],
  },
  {
    id: 'prod_lancar_evs',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar EVS',
    defaultRoles: [],
  },
  {
    id: 'prod_lancar_ut',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar UT',
    defaultRoles: [],
  },
  {
    id: 'prod_lancar_flange',
    group: 'PRODUÇÃO',
    label: 'Produção: lançar Flange',
    defaultRoles: [],
  },
  // Apontamentos: lançar o realizado é de quem acessa a página (herda o hub
  // de Produção); o programado é do Planejamento e o cadastro de etapas, de
  // quem administra — checadas também no banco (private.prod_apt_pode).
  {
    id: 'prod_apt_programar',
    group: 'PRODUÇÃO',
    label: 'Produção: programado semanal dos apontamentos (Planejamento)',
    defaultRoles: [],
  },
  {
    id: 'prod_apt_cadastros',
    group: 'PRODUÇÃO',
    label: 'Produção: cadastro de etapas dos apontamentos',
    defaultRoles: [],
  },
  {
    id: 'prod_editar_todos',
    group: 'PRODUÇÃO',
    label: 'Produção: editar lançamentos de outros autores',
    defaultRoles: [],
  },
  {
    id: 'prod_refugar',
    group: 'PRODUÇÃO',
    label: 'Produção: registrar refugo',
    defaultRoles: [],
  },
  // Sem role padrão: quem recebe notificação de chamado jurídico é decidido
  // usuário a usuário pelo admin (aqui mesmo, em Módulos de Acesso), não por
  // papel — o time jurídico não necessariamente tem um setor/role próprio.
  {
    id: 'juridico_notificar',
    group: 'HELPDESK',
    label: 'Chamados Jurídicos (receber notificações)',
    defaultRoles: [],
  },
  // Sub-permissões de grupos de formulários
  {
    id: 'form_portaria',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Grupo: Portaria & Segurança',
    defaultRoles: '*',
  },
  {
    id: 'form_logistica',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Grupo: Logística & Expedição',
    defaultRoles: '*',
  },
  {
    id: 'form_rh',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Grupo: RH & Dep. Pessoal (ASE)',
    defaultRoles: ['admin', 'gestor'],
  },
  {
    id: 'form_almoxarifado',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Grupo: Almoxarifado',
    defaultRoles: '*',
  },
  {
    id: 'form_ssma',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Grupo: SSMA (Saúde, Segurança e Meio Ambiente)',
    defaultRoles: ['admin'],
  },
  {
    id: 'form_planejamento',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Grupo: Planejamento',
    defaultRoles: ['admin'],
  },
  // Validação do Kaizen pelo Responsável pelo Setor — checada também no banco
  // (public.plan_kaizen_validar).
  {
    id: 'plan_kaizen_validar',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'Aqui TEN Melhoria!: validar como Responsável pelo Setor (Kaizen implantado)',
    defaultRoles: [],
  },
  // Formulários individuais (selecionáveis e auditáveis pelo admin)
  ...FORMULARIOS_DETALHADOS.map(f => ({
    id: f.id,
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: `Formulário: ${f.codigo ? f.codigo + ' - ' : ''}${f.label}`,
    defaultRoles: f.defaultRoles,
  })),
  {
    id: 'rh_ase_ver_todas',
    group: 'SUBPERMISSÕES DE FORMULÁRIOS',
    label: 'ASE: Ver todas as solicitações (se desmarcado, vê apenas as próprias)',
    defaultRoles: ['admin', 'gestor', 'coordenador_suprimentos'],
  },
  // Opções estratificadas do módulo SSMA (exibidas no card SSMA de Módulos de Acesso).
  // Cadastros herdam o acesso ao hub `ssma` quando não há override; ações sensíveis
  // (cancelar ficha de EPI, biometria, editar todos os RIDs) nascem fechadas (regra 3).
  {
    id: 'ssma_book_epis',
    group: 'SSMA',
    label: 'Book de EPIs (cadastro)',
    defaultRoles: ['admin'],
  },
  {
    id: 'ssma_epi_por_funcao',
    group: 'SSMA',
    label: 'EPI por função (matriz)',
    defaultRoles: ['admin'],
  },
  {
    id: 'ssma_rid_editar_todas',
    group: 'SSMA',
    label: 'RID: Editar todos os desvios (se desmarcado, edita apenas os criados pelo próprio usuário)',
    defaultRoles: ['admin'],
  },
  // Relatório do RID (indicadores por setor e período, para apresentação).
  // Nasce só para admin (regra 3); o SSMA recebe pela Gestão de Acessos.
  {
    id: 'ssma_rid_relatorio',
    group: 'SSMA',
    label: 'RID: Relatório de indicadores (abertos × fechados por setor e período)',
    defaultRoles: ['admin'],
  },
  // Cancelar Ficha de EPI ou retirar item lançado por erro — checada também no banco
  // (`ssma_ficha_epi_pode_cancelar`). Nasce desmarcada (regra 3): só admin ou liberado aqui.
  {
    id: 'ssma_ficha_epi_cancelar',
    group: 'SSMA',
    label: 'Ficha de EPI: cancelar ficha e retirar itens',
    defaultRoles: [],
  },
  // Biometria (assinatura por digital — Fase 0: Laboratório). Lida com dado
  // sensível (LGPD), então nasce só admin (regra 3). A Edge Function
  // `biometria` confere a mesma chave em core_perfis.page_access.
  {
    id: 'ssma_biometria',
    group: 'SSMA',
    label: 'Biometria: laboratório do leitor de digital (piloto da assinatura por digital)',
    defaultRoles: ['admin'],
  },
  // Assinatura por digital na Ficha de EPI e cadastro das digitais (Ficha de
  // EPI e RH › Colaboradores). Dado sensível: nasce só admin (regra 3); a
  // Edge Function `biometria` confere as mesmas chaves.
  {
    id: 'bio_assinar',
    group: 'SSMA',
    label: 'Ficha de EPI: assinar com a digital do colaborador (leitor biométrico)',
    defaultRoles: ['admin'],
  },
  {
    id: 'bio_cadastrar',
    group: 'SSMA',
    label: 'Biometria: cadastrar digitais de colaboradores (Ficha de EPI e RH)',
    defaultRoles: ['admin'],
  },
  // Geral › Pendências › Contingências do estoque: saídas que podem não chegar
  // ao SAP (retirada sem requisição, EPI sem baixa, exportada sem doc...).
  // Checada também no banco (alm_contingencia_pode). Nasce só admin (regra 4);
  // a gestão do almoxarifado recebe pela Gestão de Acessos. Fica no grupo
  // ALMOXARIFADO: o grupo "SUBPERMISSÕES DE FORMULÁRIOS" não aparece na Gestão
  // de Acessos (lá ele vira os blocos do Hub de Formulários).
  {
    id: 'alm_contingencias',
    group: 'ALMOXARIFADO',
    label: 'Almoxarifado: Contingências do estoque (verificações, correção e justificativa)',
    defaultRoles: ['admin'],
  },
  // Contratos › Auditoria: contrato × pedidos × FBL1N (lançado, pago, saldo,
  // estouro, NF repetida, log de alterações). Mostra dado financeiro de todos
  // os fornecedores com contrato, então nasce só admin (regra 4); Suprimentos
  // e Financeiro recebem pela Gestão de Acessos.
  {
    id: 'sup_contratos_auditoria',
    group: 'SUPRIMENTOS',
    label: 'Contratos: aba Auditoria (lançado e pago na FBL1N, saldo, alterações de valor)',
    defaultRoles: ['admin'],
  },
  // Contratos › Conversor PDF: conversao 100% local e gratuita de PDFs
  // (texto nativo pdf.js + OCR local Tesseract.js) para Markdown com copia.
  // Nasce restrito a admin (regra 3 do AGENTS.md); liberado pela Gestao de Acessos.
  {
    id: 'sup_contratos_conversor_pdf',
    group: 'SUPRIMENTOS',
    label: 'Contratos: aba Conversor PDF (PDF para Markdown gratuito e local)',
    defaultRoles: ['admin'],
  },
];

export interface FormularioSubpermissaoDef {
  id: string;
  grupoId: string;
  label: string;
  descricao: string;
  defaultRoles: Role[] | '*';
}

export const FORMULARIO_SUBPERMISSOES: FormularioSubpermissaoDef[] = [
  {
    id: 'form_portaria',
    grupoId: 'portaria',
    label: 'Portaria & Segurança Patrimonial',
    descricao: 'Equipamentos, Transportes, Carretas, Relatório de Portaria e Briefing',
    defaultRoles: '*',
  },
  {
    id: 'form_logistica',
    grupoId: 'logistica',
    label: 'Logística & Expedição',
    descricao: 'Carregamento de tramos, horários e fotos de expedição',
    defaultRoles: '*',
  },
  {
    id: 'form_rh',
    grupoId: 'rh',
    label: 'RH & Departamento Pessoal',
    descricao: 'Autorização de Serviços Extraordinários (ASE - Hora Extra)',
    defaultRoles: ['admin', 'gestor'],
  },
  {
    id: 'form_almoxarifado',
    grupoId: 'almoxarifado',
    label: 'Almoxarifado',
    descricao: 'Recebimento físico, ficha cega, NCR e requisição no balcão',
    defaultRoles: '*',
  },
  {
    id: 'form_ssma',
    grupoId: 'ssma',
    label: 'SSMA - Saúde, Segurança e Meio Ambiente',
    descricao: 'Registro de Identificação de Desvio (RID) e relatórios preventivos',
    defaultRoles: ['admin'],
  },
  {
    id: 'form_planejamento',
    grupoId: 'planejamento',
    label: 'Planejamento',
    descricao: 'Aqui TEN Melhoria! (Kaizen)',
    defaultRoles: ['admin'],
  },
];

/** Admin ou quem recebeu a flag: cadastra trilhas e vê o progresso de todos. */
export function canGerenciarTreinamentos(user: Profile): boolean {
  if (user.roles.includes('admin')) return true;
  return user.page_access?.['trein_gerenciar'] === true;
}

/** Admin ou quem recebeu a flag: valida o Kaizen como Responsável pelo Setor. */
export function canValidarKaizen(user: Profile): boolean {
  if (user.roles.includes('admin')) return true;
  return user.page_access?.['plan_kaizen_validar'] === true;
}

/** Admin ou quem recebeu a flag: cancela Ficha de EPI ou retira item avulso. */
export function canCancelarFichaEpi(user: Profile): boolean {
  if (user.roles.includes('admin')) return true;
  return user.page_access?.['ssma_ficha_epi_cancelar'] === true;
}

const ALL_ENTRIES: PageDef[] = [...PAGES, ...FEATURE_FLAGS];
const BY_ID: Record<string, PageDef> = Object.fromEntries(ALL_ENTRIES.map(p => [p.id, p]));

/**
 * Identifica se o usuário é o responsável pelo módulo de Facilities (Adriano Oliveira).
 */
export function isUserAdriano(user: Profile): boolean {
  const email = (user.email || '').toLowerCase().trim();
  const name = (user.name || '').toLowerCase().trim();
  return (
    email.startsWith('adriano.oliveira') ||
    email === 'adriano@ten.ind.br' ||
    name.includes('adriano da silva costa') ||
    (name.includes('adriano') && user.sector_id === '3')
  );
}

/**
 * Identifica exclusivamente o usuario de Andre Muritiba Araujo (sem liberar para outros admins).
 */
export const ANDRE_USER_ID = 'd0b74528-134c-4fbb-afde-f2cbfbfbb148';
export const ANDRE_EMAIL = 'andre.araujo@ten.ind.br';

export function isUserAndre(user: Pick<Profile, 'id' | 'email'> | null | undefined): boolean {
  if (!user) return false;
  const email = (user.email || '').toLowerCase().trim();
  return user.id === ANDRE_USER_ID || email === ANDRE_EMAIL;
}

/** Setor "RH" em `core_setores` — dono do módulo de RH. */
export const SETOR_RH_ID = '1';

/** O usuário pertence ao setor de RH? */
export function isUserSetorRh(user: Profile): boolean {
  return user.sector_id === SETOR_RH_ID;
}

/**
 * Setores donos do módulo Financeiro em `core_setores`: Financeiro (6),
 * Contabilidade (7) e Controladoria (18).
 */
export const SETORES_FINANCEIRO_IDS = ['6', '7', '18'];

/** O usuário pertence a um dos setores do Financeiro? */
export function isUserSetorFinanceiro(user: Profile): boolean {
  return SETORES_FINANCEIRO_IDS.includes(user.sector_id);
}

/** Setor Almoxarifado em `core_setores` (mesmo id dos formulários do almox). */
export const SETOR_ALMOXARIFADO_ID = '2';

/** O usuário é do Almoxarifado? */
export function isUserSetorAlmoxarifado(user: Profile): boolean {
  return user.sector_id === SETOR_ALMOXARIFADO_ID;
}

/** Setor Suprimentos em `core_setores`. */
export const SETOR_SUPRIMENTOS_ID = '5';

/** O usuário é do Suprimentos? */
export function isUserSetorSuprimentos(user: Profile): boolean {
  return user.sector_id === SETOR_SUPRIMENTOS_ID;
}

export function canAccessPage(user: Profile, pageId: string): boolean {
  if (formularioExclusivoSeguranca(pageId)) return canAccessForm(user, pageId);
  if (user.roles.includes('admin')) return true;

  // Processamento de NF (aba de Pendências): só o setor Suprimentos, salvo
  // liberação ou bloqueio individual do admin na Gestão de Acessos.
  if (pageId === 'sup_pendencias_processamento') {
    return user.page_access?.sup_pendencias_processamento ?? isUserSetorSuprimentos(user);
  }

  if (pageId === 'ssma') {
    const override = user.page_access?.ssma;
    return override ?? canAccessFormGroup(user, 'ssma');
  }

  // Cadastros do módulo SSMA: acompanham o acesso ao hub `ssma` por padrão,
  // salvo liberação ou bloqueio individual na Gestão de Acessos.
  if (pageId === 'ssma_book_epis' || pageId === 'ssma_epi_por_funcao') {
    const override = user.page_access?.[pageId];
    return override ?? canAccessPage(user, 'ssma');
  }

  // O plano é uma ferramenta operacional do módulo: quem já recebeu o hub de
  // Produção a enxerga, salvo bloqueio explícito nesta página pelo admin.
  if (pageId === 'prod_expedicao') {
    const override = user.page_access?.prod_expedicao;
    return override ?? canAccessPage(user, 'producao_home');
  }

  // Apontamentos: qualquer usuário do módulo Produção lança o realizado
  // (espelha private.prod_apt_pode_lancar no banco).
  if (pageId === 'prod_apontamentos') {
    const override = user.page_access?.prod_apontamentos;
    return override ?? canAccessPage(user, 'producao_home');
  }

  const def = BY_ID[pageId];
  if (!def) return false;

  // Módulo RH: administradores e o pessoal do setor de RH por padrão. O admin
  // libera ou bloqueia página a página pela Gestão de Acessos — também para
  // quem é de outro setor: liberar o hub `rh` abre o módulo inteiro, salvo
  // bloqueio da página (espelha public.pode_gerir_rh no banco).
  if (def.group === 'RH') {
    const override = user.page_access?.[pageId];
    if (override !== undefined) return override;
    if (isUserSetorRh(user)) return true;
    return user.page_access?.rh === true;
  }

  // Módulo Facilities: administradores e o Adriano por padrão. O admin libera
  // ou bloqueia página a página pela Gestão de Acessos — também para outras
  // pessoas: liberar o hub `facilities` abre o módulo inteiro, salvo bloqueio
  // da página (espelha public.pode_gerir_facilities no banco).
  if (def.group === 'FACILITIES' || pageId.startsWith('facilities')) {
    const override = user.page_access?.[pageId];
    if (override !== undefined) return override;
    if (isUserAdriano(user)) return true;
    return user.page_access?.facilities === true;
  }

  // Módulo Financeiro: além dos papéis já configurados por página (comprador,
  // coordenador_suprimentos), libera todo o módulo para quem é dos setores
  // Financeiro/Contabilidade/Controladoria — aditivo, não substitui os
  // `defaultRoles` abaixo para quem estiver em outro setor.
  if (def.group === 'FINANCEIRO' && isUserSetorFinanceiro(user)) {
    const override = user.page_access?.[pageId];
    if (override !== undefined) return override;
    return true;
  }

  const override = user.page_access?.[pageId];
  if (override !== undefined && !def.alwaysAdmin) return override;

  // Aprovador de compras: libera tambem se o usuario tiver setores sob aprovacao
  if (pageId === 'sol_aprovacoes' && (user.aprovador_setores?.length ?? 0) > 0) {
    return true;
  }

  // Pendências: quem tem pendência a tratar — o Almoxarifado (baixa das
  // retiradas sem saldo), os aprovadores de setor, quem vê o Processamento de NF
  // e quem foi indicado para avaliar um fornecedor (Ava. Fornecedor).
  if (pageId === 'geral_pendencias' && (
    isUserSetorAlmoxarifado(user)
    || (user.aprovador_setores?.length ?? 0) > 0
    || (user.sup_aval_indicacoes_pendentes ?? 0) > 0
    || canAccessPage(user, 'sup_pendencias_processamento')
    || canAccessPage(user, 'alm_contingencias'))) {
    return true;
  }

  if (def.defaultRoles === '*') return true;
  if (!def.defaultRoles || def.defaultRoles.length === 0) return false;
  return def.defaultRoles.some(r => user.roles.includes(r));
}

/**
 * Determina se o usuário possui o perfil visualizador (e não é admin).
 */
export function isUserVisualizador(user: Profile): boolean {
  return user.roles.includes('visualizador') && !user.roles.includes('admin');
}

/**
 * Verifica se o colaborador pertence aos setores mapeados para um determinado formulário.
 */
export function userBelongsToSector(
  user: Profile,
  setoresConfig?: { ids?: string[]; keywords?: string[] },
  customSectors?: Sector[]
): boolean {
  const secId = user.sector_id || (user as any).setor_id;
  if (!setoresConfig || !secId) return false;
  if (setoresConfig.ids && setoresConfig.ids.includes(secId)) {
    return true;
  }
  if (setoresConfig.keywords && setoresConfig.keywords.length > 0) {
    const list = customSectors || INITIAL_SECTORS;
    const s = list.find(sec => sec.id === secId);
    if (s && s.name) {
      const lower = s.name.toLowerCase();
      if (setoresConfig.keywords.some(k => lower.includes(k.toLowerCase()))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Avalia se o usuário tem permissão para acessar um formulário específico.
 *
 * Regras:
 * 1. O ISP exige perfil ativo da Segurança ou administrador ativo de qualquer setor.
 *    Os demais formulários concedem acesso total ao administrador.
 * 2. O usuário precisa ter acesso à página geral "Formulários".
 * 3. Override individual do admin em `user.page_access[formId]` tem a maior prioridade.
 * 4. Override no grupo pai (`user.page_access['form_' + grupoId]`): se for false, bloqueia o form (a menos que haja override positivo específico).
 * 5. Se o usuário for VISUALIZADOR:
 *    - O RID (`form_ssma_rid`) é o único formulário liberado para todos por padrão.
 *    - Formulários do seu próprio setor (ex: almoxarifado -> formulários do almoxarifado) são liberados.
 *    - Formulários de outros setores permanecem bloqueados (exceto se houver override do admin).
 * 6. Para os demais perfis (solicitante, requisitante, gestor, comprador, etc.):
 *    - RID é liberado para todos.
 *    - Formulários do seu setor são liberados.
 *    - Se o grupo macro estiver liberado e a role estiver permitida, tem acesso.
 */
export function canAccessForm(user: Profile, formId: string, customSectors?: Sector[]): boolean {
  if (formularioExclusivoSeguranca(formId)) {
    if (user.status !== 'ativo') return false;
    if (user.roles.includes('admin')) return true;
    return user.sector_id === '13' && user.page_access?.formularios !== false &&
      (user.page_access?.[formId] ?? user.page_access?.form_ssma ?? true);
  }
  if (user.roles.includes('admin')) return true;
  if (!canAccessPage(user, 'formularios')) return false;

  const formDef = FORMULARIOS_DETALHADOS.find(f => f.id === formId);
  if (!formDef) {
    return canAccessPage(user, formId);
  }

  // 1. Override explícito no próprio formulário
  const overrideForm = user.page_access?.[formDef.id];
  if (overrideForm !== undefined) return overrideForm;

  // 2. Override explícito no grupo macro correspondente (ex: form_ssma, form_portaria, etc.)
  const macroSubId = `form_${formDef.grupoId}`;
  const overrideGrupo = user.page_access?.[macroSubId];
  if (overrideGrupo === false) return false;

  // 3. Regra para perfil VISUALIZADOR:
  if (isUserVisualizador(user)) {
    // RID é liberado universalmente para qualquer usuário
    if (formDef.universalParaVisualizador) return true;

    // Se pertencer ao setor do formulário (ex: visualizador do almoxarifado acessa forms do almoxarifado)
    if (userBelongsToSector(user, formDef.setores, customSectors)) return true;

    // Se o grupo foi expressamente liberado pelo admin por override
    if (overrideGrupo === true) return true;

    // Formulários de outros setores são bloqueados por padrão para visualizadores
    return false;
  }

  // 4. Se o grupo foi liberado expressamente pelo admin
  if (overrideGrupo === true) return true;

  // 5. Demais perfis (não-visualizadores):
  if (formDef.universalParaVisualizador) return true;
  if (userBelongsToSector(user, formDef.setores, customSectors)) return true;
  if (formDef.defaultRoles === '*') return true;
  if (formDef.defaultRoles.some(r => user.roles.includes(r))) return true;

  // Fallback padrão do grupo
  const subGrupo = FORMULARIO_SUBPERMISSOES.find(s => s.grupoId === formDef.grupoId);
  if (subGrupo) {
    if (subGrupo.defaultRoles === '*') return true;
    if (Array.isArray(subGrupo.defaultRoles) && subGrupo.defaultRoles.some(r => user.roles.includes(r))) {
      return true;
    }
  }

  return false;
}

/**
 * Avalia se o usuário pode ver/acessar um grupo específico de formulários no Hub.
 *
 * Regras:
 * - Admin sempre tem acesso.
 * - Deve ter acesso ao módulo geral de Formulários.
 * - Se houver qualquer formulário individual deste grupo liberado para o colaborador, o grupo é visível.
 * - Se o grupo foi bloqueado explicitamente por override em `user.page_access`, só exibe se houver form individual liberado.
 * - Para visualizadores: só vê o grupo se tiver acesso a pelo menos um formulário daquele grupo
 *   (ex: SSMA sempre visível por conta do RID; Almoxarifado visível se for do setor Almoxarifado).
 * - Para outros perfis: respeita as permissões padrão do grupo.
 */
export function canAccessFormGroup(user: Profile, grupoId: string, customSectors?: Sector[]): boolean {
  if (user.roles.includes('admin')) return true;
  if (!canAccessPage(user, 'formularios')) return false;

  const sub = FORMULARIO_SUBPERMISSOES.find(s => s.grupoId === grupoId);
  const macroId = sub ? sub.id : `form_${grupoId}`;
  const formsDoGrupo = FORMULARIOS_DETALHADOS.filter(f => f.grupoId === grupoId);
  if (grupoId === 'ssma' && formsDoGrupo.some(f => formularioExclusivoSeguranca(f.id) && canAccessForm(user, f.id))) return true;

  // Se houver algum formulário individual deste grupo com liberação explícita
  const temFormComOverrideAtivo = formsDoGrupo.some(f => user.page_access?.[f.id] === true);
  if (temFormComOverrideAtivo) return true;

  const override = user.page_access?.[macroId];
  if (override !== undefined) {
    if (!override) return false;
    return true;
  }

  // Compatibilidade com flag legada rh_ase_hora_extra se existir
  if (grupoId === 'rh' && user.page_access?.['rh_ase_hora_extra'] !== undefined) {
    return user.page_access['rh_ase_hora_extra'];
  }

  // Regra especial para visualizadores: exibe o grupo se pelo menos um formulário do grupo estiver acessível
  if (isUserVisualizador(user)) {
    return formsDoGrupo.some(f => canAccessForm(user, f.id, customSectors));
  }

  // Se não houver override explícito, respeita as roles padrão da subpermissão
  if (!sub) return true;
  if (sub.defaultRoles === '*') return true;
  return sub.defaultRoles.some(r => user.roles.includes(r));
}

/**
 * Determina se o usuário pode visualizar todas as solicitações de ASE na lista ou apenas as que ele mesmo criou.
 * - Admin, gestor e coordenador_suprimentos veem todas por padrão.
 * - Usuários comuns (requisitante, etc.) veem apenas as próprias por padrão.
 * - Override em `user.page_access['rh_ase_ver_todas']` tem precedência absoluta.
 */
export function canViewAllAse(user: Profile): boolean {
  if (user.roles.includes('admin')) return true;
  const override = user.page_access?.['rh_ase_ver_todas'];
  if (override !== undefined) return override;
  return user.roles.some(r => ['gestor', 'coordenador_suprimentos'].includes(r));
}

/**
 * Determina quem enxerga o relatório gerencial de ASE (horas extras, transporte
 * e refeição consolidados).
 *
 * O relatório cruza dados de pessoal do efetivo inteiro, então não acompanha o
 * formulário: quem só preenche ASE não o vê. Fica com o administrador e com
 * quem tem o módulo RH liberado — o mesmo público das tabelas mestre de RH.
 */
export function canAccessAseRelatorio(user: Profile): boolean {
  if (user.roles.includes('admin')) return true;
  return canAccessPage(user, 'rh');
}

/**
 * Determina se o usuário pode editar/alterar um registro de desvio RID.
 * Regra: todos os usuários podem ver todas as RIDs, mas editar apenas as que ele próprio criou.
 * Administradores e usuários com override 'ssma_rid_editar_todas' podem editar qualquer RID.
 */
export function canEditDesvioRid(
  user: Profile,
  desvio: { criado_por?: string | null; matricula_informante?: string | null }
): boolean {
  if (user.roles.includes('admin')) return true;
  const override = user.page_access?.['ssma_rid_editar_todas'];
  if (override !== undefined) {
    if (override) return true;
    return !!(desvio.criado_por && desvio.criado_por === user.id);
  }
  // Padrão: autor do registro
  if (desvio.criado_por && desvio.criado_por === user.id) return true;
  // Compatibilidade com registros legados
  if (
    !desvio.criado_por &&
    desvio.matricula_informante &&
    (user as any).matricula &&
    desvio.matricula_informante === (user as any).matricula
  ) {
    return true;
  }
  return false;
}

/**
 * Determina se o usuário pode excluir ou restaurar um registro de desvio RID.
 */
export function canDeleteDesvioRid(
  user: Profile,
  desvio: { criado_por?: string | null }
): boolean {
  if (user.roles.includes('admin')) return true;
  const override = user.page_access?.['ssma_rid_editar_todas'];
  if (override) return true;
  return !!(desvio.criado_por && desvio.criado_por === user.id);
}

export function pageIdForPath(path: string): string | undefined {
  return PAGES.find(p => p.path === path)?.id;
}

/** Título padrão do documento, o mesmo do index.html. */
export const TITULO_APP = 'SISTEN — Sistema de Informação | Torres Eólicas do Nordeste';

/**
 * Título da aba do navegador para a rota: "Compras · SISTEN".
 *
 * Antes toda aba se chamava igual, e quem trabalha com várias abertas (o menu
 * oferece "abrir em nova aba") não sabia qual era qual. Histórico e favoritos
 * também ficavam todos com o mesmo nome. Início e rota desconhecida usam o
 * título completo do app.
 */
export function tituloAba(path: string): string {
  if (path === '/') return TITULO_APP;
  // Formulários (/formularios/...) moram em FORMULARIOS_DETALHADOS, não em PAGES.
  const rotulo = PAGES.find(p => p.path === path)?.label
    ?? FORMULARIOS_DETALHADOS.find(f => f.path === path)?.label;
  return rotulo ? `${rotulo} · SISTEN` : TITULO_APP;
}

/**
 * Ordem dos módulos no menu lateral.
 *
 * Mora aqui, e não no Sidebar, porque é a mesma fonte da verdade das páginas:
 * quando essa lista vivia dentro do componente, um módulo novo em `PAGES`
 * simplesmente não aparecia no menu, sem erro nenhum. O teste
 * `pages.test.ts` garante que todo grupo de `PAGES` esteja listado.
 */
export const GROUP_ORDER = [
  'GERAL', 'SOLICITAÇÕES', 'DEMANDAS', 'SUPRIMENTOS', 'ALMOXARIFADO', 'PLANEJAMENTO', 'PRODUÇÃO', 'QUALIDADE', 'FACILITIES', 'RH',
  'SSMA', 'FINANCEIRO', 'HELPDESK', 'ADMINISTRAÇÃO',
] as const;

export function getPageGroups(): { group: string; pages: PageDef[] }[] {
  const groups: { group: string; pages: PageDef[] }[] = [];
  for (const entry of ALL_ENTRIES) {
    let g = groups.find(x => x.group === entry.group);
    if (!g) { g = { group: entry.group, pages: [] }; groups.push(g); }
    g.pages.push(entry);
  }
  return groups;
}
