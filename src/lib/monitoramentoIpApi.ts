/**
 * Cliente Supabase para monitoramento de IP por usuario:
 * - registro fire-and-forget de login/sessao/troca de IP via RPC server-side;
 * - consulta de acessos classificados e gestao da whitelist (somente admin via RLS).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../db/supabaseClient';
import {
  dataInicioPeriodo,
  normalizarEntradaCidr,
  type AcessoIpRegistro,
  type ClassificacaoIp,
  type IpConfiavelCorporativo,
  type PeriodoMonitorIp,
  type SolicitacaoCadastroIp,
  type TipoEventoIp,
} from './monitoramentoIp';

const SESSION_KEY = 'usage_session_id';
const INTERVALO_MIN_SESSAO_MS = 10 * 60 * 1000;

let ultimoEnvioSessaoMs = 0;
let ultimoEnvioLoginMs = 0;
let ultimoIpDetectado: { ip: string | null; pais: string | null } = { ip: null, pais: null };
let ultimoResultadoIp: ResultadoRegistroIp | null = null;
const listenersResultadoIp = new Set<(res: ResultadoRegistroIp) => void>();

function obterClienteSemTipagemRestrita(): SupabaseClient | null {
  return supabase ? (supabase as unknown as SupabaseClient) : null;
}

function obterOuCriarSessionId(): string {
  try {
    const existente = sessionStorage.getItem(SESSION_KEY);
    if (existente) return existente;
    const novo =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem(SESSION_KEY, novo);
    return novo;
  } catch {
    return `sess_${Date.now()}`;
  }
}

export interface ResultadoRegistroIp {
  ok: boolean;
  ip?: string;
  tipo_evento?: TipoEventoIp;
  pais?: string | null;
  classificacao?: ClassificacaoIp;
  solicitacao_pendente?: boolean;
  motivo?: string;
}

export interface ResultadoSolicitacaoIp {
  ok: boolean;
  id?: string;
  ip?: string;
  pais?: string | null;
  ja_pendente?: boolean;
  ja_confiavel?: boolean;
  motivo?: string;
}

export function onResultadoRegistroIp(cb: (res: ResultadoRegistroIp) => void): () => void {
  listenersResultadoIp.add(cb);
  return () => {
    listenersResultadoIp.delete(cb);
  };
}

export function obterUltimoResultadoRegistroIp(): ResultadoRegistroIp | null {
  return ultimoResultadoIp;
}

export function limparCacheRegistroIp(): void {
  ultimoEnvioSessaoMs = 0;
  ultimoEnvioLoginMs = 0;
  ultimoIpDetectado = { ip: null, pais: null };
  ultimoResultadoIp = null;
}

/**
 * Registra o IP do usuario autenticado no servidor.
 * Nunca lanca excecao para a UI: falhas de rede ou offline sao ignoradas.
 */
export async function registrarAcessoIp(
  tipoEvento: 'login' | 'sessao' = 'sessao',
  opcoes?: { forcar?: boolean },
): Promise<ResultadoRegistroIp | null> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) return null;

  const agora = Date.now();
  if (!opcoes?.forcar) {
    if (tipoEvento === 'login' && agora - ultimoEnvioLoginMs < 15_000) {
      return null;
    }
    if (tipoEvento === 'sessao' && agora - ultimoEnvioSessaoMs < INTERVALO_MIN_SESSAO_MS) {
      return null;
    }
  }

  if (tipoEvento === 'login') ultimoEnvioLoginMs = agora;
  ultimoEnvioSessaoMs = agora;

  try {
    const { data, error } = await client.rpc('registrar_acesso_ip', {
      p_tipo_evento: tipoEvento,
      p_session_id: obterOuCriarSessionId(),
    });
    if (error) {
      console.debug('monitoramentoIp: falha ao registrar acesso (ignorado)', error.message);
      return null;
    }
    const res = (data ?? null) as ResultadoRegistroIp | null;
    if (res?.ok && res.ip) {
      ultimoIpDetectado = { ip: res.ip, pais: res.pais ?? null };
      ultimoResultadoIp = res;
      listenersResultadoIp.forEach(cb => {
        try {
          cb(res);
        } catch {
          // Listener com erro nao deve quebrar o fluxo de login.
        }
      });
    }
    return res;
  } catch (err) {
    console.debug('monitoramentoIp: erro ao registrar acesso (ignorado)', err);
    return null;
  }
}

