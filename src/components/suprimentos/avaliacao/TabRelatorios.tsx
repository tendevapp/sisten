/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aba "Relatórios & FRM.SUP-0013":
 *  - Modelo oficial FRM.SUP-0013 (Lista de Avaliação Desempenho Fornecedores)
 *    com quadro resumo (Positivo / Regular / Negativo / Total) e exportação em
 *    Excel (.xlsx estilizado no modelo) e PDF (paisagem).
 *  - Relatório das Respostas: consolidado por questão (FRM.SUP-0005 e
 *    FRM.SUP-0003) + detalhamento questão a questão por fornecedor, também com
 *    exportação em Excel (multi-abas) e PDF.
 */

import React, { useMemo, useState } from 'react';
import {
  ChevronDown, ChevronRight, ClipboardList, FileDown, FileSpreadsheet, FileText, Search,
} from 'lucide-react';
import {
  TableBody, TableCardRow, TableCards, TableDesktop, TableHeadRow, TableShell, Td, Th, Tr,
} from '../../ui/DataTable';
import {
  META_FRM, faixaDaNota, type TipoAvaliacaoFrm,
} from '../../../lib/avaliacaoFornecedores';
import type { AvaliacaoFrm, FornecedorOpcao } from '../../../lib/avaliacaoFornecedoresApi';
import {
  montarRelatorioFrm0013, montarRelatorioRespostas,
  type FiltroClassificacaoRelatorio, type FiltroTipoRelatorio,
  type RelatorioFrm0013, type RelatorioRespostas,
} from '../../../lib/avaliacaoFornecedoresRelatorio';
import {
  exportarExcelFrm0013, exportarExcelRelatorioRespostas,
} from '../../../lib/exportAvaliacaoFornecedoresExcel';
import { formatarDataBR } from '../../../lib/fichaEpi';
import { BarraPct, Chip, Etiqueta, inputCls } from './ui';

type ModoRelatorio = 'frm0013' | 'respostas';

