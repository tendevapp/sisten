/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Suprimentos › Ava. Fornecedor — acesso ao banco.
 *
 * Códigos OCF-DDMMYY-NN (ocorrências) e AVF-DDMMYY-NN (FRM.SUP-0005) saem do
 * trigger `sup_aval_antes_gravar`, com índice reiniciado por mês — o registro
 * que entra pela fila offline ganha o código quando chega ao servidor.
 * Regras puras em `avaliacaoFornecedores.ts`.
 */

import { supabase } from '../db/supabaseClient';
import { consultarCnpj } from './cnpjLookup';
import { ehRespostaOffline } from './offline/configFormularios';
import {
  limparPlanoDesenvolvimento,
  type ClasseFornecedor,
  type DecisaoFrm,
  type ItemOcorrencia,
  type ItemPlanoDesenvolvimento,
  type LinhaPainel,
  type RefPendencia,
  type RespostasFrm,
  type SegmentoFornecedor,
  type TipoAvaliacaoFrm,
} from './avaliacaoFornecedores';

const tabOc = () => (supabase.from as any)('sup_aval_ocorrencias');
const tabFrm = () => (supabase.from as any)('sup_aval_frm');
const tabDisp = () => (supabase.from as any)('sup_aval_sugestoes_dispensadas');
const rpc = (nome: string, args: Record<string, unknown>) => (supabase.rpc as any)(nome, args);

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface FornecedorOpcao {
  fornecedor_codigo: string | null;
  fornecedor_nome: string;
  cnpj: string | null;
  pedidos?: number;
  ultimo_pedido?: string | null;
  contratos?: number;
  segmento?: SegmentoFornecedor;
}

export interface PedidoFornecedor {
  nro_pedido: string;
  data_pedido: string | null;
  fornecedor_codigo: string | null;
  fornecedor_nome: string | null;
  cnpj: string | null;
  itens: number;
  valor: number;
  resumo: string | null;
  comprador: string | null;
}

export interface RegistroOcorrencia {
  id: string;
  codigo: string | null;
  data_registro: string;
  fornecedor_codigo: string | null;
  fornecedor_nome: string;
  fornecedor_cnpj: string | null;
  nro_pedido: string | null;
  nota_fiscal: string | null;
  material_resumo: string | null;
  estrelas: number | null;
  ocorrencias: ItemOcorrencia[];
  impactos: string[];
  acoes: string[];
  acao_descricao: string | null;
  recomendacao: string | null;
  origem: 'MANUAL' | 'PENDENCIAS';
  origem_refs: string[];
  criado_por: string | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
}

export type NovoRegistroOcorrencia = Omit<
  RegistroOcorrencia,
  'id' | 'codigo' | 'criado_por' | 'criado_por_nome' | 'created_at' | 'updated_at'
>;

