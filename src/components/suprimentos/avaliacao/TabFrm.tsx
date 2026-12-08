/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aba "Avaliações (FRM.SUP-0005 / FRM.SUP-0003)": separa fornecedores de
 * Materiais (avaliados pelo FRM.SUP-0005) dos de Serviços e Contratos
 * (avaliados pelo FRM.SUP-0003), com fila de pendentes e histórico registrado.
 */

import React, { useMemo, useState } from 'react';
import { Briefcase, CalendarClock, ClipboardCheck, FileDown, Package, Pencil, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import type { Profile } from '../../../types';
import {
  TableBody, TableCardRow, TableCards, TableDesktop, TableHeadRow, TableShell, Td, Th, Tr,
} from '../../ui/DataTable';
import {
  DECISOES_FRM, META_FRM, atuaEmMateriais, atuaEmServicos, faixaDaNota, frmVencida, normalizarBusca,
  rotuloClassificacao, type LinhaPainel, type TipoAvaliacaoFrm,
} from '../../../lib/avaliacaoFornecedores';
import type { AvaliacaoFrm, ClasseFornecedorInfo, FornecedorOpcao, IndicacaoAvaliacao } from '../../../lib/avaliacaoFornecedoresApi';
import { formatBRLCompacto, formatInt } from '../../../lib/format';
import { formatarDataBR, hojeISO } from '../../../lib/fichaEpi';
import { podeEditarFormulario } from '../../../lib/permissoesFormularios';
import {
  BarraPct, Etiqueta, FiltroClasse, TagClasse, contarClasses, inputCls, passaFiltroClasse, type FiltroClasseValor,
} from './ui';

const pct = (n: number) => `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export default function TabFrm({
  user, avaliacoes, painel12, carregando, onNova, onEditar, onExcluir, onPdf, onFornecedor, indicacoes = [], onIndicar, classes = new Map(),
}: {
  user: Profile;
  avaliacoes: AvaliacaoFrm[];
  painel12: LinhaPainel[];
  carregando: boolean;
  onNova: (f?: FornecedorOpcao, tipo?: TipoAvaliacaoFrm) => void;
  onEditar: (a: AvaliacaoFrm) => void;
  onExcluir: (a: AvaliacaoFrm) => void;
  onPdf: (a: AvaliacaoFrm) => void;
  onFornecedor: (f: FornecedorOpcao) => void;
  /** Pedidos de avaliação em aberto (Indicar avaliador). */
  indicacoes?: IndicacaoAvaliacao[];
  onIndicar?: (f: FornecedorOpcao, tipo: TipoAvaliacaoFrm) => void;
  /** Tipo A/B/C por código SAP (últimos 12 meses). */
  classes?: Map<string, ClasseFornecedorInfo>;
}) {
  const hoje = hojeISO();
  const [segmento, setSegmento] = useState<TipoAvaliacaoFrm>('MATERIAIS');
  const [verTodos, setVerTodos] = useState(false);
  const [busca, setBusca] = useState('');
  const [filtroClasse, setFiltroClasse] = useState<FiltroClasseValor>('TODOS');

  const pendentesMateriais = useMemo(
    () => painel12
      .filter(l => atuaEmMateriais(l) && frmVencida(l.frm_mat_data ?? (l.frm_tipo === 'MATERIAIS' ? l.frm_data : null), hoje))
      .sort((a, b) => (b.valor_materiais ?? b.valor) - (a.valor_materiais ?? a.valor)),
    [painel12, hoje],
  );

  const pendentesServicos = useMemo(
    () => painel12
      .filter(l => atuaEmServicos(l) && frmVencida(l.frm_srv_data ?? (l.frm_tipo === 'SERVICOS' ? l.frm_data : null), hoje))
      .sort((a, b) => (b.valor_servicos ?? b.valor) - (a.valor_servicos ?? a.valor)),
    [painel12, hoje],
  );

  const avaliacoesMateriais = useMemo(() => avaliacoes.filter(a => a.tipo === 'MATERIAIS'), [avaliacoes]);
  const avaliacoesServicos = useMemo(() => avaliacoes.filter(a => a.tipo === 'SERVICOS'), [avaliacoes]);

  const pendentesSeg = segmento === 'SERVICOS' ? pendentesServicos : pendentesMateriais;
  const pendentes = useMemo(
    () => pendentesSeg.filter(l => passaFiltroClasse(l.fornecedor_codigo, filtroClasse, classes)),
    [pendentesSeg, filtroClasse, classes],
  );
  const meta = META_FRM[segmento];

  const lista = useMemo(() => {
    const base = (segmento === 'SERVICOS' ? avaliacoesServicos : avaliacoesMateriais)
      .filter(a => passaFiltroClasse(a.fornecedor_codigo, filtroClasse, classes));
    const t = normalizarBusca(busca);
    if (!t) return base;
    return base.filter(a => normalizarBusca(`${a.codigo} ${a.fornecedor_nome} ${a.fornecedor_codigo} ${a.resp_avaliacao}`).includes(t));
  }, [segmento, avaliacoesMateriais, avaliacoesServicos, busca, filtroClasse, classes]);

  const contagemClasses = useMemo(
    () => contarClasses(pendentesSeg.map(l => l.fornecedor_codigo), classes),
    [pendentesSeg, classes],
  );

  // Quem já foi indicado, por fornecedor + formulário
  const indicadosPor = useMemo(() => {
    const m = new Map<string, IndicacaoAvaliacao[]>();
    for (const i of indicacoes) {
      if (i.status !== 'pendente') continue;
      const k = `${i.tipo}|${i.fornecedor_codigo || i.fornecedor_nome}`;
      m.set(k, [...(m.get(k) || []), i]);
    }
    return m;
  }, [indicacoes]);

  const forn = (l: LinhaPainel): FornecedorOpcao => ({
    fornecedor_codigo: l.fornecedor_codigo,
    fornecedor_nome: l.fornecedor_nome,
    cnpj: l.cnpj,
    segmento: l.segmento,
  });

  return (
    <div className="space-y-6">
      {/* Seletor Materiais (FRM.SUP-0005) × Serviços e Contratos (FRM.SUP-0003) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {([
          {
            id: 'MATERIAIS' as const,
            icon: Package,
            titulo: 'Materiais',
            sub: 'FRM.SUP-0005 · POs de materiais (sem contrato / ZP06)',
            pend: pendentesMateriais.length,
            reg: avaliacoesMateriais.length,
          },
          {
            id: 'SERVICOS' as const,
            icon: Briefcase,
            titulo: 'Serviços e Contratos',
            sub: 'FRM.SUP-0003 · Serviços (ZP06) e contratos vigentes (ME3N)',
            pend: pendentesServicos.length,
            reg: avaliacoesServicos.length,
          },
        ]).map(opt => {
          const ativo = segmento === opt.id;
          const m = META_FRM[opt.id];
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => { setSegmento(opt.id); setVerTodos(false); }}
              className="rounded-2xl border-2 p-4 text-left transition-all"
              style={ativo
                ? { borderColor: m.cor, background: `color-mix(in srgb, ${m.cor} 7%, var(--surface-card))` }
                : { borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `color-mix(in srgb, ${m.cor} 14%, transparent)`, color: m.cor }}>
                    <opt.icon className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>{opt.titulo}</span>
                      <span className="font-mono text-[11px] font-bold" style={{ color: m.cor }}>{m.codigoForm}</span>
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>{opt.sub}</p>
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full px-2.5 py-0.5 font-bold" style={{ color: opt.pend ? '#b45309' : '#16a34a', background: opt.pend ? 'color-mix(in srgb, #d97706 14%, transparent)' : 'color-mix(in srgb, #16a34a 12%, transparent)' }}>
                  {opt.pend} pendente(s)
                </span>
                <span className="rounded-full px-2.5 py-0.5 font-bold" style={{ color: 'var(--ink-secondary)', background: 'var(--surface-raised)' }}>
                  {opt.reg} registrada(s)
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Tipo do fornecedor (procedimento): vale para a fila e para as registradas */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FiltroClasse valor={filtroClasse} onChange={setFiltroClasse} contagem={contagemClasses} />
        {filtroClasse !== 'TODOS' && (
          <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>Contagem: pendentes de {meta.rotuloCurto.toLowerCase()}.</span>
        )}
      </div>

      {/* Fila de pendentes do segmento selecionado */}
      <section className="rounded-2xl border overflow-hidden" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
          <div>
            <h3 className="flex items-center gap-2 text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>
              <CalendarClock className="h-4 w-4" style={{ color: '#d97706' }} />
              Avaliação anual pendente — {meta.rotuloCurto} ({meta.codigoForm})
              <span className="rounded-full px-2 py-0.5 text-[11px] font-bold text-white" style={{ background: pendentes.length ? '#d97706' : 'var(--ink-muted)' }}>{pendentes.length}</span>
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {segmento === 'SERVICOS'
                ? 'Fornecedores com PO de serviço (ZP06), PO de contrato ou contrato vigente (ME3N) nos últimos 12 meses sem FRM.SUP-0003 no último ano.'
                : 'Fornecedores com pedido de material nos últimos 12 meses sem FRM.SUP-0005 no último ano — ordem: maior valor comprado.'}
            </p>
          </div>
        </header>
        {pendentes.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
            {carregando ? 'Carregando…' : `Todos os fornecedores ativos de ${meta.rotuloCurto.toLowerCase()} estão avaliados.`}
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--hairline)' }}>
            {(verTodos ? pendentes : pendentes.slice(0, 8)).map(l => {
              const pedidosSeg = segmento === 'SERVICOS' ? (l.pedidos_servicos ?? 0) : (l.pedidos_materiais ?? l.pedidos);
              const valorSeg = segmento === 'SERVICOS' ? (l.valor_servicos ?? l.valor) : (l.valor_materiais ?? l.valor);
              const ultimaData = segmento === 'SERVICOS' ? l.frm_srv_data : l.frm_mat_data;
              const indicados = indicadosPor.get(`${segmento}|${l.fornecedor_codigo || l.fornecedor_nome}`) || [];
              return (
                <div key={l.chave} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <button type="button" onClick={() => onFornecedor(forn(l))} className="min-w-0 text-left">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-bold hover:underline" style={{ color: 'var(--ink-primary)' }}>{l.fornecedor_nome}</span>
                      <TagClasse info={l.fornecedor_codigo ? classes.get(l.fornecedor_codigo) : undefined} />
                      {l.segmento === 'AMBOS' && <Etiqueta cor="#0891b2">Atua em Mat. + Serv.</Etiqueta>}
                      {indicados.map(i => (
                        <Etiqueta key={i.id} cor="#7c3aed"
                          title={`Aguardando ${i.avaliador_nome || 'avaliador'} — pedido por ${i.indicado_por_nome || 'Suprimentos'} em ${formatarDataBR(i.created_at)}`}>
                          @{(i.avaliador_nome || 'avaliador').split(' ').slice(0, 2).join(' ')}
                        </Etiqueta>
                      ))}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {pedidosSeg > 0 ? `${formatInt(pedidosSeg)} PO` : ''}
                      {segmento === 'SERVICOS' && (l.contratos || 0) > 0 ? `${pedidosSeg > 0 ? ' · ' : ''}${formatInt(l.contratos || 0)} contrato(s)` : ''}
                      {' · '}{formatBRLCompacto(valorSeg)} · {l.ocorrencias} ocorrência(s)
                      {ultimaData ? ` · última ${meta.codigoForm} ${formatarDataBR(ultimaData)}` : ' · nunca avaliado'}
                    </div>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    {onIndicar && (
                      <button
                        type="button"
                        onClick={() => onIndicar(forn(l), segmento)}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
                        style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' }}
                      >
                        <UserPlus className="h-3.5 w-3.5" /> {indicados.length ? 'Indicar outro' : 'Indicar avaliador'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNova(forn(l), segmento)}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
                      style={{ borderColor: meta.cor, color: meta.cor }}
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" /> Avaliar ({meta.codigoForm.replace('FRM.', '')})
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {pendentes.length > 8 && (
          <button type="button" onClick={() => setVerTodos(v => !v)} className="w-full border-t py-2 text-xs font-bold" style={{ borderColor: 'var(--hairline)', color: 'var(--brand)' }}>
            {verTodos ? 'Mostrar menos' : `Ver todos (${pendentes.length})`}
          </button>
        )}
      </section>

      {/* Avaliações registradas do segmento selecionado */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>
            Avaliações {meta.codigoForm} registradas <span style={{ color: 'var(--ink-muted)' }}>({lista.length})</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[220px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Fornecedor, código…" className={`${inputCls} pl-9`} />
            </label>
            <button type="button" onClick={() => onNova(undefined, segmento)} className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white" style={{ background: meta.cor }}>
              <Plus className="h-4 w-4" /> Nova {meta.codigoForm}
            </button>
          </div>
        </div>

        {lista.length === 0 ? (
          <div className="rounded-xl border py-12 text-center text-sm" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
            {carregando ? 'Carregando…' : `Nenhuma avaliação ${meta.codigoForm} registrada.`}
          </div>
        ) : (
          <>
            <TableCards>
              {lista.map(a => {
                const f = faixaDaNota(a.nota_final);
                return (
                  <TableCardRow key={a.id} accent={f.cor}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold" style={{ color: meta.cor }}>{a.codigo || '—'}</span>
                      <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>{formatarDataBR(a.data_avaliacao)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
                      <TagClasse compacto info={a.fornecedor_codigo ? classes.get(a.fornecedor_codigo) : undefined} />
                      <span className="truncate">{a.fornecedor_nome}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black" style={{ color: f.cor }}>{pct(a.nota_final)}</span>
                      <Etiqueta cor={f.cor}>{rotuloClassificacao(a.classificacao)}</Etiqueta>
                    </div>
                    <Acoes a={a} user={user} onEditar={onEditar} onExcluir={onExcluir} onPdf={onPdf} />
                  </TableCardRow>
                );
              })}
            </TableCards>
            <TableDesktop>
              <TableShell maxHeight="60vh">
                <table className="w-full text-xs">
                  <TableHeadRow>
                    <Th label="Código" />
                    <Th label="Data" />
                    <Th label="Fornecedor" />
                    <Th label="Nota" width="w-40" />
                    <Th label="Avaliação final" />
                    <Th label="Decisão" />
                    <Th label="Resp." />
                    <Th label="" align="right" />
                  </TableHeadRow>
                  <TableBody>
                    {lista.map(a => {
                      const f = faixaDaNota(a.nota_final);
                      const d = DECISOES_FRM.find(x => x.valor === a.decisao);
                      return (
                        <Tr key={a.id} accent={f.cor}>
                          <Td mono strong>{a.codigo || '—'}</Td>
                          <Td>{formatarDataBR(a.data_avaliacao)}</Td>
                          <Td truncate title={a.fornecedor_nome}>
                            <button type="button" className="font-semibold hover:underline" style={{ color: 'var(--ink-primary)' }}
                              onClick={() => onFornecedor({ fornecedor_codigo: a.fornecedor_codigo, fornecedor_nome: a.fornecedor_nome, cnpj: a.fornecedor_cnpj })}>
                              {a.fornecedor_nome}
                            </button>{' '}
                            <TagClasse compacto info={a.fornecedor_codigo ? classes.get(a.fornecedor_codigo) : undefined} />
                          </Td>
                          <Td>
                            <div className="flex items-center gap-2">
                              <span className="w-12 text-right font-black tabular" style={{ color: f.cor }}>{pct(a.nota_final)}</span>
                              <span className="flex-1"><BarraPct valor={a.nota_final} cor={f.cor} /></span>
                            </div>
                          </Td>
                          <Td><Etiqueta cor={f.cor}>{rotuloClassificacao(a.classificacao)}</Etiqueta></Td>
                          <Td>{d && <Etiqueta cor={d.cor}>{d.rotulo}</Etiqueta>}</Td>
                          <Td truncate>{a.resp_avaliacao || a.criado_por_nome || '—'}</Td>
                          <Td align="right"><Acoes a={a} user={user} onEditar={onEditar} onExcluir={onExcluir} onPdf={onPdf} /></Td>
                        </Tr>
                      );
                    })}
                  </TableBody>
                </table>
              </TableShell>
            </TableDesktop>
          </>
        )}
      </section>
    </div>
  );
}

function Acoes({ a, user, onEditar, onExcluir, onPdf }: {
  a: AvaliacaoFrm; user: Profile;
  onEditar: (a: AvaliacaoFrm) => void; onExcluir: (a: AvaliacaoFrm) => void; onPdf: (a: AvaliacaoFrm) => void;
}) {
  const pode = podeEditarFormulario(user, a);
  const btn = 'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold';
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      <button type="button" onClick={() => onPdf(a)} className={btn} style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}>
        <FileDown className="h-3.5 w-3.5" /> PDF
      </button>
      {pode && (
        <>
          <button type="button" onClick={() => onEditar(a)} className={btn} style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }} aria-label="Editar avaliação">
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => onExcluir(a)} className={btn} style={{ borderColor: 'var(--hairline)', color: 'var(--status-critical)' }} aria-label="Excluir avaliação">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </span>
  );
}
