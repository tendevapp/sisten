/**
 * Biometria no app — cadastro de digitais e assinatura da Ficha de EPI.
 *
 * O navegador só captura o PNG do leitor e manda para a Edge Function
 * `biometria`, que confere, grava e sela. Nada disso passa pela fila offline:
 * sem rede a ficha continua pendente e a digital é coletada depois
 * (CLAUDE.md §3). Toda chamada tem prazo.
 */
import { supabase } from '../../db/supabaseClient';

/** ISO/IEC 19794 — numeração dos dedos. */
export const DEDOS: { numero: number; nome: string }[] = [
  { numero: 2, nome: 'Indicador direito' },
  { numero: 7, nome: 'Indicador esquerdo' },
  { numero: 1, nome: 'Polegar direito' },
  { numero: 6, nome: 'Polegar esquerdo' },
  { numero: 3, nome: 'Médio direito' },
  { numero: 8, nome: 'Médio esquerdo' },
  { numero: 4, nome: 'Anelar direito' },
  { numero: 9, nome: 'Anelar esquerdo' },
  { numero: 5, nome: 'Mínimo direito' },
  { numero: 10, nome: 'Mínimo esquerdo' },
];
export const nomeDedo = (n: number | null | undefined) => DEDOS.find((d) => d.numero === n)?.nome ?? '—';

/** Leituras por dedo no cadastro (a função aceita 3 ou 4). */
export const LEITURAS_CADASTRO = 4;

export interface SituacaoDedo {
  dedo: number;
  amostras: number;
  cadastrado_em: string;
  cadastrado_por_nome: string | null;
}

/** Dedos com cadastro ativo (só metadados — template e imagem nunca saem do servidor). */
export async function situacaoDigitais(pessoaId: string): Promise<SituacaoDedo[]> {
  // RPC fora dos tipos gerados (mesmo padrão de ssmaFichaEpiApi).
  const { data, error } = await (supabase.rpc as any)('bio_situacao_pessoa', { p_pessoa_id: pessoaId })
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return (data ?? []) as SituacaoDedo[];
}

export class ErroBiometria extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(mensagem: string, status: number, extra: Record<string, unknown> = {}) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

async function chamar<T>(corpo: Record<string, unknown>, prazoMs: number): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ErroBiometria('Sem rede: a digital é conferida no servidor. A ficha continua pendente — colete a digital quando a conexão voltar.', 0);
  }
  const { data, error } = await supabase.functions.invoke('biometria', { body: corpo, signal: AbortSignal.timeout(prazoMs) });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const resp = await ctx?.json?.().catch(() => null) as ({ error?: string } & Record<string, unknown>) | null;
    if (resp?.error) throw new ErroBiometria(resp.error, ctx?.status ?? 500, resp);
    if ((error as Error).name === 'AbortError' || /timeout|aborted/i.test((error as Error).message)) {
      throw new ErroBiometria('O servidor demorou para responder. Tente de novo.', 0);
    }
    throw new ErroBiometria('Não foi possível falar com o servidor da biometria. Confira a rede.', 0);
  }
  return data as T;
}

export interface ResultadoCadastroDedo {
  ok: true;
  dedo: number;
  amostras: number;
  nfiq: number[];
}

/** Grava 3–4 leituras de um dedo (PNG em base64, como vem do leitor). */
export function cadastrarDedo(params: { pessoaId: string; dedo: number; amostras: string[] }): Promise<ResultadoCadastroDedo> {
  return chamar({
    acao: 'cadastrar_dedo',
    pessoa_id: params.pessoaId,
    dedo: params.dedo,
    amostras: params.amostras,
    termo_confirmado: true,
  }, 60_000);
}

export interface ResultadoAssinatura {
  escore: number;
  limiar: number;
  dedo: number | null;
  seloProvisorio: boolean;
  impressaoCertificado: string;
  fichas: { ficha_id: string; codigo: string; ok: boolean; erro?: string; carimbo?: { tsa: string; horario: string } | null }[];
}

/** Até 6 fichas por chamada (limite de CPU da Edge Function). */
export const FICHAS_POR_CHAMADA = 6;

/**
 * Assina fichas PENDENTES do mesmo colaborador com uma leitura. Mais de 6
 * fichas vão em lotes, com a mesma leitura (cada lote confere de novo).
 */
export async function assinarFichasComDigital(params: {
  fichaIds: string[];
  png: string;
  leitorUid?: string;
  estacao?: string;
}): Promise<ResultadoAssinatura> {
  let final: ResultadoAssinatura | null = null;
  for (let i = 0; i < params.fichaIds.length; i += FICHAS_POR_CHAMADA) {
    const r = await chamar<ResultadoAssinatura>({
      acao: 'assinar_ficha_epi',
      ficha_ids: params.fichaIds.slice(i, i + FICHAS_POR_CHAMADA),
      png: params.png,
      leitor_uid: params.leitorUid,
      estacao: params.estacao,
    }, 120_000);
    final = final ? { ...r, fichas: [...final.fichas, ...r.fichas] } : r;
  }
  if (!final) throw new ErroBiometria('Nenhuma ficha informada.', 400);
  return final;
}

/** Baixa o comprovante selado (PDF) de uma ficha assinada por digital. */
export async function baixarComprovanteBiometria(fichaId: string): Promise<{ confere: boolean }> {
  const r = await chamar<{ pdf: string; nomeArquivo: string; confereComRegistro: boolean; verificacao: { integro: boolean } }>(
    { acao: 'comprovante_ficha_epi', ficha_id: fichaId }, 30_000);
  const bin = atob(r.pdf);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = r.nomeArquivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { confere: r.confereComRegistro && r.verificacao.integro };
}
