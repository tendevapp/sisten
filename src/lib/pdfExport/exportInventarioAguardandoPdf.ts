/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Inventário Cíclico — PDF dos itens aguardando decisão (A4 paisagem).
 *
 * Documento da gestão: traz o saldo esperado de item ainda não encerrado,
 * que a contagem cega esconde de quem conta. Por isso o aviso no topo.
 * Linhas na ordem do roteiro do galpão, agrupadas pela área.
 */

import { createDoc, docToPdfGerado, PDF_COLORS, PdfTextWriter, type PdfGerado } from './core';
import { formatQtd } from '../format';
import { dataHojeLocal } from '../dataLocal';
import type { RelatorioAguardando } from '../inventarioAguardandoRelatorio';

export type { PdfGerado };

export const CODIGO_RELATORIO_AGUARDANDO = 'REL.ALM-INV';

export interface CabecalhoAguardando {
  /** Filtros da tela em texto ("Busca: arame · Últimos 7 dias"), vazio se nenhum. */
  filtros: string;
  emitidoPor: string;
}

const dataHora = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const soData = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
const fmtDataHora = (iso: string | null) => (iso ? dataHora.format(new Date(iso)) : '-');
const fmtData = (iso: string) => soData.format(new Date(iso));
const comSinal = (v: number) => (v > 0 ? `+${formatQtd(v)}` : formatQtd(v));
// O WinAnsi das fontes padrão não tem "›".
const semSeta = (t: string) => t.replace(/\s*›\s*/g, ' > ');
// "Bloco 27, Andar 02, Apto 15" não cabe na coluna: "Bl. 27, And. 02, Ap. 15".
const abreviarLocal = (t: string) => t.replace(/\bBloco\b/g, 'Bl.').replace(/\bAndar\b/g, 'And.').replace(/\bApto\b/g, 'Ap.');

export async function gerarInventarioAguardandoPdf(rel: RelatorioAguardando, cab: CabecalhoAguardando): Promise<PdfGerado> {
  const { doc, font, fontBold, logo } = await createDoc();
  const w = new PdfTextWriter(doc, font, fontBold, logo, true);
  const agora = new Date().toISOString();
  const mudaram = rel.grupos.reduce((n, g) => n + g.linhas.filter((l) => l.saldoMudou).length, 0);

  w.drawDocumentHeader({
    title: 'Inventário Cíclico - Itens aguardando decisão',
    formCode: CODIGO_RELATORIO_AGUARDANDO,
    emissionDate: fmtDataHora(agora),
    statusBadge: 'USO DA GESTÃO',
    statusColor: 'amber',
  });

  w.drawInfoGrid([
    { label: 'Itens aguardando decisão', value: String(rel.total), highlight: true },
    { label: 'Inventários', value: String(rel.inventarios) },
    { label: 'Filtros da tela', value: cab.filtros || 'Nenhum' },
    { label: 'Saldo hoje = ZL0024 importada em', value: fmtDataHora(rel.zl0024ImportadaEm) },
    { label: 'Saldo mudou desde a contagem', value: `${mudaram} item(ns)`, highlight: mudaram > 0 },
    { label: 'Emitido por', value: cab.emitidoPor || '-' },
  ], 3);

  w.drawCallout(
    'Contagem cega',
    'Este relatório mostra o saldo esperado de itens que ainda podem ser recontados. Não entregue a quem vai recontar.',
  );

  // Largura útil do A4 paisagem = 762pt.
  const colunas = [
    { label: 'Inventário', width: 68 },
    { label: 'Material', width: 44 },
    { label: 'Descrição', width: 130 },
    { label: 'Dep.', width: 32, align: 'center' as const },
    { label: 'UMB', width: 26, align: 'center' as const },
    { label: 'Posição', width: 58 },
    { label: 'Local', width: 112 },
    { label: 'Achado em', width: 56 },
    { label: 'Cont.', width: 28, align: 'center' as const },
    { label: 'Data', width: 44, align: 'center' as const },
    { label: 'Contada', width: 44, align: 'right' as const },
    { label: 'Esperado', width: 44, align: 'right' as const },
    { label: 'Saldo hoje', width: 46, align: 'right' as const },
    { label: 'Dif.', width: 40, align: 'right' as const },
  ];
  const COL_SALDO_HOJE = 12;
  const COL_DIF = 13;

  for (const grupo of rel.grupos) {
    // Título + cabeçalho da tabela + 2 linhas juntos: sem título órfão no pé da página.
    w.ensureSpace(80);
    w.drawSectionHeader(semSeta(grupo.area), grupo.linhas.length);
    w.drawTable(
      colunas,
      grupo.linhas.map((l) => [
        l.inventario,
        l.material,
        l.descricao,
        l.deposito,
        l.unidade,
        l.posicao ? `${l.posicao}${l.posicaoDaContagem ? '*' : ''}${l.outrasPosicoes ? ` +${l.outrasPosicoes}` : ''}` : '-',
        l.local ? abreviarLocal(l.local) : '-',
        l.encontradoEm ?? '-',
        `${l.contagem}ª`,
        fmtData(l.contadoEm),
        formatQtd(l.contada),
        formatQtd(l.esperado),
        formatQtd(l.saldoHoje),
        comSinal(l.diferenca),
      ]),
      (row, col) => {
        const l = grupo.linhas[row];
        if (col === COL_DIF) return PDF_COLORS.badgeRedText;
        if (col === COL_SALDO_HOJE && l.saldoMudou) return PDF_COLORS.badgeAmberText;
        return undefined;
      },
    );
  }

  w.drawSectionHeader('Como ler');
  w.drawCallout(
    'Colunas',
    [
      'Contada: quantidade da última contagem do item (Cont. = qual contagem, Data = dia em que foi feita).',
      'Esperado: saldo da ZL0024 com que a contagem foi comparada, no momento da contagem.',
      'Saldo hoje: ZL0024 importada mais recente, mesma regra da contagem (soma dos depósitos que entram no inventário).',
      'Dif.: Contada - Esperado. Saldo hoje em amarelo = houve movimento no SAP depois da contagem: confira antes de decidir.',
      'Local: Bl. = bloco, And. = andar, Ap. = apartamento; a área (rua/estante) é o título de cada grupo.',
      'Posição "+N": o material tem mais N posições na ZL0024. Achado em: endereço informado por quem contou.',
      'Posição com "*": a ZL0024 não tem posição para o material no depósito; vale onde quem contou achou.',
    ].join('\n'),
  );
  if (rel.semDados > 0) {
    w.drawCallout('Fora do relatório', `${rel.semDados} item(ns) da tela deixaram de aguardar decisão antes da emissão (recontados ou encerrados).`);
  }

  w.finalizeDoc(CODIGO_RELATORIO_AGUARDANDO);
  return docToPdfGerado(doc, `inventario-aguardando-decisao-${dataHojeLocal()}.pdf`, 'Inventário Cíclico — aguardando decisão');
}
