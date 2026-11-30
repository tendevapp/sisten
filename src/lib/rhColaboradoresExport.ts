/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * RH › Colaboradores — exportação com escolha de campos, em Excel ou PDF.
 *
 * A janela de exportação marca os campos (com "Todos"); a mesma lista de
 * `CAMPOS_COLABORADOR` define cabeçalho, ordem, largura e valor nos dois
 * formatos. O PDF vira paisagem quando há colunas demais para o retrato.
 *
 * CLT e PJ saem separados: uma aba para cada no Excel e um bloco para cada no
 * PDF. O PJ é identificado pelo CPF no lugar da matrícula — por isso a coluna é
 * "Matrícula / CPF" e se ajusta ao texto em vez de cortar com "...".
 */

import type { RhPessoa } from '../types';
import { dataHojeLocal } from './dataLocal';
import { baixarWorkbookExcel } from './rhExportExcel';
import { createDoc, docToPdfGerado, PdfTextWriter, type PdfGerado } from './pdfExport/core';
import { desenharTabela } from './pdfExport/tabelaPdf';

export type CampoColaborador =
  | 'registro' | 'nome' | 'chave_nome' | 'tipo_vinculo' | 'macroarea' | 'area' | 'subsetor' | 'cargo'
  | 'lideranca' | 'turno' | 'situacao' | 'ativo' | 'updated_at' | 'atualizado_por';

interface DefCampo {
  id: CampoColaborador;
  rotulo: string;
  /** Largura no Excel (caracteres). */
  larguraExcel: number;
  /** Largura relativa no PDF (pt antes de ajustar à página). */
  larguraPdf: number;
  data?: boolean;
  /** PDF: coluna do tamanho do texto (não encolhe nem corta). */
  ajustar?: boolean;
  valor: (p: RhPessoa) => string;
}

