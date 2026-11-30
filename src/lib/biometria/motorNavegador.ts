/**
 * Motor NBIS no navegador: o MESMO módulo da Edge Function
 * (supabase/functions/_shared/nbis), carregado só quando uma tela de
 * biometria abre. No navegador ele serve para avisar na hora (qualidade,
 * minúcias) e para o Laboratório; a decisão que vale é a do servidor.
 */
import type { ImagemCinza, MotorBiometrico } from '../../../supabase/functions/_shared/nbis/motor';
import { supabase } from '../../db/supabaseClient';

export type { ImagemCinza, MotorBiometrico, Minucias, QualidadeImagem } from '../../../supabase/functions/_shared/nbis/motor';

/** Resolução do U.are.U 4500/5100: 500 ppi. */
export const PPI_LEITOR = 500;

let motor: Promise<MotorBiometrico> | null = null;

export function carregarMotor(): Promise<MotorBiometrico> {
  if (!motor) {
    motor = import('../../../supabase/functions/_shared/nbis/motor').then((m) => m.carregarMotorNbis());
    motor.catch(() => { motor = null; });
  }
  return motor;
}

/** PNG (base64 padrão) → cinza 8 bits, pelo decodificador do navegador. */
export async function pngParaCinza(pngBase64: string, ppi = PPI_LEITOR): Promise<ImagemCinza> {
  const bin = atob(pngBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const { width: w, height: h } = bitmap;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas indisponível neste navegador.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const pixels = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    pixels[i] = (rgba[o] * 299 + rgba[o + 1] * 587 + rgba[o + 2] * 114) / 1000;
  }
  return { largura: w, altura: h, pixels, ppi };
}

function paraBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export interface DiagnosticoServidor {
  motor: string;
  minucias: number;
  nfiq: number;
  msExtracao: number;
  msNfiq: number;
  /** 8 comparações = uma assinatura com 2 dedos × 4 amostras. */
  msOitoComparacoes: number;
  msTotal: number;
}

/**
 * Manda a imagem para a Edge Function `biometria` (ação `diagnostico`) e
 * devolve o tempo gasto LÁ. Não grava nada. Prazo de 30 s (a função de
 * Edge não passa pela fila offline nem pelo prazo da rede do pátio).
 */
export async function diagnosticarNoServidor(img: ImagemCinza): Promise<DiagnosticoServidor> {
  const { data, error } = await supabase.functions.invoke('biometria', {
    body: {
      acao: 'diagnostico',
      imagem: { largura: img.largura, altura: img.altura, ppi: img.ppi ?? PPI_LEITOR, pixels: paraBase64(img.pixels) },
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (error) {
    const corpo = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error((corpo as { error?: string } | null)?.error ?? error.message);
  }
  return data as DiagnosticoServidor;
}

export interface FichaTesteSelada {
  /** true = certificado temporário da função (sem os segredos SELO_TESTE_*). */
  seloEfemero: boolean;
  pdf: Uint8Array;
  nomeArquivo: string;
  hashPdf: string;
  conferencia: { escore: number; escoresPorAmostra: number[]; limiar: number; nfiq: number };
  carimbo: { tsa: string; horario: string } | null;
  erroCarimbo: string | null;
  verificacao: { integro: boolean; impressaoCertificado: string; titular: string; carimbo: { horario: string; conferido: boolean; emissor: string } | null };
  ms: { conferenciaEEvidencia: number; selo: number };
}

/**
 * Manda a ficha de TESTE (PDF gerado aqui) + a leitura da assinatura + as
 * amostras do cadastro para a Edge Function, que confere a digital, anexa a
 * evidência e lacra com o Selo SISTEN de teste. Nada é gravado no servidor.
 * Prazo de 90 s: o carimbo do tempo depende de carimbadoras externas.
 */
export async function gerarFichaTesteSelada(params: {
  pdf: Uint8Array;
  assinaturaPng: string;
  cadastroPng: string[];
  limiar: number;
  ficha: { codigo: string; colaborador: string; registro: string; dataEntrega: string };
  estacao: string;
  leitorUid: string;
}): Promise<FichaTesteSelada> {
  const { data, error } = await supabase.functions.invoke('biometria', {
    body: { acao: 'ficha_teste', ...params, pdf: paraBase64(params.pdf) },
    signal: AbortSignal.timeout(90_000),
  });
  if (error) {
    const corpo = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error((corpo as { error?: string } | null)?.error ?? error.message);
  }
  const r = data as Omit<FichaTesteSelada, 'pdf'> & { pdf: string };
  const bin = atob(r.pdf);
  const pdf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) pdf[i] = bin.charCodeAt(i);
  return { ...r, pdf };
}
