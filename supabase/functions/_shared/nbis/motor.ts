/**
 * Motor biométrico NBIS (NIST) em WebAssembly — a mesma peça roda na Edge
 * Function `biometria` (Deno), nas telas de biometria do app (import
 * dinâmico) e nos testes (Node).
 *
 * Só TypeScript "apagável" (sem enum/namespace): o Node roda este arquivo
 * direto, sem compilar.
 *
 * Template = lista de minúcias (x, y, θ, q) no formato "NIST internal" do
 * bozorth3. Guardado como bytes (ver `minuciasParaBytes`) com o nome do motor,
 * para poder trocar de motor e regerar a partir das imagens.
 */
import criarNbis from './nbis.mjs';

export const MOTOR_NBIS = 'nbis-5.0.0';

/** Abaixo disso o bozorth3 nem compara (MIN_COMPUTABLE_BOZORTH_MINUTIAE). */
export const MINIMO_MINUCIAS = 10;

/** mindtct raramente passa de 200; 1000 é o teto do próprio bozorth3. */
const MAX_MINUCIAS = 1000;

export interface ImagemCinza {
  largura: number;
  altura: number;
  /** 8 bits por pixel, linha a linha, 0 = preto (crista). */
  pixels: Uint8Array;
  /** Resolução do leitor. U.are.U: 500. */
  ppi?: number;
}

/** 4 inteiros por minúcia: x, y, θ (graus), qualidade (0–100). */
export type Minucias = Int32Array;

export interface QualidadeImagem {
  /** NFIQ 1: 1 ótima · 2 boa · 3 regular · 4 ruim · 5 inútil. */
  nfiq: number;
  confianca: number;
}

export interface MotorBiometrico {
  motor: string;
  /** `realce` (padrão: sim) estica o contraste antes, como o -b do mindtct —
   *  melhorou a recusa indevida nas bases FVC2002/2004 sem piorar o falso aceite. */
  extrair(img: ImagemCinza, opcoes?: { realce?: boolean }): Minucias;
  comparar(a: Minucias, b: Minucias): number;
  /** 1:N — prepara a probe uma vez e compara com cada item da galeria. */
  compararComVarios(probe: Minucias, galeria: Minucias[]): number[];
  qualidade(img: ImagemCinza): QualidadeImagem;
}

interface ModuloNbis {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  HEAPF32: Float32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _sisten_nbis_extrair(img: number, w: number, h: number, ppi: number, realce: number, saida: number, max: number): number;
  _sisten_nbis_comparar(a: number, na: number, b: number, nb: number): number;
  _sisten_nbis_preparar_probe(a: number, na: number): number;
  _sisten_nbis_comparar_com_probe(b: number, nb: number): number;
  _sisten_nbis_nfiq(img: number, w: number, h: number, ppi: number, conf: number): number;
}

let carregando: Promise<MotorBiometrico> | null = null;

/** Carrega o WASM uma vez por processo/aba. */
export function carregarMotorNbis(): Promise<MotorBiometrico> {
  if (!carregando) {
    carregando = (criarNbis() as Promise<ModuloNbis>).then(criarMotor);
    carregando.catch(() => { carregando = null; });
  }
  return carregando;
}

