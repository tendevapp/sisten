/**
 * Gera a identidade do Selo de autenticidade do SISTEN (chave RSA-2048 +
 * certificado autoassinado) — sem serviço pago.
 *
 *   node ferramentas/selo/gerar-identidade.ts --saida <pasta FORA do repo> \
 *        [--nome "SISTEN — Selo de Documentos"] [--org "TEN"] [--teste]
 *
 * Grava na pasta:
 *   selo-chave.b64        chave privada (PKCS#8, base64) — SEGREDO
 *   selo-certificado.cer  certificado público (DER) — pode publicar
 *   selo-impressao.txt    SHA-256 do certificado — vai no termo de adesão
 *
 * Depois:
 *   npx supabase secrets set SELO_CHAVE="$(cat selo-chave.b64)" \
 *        SELO_CERTIFICADO="$(base64 -w0 selo-certificado.cer)"
 * (com --teste, os nomes ficam SELO_TESTE_CHAVE / SELO_TESTE_CERTIFICADO)
 *
 * Nunca grave a chave dentro do repositório.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gerarIdentidadeSelo, impressaoCertificado } from '../../supabase/functions/_shared/selo/selo.ts';

const args = process.argv.slice(2);
const val = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const saida = val('--saida');
const teste = args.includes('--teste');
if (!saida) {
  console.error('uso: node ferramentas/selo/gerar-identidade.ts --saida <pasta fora do repo> [--nome ...] [--org ...] [--teste]');
  process.exit(1);
}
const repo = resolve(import.meta.dirname, '../..');
if (resolve(saida).toLowerCase().startsWith(repo.toLowerCase())) {
  console.error('A pasta de saída está dentro do repositório. Escolha uma pasta fora dele.');
  process.exit(1);
}

const id = await gerarIdentidadeSelo({
  nome: val('--nome') ?? (teste ? 'SISTEN — SELO DE TESTE (sem validade)' : 'SISTEN — Selo de Documentos'),
  organizacao: val('--org') ?? 'TEN',
  unidade: 'SISTEN',
});
const impressao = await impressaoCertificado(id.certificadoDer);

mkdirSync(saida, { recursive: true });
writeFileSync(join(saida, 'selo-chave.b64'), Buffer.from(id.chavePkcs8).toString('base64'));
writeFileSync(join(saida, 'selo-certificado.cer'), id.certificadoDer);
writeFileSync(join(saida, 'selo-impressao.txt'), impressao + '\n');
console.log(`Identidade ${teste ? 'de TESTE ' : ''}gerada em ${saida}`);
console.log(`Impressão do certificado (SHA-256): ${impressao}`);