const pct = (n: number | null | undefined) =>
  n == null ? '—' : `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export default function TabRelatorios({
  avaliacoes,
  carregando,
  onPdfFrm0013,
  onPdfRespostas,
  onPdfAvaliacao,
  onFornecedor,
}: {
  avaliacoes: AvaliacaoFrm[];
  carregando: boolean;
  onPdfFrm0013: (rel: RelatorioFrm0013) => void;
  onPdfRespostas: (rel: RelatorioRespostas, subtitulo: string) => void;
  onPdfAvaliacao: (a: AvaliacaoFrm) => void;
  onFornecedor: (f: FornecedorOpcao) => void;
}) {
  const [modo, setModo] = useState<ModoRelatorio>('frm0013');
  const [tipo, setTipo] = useState<FiltroTipoRelatorio>('TODOS');
  const [classificacao, setClassificacao] = useState<FiltroClassificacaoRelatorio>('TODAS');
  const [inicio, setInicio] = useState('');
  const [fim, setFim] = useState('');
  const [busca, setBusca] = useState('');
  const [apenasUltima, setApenasUltima] = useState(true);
  const [unidade, setUnidade] = useState('1130');
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});

  const rel0013 = useMemo(
    () => montarRelatorioFrm0013(avaliacoes, {
      tipo, classificacao, inicio: inicio || undefined, fim: fim || undefined, busca,
      apenasUltimaPorFornecedor: apenasUltima, unidade: unidade.trim() || '1130',
    }),
    [avaliacoes, tipo, classificacao, inicio, fim, busca, apenasUltima, unidade],
  );

  const relRespostas = useMemo(
    () => montarRelatorioRespostas(avaliacoes, {
      tipo, classificacao, inicio: inicio || undefined, fim: fim || undefined, busca,
      apenasUltimaPorFornecedor: false,
    }),
    [avaliacoes, tipo, classificacao, inicio, fim, busca],
  );

  const subtituloFiltro = useMemo(() => {
    const partes = [
      tipo === 'TODOS' ? 'Materiais + Serviços' : META_FRM[tipo].rotuloCurto,
      classificacao === 'TODAS' ? '' : classificacao,
      inicio || fim ? `${inicio ? formatarDataBR(inicio) : '…'} a ${fim ? formatarDataBR(fim) : '…'}` : '',
    ].filter(Boolean);
    return partes.join(' · ');
  }, [tipo, classificacao, inicio, fim]);

  const alternarCard = (id: string) => setAbertos(a => ({ ...a, [id]: !a[id] }));

  return (
    <div className="space-y-5">
      {/* Seletor de relatório + botões de exportação */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border p-1" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
          <button
            type="button"
            onClick={() => setModo('frm0013')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
            style={modo === 'frm0013'
              ? { background: 'var(--surface-card)', color: 'var(--brand)', boxShadow: '0 1px 2px 0 rgb(0 0 0 / 0.06)' }
              : { color: 'var(--ink-muted)' }}
          >
            <FileText className="h-4 w-4" /> Modelo FRM.SUP-0013
          </button>
          <button
            type="button"
            onClick={() => setModo('respostas')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
            style={modo === 'respostas'
              ? { background: 'var(--surface-card)', color: 'var(--brand)', boxShadow: '0 1px 2px 0 rgb(0 0 0 / 0.06)' }
              : { color: 'var(--ink-muted)' }}
          >
            <ClipboardList className="h-4 w-4" /> Relatório das Respostas
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {modo === 'frm0013' ? (
            <>
              <button
                type="button"
                onClick={() => exportarExcelFrm0013(rel0013)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold"
                style={{ borderColor: '#16a34a', color: '#15803d', background: 'color-mix(in srgb, #16a34a 8%, var(--surface-card))' }}
              >
                <FileSpreadsheet className="h-4 w-4" /> Exportar Excel (FRM.SUP-0013)
              </button>
              <button
                type="button"
                onClick={() => onPdfFrm0013(rel0013)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white"
                style={{ background: 'var(--brand)' }}
              >
                <FileDown className="h-4 w-4" /> Exportar PDF (FRM.SUP-0013)
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => exportarExcelRelatorioRespostas(relRespostas)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold"
                style={{ borderColor: '#16a34a', color: '#15803d', background: 'color-mix(in srgb, #16a34a 8%, var(--surface-card))' }}
              >
                <FileSpreadsheet className="h-4 w-4" /> Exportar Excel (Respostas)
              </button>
              <button
                type="button"
                onClick={() => onPdfRespostas(relRespostas, subtituloFiltro)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white"
                style={{ background: 'var(--brand)' }}
              >
                <FileDown className="h-4 w-4" /> Exportar PDF (Respostas)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Barra de filtros */}
      <div className="rounded-2xl border p-3.5 space-y-3" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'TODOS' as const, rotulo: 'Todos' },
              { id: 'MATERIAIS' as const, rotulo: 'Materiais (0005)' },
              { id: 'SERVICOS' as const, rotulo: 'Serviços / Contratos (0003)' },
            ]).map(opt => (
              <Chip key={opt.id} compacto ativo={tipo === opt.id} onClick={() => setTipo(opt.id)}>{opt.rotulo}</Chip>
            ))}
          </div>
          <span className="h-4 w-px hidden sm:inline-block" style={{ background: 'var(--hairline)' }} />
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'TODAS' as const, rotulo: 'Todos resultados', cor: 'var(--brand)' },
              { id: 'POSITIVA' as const, rotulo: 'Positivo', cor: '#16a34a' },
              { id: 'REGULAR' as const, rotulo: 'Regular', cor: '#d97706' },
              { id: 'NEGATIVA' as const, rotulo: 'Negativo', cor: '#dc2626' },
            ]).map(opt => (
              <Chip key={opt.id} compacto cor={opt.cor} ativo={classificacao === opt.id} onClick={() => setClassificacao(opt.id)}>{opt.rotulo}</Chip>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
          <label className="relative lg:col-span-2">
            <span className="block text-[10px] font-bold uppercase mb-1" style={{ color: 'var(--ink-muted)' }}>Buscar</span>
            <span className="relative block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Fornecedor, código SAP, código AVF…" className={`${inputCls} pl-9`} />
            </span>
          </label>
          <label>
            <span className="block text-[10px] font-bold uppercase mb-1" style={{ color: 'var(--ink-muted)' }}>Data inicial</span>
            <input type="date" value={inicio} onChange={e => setInicio(e.target.value)} className={inputCls} />
          </label>
          <label>
            <span className="block text-[10px] font-bold uppercase mb-1" style={{ color: 'var(--ink-muted)' }}>Data final</span>
            <input type="date" value={fim} onChange={e => setFim(e.target.value)} className={inputCls} />
          </label>
          {modo === 'frm0013' ? (
            <label>
              <span className="block text-[10px] font-bold uppercase mb-1" style={{ color: 'var(--ink-muted)' }}>Unidade (FRM.SUP-0013)</span>
              <input value={unidade} onChange={e => setUnidade(e.target.value)} className={inputCls} />
            </label>
          ) : (
            <div className="text-xs pb-2" style={{ color: 'var(--ink-muted)' }}>
              <b style={{ color: 'var(--ink-primary)' }}>{relRespostas.linhas.length}</b> avaliação(ões) · Média <b style={{ color: 'var(--ink-primary)' }}>{pct(relRespostas.mediaNotaGeral)}</b>
            </div>
          )}
        </div>

        {modo === 'frm0013' && (
          <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer" style={{ color: 'var(--ink-secondary)' }}>
            <input
              type="checkbox"
              checked={apenasUltima}
              onChange={e => setApenasUltima(e.target.checked)}
              className="rounded"
            />
            Considerar apenas a avaliação mais recente de cada fornecedor por classe (padrão da lista FRM.SUP-0013)
          </label>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODO 1: MODELO FRM.SUP-0013                                       */}
      {/* ================================================================= */}
      {modo === 'frm0013' && (
        <div className="space-y-4">
          {/* Cabeçalho e quadro resumo fiel ao FRM.SUP-0013 */}
          <section className="rounded-2xl border overflow-hidden" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold uppercase tracking-wide" style={{ color: 'var(--ink-primary)' }}>
                    Lista de Avaliação — Desempenho de Fornecedores
                  </h3>
                  <Etiqueta cor="var(--brand)">{rel0013.formCode} · {rel0013.revisao}</Etiqueta>
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {rel0013.procedimento} · Última atualização: {rel0013.ultimaAtualizacao ? formatarDataBR(rel0013.ultimaAtualizacao) : '—'} · Unidade: {rel0013.unidade}
                </p>
              </div>
              <div className="text-right text-[11px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                Data rev.: {rel0013.dataRevisao}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4">
              {([
                { rotulo: 'Positivo', item: rel0013.resumo.positivo, cor: '#16a34a' },
                { rotulo: 'Regular', item: rel0013.resumo.regular, cor: '#d97706' },
                { rotulo: 'Negativo', item: rel0013.resumo.negativo, cor: '#dc2626' },
                { rotulo: 'Total', item: rel0013.resumo.total, cor: 'var(--brand)' },
              ]).map(b => (
                <div key={b.rotulo} className="rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
                  <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: b.cor }}>{b.rotulo}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-black tabular-nums" style={{ color: 'var(--ink-primary)' }}>{b.item.qtd}</span>
                    <span className="text-xs font-bold tabular-nums" style={{ color: b.cor }}>{pct(b.item.pct)}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {rel0013.linhas.length === 0 ? (
            <div className="rounded-xl border py-12 text-center text-sm" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
              {carregando ? 'Carregando…' : 'Nenhuma avaliação encontrada para montar o FRM.SUP-0013 com esses filtros.'}
            </div>
          ) : (
            <>
              <TableCards>
                {rel0013.linhas.map(l => {
                  const f = faixaDaNota(l.notaFinal);
                  return (
                    <TableCardRow key={l.id} accent={f.cor}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold" style={{ color: 'var(--ink-muted)' }}>SAP {l.sapFornecedor}</span>
                        <Etiqueta cor={META_FRM[l.tipo].cor}>{l.classe}</Etiqueta>
                      </div>
                      <div className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>{l.fornecedor}</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Etiqueta cor={f.cor}>{l.resultado} ({pct(l.notaFinal)})</Etiqueta>
                        <span className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>{l.acaoPlanejada}</span>
                      </div>
                      {l.justificativa && <p className="text-xs" style={{ color: 'var(--ink-muted)' }}><b>Justificativa:</b> {l.justificativa}</p>}
                      {l.planoAcao && <p className="text-xs whitespace-pre-line" style={{ color: 'var(--ink-muted)' }}><b>Plano de Ação:</b> {l.planoAcao}</p>}
                    </TableCardRow>
                  );
                })}
              </TableCards>
              <TableDesktop>
                <TableShell maxHeight="62vh">
                  <table className="w-full text-xs">
                    <TableHeadRow>
                      <Th label="Sap.Fornecedor" />
                      <Th label="Fornecedor" />
                      <Th label="Classe" />
                      <Th label="Resultado" />
                      <Th label="Ação Planejada" />
                      <Th label="Justificativa" />
                      <Th label="Plano de Ação" />
                    </TableHeadRow>
                    <TableBody>
                      {rel0013.linhas.map(l => {
                        const f = faixaDaNota(l.notaFinal);
                        return (
                          <Tr key={l.id} accent={f.cor}>
                            <Td mono>{l.sapFornecedor}</Td>
                            <Td>
                              <button
                                type="button"
                                className="font-semibold hover:underline text-left"
                                style={{ color: 'var(--ink-primary)' }}
                                onClick={() => onFornecedor({ fornecedor_codigo: l.sapFornecedor === '-' ? null : l.sapFornecedor, fornecedor_nome: l.fornecedor, cnpj: null })}
                              >
                                {l.fornecedor}
                              </button>
                              <div className="text-[10px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                                {l.codigoAvaliacao} · {formatarDataBR(l.dataAvaliacao)}
                              </div>
                            </Td>
                            <Td><Etiqueta cor={META_FRM[l.tipo].cor}>{l.classe}</Etiqueta></Td>
                            <Td>
                              <Etiqueta cor={f.cor}>{l.resultado} · {pct(l.notaFinal)}</Etiqueta>
                            </Td>
                            <Td>{l.acaoPlanejada}</Td>
                            <Td className="max-w-[240px] whitespace-pre-wrap">{l.justificativa || <span style={{ color: 'var(--ink-muted)' }}>—</span>}</Td>
                            <Td className="max-w-[260px] whitespace-pre-wrap">{l.planoAcao || <span style={{ color: 'var(--ink-muted)' }}>—</span>}</Td>
                          </Tr>
                        );
                      })}
                    </TableBody>
                  </table>
                </TableShell>
              </TableDesktop>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODO 2: RELATÓRIO DAS RESPOSTAS                                   */}
      {/* ================================================================= */}
      {modo === 'respostas' && (
        <div className="space-y-6">
          {/* Consolidado por questão */}
          {(['MATERIAIS', 'SERVICOS'] as TipoAvaliacaoFrm[]).map(t => {
            if (tipo !== 'TODOS' && tipo !== t) return null;
            const qtdTipo = relRespostas.linhas.filter(l => l.avaliacao.tipo === t).length;
            if (qtdTipo === 0) return null;
            const meta = META_FRM[t];
            const qs = relRespostas.resumoPorTipo[t];
            return (
              <section key={t} className="rounded-2xl border overflow-hidden" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>
                      Consolidado das respostas — {meta.rotuloCurto}
                    </h3>
                    <Etiqueta cor={meta.cor}>{meta.codigoForm}</Etiqueta>
                  </div>
                  <span className="text-xs font-bold" style={{ color: 'var(--ink-muted)' }}>{qtdTipo} avaliação(ões)</span>
                </header>
                <div className="divide-y" style={{ borderColor: 'var(--hairline)' }}>
                  {qs.map(q => {
                    const taxa = q.taxaAtendimento ?? 0;
                    const corTaxa = taxa >= 0.8 ? '#16a34a' : taxa >= 0.6 ? '#d97706' : '#dc2626';
                    return (
                      <div key={q.questaoId} className="px-4 py-3 grid grid-cols-1 lg:grid-cols-[1fr_220px] gap-3 items-center">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                            <span className="font-mono font-extrabold mr-1.5" style={{ color: meta.cor }}>{q.questaoId}</span>
                            {q.texto}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {q.contagemOpcoes.map(o => (
                              <span key={o.valor} className="rounded-md border px-2 py-0.5 text-[11px]" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)', color: 'var(--ink-secondary)' }}>
                                {o.rotulo}: <b style={{ color: 'var(--ink-primary)' }}>{o.qtd}</b>
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span style={{ color: 'var(--ink-muted)' }}>Atendimento ({q.respondidas} resp.)</span>
                            <b className="tabular-nums" style={{ color: corTaxa }}>{pct(q.taxaAtendimento)}</b>
                          </div>
                          <BarraPct valor={q.taxaAtendimento} cor={corTaxa} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {/* Detalhamento individual por avaliação */}
          <section className="space-y-2.5">
            <h3 className="text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>
              Respostas detalhadas por avaliação <span style={{ color: 'var(--ink-muted)' }}>({relRespostas.linhas.length})</span>
            </h3>
            {relRespostas.linhas.length === 0 ? (
              <div className="rounded-xl border py-12 text-center text-sm" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
                {carregando ? 'Carregando…' : 'Nenhuma avaliação encontrada para os filtros selecionados.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {relRespostas.linhas.map(item => {
                  const a = item.avaliacao;
                  const f = faixaDaNota(a.nota_final);
                  const meta = META_FRM[a.tipo];
                  const expandido = !!abertos[a.id];
                  return (
                    <div key={a.id} className="rounded-2xl border overflow-hidden" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <button type="button" onClick={() => alternarCard(a.id)} className="flex items-center gap-2.5 text-left min-w-0 flex-1">
                          {expandido
                            ? <ChevronDown className="h-4 w-4 shrink-0" style={{ color: 'var(--ink-muted)' }} />
                            : <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--ink-muted)' }} />}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold" style={{ color: meta.cor }}>{a.codigo || '—'}</span>
                              <Etiqueta cor={meta.cor}>{meta.codigoForm}</Etiqueta>
                              <span className="text-sm font-bold truncate" style={{ color: 'var(--ink-primary)' }}>{a.fornecedor_nome}</span>
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                              {formatarDataBR(a.data_avaliacao)} · SAP {a.fornecedor_codigo || '—'} · Resp.: {a.resp_avaliacao || a.criado_por_nome || '—'} · {item.acaoPlanejada}
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-black tabular-nums" style={{ color: f.cor }}>{pct(a.nota_final)}</span>
                          <Etiqueta cor={f.cor}>{item.resultado}</Etiqueta>
                          <button
                            type="button"
                            onClick={() => onPdfAvaliacao(a)}
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold"
                            style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
                          >
                            <FileDown className="h-3.5 w-3.5" /> PDF
                          </button>
                        </div>
                      </div>

                      {expandido && (
                        <div className="border-t px-4 py-3 space-y-3" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
                          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b text-left" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
                                  <th className="px-3 py-2 font-bold">Q.</th>
                                  <th className="px-3 py-2 font-bold">Critério</th>
                                  <th className="px-3 py-2 font-bold">Pergunta</th>
                                  <th className="px-3 py-2 font-bold">Resposta</th>
                                  <th className="px-3 py-2 font-bold text-right">Nota</th>
                                  <th className="px-3 py-2 font-bold">Justificativa</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y" style={{ borderColor: 'var(--hairline)' }}>
                                {item.respostas.map(r => {
                                  const corResp = r.nota == null ? 'var(--ink-muted)' : r.nota >= 1 ? '#16a34a' : r.nota > 0 ? '#d97706' : '#dc2626';
                                  return (
                                    <tr key={r.questaoId}>
                                      <td className="px-3 py-2 font-mono font-bold" style={{ color: 'var(--ink-muted)' }}>{r.questaoId}</td>
                                      <td className="px-3 py-2 whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>{r.criterioRotulo}</td>
                                      <td className="px-3 py-2" style={{ color: 'var(--ink-primary)' }}>{r.texto}</td>
                                      <td className="px-3 py-2 whitespace-nowrap font-bold" style={{ color: corResp }}>{r.rotuloOpcao}</td>
                                      <td className="px-3 py-2 text-right font-mono font-bold" style={{ color: corResp }}>{pct(r.nota)}</td>
                                      <td className="px-3 py-2" style={{ color: 'var(--ink-secondary)' }}>{r.justificativa || '—'}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          {a.justificativa_final?.trim() && (
                            <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                              <b style={{ color: 'var(--ink-primary)' }}>Justificativa final:</b> {a.justificativa_final}
                            </p>
                          )}
                          {item.planoResumo && (
                            <p className="text-xs whitespace-pre-line" style={{ color: 'var(--ink-secondary)' }}>
                              <b style={{ color: '#b45309' }}>Plano de desenvolvimento:</b>{'\n'}{item.planoResumo}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