const diaISO = (iso?: string | null) => {
  const d = String(iso ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
};
/** DD/MM/AAAA fatiando a string (sem `new Date`, que volta um dia em UTC-3). */
const dataBR = (iso?: string | null) => {
  const d = diaISO(iso);
  return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
};

export type Vinculo = 'CLT' | 'PJ';
export const VINCULOS: readonly Vinculo[] = ['CLT', 'PJ'];
/** Sem vínculo gravado conta como CLT (a carga da planilha não traz a coluna). */
export const vinculoDe = (p: Pick<RhPessoa, 'tipo_vinculo'>): Vinculo => (p.tipo_vinculo === 'PJ' ? 'PJ' : 'CLT');

/** CLT primeiro, depois PJ; só os grupos com gente, mantendo a ordem da lista. */
export function separarPorVinculo<T extends Pick<RhPessoa, 'tipo_vinculo'>>(pessoas: T[]): [Vinculo, T[]][] {
  return VINCULOS
    .map(v => [v, pessoas.filter(p => vinculoDe(p) === v)] as [Vinculo, T[]])
    .filter(([, lista]) => lista.length > 0);
}

export const CAMPOS_COLABORADOR: readonly DefCampo[] = [
  { id: 'registro', rotulo: 'Matrícula / CPF', larguraExcel: 16, larguraPdf: 50, ajustar: true, valor: p => p.registro },
  { id: 'nome', rotulo: 'Colaborador', larguraExcel: 38, larguraPdf: 140, valor: p => p.nome },
  { id: 'chave_nome', rotulo: 'Chave do nome', larguraExcel: 20, larguraPdf: 70, valor: p => p.chave_nome ?? '' },
  { id: 'tipo_vinculo', rotulo: 'Vínculo', larguraExcel: 9, larguraPdf: 36, ajustar: true, valor: p => vinculoDe(p) },
  { id: 'macroarea', rotulo: 'Macroárea', larguraExcel: 20, larguraPdf: 70, valor: p => p.macroarea ?? '' },
  { id: 'area', rotulo: 'Área', larguraExcel: 24, larguraPdf: 80, valor: p => p.area ?? '' },
  { id: 'subsetor', rotulo: 'Subsetor', larguraExcel: 24, larguraPdf: 80, valor: p => p.subsetor ?? '' },
  { id: 'cargo', rotulo: 'Cargo', larguraExcel: 30, larguraPdf: 95, valor: p => p.cargo ?? '' },
  { id: 'lideranca', rotulo: 'Liderança', larguraExcel: 30, larguraPdf: 95, valor: p => p.lideranca ?? '' },
  { id: 'turno', rotulo: 'Turno', larguraExcel: 22, larguraPdf: 70, valor: p => p.turno ?? '' },
  { id: 'situacao', rotulo: 'Situação', larguraExcel: 16, larguraPdf: 55, valor: p => p.situacao ?? '' },
  { id: 'ativo', rotulo: 'Ativo', larguraExcel: 8, larguraPdf: 30, ajustar: true, valor: p => (p.ativo ? 'Sim' : 'Não') },
  { id: 'updated_at', rotulo: 'Atualizado em', larguraExcel: 14, larguraPdf: 52, ajustar: true, data: true, valor: p => dataBR(p.updated_at) },
  { id: 'atualizado_por', rotulo: 'Atualizado por', larguraExcel: 26, larguraPdf: 85, valor: p => p.atualizado_por ?? '' },
];

export const TODOS_CAMPOS_COLABORADOR: CampoColaborador[] = CAMPOS_COLABORADOR.map(c => c.id);

/** Os campos escolhidos, na ordem da lista (não na ordem do clique). Vazio/inválido = todos. */
export function camposNaOrdem(escolhidos: readonly string[]): DefCampo[] {
  const set = new Set(escolhidos);
  const lista = CAMPOS_COLABORADOR.filter(c => set.has(c.id));
  return lista.length > 0 ? lista : [...CAMPOS_COLABORADOR];
}

export function linhasColaboradoresExcel(pessoas: RhPessoa[], campos: readonly string[] = TODOS_CAMPOS_COLABORADOR): unknown[][] {
  const defs = camposNaOrdem(campos);
  return [
    defs.map(c => c.rotulo),
    ...pessoas.map(p => defs.map(c => {
      if (!c.data) return c.valor(p);
      const d = diaISO(c.id === 'updated_at' ? p.updated_at : null);
      return d ? new Date(`${d}T12:00:00`) : '';
    })),
  ];
}

/** Uma aba por vínculo (CLT, PJ), só as que têm gente. */
export function exportarColaboradoresExcel(pessoas: RhPessoa[], campos: readonly string[] = TODOS_CAMPOS_COLABORADOR) {
  const defs = camposNaOrdem(campos);
  const larguras = defs.map(c => c.larguraExcel);
  const datas = defs.flatMap((c, i) => (c.data ? [i] : []));
  return baixarWorkbookExcel(
    separarPorVinculo(pessoas).map(([vinculo, lista]) => ({
      nome: vinculo,
      linhas: linhasColaboradoresExcel(lista, campos),
      larguras,
      datas,
    })),
    `RH_COLABORADORES_${dataHojeLocal()}.xlsx`,
  );
}

/** Retrato comporta ~515 pt de colunas; acima disso, paisagem. */
export function pdfEmPaisagem(campos: readonly string[]): boolean {
  return camposNaOrdem(campos).reduce((s, c) => s + c.larguraPdf, 0) > 520;
}

export async function gerarColaboradoresPdf(
  pessoas: RhPessoa[],
  campos: readonly string[],
  contexto: { filtros: string; geradoPor: string },
): Promise<PdfGerado> {
  const defs = camposNaOrdem(campos);
  const { doc, font, fontBold, logo } = await createDoc();
  const w = new PdfTextWriter(doc, font, fontBold, logo, pdfEmPaisagem(campos));
  w.drawDocumentHeader({
    title: 'Colaboradores — RH',
    formCode: 'RH',
    emissionDate: new Date().toLocaleDateString('pt-BR'),
  });
  const grupos = separarPorVinculo(pessoas);
  w.drawInfoGrid([
    {
      label: 'Colaboradores',
      value: `${pessoas.length} (${VINCULOS.map(v => `${v}: ${grupos.find(([g]) => g === v)?.[1].length ?? 0}`).join(' · ')})`,
    },
    { label: 'Filtros', value: contexto.filtros || 'Nenhum' },
    { label: 'Gerado por', value: contexto.geradoPor || '-' },
  ], 3);
  desenharTabela(
    w,
    defs.map(c => ({
      rotulo: c.rotulo, largura: c.larguraPdf, ajustar: c.ajustar,
      alinhar: c.id === 'ativo' || c.id === 'tipo_vinculo' ? 'center' as const : undefined,
    })),
    grupos.flatMap(([vinculo, lista]) => [
      { grupo: `${vinculo} — ${lista.length} colaborador(es)` },
      ...lista.map(p => ({ celulas: defs.map(c => c.valor(p)) })),
    ]),
  );
  w.finalizeDoc('RH');
  const nome = `RH_COLABORADORES_${dataHojeLocal()}.pdf`;
  return docToPdfGerado(doc, nome, 'Colaboradores — RH');
}
