/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Exportacao em PDF das Fichas de Contagem Cegas por Dupla (FRM.ALM-0015).
 *
 * Regras estritas de auditoria / contagem cega:
 *  - NUNCA inclui saldo do sistema (`Stock UL`), preco medio (`PMM`) ou valor total;
 *  - Inicia cada dupla em uma nova pagina A4 paisagem para separacao imediata na impressora;
 *  - Ordena e agrupa os itens pelo roteiro fisico do galpao (estante/bloco), mantendo a
 *    mesma numeracao sequencial (`Item 1..N`) da aba `Ficha Dupla X` na planilha Excel.
 */

import { dataHojeLocal } from '../dataLocal';
import type { MetadadosExportacaoFichas } from '../exportInventarioFichasExcel';
import { FORM_CODIGO_INVENTARIO } from '../inventarioCiclico';
import { formatarHorasEstimadas, type FichaDupla, type ItemFichaDupla, type PacoteFichasDuplas } from '../inventarioFichasDuplas';
import { baixarPdfGerado, createDoc, docToPdfGerado, PdfTextWriter, type PdfGerado } from './core';

export type { PdfGerado };

const semSeta = (texto: string) => texto.replace(/\s*›\s*/g, ' > ');

function formatarDataBR(iso?: string): string {
  const base = (iso || dataHojeLocal()).slice(0, 10);
  const partes = base.split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : base;
}

/**
 * Monta as linhas estritamente cegas da tabela do PDF (sem saldo e sem valores).
 * Exportada para verificacao automatizada em testes unitarios.
 */
export function montarLinhasTabelaPdfCego(itens: ItemFichaDupla[]): string[][] {
  return itens.map((entrada) => {
    const it = entrada.item;
    const posicao = it.posicoes.length > 1
      ? `${it.posicaoPrincipal} (+${it.posicoes.length - 1})`
      : (it.posicaoPrincipal || 'Sem posicao');
    return [
      String(entrada.ordemNaFicha),
      posicao,
      // Por extenso: a dupla acha a prateleira pelo texto (sem Bl./And./Ap.).
      semSeta(it.localDescricao),
      it.depositoPrincipal,
      it.material,
      it.descricao,
      it.umb,
      '_______________',
      '_________________',
    ];
  });
}

/**
 * Colunas da ficha (largura útil A4 paisagem = 762pt). O Material tem 96pt:
 * o código SAP mais longo (18 dígitos) ocupa 80pt na fonte 8 da tabela, que
 * reserva 10pt de folga — com menos, o código saía cortado em "...".
 */
/** Local no Galpão: quebra em linhas na célula em vez de cortar com "...". */
export const COLUNA_LOCAL_FICHA_PDF = 2;

export const COLUNAS_FICHA_PDF = [
  { label: 'Item', width: 28, align: 'center' as const },
  { label: 'Posição', width: 76 },
  { label: 'Local no Galpão', width: 128 },
  { label: 'Dep.', width: 32, align: 'center' as const },
  { label: 'Material', width: 96 },
  { label: 'Descrição do Material (TxtBreveMaterial)', width: 198 },
  { label: 'UMB', width: 32, align: 'center' as const },
  { label: 'Qtd. Física', width: 80, align: 'center' as const },
  { label: 'End. Achado / Obs.', width: 92 },
];

function agruparPorAreaRoteiro(itens: ItemFichaDupla[]): { area: string; itens: ItemFichaDupla[] }[] {
  const grupos: { area: string; itens: ItemFichaDupla[] }[] = [];
  for (const entrada of itens) {
    const area = semSeta(entrada.item.grupoArea || 'Geral');
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.area === area) {
      ultimo.itens.push(entrada);
    } else {
      grupos.push({ area, itens: [entrada] });
    }
  }
  return grupos;
}

