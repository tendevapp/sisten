/**
 * Laboratório biométrico (Fase 0 do plano de assinatura por digital).
 *
 * Tudo em memória da aba: nada vai ao banco, nada fica no aparelho. Serve para
 * medir, com o leitor e as pessoas reais do pátio, se o motor NBIS reconhece
 * bem e qual limiar usar — antes de construir cadastro e assinatura de verdade.
 *
 * Participantes são identificados por CÓDIGO (P01-indD), nunca por nome:
 * digital é dado sensível (LGPD) e o CSV exportado só leva códigos e escores.
 */
import type { Minucias } from '../../../supabase/functions/_shared/nbis/motor';

/** Amostras por dedo no cadastro (o plano usa 4: vale o maior escore). */
export const AMOSTRAS_CADASTRO = 4;
export const LIMIAR_PADRAO = 40;

export interface AmostraLab {
  id: string;
  pngBase64: string;
  minucias: Minucias;
  nfiq: number;
  msExtracao: number;
}

export interface ParticipanteLab {
  codigo: string;
  cadastro: AmostraLab[];
}

export interface TentativaLab {
  id: string;
  hora: Date;
  /** Quem de fato pôs o dedo (informado pelo operador). */
  declarado: string;
  /** PNG da leitura (só na memória da aba) — vira a assinatura da ficha de teste. */
  pngBase64: string;
  /** Maior escore da tentativa contra o cadastro de cada participante. */
  escores: Record<string, number>;
  nfiq: number;
  minucias: number;
  msExtracao: number;
  msComparacao: number;
}

const CODIGO = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/;

/** Devolve a mensagem de erro, ou null se o código serve. */
export function validarCodigoParticipante(codigo: string, existentes: string[]): string | null {
  const c = codigo.trim();
  if (!c) return 'Informe um código (ex.: P01-indD).';
  if (!CODIGO.test(c)) return 'Use só letras, números e hífen (até 24). Não use o nome da pessoa.';
  if (/\s/.test(codigo.trim())) return 'Sem espaços.';
  if (existentes.some((e) => e.toLowerCase() === c.toLowerCase())) return 'Esse código já existe.';
  return null;
}

/**
 * Compara a amostra com o cadastro de cada participante (melhor das N
 * amostras). `compararComVarios` é o do motor (1:N com probe preparada).
 */
export function escoresContraCadastros(
  probe: Minucias,
  participantes: ParticipanteLab[],
  compararComVarios: (probe: Minucias, galeria: Minucias[]) => number[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of participantes) {
    if (!p.cadastro.length) continue;
    const s = compararComVarios(probe, p.cadastro.map((a) => a.minucias));
    out[p.codigo] = Math.max(0, ...s);
  }
  return out;
}

export interface ResumoLab {
  tentativas: number;
  /** Tentativas cujo declarado tem cadastro. */
  genuinas: number;
  recusasIndevidas: number;
  /** % de vezes que a pessoa certa ficou abaixo do limiar (FNMR). */
  taxaRecusaIndevida: number;
  /** Comparações contra cadastros de OUTRAS pessoas. */
  impostoras: number;
  aceitesIndevidos: number;
  /** % de vezes que outra pessoa passou do limiar (FMR). */
  taxaAceiteIndevido: number;
  maiorEscoreImpostor: number;
  menorEscoreGenuino: number | null;
}

export function resumirTentativas(tentativas: TentativaLab[], limiar: number): ResumoLab {
  let genuinas = 0, recusas = 0, impostoras = 0, aceites = 0, maiorImp = 0;
  let menorGen: number | null = null;
  for (const t of tentativas) {
    for (const [codigo, s] of Object.entries(t.escores)) {
      if (codigo === t.declarado) {
        genuinas++;
        if (s < limiar) recusas++;
        menorGen = menorGen === null ? s : Math.min(menorGen, s);
      } else {
        impostoras++;
        if (s >= limiar) aceites++;
        maiorImp = Math.max(maiorImp, s);
      }
    }
  }
  const pct = (a: number, b: number) => (b ? (100 * a) / b : 0);
  return {
    tentativas: tentativas.length,
    genuinas,
    recusasIndevidas: recusas,
    taxaRecusaIndevida: pct(recusas, genuinas),
    impostoras,
    aceitesIndevidos: aceites,
    taxaAceiteIndevido: pct(aceites, impostoras),
    maiorEscoreImpostor: maiorImp,
    menorEscoreGenuino: menorGen,
  };
}

/** Taxas em vários limiares — mostra onde cortar. */
export function curvaLimiares(tentativas: TentativaLab[], limiares = [20, 25, 30, 35, 40, 45, 50, 60]) {
  return limiares.map((limiar) => {
    const r = resumirTentativas(tentativas, limiar);
    return { limiar, taxaRecusaIndevida: r.taxaRecusaIndevida, taxaAceiteIndevido: r.taxaAceiteIndevido };
  });
}

/** CSV só com códigos, escores e tempos — sem imagem nem minúcias. */
export function tentativasParaCsv(tentativas: TentativaLab[], limiar: number): string {
  const linhas = ['hora;declarado;comparado_com;tipo;escore;resultado;nfiq;minucias;ms_extracao;ms_comparacao'];
  for (const t of tentativas) {
    for (const [codigo, s] of Object.entries(t.escores)) {
      const tipo = codigo === t.declarado ? 'genuina' : 'impostora';
      const passou = s >= limiar;
      const resultado = tipo === 'genuina' ? (passou ? 'aceita' : 'RECUSA INDEVIDA') : (passou ? 'ACEITE INDEVIDO' : 'recusada');
      linhas.push([
        t.hora.toISOString(), t.declarado, codigo, tipo, s, resultado,
        t.nfiq, t.minucias, t.msExtracao.toFixed(0), t.msComparacao.toFixed(1),
      ].join(';'));
    }
  }
  return linhas.join('\n');
}
