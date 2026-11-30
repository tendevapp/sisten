/**
 * Avalia o motor NBIS sobre uma pasta de digitais e diz que limiar usar.
 *
 *   node ferramentas/nbis-wasm/avaliar.ts <pasta> [--ppi 500] [--sem-realce] [--csv saida.csv]
 *
 * Arquivos: <pessoa>_<amostra>.{tif,png,pgm} — ex. 101_1.tif (base FVC) ou
 * P07-indD_3.png (export do Laboratório biométrico). Mesmo <pessoa> = mesmo
 * dedo.
 *
 * Mede:
 *  - tempo de extração/comparação/NFIQ no WASM;
 *  - escores genuínos (mesmo dedo) × impostores (dedos diferentes);
 *  - política do SISTEN: 4 amostras no cadastro, assinatura vale o MAIOR
 *    escore contra as 4 → falso aceite (FMR) e falsa recusa (FNMR) por limiar.
 *
 * Node 24 roda .ts direto (só tipos apagáveis). Lê imagens; não grava nada
 * além do CSV pedido.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { inflateSync } from 'node:zlib';
import { carregarMotorNbis, rgbaParaCinza, type ImagemCinza, type Minucias } from '../../supabase/functions/_shared/nbis/motor.ts';

// ── Leitores de imagem mínimos (sem dependência) ────────────────────────────

function lerTiff(buf: Buffer): ImagemCinza {
  const le = buf.toString('latin1', 0, 2) === 'II';
  const u16 = (o: number) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o: number) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const ifd = u32(4);
  const n = u16(ifd);
  let w = 0, h = 0, comp = 1, bps = 8, photometric = 1;
  let offsets: number[] = [];
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    const tag = u16(e), tipo = u16(e + 2), cont = u32(e + 4);
    const val = (k: number) => (tipo === 3 ? u16(e + 8 + k * 2) : u32(e + 8 + k * 4));
    const lista = () => {
      const tam = tipo === 3 ? 2 : 4;
      if (cont * tam <= 4) return Array.from({ length: cont }, (_, k) => val(k));
      const base = u32(e + 8);
      return Array.from({ length: cont }, (_, k) => (tipo === 3 ? u16(base + k * 2) : u32(base + k * 4)));
    };
    if (tag === 256) w = val(0);
    else if (tag === 257) h = val(0);
    else if (tag === 258) bps = val(0);
    else if (tag === 259) comp = val(0);
    else if (tag === 262) photometric = val(0);
    else if (tag === 273) offsets = lista();
  }
  if (comp !== 1 || bps !== 8) throw new Error('TIFF: só 8 bits sem compressão.');
  const pixels = new Uint8Array(w * h);
  let p = 0;
  for (const o of offsets) {
    const fim = Math.min(o + (w * h - p), buf.length);
    pixels.set(buf.subarray(o, fim), p);
    p += fim - o;
  }
  if (photometric === 0) for (let i = 0; i < pixels.length; i++) pixels[i] = 255 - pixels[i];
  return { largura: w, altura: h, pixels };
}

function lerPgm(buf: Buffer): ImagemCinza {
  const txt = buf.toString('latin1', 0, 64);
  const m = /^P5\s+(?:#.*\s+)*(\d+)\s+(\d+)\s+(\d+)\s/.exec(txt);
  if (!m) throw new Error('PGM: só P5 binário.');
  const w = +m[1], h = +m[2];
  return { largura: w, altura: h, pixels: new Uint8Array(buf.subarray(m[0].length, m[0].length + w * h)) };
}

function lerPng(buf: Buffer): ImagemCinza {
  let o = 8, w = 0, h = 0, prof = 0, cor = 0;
  const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const tipo = buf.toString('latin1', o + 4, o + 8);
    const dados = buf.subarray(o + 8, o + 8 + len);
    if (tipo === 'IHDR') {
      w = dados.readUInt32BE(0); h = dados.readUInt32BE(4); prof = dados[8]; cor = dados[9];
      if (dados[12] !== 0) throw new Error('PNG entrelaçado não suportado.');
    } else if (tipo === 'IDAT') idat.push(dados);
    else if (tipo === 'IEND') break;
    o += 12 + len;
  }
  if (prof !== 8) throw new Error('PNG: só 8 bits por canal.');
  const canais = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[cor];
  if (!canais) throw new Error(`PNG: tipo de cor ${cor} não suportado.`);
  const raw = inflateSync(Buffer.concat(idat));
  const linha = w * canais;
  const out = new Uint8Array(linha * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (linha + 1)];
    const src = raw.subarray(y * (linha + 1) + 1, (y + 1) * (linha + 1));
    for (let x = 0; x < linha; x++) {
      const a = x >= canais ? out[y * linha + x - canais] : 0;
      const b = y > 0 ? out[(y - 1) * linha + x] : 0;
      const c = x >= canais && y > 0 ? out[(y - 1) * linha + x - canais] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * linha + x] = v & 255;
    }
  }
  if (canais === 1) return { largura: w, altura: h, pixels: out };
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * canais;
    if (canais === 2) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = out[s]; }
    else { rgba[i * 4] = out[s]; rgba[i * 4 + 1] = out[s + 1]; rgba[i * 4 + 2] = out[s + 2]; }
  }
  return { largura: w, altura: h, pixels: rgbaParaCinza(rgba, w, h) };
}

function lerImagem(caminho: string): ImagemCinza {
  const buf = readFileSync(caminho);
  const ext = extname(caminho).toLowerCase();
  if (ext === '.tif' || ext === '.tiff') return lerTiff(buf);
  if (ext === '.pgm') return lerPgm(buf);
  if (ext === '.png') return lerPng(buf);
  throw new Error(`Extensão não suportada: ${ext}`);
}

// ── Avaliação ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const pasta = args.find((a) => !a.startsWith('--'));
const ppi = Number(args[args.indexOf('--ppi') + 1]) || 500;
const realce = !args.includes('--sem-realce');
const csv = args.includes('--csv') ? args[args.indexOf('--csv') + 1] : null;
if (!pasta) {
  console.error('uso: node ferramentas/nbis-wasm/avaliar.ts <pasta> [--ppi 500] [--csv saida.csv]');
  process.exit(1);
}

const motor = await carregarMotorNbis();

interface Amostra { pessoa: string; amostra: string; mi: Minucias; nfiq: number; ms: number }
const amostras: Amostra[] = [];
const tExtr: number[] = [], tNfiq: number[] = [];

for (const arq of readdirSync(pasta).sort()) {
  const m = /^(.+)_([^_]+)\.(tif|tiff|png|pgm)$/i.exec(arq);
  if (!m) continue;
  const img = { ...lerImagem(join(pasta, arq)), ppi };
  let t = performance.now();
  const mi = motor.extrair(img, { realce });
  const ms = performance.now() - t;
  tExtr.push(ms);
  t = performance.now();
  const { nfiq } = motor.qualidade(img);
  tNfiq.push(performance.now() - t);
  amostras.push({ pessoa: m[1], amostra: m[2], mi, nfiq, ms });
}

const pessoas = [...new Set(amostras.map((a) => a.pessoa))];
console.log(`\n${amostras.length} imagens, ${pessoas.length} dedos, ${ppi} ppi\n`);

const media = (v: number[]) => v.reduce((s, x) => s + x, 0) / (v.length || 1);
const pct = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))];
console.log(`Extração (mindtct): média ${media(tExtr).toFixed(0)} ms · p95 ${pct(tExtr, 0.95).toFixed(0)} ms`);
console.log(`Qualidade (NFIQ):   média ${media(tNfiq).toFixed(0)} ms`);
console.log(`Minúcias por imagem: média ${media(amostras.map((a) => a.mi.length / 4)).toFixed(0)}`);
const hist = [1, 2, 3, 4, 5].map((q) => `${q}: ${amostras.filter((a) => a.nfiq === q).length}`).join(' · ');
console.log(`NFIQ: ${hist}`);

// Pares 1:1
const genuinos: number[] = [], impostores: number[] = [];
const tComp: number[] = [];
const linhasCsv: string[] = ['tipo,a,b,escore'];
for (let i = 0; i < amostras.length; i++) {
  for (let j = i + 1; j < amostras.length; j++) {
    const a = amostras[i], b = amostras[j];
    const t = performance.now();
    const s = motor.comparar(a.mi, b.mi);
    tComp.push(performance.now() - t);
    const tipo = a.pessoa === b.pessoa ? 'genuino' : 'impostor';
    (tipo === 'genuino' ? genuinos : impostores).push(s);
    if (csv) linhasCsv.push(`${tipo},${a.pessoa}_${a.amostra},${b.pessoa}_${b.amostra},${s}`);
  }
}
console.log(`Comparação (bozorth3): média ${media(tComp).toFixed(2)} ms · ${tComp.length} pares`);

// 1:N com probe preparada (busca de duplicidade no cadastro)
{
  const galeria = amostras.map((a) => a.mi);
  const t = performance.now();
  for (const a of amostras.slice(0, 10)) motor.compararComVarios(a.mi, galeria);
  const ms = (performance.now() - t) / 10;
  console.log(`1:N contra ${galeria.length}: ${ms.toFixed(0)} ms → ~${(ms / galeria.length).toFixed(2)} ms por dedo da base`);
}

// Política SISTEN: cadastro = 4 primeiras amostras do dedo; assinatura = cada
// uma das demais, escore = máximo contra as 4. Impostor = amostra de outro
// dedo contra o cadastro.
const porPessoa = new Map<string, Amostra[]>();
for (const a of amostras) porPessoa.set(a.pessoa, [...(porPessoa.get(a.pessoa) ?? []), a]);
const polGen: number[] = [], polImp: number[] = [];
for (const [p, lista] of porPessoa) {
  if (lista.length < 5) continue;
  const cadastro = lista.slice(0, 4).map((a) => a.mi);
  for (const probe of lista.slice(4)) polGen.push(Math.max(...motor.compararComVarios(probe.mi, cadastro)));
  for (const [q, outra] of porPessoa) {
    if (q === p) continue;
    for (const probe of outra.slice(4)) polImp.push(Math.max(...motor.compararComVarios(probe.mi, cadastro)));
  }
}

const taxa = (v: number[], f: (s: number) => boolean) => (v.length ? (100 * v.filter(f).length) / v.length : NaN);
const tabela = (titulo: string, gen: number[], imp: number[]) => {
  console.log(`\n${titulo} — ${gen.length} genuínos, ${imp.length} impostores`);
  console.log(`  genuíno: mediana ${pct(gen, 0.5)} · p5 ${pct(gen, 0.05)}   impostor: mediana ${pct(imp, 0.5)} · máx ${Math.max(...imp)}`);
  console.log('  limiar │ falsa recusa (FNMR) │ falso aceite (FMR)');
  for (const L of [20, 25, 30, 35, 40, 45, 50, 60]) {
    console.log(`  ${String(L).padStart(6)} │ ${taxa(gen, (s) => s < L).toFixed(1).padStart(18)}% │ ${taxa(imp, (s) => s >= L).toFixed(2).padStart(17)}%`);
  }
};
tabela('Par a par (1 amostra × 1 amostra)', genuinos, impostores);
if (polGen.length) tabela('Política SISTEN (melhor de 4 amostras do cadastro)', polGen, polImp);

if (csv) {
  writeFileSync(csv, linhasCsv.join('\n'));
  console.log(`\nEscores gravados em ${basename(csv)}`);
}
