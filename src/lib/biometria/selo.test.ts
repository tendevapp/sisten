import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { gerarIdentidadeSelo, impressaoCertificado, selarPdf, verificarPdf } from '../../../supabase/functions/_shared/selo/selo';

async function pdfSimples(texto: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pag = doc.addPage([595, 842]);
  pag.drawText(texto, { x: 50, y: 780, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  return doc.save();
}

describe('selo de autenticidade (sem rede)', () => {
  it('sela, verifica e acusa qualquer alteração', async () => {
    const id = await gerarIdentidadeSelo({ nome: 'SISTEN — Selo de teste', organizacao: 'TEN (teste)' });
    const impressao = await impressaoCertificado(id.certificadoDer);
    expect(impressao).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);

    const r = await selarPdf(await pdfSimples('Ficha EPI-301126-01'), id, {
      motivo: 'Teste', local: 'Pátio', nome: 'SISTEN', tsas: [],
    });
    expect(r.carimbo).toBeNull();
    expect(r.hashPdf).toMatch(/^[0-9a-f]{64}$/);

    const ok = await verificarPdf(r.pdf);
    expect(ok.integro).toBe(true);
    expect(ok.cobreArquivoInteiro).toBe(true);
    expect(ok.impressaoCertificado).toBe(impressao);
    expect(ok.titular).toBe('SISTEN — Selo de teste');

    // Troca um byte do conteúdo (fora do espaço da assinatura).
    const adulterado = r.pdf.slice();
    const i = new TextDecoder('latin1').decode(adulterado).indexOf('EPI-301126-01');
    adulterado[i + 4] = '9'.charCodeAt(0);
    expect((await verificarPdf(adulterado)).integro).toBe(false);

    // Acrescentar bytes depois do selo também é acusado.
    const comAnexo = new Uint8Array([...r.pdf, ...new TextEncoder().encode('\n%extra\n')]);
    const v = await verificarPdf(comAnexo);
    expect(v.cobreArquivoInteiro).toBe(false);
    expect(v.integro).toBe(false);
  }, 30_000);

  it('PDF sem selo não passa', async () => {
    const v = await verificarPdf(await pdfSimples('sem selo'));
    expect(v.integro).toBe(false);
    expect(v.erro).toBeTruthy();
  });
});
