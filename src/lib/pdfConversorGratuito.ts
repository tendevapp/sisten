/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Conversor 100% gratuito e local (client-side) de PDF para Markdown (GFM).
 *
 * Estrategia hibrida por pagina:
 * 1. Le a camada de texto vetorial com `pdfjs-dist` (instantaneo, R$ 0,00),
 *    preservando titulos por tamanho de fonte, listas, paragrafos e tabelas.
 * 2. Quando uma pagina nao possui texto digital suficiente (ex.: contrato
 *    assinado e escaneado), renderiza em canvas e aplica OCR local gratuito
 *    via `tesseract.js` (idioma portugues `por`, carregado sob demanda).
 *
 * Nenhum arquivo e enviado para servidores externos ou APIs pagas.
 */

import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { montarResultado, type ResultadoConversao } from './markdownConvert';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;
}

export type ModoConversaoPdf = 'auto' | 'nativo' | 'ocr';

export type MetodoConversaoPdf =
  | 'Nativo (pdf.js)'
  | 'OCR local (Tesseract.js)'
  | 'Híbrido (pdf.js + Tesseract.js)';

export interface ItemTextoPdf {
  x: number;
  y: number;
  str: string;
  width?: number;
  height?: number;
}

export interface ProgressoConversaoPdf {
  etapa: 'carregando' | 'nativo' | 'carregando_ocr' | 'ocr';
  paginaAtual: number;
  totalPaginas: number;
  percentual: number;
  mensagem: string;
}

export interface ResultadoConversaoPdfGratuito extends ResultadoConversao {
  paginas: number;
  paginasNativas: number;
  paginasOcr: number;
  paginasSemTexto: number;
  metodo: MetodoConversaoPdf;
}

export interface OpcoesConversaoPdf {
  modo?: ModoConversaoPdf;
  minCaracteresPagina?: number;
  onProgresso?: (progresso: ProgressoConversaoPdf) => void;
  signal?: AbortSignal;
  /** Injecao opcional para testes unitarios sem baixar o modelo WASM do Tesseract. */
  ocrPaginaFn?: (paginaNum: number) => Promise<string>;
}

export class ConversaoCanceladaError extends Error {
  constructor() {
    super('Conversão cancelada pelo usuário.');
    this.name = 'ConversaoCanceladaError';
  }
}

export class PdfSemTextoNativoError extends Error {
  constructor(totalPaginas: number) {
    super(
      `Nenhuma camada de texto digital encontrada (${totalPaginas} ${totalPaginas === 1 ? 'página' : 'páginas'}). Ative o modo "Automático (Nativo + OCR)" para ler PDF escaneado gratuitamente.`
    );
    this.name = 'PdfSemTextoNativoError';
  }
}

interface LinhaAgrupada {
  y: number;
  altura: number;
  colunas: string[];
  textoCompleto: string;
}

const GAP_COLUNA_PT = 18;
const MAX_DIMENSAO_CANVAS_OCR = 2400;
const ESCALA_PADRAO_OCR = 2.0;

function verificarCancelamento(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ConversaoCanceladaError();
  }
}

function escaparCelulaTabela(valor: string): string {
  return valor.replace(/\|/g, '\\|').trim();
}

function calcularMediana(valores: number[]): number {
  if (valores.length === 0) return 10;
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 0
    ? (ordenados[meio - 1] + ordenados[meio]) / 2
    : ordenados[meio];
}

function normalizarMarcadorLista(linha: string): string {
  return linha.replace(/^[•▪◦●■□►▸–—]\s+/, '- ');
}

/**
 * Agrupa itens posicionados de uma pagina PDF em linhas ordenadas de cima para baixo,
 * detectando colunas horizontais (gaps >= 18pt) e altura de fonte dominante.
 */
