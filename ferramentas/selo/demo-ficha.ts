/**
 * Demonstração ponta a ponta, fora do app: ficha simples + evidência
 * biométrica + Selo SISTEN com carimbo do tempo real, depois verifica.
 *
 *   node ferramentas/selo/demo-ficha.ts --identidade <pasta do gerar-identidade> \
 *        --assinatura <png|tif> --cadastro <a> <b> <c> <d> --saida <ficha.pdf> [--sem-carimbo]
 *
 * Serve para testar o pipeline com imagens de arquivo. No app, o mesmo
 * caminho roda na Edge Function `biometria` (ação `ficha_teste`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from 'fast-png';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { anexarEvidencia, conferirDigital, sha256Hex } from '../../supabase/functions/_shared/biometria/evidencia.ts';
import { impressaoCertificado, selarPdf, verificarPdf } from '../../supabase/functions/_shared/selo/selo.ts';

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const lista = (k: string) => {
  const i = args.indexOf(k);
  if (i < 0) return [];
  const out: string[] = [];
  for (let j = i + 1; j < args.length && !args[j].startsWith('--'); j++) out.push(args[j]);
  return out;
};

/** TIFF 8 bits sem compressão (base FVC) → PNG cinza; PNG passa direto. */
function lerComoPng(caminho: string): Uint8Array {
  const b = readFileSync(caminho);
  if (!/\.tiff?$/i.test(caminho)) return new Uint8Array(b);
  const le = b.toString('latin1', 0, 2) === 'II';
  const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const ifd = u32(4);
  let w = 0, h = 0, off = 0;
  for (let i = 0; i < u16(ifd); i++) {
    const e = ifd + 2 + i * 12, tag = u16(e), tipo = u16(e + 2);
    const v = tipo === 3 ? u16(e + 8) : u32(e + 8);
    if (tag === 256) w = v; else if (tag === 257) h = v; else if (tag === 273) off = v;
  }
  return encode({ width: w, height: h, data: new Uint8Array(b.subarray(off, off + w * h)), channels: 1, depth: 8 });
}

const idDir = val('--identidade');
const assinatura = val('--assinatura');
const cadastro = lista('--cadastro');
const saida = val('--saida');
if (!idDir || !assinatura || !cadastro.length || !saida) {
  console.error('uso: --identidade <pasta> --assinatura <img> --cadastro <img...> --saida <pdf> [--sem-carimbo]');
  process.exit(1);
}
const id = {
  chavePkcs8: new Uint8Array(Buffer.from(readFileSync(join(idDir, 'selo-chave.b64'), 'utf8'), 'base64')),
  certificadoDer: new Uint8Array(readFileSync(join(idDir, 'selo-certificado.cer'))),
};

// Ficha simples (no app, a ficha vem no layout oficial FRM.SEG-0008).
const doc = await PDFDocument.create();
const pag = doc.addPage([595.28, 841.89]);
const f = await doc.embedFont(StandardFonts.Helvetica);
pag.drawText('TERMO DE RESPONSABILIDADE DE EPI — FRM.SEG-0008 (demonstração)', { x: 36, y: 790, size: 12, font: f });
pag.drawText('Colaborador: ANDRÉ (TESTE) · Registro 000000 · Entrega 30/11/2026', { x: 36, y: 765, size: 10, font: f });
pag.drawText('1 un · Luva de vaqueta · CA 12345 · Motivo 1', { x: 36, y: 745, size: 10, font: f });
const fichaPdf = await doc.save();

const assPng = lerComoPng(assinatura);
const cadPng = cadastro.map(lerComoPng);
let t = performance.now();
const conferencia = await conferirDigital(assPng, cadPng, 40);
console.log(`Conferência: escore ${conferencia.escore} (${conferencia.escoresPorAmostra.join(', ')}) → ${conferencia.aceita ? 'ACEITA' : 'RECUSADA'} · ${(performance.now() - t).toFixed(0)} ms`);

t = performance.now();
const comEvidencia = await anexarEvidencia(fichaPdf, {
  teste: true,
  fichaCodigo: 'EPI-301126-99',
  colaborador: 'ANDRÉ (TESTE)',
  registro: '000000',
  dataEntrega: '30/11/2026',
  operador: 'demo-ficha.ts',
  estacao: 'Demonstração',
  leitorUid: 'arquivo',
  verificadoEm: new Date(),
  conferencia,
  hashFicha: await sha256Hex(fichaPdf),
  impressaoSelo: await impressaoCertificado(id.certificadoDer),
  assinaturaPng: assPng,
  cadastroPng: cadPng,
});
console.log(`Evidência: ${(performance.now() - t).toFixed(0)} ms`);

t = performance.now();
const r = await selarPdf(comEvidencia, id, {
  motivo: 'Assinatura biométrica da Ficha de EPI EPI-301126-99 (TESTE)',
  local: 'TEN — Almoxarifado',
  nome: 'SISTEN — Selo de Documentos',
  tsas: args.includes('--sem-carimbo') ? [] : undefined,
});
console.log(`Selo: ${(performance.now() - t).toFixed(0)} ms · carimbo ${r.carimbo ? `${r.carimbo.tsa} ${r.carimbo.horario.toISOString()}` : `nenhum (${r.erroCarimbo ?? 'desligado'})`}`);
writeFileSync(saida, r.pdf);

const v = await verificarPdf(r.pdf);
console.log('Verificação:', JSON.stringify({ ...v, carimbo: v.carimbo && { ...v.carimbo, horario: v.carimbo.horario.toISOString() } }, null, 1));
console.log(`PDF: ${saida} (${(r.pdf.length / 1024).toFixed(0)} KB)`);
