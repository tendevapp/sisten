/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo RH — exportação em Excel.
 *
 * `baixarWorkbookExcel` é o formato único das planilhas do RH: cabeçalho azul
 * em negrito, filtro, primeira linha congelada, datas dd/mm/aaaa e moeda R$.
 * As telas de cadastro (Setores, Turnos, Percentual de HE e Treinamentos)
 * exportam o que está na tela, com os filtros aplicados. Colaboradores tem
 * escolha de campos e PDF: `rhColaboradoresExport.ts`.
 */

import type { RhHoraExtra, RhSetor, RhTreinamento, RhTurno } from '../types';
import { dataHojeLocal } from './dataLocal';
import { corrigirTextoTreinamento, diaSemanaPtBr, normalizarHorarioTreinamento } from './rhTreinamentosImport';

/** Letra da coluna do Excel (0 → A, 26 → AA). */
export function colunaExcel(indice: number): string {
  let resultado = '';
  for (let atual = indice + 1; atual > 0; atual = Math.floor((atual - 1) / 26)) {
    resultado = String.fromCharCode(65 + ((atual - 1) % 26)) + resultado;
  }
  return resultado;
}

export interface AbaExcelConfig {
  nome: string;
  /** 1ª linha = cabeçalho. */
  linhas: unknown[][];
  larguras: number[];
  /** Índices das colunas de data (formato dd/mm/aaaa). */
  datas?: number[];
  /** Índices das colunas em R$. */
  moedas?: number[];
}

export async function baixarWorkbookExcel(abas: AbaExcelConfig[], arquivo: string) {
  const XLSX = await import('xlsx-js-style');
  const workbook = XLSX.utils.book_new();

  for (const aba of abas) {
    const planilha: any = XLSX.utils.aoa_to_sheet(aba.linhas, { cellDates: true });
    const ultimaColuna = colunaExcel(Math.max(0, aba.larguras.length - 1));
    planilha['!cols'] = aba.larguras.map((wch) => ({ wch }));
    planilha['!autofilter'] = { ref: `A1:${ultimaColuna}${Math.max(1, aba.linhas.length)}` };
    planilha['!freeze'] = { ySplit: 1 };

    for (let coluna = 0; coluna < aba.larguras.length; coluna += 1) {
      const celula = planilha[`${colunaExcel(coluna)}1`];
      if (celula) {
        celula.s = {
          font: { bold: true, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '1E3A5F' } },
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        };
      }
    }

    const datas = aba.datas || [];
    const moedas = aba.moedas || [];

    aba.linhas.slice(1).forEach((_, indice) => {
      for (const coluna of datas) {
        const celula = planilha[`${colunaExcel(coluna)}${indice + 2}`];
        if (celula?.t === 'd') celula.z = 'dd/mm/yyyy';
      }
      for (const coluna of moedas) {
        const celula = planilha[`${colunaExcel(coluna)}${indice + 2}`];
        if (celula) celula.z = 'R$ #,##0.00';
      }
    });

    XLSX.utils.book_append_sheet(workbook, planilha, aba.nome);
  }

  XLSX.writeFile(workbook, arquivo);
}

// ---------------------------------------------------------------------------
// Cadastros do RH
// ---------------------------------------------------------------------------

/**
 * Data para a célula: meio-dia local, para o fuso não trocar o dia
 * (`new Date('2026-09-01')` é 31/08 em UTC-3). Vazio sem data.
 */
const dataCelula = (iso?: string | null): Date | '' => {
  const dia = String(iso ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) ? new Date(`${dia}T12:00:00`) : '';
};

const simNao = (v: boolean) => (v ? 'Sim' : 'Não');

export function linhasSetoresExcel(setores: RhSetor[]): unknown[][] {
  return [
    ['Setor', 'Situação', 'Cadastrado em'],
    ...setores.map((s) => [s.nome, s.ativo ? 'Ativo' : 'Inativo', dataCelula(s.created_at)]),
  ];
}

export function exportarSetoresExcel(setores: RhSetor[]) {
  return baixarWorkbookExcel([{
    nome: 'Setores',
    linhas: linhasSetoresExcel(setores),
    larguras: [36, 12, 15],
    datas: [2],
  }], `RH_SETORES_${dataHojeLocal()}.xlsx`);
}

export function linhasTurnosExcel(turnos: RhTurno[]): unknown[][] {
  return [
    ['Turno', 'Cadastrado em'],
    ...[...turnos]
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((t) => [t.nome, dataCelula(t.created_at)]),
  ];
}

export function exportarTurnosExcel(turnos: RhTurno[]) {
  return baixarWorkbookExcel([{
    nome: 'Turnos',
    linhas: linhasTurnosExcel(turnos),
    larguras: [36, 15],
    datas: [1],
  }], `RH_TURNOS_${dataHojeLocal()}.xlsx`);
}

export function linhasPercentualHeExcel(registros: RhHoraExtra[]): unknown[][] {
  return [
    ['Data', 'Dia da semana', '% Hora extra'],
    ...registros.map((r) => [dataCelula(r.dia), diaSemanaPtBr(r.dia), Number(r.percentual_he)]),
  ];
}

export function exportarPercentualHeExcel(registros: RhHoraExtra[]) {
  return baixarWorkbookExcel([{
    nome: 'Percentual de HE',
    linhas: linhasPercentualHeExcel(registros),
    larguras: [12, 16, 13],
    datas: [0],
  }], `RH_PERCENTUAL_HE_${dataHojeLocal()}.xlsx`);
}

const PLANEJAMENTO: Record<RhTreinamento['tipo_planejamento'], string> = {
  P: 'P — Planejado',
  NP: 'NP — Não planejado',
  RP: 'RP — Replanejado',
};

export function linhasTreinamentosExcel(itens: RhTreinamento[]): unknown[][] {
  return [
    ['Data', 'Dia da semana', 'Semana', 'Planejamento', 'Treinamento', 'Turma / horário', 'Tipo',
      'Data da eficácia', 'Realizado'],
    ...itens.map((t) => [
      dataCelula(t.data_treinamento), diaSemanaPtBr(t.data_treinamento), t.semana,
      PLANEJAMENTO[t.tipo_planejamento] ?? t.tipo_planejamento, corrigirTextoTreinamento(t.treinamento),
      normalizarHorarioTreinamento(t.turma_horario), t.tipo_treinamento, dataCelula(t.data_eficacia), simNao(t.realizado),
    ]),
  ];
}

export function exportarTreinamentosExcel(itens: RhTreinamento[]) {
  return baixarWorkbookExcel([{
    nome: 'Treinamentos',
    linhas: linhasTreinamentosExcel(itens),
    larguras: [12, 15, 10, 20, 48, 18, 8, 15, 10],
    datas: [0, 7],
  }], `RH_TREINAMENTOS_${dataHojeLocal()}.xlsx`);
}