function agruparItensEmLinhas(items: ItemTextoPdf[], toleranciaY = 4): LinhaAgrupada[] {
  const linhasMap = new Map<number, ItemTextoPdf[]>();

  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;

    const y = Math.round(item.y);
    let chaveY: number | null = null;
    for (const existente of linhasMap.keys()) {
      if (Math.abs(existente - y) <= toleranciaY) {
        chaveY = existente;
        break;
      }
    }

    const yFinal = chaveY ?? y;
    const grupo = linhasMap.get(yFinal);
    if (grupo) grupo.push(item);
    else linhasMap.set(yFinal, [item]);
  }

  // No sistema de coordenadas do PDF, Y=0 fica na base; ordena decrescente (topo -> rodape).
  const ysOrdenados = Array.from(linhasMap.keys()).sort((a, b) => b - a);
  const resultado: LinhaAgrupada[] = [];

  for (const y of ysOrdenados) {
    const itensLinha = linhasMap.get(y)!.sort((a, b) => a.x - b.x);
    const colunas: string[] = [];
    let colunaAtual = '';
    let ultimoXFim = -1;
    let maiorAltura = 0;

    for (const it of itensLinha) {
      const alturaItem = Math.abs(it.height ?? 0);
      if (alturaItem > maiorAltura) maiorAltura = alturaItem;

      const textoLimpo = it.str.trim();
      if (ultimoXFim >= 0) {
        const espacoX = it.x - ultimoXFim;
        if (espacoX >= GAP_COLUNA_PT) {
          if (colunaAtual.trim()) colunas.push(colunaAtual.trim());
          colunaAtual = textoLimpo;
        } else {
          colunaAtual += espacoX > 2.5 ? ` ${textoLimpo}` : textoLimpo;
        }
      } else {
        colunaAtual = textoLimpo;
      }

      const larguraEstimada = it.width ?? textoLimpo.length * Math.max(alturaItem * 0.5, 5);
      ultimoXFim = it.x + larguraEstimada;
    }

    if (colunaAtual.trim()) colunas.push(colunaAtual.trim());
    if (colunas.length === 0) continue;

    resultado.push({
      y,
      altura: maiorAltura || 10,
      colunas,
      textoCompleto: colunas.join('   '),
    });
  }

  return resultado;
}

/**
 * Converte itens posicionados de uma pagina PDF em Markdown estruturado (GFM):
 * reconhece titulos por escala tipografica, blocos tabulares e quebras de paragrafo.
 */
export function estruturarPaginaEmMarkdown(items: ItemTextoPdf[]): string {
  const linhas = agruparItensEmLinhas(items);
  if (linhas.length === 0) return '';

  const alturasValidas = linhas.map(l => l.altura).filter(a => a > 0);
  const alturaBase = calcularMediana(alturasValidas);

  const blocos: string[] = [];
  let i = 0;

  while (i < linhas.length) {
    const atual = linhas[i];

    // Detecta bloco tabular: >= 2 linhas consecutivas com >= 2 colunas (e <= 10 colunas)
    if (atual.colunas.length >= 2 && atual.colunas.length <= 10) {
      let fimTabela = i;
      while (
        fimTabela + 1 < linhas.length &&
        linhas[fimTabela + 1].colunas.length >= 2 &&
        linhas[fimTabela + 1].colunas.length <= 10 &&
        Math.abs(linhas[fimTabela].y - linhas[fimTabela + 1].y) <= Math.max(alturaBase * 3.5, 36)
      ) {
        fimTabela++;
      }

      if (fimTabela > i) {
        const linhasTab = linhas.slice(i, fimTabela + 1);
        const qtdColunas = Math.max(...linhasTab.map(l => l.colunas.length));
        const cabecalho = Array.from({ length: qtdColunas }, (_, idx) =>
          escaparCelulaTabela(linhasTab[0].colunas[idx] ?? `Coluna ${idx + 1}`)
        );
        const linhasMd = [
          `| ${cabecalho.join(' | ')} |`,
          `| ${cabecalho.map(() => '---').join(' | ')} |`,
        ];

        for (let r = 1; r < linhasTab.length; r++) {
          const celulas = Array.from({ length: qtdColunas }, (_, idx) =>
            escaparCelulaTabela(linhasTab[r].colunas[idx] ?? '')
          );
          linhasMd.push(`| ${celulas.join(' | ')} |`);
        }

        blocos.push(linhasMd.join('\n'));
        i = fimTabela + 1;
        continue;
      }
    }

    // Detecta titulo pela escala de fonte (linha unica ou curta com fonte >= 1.28x a mediana)
    const textoNormalizado = normalizarMarcadorLista(atual.textoCompleto);
    const ehTituloGrande = atual.altura >= alturaBase * 1.55 && textoNormalizado.length <= 120;
    const ehTituloMedio = atual.altura >= alturaBase * 1.28 && textoNormalizado.length <= 140;

    if (ehTituloGrande && !textoNormalizado.startsWith('- ')) {
      blocos.push(`## ${textoNormalizado}`);
      i++;
      continue;
    }

    if (ehTituloMedio && !textoNormalizado.startsWith('- ')) {
      blocos.push(`### ${textoNormalizado}`);
      i++;
      continue;
    }

    // Agrupa linhas de texto comuns respeitando quebras de paragrafo por espacamento vertical
    const grupoTexto: string[] = [textoNormalizado];
    let j = i;
    while (j + 1 < linhas.length) {
      const prox = linhas[j + 1];
      const proxEhTabela =
        prox.colunas.length >= 2 &&
        prox.colunas.length <= 10 &&
        j + 2 < linhas.length &&
        linhas[j + 2].colunas.length >= 2;
      const proxEhTitulo = prox.altura >= alturaBase * 1.28 && prox.textoCompleto.length <= 140;
      const gapVertical = linhas[j].y - prox.y;
      const quebrouParagrafo = gapVertical > Math.max(alturaBase * 1.75, 18);

      if (proxEhTabela || proxEhTitulo || quebrouParagrafo) break;

      grupoTexto.push(normalizarMarcadorLista(prox.textoCompleto));
      j++;
    }

    blocos.push(grupoTexto.join('\n'));
    i = j + 1;
  }

  return blocos.join('\n\n').trim();
}

