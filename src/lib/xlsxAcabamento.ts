/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Acabamento de planilha .xlsx que o `xlsx-js-style` não grava: congelar
 * cabeçalho, impressão em paisagem ajustada à largura, cor da aba, grade
 * oculta, validação de digitação e destaque condicional (OK verde, Ñ OK
 * vermelho).
 *
 * A biblioteca (SheetJS 0.18.5) escreve `<sheetView workbookViewId="0"/>`,
 * `<dxfs count="0"/>` e nenhum `<pageSetup>`; aqui o arquivo já gerado é aberto
 * como zip e os trechos entram no XML de cada aba, na ordem que o esquema do
 * Excel exige (fora de ordem, o Excel abre pedindo "reparo").
 */

import * as XLSX from 'xlsx-js-style';

export interface ValidacaoNumero {
  /** Intervalo A1, ex.: `K6:M40`. */
  sqref: string;
  minimo?: number;
  tituloAjuda?: string;
  ajuda?: string;
  tituloErro?: string;
  erro?: string;
}

export interface DestaqueCondicional {
  sqref: string;
  /** `igual`: célula = texto; `contem`: texto aparece na célula. */
  regra: 'igual' | 'contem';
  texto: string;
  /** RRGGBB */
  fundo: string;
  /** RRGGBB */
  fonte: string;
}

export interface AcabamentoAba {
  /** Linhas acima e colunas à esquerda que ficam paradas na rolagem. */
  congelar?: { linhas?: number; colunas?: number };
  /** A4 deitado, todas as colunas numa página de largura. */
  paisagem?: boolean;
  /** RRGGBB */
  corAba?: string;
  semGrade?: boolean;
  validacoes?: ValidacaoNumero[];
  destaques?: DestaqueCondicional[];
}

const esc = (s: string) => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function colunaLetra(indice: number): string {
  let r = '';
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) r = String.fromCharCode(65 + ((n - 1) % 26)) + r;
  return r;
}

/** Insere `trecho` antes da primeira tag da lista presente no XML. */
function inserirAntes(xml: string, tags: string[], trecho: string): string {
  let pos = -1;
  for (const t of tags) {
    const i = xml.indexOf(t);
    if (i !== -1 && (pos === -1 || i < pos)) pos = i;
  }
  if (pos === -1) pos = xml.lastIndexOf('</worksheet>');
  return xml.slice(0, pos) + trecho + xml.slice(pos);
}

// Ordem do CT_Worksheet depois de sheetData: ... mergeCells, phoneticPr,
// conditionalFormatting, dataValidations, hyperlinks, printOptions,
// pageMargins, pageSetup, headerFooter, ..., ignoredErrors, drawing ...
const DEPOIS_DE_CF = ['<dataValidations', '<hyperlinks', '<printOptions', '<pageMargins', '<pageSetup', '<headerFooter', '<rowBreaks', '<colBreaks', '<customProperties', '<cellWatches', '<ignoredErrors', '<smartTags', '<drawing', '<legacyDrawing', '<picture', '<oleObjects', '<controls', '<webPublishItems', '<tableParts', '<extLst'];
const DEPOIS_DE_DV = DEPOIS_DE_CF.slice(1);
const DEPOIS_DE_PAGESETUP = DEPOIS_DE_CF.slice(5);

