/**
 * Evidência da assinatura biométrica — conferência da digital no servidor e
 * página de evidência anexada ao PDF antes do selo.
 *
 * Roda no Deno (Edge Function `biometria`) e no Node (testes). Nenhuma
 * decisão vem do navegador: as imagens chegam como PNG (a prova), e o motor
 * extrai e compara aqui.
 */
import { decode } from 'fast-png';
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import { bytesParaMinucias, carregarMotorNbis, type ImagemCinza } from '../nbis/motor.ts';

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
export async function sha256Hex(dados: Uint8Array): Promise<string> {
  return hex(await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(dados).buffer));
}

export function base64ParaBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/^data:[^,]+,/, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** PNG → cinza 8 bits. Aceita cinza, cinza+alfa, RGB, RGBA; 8 ou 16 bits. */
export function pngParaCinza(png: Uint8Array, ppi = 500): ImagemCinza {
  const img = decode(png);
  const { width: w, height: h, channels } = img;
  const dados = img.data as Uint8Array | Uint16Array;
  const fator = img.depth === 16 ? 1 / 257 : 1;
  const pixels = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * channels;
    pixels[i] = channels >= 3
      ? ((dados[o] * 299 + dados[o + 1] * 587 + dados[o + 2] * 114) / 1000) * fator
      : dados[o] * fator;
  }
  return { largura: w, altura: h, pixels, ppi };
}

export interface ConferenciaDigital {
  motor: string;
  limiar: number;
  /** Maior escore da assinatura contra as amostras do cadastro. */
  escore: number;
  escoresPorAmostra: number[];
  aceita: boolean;
  nfiqAssinatura: number;
  minuciasAssinatura: number;
  hashAssinatura: string;
  hashesCadastro: string[];
}

/** Confere a digital da assinatura contra as amostras do cadastro (PNG). */
export async function conferirDigital(assinaturaPng: Uint8Array, cadastroPng: Uint8Array[], limiar: number): Promise<ConferenciaDigital> {
  const motor = await carregarMotorNbis();
  const imgAss = pngParaCinza(assinaturaPng);
  const probe = motor.extrair(imgAss);
  const galeria = cadastroPng.map((p) => motor.extrair(pngParaCinza(p)));
  const escores = motor.compararComVarios(probe, galeria);
  const escore = Math.max(0, ...escores);
  return {
    motor: motor.motor,
    limiar,
    escore,
    escoresPorAmostra: escores,
    aceita: escore >= limiar,
    nfiqAssinatura: motor.qualidade(imgAss).nfiq,
    minuciasAssinatura: probe.length / 4,
    hashAssinatura: await sha256Hex(assinaturaPng),
    hashesCadastro: await Promise.all(cadastroPng.map(sha256Hex)),
  };
}

export interface TemplateCadastro {
  dedo: number;
  amostra: number;
  /** Bytes do template (ver minuciasParaBytes). */
  template: Uint8Array;
}

/**
 * Confere a leitura contra os TEMPLATES do cadastro (o que a assinatura real
 * usa — as imagens do cadastro ficam no bucket, não precisam ser baixadas).
 * O dedo vencedor é o da amostra de maior escore.
 */
export async function conferirComTemplates(assinaturaPng: Uint8Array, cadastro: TemplateCadastro[], limiar: number): Promise<ConferenciaDigital & { dedo: number | null }> {
  const motor = await carregarMotorNbis();
  const imgAss = pngParaCinza(assinaturaPng);
  const probe = motor.extrair(imgAss);
  const escores = motor.compararComVarios(probe, cadastro.map((c) => bytesParaMinucias(c.template)));
  let melhor = -1;
  escores.forEach((e, i) => { if (melhor < 0 || e > escores[melhor]) melhor = i; });
  const escore = melhor >= 0 ? escores[melhor] : 0;
  return {
    motor: motor.motor,
    limiar,
    escore,
    escoresPorAmostra: escores,
    aceita: escore >= limiar,
    nfiqAssinatura: motor.qualidade(imgAss).nfiq,
    minuciasAssinatura: probe.length / 4,
    hashAssinatura: await sha256Hex(assinaturaPng),
    hashesCadastro: [],
    dedo: melhor >= 0 ? cadastro[melhor].dedo : null,
  };
}