export function obterUltimoIpDetectadoCache(): { ip: string | null; pais: string | null } {
  return ultimoIpDetectado;
}

export async function detectarMeuIpAtual(): Promise<{ ip: string | null; pais: string | null }> {
  const res = await registrarAcessoIp('sessao', { forcar: true });
  if (res?.ok && res.ip) {
    return { ip: res.ip, pais: res.pais ?? null };
  }
  return ultimoIpDetectado;
}

export async function listarAcessosIp(periodo: PeriodoMonitorIp = '7d'): Promise<AcessoIpRegistro[]> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) return [];

  const inicio = dataInicioPeriodo(periodo);
  let query = client
    .from('vw_core_acessos_ip_monitor')
    .select('*')
    .order('ultimo_visto_em', { ascending: false })
    .limit(2000);

  if (inicio) {
    query = query.gte('ultimo_visto_em', inicio);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Falha ao carregar monitoramento de IPs: ${error.message}`);
  }
  return (data ?? []) as AcessoIpRegistro[];
}

export async function listarIpsConfiaveis(): Promise<IpConfiavelCorporativo[]> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) return [];

  const { data, error } = await client
    .from('core_ips_confiaveis')
    .select('*')
    .order('ativo', { ascending: false })
    .order('rotulo', { ascending: true });

  if (error) {
    throw new Error(`Falha ao carregar redes confiáveis: ${error.message}`);
  }
  return (data ?? []) as IpConfiavelCorporativo[];
}

export async function adicionarIpConfiavel(params: {
  cidr: string;
  rotulo: string;
  descricao?: string;
  criadoPor: string;
}): Promise<IpConfiavelCorporativo> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const validacao = normalizarEntradaCidr(params.cidr);
  if (!validacao.valido) {
    throw new Error(validacao.erro || 'IP ou CIDR inválido.');
  }

  const rotulo = params.rotulo.trim();
  if (rotulo.length < 2) {
    throw new Error('Informe um rótulo descritivo para a rede (mínimo 2 caracteres).');
  }

  const { data, error } = await client
    .from('core_ips_confiaveis')
    .insert({
      cidr: validacao.normalizado,
      rotulo,
      descricao: params.descricao?.trim() || null,
      ativo: true,
      criado_por: params.criadoPor,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(`O endereço/faixa ${validacao.normalizado} já está cadastrado na lista confiável.`);
    }
    throw new Error(`Falha ao cadastrar rede confiável: ${error.message}`);
  }
  return data as IpConfiavelCorporativo;
}

export async function alternarIpConfiavel(id: string, ativo: boolean): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const { error } = await client
    .from('core_ips_confiaveis')
    .update({ ativo, atualizado_em: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    throw new Error(`Falha ao atualizar status da rede: ${error.message}`);
  }
}

export async function removerIpConfiavel(id: string): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const { error } = await client
    .from('core_ips_confiaveis')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(`Falha ao remover rede confiável: ${error.message}`);
  }
}

export async function aprovarIpParaUsuario(params: {
  userId: string;
  ip: string;
  rotulo?: string;
  aprovadoPor: string;
}): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const { error } = await client
    .from('core_usuarios_ips_conhecidos')
    .upsert(
      {
        user_id: params.userId,
        ip_address: params.ip.trim(),
        rotulo: params.rotulo?.trim() || 'IP aprovado pelo administrador',
        aprovado_por: params.aprovadoPor,
        aprovado_em: new Date().toISOString(),
      },
      { onConflict: 'user_id,ip_address' },
    );

  if (error) {
    throw new Error(`Falha ao aprovar IP para o usuário: ${error.message}`);
  }
}

export async function revogarIpDoUsuario(id: string): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const { error } = await client
    .from('core_usuarios_ips_conhecidos')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(`Falha ao remover confiança do IP: ${error.message}`);
  }
}

export async function solicitarCadastroRedeIp(observacao?: string): Promise<ResultadoSolicitacaoIp> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const { data, error } = await client.rpc('solicitar_cadastro_rede_ip', {
    p_observacao: observacao?.trim() || null,
  });

  if (error) {
    throw new Error(`Falha ao enviar solicitação de cadastro de rede: ${error.message}`);
  }

  const res = (data ?? { ok: false, motivo: 'resposta_vazia' }) as ResultadoSolicitacaoIp;
  if (!res.ok) {
    throw new Error('Não foi possível identificar sua rede atual para solicitar o cadastro.');
  }

  if (ultimoResultadoIp && ultimoResultadoIp.ip === res.ip) {
    ultimoResultadoIp = { ...ultimoResultadoIp, solicitacao_pendente: !res.ja_confiavel };
  }

  return res;
}

export async function listarSolicitacoesIp(): Promise<SolicitacaoCadastroIp[]> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) return [];

  const { data, error } = await client
    .from('vw_core_solicitacoes_ip')
    .select('*')
    .order('criado_em', { ascending: false })
    .limit(500);

  if (error) {
    throw new Error(`Falha ao carregar solicitações de cadastro de rede: ${error.message}`);
  }
  return (data ?? []) as SolicitacaoCadastroIp[];
}

export async function aprovarSolicitacaoComoCorporativa(params: {
  solicitacao: SolicitacaoCadastroIp;
  adminId: string;
  rotulo?: string;
}): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const validacao = normalizarEntradaCidr(params.solicitacao.ip_texto);
  if (!validacao.valido) {
    throw new Error(validacao.erro || 'IP inválido.');
  }

  // Insere na whitelist se ainda nao existir exatamente este CIDR.
  const { error: insertErr } = await client
    .from('core_ips_confiaveis')
    .insert({
      cidr: validacao.normalizado,
      rotulo: params.rotulo?.trim() || 'Rede Corporativa',
      descricao: `Cadastrada via solicitação de ${params.solicitacao.user_name || params.solicitacao.email || 'usuário'}`,
      ativo: true,
      criado_por: params.adminId,
    });

  if (insertErr && insertErr.code !== '23505') {
    throw new Error(`Falha ao cadastrar rede corporativa: ${insertErr.message}`);
  }

  const agora = new Date().toISOString();
  const { error: updateErr } = await client
    .from('core_solicitacoes_ip')
    .update({
      status: 'aprovada',
      resolucao_tipo: 'corporativo',
      resolvido_por: params.adminId,
      resolvido_em: agora,
      atualizado_em: agora,
    })
    .eq('ip_address', params.solicitacao.ip_texto)
    .eq('status', 'pendente');

  if (updateErr) {
    throw new Error(`Rede cadastrada, mas falhou ao atualizar solicitação: ${updateErr.message}`);
  }
}

export async function aprovarSolicitacaoParaUsuario(params: {
  solicitacao: SolicitacaoCadastroIp;
  adminId: string;
  adminNome: string;
}): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  await aprovarIpParaUsuario({
    userId: params.solicitacao.user_id,
    ip: params.solicitacao.ip_texto,
    rotulo: `Aprovado por ${params.adminNome}`,
    aprovadoPor: params.adminId,
  });

  const agora = new Date().toISOString();
  const { error } = await client
    .from('core_solicitacoes_ip')
    .update({
      status: 'aprovada',
      resolucao_tipo: 'confiavel_usuario',
      resolvido_por: params.adminId,
      resolvido_em: agora,
      atualizado_em: agora,
    })
    .eq('id', params.solicitacao.id);

  if (error) {
    throw new Error(`IP aprovado, mas falhou ao concluir solicitação: ${error.message}`);
  }
}

export async function rejeitarSolicitacaoIp(params: {
  id: string;
  adminId: string;
}): Promise<void> {
  const client = obterClienteSemTipagemRestrita();
  if (!client) throw new Error('Supabase não inicializado.');

  const agora = new Date().toISOString();
  const { error } = await client
    .from('core_solicitacoes_ip')
    .update({
      status: 'rejeitada',
      resolucao_tipo: 'rejeitada',
      resolvido_por: params.adminId,
      resolvido_em: agora,
      atualizado_em: agora,
    })
    .eq('id', params.id);

  if (error) {
    throw new Error(`Falha ao rejeitar solicitação: ${error.message}`);
  }
}