function desenharFichaDaDupla(
  w: PdfTextWriter,
  ficha: FichaDupla,
  totalDuplas: number,
  meta: MetadadosExportacaoFichas,
) {
  const dataConferencia = formatarDataBR(meta.data);
  w.drawDocumentHeader({
    title: `Ficha de Contagem Cega - ${ficha.dupla.rotulo}`,
    formCode: FORM_CODIGO_INVENTARIO,
    protocol: meta.codigoInventario || `INV-ZL0024`,
    emissionDate: dataConferencia,
    statusBadge: `DUPLA ${ficha.dupla.codigo} (CONTAGEM CEGA)`,
    statusColor: 'blue',
  });

  w.drawInfoGrid([
    { label: 'Identificação da Dupla', value: ficha.dupla.rotulo, highlight: true },
    { label: 'Data da Conferência', value: dataConferencia },
    { label: 'Itens nesta Ficha', value: `${ficha.totalItens} item(ns) · Est. ~${formatarHorasEstimadas(ficha.esforcoEstimadoMin)}` },
    { label: 'Roteiro / Prateleiras Atribuídas', value: semSeta(ficha.areasResumo), fullWidth: true },
    {
      label: 'Instrução de Contagem Cega',
      value: `Anote a quantidade física encontrada na ordem dos itens (1 a ${ficha.totalItens}), que corresponde exatamente à aba "Ficha Dupla ${ficha.dupla.codigo}" na planilha de digitação.${totalDuplas > 1 && ficha.duplaRecontagem ? ` Recontagem cruzada designada: Dupla ${ficha.duplaRecontagem}.` : ''}`,
      fullWidth: true,
    },
  ], 3);

  const colunas = COLUNAS_FICHA_PDF;

  if (ficha.itens.length === 0) {
    w.drawCallout('Sem itens atribuídos', 'Nenhum item foi alocado para esta dupla na configuração atual.');
  } else {
    const grupos = agruparPorAreaRoteiro(ficha.itens);
    for (const grupo of grupos) {
      w.ensureSpace(72);
      w.drawSectionHeader(grupo.area, grupo.itens.length);
      w.drawTable(colunas, montarLinhasTabelaPdfCego(grupo.itens), undefined, { alturaLinha: 22, quebrarColunas: [COLUNA_LOCAL_FICHA_PDF] });
    }
  }

  const partesNomes = ficha.dupla.integrantes
    ? ficha.dupla.integrantes.split(/[\/&,;]+/).map((s) => s.trim()).filter(Boolean)
    : [];

  w.drawSignatures([
    { role: `1º Integrante (Dupla ${ficha.dupla.codigo})`, name: partesNomes[0] },
    { role: `2º Integrante (Dupla ${ficha.dupla.codigo})`, name: partesNomes[1] },
    { role: 'Responsável / Digitação', name: meta.responsavel || undefined },
  ]);
}

export function nomeArquivoPdfFichas(codigoInventario?: string): string {
  const sufixo = codigoInventario ? codigoInventario : dataHojeLocal();
  return `fichas_contagem_duplas_${sufixo}.pdf`;
}

export async function gerarInventarioFichasDuplasPdf(
  pacote: PacoteFichasDuplas,
  meta: MetadadosExportacaoFichas = {},
  apenasDuplaCodigo?: string,
): Promise<PdfGerado> {
  const { doc, font, fontBold, logo } = await createDoc();
  const w = new PdfTextWriter(doc, font, fontBold, logo, true);

  const fichasAlvo = apenasDuplaCodigo
    ? pacote.fichas.filter((f) => f.dupla.codigo === apenasDuplaCodigo)
    : pacote.fichas.filter((f) => f.totalItens > 0);
  const listaRender = fichasAlvo.length > 0 ? fichasAlvo : pacote.fichas.slice(0, 1);

  listaRender.forEach((ficha, idx) => {
    if (idx > 0) w.addNewPage();
    desenharFichaDaDupla(w, ficha, pacote.duplas.length, meta);
  });

  w.finalizeDoc(FORM_CODIGO_INVENTARIO);
  const sufixoDupla = apenasDuplaCodigo ? `_dupla_${apenasDuplaCodigo}` : '';
  const nomeBase = meta.codigoInventario || dataHojeLocal();
  return docToPdfGerado(
    doc,
    `fichas_contagem_duplas_${nomeBase}${sufixoDupla}.pdf`,
    `Fichas de Contagem Cegas${meta.codigoInventario ? ` — ${meta.codigoInventario}` : ''}`,
  );
}

export async function exportarInventarioFichasDuplasPdf(
  pacote: PacoteFichasDuplas,
  meta: MetadadosExportacaoFichas = {},
): Promise<void> {
  baixarPdfGerado(await gerarInventarioFichasDuplasPdf(pacote, meta));
}