export const NOME_DEDO: Record<number, string> = {
  1: 'polegar direito', 2: 'indicador direito', 3: 'médio direito', 4: 'anelar direito', 5: 'mínimo direito',
  6: 'polegar esquerdo', 7: 'indicador esquerdo', 8: 'médio esquerdo', 9: 'anelar esquerdo', 10: 'mínimo esquerdo',
};

export interface DadosEvidencia {
  teste: boolean;
  fichaCodigo: string;
  colaborador: string;
  registro: string;
  dataEntrega: string;
  operador: string;
  estacao: string;
  leitorUid: string;
  verificadoEm: Date;
  conferencia: ConferenciaDigital;
  /** SHA-256 do PDF da ficha ANTES desta página e do selo. */
  hashFicha: string;
  impressaoSelo: string;
  /** Leitura e cadastro: NÃO são desenhados (o PDF leva o selo e os hashes). */
  assinaturaPng: Uint8Array;
  cadastroPng: Uint8Array[];
  dedo?: number | null;
}

const PRETO = rgb(0, 0, 0);
const CINZA = rgb(0.38, 0.38, 0.38);
const VERDE = rgb(0.02, 0.45, 0.25);
const VERMELHO = rgb(0.72, 0.1, 0.1);

function dataHoraBR(d: Date): string {
  // Horário de Brasília (UTC-3, sem horário de verão desde 2019).
  const b = new Date(d.getTime() - 3 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(b.getUTCDate())}/${p(b.getUTCMonth() + 1)}/${b.getUTCFullYear()} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}:${p(b.getUTCSeconds())} (UTC-3)`;
}

/** Hash longo em duas linhas legíveis. */
const partirHash = (h: string) => [h.slice(0, 32), h.slice(32)];

/** Acrescenta a página "Evidência da assinatura biométrica" ao PDF da ficha. */
export async function anexarEvidencia(pdfFicha: Uint8Array, d: DadosEvidencia): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfFicha);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const page = doc.addPage([595.28, 841.89]);
  const M = 36;
  let y = 841.89 - M;

  const t = (s: string, x: number, yy: number, size: number, f: PDFFont = font, color = PRETO) =>
    page.drawText(s, { x, y: yy, size, font: f, color });
  const linha = (rot: string, val: string, f: PDFFont = font) => {
    t(rot, M, y, 9, bold);
    t(val, M + 150, y, 9, f);
    y -= 14;
  };
  const secao = (titulo: string) => {
    y -= 6;
    page.drawLine({ start: { x: M, y: y + 11 }, end: { x: 595.28 - M, y: y + 11 }, thickness: 0.6, color: CINZA });
    t(titulo, M, y, 10.5, bold);
    y -= 17;
  };

  t('EVIDÊNCIA DA ASSINATURA BIOMÉTRICA', M, y, 15, bold);
  y -= 16;
  t(`Ficha de EPI ${d.fichaCodigo} — FRM.SEG-0008`, M, y, 10, font, CINZA);
  if (d.teste) {
    t('DOCUMENTO DE TESTE — SEM VALIDADE', 595.28 - M - bold.widthOfTextAtSize('DOCUMENTO DE TESTE — SEM VALIDADE', 10), y, 10, bold, VERMELHO);
  }
  y -= 22;

  secao('Assinante');
  linha('Colaborador', d.colaborador);
  linha('Registro', d.registro);
  linha('Data da entrega', d.dataEntrega);

  secao('Conferência da digital (no servidor)');
  const c = d.conferencia;
  page.drawText(c.aceita ? 'DIGITAL CONFERE COM O CADASTRO' : 'DIGITAL NÃO CONFERE', {
    x: M, y, size: 11, font: bold, color: c.aceita ? VERDE : VERMELHO,
  });
  y -= 16;
  if (d.dedo) linha('Dedo', NOME_DEDO[d.dedo] ?? String(d.dedo));
  linha('Escore (melhor de ' + c.escoresPorAmostra.length + ')', `${c.escore}  (limiar ${c.limiar}; por amostra: ${c.escoresPorAmostra.join(', ')})`);
  linha('Qualidade (NFIQ)', `${c.nfiqAssinatura} — 1 ótima … 5 inútil · ${c.minuciasAssinatura} minúcias`);
  linha('Motor', `${c.motor} (NIST NBIS: mindtct + bozorth3)`);
  linha('Conferido em', dataHoraBR(d.verificadoEm) + ' — relógio do servidor');
  linha('Operador', d.operador);
  linha('Estação / leitor', `${d.estacao} · ${d.leitorUid}`);

  // Selo no lugar da imagem: a digital não circula no PDF. A leitura e as
  // amostras do cadastro ficam no bucket privado (perícia); o SHA-256 da
  // leitura, em Integridade, liga este selo à imagem guardada.
  secao('Selo da assinatura');
  const VERDE_SELO = rgb(0.02, 0.42, 0.25);
  const linhasSelo = [
    { s: `ASSINADO POR BIOMETRIA · SELO SISTEN${d.teste ? ' · TESTE' : ''}`, f: bold, size: 9 },
    { s: d.colaborador, f: bold, size: 14 },
    { s: `${dataHoraBR(d.verificadoEm).replace('(UTC-3)', '(Brasília)')}`, f: font, size: 9 },
    { s: `${d.dedo ? `${NOME_DEDO[d.dedo] ?? d.dedo} · ` : ''}escore ${c.escore} (mínimo ${c.limiar}) · ficha ${d.fichaCodigo}`, f: font, size: 8 },
  ];
  const larguraSelo = Math.min(595.28 - 2 * M, Math.max(...linhasSelo.map((l) => l.f.widthOfTextAtSize(l.s, l.size))) + 40);
  const alturaSelo = 78;
  const xSelo = (595.28 - larguraSelo) / 2;
  const topo = y + 8;
  page.drawRectangle({ x: xSelo, y: topo - alturaSelo, width: larguraSelo, height: alturaSelo, borderColor: VERDE_SELO, borderWidth: 2 });
  page.drawRectangle({ x: xSelo + 3, y: topo - alturaSelo + 3, width: larguraSelo - 6, height: alturaSelo - 6, borderColor: VERDE_SELO, borderWidth: 0.5 });
  // Linhas de base fixas: título, nome (maior), data/hora, dedo/escore.
  const bases = [15, 36, 53, 67];
  linhasSelo.forEach((l, i) => {
    const w = l.f.widthOfTextAtSize(l.s, l.size);
    page.drawText(l.s, { x: (595.28 - w) / 2, y: topo - bases[i], size: l.size, font: l.f, color: VERDE_SELO });
  });
  y = topo - alturaSelo - 12;
  t(`Comparada com ${c.escoresPorAmostra.length} amostra(s) do cadastro (escores: ${c.escoresPorAmostra.join(', ')}). As imagens da leitura e do`, M, y, 7.5, font, CINZA);
  y -= 10;
  t('cadastro ficam guardadas no SISTEN, em área restrita, e são apresentadas em caso de perícia.', M, y, 7.5, font, CINZA);
  y -= 16;

  secao('Integridade');
  const hashBloco = (rot: string, h: string) => {
    t(rot, M, y, 8.5, bold);
    partirHash(h).forEach((p, i) => t(p, M + 150, y - i * 10, 8, mono));
    y -= 24;
  };
  hashBloco('SHA-256 da ficha', d.hashFicha);
  hashBloco('SHA-256 da leitura', c.hashAssinatura);
  c.hashesCadastro.forEach((h, i) => hashBloco(`SHA-256 cadastro ${i + 1}`, h));

  secao('Selo de autenticidade');
  const textoSelo = [
    'Este PDF está lacrado com o Selo SISTEN (assinatura PAdES) e carimbo do tempo de uma',
    'carimbadora independente (RFC 3161). Qualquer alteração depois do lacre invalida a assinatura',
    '— confira no painel de assinaturas do leitor de PDF.',
  ];
  textoSelo.forEach((l) => { t(l, M, y, 8.5); y -= 11; });
  y -= 3;
  t('Impressão do certificado do selo (SHA-256):', M, y, 8.5, bold);
  y -= 11;
  t(d.impressaoSelo, M, y, 7.5, mono);
  y -= 16;
  t('A assinatura do colaborador vale pelo termo de adesão à assinatura biométrica (MP 2.200-2/2001, art. 10, § 2º).', M, y, 7.5, font, CINZA);

  const paginas = doc.getPageCount();
  page.drawText(`SISTEN - Evidência biométrica da ficha ${d.fichaCodigo} - Página ${paginas} de ${paginas}`, {
    x: M, y: 14, size: 6.5, font, color: CINZA,
  });

  return doc.save();
}