export interface AvaliacaoFrm {
  id: string;
  codigo: string | null;
  data_avaliacao: string;
  periodo_meses: number;
  tipo: TipoAvaliacaoFrm;
  fornecedor_codigo: string | null;
  fornecedor_nome: string;
  fornecedor_cnpj: string | null;
  respostas: RespostasFrm;
  justificativas: Record<string, string>;
  notas_criterio: Record<string, number>;
  nota_final: number;
  classificacao: string;
  decisao: DecisaoFrm;
  justificativa_final: string | null;
  plano_desenvolvimento?: ItemPlanoDesenvolvimento[];
  resp_avaliacao: string | null;
  resumo_periodo: ResumoPeriodoFrm;
  criado_por: string | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResumoPeriodoFrm {
  inicio?: string;
  fim?: string;
  pedidos?: number;
  itens?: number;
  valor?: number;
  otd?: number | null;
  registros?: number;
  ocorrencias?: number;
  por_categoria?: Record<string, number>;
}

export type NovaAvaliacaoFrm = Omit<
  AvaliacaoFrm,
  'id' | 'codigo' | 'criado_por' | 'criado_por_nome' | 'created_at' | 'updated_at'
>;

export interface SugestaoRegistro {
  nro_pedido: string;
  fornecedor_codigo: string | null;
  fornecedor_nome: string | null;
  comprador_id: string | null;
  comprador_nome: string | null;
  data: string;
  refs: RefPendencia[];
}

// ---------------------------------------------------------------------------
// Fornecedores e pedidos (ZL0132)
// ---------------------------------------------------------------------------

export async function buscarFornecedores(termo: string): Promise<FornecedorOpcao[]> {
  const { data, error } = await rpc('sup_aval_buscar_fornecedores', { p_termo: termo, p_limite: 20 });
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(f => ({
    ...f,
    pedidos: Number(f.pedidos) || 0,
    contratos: Number(f.contratos) || 0,
    segmento: (f.segmento as SegmentoFornecedor) || 'MATERIAIS',
  })) as FornecedorOpcao[];
}

export async function listarPedidos(filtro: { fornecedorCodigo?: string | null; po?: string | null }): Promise<PedidoFornecedor[]> {
  if (!filtro.fornecedorCodigo && !filtro.po) return [];
  const { data, error } = await rpc('sup_aval_pedidos', {
    p_fornecedor_codigo: filtro.fornecedorCodigo || null,
    p_po: filtro.po || null,
  });
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(p => ({ ...p, itens: Number(p.itens) || 0, valor: Number(p.valor) || 0 }));
}

// ---------------------------------------------------------------------------
// Ocorrências
// ---------------------------------------------------------------------------

export async function listarRegistros(opcoes: { desde?: string; fornecedorCodigo?: string | null; fornecedorNome?: string | null } = {}): Promise<RegistroOcorrencia[]> {
  let q = tabOc().select('*').is('excluido_em', null);
  if (opcoes.desde) q = q.gte('data_registro', opcoes.desde);
  if (opcoes.fornecedorCodigo) q = q.eq('fornecedor_codigo', opcoes.fornecedorCodigo);
  else if (opcoes.fornecedorNome) q = q.ilike('fornecedor_nome', opcoes.fornecedorNome);
  const { data, error } = await q
    .order('data_registro', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return (data || []) as RegistroOcorrencia[];
}

function limparItens(itens: ItemOcorrencia[]): ItemOcorrencia[] {
  return itens.map(i => ({
    id: i.id,
    tipo: i.tipo,
    categoria: i.categoria,
    gravidade: i.gravidade,
    deteccao: i.deteccao,
    descricao: i.descricao.trim(),
    ref: i.ref || null,
  }));
}

export async function criarRegistro(input: NovoRegistroOcorrencia): Promise<RegistroOcorrencia> {
  const { data, error } = await tabOc()
    .insert({ ...input, id: crypto.randomUUID(), ocorrencias: limparItens(input.ocorrencias) })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as RegistroOcorrencia;
}

export async function atualizarRegistro(id: string, input: NovoRegistroOcorrencia): Promise<void> {
  const { error } = await tabOc().update({ ...input, ocorrencias: limparItens(input.ocorrencias) }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function excluirRegistro(id: string, por: string): Promise<void> {
  const { error } = await tabOc().update({ excluido_em: new Date().toISOString(), excluido_por: por }).eq('id', id);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Sugestões (pendências sem registro)
// ---------------------------------------------------------------------------

export async function listarSugestoes(dias = 120): Promise<SugestaoRegistro[]> {
  const { data, error } = await rpc('sup_aval_sugestoes', { p_dias: dias });
  if (error) throw new Error(error.message);
  return (data || []) as SugestaoRegistro[];
}

export async function dispensarSugestao(s: SugestaoRegistro, motivo: string, usuario: { id: string; name?: string | null }): Promise<void> {
  const linhas = s.refs.map(r => ({
    ref: r.ref,
    nro_pedido: s.nro_pedido,
    motivo: motivo.trim() || null,
    dispensado_por: usuario.id,
    dispensado_por_nome: usuario.name || null,
  }));
  const { error } = await tabDisp().upsert(linhas, { onConflict: 'ref', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// FRM.SUP-0005 (Materiais) e FRM.SUP-0003 (Serviços e Contratos)
// ---------------------------------------------------------------------------

function normalizarAvaliacaoFrm(raw: any): AvaliacaoFrm {
  return {
    ...raw,
    tipo: raw.tipo === 'SERVICOS' ? 'SERVICOS' : 'MATERIAIS',
    nota_final: Number(raw.nota_final),
    plano_desenvolvimento: Array.isArray(raw.plano_desenvolvimento) ? raw.plano_desenvolvimento : [],
  } as AvaliacaoFrm;
}

export async function listarAvaliacoesFrm(): Promise<AvaliacaoFrm[]> {
  const { data, error } = await tabFrm()
    .select('*')
    .is('excluido_em', null)
    .order('data_avaliacao', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(normalizarAvaliacaoFrm);
}

export async function criarAvaliacaoFrm(input: NovaAvaliacaoFrm): Promise<AvaliacaoFrm> {
  const payload = {
    ...input,
    id: crypto.randomUUID(),
    plano_desenvolvimento: limparPlanoDesenvolvimento(input.plano_desenvolvimento),
  };
  const { data, error } = await tabFrm().insert(payload).select().single();
  if (error) throw new Error(error.message);
  return normalizarAvaliacaoFrm(data);
}

export async function atualizarAvaliacaoFrm(id: string, input: NovaAvaliacaoFrm): Promise<void> {
  const payload = {
    ...input,
    plano_desenvolvimento: limparPlanoDesenvolvimento(input.plano_desenvolvimento),
  };
  const { error } = await tabFrm().update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function excluirAvaliacaoFrm(id: string, por: string): Promise<void> {
  const { error } = await tabFrm().update({ excluido_em: new Date().toISOString(), excluido_por: por }).eq('id', id);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------

export async function carregarPainel(
  inicio: string,
  fim: string,
  fornecedorCodigo?: string | null,
  tipo?: TipoAvaliacaoFrm | null,
): Promise<LinhaPainel[]> {
  const { data, error } = await rpc('sup_aval_painel', {
    p_inicio: inicio,
    p_fim: fim,
    p_fornecedor_codigo: fornecedorCodigo || null,
    p_tipo: tipo || null,
  });
  if (error) throw new Error(error.message);
  const n = (v: unknown) => Number(v) || 0;
  const optNum = (v: unknown) => (v == null ? null : Number(v));
  return ((data || []) as any[]).map(l => ({
    ...l,
    segmento: (l.segmento as SegmentoFornecedor) || 'MATERIAIS',
    pedidos: n(l.pedidos),
    itens: n(l.itens),
    valor: n(l.valor),
    pedidos_materiais: n(l.pedidos_materiais),
    valor_materiais: n(l.valor_materiais),
    pedidos_servicos: n(l.pedidos_servicos),
    valor_servicos: n(l.valor_servicos),
    contratos: n(l.contratos),
    itens_entregues: n(l.itens_entregues),
    itens_no_prazo: n(l.itens_no_prazo),
    registros: n(l.registros),
    ocorrencias: n(l.ocorrencias),
    pedidos_com_ocorrencia: n(l.pedidos_com_ocorrencia),
    estrelas_media: optNum(l.estrelas_media),
    frm_nota: optNum(l.frm_nota),
    frm_tipo: l.frm_tipo === 'SERVICOS' ? 'SERVICOS' : l.frm_tipo === 'MATERIAIS' ? 'MATERIAIS' : null,
    frm_mat_nota: optNum(l.frm_mat_nota),
    frm_srv_nota: optNum(l.frm_srv_nota),
    por_categoria: l.por_categoria || {},
    por_tipo: l.por_tipo || {},
  })) as LinhaPainel[];
}

// ---------------------------------------------------------------------------
// Ficha do fornecedor: o que foi comprado e o nome fantasia
// ---------------------------------------------------------------------------

/** Item de PO do fornecedor (linha da ZL0132), com a RM que o originou. */
export interface ItemCompradoFornecedor {
  nro_pedido: string;
  item: string | null;
  rm: string | null;
  data_pedido: string | null;
  material: string | null;
  descricao: string | null;
  qtd: number | null;
  unidade: string | null;
  valor: number;
  dt_remessa: string | null;
  data_migo: string | null;
  requisitante: string | null;
  servico: boolean;
}

/** Itens comprados no período pela data do PO; o servidor limita a 500. */
export async function listarItensFornecedor(
  fornecedorCodigo: string,
  inicio: string,
  fim: string,
): Promise<ItemCompradoFornecedor[]> {
  const { data, error } = await rpc('sup_aval_itens_fornecedor', {
    p_fornecedor_codigo: fornecedorCodigo,
    p_inicio: inicio,
    p_fim: fim,
  });
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(l => ({
    ...l,
    qtd: l.qtd == null ? null : Number(l.qtd),
    valor: Number(l.valor) || 0,
    servico: !!l.servico,
  }));
}

/** Nome fantasia do cadastro de contatos de fornecedores (por código SAP ou CNPJ). */
export async function buscarNomeFantasia(fornecedorCodigo: string | null, cnpj: string | null): Promise<string | null> {
  if (!fornecedorCodigo && !cnpj) return null;
  const { data, error } = await rpc('sup_aval_nome_fantasia', {
    p_fornecedor_codigo: fornecedorCodigo || null,
    p_cnpj: cnpj || null,
  });
  if (error) return null;
  return typeof data === 'string' && data.trim() ? data.trim() : null;
}

const CHAVE_CACHE_FANTASIA = 'sisten:fantasia-receita';
const VALIDADE_CACHE_FANTASIA = 30 * 24 * 3600 * 1000;

function lerCacheFantasia(): Record<string, { nome: string; em: number }> {
  try { return JSON.parse(localStorage.getItem(CHAVE_CACHE_FANTASIA) || '{}') || {}; } catch { return {}; }
}

/**
 * Nome fantasia para a ficha: primeiro o cadastro de contatos; sem ele, a base
 * da Receita pelo CNPJ (Edge Function `consultar-cnpj`). Só 1 em cada 7
 * fornecedores tem fantasia no cadastro. A resposta da Receita (inclusive "sem
 * fantasia") fica 30 dias no aparelho para não repetir a consulta a cada ficha.
 */
export async function nomeFantasiaFornecedor(
  fornecedorCodigo: string | null,
  cnpj: string | null,
): Promise<{ nome: string; fonte: 'cadastro' | 'receita' } | null> {
  const doCadastro = await buscarNomeFantasia(fornecedorCodigo, cnpj);
  if (doCadastro) return { nome: doCadastro, fonte: 'cadastro' };

  const digitos = (cnpj || '').replace(/\D/g, '');
  if (digitos.length !== 14) return null;
  const cache = lerCacheFantasia();
  const guardado = cache[digitos];
  if (guardado && Date.now() - guardado.em < VALIDADE_CACHE_FANTASIA) {
    return guardado.nome ? { nome: guardado.nome, fonte: 'receita' } : null;
  }
  try {
    const info = await consultarCnpj(digitos);
    const nome = (info.nomeFantasia || '').trim();
    try {
      localStorage.setItem(CHAVE_CACHE_FANTASIA, JSON.stringify({ ...lerCacheFantasia(), [digitos]: { nome, em: Date.now() } }));
    } catch { /* armazenamento cheio: só não guarda */ }
    return nome ? { nome, fonte: 'receita' } : null;
  } catch {
    return null; // sem rede ou Receita fora: a ficha segue sem fantasia
  }
}

// ---------------------------------------------------------------------------
// Indicar avaliador: o comprador pede a alguém (@) que responda o FRM
// ---------------------------------------------------------------------------

export type StatusIndicacao = 'pendente' | 'respondida' | 'cancelada';

export interface IndicacaoAvaliacao {
  id: string;
  tipo: TipoAvaliacaoFrm;
  fornecedor_codigo: string | null;
  fornecedor_nome: string;
  fornecedor_cnpj: string | null;
  periodo_meses: number;
  avaliador_id: string;
  avaliador_nome: string | null;
  mensagem: string | null;
  status: StatusIndicacao;
  frm_id: string | null;
  indicado_por: string | null;
  indicado_por_nome: string | null;
  created_at: string;
  respondida_em: string | null;
}

/** Item comprado mostrado ao avaliador: sem valores. */
export interface ItemIndicacao {
  nro_pedido: string;
  rm: string | null;
  data_pedido: string | null;
  material: string | null;
  descricao: string | null;
  qtd: number | null;
  unidade: string | null;
  requisitante: string | null;
  servico: boolean;
  data_migo: string | null;
}

const tabInd = () => (supabase.from as any)('sup_aval_indicacoes');

/** Cria um pedido por avaliador; devolve quantos eram novos (os já abertos só ganham o recado). */
export async function indicarAvaliadores(args: {
  fornecedor: FornecedorOpcao;
  tipo: TipoAvaliacaoFrm;
  periodoMeses: number;
  avaliadores: string[];
  mensagem?: string;
}): Promise<number> {
  const { data, error } = await rpc('sup_aval_indicar_avaliador', {
    p_fornecedor_codigo: args.fornecedor.fornecedor_codigo,
    p_fornecedor_nome: args.fornecedor.fornecedor_nome,
    p_fornecedor_cnpj: args.fornecedor.cnpj,
    p_tipo: args.tipo,
    p_periodo_meses: args.periodoMeses,
    p_avaliadores: args.avaliadores,
    p_mensagem: args.mensagem?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}

export async function cancelarIndicacao(id: string): Promise<void> {
  const { error } = await rpc('sup_aval_cancelar_indicacao', { p_id: id });
  if (error) throw new Error(error.message);
}

/** Pedidos de um fornecedor (visão do comprador) ou do avaliador logado. */
export async function listarIndicacoes(filtro: {
  fornecedorCodigo?: string | null;
  fornecedorNome?: string | null;
  avaliadorId?: string;
  status?: StatusIndicacao[];
}): Promise<IndicacaoAvaliacao[]> {
  let q = tabInd().select('*').order('created_at', { ascending: false }).limit(200);
  if (filtro.fornecedorCodigo) q = q.eq('fornecedor_codigo', filtro.fornecedorCodigo);
  else if (filtro.fornecedorNome) q = q.eq('fornecedor_nome', filtro.fornecedorNome);
  if (filtro.avaliadorId) q = q.eq('avaliador_id', filtro.avaliadorId);
  if (filtro.status?.length) q = q.in('status', filtro.status);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data || []) as IndicacaoAvaliacao[];
}

export async function listarItensIndicacao(indicacaoId: string): Promise<ItemIndicacao[]> {
  const { data, error } = await rpc('sup_aval_indicacao_itens', { p_indicacao_id: indicacaoId });
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(l => ({ ...l, qtd: l.qtd == null ? null : Number(l.qtd), servico: !!l.servico }));
}

/**
 * O avaliador indicado grava o FRM pela RPC (ele nem sempre é comprador, e a
 * RPC confere o pedido). Na fila offline a resposta volta sem código.
 */
export async function responderIndicacao(
  indicacaoId: string,
  dados: Record<string, unknown>,
): Promise<{ frm_id: string | null; codigo: string | null; offline: boolean }> {
  const { data, error } = await rpc('sup_aval_responder_indicacao', { p_indicacao_id: indicacaoId, p_dados: dados });
  if (error) throw new Error(error.message);
  const r = (data || {}) as { frm_id?: string | null; codigo?: string | null };
  return { frm_id: r.frm_id ?? null, codigo: r.codigo ?? null, offline: ehRespostaOffline(data) };
}

// ---------------------------------------------------------------------------
// Tipo do fornecedor A / B / C
// ---------------------------------------------------------------------------

export interface ClasseFornecedorInfo {
  fornecedor_codigo: string;
  /** O que vale: manual quando o comprador fixou, senão o automático. */
  classe: ClasseFornecedor;
  classe_auto: ClasseFornecedor | null;
  classe_manual: ClasseFornecedor | null;
  motivo_manual: string | null;
  itens_a: number;
  itens_b: number;
  itens_c: number;
  exemplo_a: string | null;
}

/** Tipo de cada fornecedor com compra no período (ou tipo fixado à mão), por código SAP. */
export async function carregarClasses(inicio: string, fim: string): Promise<Map<string, ClasseFornecedorInfo>> {
  const { data, error } = await rpc('sup_aval_classes', { p_inicio: inicio, p_fim: fim });
  if (error) throw new Error(error.message);
  const mapa = new Map<string, ClasseFornecedorInfo>();
  for (const l of (data || []) as any[]) {
    if (!l.fornecedor_codigo || !l.classe) continue;
    mapa.set(l.fornecedor_codigo, {
      ...l,
      itens_a: Number(l.itens_a) || 0,
      itens_b: Number(l.itens_b) || 0,
      itens_c: Number(l.itens_c) || 0,
    });
  }
  return mapa;
}

/** Fixa o tipo do fornecedor; `classe` nulo volta ao automático. */
export async function definirClasseFornecedor(
  fornecedorCodigo: string,
  classe: ClasseFornecedor | null,
  motivo?: string,
): Promise<void> {
  const { error } = await rpc('sup_aval_definir_classe', {
    p_fornecedor_codigo: fornecedorCodigo,
    p_classe: classe,
    p_motivo: motivo?.trim() || null,
  });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Solicitação de documentos (ISO / Termo de Compromisso) — Painel
// ---------------------------------------------------------------------------

const tabSolicDocs = () => (supabase.from as any)('sup_aval_solicitacoes_docs');

export interface SolicitacaoDocs {
  id: string;
  chave: string;
  fornecedor_codigo: string | null;
  fornecedor_nome: string;
  emails: string;
  assunto: string;
  enviado_por: string | null;
  enviado_por_nome: string | null;
  enviado_em: string;
}

/** Último envio por fornecedor (chave de `chaveSolicitacao`). */
export async function listarSolicitacoesDocs(): Promise<Map<string, SolicitacaoDocs>> {
  const mapa = new Map<string, SolicitacaoDocs>();
  // Paginado: o PostgREST corta em 1.000 linhas sem avisar.
  for (let de = 0; ; de += 1000) {
    const { data, error } = await tabSolicDocs()
      .select('id, chave, fornecedor_codigo, fornecedor_nome, emails, assunto, enviado_por, enviado_por_nome, enviado_em')
      .order('enviado_em', { ascending: false })
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    for (const s of (data || []) as SolicitacaoDocs[]) if (!mapa.has(s.chave)) mapa.set(s.chave, s);
    if (!data || data.length < 1000) break;
  }
  return mapa;
}

export async function registrarSolicitacoesDocs(
  linhas: Array<{ chave: string; fornecedor_codigo: string | null; fornecedor_nome: string; cnpj: string | null; emails: string[] }>,
  assunto: string,
  usuario: { id: string; name?: string | null },
): Promise<void> {
  if (!linhas.length) return;
  const { error } = await tabSolicDocs().insert(linhas.map(l => ({
    chave: l.chave,
    fornecedor_codigo: l.fornecedor_codigo,
    fornecedor_nome: l.fornecedor_nome,
    cnpj: l.cnpj,
    emails: l.emails.join('; '),
    assunto,
    enviado_por: usuario.id,
    enviado_por_nome: usuario.name || null,
  })));
  if (error) throw new Error(error.message);
}

/** Desfaz a marca de envio (abriu o Outlook mas não mandou). */
export async function excluirSolicitacaoDocs(id: string): Promise<void> {
  const { error } = await tabSolicDocs().delete().eq('id', id);
  if (error) throw new Error(error.message);
}