/**
 * Higieniza o texto bruto retornado pelo OCR (Tesseract.js) para Markdown limpo,
 * preservando paragrafos e normalizando marcadores de lista.
 */
export function limparTextoOcrParaMarkdown(textoBruto: string): string {
  const linhas = textoBruto
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(l => normalizarMarcadorLista(l.replace(/\s+/g, ' ').trim()));

  const resultado: string[] = [];
  let linhasVaziasSeguidas = 0;

  for (const linha of linhas) {
    if (!linha) {
      linhasVaziasSeguidas++;
      if (linhasVaziasSeguidas === 1 && resultado.length > 0) {
        resultado.push('');
      }
      continue;
    }
    linhasVaziasSeguidas = 0;
    resultado.push(linha);
  }

  return resultado.join('\n').trim();
}

async function renderizarPaginaParaCanvas(pagina: pdfjsLib.PDFPageProxy): Promise<HTMLCanvasElement> {
  if (typeof document === 'undefined') {
    throw new Error('OCR local via canvas requer ambiente de navegador.');
  }

  const baseViewport = pagina.getViewport({ scale: 1 });
  const maiorLado = Math.max(baseViewport.width, baseViewport.height, 1);
  const escalaSegura = Math.min(ESCALA_PADRAO_OCR, MAX_DIMENSAO_CANVAS_OCR / maiorLado);
  const viewport = pagina.getViewport({ scale: Math.max(escalaSegura, 1) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);

  await pagina.render({ canvas, viewport }).promise;
  return canvas;
}

/**
 * Converte um arquivo PDF para Markdown 100% gratuitamente no navegador:
 * usa `pdfjs-dist` para paginas digitais e `tesseract.js` (`por`) sob demanda
 * apenas para paginas escaneadas/imagem.
 */
export async function converterPdfGratuitoParaMarkdown(
  arquivo: File | ArrayBuffer | Uint8Array,
  opcoes: OpcoesConversaoPdf = {}
): Promise<ResultadoConversaoPdfGratuito> {
  const {
    modo = 'auto',
    minCaracteresPagina = 30,
    onProgresso,
    signal,
    ocrPaginaFn,
  } = opcoes;

  const inicio = performance.now();
  verificarCancelamento(signal);

  onProgresso?.({
    etapa: 'carregando',
    paginaAtual: 0,
    totalPaginas: 0,
    percentual: 5,
    mensagem: 'Abrindo PDF localmente…',
  });

  const bytesOriginais = arquivo instanceof File
    ? new Uint8Array(await arquivo.arrayBuffer())
    : arquivo instanceof ArrayBuffer
    ? new Uint8Array(arquivo)
    : arquivo;

  // Copia o buffer porque o worker do pdf.js transfere a posse do ArrayBuffer.
  const carga = pdfjsLib.getDocument({
    data: bytesOriginais.slice(),
    disableFontFace: true,
  });

  const doc = await carga.promise;
  const totalPaginas = doc.numPages;

  const textosPorPagina: string[] = new Array(totalPaginas).fill('');
  const paginasParaOcr: number[] = [];
  let paginasNativas = 0;
  let paginasOcr = 0;
  let paginasSemTexto = 0;

  try {
    // Passo 1: Extracao nativa rapida pagina a pagina (exceto quando o usuario forca OCR)
    for (let numPagina = 1; numPagina <= totalPaginas; numPagina++) {
      verificarCancelamento(signal);

      if (modo === 'ocr') {
        paginasParaOcr.push(numPagina);
        continue;
      }

      onProgresso?.({
        etapa: 'nativo',
        paginaAtual: numPagina,
        totalPaginas,
        percentual: Math.round((numPagina / totalPaginas) * (modo === 'nativo' ? 95 : 45)),
        mensagem: `Lendo texto nativo da página ${numPagina} de ${totalPaginas}…`,
      });

      const pagina = await doc.getPage(numPagina);
      const textContent = await pagina.getTextContent();
      const itens: ItemTextoPdf[] = [];

      for (const item of textContent.items) {
        if ('str' in item && typeof item.str === 'string') {
          const transform = item.transform as number[];
          const alturaTransform = Math.hypot(transform?.[2] ?? 0, transform?.[3] ?? 0);
          itens.push({
            x: transform?.[4] ?? 0,
            y: transform?.[5] ?? 0,
            str: item.str,
            width: (item as { width?: number }).width,
            height: (item as { height?: number }).height || alturaTransform || 10,
          });
        }
      }

      const mdPagina = estruturarPaginaEmMarkdown(itens);
      const qtdCaracteresUteis = mdPagina.replace(/\s/g, '').length;

      if (qtdCaracteresUteis >= minCaracteresPagina) {
        textosPorPagina[numPagina - 1] = mdPagina;
        paginasNativas++;
      } else if (modo === 'auto') {
        paginasParaOcr.push(numPagina);
      } else {
        paginasSemTexto++;
      }
    }

    // Passo 2: OCR local gratuito (Tesseract.js) apenas nas paginas escaneadas
    if (paginasParaOcr.length > 0) {
      verificarCancelamento(signal);

      if (ocrPaginaFn) {
        for (let idx = 0; idx < paginasParaOcr.length; idx++) {
          verificarCancelamento(signal);
          const numPagina = paginasParaOcr[idx];
          onProgresso?.({
            etapa: 'ocr',
            paginaAtual: numPagina,
            totalPaginas,
            percentual: Math.round(50 + ((idx + 1) / paginasParaOcr.length) * 48),
            mensagem: `OCR local na página ${numPagina} de ${totalPaginas}…`,
          });

          const limpo = limparTextoOcrParaMarkdown(await ocrPaginaFn(numPagina));
          if (limpo) {
            textosPorPagina[numPagina - 1] = limpo;
            paginasOcr++;
          } else {
            paginasSemTexto++;
          }
        }
      } else {
        onProgresso?.({
          etapa: 'carregando_ocr',
          paginaAtual: paginasParaOcr[0],
          totalPaginas,
          percentual: 50,
          mensagem: 'Carregando motor OCR local gratuito (português)…',
        });

        const { createWorker } = await import('tesseract.js');
        let paginaAtualOcr = paginasParaOcr[0];
        let indiceAtualOcr = 0;

        const worker = await createWorker('por', undefined, {
          logger: (msg) => {
            if (msg.status === 'recognizing text' && typeof msg.progress === 'number') {
              const fracPagina = (indiceAtualOcr + msg.progress) / paginasParaOcr.length;
              const pct = Math.min(99, Math.round(55 + fracPagina * 43));
              onProgresso?.({
                etapa: 'ocr',
                paginaAtual: paginaAtualOcr,
                totalPaginas,
                percentual: pct,
                mensagem: `OCR página ${paginaAtualOcr}/${totalPaginas} (${Math.round(msg.progress * 100)}%)…`,
              });
            }
          },
        });

        try {
          for (let idx = 0; idx < paginasParaOcr.length; idx++) {
            verificarCancelamento(signal);
            const numPagina = paginasParaOcr[idx];
            paginaAtualOcr = numPagina;
            indiceAtualOcr = idx;

            const pagina = await doc.getPage(numPagina);
            const canvas = await renderizarPaginaParaCanvas(pagina);
            try {
              const { data } = await worker.recognize(canvas);
              const limpo = limparTextoOcrParaMarkdown(data.text ?? '');
              if (limpo) {
                textosPorPagina[numPagina - 1] = limpo;
                paginasOcr++;
              } else {
                paginasSemTexto++;
              }
            } finally {
              canvas.width = 0;
              canvas.height = 0;
            }
          }
        } finally {
          await worker.terminate();
        }
      }
    }
  } finally {
    await carga.destroy();
  }

  const paginasComConteudo = textosPorPagina
    .map((texto, idx) => ({ numPagina: idx + 1, texto: texto.trim() }))
    .filter(p => p.texto.length > 0);

  if (paginasComConteudo.length === 0) {
    if (modo === 'nativo') {
      throw new PdfSemTextoNativoError(totalPaginas);
    }
    throw new Error('Nenhum texto legível foi encontrado neste PDF (mesmo com OCR local).');
  }

  const markdown = paginasComConteudo
    .map(p => (totalPaginas > 1 ? `## Página ${p.numPagina}\n\n${p.texto}` : p.texto))
    .join('\n\n---\n\n')
    .concat('\n');

  const metodo: MetodoConversaoPdf =
    paginasNativas > 0 && paginasOcr > 0
      ? 'Híbrido (pdf.js + Tesseract.js)'
      : paginasOcr > 0
      ? 'OCR local (Tesseract.js)'
      : 'Nativo (pdf.js)';

  const base = montarResultado(markdown, inicio);
  return {
    ...base,
    paginas: totalPaginas,
    paginasNativas,
    paginasOcr,
    paginasSemTexto,
    metodo,
    custoUsd: 0,
    custoBrl: 0,
    modelo: metodo,
  };
}
