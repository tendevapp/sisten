import { describe, expect, it } from 'vitest';
import {
  curvaLimiares,
  escoresContraCadastros,
  resumirTentativas,
  tentativasParaCsv,
  validarCodigoParticipante,
  type ParticipanteLab,
  type TentativaLab,
} from './laboratorio';
import {
  bytesParaMinucias,
  carregarMotorNbis,
  minuciasParaBytes,
  type Minucias,
} from '../../../supabase/functions/_shared/nbis/motor';

const tentativa = (declarado: string, escores: Record<string, number>): TentativaLab => ({
  id: declarado + JSON.stringify(escores),
  hora: new Date('2026-11-30T12:00:00Z'),
  declarado,
  pngBase64: '',
  escores,
  nfiq: 2,
  minucias: 50,
  msExtracao: 14,
  msComparacao: 0.6,
});

describe('código do participante', () => {
  it('aceita código curto e recusa nome com espaço, vazio e repetido', () => {
    expect(validarCodigoParticipante('P01-indD', [])).toBeNull();
    expect(validarCodigoParticipante('João Silva', [])).toMatch(/Não use o nome/);
    expect(validarCodigoParticipante('  ', [])).toMatch(/Informe/);
    expect(validarCodigoParticipante('p01-indd', ['P01-indD'])).toMatch(/já existe/);
  });
});

describe('resumo do laboratório', () => {
  const tentativas = [
    tentativa('P01', { P01: 85, P02: 9, P03: 12 }),
    tentativa('P01', { P01: 31, P02: 7, P03: 44 }), // recusa indevida + aceite indevido em 40
    tentativa('P02', { P01: 5, P02: 60, P03: 3 }),
  ];

  it('separa genuínas de impostoras e conta erros no limiar', () => {
    const r = resumirTentativas(tentativas, 40);
    expect(r.genuinas).toBe(3);
    expect(r.recusasIndevidas).toBe(1);
    expect(r.impostoras).toBe(6);
    expect(r.aceitesIndevidos).toBe(1);
    expect(r.maiorEscoreImpostor).toBe(44);
    expect(r.menorEscoreGenuino).toBe(31);
    expect(r.taxaRecusaIndevida).toBeCloseTo(33.33, 1);
  });

  it('a curva mostra recusa subindo e aceite caindo com o limiar', () => {
    const c = curvaLimiares(tentativas, [30, 50]);
    expect(c[0].taxaRecusaIndevida).toBeLessThanOrEqual(c[1].taxaRecusaIndevida);
    expect(c[0].taxaAceiteIndevido).toBeGreaterThanOrEqual(c[1].taxaAceiteIndevido);
  });

  it('CSV leva só códigos e escores, uma linha por comparação', () => {
    const csv = tentativasParaCsv(tentativas, 40).split('\n');
    expect(csv).toHaveLength(1 + 9);
    expect(csv[0]).not.toMatch(/png|minucias_/i);
    expect(csv.some((l) => l.includes('RECUSA INDEVIDA'))).toBe(true);
    expect(csv.some((l) => l.includes('ACEITE INDEVIDO'))).toBe(true);
  });
});

// Minúcias sintéticas: o bozorth3 compara geometria, não imagem. Mesmo
// conjunto deslocado e girado tem de dar escore alto; conjuntos sorteados
// diferentes, baixo.
function sortear(semente: number, n = 45): Minucias {
  let s = semente;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const mi = new Int32Array(n * 4);
  for (let i = 0; i < n; i++) {
    mi[i * 4] = 40 + Math.floor(rnd() * 260);
    mi[i * 4 + 1] = 40 + Math.floor(rnd() * 280);
    mi[i * 4 + 2] = Math.floor(rnd() * 360);
    mi[i * 4 + 3] = 30 + Math.floor(rnd() * 70);
  }
  return mi;
}

function moverEGirar(mi: Minucias, dx: number, dy: number, graus: number): Minucias {
  const out = new Int32Array(mi.length);
  const r = (graus * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  for (let i = 0; i < mi.length / 4; i++) {
    const x = mi[i * 4] - 170, y = mi[i * 4 + 1] - 180;
    out[i * 4] = Math.round(170 + x * c - y * s + dx);
    out[i * 4 + 1] = Math.round(180 + x * s + y * c + dy);
    out[i * 4 + 2] = (mi[i * 4 + 2] + graus + 360) % 360;
    out[i * 4 + 3] = mi[i * 4 + 3];
  }
  return out;
}

describe('motor NBIS (WASM)', () => {
  it('mesmo dedo deslocado/girado bate; dedos diferentes não', async () => {
    const motor = await carregarMotorNbis();
    const a = sortear(7);
    const mesmo = motor.comparar(a, moverEGirar(a, 12, -8, 10));
    const outro = motor.comparar(a, sortear(99));
    expect(mesmo).toBeGreaterThan(40);
    expect(outro).toBeLessThan(25);
  });

  it('1:N devolve o mesmo escore do 1:1, e minúcias de menos dão zero', async () => {
    const motor = await carregarMotorNbis();
    const a = sortear(7), b = moverEGirar(a, 5, 5, 5), c = sortear(3);
    expect(motor.compararComVarios(a, [b, c])).toEqual([motor.comparar(a, b), motor.comparar(a, c)]);
    expect(motor.comparar(a, a.slice(0, 4 * 5))).toBe(0);
  });

  it('escores contra cadastros usam o melhor das amostras', async () => {
    const motor = await carregarMotorNbis();
    const a = sortear(7);
    const amostra = (mi: Minucias) => ({ id: '', pngBase64: '', minucias: mi, nfiq: 2, msExtracao: 0 });
    const participantes: ParticipanteLab[] = [
      { codigo: 'P01', cadastro: [amostra(sortear(5)), amostra(moverEGirar(a, 3, 3, 4))] },
      { codigo: 'P02', cadastro: [amostra(sortear(11))] },
      { codigo: 'P03', cadastro: [] },
    ];
    const e = escoresContraCadastros(a, participantes, motor.compararComVarios);
    expect(Object.keys(e)).toEqual(['P01', 'P02']);
    expect(e.P01).toBeGreaterThan(e.P02);
  });

  it('template ida e volta em bytes', () => {
    const a = sortear(42);
    expect(Array.from(bytesParaMinucias(minuciasParaBytes(a)))).toEqual(Array.from(a));
  });
});
