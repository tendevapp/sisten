/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo Portaria — API Supabase para os 5 formulários operacionais:
 * 1. Controle de Entrada de Equipamentos de Terceiros (FRM.SGP-0011)
 * 2. Registro de Chegada de Transportes (FRM.SGP-0009)
 * 3. Controle de Chegada e Saída de Carretas de Chapas (FRM.SGP-0020)
 * 4. Relatório de Portaria e Ocorrências (FRM.SGP-0010)
 * 5. Briefing de Segurança & Lista de Presença (FRM.SGP-0013)
 */

import { supabase } from '../db/supabaseClient';
import { buscarTudo } from './buscarTudo';
import { comprimirImagemUpload } from './imageCompression';
import { aceitaEntregaMaterial } from './portariaFotosOcorrencia';
import { montarTesteBafometroPortaria, type PessoaParaBafometro } from './alcoolemiaLocal';
import { faltaImagemAssinatura, mesclarAssinaturas, semApagarAssinatura } from './alcoolemiaAssinatura';
import type {
  PortAlcoolemiaResultado,
  PortAlcoolemiaFoto,
  PortAlcoolemiaTeste,
  PortAlcoolemiaVinculo,
  PortBriefingParticipante,
  PortBriefingSessao,
  PortBriefingStatus,
  PortBriefingTipo,
  PortCarretaStatus,
  PortControleCarreta,
  PortControleEquipamento,
  PortEquipamentoStatus,
  PortItemConferido,
  PortLocalSetor,
  PortMaterialSeguranca,
  PortPassagemPlantao,
  PortPassagemPlantaoStatus,
  PortPessoaVeiculoHistorico,
  PortRegistroTransporte,
  PortRelatorioOcorrencia,
  PortRelatorioPortaria,
  PortRelatorioStatus,
  PortSeveridade,
  PortTipoRegistroOcorrencia,
  PortTransporteStatus,
  PortTurno,
  PortVigilante,
} from '../types';
import { gerarCodigoFormulario, proximoIndiceCodigo } from './codigosFormulario';
import { apenasVigentes, marcarExcluido, marcarRestaurado, semExcluidos } from './softDelete';
import { destinoDoLancamento } from './passagemPlantao';
import { padronizarEmpresaTransporte } from './relatorioChegadasTransporte';
import {
  consolidarMotoristasPortaria,
  enriquecerDocsTransportesAnteriores,
  type MotoristaSalvoPortaria,
  type RegistroAlcoolemiaMotoristaRow,
  type RegistroTransporteMotoristaRow,
} from './motoristasPortaria';

export function formatarDataDDMMAA(dataISO?: string | null): string {
  if (!dataISO || !/^\d{4}-\d{2}-\d{2}$/.test(dataISO)) {
    const agora = new Date();
    const d = String(agora.getDate()).padStart(2, '0');
    const m = String(agora.getMonth() + 1).padStart(2, '0');
    const a = String(agora.getFullYear()).slice(-2);
    return `${d}${m}${a}`;
  }
  const [y, m, d] = dataISO.split('-');
  return `${d}${m}${y.slice(-2)}`;
}

