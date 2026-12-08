/**
 * Imprime um PDF gerado no navegador direto da pré-visualização, sem baixar.
 *
 * - Computador: carrega o próprio PDF num iframe escondido e chama a
 *   impressão dele — sai vetorial, do jeito que foi gerado.
 * - Tablet/celular (Chrome Android, Safari iOS): o navegador não exibe PDF
 *   embutido, então o iframe imprimiria em branco. As páginas são desenhadas
 *   com pdf.js em ~200 dpi e impressas pela página do app, uma imagem por
 *   folha, no tamanho da página do PDF (QR de etiqueta continua legível).
 */

/** true quando o navegador não consegue mostrar PDF embutido (típico de celular e tablet). */
export function navegadorSemPdfEmbutido(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (navigator.pdfViewerEnabled === false) return true;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

const ID_AREA = 'sisten-impressao-pdf';
/** 72 pt/pol → ~200 dpi; acima disso a memória do tablet sofre em PDF de várias folhas. */
const ESCALA_RASTER = 200 / 72;
/** Prazo para limpar o que a impressão deixou, se o navegador não avisar o fim. */
const PRAZO_LIMPEZA_MS = 120_000;

let limparAnterior: (() => void) | null = null;

export async function imprimirPdf(bytes: Uint8Array): Promise<void> {
  limparAnterior?.();
  limparAnterior = null;
  if (navegadorSemPdfEmbutido()) await imprimirComoImagens(bytes);
  else await imprimirPorIframe(bytes);
}

function aoTerminar(alvo: Window, limpar: () => void) {
  let feito = false;
  const uma = () => {
    if (feito) return;
    feito = true;
    clearTimeout(prazo);
    limpar();
    if (limparAnterior === uma) limparAnterior = null;
  };
  // A impressão no celular não bloqueia o script: limpa só quando o diálogo fecha.
  alvo.addEventListener('afterprint', uma, { once: true });
  const prazo = setTimeout(uma, PRAZO_LIMPEZA_MS);
  limparAnterior = uma;
}

function imprimirPorIframe(bytes: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
    const limpar = () => { iframe.remove(); URL.revokeObjectURL(url); };
    iframe.onload = () => {
      // O visualizador de PDF do navegador termina de montar logo depois do load.
      setTimeout(() => {
        const janela = iframe.contentWindow;
        if (!janela) { limpar(); reject(new Error('Não foi possível abrir a impressão.')); return; }
        aoTerminar(janela, limpar);
        try {
          janela.focus();
          janela.print();
          resolve();
        } catch (e) {
          limparAnterior?.();
          reject(e instanceof Error ? e : new Error('Não foi possível abrir a impressão.'));
        }
      }, 250);
    };
    iframe.src = url;
    document.body.appendChild(iframe);
  });
}

async function imprimirComoImagens(bytes: Uint8Array): Promise<void> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;

  // pdf.js transfere o buffer ao worker; a cópia preserva os bytes de quem chamou.
  const tarefa = pdfjs.getDocument({ data: bytes.slice() });
  const area = document.createElement('div');
  area.id = ID_AREA;
  const estilo = document.createElement('style');
  const limpar = () => { area.remove(); estilo.remove(); };

  try {
    const pdf = await tarefa.promise;
    let larguraPt = 595;
    let alturaPt = 842;
    for (let n = 1; n <= pdf.numPages; n++) {
      const pagina = await pdf.getPage(n);
      const base = pagina.getViewport({ scale: 1 });
      if (n === 1) { larguraPt = base.width; alturaPt = base.height; }
      const viewport = pagina.getViewport({ scale: ESCALA_RASTER });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await pagina.render({ canvas, viewport }).promise;
      const img = document.createElement('img');
      img.alt = `Página ${n}`;
      img.src = canvas.toDataURL('image/png');
      await img.decode().catch(() => undefined);
      area.appendChild(img);
      canvas.width = 0; canvas.height = 0;
    }

    // Na tela a área não aparece; na impressão só ela sai, uma página por folha.
    estilo.textContent = `
#${ID_AREA} { display: none; }
@media print {
  @page { size: ${larguraPt}pt ${alturaPt}pt; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
  body > *:not(#${ID_AREA}) { display: none !important; }
  #${ID_AREA} { display: block !important; }
  #${ID_AREA} img { display: block; width: 100%; height: auto; break-after: page; page-break-after: always; }
  #${ID_AREA} img:last-child { break-after: auto; page-break-after: auto; }
}`;
    document.head.appendChild(estilo);
    document.body.appendChild(area);
  } catch (e) {
    limpar();
    throw e;
  } finally {
    void tarefa.destroy();
  }

  aoTerminar(window, limpar);
  window.print();
}