function xmlAba(xml: string, a: AcabamentoAba, dxfDe: (d: DestaqueCondicional) => number, prioridade: { n: number }): string {
  let out = xml;

  // sheetPr: primeiro filho do worksheet.
  const sheetPrFilhos = [
    a.corAba ? `<tabColor rgb="FF${a.corAba}"/>` : '',
    a.paisagem ? '<pageSetUpPr fitToPage="1"/>' : '',
  ].join('');
  if (sheetPrFilhos && !out.includes('<sheetPr')) {
    out = out.replace(/(<worksheet[^>]*>)/, `$1<sheetPr>${sheetPrFilhos}</sheetPr>`);
  }

  // sheetView: grade e painel congelado.
  const linhas = a.congelar?.linhas ?? 0;
  const colunas = a.congelar?.colunas ?? 0;
  if (linhas > 0 || colunas > 0 || a.semGrade) {
    const attrs = `${a.semGrade ? ' showGridLines="0"' : ''} workbookViewId="0"`;
    let pane = '';
    if (linhas > 0 || colunas > 0) {
      const ativo = linhas > 0 && colunas > 0 ? 'bottomRight' : linhas > 0 ? 'bottomLeft' : 'topRight';
      pane = `<pane${colunas > 0 ? ` xSplit="${colunas}"` : ''}${linhas > 0 ? ` ySplit="${linhas}"` : ''}`
        + ` topLeftCell="${colunaLetra(colunas)}${linhas + 1}" activePane="${ativo}" state="frozen"/>`
        + `<selection pane="${ativo}" activeCell="${colunaLetra(colunas)}${linhas + 1}" sqref="${colunaLetra(colunas)}${linhas + 1}"/>`;
    }
    out = out.replace(/<sheetView [^>]*?\/>/, pane ? `<sheetView${attrs}>${pane}</sheetView>` : `<sheetView${attrs}/>`);
  }

  if (a.destaques?.length) {
    const blocos = a.destaques.map(d => {
      const primeira = d.sqref.split(':')[0];
      const regra = d.regra === 'igual'
        ? `<cfRule type="cellIs" dxfId="${dxfDe(d)}" priority="${prioridade.n++}" operator="equal"><formula>"${esc(d.texto)}"</formula></cfRule>`
        : `<cfRule type="containsText" dxfId="${dxfDe(d)}" priority="${prioridade.n++}" operator="containsText" text="${esc(d.texto)}"><formula>NOT(ISERROR(SEARCH("${esc(d.texto)}",${primeira})))</formula></cfRule>`;
      return `<conditionalFormatting sqref="${d.sqref}">${regra}</conditionalFormatting>`;
    }).join('');
    out = inserirAntes(out, DEPOIS_DE_CF, blocos);
  }

  if (a.validacoes?.length) {
    const itens = a.validacoes.map(v => {
      const attrs = [
        'type="decimal"',
        'operator="greaterThanOrEqual"',
        'allowBlank="1"',
        'showInputMessage="1"',
        'showErrorMessage="1"',
        'errorStyle="stop"',
        v.tituloErro ? `errorTitle="${esc(v.tituloErro.slice(0, 32))}"` : '',
        v.erro ? `error="${esc(v.erro.slice(0, 255))}"` : '',
        v.tituloAjuda ? `promptTitle="${esc(v.tituloAjuda.slice(0, 32))}"` : '',
        v.ajuda ? `prompt="${esc(v.ajuda.slice(0, 255))}"` : '',
        `sqref="${v.sqref}"`,
      ].filter(Boolean).join(' ');
      return `<dataValidation ${attrs}><formula1>${v.minimo ?? 0}</formula1></dataValidation>`;
    }).join('');
    out = inserirAntes(out, DEPOIS_DE_DV, `<dataValidations count="${a.validacoes.length}">${itens}</dataValidations>`);
  }

  if (a.paisagem && !out.includes('<pageSetup')) {
    const setup = '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
    const fimMargens = out.match(/<pageMargins[^>]*\/>/);
    out = fimMargens
      ? out.replace(fimMargens[0], fimMargens[0] + setup)
      : inserirAntes(out, DEPOIS_DE_PAGESETUP, setup);
  }

  return out;
}

/**
 * Aplica o acabamento no .xlsx já gerado. `porAba` segue a ordem de
 * `wb.SheetNames` (a biblioteca grava a aba N em `sheetN.xml`).
 */
export function aplicarAcabamentoXlsx(arquivo: Uint8Array | ArrayBuffer, porAba: (AcabamentoAba | undefined)[]): Uint8Array {
  const dados = arquivo instanceof Uint8Array ? arquivo : new Uint8Array(arquivo);
  const zip = XLSX.CFB.read(dados, { type: 'array' });
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const ler = (caminho: string) => {
    const e = XLSX.CFB.find(zip, caminho);
    return e?.content ? dec.decode(e.content as Uint8Array) : null;
  };

  // Formatos diferenciais (dxf) compartilhados por todos os destaques.
  const dxfs: string[] = [];
  const indiceDxf = new Map<string, number>();
  const dxfDe = (d: DestaqueCondicional) => {
    const chave = `${d.fundo}|${d.fonte}`;
    let i = indiceDxf.get(chave);
    if (i === undefined) {
      i = dxfs.length;
      indiceDxf.set(chave, i);
      dxfs.push(`<dxf><font><b/><color rgb="FF${d.fonte}"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF${d.fundo}"/><bgColor rgb="FF${d.fundo}"/></patternFill></fill></dxf>`);
    }
    return i;
  };

  const prioridade = { n: 1 };
  porAba.forEach((a, i) => {
    if (!a) return;
    const caminho = `/xl/worksheets/sheet${i + 1}.xml`;
    const xml = ler(caminho);
    if (xml == null) return;
    XLSX.CFB.utils.cfb_add(zip, caminho, enc.encode(xmlAba(xml, a, dxfDe, prioridade)));
  });

  if (dxfs.length) {
    const estilos = ler('/xl/styles.xml');
    if (estilos != null) {
      const bloco = `<dxfs count="${dxfs.length}">${dxfs.join('')}</dxfs>`;
      const novo = /<dxfs count="0"\s*\/>/.test(estilos)
        ? estilos.replace(/<dxfs count="0"\s*\/>/, bloco)
        : estilos.replace(/(<tableStyles|<\/styleSheet>)/, `${bloco}$1`);
      XLSX.CFB.utils.cfb_add(zip, '/xl/styles.xml', enc.encode(novo));
    }
  }

  const saida = XLSX.CFB.write(zip, { type: 'array', fileType: 'zip', compression: true }) as ArrayBuffer | Uint8Array | number[];
  return saida instanceof Uint8Array ? saida : new Uint8Array(saida as ArrayBuffer);
}

/** Dispara o download do .xlsx no navegador. */
export function baixarXlsx(conteudo: Uint8Array, nomeArquivo: string): void {
  const blob = new Blob([conteudo], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
