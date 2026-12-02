/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Portaria › Registro de Chegada de Transportes (FRM.SGP-0009) — exportação
 * em Excel (.xlsx) para os Lançamentos do dia e para o Relatório de chegadas.
 */

import type { PortRegistroTransporte } from '../types';
import {
  SEM_ROTA,
  padronizarEmpresaTransporte,
  rankingDeAtrasos,
  type AtrasosDiaSemana,
  type AusenciaRota,
  type ChegadaAvaliada,
  type ResumoChegadas,
  type ResumoJanela,
} from './relatorioChegadasTransporte';

export interface AbaExcelTransporte {
  nome: string;
  /** 1ª linha = cabeçalho. */
  linhas: unknown[][];
  larguras: number[];
  /** Índices das colunas de data (formato dd/mm/aaaa). */
  datas?: number[];
}

export interface RelatorioChegadasExcelInput {
  de: string;
  ate: string;
  filtros: {
    rota: string;
    empresa: string;
    ocupacao: 'todas' | 'com' | 'vazio';
  };
  chegadas: ChegadaAvaliada[];
  resumo: ResumoChegadas;
  porJanela: ResumoJanela[];
  ausencias: AusenciaRota[];
  semana: AtrasosDiaSemana[];
}

const TURNO_ROTULO: Record<string, string> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
};

const SITUACAO_ROTULO: Record<ChegadaAvaliada['situacao'], string> = {
  no_horario: 'No horário',
  atraso: 'Atraso',
  sem_referencia: 'Sem referência',
  fora_janela: 'Fora das levas',
};

const OCUPACAO_FILTRO_ROTULO: Record<'todas' | 'com' | 'vazio', string> = {
  todas: 'Todas',
  com: 'Com passageiros',
  vazio: 'Vazio',
};

function colunaExcel(indice: number): string {
  let resultado = '';
  for (let atual = indice + 1; atual > 0; atual = Math.floor((atual - 1) / 26)) {
    resultado = String.fromCharCode(65 + ((atual - 1) % 26)) + resultado;
  }
  return resultado;
}

/** Meio-dia local evita voltar um dia em UTC-3 ao gravar Date no Excel. */
function dataCelula(iso?: string | null): Date | '' {
  const dia = String(iso ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) ? new Date(`${dia}T12:00:00`) : '';
}

function formatarDataBR(iso?: string | null): string {
  const dia = String(iso ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return dia;
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
}

function formatarPercentual(v: number | null): string {
  return v == null ? '—' : `${Math.round(v * 100)}%`;
}

function formatarDocumento(t: PortRegistroTransporte): string {
  if (!t.motorista_documento) return '';
  return t.motorista_doc_tipo ? `${t.motorista_doc_tipo} ${t.motorista_documento}` : t.motorista_documento;
}

async function baixarWorkbookTransportes(abas: AbaExcelTransporte[], arquivo: string): Promise<void> {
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
    aba.linhas.slice(1).forEach((_, indice) => {
      for (const coluna of datas) {
        const celula = planilha[`${colunaExcel(coluna)}${indice + 2}`];
        if (celula?.t === 'd') celula.z = 'dd/mm/yyyy';
      }
    });

    XLSX.utils.book_append_sheet(workbook, planilha, aba.nome);
  }

  XLSX.writeFile(workbook, arquivo);
}

// ---------------------------------------------------------------------------
// 1. Aba Lançamentos (FRM.SGP-0009)
// ---------------------------------------------------------------------------

export function criarAbasLancamentosTransportesExcel(transportes: PortRegistroTransporte[]): AbaExcelTransporte[] {
  const linhas: unknown[][] = [
    [
      'Data',
      'Turno',
      'Hora Chegada',
      'Hora Saída',
      'Status',
      'Veículo',
      'Placa',
      'Empresa',
      'Rota',
      'Motorista',
      'Tipo Doc.',
      'Documento',
      'Ocupação / Motivo',
      'Vigilante',
      'Protocolo',
      'Observações',
    ],
    ...transportes.map((t) => [
      dataCelula(t.data),
      TURNO_ROTULO[t.turno] ?? t.turno,
      (t.hora_chegada || '').slice(0, 5),
      t.hora_saida ? t.hora_saida.slice(0, 5) : '',
      t.status === 'NO_PATIO' ? 'No Pátio' : 'Finalizado',
      t.veiculo || '',
      t.placa || '',
      padronizarEmpresaTransporte(t.empresa),
      t.rota || '',
      t.motorista || '',
      t.motorista_documento ? (t.motorista_doc_tipo || '') : '',
      t.motorista_documento || '',
      t.ocupacao || '',
      t.vigilante || '',
      t.numero_protocolo || '',
      t.observacoes || '',
    ]),
  ];

  return [
    {
      nome: 'Lançamentos',
      linhas,
      larguras: [12, 10, 14, 12, 12, 14, 12, 22, 12, 28, 10, 18, 28, 24, 22, 32],
      datas: [0],
    },
  ];
}