export function gerarProtocolo(prefixo: string, dataISO?: string | null, extra?: string | number | null): string {
  const ddmmaa = formatarDataDDMMAA(dataISO);
  const pref = prefixo.toUpperCase();
  if (extra !== null && extra !== undefined && extra !== '') {
    const ext = typeof extra === 'number' ? String(extra).padStart(2, '0') : String(extra).toUpperCase();
    return `${pref}-${ddmmaa}-${ext}`;
  }
  const sufixo = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${pref}-${ddmmaa}-${sufixo}`;
}

/**
 * Insere um registro cujo `numero_protocolo` pode ter sido montado de forma
 * determinística (prefixo-data-placa/turno, via `gerarProtocolo` com `extra`)
 * — e por isso colide com a constraint UNIQUE quando o mesmo veículo ou turno
 * já gerou protocolo igual no mesmo dia (ex.: caminhão que entra duas vezes).
 * Tenta com o protocolo proposto; se a constraint rejeitar, regenera sem o
 * sufixo determinístico (`gerarProtocolo` sem `extra` cai no sufixo
 * aleatório) e tenta de novo, até 3 vezes.
 */
async function inserirComProtocoloUnico<T>(
  inserir: (numeroProtocolo: string) => PromiseLike<{ data: T | null; error: { code?: string; message: string } | null }>,
  protocoloInicial: string,
  prefixo: string,
  dataISO: string,
): Promise<T> {
  let protocolo = protocoloInicial;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { data, error } = await inserir(protocolo);
    if (!error) return data as T;
    const duplicado = error.code === '23505' && /numero_protocolo/.test(error.message);
    if (!duplicado || tentativa === 2) throw new Error(error.message);
    protocolo = gerarProtocolo(prefixo, dataISO);
  }
  throw new Error('Falha ao gerar protocolo único.');
}

export function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function horaAgora(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function sugerirTurno(): PortTurno {
  const h = new Date().getHours();
  if (h >= 6 && h < 14) return 'MANHA';
  if (h >= 14 && h < 22) return 'TARDE';
  return 'NOITE';
}

// =====================================================================
// 1. CONTROLE DE EQUIPAMENTO E FERRAMENTAS DE TERCEIROS (FRM.SGP-0011)
// =====================================================================

const BUCKET_EQUIPAMENTOS = 'port-equipamentos';

/** Comprime via comprimirImagemUpload e sobe fotos para `<equipamentoId>/...`. */
export async function subirFotosEquipamento(
  equipamentoId: string,
  arquivos: File[],
): Promise<{ ok: PortAlcoolemiaFoto[]; falhas: number }> {
  const ok: PortAlcoolemiaFoto[] = [];
  let falhas = 0;
  for (const file of arquivos) {
    try {
      const blob = await comprimirImagemUpload(file);
      const ehJpeg = blob !== file;
      const extensao = ehJpeg ? 'jpg' : (file.name.split('.').pop() || 'jpg').toLowerCase();
      const fotoId = Math.random().toString(36).substring(2, 9);
      const path = `${equipamentoId}/${fotoId}.${extensao}`;
      const mime = ehJpeg ? 'image/jpeg' : file.type;
      const { error } = await supabase.storage.from(BUCKET_EQUIPAMENTOS).upload(path, blob, { contentType: mime, upsert: false });
      if (error) throw new Error(error.message);
      ok.push({ id: fotoId, path, name: file.name, size: blob.size, mime_type: mime, created_at: new Date().toISOString() });
    } catch (err) {
      console.warn('Falha no upload de foto do equipamento:', err);
      falhas++;
    }
  }
  return { ok, falhas };
}

/** URLs assinadas (24 h) em lote para as fotos dos equipamentos listados. */
export async function assinarFotosEquipamentos(
  itens: PortControleEquipamento[],
): Promise<PortControleEquipamento[]> {
  const paths = itens.flatMap((it) => (it.fotos || []).map((f) => f.path)).filter(Boolean);
  if (paths.length === 0) return itens;
  const urls: Record<string, string> = {};
  try {
    const { data } = await supabase.storage.from(BUCKET_EQUIPAMENTOS).createSignedUrls(paths, 60 * 60 * 24);
    (data || []).forEach((item) => { if (item.path && item.signedUrl) urls[item.path] = item.signedUrl; });
  } catch (err) {
    console.warn('Erro ao assinar fotos dos equipamentos:', err);
  }
  return itens.map((it) => (it.fotos?.length
    ? { ...it, fotos: it.fotos.map((f) => ({ ...f, preview_url: urls[f.path] || '' })) }
    : it));
}

/** Remove fotos do Storage (usado em limpeza de erro ou exclusao). */
export async function removerFotosEquipamento(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await supabase.storage.from(BUCKET_EQUIPAMENTOS).remove(paths);
  if (error) console.warn('Fotos removidas do equipamento ficaram no Storage:', error.message);
}

export async function listarEquipamentos(filtros?: {
  status?: PortEquipamentoStatus | 'TODOS';
  termoBusca?: string;
  dataInicio?: string;
  dataFim?: string;
  incluirExcluidos?: boolean;
}): Promise<PortControleEquipamento[]> {
  let query = supabase
    .from('port_controle_equipamentos')
    .select('*')
    .order('data_entrada', { ascending: false })
    .order('created_at', { ascending: false });

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.status && filtros.status !== 'TODOS') {
    query = query.eq('status', filtros.status);
  }
  if (filtros?.dataInicio) {
    query = query.gte('data_entrada', filtros.dataInicio);
  }
  if (filtros?.dataFim) {
    query = query.lte('data_entrada', filtros.dataFim);
  }
  if (filtros?.termoBusca) {
    const t = filtros.termoBusca.trim();
    query = query.or(`nome_empresa.ilike.%${t}%,funcionario.ilike.%${t}%,descricao_materiais.ilike.%${t}%,numero_protocolo.ilike.%${t}%`);
  }

  const { data, error } = await query.limit(300);
  if (error) throw new Error(error.message);
  return assinarFotosEquipamentos((data || []) as PortControleEquipamento[]);
}

export async function criarEquipamento(dados: Partial<PortControleEquipamento>): Promise<PortControleEquipamento> {
  const dataEntrada = dados.data_entrada || hojeISO();
  const payload = {
    ...(dados.id ? { id: dados.id } : {}),
    codigo_formulario: 'FRM.SGP-0011',
    numero_protocolo: dados.numero_protocolo || gerarProtocolo('EQP', dataEntrada),
    data_entrada: dataEntrada,
    data_saida: dados.data_saida || null,
    hora_entrada: dados.hora_entrada || horaAgora(),
    hora_saida: dados.hora_saida || null,
    nome_empresa: dados.nome_empresa || '',
    funcionario: dados.funcionario || '',
    descricao_materiais: dados.descricao_materiais || '',
    responsavel: dados.responsavel || null,
    vigilante_entrada: dados.vigilante_entrada || '',
    vigilante_saida: dados.vigilante_saida || null,
    status: dados.status || 'NO_PATIO',
    observacoes: dados.observacoes || null,
    fotos: semUrlFotos(dados.fotos),
    assinatura_responsavel: dados.assinatura_responsavel || null,
    assinatura_responsavel_em: dados.assinatura_responsavel ? (dados.assinatura_responsavel_em || new Date().toISOString()) : null,
    criado_por: dados.criado_por || null,
  };

  const { data, error } = await (supabase as any)
    .from('port_controle_equipamentos')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortControleEquipamento;
}

export async function atualizarEquipamento(id: string, dados: Partial<PortControleEquipamento>): Promise<PortControleEquipamento> {
  const { data, error } = await (supabase as any)
    .from('port_controle_equipamentos')
    .update({
      ...dados,
      ...(dados.fotos ? { fotos: semUrlFotos(dados.fotos) } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortControleEquipamento;
}

export async function registrarSaidaEquipamento(
  id: string,
  params: { vigilante_saida: string; data_saida?: string; hora_saida?: string; observacoes?: string }
): Promise<PortControleEquipamento> {
  return atualizarEquipamento(id, {
    status: 'DEVOLVIDO',
    data_saida: params.data_saida || hojeISO(),
    hora_saida: params.hora_saida || horaAgora(),
    vigilante_saida: params.vigilante_saida,
    ...(params.observacoes ? { observacoes: params.observacoes } : {}),
  });
}

export async function excluirEquipamento(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_controle_equipamentos')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function restaurarEquipamento(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_controle_equipamentos')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// =====================================================================
// 2. REGISTRO DE CHEGADA DE TRANSPORTES (FRM.SGP-0009)
// =====================================================================

export async function listarTransportes(filtros?: {
  data?: string;
  dataInicio?: string;
  dataFim?: string;
  turno?: PortTurno | 'TODOS';
  status?: PortTransporteStatus | 'TODOS';
  termoBusca?: string;
  incluirExcluidos?: boolean;
}): Promise<PortRegistroTransporte[]> {
  let query = supabase
    .from('port_registro_transportes')
    .select('*')
    .order('data', { ascending: false })
    .order('hora_chegada', { ascending: false });

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.data) {
    query = query.eq('data', filtros.data);
  }
  if (filtros?.dataInicio) {
    query = query.gte('data', filtros.dataInicio);
  }
  if (filtros?.dataFim) {
    query = query.lte('data', filtros.dataFim);
  }
  if (filtros?.turno && filtros.turno !== 'TODOS') {
    query = query.eq('turno', filtros.turno);
  }
  if (filtros?.status && filtros.status !== 'TODOS') {
    query = query.eq('status', filtros.status);
  }
  if (filtros?.termoBusca) {
    const t = filtros.termoBusca.trim();
    query = query.or(`placa.ilike.%${t}%,empresa.ilike.%${t}%,motorista.ilike.%${t}%,veiculo.ilike.%${t}%`);
  }

  const { data, error } = await query.limit(1000);
  if (error) throw new Error(error.message);
  return ((data || []) as PortRegistroTransporte[]).map((r) => ({
    ...r,
    empresa: padronizarEmpresaTransporte(r.empresa),
  }));
}

// Campos de texto livre dos transportes gravados sempre em MAIÚSCULO
// (padronização da escrita). `veiculo` fica de fora: é valor de <select>
// ('Van', 'Ônibus'...) e precisa casar com as opções.
const CAMPOS_TEXTO_TRANSPORTE = ['vigilante', 'placa', 'empresa', 'motorista', 'rota', 'ocupacao', 'observacoes'] as const;

function normalizarTextoTransporte<T extends Record<string, any>>(dados: T): T {
  const out: Record<string, any> = { ...dados };
  for (const campo of CAMPOS_TEXTO_TRANSPORTE) {
    if (typeof out[campo] === 'string') {
      const bruto = out[campo].toUpperCase().trim();
      const v = campo === 'empresa' ? padronizarEmpresaTransporte(bruto) : bruto;
      out[campo] = v === '' ? (campo === 'placa' || campo === 'empresa' || campo === 'motorista' || campo === 'vigilante' ? '' : null) : v;
    }
  }
  return out as T;
}

export async function criarTransporte(dados: Partial<PortRegistroTransporte>): Promise<PortRegistroTransporte> {
  const dataRegistro = dados.data || hojeISO();
  const placaLimpa = dados.placa ? dados.placa.replace(/[^A-Za-z0-9]/g, '') : undefined;
  const protocoloInicial = dados.numero_protocolo || gerarProtocolo('TRP', dataRegistro, placaLimpa);

  // `rota` ainda não está no database.types gerado (migration pendente) —
  // cast alinhado ao padrão do arquivo para colunas fora dos tipos.
  return inserirComProtocoloUnico<PortRegistroTransporte>(
    (numero_protocolo) => (supabase as any)
      .from('port_registro_transportes')
      .insert(normalizarTextoTransporte({
        codigo_formulario: 'FRM.SGP-0009',
        numero_protocolo,
        data: dataRegistro,
        turno: dados.turno || sugerirTurno(),
        vigilante: dados.vigilante || '',
        veiculo: dados.veiculo || 'Van',
        placa: dados.placa || '',
        empresa: dados.empresa || '',
        hora_chegada: dados.hora_chegada || horaAgora(),
        hora_saida: dados.hora_saida || null,
        motorista: dados.motorista || '',
        motorista_doc_tipo: dados.motorista_documento ? (dados.motorista_doc_tipo || null) : null,
        motorista_documento: dados.motorista_documento?.trim() || null,
        rota: dados.rota || null,
        ocupacao: dados.ocupacao || null,
        observacoes: dados.observacoes || null,
        status: dados.status || 'NO_PATIO',
        criado_por: dados.criado_por || null,
      }))
      .select('*')
      .single(),
    protocoloInicial,
    'TRP',
    dataRegistro,
  );
}

export async function atualizarTransporte(id: string, dados: Partial<PortRegistroTransporte>): Promise<PortRegistroTransporte> {
  const { data, error } = await (supabase as any)
    .from('port_registro_transportes')
    .update({ ...normalizarTextoTransporte(dados), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortRegistroTransporte;
}

/**
 * Busca chegadas de transporte já lançadas que casem com o termo (placa,
 * empresa ou motorista), para preenchimento rápido do formulário. Deduplica
 * por placa+empresa+motorista, mantendo o lançamento mais recente.
 */
export async function buscarTransportesAnteriores(termo: string, limite = 8): Promise<PortRegistroTransporte[]> {
  const t = (termo || '').trim();
  if (t.length < 2) return [];
  const esc = t.replace(/[%,()]/g, ' ');

  const { data, error } = await supabase
    .from('port_registro_transportes')
    .select('*')
    .is('excluido_em', null)
    .or(`placa.ilike.%${esc}%,empresa.ilike.%${esc}%,motorista.ilike.%${esc}%`)
    .order('created_at', { ascending: false })
    .limit(40);

  if (error) throw new Error(error.message);

  const todos = ((data || []) as PortRegistroTransporte[]).map((r) => ({
    ...r,
    empresa: padronizarEmpresaTransporte(r.empresa),
  }));
  const vistos = new Set<string>();
  const unicos: PortRegistroTransporte[] = [];
  for (const r of todos) {
    const chave = `${r.placa}|${r.empresa}|${r.motorista}`.toUpperCase();
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    unicos.push(r);
    if (unicos.length >= limite) break;
  }
  return enriquecerDocsTransportesAnteriores(todos, unicos);
}

/**
 * Consolida motoristas/terceiros e seus documentos (CNH/CPF) a partir dos
 * lancamentos ja salvos em Chegada de Transportes e Teste de Alcoolemia (PJ).
 */
export async function buscarMotoristasPortaria(limite = 300): Promise<MotoristaSalvoPortaria[]> {
  const [respTransp, respAlc] = await Promise.all([
    (supabase as any)
      .from('port_registro_transportes')
      .select('motorista, motorista_doc_tipo, motorista_documento, empresa, data, created_at')
      .is('excluido_em', null)
      .order('created_at', { ascending: false })
      .limit(limite),
    supabase
      .from('port_alcoolemia_testes')
      .select('nome, documento, empresa, cargo_funcao, setor_area, data, created_at')
      .eq('tipo_vinculo', 'PJ')
      .is('excluido_em', null)
      .order('created_at', { ascending: false })
      .limit(limite),
  ]);

  if (respTransp.error) throw new Error(respTransp.error.message);
  if (respAlc.error) throw new Error(respAlc.error.message);

  return consolidarMotoristasPortaria(
    (respTransp.data || []) as RegistroTransporteMotoristaRow[],
    (respAlc.data || []) as RegistroAlcoolemiaMotoristaRow[],
  );
}

/**
 * Valores já digitados num campo de texto livre de qualquer formulário da
 * Portaria (ex.: "ocupacao" do transporte, "nome_empresa" do equipamento), do
 * mais recente para o mais antigo, sem repetir — vira opção de preenchimento
 * rápido (datalist) em vez do vigilante redigitar o mesmo texto toda hora.
 * Assume a mesma convenção de soft delete de todo `listar*` deste arquivo
 * (`excluido_em is null`) — não use para tabela sem essa coluna.
 */
export async function buscarHistoricoCampoPortaria(
  tabela: string,
  campo: string,
  limite = 30,
): Promise<string[]> {
  // Cast por causa de `tabela`/`campo` dinâmicos — não dá pra tipar contra o
  // schema gerado sem um union type por tabela, o que tiraria a reutilização
  // que é a razão de existir desta função.
  const { data, error } = await (supabase as any)
    .from(tabela)
    .select(campo)
    .is('excluido_em', null)
    .not(campo, 'is', null)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) throw new Error(error.message);

  const vistos = new Set<string>();
  const unicos: string[] = [];
  for (const row of (data || []) as Record<string, string | null>[]) {
    const v = (row[campo] || '').trim();
    if (!v || vistos.has(v)) continue;
    vistos.add(v);
    unicos.push(v);
    if (unicos.length >= limite) break;
  }
  return unicos;
}

export async function registrarSaidaTransporte(id: string, hora_saida?: string): Promise<PortRegistroTransporte> {
  return atualizarTransporte(id, {
    status: 'FINALIZADO',
    hora_saida: hora_saida || horaAgora(),
  });
}

export async function excluirTransporte(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_registro_transportes')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function restaurarTransporte(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_registro_transportes')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// =====================================================================
// 3. CONTROLE DE CHEGADA E SAÍDA DE CARRETAS DE CHAPAS (FRM.SGP-0020)
// =====================================================================

export async function listarCarretas(filtros?: {
  status?: PortCarretaStatus | 'TODOS';
  termoBusca?: string;
  dataInicio?: string;
  dataFim?: string;
  incluirExcluidos?: boolean;
}): Promise<PortControleCarreta[]> {
  let query = supabase
    .from('port_controle_carretas')
    .select('*')
    .order('data_entrada', { ascending: false })
    .order('hora_entrada', { ascending: false });

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.status && filtros.status !== 'TODOS') {
    query = query.eq('status', filtros.status);
  }
  if (filtros?.dataInicio) {
    query = query.gte('data_entrada', filtros.dataInicio);
  }
  if (filtros?.dataFim) {
    query = query.lte('data_entrada', filtros.dataFim);
  }
  if (filtros?.termoBusca) {
    const t = filtros.termoBusca.trim();
    query = query.or(`empresa.ilike.%${t}%,placa_cavalo.ilike.%${t}%,placa_carreta.ilike.%${t}%,nome_motorista.ilike.%${t}%`);
  }

  const { data, error } = await query.limit(300);
  if (error) throw new Error(error.message);
  return (data || []) as PortControleCarreta[];
}

export async function criarCarreta(dados: Partial<PortControleCarreta>): Promise<PortControleCarreta> {
  const dataEntrada = dados.data_entrada || hojeISO();
  const placaLimpa = dados.placa_cavalo ? dados.placa_cavalo.replace(/[^A-Za-z0-9]/g, '') : undefined;
  const protocoloInicial = dados.numero_protocolo || gerarProtocolo('CRT', dataEntrada, placaLimpa);

  return inserirComProtocoloUnico<PortControleCarreta>(
    (numero_protocolo) => supabase
      .from('port_controle_carretas')
      .insert({
        codigo_formulario: 'FRM.SGP-0020',
        numero_protocolo,
        empresa: dados.empresa || '',
        placa_cavalo: dados.placa_cavalo ? dados.placa_cavalo.toUpperCase().trim() : '',
        placa_carreta: dados.placa_carreta ? dados.placa_carreta.toUpperCase().trim() : '',
        data_entrada: dados.data_entrada || hojeISO(),
        hora_entrada: dados.hora_entrada || horaAgora(),
        nome_motorista: dados.nome_motorista || '',
        cpf_motorista: dados.cpf_motorista || null,
        data_saida: dados.data_saida || null,
        hora_saida: dados.hora_saida || null,
        ass_motorista: dados.ass_motorista || null,
        vigilante_entrada: dados.vigilante_entrada || '',
        vigilante_saida: dados.vigilante_saida || null,
        numero_nf: dados.numero_nf || null,
        peso_bruto: dados.peso_bruto == null ? null : Number(dados.peso_bruto),
        status: dados.status || 'NO_PATIO',
        observacoes: dados.observacoes || null,
        criado_por: dados.criado_por || null,
      })
      .select('*')
      .single(),
    protocoloInicial,
    'CRT',
    dataEntrada,
  );
}

export async function atualizarCarreta(id: string, dados: Partial<PortControleCarreta>): Promise<PortControleCarreta> {
  const { data, error } = await supabase
    .from('port_controle_carretas')
    .update({ ...dados, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortControleCarreta;
}

export async function registrarSaidaCarreta(
  id: string,
  params: { vigilante_saida: string; ass_motorista?: string; data_saida?: string; hora_saida?: string; observacoes?: string }
): Promise<PortControleCarreta> {
  return atualizarCarreta(id, {
    status: 'FINALIZADO',
    data_saida: params.data_saida || hojeISO(),
    hora_saida: params.hora_saida || horaAgora(),
    vigilante_saida: params.vigilante_saida,
    ...(params.ass_motorista ? { ass_motorista: params.ass_motorista } : {}),
    ...(params.observacoes ? { observacoes: params.observacoes } : {}),
  });
}

export async function excluirCarreta(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_controle_carretas')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function restaurarCarreta(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_controle_carretas')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// =====================================================================
// 4. RELATÓRIO DE PORTARIA E OCORRÊNCIAS (FRM.SGP-0010)
// =====================================================================

const KEY_OCORRENCIA_EXTRA = 'port_ocorrencias_extra_meta_v1';
const dbOcorrencias = () => (supabase.from as any)('port_relatorio_ocorrencias');

export function obterMetadadosOcorrencia(id: string): Partial<PortRelatorioOcorrencia> {
  try {
    const map = JSON.parse(localStorage.getItem(KEY_OCORRENCIA_EXTRA) || '{}');
    const { foto_url: _f, fotos: _fs, fotos_nf: _nf, ...meta } = map[id] || {};
    return meta;
  } catch {
    return {};
  }
}

/**
 * Mescla linha vinda do banco com cache local antigo: o banco SEMPRE prevalece
 * para qualquer campo preenchido, evitando que edicoes feitas em outro aparelho
 * sejam sobrescritas pelo localStorage deste dispositivo.
 */
function mesclarOcorrenciaComCacheLocal<T extends Record<string, any>>(banco: T, id?: string): T {
  const meta = id ? obterMetadadosOcorrencia(id) : {};
  const resultado: Record<string, any> = { ...meta };
  for (const [k, v] of Object.entries(banco || {})) {
    if (v !== undefined && (v !== null || !(k in resultado))) {
      resultado[k] = v;
    }
  }
  return resultado as T;
}

export function salvarMetadadosOcorrencia(id: string, meta: Partial<PortRelatorioOcorrencia>): void {
  try {
    const map = JSON.parse(localStorage.getItem(KEY_OCORRENCIA_EXTRA) || '{}');
    // Fotos ficam fora: o banco é a fonte (e o base64 antigo estourava o localStorage).
    const { foto_url: _f, fotos: _fs, fotos_nf: _nf, tem_foto_legado: _l, ...semFotos } = meta;
    const anterior = { ...(map[id] || {}) };
    delete anterior.foto_url;
    map[id] = { ...anterior, ...semFotos };
    localStorage.setItem(KEY_OCORRENCIA_EXTRA, JSON.stringify(map));
  } catch { }
}

export function removerMetadadosOcorrencia(id: string): void {
  try {
    const map = JSON.parse(localStorage.getItem(KEY_OCORRENCIA_EXTRA) || '{}');
    delete map[id];
    localStorage.setItem(KEY_OCORRENCIA_EXTRA, JSON.stringify(map));
  } catch { }
}

// ---------------------------------------------------------------------
// Fotos dos lançamentos (bucket port-ocorrencias, comprimidas antes)
// ---------------------------------------------------------------------

const BUCKET_OCORRENCIAS = 'port-ocorrencias';

/** Colunas da lista de livros: tudo menos `foto_url` (base64 legado, pesado). */
const COLUNAS_OCORRENCIA_LISTA = [
  'id', 'relatorio_id', 'horario', 'hora_saida', 'vigilante_saida', 'tipo_registro', 'status_permanencia',
  'local_setor', 'descricao', 'severidade', 'vigilante', 'empresa', 'nome_pessoa', 'documento_cpf',
  'documento_cnh', 'placa', 'autorizado_por', 'fara_briefing', 'motivo_observacao', 'pessoas',
  'veiculo_leve_id', 'veiculo_leve_modelo', 'condutor_pessoa_id', 'condutor_origem',
  'fotos', 'fotos_nf', 'entrega_material', 'nf_verificada', 'vai_almoxarifado', 'tem_foto_legado',
  'created_at', 'excluido_em', 'excluido_por',
].join(', ');

/**
 * Comprime e sobe as fotos para `<ocorrenciaId>/<prefixo>-...`. Foto que falha
 * não derruba o lançamento: volta em `falhas` para a tela avisar.
 */
export async function subirFotosOcorrencia(
  ocorrenciaId: string,
  arquivos: File[],
  prefixo: 'foto' | 'nf' = 'foto',
): Promise<{ ok: PortAlcoolemiaFoto[]; falhas: number }> {
  const ok: PortAlcoolemiaFoto[] = [];
  let falhas = 0;
  for (const file of arquivos) {
    try {
      const blob = await comprimirImagemUpload(file);
      const ehJpeg = blob !== file;
      const extensao = ehJpeg ? 'jpg' : (file.name.split('.').pop() || 'jpg').toLowerCase();
      const fotoId = Math.random().toString(36).substring(2, 9);
      const path = `${ocorrenciaId}/${prefixo}-${fotoId}.${extensao}`;
      const mime = ehJpeg ? 'image/jpeg' : file.type;
      const { error } = await supabase.storage.from(BUCKET_OCORRENCIAS).upload(path, blob, { contentType: mime, upsert: false });
      if (error) throw new Error(error.message);
      ok.push({ id: fotoId, path, name: file.name, size: blob.size, mime_type: mime, created_at: new Date().toISOString() });
    } catch (err) {
      console.warn('Falha no upload de foto da ocorrência:', err);
      falhas++;
    }
  }
  return { ok, falhas };
}

/** URLs novas (24 h) para todas as fotos dos livros, num pedido só. Sem rede, ficam sem prévia. */
export async function assinarFotosRelatorios(relatorios: PortRelatorioPortaria[]): Promise<PortRelatorioPortaria[]> {
  const paths = relatorios.flatMap((r) => (r.ocorrencias || []).flatMap((o) =>
    [...(o.fotos || []), ...(o.fotos_nf || [])].map((f) => f.path))).filter(Boolean);
  if (paths.length === 0) return relatorios;
  const urls: Record<string, string> = {};
  try {
    const { data } = await supabase.storage.from(BUCKET_OCORRENCIAS).createSignedUrls(paths, 60 * 60 * 24);
    (data || []).forEach((item) => { if (item.path && item.signedUrl) urls[item.path] = item.signedUrl; });
  } catch (err) {
    console.warn('Erro ao assinar fotos das ocorrências:', err);
  }
  const comUrl = (fotos?: PortAlcoolemiaFoto[]) => (fotos || []).map((f) => ({ ...f, preview_url: urls[f.path] || '' }));
  return relatorios.map((r) => ({
    ...r,
    ocorrencias: (r.ocorrencias || []).map((o) =>
      o.fotos?.length || o.fotos_nf?.length ? { ...o, fotos: comUrl(o.fotos), fotos_nf: comUrl(o.fotos_nf) } : o),
  }));
}

/** Foto antiga (base64 em `foto_url`) de um lançamento — só quando for mostrar. */
export async function obterFotoLegadoOcorrencia(id: string): Promise<string | null> {
  const { data, error } = await dbOcorrencias().select('foto_url').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.foto_url as string | null) || null;
}

/** Apaga do Storage as fotos tiradas do lançamento na edição (falha só avisa no console). */
export async function removerFotosOcorrencia(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await supabase.storage.from(BUCKET_OCORRENCIAS).remove(paths);
  if (error) console.warn('Fotos removidas do lançamento ficaram no Storage:', error.message);
}

export async function listarRelatorios(filtros?: {
  status?: PortRelatorioStatus | 'TODOS';
  turno?: PortTurno | 'TODOS';
  dataInicio?: string;
  dataFim?: string;
  incluirExcluidos?: boolean;
}): Promise<PortRelatorioPortaria[]> {
  let query = supabase
    .from('port_relatorio_portaria')
    .select(`
      *,
      ocorrencias:port_relatorio_ocorrencias (${COLUNAS_OCORRENCIA_LISTA})
    `)
    .order('data', { ascending: false })
    .order('created_at', { ascending: false });

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.status && filtros.status !== 'TODOS') {
    query = query.eq('status', filtros.status);
  }
  if (filtros?.turno && filtros.turno !== 'TODOS') {
    query = query.eq('turno', filtros.turno);
  }
  if (filtros?.dataInicio) {
    query = query.gte('data', filtros.dataInicio);
  }
  if (filtros?.dataFim) {
    query = query.lte('data', filtros.dataFim);
  }

  const { data, error } = await query.limit(200);
  if (error) throw new Error(error.message);

  const relatorios = (data || []).map((r: any) => ({
    ...r,
    ocorrencias: semExcluidos(r.ocorrencias, filtros?.incluirExcluidos)
      .map((o: any) => mesclarOcorrenciaComCacheLocal(o, o.id))
      .sort((a: any, b: any) => a.horario.localeCompare(b.horario)),
  })) as PortRelatorioPortaria[];
  return assinarFotosRelatorios(relatorios);
}

export async function obterRelatorio(id: string, incluirExcluidos = false): Promise<PortRelatorioPortaria | null> {
  const { data, error } = await supabase
    .from('port_relatorio_portaria')
    .select(`
      *,
      ocorrencias:port_relatorio_ocorrencias (*)
    `)
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  const [assinado] = await assinarFotosRelatorios([{
    ...data,
    ocorrencias: semExcluidos(data.ocorrencias, incluirExcluidos)
      .map((o: any) => mesclarOcorrenciaComCacheLocal(o, o.id))
      .sort((a: any, b: any) => a.horario.localeCompare(b.horario)),
  } as PortRelatorioPortaria]);
  return assinado;
}

/** Busca a versao mais recente de um lancamento no banco (com fotos assinadas) antes de editar em outro aparelho. */
export async function obterOcorrencia(id: string): Promise<PortRelatorioOcorrencia | null> {
  const { data, error } = await dbOcorrencias()
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  const oc = mesclarOcorrenciaComCacheLocal(data, data.id) as PortRelatorioOcorrencia;
  const paths = [...(oc.fotos || []), ...(oc.fotos_nf || [])].map((f) => f.path).filter(Boolean);
  if (paths.length === 0) return oc;

  const urls: Record<string, string> = {};
  try {
    const { data: signed } = await supabase.storage.from(BUCKET_OCORRENCIAS).createSignedUrls(paths, 60 * 60 * 24);
    (signed || []).forEach((item) => { if (item.path && item.signedUrl) urls[item.path] = item.signedUrl; });
  } catch (err) {
    console.warn('Erro ao assinar fotos da ocorrência:', err);
  }
  const comUrl = (fotos?: PortAlcoolemiaFoto[]) => (fotos || []).map((f) => ({ ...f, preview_url: urls[f.path] || '' }));
  return { ...oc, fotos: comUrl(oc.fotos), fotos_nf: comUrl(oc.fotos_nf) };
}

export async function criarRelatorio(dados: Partial<PortRelatorioPortaria>): Promise<PortRelatorioPortaria> {
  const dataRelatorio = dados.data || hojeISO();
  const turnoSigla = dados.turno ? dados.turno.substring(0, 3) : undefined;
  const protocoloInicial = dados.numero_protocolo || gerarProtocolo('REL', dataRelatorio, turnoSigla);

  const data = await inserirComProtocoloUnico<Omit<PortRelatorioPortaria, 'ocorrencias'>>(
    (numero_protocolo) => supabase
      .from('port_relatorio_portaria')
      .insert({
        codigo_formulario: 'FRM.SGP-0010',
        numero_protocolo,
        data: dataRelatorio,
        turno: dados.turno || sugerirTurno(),
        horario_inicio: dados.horario_inicio || '06:00',
        horario_fim: dados.horario_fim || '18:00',
        vigilante_principal: dados.vigilante_principal || '',
        vigilante_ronda01: dados.vigilante_ronda01 || null,
        vigilante_ronda02: dados.vigilante_ronda02 || null,
        status: dados.status || 'EM_ANDAMENTO',
        observacoes_gerais: dados.observacoes_gerais || null,
        criado_por: dados.criado_por || null,
        ...(dados.plantao_id ? { plantao_id: dados.plantao_id } : {}),
      })
      .select('*')
      .single(),
    protocoloInicial,
    'REL',
    dataRelatorio,
  );
  return { ...data, ocorrencias: [] } as PortRelatorioPortaria;
}

/**
 * Livro criado neste aparelho para cada plantão. Sem rede o livro novo vai
 * para a fila e a busca seguinte ainda não o enxerga; sem isto o segundo
 * lançamento offline abriria outro livro para o mesmo plantão.
 */
const livroCriadoPorPlantao = new Map<string, string>();

/**
 * Livro que recebe um lançamento novo: o do plantão em aberto na Passagem de
 * Plantão (aberto na hora se ainda não existe) — regra em
 * `destinoDoLancamento` (lib/passagemPlantao.ts).
 */
export async function livroParaNovoLancamento(dados: { vigilante: string; usuarioId: string }): Promise<string> {
  const plantao = await ultimoPlantaoEmAberto();
  const hoje = hojeISO();

  let consulta = supabase
    .from('port_relatorio_portaria')
    .select('id, data, status, excluido_em, plantao_id')
    .is('excluido_em', null)
    .order('created_at', { ascending: true })
    .limit(20);
  consulta = plantao
    ? consulta.eq('plantao_id', plantao.id)
    : consulta.eq('data', hoje).eq('status', 'EM_ANDAMENTO').is('plantao_id', null);
  const { data: livros, error } = await consulta;
  if (error) throw new Error(error.message);

  const destino = destinoDoLancamento({
    plantao,
    livros: (livros || []) as PortRelatorioPortaria[],
    hoje,
    turnoAgora: sugerirTurno(),
    vigilante: dados.vigilante,
    usuarioId: dados.usuarioId,
  });
  if (destino.tipo === 'existente') return destino.livroId;

  const jaCriado = plantao ? livroCriadoPorPlantao.get(plantao.id) : undefined;
  if (jaCriado) return jaCriado;
  const novo = await criarRelatorio(destino.livro);
  if (plantao) livroCriadoPorPlantao.set(plantao.id, novo.id);
  return novo.id;
}

export async function atualizarRelatorio(id: string, dados: Partial<PortRelatorioPortaria>): Promise<PortRelatorioPortaria> {
  const { data, error } = await supabase
    .from('port_relatorio_portaria')
    .update({ ...dados, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortRelatorioPortaria;
}

export async function adicionarOcorrencia(
  relatorio_id: string,
  dados: Omit<PortRelatorioOcorrencia, 'id' | 'relatorio_id' | 'created_at'> & { id?: string }
): Promise<PortRelatorioOcorrencia> {
  const payload = {
    // Id gerado na tela quando há foto: as fotos sobem antes, na pasta do lançamento.
    ...(dados.id ? { id: dados.id } : {}),
    relatorio_id,
    horario: dados.horario || horaAgora(),
    hora_saida: dados.hora_saida || null,
    vigilante_saida: dados.vigilante_saida || null,
    tipo_registro: dados.tipo_registro || 'OUTRO_REGISTRO',
    status_permanencia: dados.status_permanencia || 'NAO_APLICA',
    local_setor: dados.local_setor || 'PORTARIA',
    descricao: dados.descricao || '',
    severidade: dados.severidade || 'INFO',
    vigilante: dados.vigilante || '',
    foto_url: dados.foto_url || null,
    empresa: dados.empresa || null,
    nome_pessoa: dados.nome_pessoa || null,
    documento_cpf: dados.documento_cpf || null,
    documento_cnh: dados.documento_cnh || null,
    placa: dados.placa || null,
    autorizado_por: dados.autorizado_por || null,
    fara_briefing: dados.fara_briefing ?? false,
    motivo_observacao: dados.motivo_observacao || null,
    pessoas: dados.pessoas || [],
    veiculo_leve_id: dados.veiculo_leve_id || null,
    veiculo_leve_modelo: dados.veiculo_leve_modelo || null,
    condutor_pessoa_id: dados.condutor_pessoa_id || null,
    condutor_origem: dados.condutor_origem || null,
    fotos: semUrlFotos(dados.fotos),
    fotos_nf: semUrlFotos(dados.fotos_nf),
    entrega_material: dados.entrega_material ?? false,
    nf_verificada: dados.nf_verificada ?? false,
    vai_almoxarifado: dados.entrega_material ? (dados.vai_almoxarifado ?? null) : null,
  };

  const { data, error } = await dbOcorrencias()
    .insert(payload)
    .select('*')
    .single();

  if (error) throw new Error(error.message);

  if (data?.id) {
    salvarMetadadosOcorrencia(data.id, dados);
  }

  return mesclarOcorrenciaComCacheLocal(data, data?.id) as PortRelatorioOcorrencia;
}

/** Tipos de lançamento que entram e precisam de saída registrada (o que chega tem que sair). */
export const TIPOS_COM_SAIDA = ['ENTRADA_VEICULO', 'VEICULO_LEVE', 'ENTRADA_VISITANTE'] as const;

export function precisaDeSaida(o: Pick<PortRelatorioOcorrencia, 'tipo_registro' | 'hora_saida' | 'status_permanencia'>): boolean {
  if (o.hora_saida) return false;
  if (o.status_permanencia === 'NO_PATIO') return true;
  return (TIPOS_COM_SAIDA as readonly string[]).includes(o.tipo_registro || '');
}

/**
 * Permanência entre entrada e saída (`HH:MM` ou `HH:MM:SS`), em minutos.
 * Saída menor que a entrada = saiu depois da meia-noite. `null` sem os dois horários.
 */
export function minutosDePermanencia(entrada?: string | null, saida?: string | null): number | null {
  const min = (h?: string | null) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(h || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const e = min(entrada);
  const s = min(saida);
  if (e == null || s == null) return null;
  return s >= e ? s - e : s + 24 * 60 - e;
}

/** "45 min", "2h05". */
export function formatarPermanencia(minutos: number | null): string {
  if (minutos == null) return '';
  if (minutos < 60) return `${minutos} min`;
  return `${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, '0')}`;
}

export interface OcorrenciaSemSaida extends PortRelatorioOcorrencia {
  relatorio: { id: string; data: string; turno: string; numero_protocolo: string };
}

/**
 * Veículos e visitantes que entraram e ainda não têm saída, de QUALQUER plantão
 * (o carro que entra num turno costuma sair no outro). Últimos 90 dias.
 */
export async function listarSemSaidaPortaria(): Promise<OcorrenciaSemSaida[]> {
  const desde = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await (supabase as any)
    .from('port_relatorio_ocorrencias')
    .select('*, relatorio:port_relatorio_portaria!inner (id, data, turno, numero_protocolo, excluido_em)')
    .in('tipo_registro', TIPOS_COM_SAIDA as unknown as string[])
    .is('hora_saida', null)
    .is('excluido_em', null)
    .is('relatorio.excluido_em', null)
    .gte('created_at', desde)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data || []) as OcorrenciaSemSaida[])
    .filter(o => o.relatorio)
    .sort((a, b) => `${a.relatorio.data} ${a.horario}`.localeCompare(`${b.relatorio.data} ${b.horario}`));
}

export async function atualizarOcorrencia(
  id: string,
  dados: Partial<PortRelatorioOcorrencia>
): Promise<PortRelatorioOcorrencia> {
  const payload: Record<string, any> = {};
  if (dados.horario) payload.horario = dados.horario;
  if (dados.hora_saida !== undefined) payload.hora_saida = dados.hora_saida || null;
  if (dados.vigilante_saida !== undefined) payload.vigilante_saida = dados.vigilante_saida || null;
  if (dados.tipo_registro) payload.tipo_registro = dados.tipo_registro;
  if (dados.status_permanencia) payload.status_permanencia = dados.status_permanencia;
  if (dados.local_setor) payload.local_setor = dados.local_setor;
  if (dados.descricao) payload.descricao = dados.descricao;
  if (dados.severidade) payload.severidade = dados.severidade;
  if (dados.vigilante) payload.vigilante = dados.vigilante;
  for (const campo of [
    'foto_url', 'empresa', 'nome_pessoa', 'documento_cpf', 'documento_cnh', 'placa',
    'autorizado_por', 'fara_briefing', 'motivo_observacao', 'pessoas', 'veiculo_leve_id',
    'veiculo_leve_modelo', 'condutor_pessoa_id', 'condutor_origem', 'entrega_material', 'nf_verificada',
    'vai_almoxarifado',
  ]) {
    if (campo in dados) payload[campo] = (dados as any)[campo];
  }
  if (dados.fotos) payload.fotos = semUrlFotos(dados.fotos);
  if (dados.fotos_nf) payload.fotos_nf = semUrlFotos(dados.fotos_nf);

  const { data, error } = await dbOcorrencias()
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);

  salvarMetadadosOcorrencia(id, dados);

  return mesclarOcorrenciaComCacheLocal(data, id) as PortRelatorioOcorrencia;
}

export async function excluirOcorrencia(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_relatorio_ocorrencias')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
  removerMetadadosOcorrencia(id);
}

export async function restaurarOcorrencia(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_relatorio_ocorrencias')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function encerrarRelatorio(id: string, observacoes_gerais?: string): Promise<PortRelatorioPortaria> {
  return atualizarRelatorio(id, {
    status: 'CONCLUIDO',
    ...(observacoes_gerais ? { observacoes_gerais } : {}),
  });
}

export async function excluirRelatorio(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_relatorio_portaria')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function restaurarRelatorio(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_relatorio_portaria')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// Formatador padronizado de ocorrências da portaria TEN
export function formatarTextoOcorrencia(dados: {
  tipo_registro: PortTipoRegistroOcorrencia;
  horario?: string;
  hora_saida?: string | null;
  vigilante_saida?: string | null;
  empresa?: string;
  nome_pessoa?: string;
  documento_cnh?: string;
  documento_cpf?: string;
  placa_veiculo?: string;
  autorizado_por?: string;
  motivo_observacao?: string;
  fara_briefing?: boolean;
  pessoas?: { nome: string; cpf?: string; cnh?: string; funcao?: string; fara_bafometro?: boolean; alcoolemia_teste_id?: string | null }[];
  veiculo_leve_modelo?: string;
  entrega_material?: boolean;
  nf_verificada?: boolean;
  vai_almoxarifado?: boolean | null;
}): string {
  const h = dados.horario ? `${dados.horario} - ` : '';
  const emp = dados.empresa ? `${dados.empresa.trim().toUpperCase()}` : '';

  let pessoasTexto = '';
  if (dados.pessoas && dados.pessoas.length > 0) {
    pessoasTexto = dados.pessoas
      .filter((p) => p.nome && p.nome.trim())
      .map((p) => {
        const doc = p.cpf ? ` (${p.cpf.trim()})` : p.cnh ? ` (CNH: ${p.cnh.trim()})` : '';
        const func = p.funcao ? ` [${p.funcao.trim().toUpperCase()}]` : '';
        const bafometro = p.fara_bafometro || p.alcoolemia_teste_id ? ' [BAFÔMETRO]' : '';
        return `${p.nome.trim().toUpperCase()}${doc}${func}${bafometro}`;
      })
      .join(', ');
  }

  const nome = pessoasTexto || (dados.nome_pessoa ? `${dados.nome_pessoa.trim().toUpperCase()}` : '');
  const cnh = (!pessoasTexto && dados.documento_cnh) ? ` - CNH: ${dados.documento_cnh.trim()}` : '';
  const cpf = (!pessoasTexto && dados.documento_cpf) ? ` (${dados.documento_cpf.trim()})` : '';
  const aut = dados.autorizado_por ? `, autorizado por ${dados.autorizado_por.trim().toUpperCase()}` : '';
  const mot = dados.motivo_observacao ? ` - ${dados.motivo_observacao.trim().toUpperCase()}` : '';
  const briefingTag = dados.fara_briefing ? ' [BRIEFING PENDENTE]' : '';
  const entregaTag = dados.entrega_material && aceitaEntregaMaterial(dados.tipo_registro)
    ? ` [ENTREGA DE MATERIAL${dados.nf_verificada ? ' - NF VERIFICADA' : ''}${dados.vai_almoxarifado === false ? ' - NÃO VAI AO ALMOXARIFADO' : ''}]`
    : '';
  const saidaTag = dados.hora_saida
    ? ` (Saída registrada às ${dados.hora_saida}${dados.vigilante_saida ? ` por ${dados.vigilante_saida.toUpperCase()}` : ''})`
    : '';

  switch (dados.tipo_registro) {
    case 'ENTRADA_VEICULO': {
      const placa = dados.placa_veiculo ? ` - Veículo Placa: ${dados.placa_veiculo.trim().toUpperCase()}` : '';
      return `${h}${emp ? `${emp} - ` : ''}${nome}${cnh}${placa}${briefingTag}${entregaTag}${aut}${mot}${saidaTag}`;
    }
    case 'VEICULO_LEVE': {
      const modelo = dados.veiculo_leve_modelo ? ` - Modelo: ${dados.veiculo_leve_modelo.trim().toUpperCase()}` : '';
      const placa = dados.placa_veiculo ? ` - Placa: ${dados.placa_veiculo.trim().toUpperCase()}` : '';
      return `${h}VEÍCULO LEVE${modelo}${placa}${nome ? ` - Condutor: ${nome}` : ''}${emp ? ` - ${emp}` : ''}${entregaTag}${mot}${saidaTag}`;
    }
    case 'ENTRADA_VISITANTE': {
      return `${h}${nome}${cpf}${emp ? ` - ${emp}` : ''}, acessou a fábrica${aut}${briefingTag}${entregaTag}${mot}${saidaTag}`;
    }
    case 'SAIDA_COLABORADOR': {
      const retornoTag = dados.hora_saida
        ? ` (Retornou às ${dados.hora_saida}${dados.vigilante_saida ? ` por ${dados.vigilante_saida.toUpperCase()}` : ''})`
        : '';
      const docMatricula = (dados.documento_cpf && !pessoasTexto) ? ` (Matrícula: ${dados.documento_cpf.trim()})` : '';
      return `${h}SAÍDA DE COLABORADOR: ${nome}${docMatricula}${aut}${mot}${retornoTag}`;
    }
    case 'ENTRADA_COLABORADOR': {
      // Entrada não tem saída a registrar (não entra em TIPOS_COM_SAIDA).
      const docMatricula = (dados.documento_cpf && !pessoasTexto) ? ` (Matrícula: ${dados.documento_cpf.trim()})` : '';
      return `${h}ENTRADA DE COLABORADOR: ${nome}${docMatricula}${entregaTag}${aut}${mot}`;
    }
    case 'RONDA_PATRIMONIAL': {
      return `${h}Ronda Patrimonial: ${dados.motivo_observacao?.toUpperCase() || 'REALIZADA SEM ALTERAÇÕES'}`;
    }
    case 'OCORRENCIA_GERAL': {
      return `${h}Ocorrência: ${dados.motivo_observacao?.toUpperCase() || 'REGISTRO DE EVENTO'}`;
    }
    case 'OUTRO_REGISTRO':
    default: {
      return `${h}${nome ? `${nome} - ` : ''}${dados.motivo_observacao?.toUpperCase() || 'REGISTRO DE PORTARIA'}${entregaTag}`;
    }
  }
}

// Gestão de Histórico e Autocomplete Inteligente
const KEY_HISTORICO_PESSOAS = 'port_historico_pessoas_veiculos_v1';

export function carregarHistoricoLocal(): PortPessoaVeiculoHistorico[] {
  try {
    const raw = localStorage.getItem(KEY_HISTORICO_PESSOAS);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function salvarNoHistoricoLocal(item: PortPessoaVeiculoHistorico): void {
  try {
    const lista = carregarHistoricoLocal();
    const termoChave = (item.nome || item.placa || item.cpf || item.cnh || '').trim().toUpperCase();
    if (!termoChave) return;

    // Filtra duplicados
    const filtrada = lista.filter((p) => {
      if (item.cpf && p.cpf && p.cpf.replace(/\D/g, '') === item.cpf.replace(/\D/g, '')) return false;
      if (item.cnh && p.cnh && p.cnh.replace(/\D/g, '') === item.cnh.replace(/\D/g, '')) return false;
      if (item.placa && p.placa && p.placa.toUpperCase() === item.placa.toUpperCase()) return false;
      if (item.nome && p.nome && p.nome.toUpperCase() === item.nome.toUpperCase()) return false;
      return true;
    });

    const atualizado: PortPessoaVeiculoHistorico = {
      ...item,
      id: item.id || Math.random().toString(36).substring(2, 9),
      ultimo_acesso: new Date().toISOString(),
    };

    const novaLista = [atualizado, ...filtrada].slice(0, 500);
    localStorage.setItem(KEY_HISTORICO_PESSOAS, JSON.stringify(novaLista));
  } catch (err) {
    console.warn('Erro ao salvar no historico local:', err);
  }
}

export async function buscarHistoricoPessoasVeiculos(termo: string): Promise<PortPessoaVeiculoHistorico[]> {
  const t = (termo || '').trim().toLowerCase();
  const locais = carregarHistoricoLocal();

  if (!t) {
    return locais.slice(0, 20);
  }

  const matchesLocais = locais.filter((p) => {
    return (
      (p.nome && p.nome.toLowerCase().includes(t)) ||
      (p.cpf && p.cpf.toLowerCase().includes(t)) ||
      (p.cnh && p.cnh.toLowerCase().includes(t)) ||
      (p.placa && p.placa.toLowerCase().includes(t)) ||
      (p.placa_cavalo && p.placa_cavalo.toLowerCase().includes(t)) ||
      (p.placa_carreta && p.placa_carreta.toLowerCase().includes(t)) ||
      (p.empresa && p.empresa.toLowerCase().includes(t))
    );
  });

  return matchesLocais.slice(0, 25);
}

// Criação de sessão exclusiva de Briefing para uma ocorrência / lançamento da portaria
export async function criarSessaoBriefingParaOcorrencia(params: {
  empresa: string;
  pessoas: { nome: string; cpf?: string; cnh?: string; funcao?: string }[];
  autorizado_por?: string;
  motivo?: string;
  horario?: string;
  /** Vigilante que lançou a entrada: vira o autor da turma (editar/excluir é do autor ou admin). */
  criado_por?: string | null;
}): Promise<PortBriefingSessao | null> {
  const hoje = hojeISO();
  try {
    const listaValida = params.pessoas.filter((p) => p.nome && p.nome.trim());
    if (listaValida.length === 0) return null;

    const nomesFormatados = listaValida.map((p) => p.nome.trim().toUpperCase()).join(', ');
    const empFormatada = (params.empresa || 'EXTERNO').trim().toUpperCase();

    const novaSessao = await criarSessaoBriefing({
      tipo: 'EXTERNO',
      data: hoje,
      instrutor_responsavel: 'VÍDEO INSTITUCIONAL',
      tema_treinamento: `INTEGRAÇÃO E BRIEFING DE SEGURANÇA — ${empFormatada}`,
      observacoes: `Sessão exclusiva gerada no acesso da portaria às ${params.horario || horaAgora()}. Visitantes: ${nomesFormatados}${params.autorizado_por ? ` (Autorizado por: ${params.autorizado_por.trim().toUpperCase()})` : ''}`,
      criado_por: params.criado_por || null,
    });

    for (const p of listaValida) {
      await adicionarParticipanteBriefing(novaSessao.id, {
        data: hoje,
        nome: p.nome.trim().toUpperCase(),
        empresa: empFormatada,
        cpf: (p.cpf || p.cnh || '').replace(/\D/g, '') || 'NÃO INFORMADO',
        funcao: (p.funcao || 'VISITANTE / MOTORISTA').trim().toUpperCase(),
        validade_dias: BRIEFING_VALIDADE_DIAS,
      });
    }

    // Sem rede a releitura pode não achar a sessão recém-enfileirada: ela existe, só não subiu.
    return (await obterSessaoBriefing(novaSessao.id)) ?? novaSessao;
  } catch (err) {
    console.error('Erro ao criar sessão de briefing para ocorrência:', err);
    return null;
  }
}

// Sincronização automática de visitante com Briefing de Segurança / Lista de Presença
export async function sincronizarComBriefingSeguranca(params: {
  nome: string;
  empresa: string;
  documento?: string;
  funcao?: string;
  horario?: string;
}): Promise<PortBriefingParticipante | null> {
  const sessao = await criarSessaoBriefingParaOcorrencia({
    empresa: params.empresa,
    pessoas: [{ nome: params.nome, cpf: params.documento, funcao: params.funcao }],
    horario: params.horario,
  });
  return (sessao?.participantes && sessao.participantes[0]) || null;
}

// =====================================================================
// 5. BRIEFING DE SEGURANÇA & LISTA DE PRESENÇA (FRM.SGP-0013)
// =====================================================================

/**
 * Participante da lista de turmas sem a imagem da assinatura (PNG base64,
 * ~55 KB cada): `assinado` é coluna gerada no banco. A imagem vem só na turma
 * aberta (`obterSessaoBriefing`) e nos PDFs.
 */
const COLUNAS_PARTICIPANTE_LISTA =
  'id, sessao_id, data, empresa, nome, cpf, funcao, validade_dias, created_at, excluido_em, excluido_por, assinado';

/** Assinou? Vale para o participante completo e para o da lista (sem a imagem). */
export function participanteAssinou(p: Pick<PortBriefingParticipante, 'assinatura_digital' | 'assinado'>): boolean {
  return !!p.assinatura_digital || !!p.assinado;
}

export async function listarSessoesBriefing(filtros?: {
  status?: PortBriefingStatus | 'TODOS';
  tipo?: PortBriefingTipo | 'TODOS';
  dataInicio?: string;
  dataFim?: string;
  incluirExcluidos?: boolean;
  /** Traz a imagem das assinaturas (PDF). Sem isto a lista vem leve, com `assinado`. */
  comAssinaturas?: boolean;
}): Promise<PortBriefingSessao[]> {
  const colunasParticipante = filtros?.comAssinaturas ? '*' : COLUNAS_PARTICIPANTE_LISTA;
  let query = supabase
    .from('port_briefing_sessoes')
    .select(`*, participantes:port_briefing_participantes (${colunasParticipante})`)
    .order('data', { ascending: false })
    .order('created_at', { ascending: false });

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.status && filtros.status !== 'TODOS') {
    query = query.eq('status', filtros.status);
  }
  if (filtros?.tipo && filtros.tipo !== 'TODOS') {
    query = query.eq('tipo', filtros.tipo);
  }
  if (filtros?.dataInicio) {
    query = query.gte('data', filtros.dataInicio);
  }
  if (filtros?.dataFim) {
    query = query.lte('data', filtros.dataFim);
  }

  const { data, error } = await query.limit(200);
  if (error) throw new Error(error.message);

  return (data || []).map((s: any) => ({
    ...s,
    participantes: semExcluidos(s.participantes, filtros?.incluirExcluidos),
    ...(filtros?.comAssinaturas ? {} : { semAssinaturas: true }),
  })) as PortBriefingSessao[];
}

/** Turmas completas (com a imagem das assinaturas) para o PDF consolidado. */
export async function obterSessoesBriefingCompletas(ids: string[]): Promise<PortBriefingSessao[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('port_briefing_sessoes')
    .select('*, participantes:port_briefing_participantes (*)')
    .in('id', ids)
    .order('data', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((s: any) => ({ ...s, participantes: semExcluidos(s.participantes) })) as PortBriefingSessao[];
}

export async function obterSessaoBriefing(id: string, incluirExcluidos = false): Promise<PortBriefingSessao | null> {
  const { data, error } = await supabase
    .from('port_briefing_sessoes')
    .select(`
      *,
      participantes:port_briefing_participantes (*)
    `)
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  return {
    ...data,
    participantes: semExcluidos((data as any).participantes, incluirExcluidos),
  } as PortBriefingSessao;
}

export async function criarSessaoBriefing(dados: Partial<PortBriefingSessao>): Promise<PortBriefingSessao> {
  const dataSessao = dados.data || hojeISO();
  const payload = {
    codigo_formulario: 'FRM.SGP-0013',
    numero_protocolo: dados.numero_protocolo || gerarProtocolo('BRF', dataSessao),
    tema_treinamento: dados.tema_treinamento || 'BRIEFING DE SEGURANÇA',
    tipo: dados.tipo || 'INTERNO',
    data: dataSessao,
    instrutor_responsavel: dados.instrutor_responsavel || '',
    conteudo_programatico:
      dados.conteudo_programatico ||
      `1. Apresentação do Layout da Fábrica TEN - Vídeo institucional e vídeo de segurança;\n2. Apresentação dos procedimentos e rotinas de segurança;\n3. Protocolo de proibição do uso do celular nas áreas produtivas da TEN.`,
    termo_responsabilidade:
      dados.termo_responsabilidade ||
      `Declaro ter recebido as orientações de segurança aplicáveis à minha visita ou atividade, estar ciente das regras gerais de conduta da fábrica e portar as documentações e EPIs exigidos para a minha atuação. Assumo a responsabilidade por qualquer irregularidade constatada em minhas documentações e/ou desvios de conduta durante minha permanência.`,
    status: dados.status || 'ABERTA',
    observacoes: dados.observacoes || null,
    criado_por: dados.criado_por || null,
  };

  const { data, error } = await supabase
    .from('port_briefing_sessoes')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return { ...data, participantes: [] } as PortBriefingSessao;
}

export async function atualizarSessaoBriefing(id: string, dados: Partial<PortBriefingSessao>): Promise<PortBriefingSessao> {
  const { data, error } = await supabase
    .from('port_briefing_sessoes')
    .update({ ...dados, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortBriefingSessao;
}

export async function adicionarParticipanteBriefing(
  sessao_id: string,
  dados: Omit<PortBriefingParticipante, 'id' | 'sessao_id' | 'created_at'>
): Promise<PortBriefingParticipante> {
  const payload = {
    sessao_id,
    data: dados.data || hojeISO(),
    empresa: dados.empresa || '',
    nome: dados.nome || '',
    cpf: dados.cpf ? dados.cpf.replace(/\D/g, '') : '',
    funcao: dados.funcao || '',
    assinatura_digital: dados.assinatura_digital || null,
    validade_dias: dados.validade_dias || BRIEFING_VALIDADE_DIAS,
  };

  const { data, error } = await supabase
    .from('port_briefing_participantes')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as PortBriefingParticipante;
}

export async function salvarAssinaturaParticipanteBriefing(
  participanteId: string,
  assinaturaBase64: string,
  horaAssinatura?: string
): Promise<{ participante: PortBriefingParticipante; sessaoConcluida: boolean }> {
  const hora = horaAssinatura || horaAgora();

  const { data: part, error } = await supabase
    .from('port_briefing_participantes')
    .update({
      assinatura_digital: assinaturaBase64,
    })
    .eq('id', participanteId)
    .select('*')
    .single();

  if (error) throw new Error(error.message);

  let sessaoConcluida = false;
  if (part?.sessao_id) {
    const { data: todos } = await supabase
      .from('port_briefing_participantes')
      .select('id, assinatura_digital')
      .eq('sessao_id', part.sessao_id)
      .is('excluido_em', null);

    const todosAssinaram = todos && todos.length > 0 && todos.every((p: any) => !!p.assinatura_digital);

    if (todosAssinaram) {
      await supabase
        .from('port_briefing_sessoes')
        .update({
          status: 'CONCLUIDA',
          updated_at: new Date().toISOString(),
        })
        .eq('id', part.sessao_id);
      sessaoConcluida = true;
    }
  }

  return {
    participante: part as PortBriefingParticipante,
    sessaoConcluida,
  };
}

export async function removerParticipanteBriefing(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_briefing_participantes')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function restaurarParticipanteBriefing(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_briefing_participantes')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

/** Validade do briefing de segurança: 6 meses (180 dias). */
export const BRIEFING_VALIDADE_DIAS = 180;

export interface ResultadoChecagemBriefing {
  status: 'VALIDO' | 'VENCIDO' | 'NUNCA_REALIZADO';
  participante?: PortBriefingParticipante | null;
  diasRestantes?: number;
  diasDecorridos?: number;
  dataRealizacao?: string;
  mensagem: string;
}

/**
 * Checa o status de validade do Briefing de Segurança por CPF (validade padrão: 6 meses = 180 dias).
 */
export async function checarStatusBriefingCpf(
  cpfLimpo: string,
  validadeDias: number = BRIEFING_VALIDADE_DIAS
): Promise<ResultadoChecagemBriefing> {
  const cpf = cpfLimpo.replace(/\D/g, '');
  if (!cpf || cpf.length < 5) {
    return {
      status: 'NUNCA_REALIZADO',
      mensagem: 'CPF não informado ou inválido.',
    };
  }

  const { data, error } = await supabase
    .from('port_briefing_participantes')
    .select(COLUNAS_PARTICIPANTE_LISTA)
    .eq('cpf', cpf)
    .is('excluido_em', null)
    .order('data', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) {
    return {
      status: 'NUNCA_REALIZADO',
      mensagem: 'Nenhum briefing anterior localizado na base.',
    };
  }

  const dataBriefing = new Date(data.data + 'T00:00:00');
  const hoje = new Date();
  const diffMs = hoje.getTime() - dataBriefing.getTime();
  const diasDecorridos = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const limite = validadeDias || data.validade_dias || BRIEFING_VALIDADE_DIAS;
  const diasRestantes = limite - diasDecorridos;

  if (diasDecorridos > limite) {
    return {
      status: 'VENCIDO',
      participante: data as PortBriefingParticipante,
      diasDecorridos,
      dataRealizacao: data.data,
      mensagem: `Briefing VENCIDO (Realizado há ${diasDecorridos} dias em ${data.data.split('-').reverse().join('/')} — Validade máxima: ${limite} dias).`,
    };
  }

  return {
    status: 'VALIDO',
    participante: data as PortBriefingParticipante,
    diasDecorridos,
    diasRestantes,
    dataRealizacao: data.data,
    mensagem: `Briefing VÁLIDO (Realizado em ${data.data.split('-').reverse().join('/')} — ${diasRestantes} dia(s) restante(s)).`,
  };
}

export async function buscarBriefingValidoPorCpf(cpfLimpo: string, validadeDias: number = BRIEFING_VALIDADE_DIAS): Promise<PortBriefingParticipante | null> {
  const res = await checarStatusBriefingCpf(cpfLimpo, validadeDias);
  if (res.status === 'VALIDO') {
    return res.participante || null;
  }
  return null;
}

export async function excluirSessaoBriefing(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_briefing_sessoes')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function restaurarSessaoBriefing(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_briefing_sessoes')
    .update(marcarRestaurado())
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// =====================================================================
// CADASTRO DE VIGILANTES DA PORTARIA
// =====================================================================

export async function listarVigilantes(apenasAtivos: boolean = false, incluirExcluidos = false): Promise<PortVigilante[]> {
  let query = supabase
    .from('port_vigilantes')
    .select('*')
    .order('nome', { ascending: true });

  if (apenasAtivos) {
    query = query.eq('ativo', true);
  }
  query = apenasVigentes(query, incluirExcluidos);

  const { data, error } = await query;
  if (error) {
    console.error('Erro ao listar vigilantes:', error);
    throw error;
  }
  return (data || []) as PortVigilante[];
}

export async function criarVigilante(dados: {
  nome: string;
  matricula?: string | null;
  empresa?: string;
  funcao?: string;
  turno_preferencial?: string | null;
  data_admissao?: string | null;
  data_nascimento?: string | null;
  ativo?: boolean;
  observacoes?: string | null;
  criado_por?: string | null;
}): Promise<PortVigilante> {
  const { data, error } = await supabase
    .from('port_vigilantes')
    .insert({
      nome: dados.nome.trim(),
      matricula: dados.matricula?.trim() || null,
      empresa: dados.empresa?.trim() || 'PROSEG / PATRIMONIAL',
      funcao: dados.funcao?.trim() || 'Vigilante',
      turno_preferencial: dados.turno_preferencial || 'REVEZAMENTO',
      data_admissao: dados.data_admissao || null,
      data_nascimento: dados.data_nascimento || null,
      ativo: dados.ativo ?? true,
      observacoes: dados.observacoes?.trim() || null,
      criado_por: dados.criado_por || null,
    })
    .select('*')
    .single();

  if (error) {
    console.error('Erro ao cadastrar vigilante:', error);
    throw error;
  }
  return data as PortVigilante;
}

export async function atualizarVigilante(
  id: string,
  dados: Partial<PortVigilante>
): Promise<PortVigilante> {
  const { data, error } = await supabase
    .from('port_vigilantes')
    .update({
      ...dados,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    console.error('Erro ao atualizar vigilante:', error);
    throw error;
  }
  return data as PortVigilante;
}

export async function alternarStatusVigilante(id: string, ativo: boolean): Promise<void> {
  const { error } = await supabase
    .from('port_vigilantes')
    .update({
      ativo,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) {
    console.error('Erro ao alternar status do vigilante:', error);
    throw error;
  }
}

export async function excluirVigilante(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await supabase
    .from('port_vigilantes')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);

  if (error) {
    console.error('Erro ao excluir vigilante:', error);
    throw error;
  }
}

export async function restaurarVigilante(id: string): Promise<void> {
  const { error } = await supabase
    .from('port_vigilantes')
    .update(marcarRestaurado())
    .eq('id', id);

  if (error) {
    console.error('Erro ao restaurar vigilante:', error);
    throw error;
  }
}

// =====================================================================
// 7. MATERIAIS DE SEGURANÇA PATRIMONIAL (FACILITIES / PORTARIA)
// =====================================================================

export async function listarMateriaisSeguranca(somenteAtivos = false, incluirExcluidos = false): Promise<PortMaterialSeguranca[]> {
  let query = supabase
    .from('port_materiais_seguranca')
    .select('*')
    .order('ordem', { ascending: true })
    .order('nome', { ascending: true });

  if (somenteAtivos) {
    query = query.eq('ativo', true);
  }
  query = apenasVigentes(query, incluirExcluidos);

  const { data, error } = await query;
  if (error) {
    console.error('Erro ao listar materiais de seguranca:', error);
    throw new Error(error.message);
  }
  return (data || []) as PortMaterialSeguranca[];
}

export async function criarMaterialSeguranca(
  dados: Omit<PortMaterialSeguranca, 'id' | 'created_at' | 'updated_at'>
): Promise<PortMaterialSeguranca> {
  const { data, error } = await supabase
    .from('port_materiais_seguranca')
    .insert({
      nome: dados.nome.trim(),
      quantidade_padrao: Number(dados.quantidade_padrao) || 1,
      unidade: dados.unidade || 'UN',
      categoria: dados.categoria || 'EQUIPAMENTO',
      ativo: dados.ativo ?? true,
      ordem: Number(dados.ordem) || 0,
      observacoes: dados.observacoes ? dados.observacoes.trim() : null,
    })
    .select('*')
    .single();

  if (error) {
    console.error('Erro ao criar material de seguranca:', error);
    throw new Error(error.message);
  }
  return data as PortMaterialSeguranca;
}

export async function atualizarMaterialSeguranca(
  id: string,
  dados: Partial<PortMaterialSeguranca>
): Promise<PortMaterialSeguranca> {
  const { data, error } = await supabase
    .from('port_materiais_seguranca')
    .update({
      ...(dados.nome ? { nome: dados.nome.trim() } : {}),
      ...(dados.quantidade_padrao !== undefined ? { quantidade_padrao: Number(dados.quantidade_padrao) } : {}),
      ...(dados.unidade ? { unidade: dados.unidade } : {}),
      ...(dados.categoria ? { categoria: dados.categoria } : {}),
      ...(dados.ativo !== undefined ? { ativo: dados.ativo } : {}),
      ...(dados.ordem !== undefined ? { ordem: Number(dados.ordem) } : {}),
      ...(dados.observacoes !== undefined ? { observacoes: dados.observacoes ? dados.observacoes.trim() : null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    console.error('Erro ao atualizar material de seguranca:', error);
    throw new Error(error.message);
  }
  return data as PortMaterialSeguranca;
}

export async function alternarStatusMaterialSeguranca(id: string, ativo: boolean): Promise<void> {
  const { error } = await supabase
    .from('port_materiais_seguranca')
    .update({ ativo, updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    console.error('Erro ao alternar status do material:', error);
    throw new Error(error.message);
  }
}

export async function excluirMaterialSeguranca(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('port_materiais_seguranca')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);

  if (error) {
    console.error('Erro ao excluir material de seguranca:', error);
    throw new Error(error.message);
  }
}

export async function restaurarMaterialSeguranca(id: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('port_materiais_seguranca')
    .update(marcarRestaurado())
    .eq('id', id);

  if (error) {
    console.error('Erro ao restaurar material de seguranca:', error);
    throw new Error(error.message);
  }
}

// =====================================================================
// 8. PASSAGEM DE PLANTÃO DA PORTARIA (FRM.SGP-0010)
// =====================================================================

export async function listarPassagensPlantao(filtros?: {
  status?: PortPassagemPlantaoStatus | 'TODOS';
  turno?: string | 'TODOS';
  dataInicio?: string;
  dataFim?: string;
  termoBusca?: string;
  incluirExcluidos?: boolean;
}): Promise<PortPassagemPlantao[]> {
  let query = supabase
    .from('port_passagem_plantao')
    .select('*')
    .order('data', { ascending: false })
    .order('created_at', { ascending: false });

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.status && filtros.status !== 'TODOS') {
    query = query.eq('status', filtros.status);
  }
  if (filtros?.turno && filtros.turno !== 'TODOS') {
    query = query.eq('turno', filtros.turno);
  }
  if (filtros?.dataInicio) {
    query = query.gte('data', filtros.dataInicio);
  }
  if (filtros?.dataFim) {
    query = query.lte('data', filtros.dataFim);
  }
  if (filtros?.termoBusca) {
    const t = filtros.termoBusca.trim();
    query = query.or(`vigilante_preenchedor.ilike.%${t}%,vigilante_portaria.ilike.%${t}%,vigilante_anterior01.ilike.%${t}%,numero_protocolo.ilike.%${t}%`);
  }

  const { data, error } = await query.limit(200);
  if (error) {
    console.error('Erro ao listar passagens de plantao:', error);
    throw new Error(error.message);
  }
  return (data || []) as unknown as PortPassagemPlantao[];
}

export async function obterPassagemPlantao(id: string): Promise<PortPassagemPlantao | null> {
  const { data, error } = await supabase
    .from('port_passagem_plantao')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('Erro ao obter passagem de plantao:', error);
    throw new Error(error.message);
  }
  return (data as unknown as PortPassagemPlantao) || null;
}

/**
 * Justificativas já digitadas no campo "observação" dos itens conferidos de
 * plantões anteriores — o mesmo punhado de motivos ("AVARIA NO TRANSPORTE",
 * "EQUIPAMENTO EM MANUTENÇÃO"...) se repete a cada plantão. `observacao` fica
 * dentro do array JSONB `itens_conferidos`, por isso não dá pra usar
 * `buscarHistoricoCampoPortaria` (que só lê coluna escalar) — busca as linhas
 * mais recentes e extrai as observações client-side.
 */
export async function buscarHistoricoObservacaoItemPlantao(limite = 30): Promise<string[]> {
  const { data, error } = await supabase
    .from('port_passagem_plantao')
    .select('itens_conferidos')
    .is('excluido_em', null)
    .order('created_at', { ascending: false })
    .limit(60);

  if (error) throw new Error(error.message);

  const vistos = new Set<string>();
  const unicos: string[] = [];
  for (const row of (data || []) as unknown as { itens_conferidos: PortItemConferido[] | null }[]) {
    for (const item of row.itens_conferidos || []) {
      const v = (item.observacao || '').trim();
      if (!v || vistos.has(v)) continue;
      vistos.add(v);
      unicos.push(v);
      if (unicos.length >= limite) return unicos;
    }
  }
  return unicos;
}

export async function criarPassagemPlantao(
  dados: Partial<PortPassagemPlantao>
): Promise<PortPassagemPlantao> {
  const dataPlantao = dados.data || hojeISO();
  const turnoSigla = dados.turno ? dados.turno.substring(0, 3) : undefined;
  // PLT-DDMMAA-TURNO colide quando já existe passagem do mesmo dia e turno —
  // inclusive uma excluída (a exclusão é lógica e a linha guarda o protocolo),
  // como o noturno lançado por engano de manhã e refeito como diurno. Nesse
  // caso cai no sufixo aleatório, como os demais formulários da portaria.
  const protocoloInicial = dados.numero_protocolo || gerarProtocolo('PLT', dataPlantao, turnoSigla);
  const payload = {
    codigo_formulario: 'FRM.SGP-0010',
    data: dataPlantao,
    turno: dados.turno || 'DIURNO',
    horario_inicio: dados.horario_inicio || '06:00',
    horario_fim: dados.horario_fim || '18:00',
    vigilante_preenchedor: dados.vigilante_preenchedor || '',
    vigilante_portaria: dados.vigilante_portaria || '',
    vigilante_ronda01: dados.vigilante_ronda01 || null,
    vigilante_ronda02: dados.vigilante_ronda02 || null,
    vigilante_anterior01: dados.vigilante_anterior01 || null,
    vigilante_anterior02: dados.vigilante_anterior02 || null,
    texto_declaracao: dados.texto_declaracao || null,
    itens_conferidos: dados.itens_conferidos || [],
    status: dados.status || 'EM_ANDAMENTO',
    observacoes: dados.observacoes || null,
    criado_por: dados.criado_por || null,
  };

  try {
    return await inserirComProtocoloUnico<PortPassagemPlantao>(
      (numero_protocolo) => supabase
        .from('port_passagem_plantao')
        .insert({ ...payload, numero_protocolo } as any)
        .select('*')
        .single() as unknown as PromiseLike<{ data: PortPassagemPlantao | null; error: { code?: string; message: string } | null }>,
      protocoloInicial,
      'PLT',
      dataPlantao,
    );
  } catch (err) {
    console.error('Erro ao criar passagem de plantao:', err);
    throw err;
  }
}

export async function atualizarPassagemPlantao(
  id: string,
  dados: Partial<PortPassagemPlantao>
): Promise<PortPassagemPlantao> {
  const { data, error } = await supabase
    .from('port_passagem_plantao')
    .update({
      ...dados,
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    console.error('Erro ao atualizar passagem de plantao:', error);
    throw new Error(error.message);
  }
  return data as unknown as PortPassagemPlantao;
}

/**
 * Encerra o plantão. A nota vai para `observacoes_encerramento` — antes ela
 * era gravada POR CIMA de `observacoes` e apagava o que a equipe anotou no
 * turno. `passadoParaId` liga ao plantão que recebeu o posto.
 */
export async function encerrarPassagemPlantao(
  id: string,
  opcoes: { observacoes?: string; encerradoPor?: string; passadoParaId?: string } = {},
): Promise<PortPassagemPlantao> {
  return atualizarPassagemPlantao(id, {
    status: 'CONCLUIDO',
    encerrado_em: new Date().toISOString(),
    encerrado_por: opcoes.encerradoPor || null,
    observacoes_encerramento: opcoes.observacoes?.trim() || null,
    ...(opcoes.passadoParaId ? { passado_para_id: opcoes.passadoParaId } : {}),
  });
}

/** Plantão em aberto mais recente (não excluído), para oferecer o fechamento ao abrir o próximo. */
export async function ultimoPlantaoEmAberto(): Promise<PortPassagemPlantao | null> {
  const lista = await listarPassagensPlantao({ status: 'EM_ANDAMENTO' });
  return lista[0] ?? null;
}

export async function excluirPassagemPlantao(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('port_passagem_plantao')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);

  if (error) {
    console.error('Erro ao excluir passagem de plantao:', error);
    throw new Error(error.message);
  }
}

export async function restaurarPassagemPlantao(id: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('port_passagem_plantao')
    .update(marcarRestaurado())
    .eq('id', id);

  if (error) {
    console.error('Erro ao restaurar passagem de plantao:', error);
    throw new Error(error.message);
  }
}

// =====================================================================
// 7. TESTE DE ALCOOLEMIA (FRM.SGP-0015)
// =====================================================================

export async function gerarProximoCodigoAlcoolemia(dataISO: string): Promise<string> {
  const { data, error } = await (supabase as any)
    .from('port_alcoolemia_testes')
    .select('codigo_formulario')
    .eq('data', dataISO);

  if (error) {
    console.error('Erro ao consultar codigos de alcoolemia:', error);
  }

  const codigos = (data || []).map((item: any) => item.codigo_formulario);
  const proximoIndice = proximoIndiceCodigo('ALC', codigos);
  return gerarCodigoFormulario('ALC', dataISO, proximoIndice);
}

export async function listarTestesAlcoolemia(filtros?: {
  data?: string;
  dataInicio?: string;
  dataFim?: string;
  turno?: string;
  resultado?: string;
  tipo_vinculo?: string;
  busca?: string;
  incluirExcluidos?: boolean;
}): Promise<PortAlcoolemiaTeste[]> {
  // Mês ou período longo passa de 1.000 linhas: pagina (o PostgREST corta em silêncio).
  return buscarTudo<PortAlcoolemiaTeste>((de, ate) => montarConsultaTestesAlcoolemia(filtros).order('id').range(de, ate));
}

/**
 * Colunas da lista: todas menos a imagem da assinatura (`assinatura_sorteado`,
 * ~56 KB por teste). O livro do mês trazia todas a cada leitura — 190 MB num
 * dia de um só aparelho (Monitor de Desempenho, 27/11/2026). Quem mostra,
 * edita ou imprime chama `comAssinaturaAlcoolemia`. Coluna nova na tabela
 * entra aqui também.
 */
const COLUNAS_LISTA_ALCOOLEMIA = [
  'id', 'codigo_formulario', 'numero_protocolo', 'data', 'horario', 'turno', 'tipo_vinculo', 'pessoa_id',
  'matricula', 'nome', 'empresa', 'cargo_funcao', 'setor_area', 'documento', 'resultado', 'valor_medido',
  'etilometro_codigo', 'vigilante', 'testemunha', 'observacoes', 'criado_por', 'criado_por_nome',
  'excluido_em', 'excluido_por', 'created_at', 'updated_at', 'razao_teste', 'local_teste', 'examinador_nome',
  'examinador_cargo', 'termo_assinado_fisicamente', 'termo_impresso_em', 'fotos', 'assinatura_sorteado_em',
  'local_afericao',
].join(', ');

/** Completa a imagem da assinatura dos testes vindos da lista (só os assinados). */
export async function comAssinaturaAlcoolemia<T extends PortAlcoolemiaTeste>(testes: T[]): Promise<T[]> {
  const ids = testes.filter(faltaImagemAssinatura).map((t) => t.id);
  if (ids.length === 0) return testes;
  const imagens = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 40) {
    const { data, error } = await (supabase as any)
      .from('port_alcoolemia_testes')
      .select('id, assinatura_sorteado')
      .in('id', ids.slice(i, i + 40));
    if (error) throw new Error(error.message);
    for (const r of (data || []) as { id: string; assinatura_sorteado: string | null }[]) {
      if (r.assinatura_sorteado) imagens.set(r.id, r.assinatura_sorteado);
    }
  }
  return mesclarAssinaturas(testes, imagens);
}

function montarConsultaTestesAlcoolemia(filtros?: Parameters<typeof listarTestesAlcoolemia>[0]): any {
  let query: any = (supabase as any)
    .from('port_alcoolemia_testes')
    .select(COLUNAS_LISTA_ALCOOLEMIA);

  query = apenasVigentes(query, filtros?.incluirExcluidos);

  if (filtros?.data) {
    query = query.eq('data', filtros.data);
  } else {
    if (filtros?.dataInicio) {
      query = query.gte('data', filtros.dataInicio);
    }
    if (filtros?.dataFim) {
      query = query.lte('data', filtros.dataFim);
    }
  }

  if (filtros?.turno && filtros.turno !== 'TODOS') {
    query = query.eq('turno', filtros.turno);
  }

  if (filtros?.resultado && filtros.resultado !== 'TODOS') {
    query = query.eq('resultado', filtros.resultado);
  }

  if (filtros?.tipo_vinculo && filtros.tipo_vinculo !== 'TODOS') {
    query = query.eq('tipo_vinculo', filtros.tipo_vinculo);
  }

  if (filtros?.busca && filtros.busca.trim()) {
    const termo = `%${filtros.busca.trim()}%`;
    query = query.or(
      `nome.ilike.${termo},matricula.ilike.${termo},empresa.ilike.${termo},codigo_formulario.ilike.${termo},cargo_funcao.ilike.${termo}`
    );
  }

  return query.order('data', { ascending: false }).order('horario', { ascending: false });
}

export async function obterTesteAlcoolemia(id: string): Promise<PortAlcoolemiaTeste | null> {
  const { data, error } = await (supabase as any)
    .from('port_alcoolemia_testes')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('Erro ao obter teste de alcoolemia:', error);
    throw new Error(error.message);
  }
  return (data as unknown as PortAlcoolemiaTeste) || null;
}

// ---------------------------------------------------------------------
// Fotos do teste de alcoolemia (bucket port-alcoolemia, comprimidas antes)
// ---------------------------------------------------------------------

const BUCKET_ALCOOLEMIA = 'port-alcoolemia';

/** Tira a URL assinada (expira) antes de gravar a lista no banco. */
function semUrlFotos(fotos?: PortAlcoolemiaFoto[] | null): PortAlcoolemiaFoto[] {
  return (fotos || []).map(({ preview_url: _url, ...f }) => f);
}

/**
 * Comprime e sobe as fotos para `<testeId>/...`. Foto que falha não derruba o
 * teste: volta em `falhas` para a tela avisar.
 */
export async function subirFotosAlcoolemia(testeId: string, arquivos: File[]): Promise<{ ok: PortAlcoolemiaFoto[]; falhas: number }> {
  const ok: PortAlcoolemiaFoto[] = [];
  let falhas = 0;
  for (const file of arquivos) {
    try {
      const blob = await comprimirImagemUpload(file);
      const ehJpeg = blob !== file;
      const extensao = ehJpeg ? 'jpg' : (file.name.split('.').pop() || 'jpg').toLowerCase();
      const fotoId = Math.random().toString(36).substring(2, 9);
      const path = `${testeId}/${fotoId}.${extensao}`;
      const mime = ehJpeg ? 'image/jpeg' : file.type;
      const { error } = await supabase.storage.from(BUCKET_ALCOOLEMIA).upload(path, blob, { contentType: mime, upsert: false });
      if (error) throw new Error(error.message);
      ok.push({ id: fotoId, path, name: file.name, size: blob.size, mime_type: mime, created_at: new Date().toISOString() });
    } catch (err) {
      console.warn('Falha no upload de foto do teste de alcoolemia:', err);
      falhas++;
    }
  }
  return { ok, falhas };
}

/** URLs novas (24 h) para as miniaturas; só pede para os testes que têm foto. */
export async function assinarFotosAlcoolemia(testes: PortAlcoolemiaTeste[]): Promise<PortAlcoolemiaTeste[]> {
  const paths = testes.flatMap(t => (t.fotos || []).map(f => f.path)).filter(Boolean);
  if (paths.length === 0) return testes;
  const urls: Record<string, string> = {};
  try {
    const { data } = await supabase.storage.from(BUCKET_ALCOOLEMIA).createSignedUrls(paths, 60 * 60 * 24);
    (data || []).forEach(item => { if (item.path && item.signedUrl) urls[item.path] = item.signedUrl; });
  } catch (err) {
    console.warn('Erro ao assinar fotos da alcoolemia:', err);
  }
  return testes.map(t => (t.fotos?.length ? { ...t, fotos: t.fotos.map(f => ({ ...f, preview_url: urls[f.path] || '' })) } : t));
}

/** Apaga do Storage as fotos tiradas do teste na edição (falha só avisa no console). */
export async function removerFotosAlcoolemia(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const { error } = await supabase.storage.from(BUCKET_ALCOOLEMIA).remove(paths);
  if (error) console.warn('Fotos removidas do teste ficaram no Storage:', error.message);
}

export async function criarTesteAlcoolemia(
  dados: Partial<PortAlcoolemiaTeste>
): Promise<PortAlcoolemiaTeste> {
  const dataTeste = dados.data || hojeISO();
  const codigo = dados.codigo_formulario || (await gerarProximoCodigoAlcoolemia(dataTeste));
  const horario = dados.horario || horaAgora();
  const turno = dados.turno || sugerirTurno();

  const payload = {
    // Id gerado na tela quando há foto: a foto sobe antes, na pasta do teste.
    ...(dados.id ? { id: dados.id } : {}),
    fotos: semUrlFotos(dados.fotos),
    codigo_formulario: codigo,
    numero_protocolo: dados.numero_protocolo || gerarProtocolo('ALC', dataTeste),
    data: dataTeste,
    horario,
    turno,
    tipo_vinculo: dados.tipo_vinculo || 'TEN',
    pessoa_id: dados.pessoa_id || null,
    matricula: dados.matricula ? dados.matricula.trim() : null,
    nome: dados.nome ? dados.nome.trim() : '',
    empresa: dados.empresa ? dados.empresa.trim() : (dados.tipo_vinculo === 'PJ' ? '' : 'TEN'),
    cargo_funcao: dados.cargo_funcao ? dados.cargo_funcao.trim() : null,
    setor_area: dados.setor_area ? dados.setor_area.trim() : null,
    documento: dados.documento ? dados.documento.trim() : null,
    resultado: dados.resultado || 'NEGATIVO',
    valor_medido: typeof dados.valor_medido === 'number' ? dados.valor_medido : 0.0,
    etilometro_codigo: dados.etilometro_codigo ? dados.etilometro_codigo.trim() : null,
    vigilante: dados.vigilante ? dados.vigilante.trim() : null,
    testemunha: dados.testemunha ? dados.testemunha.trim() : null,
    observacoes: dados.observacoes ? dados.observacoes.trim() : null,
    razao_teste: dados.razao_teste || 'ALEATORIO',
    local_teste: dados.local_teste ? dados.local_teste.trim() : 'Ambulatório TEN',
    local_afericao: dados.local_afericao ?? null,
    examinador_nome: dados.examinador_nome ? dados.examinador_nome.trim() : null,
    examinador_cargo: dados.examinador_cargo ? dados.examinador_cargo.trim() : null,
    termo_assinado_fisicamente: dados.termo_assinado_fisicamente ?? false,
    termo_impresso_em: dados.termo_impresso_em || null,
    assinatura_sorteado: dados.assinatura_sorteado || null,
    assinatura_sorteado_em: dados.assinatura_sorteado ? (dados.assinatura_sorteado_em || new Date().toISOString()) : null,
    criado_por: dados.criado_por || null,
    criado_por_nome: dados.criado_por_nome || null,
  };

  // O código tem unique: se outro aparelho gravou o mesmo índice entre a
  // leitura e a gravação, tenta o próximo (código informado pela tela não muda).
  for (let tentativa = 0; ; tentativa += 1) {
    const { data, error } = await (supabase as any)
      .from('port_alcoolemia_testes')
      .insert(payload as any)
      .select('*')
      .single();

    if (!error) return data as unknown as PortAlcoolemiaTeste;
    const codigoRepetido = error.code === '23505' && String(error.message).includes('codigo_formulario');
    if (codigoRepetido && !dados.codigo_formulario && tentativa < 3) {
      payload.codigo_formulario = await gerarProximoCodigoAlcoolemia(dataTeste);
      continue;
    }
    console.error('Erro ao criar teste de alcoolemia:', error);
    throw new Error(error.message);
  }
}

/**
 * Cadastra no livro de alcoolemia as pessoas marcadas com "Fará teste de
 * bafômetro?" num formulário de entrada da Portaria. Um por vez (o código
 * ALC é sequencial no dia). Cada item traz o id já gravado no formulário de
 * origem, para o vínculo valer também sem rede. Falha de um não para os outros.
 */
export async function cadastrarTestesBafometroPortaria(
  itens: { id: string; teste: Partial<PortAlcoolemiaTeste> }[],
): Promise<{ criados: PortAlcoolemiaTeste[]; falhas: number }> {
  const criados: PortAlcoolemiaTeste[] = [];
  let falhas = 0;
  for (const { id, teste } of itens) {
    try {
      criados.push(await criarTesteAlcoolemia({ ...teste, id }));
    } catch (err) {
      console.error('Erro ao cadastrar teste de bafômetro pela portaria:', err);
      falhas += 1;
    }
  }
  return { criados, falhas };
}

/**
 * Atalho dos formulários de entrada com uma pessoa só (Chegada de Transporte,
 * Carretas, Equipamentos): cadastra o teste pendente de quem foi marcado em
 * "Fará teste de bafômetro?". Devolve null se não gravou (o formulário já salvou).
 */
export async function cadastrarBafometroNaEntrada(
  pessoa: PessoaParaBafometro,
  contexto: Parameters<typeof montarTesteBafometroPortaria>[1],
): Promise<PortAlcoolemiaTeste | null> {
  const { criados } = await cadastrarTestesBafometroPortaria([
    { id: crypto.randomUUID(), teste: montarTesteBafometroPortaria(pessoa, contexto) },
  ]);
  return criados[0] ?? null;
}

export async function atualizarTesteAlcoolemia(
  id: string,
  dados: Partial<PortAlcoolemiaTeste>
): Promise<PortAlcoolemiaTeste> {
  const { data, error } = await (supabase as any)
    .from('port_alcoolemia_testes')
    .update({
      // Tela aberta a partir da lista (sem a imagem) não apaga a assinatura.
      ...semApagarAssinatura(dados),
      ...(dados.fotos ? { fotos: semUrlFotos(dados.fotos) } : {}),
      updated_at: new Date().toISOString(),
    } as any)
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    console.error('Erro ao atualizar teste de alcoolemia:', error);
    throw new Error(error.message);
  }
  return data as unknown as PortAlcoolemiaTeste;
}

/** Linha do log de auditoria do teste (tabela port_alcoolemia_testes_log, gravada por trigger). */
export interface AlteracaoAlcoolemia {
  id: number;
  operacao: 'inclusao' | 'alteracao' | 'exclusao' | 'restauracao' | 'exclusao_definitiva';
  alteracoes: { campo: string; de: unknown; para: unknown }[];
  alterado_por_nome: string | null;
  origem: 'app' | 'sistema';
  created_at: string;
}

/**
 * Histórico do teste, do mais recente ao mais antigo. Só o resumo: a linha
 * inteira antes/depois (com assinatura e fotos) fica no banco para auditoria
 * e não precisa trafegar para a tela.
 */
export async function listarLogAlcoolemia(testeId: string): Promise<AlteracaoAlcoolemia[]> {
  const { data, error } = await (supabase as any)
    .from('port_alcoolemia_testes_log')
    .select('id, operacao, alteracoes, alterado_por_nome, origem, created_at')
    .eq('teste_id', testeId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []) as AlteracaoAlcoolemia[];
}

export async function excluirTesteAlcoolemia(id: string, excluidoPor?: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('port_alcoolemia_testes')
    .update(marcarExcluido(excluidoPor))
    .eq('id', id);

  if (error) {
    console.error('Erro ao excluir teste de alcoolemia:', error);
    throw new Error(error.message);
  }
}

export async function restaurarTesteAlcoolemia(id: string): Promise<void> {
  const { error } = await (supabase as any)
    .from('port_alcoolemia_testes')
    .update(marcarRestaurado())
    .eq('id', id);

  if (error) {
    console.error('Erro ao restaurar teste de alcoolemia:', error);
    throw new Error(error.message);
  }
}

export interface AlcoolemiaMetricas {
  total: number;
  negativos: number;
  positivos: number;
  recusas: number;
  pendentes: number;
  colaboradoresTen: number;
  terceirosPj: number;
}

export function calcularMetricasAlcoolemia(testes: PortAlcoolemiaTeste[]): AlcoolemiaMetricas {
  let negativos = 0;
  let positivos = 0;
  let recusas = 0;
  let pendentes = 0;
  let colaboradoresTen = 0;
  let terceirosPj = 0;

  for (const t of testes) {
    if (t.resultado === 'NEGATIVO') negativos++;
    else if (t.resultado === 'POSITIVO') positivos++;
    else if (t.resultado === 'RECUSA') recusas++;
    else if (t.resultado === 'PENDENTE') pendentes++;

    if (t.tipo_vinculo === 'PJ') terceirosPj++;
    else colaboradoresTen++;
  }

  return {
    total: testes.length,
    negativos,
    positivos,
    recusas,
    pendentes,
    colaboradoresTen,
    terceirosPj,
  };
}

export async function obterMetricasAlcoolemia(dataISO: string): Promise<AlcoolemiaMetricas> {
  const testes = await listarTestesAlcoolemia({ data: dataISO });
  return calcularMetricasAlcoolemia(testes);
}

// =====================================================================
// MÉTRICAS CONSOLIDADAS DO PAINEL DA PORTARIA
// =====================================================================

export interface PortariaMetricas {
  equipamentosNoPatio: number;
  transportesNoPatio: number;
  carretasNoPatio: number;
  relatoriosEmAberto: number;
  plantoesEmAberto: number;
  briefingsHoje: number;
  alcoolemiaHoje: number;
}

export async function obterMetricasPortaria(): Promise<PortariaMetricas> {
  const hoje = hojeISO();

  const [
    { count: eqCount },
    { count: trCount },
    { count: crCount },
    { count: relCount },
    { count: pltCount },
    { count: brfCount },
    { count: alcCount },
  ] = await Promise.all([
    supabase.from('port_controle_equipamentos').select('*', { count: 'exact', head: true }).is('excluido_em', null).eq('status', 'NO_PATIO'),
    supabase.from('port_registro_transportes').select('*', { count: 'exact', head: true }).is('excluido_em', null).eq('status', 'NO_PATIO'),
    supabase.from('port_controle_carretas').select('*', { count: 'exact', head: true }).is('excluido_em', null).in('status', ['NO_PATIO', 'DESCARREGANDO']),
    supabase.from('port_relatorio_portaria').select('*', { count: 'exact', head: true }).is('excluido_em', null).eq('status', 'EM_ANDAMENTO'),
    supabase.from('port_passagem_plantao').select('*', { count: 'exact', head: true }).is('excluido_em', null).eq('status', 'EM_ANDAMENTO'),
    supabase.from('port_briefing_participantes').select('*', { count: 'exact', head: true }).is('excluido_em', null).eq('data', hoje),
    (supabase as any).from('port_alcoolemia_testes').select('*', { count: 'exact', head: true }).is('excluido_em', null).eq('data', hoje),
  ]);

  return {
    equipamentosNoPatio: eqCount || 0,
    transportesNoPatio: trCount || 0,
    carretasNoPatio: crCount || 0,
    relatoriosEmAberto: relCount || 0,
    plantoesEmAberto: pltCount || 0,
    briefingsHoje: brfCount || 0,
    alcoolemiaHoje: alcCount || 0,
  };
}

/** Ficha cega que a entrega de material abriu no almoxarifado (trigger no banco). */
export interface FichaCegaDaOcorrencia {
  codigo: string;
  status: string;
  qtd_volumes_contada: number | null;
  almox_confirmado_por: string | null;
  almox_confirmado_em: string | null;
  nao_chegou_motivo: string | null;
  nao_se_aplica_motivo?: string | null;
}

export async function fichaCegaDaOcorrencia(ocorrenciaId: string): Promise<FichaCegaDaOcorrencia | null> {
  const { data, error } = await (supabase.from as any)('alm_receb_cargas')
    .select('codigo, status, qtd_volumes_contada, almox_confirmado_por, almox_confirmado_em, nao_chegou_motivo, nao_se_aplica_motivo')
    .eq('port_ocorrencia_id', ocorrenciaId)
    .eq('excluido', false)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as FichaCegaDaOcorrencia | null) ?? null;
}