function criarMotor(m: ModuloNbis): MotorBiometrico {
  const copiarImagem = (img: ImagemCinza): number => {
    const n = img.largura * img.altura;
    if (img.pixels.length < n) throw new Error('Imagem menor que largura × altura.');
    const p = m._malloc(n);
    m.HEAPU8.set(img.pixels.subarray(0, n), p);
    return p;
  };

  const copiarMinucias = (mi: Minucias): number => {
    const p = m._malloc(Math.max(mi.length, 4) * 4);
    m.HEAP32.set(mi, p >> 2);
    return p;
  };

  return {
    motor: MOTOR_NBIS,

    extrair(img, opcoes) {
      const pImg = copiarImagem(img);
      const pOut = m._malloc(MAX_MINUCIAS * 4 * 4);
      try {
        const n = m._sisten_nbis_extrair(pImg, img.largura, img.altura, img.ppi ?? 500, (opcoes?.realce ?? true) ? 1 : 0, pOut, MAX_MINUCIAS);
        if (n < 0) throw new Error(`NBIS mindtct falhou (código ${n}).`);
        const total = Math.min(n, MAX_MINUCIAS) * 4;
        // HEAP32 pode ter sido trocado se a memória cresceu: ler depois da chamada.
        return m.HEAP32.slice(pOut >> 2, (pOut >> 2) + total);
      } finally {
        m._free(pImg);
        m._free(pOut);
      }
    },

    comparar(a, b) {
      const pa = copiarMinucias(a);
      const pb = copiarMinucias(b);
      try {
        return m._sisten_nbis_comparar(pa, a.length / 4, pb, b.length / 4);
      } finally {
        m._free(pa);
        m._free(pb);
      }
    },

    compararComVarios(probe, galeria) {
      const pp = copiarMinucias(probe);
      try {
        if (m._sisten_nbis_preparar_probe(pp, probe.length / 4) !== 1) return galeria.map(() => 0);
      } finally {
        m._free(pp);
      }
      return galeria.map((g) => {
        const pg = copiarMinucias(g);
        try {
          return m._sisten_nbis_comparar_com_probe(pg, g.length / 4);
        } finally {
          m._free(pg);
        }
      });
    },

    qualidade(img) {
      const pImg = copiarImagem(img);
      const pConf = m._malloc(4);
      try {
        const nfiq = m._sisten_nbis_nfiq(pImg, img.largura, img.altura, img.ppi ?? 500, pConf);
        if (nfiq < 0) throw new Error(`NBIS nfiq falhou (código ${nfiq}).`);
        return { nfiq, confianca: m.HEAPF32[pConf >> 2] };
      } finally {
        m._free(pImg);
        m._free(pConf);
      }
    },
  };
}

// ── Serialização do template ───────────────────────────────────────────────
// Byte 0 = versão do formato (1). Depois, por minúcia: x, y, θ (uint16 LE) e
// q (uint8). 7 bytes por minúcia → ~0,5–1 KB por amostra.

const VERSAO_FORMATO = 1;

export function minuciasParaBytes(mi: Minucias): Uint8Array {
  const n = mi.length / 4;
  const out = new Uint8Array(1 + n * 7);
  const dv = new DataView(out.buffer);
  out[0] = VERSAO_FORMATO;
  for (let i = 0; i < n; i++) {
    const o = 1 + i * 7;
    dv.setUint16(o, mi[i * 4], true);
    dv.setUint16(o + 2, mi[i * 4 + 1], true);
    dv.setUint16(o + 4, mi[i * 4 + 2], true);
    out[o + 6] = mi[i * 4 + 3];
  }
  return out;
}

export function bytesParaMinucias(b: Uint8Array): Minucias {
  if (b[0] !== VERSAO_FORMATO) throw new Error(`Formato de template desconhecido (${b[0]}).`);
  const n = Math.floor((b.length - 1) / 7);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const mi = new Int32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = 1 + i * 7;
    mi[i * 4] = dv.getUint16(o, true);
    mi[i * 4 + 1] = dv.getUint16(o + 2, true);
    mi[i * 4 + 2] = dv.getUint16(o + 4, true);
    mi[i * 4 + 3] = b[o + 6];
  }
  return mi;
}

/** RGBA (canvas, PNG decodificado) → cinza 8 bits. */
export function rgbaParaCinza(rgba: Uint8Array | Uint8ClampedArray, largura: number, altura: number): Uint8Array {
  const n = largura * altura;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[i] = (rgba[o] * 299 + rgba[o + 1] * 587 + rgba[o + 2] * 114) / 1000;
  }
  return out;
}