export async function exportarLancamentosTransportesExcel(
  dataISO: string,
  turno: string,
  transportes: PortRegistroTransporte[],
): Promise<void> {
  const abas = criarAbasLancamentosTransportesExcel(transportes);
  await baixarWorkbookTransportes(abas, `portaria-transportes-${dataISO}-${turno}.xlsx`);
}

// ---------------------------------------------------------------------------
// 2. Aba Relatório de chegadas
// ---------------------------------------------------------------------------

export function criarAbasRelatorioChegadasExcel(input: RelatorioChegadasExcelInput): AbaExcelTransporte[] {
  const { de, ate, filtros, chegadas, resumo, porJanela, ausencias, semana } = input;

  const maiorAtrasoTexto = resumo.maiorAtraso
    ? `+${resumo.maiorAtraso.atrasoMin} min`
    : '—';
  const maiorAtrasoDetalhe = resumo.maiorAtraso
    ? `${resumo.maiorAtraso.rota} · ${formatarDataBR(resumo.maiorAtraso.dia)} · ${resumo.maiorAtraso.hora} (${padronizarEmpresaTransporte(resumo.maiorAtraso.registro.empresa)})`
    : '';

  const linhasResumo: unknown[][] = [
    ['Indicador', 'Valor', 'Detalhes'],
    ['Período', `${formatarDataBR(de)} a ${formatarDataBR(ate)}`, `${resumo.dias} dia(s) com chegadas`],
    ['Filtro — Rota', filtros.rota || 'Todas', ''],
    ['Filtro — Empresa', filtros.empresa ? padronizarEmpresaTransporte(filtros.empresa) : 'Todas', ''],
    ['Filtro — Ocupação', OCUPACAO_FILTRO_ROTULO[filtros.ocupacao], ''],
    ['Total de chegadas', resumo.total, `${resumo.avaliadas} medidas · ${resumo.total - resumo.avaliadas} sem referência`],
    ['No horário', resumo.noHorario, ''],
    ['Pontualidade', formatarPercentual(resumo.pontualidade), 'Sobre chegadas avaliadas'],
    ['Atrasos', resumo.atrasos, resumo.atrasoMedio != null ? `Média de ${resumo.atrasoMedio} min` : 'Nenhum'],
    ['Maior atraso', maiorAtrasoTexto, maiorAtrasoDetalhe],
    ['Sem rota', resumo.semRota, ''],
    ['Fora das levas', resumo.foraJanela, ''],
  ];

  const linhasPorLeva: unknown[][] = [
    ['Leva', 'Início', 'Fim', 'Referência', 'Tolerância (min)', 'Chegadas', 'Avaliadas', 'Atrasos', 'Pontualidade', 'Mediana', 'P90'],
    ...porJanela.map((p) => [
      p.janela.nome,
      p.janela.inicio,
      p.janela.fim,
      p.janela.limite ? `Limite ${p.janela.limite}` : 'Habitual da rota',
      p.janela.tolerancia_min,
      p.chegadas,
      p.avaliadas,
      p.atrasos,
      formatarPercentual(p.pontualidade),
      p.mediana ?? '',
      p.p90 ?? '',
    ]),
  ];

  const linhasChegadas: unknown[][] = [
    [
      'Data Lançamento',
      'Dia Operacional',
      'Leva',
      'Hora Chegada',
      'Hora Saída',
      'Referência',
      'Origem Ref.',
      'Atraso (min)',
      'Situação',
      'Rota',
      'Empresa',
      'Veículo',
      'Placa',
      'Motorista',
      'Documento',
      'Ocupação',
      'Turno',
      'Vigilante',
      'Protocolo',
    ],
    ...chegadas.map((c) => [
      dataCelula(c.registro.data),
      dataCelula(c.dia),
      c.janela?.nome ?? 'Fora das levas',
      c.hora,
      c.registro.hora_saida ? c.registro.hora_saida.slice(0, 5) : '',
      c.referencia ?? '',
      c.origemReferencia === 'limite' ? 'Limite' : c.origemReferencia === 'habitual' ? 'Habitual' : '',
      c.referencia != null ? c.atrasoMin : '',
      SITUACAO_ROTULO[c.situacao],
      c.rota === SEM_ROTA ? '' : c.rota,
      padronizarEmpresaTransporte(c.registro.empresa),
      c.registro.veiculo || '',
      c.registro.placa || '',
      c.registro.motorista || '',
      formatarDocumento(c.registro),
      c.registro.ocupacao || '',
      TURNO_ROTULO[c.registro.turno] ?? c.registro.turno,
      c.registro.vigilante || '',
      c.registro.numero_protocolo || '',
    ]),
  ];

  const atrasos = chegadas.filter((c) => c.situacao === 'atraso');
  const linhasAtrasos: unknown[][] = [
    ['Dia Operacional', 'Leva', 'Rota', 'Empresa', 'Veículo', 'Placa', 'Motorista', 'Hora Chegada', 'Referência', 'Origem Ref.', 'Atraso (min)'],
    ...atrasos.map((c) => [
      dataCelula(c.dia),
      c.janela?.nome ?? '',
      c.rota,
      padronizarEmpresaTransporte(c.registro.empresa),
      c.registro.veiculo || '',
      c.registro.placa || '',
      c.registro.motorista || '',
      c.hora,
      c.referencia ?? '',
      c.origemReferencia === 'limite' ? 'Limite' : 'Habitual',
      c.atrasoMin,
    ]),
  ];

  const dimensoes: Array<[string, (c: ChegadaAvaliada) => string | null]> = [
    ['Rota', (c) => c.rota],
    ['Empresa', (c) => padronizarEmpresaTransporte(c.registro.empresa)],
    ['Motorista', (c) => c.registro.motorista],
    ['Placa', (c) => c.registro.placa],
  ];

  const linhasRecorrencias: unknown[][] = [
    ['Agrupamento', 'Item', 'Chegadas', 'Avaliadas', 'Atrasos', 'Pontualidade', 'Atraso Médio (min)', 'Recorrente', 'Dias com Atraso'],
    ...dimensoes.flatMap(([nomeDim, extrator]) =>
      rankingDeAtrasos(chegadas, extrator)
        .filter((l) => l.atrasos > 0)
        .map((l) => [
          nomeDim,
          l.chave === SEM_ROTA ? 'Sem rota' : l.rotulo,
          l.chegadas,
          l.avaliadas,
          l.atrasos,
          formatarPercentual(l.pontualidade),
          l.atrasoMedio ?? '',
          l.recorrente ? 'Sim' : 'Não',
          l.diasComAtraso.map(formatarDataBR).join(', '),
        ]),
    ),
  ];

  const linhasFaltas: unknown[][] = [
    ['Leva', 'Rota', 'Regularidade', 'Qtd. Faltas', 'Dias sem Registro'],
    ...ausencias.map((a) => [
      a.janela.nome,
      a.rota,
      formatarPercentual(a.regularidade),
      a.dias.length,
      a.dias.map(formatarDataBR).join(', '),
    ]),
  ];

  const linhasSemana: unknown[][] = [
    ['Dia da Semana', 'Avaliadas', 'Atrasos', 'Pontualidade'],
    ...semana.map((s) => [
      s.rotulo,
      s.avaliadas,
      s.atrasos,
      s.avaliadas > 0 ? formatarPercentual((s.avaliadas - s.atrasos) / s.avaliadas) : '—',
    ]),
  ];

  return [
    { nome: 'Resumo', linhas: linhasResumo, larguras: [24, 26, 48] },
    { nome: 'Por Leva', linhas: linhasPorLeva, larguras: [22, 10, 10, 20, 16, 12, 12, 10, 14, 10, 10] },
    {
      nome: 'Chegadas',
      linhas: linhasChegadas,
      larguras: [15, 15, 20, 13, 12, 12, 12, 13, 15, 12, 22, 14, 12, 26, 20, 24, 10, 22, 22],
      datas: [0, 1],
    },
    {
      nome: 'Atrasos',
      linhas: linhasAtrasos,
      larguras: [15, 20, 12, 22, 14, 12, 26, 13, 12, 12, 13],
      datas: [0],
    },
    { nome: 'Recorrências', linhas: linhasRecorrencias, larguras: [14, 28, 11, 11, 10, 14, 18, 12, 42] },
    { nome: 'Faltas de Rotas', linhas: linhasFaltas, larguras: [22, 14, 14, 12, 42] },
    { nome: 'Dia da Semana', linhas: linhasSemana, larguras: [16, 12, 10, 14] },
  ];
}

export async function exportarRelatorioChegadasExcel(input: RelatorioChegadasExcelInput): Promise<void> {
  const abas = criarAbasRelatorioChegadasExcel(input);
  await baixarWorkbookTransportes(abas, `relatorio-chegadas-transportes-${input.de}_a_${input.ate}.xlsx`);
}
