/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aba "Painel de fornecedores": X pedidos/itens comprados (ZL0132) × Y
 * ocorrências registradas no período, com OTD do SAP, nota média e última
 * avaliação FRM. Clique abre a ficha do fornecedor (histórico + relatório).
 * Filtro pelo tipo do fornecedor (A estruturais, B consumíveis, C improdutivos).
 *
 * Seleção (um a um ou todos os visíveis) → "Solicitar documentos": e-mail de
 * homologação no Outlook com os fornecedores em cópia oculta, endereços do
 * cadastro da página Fornecedores. Coluna "Documentos" mostra o último envio
 * ou "não enviado" (sem e-mail no cadastro) com botão para enviar à parte.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileCheck2, Loader2, Mail, Search, Undo2 } from 'lucide-react';
import {
  TableBody, TableCardRow, TableCards, TableDesktop, TableHeadRow, TableShell, Td, Th, Tr, SortableTh, type SortDir,
} from '../../ui/DataTable';
import { useToast } from '../../ui/Toast';
import {
  CATEGORIA_POR_ID, META_FRM, atuaEmMateriais, atuaEmServicos, faixaDaNota, normalizarBusca, otd, subtrairMeses, taxaPedidosComOcorrencia,
  type CategoriaOcorrencia, type LinhaPainel, type SegmentoFornecedor,
} from '../../../lib/avaliacaoFornecedores';
import {
  carregarClasses, carregarPainel, excluirSolicitacaoDocs, listarSolicitacoesDocs,
  type ClasseFornecedorInfo, type FornecedorOpcao, type SolicitacaoDocs,
} from '../../../lib/avaliacaoFornecedoresApi';
import { chaveSolicitacao, criarBuscaEmails, type FornecedorAlvo } from '../../../lib/avaliacaoSolicitacaoDocs';
import { localDb } from '../../../db/localDb';
import { confirmar } from '../../../lib/confirmar';
import type { ContatoFornecedor, Profile } from '../../../types';
import SolicitarDocumentosModal from './SolicitarDocumentosModal';
import { formatBRLCompacto, formatInt } from '../../../lib/format';
import { formatarDataBR, hojeISO } from '../../../lib/fichaEpi';
import {
  Chip, Estrelas, Etiqueta, FiltroClasse, TagClasse, contarClasses, inputCls, passaFiltroClasse, type FiltroClasseValor,
} from './ui';

type FiltroDocs = 'TODOS' | 'ENVIADO' | 'NAO_ENVIADO' | 'SEM_CONTATO';

type Coluna = 'fornecedor' | 'pedidos' | 'itens' | 'valor' | 'otd' | 'ocorrencias' | 'taxa' | 'estrelas' | 'frm';

const pct = (n: number | null) => (n == null ? '—' : `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`);

function valorColuna(l: LinhaPainel, c: Coluna): number | string {
  switch (c) {
    case 'fornecedor': return l.fornecedor_nome;
    case 'pedidos': return l.pedidos;
    case 'itens': return l.itens;
    case 'valor': return l.valor;
    case 'otd': return otd(l) ?? -1;
    case 'ocorrencias': return l.ocorrencias;
    case 'taxa': return taxaPedidosComOcorrencia(l) ?? -1;
    case 'estrelas': return l.estrelas_media ?? -1;
    case 'frm': return l.frm_nota ?? -1;
  }
}

export default function TabPainel({
  painel12, classes12, onFornecedor, versao, user,
}: {
  user: Profile;
  painel12: LinhaPainel[];
  /** Tipo A/B/C dos últimos 12 meses; outro período recalcula aqui. */
  classes12?: Map<string, ClasseFornecedorInfo>;
  onFornecedor: (f: FornecedorOpcao) => void;
  versao: number;
}) {
  const toast = useToast();
  const [meses, setMeses] = useState(12);
  const [linhas, setLinhas] = useState<LinhaPainel[]>(painel12);
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState('');
  const [soComOcorrencia, setSoComOcorrencia] = useState(false);
  const [filtroSeg, setFiltroSeg] = useState<'TODOS' | 'MATERIAIS' | 'SERVICOS'>('TODOS');
  const [filtroDocs, setFiltroDocs] = useState<FiltroDocs>('TODOS');
  const [ordem, setOrdem] = useState<{ col: Coluna; dir: SortDir }>({ col: 'ocorrencias', dir: 'desc' });
  const [filtroClasse, setFiltroClasse] = useState<FiltroClasseValor>('TODOS');
  const [classesPeriodo, setClassesPeriodo] = useState<Map<string, ClasseFornecedorInfo> | null>(null);
  const classes = (meses === 12 ? classes12 : classesPeriodo) ?? classes12 ?? new Map<string, ClasseFornecedorInfo>();

  // Solicitação de documentos: seleção, cadastro de contatos e último envio por fornecedor
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [solicitar, setSolicitar] = useState<FornecedorAlvo[] | null>(null);
  const [contatos, setContatos] = useState<ContatoFornecedor[]>(() => localDb.getContatosForn());
  const [envios, setEnvios] = useState<Map<string, SolicitacaoDocs>>(new Map());
  const recarregarEnvios = useCallback(() => {
    listarSolicitacoesDocs().then(setEnvios).catch(e => toast.error(e?.message || 'Falha ao carregar os envios de documentos.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { recarregarEnvios(); }, [recarregarEnvios]);
  useEffect(() => {
    const atualizar = () => setContatos(localDb.getContatosForn());
    const sair = localDb.subscribe(atualizar);
    // Aparelho que nunca abriu Fornecedores: baixa o cadastro de contatos uma vez.
    if (!localDb.getContatosForn().length) void localDb.syncContatos().then(atualizar);
    return sair;
  }, []);
  const buscaEmails = useMemo(() => criarBuscaEmails(contatos), [contatos]);
  const temEmail = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const l of linhas) m.set(l.chave, buscaEmails(l).length > 0);
    return m;
  }, [linhas, buscaEmails]);
  /** Enviado / não enviado (tem e-mail) / sem contato (sem e-mail no cadastro, nunca enviado). */
  const situacaoDocs = useCallback((l: LinhaPainel): Exclude<FiltroDocs, 'TODOS'> =>
    envios.has(chaveSolicitacao(l)) ? 'ENVIADO' : temEmail.get(l.chave) ? 'NAO_ENVIADO' : 'SEM_CONTATO',
  [envios, temEmail]);

  useEffect(() => {
    if (meses === 12) { setClassesPeriodo(null); return; }
    let vivo = true;
    const fim = hojeISO();
    carregarClasses(subtrairMeses(fim, meses), fim).then(m => vivo && setClassesPeriodo(m)).catch(() => undefined);
    return () => { vivo = false; };
  }, [meses, versao]);

  useEffect(() => {
    if (meses === 12) { setLinhas(painel12); return; }
    let vivo = true;
    setCarregando(true);
    const fim = hojeISO();
    carregarPainel(subtrairMeses(fim, meses), fim)
      .then(l => vivo && setLinhas(l))
      .catch(e => toast.error(e?.message || 'Falha ao carregar o painel.'))
      .finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meses, painel12, versao]);

  const visiveis = useMemo(() => {
    const t = normalizarBusca(busca);
    const lista = linhas.filter(l => {
      if (filtroSeg === 'MATERIAIS' && !atuaEmMateriais(l)) return false;
      if (filtroSeg === 'SERVICOS' && !atuaEmServicos(l)) return false;
      if (soComOcorrencia && l.ocorrencias === 0) return false;
      if (filtroDocs !== 'TODOS' && situacaoDocs(l) !== filtroDocs && !(filtroDocs === 'NAO_ENVIADO' && situacaoDocs(l) === 'SEM_CONTATO')) return false;
      if (!passaFiltroClasse(l.fornecedor_codigo, filtroClasse, classes)) return false;
      if (t && !normalizarBusca(`${l.fornecedor_nome} ${l.fornecedor_codigo} ${l.cnpj}`).includes(t)) return false;
      return true;
    });
    const sinal = ordem.dir === 'asc' ? 1 : -1;
    return lista.sort((a, b) => {
      const va = valorColuna(a, ordem.col);
      const vb = valorColuna(b, ordem.col);
      const cmp = typeof va === 'string' ? va.localeCompare(vb as string, 'pt-BR') : (va as number) - (vb as number);
      return cmp * sinal || b.valor - a.valor;
    });
  }, [linhas, busca, soComOcorrencia, filtroSeg, ordem, filtroClasse, classes, filtroDocs, situacaoDocs]);

  const contDocs = useMemo(() => {
    const c = { ENVIADO: 0, NAO_ENVIADO: 0, SEM_CONTATO: 0 };
    for (const l of linhas) c[situacaoDocs(l)]++;
    return c;
  }, [linhas, situacaoDocs]);

  const contagemClasses = useMemo(() => contarClasses(linhas.map(l => l.fornecedor_codigo), classes), [linhas, classes]);

  const contSeg = useMemo(() => ({
    materiais: linhas.filter(l => atuaEmMateriais(l)).length,
    servicos: linhas.filter(l => atuaEmServicos(l)).length,
  }), [linhas]);

  const totais = useMemo(() => ({
    fornecedores: visiveis.filter(l => l.pedidos > 0 || (l.contratos || 0) > 0).length,
    itens: visiveis.reduce((s, l) => s + l.itens, 0),
    ocorrencias: visiveis.reduce((s, l) => s + l.ocorrencias, 0),
    comOcorrencia: visiveis.filter(l => l.ocorrencias > 0).length,
  }), [visiveis]);

  const todosVisiveisMarcados = visiveis.length > 0 && visiveis.every(l => selecionados.has(l.chave));
  const alternarTodos = () =>
    setSelecionados(todosVisiveisMarcados ? new Set() : new Set(visiveis.map(l => l.chave)));
  const alternar = (chave: string) =>
    setSelecionados(prev => {
      const n = new Set(prev);
      if (n.has(chave)) n.delete(chave); else n.add(chave);
      return n;
    });
  const alvo = (l: LinhaPainel): FornecedorAlvo => ({ fornecedor_codigo: l.fornecedor_codigo, fornecedor_nome: l.fornecedor_nome, cnpj: l.cnpj });
  const abrirSolicitacaoSelecionados = () => setSolicitar(linhas.filter(l => selecionados.has(l.chave)).map(alvo));
  const semEmailSelecionados = linhas.filter(l => selecionados.has(l.chave) && !temEmail.get(l.chave)).length;

  const desfazerEnvio = async (s: SolicitacaoDocs) => {
    const ok = await confirmar({
      titulo: 'Desfazer marca de envio?',
      mensagem: `${s.fornecedor_nome} volta a aparecer como "não enviado". Use quando o Outlook abriu mas o e-mail não foi mandado.`,
      confirmarLabel: 'Desfazer',
      variante: 'perigo',
    });
    if (!ok) return;
    try {
      await excluirSolicitacaoDocs(s.id);
      recarregarEnvios();
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível desfazer.');
    }
  };

  const statusDocs = (l: LinhaPainel) => {
    const envio = envios.get(chaveSolicitacao(l));
    const comEmail = temEmail.get(l.chave);
    if (envio) {
      return (
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="text-[11px] font-bold" style={{ color: 'var(--status-good)' }}
            title={`${envio.enviado_por_nome || '—'} · ${envio.emails}`}>
            Enviado {formatarDataBR(envio.enviado_em.slice(0, 10))}
          </span>
          {(envio.enviado_por === user.id || user.roles?.includes('admin')) && (
            <button type="button" aria-label={`Desfazer marca de envio de ${l.fornecedor_nome}`}
              onClick={e => { e.stopPropagation(); void desfazerEnvio(envio); }}
              className="rounded p-0.5 hover:bg-[var(--surface-raised)]" style={{ color: 'var(--ink-muted)' }}>
              <Undo2 className="h-3 w-3" />
            </button>
          )}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-[11px] font-bold" style={{ color: comEmail ? 'var(--ink-muted)' : 'var(--status-critical)' }}
          title={comEmail ? undefined : 'Sem e-mail no cadastro da página Fornecedores'}>
          {comEmail ? 'Não enviado' : 'Não enviado · sem contato'}
        </span>
        <button type="button" aria-label={`Enviar solicitação de documentos para ${l.fornecedor_nome}`}
          onClick={e => { e.stopPropagation(); setSolicitar([alvo(l)]); }}
          className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold"
          style={{ borderColor: 'var(--hairline)', color: 'var(--brand)' }}>
          <Mail className="h-3 w-3" /> Enviar
        </button>
      </span>
    );
  };

  const caixa = (l: LinhaPainel) => (
    <input type="checkbox" checked={selecionados.has(l.chave)} onChange={() => alternar(l.chave)}
      onClick={e => e.stopPropagation()} aria-label={`Selecionar ${l.fornecedor_nome}`}
      className="h-4 w-4 cursor-pointer accent-[var(--brand)]" />
  );

  const ordenar = (col: string) =>
    setOrdem(o => (o.col === col ? { col: col as Coluna, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col: col as Coluna, dir: col === 'fornecedor' ? 'asc' : 'desc' }));
  const forn = (l: LinhaPainel): FornecedorOpcao => ({
    fornecedor_codigo: l.fornecedor_codigo,
    fornecedor_nome: l.fornecedor_nome,
    cnpj: l.cnpj,
    segmento: l.segmento,
  });

  const badgeSegmento = (seg?: SegmentoFornecedor) => {
    if (seg === 'SERVICOS') return <Etiqueta cor={META_FRM.SERVICOS.cor}>Serviços</Etiqueta>;
    if (seg === 'AMBOS') return <Etiqueta cor="#0891b2">Mat. + Serv.</Etiqueta>;
    return <Etiqueta cor={META_FRM.MATERIAIS.cor}>Materiais</Etiqueta>;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg border p-1" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
          {[3, 6, 12, 24].map(m => (
            <button key={m} type="button" onClick={() => setMeses(m)} className="rounded-md px-2.5 py-1 text-xs font-bold"
              style={meses === m ? { background: 'var(--surface-card)', color: 'var(--brand)' } : { color: 'var(--ink-muted)' }}>
              {m} meses
            </button>
          ))}
        </div>
        <label className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Fornecedor, código SAP, CNPJ…" className={`${inputCls} pl-9`} />
        </label>
        <Chip compacto ativo={soComOcorrencia} onClick={() => setSoComOcorrencia(v => !v)}>Só com ocorrência</Chip>
        <div className="flex flex-wrap items-center gap-1">
          <Chip compacto ativo={filtroSeg === 'TODOS'} onClick={() => setFiltroSeg('TODOS')}>Todos ({linhas.length})</Chip>
          <Chip compacto cor={META_FRM.MATERIAIS.cor} ativo={filtroSeg === 'MATERIAIS'} onClick={() => setFiltroSeg('MATERIAIS')}>Materiais ({contSeg.materiais})</Chip>
          <Chip compacto cor={META_FRM.SERVICOS.cor} ativo={filtroSeg === 'SERVICOS'} onClick={() => setFiltroSeg('SERVICOS')}>Serviços/Contratos ({contSeg.servicos})</Chip>
        </div>
        {carregando && <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--ink-muted)' }} />}
      </div>
      <FiltroClasse valor={filtroClasse} onChange={setFiltroClasse} contagem={contagemClasses} />
      <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>Documentos</span>
          <Chip compacto ativo={filtroDocs === 'TODOS'} onClick={() => setFiltroDocs('TODOS')}>Todos</Chip>
          <Chip compacto cor="#b45309" ativo={filtroDocs === 'NAO_ENVIADO'} onClick={() => setFiltroDocs('NAO_ENVIADO')}
            title="Ainda não receberam a solicitação (com ou sem contato)">
            Não enviados ({formatInt(contDocs.NAO_ENVIADO + contDocs.SEM_CONTATO)})
          </Chip>
          <Chip compacto cor="var(--status-critical)" ativo={filtroDocs === 'SEM_CONTATO'} onClick={() => setFiltroDocs('SEM_CONTATO')}
            title="Sem e-mail no cadastro da página Fornecedores">
            Sem contato ({formatInt(contDocs.SEM_CONTATO)})
          </Chip>
          <Chip compacto cor="var(--status-good)" ativo={filtroDocs === 'ENVIADO'} onClick={() => setFiltroDocs('ENVIADO')}>
            Enviados ({formatInt(contDocs.ENVIADO)})
          </Chip>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>
          <input type="checkbox" checked={todosVisiveisMarcados} onChange={alternarTodos} className="h-4 w-4 accent-[var(--brand)]" />
          Selecionar todos ({formatInt(visiveis.length)})
        </label>
        {selecionados.size > 0 && (
          <>
            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {formatInt(selecionados.size)} selecionado(s)
              {semEmailSelecionados > 0 && <> · <b style={{ color: 'var(--status-critical)' }}>{semEmailSelecionados} sem e-mail</b></>}
            </span>
            <button type="button" onClick={() => setSelecionados(new Set())} className="text-xs font-bold hover:underline" style={{ color: 'var(--ink-muted)' }}>
              Limpar
            </button>
          </>
        )}
        <button type="button" onClick={abrirSolicitacaoSelecionados} disabled={!selecionados.size}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          style={{ background: 'var(--brand)' }}>
          <FileCheck2 className="h-3.5 w-3.5" /> Solicitar documentos
        </button>
      </div>
      <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
        {formatInt(totais.fornecedores)} fornecedores com pedido · {formatInt(totais.itens)} itens comprados ·{' '}
        <b style={{ color: totais.ocorrencias ? '#b45309' : undefined }}>{formatInt(totais.ocorrencias)} ocorrências</b> em {totais.comOcorrencia} fornecedor(es)
      </p>

      {visiveis.length === 0 ? (
        <div className="rounded-xl border py-12 text-center text-sm" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>Nada com esses filtros.</div>
      ) : (
        <>
          <TableCards>
            {visiveis.slice(0, 300).map(l => (
              <TableCardRow key={l.chave} onClick={() => onFornecedor(forn(l))} accent={l.ocorrencias ? '#d97706' : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
                    {caixa(l)}
                    <TagClasse compacto info={l.fornecedor_codigo ? classes.get(l.fornecedor_codigo) : undefined} />
                    <span className="truncate">{l.fornecedor_nome}</span>
                  </div>
                  {badgeSegmento(l.segmento)}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {formatInt(l.pedidos)} PO{(l.contratos || 0) > 0 ? ` · ${formatInt(l.contratos || 0)} contr.` : ''} · {formatInt(l.itens)} itens · {formatBRLCompacto(l.valor)} · OTD {pct(otd(l))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold" style={{ color: l.ocorrencias ? '#b45309' : 'var(--ink-muted)' }}>{l.ocorrencias} ocorrência(s)</span>
                  {l.estrelas_media != null && <Estrelas valor={l.estrelas_media} tamanho="sm" />}
                </div>
                <BarraCategorias l={l} />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>Documentos</span>
                  {statusDocs(l)}
                </div>
              </TableCardRow>
            ))}
          </TableCards>
          <TableDesktop>
            <TableShell maxHeight="65vh">
              <table className="w-full text-xs">
                <TableHeadRow>
                  <Th label="" width="w-8">
                    <input type="checkbox" checked={todosVisiveisMarcados} onChange={alternarTodos}
                      aria-label="Selecionar todos os fornecedores visíveis" className="h-4 w-4 cursor-pointer accent-[var(--brand)]" />
                  </Th>
                  <SortableTh col="fornecedor" label="Fornecedor" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="pedidos" label="Pedidos" align="right" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="itens" label="Itens" align="right" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="valor" label="Valor" align="right" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="otd" label="OTD" align="right" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="ocorrencias" label="Ocorrências" align="right" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <Th label="Por categoria" width="w-36" />
                  <SortableTh col="taxa" label="% POs" align="right" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="estrelas" label="Nota" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <SortableTh col="frm" label="Última FRM" sortColumn={ordem.col} sortDir={ordem.dir} onSort={ordenar} />
                  <Th label="Documentos" />
                </TableHeadRow>
                <TableBody>
                  {visiveis.slice(0, 500).map(l => {
                    const taxa = taxaPedidosComOcorrencia(l);
                    const o = otd(l);
                    return (
                      <Tr key={l.chave} onClick={() => onFornecedor(forn(l))} accent={l.ocorrencias ? '#d97706' : undefined}>
                        <Td>{caixa(l)}</Td>
                        <Td truncate title={l.fornecedor_nome}>
                          <button type="button" className="font-semibold hover:underline text-left" style={{ color: 'var(--ink-primary)' }} onClick={e => { e.stopPropagation(); onFornecedor(forn(l)); }}>
                            {l.fornecedor_nome}
                          </button>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>{l.fornecedor_codigo || '—'}</span>
                            <TagClasse compacto info={l.fornecedor_codigo ? classes.get(l.fornecedor_codigo) : undefined} />
                            {badgeSegmento(l.segmento)}
                            {(l.contratos || 0) > 0 && <span className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>{l.contratos} contr.</span>}
                          </div>
                        </Td>
                        <Td align="right" numeric>{formatInt(l.pedidos)}</Td>
                        <Td align="right" numeric>{formatInt(l.itens)}</Td>
                        <Td align="right" numeric>{formatBRLCompacto(l.valor)}</Td>
                        <Td align="right" numeric>
                          <span style={{ color: o == null ? 'var(--ink-muted)' : o >= 0.9 ? 'var(--status-good)' : o >= 0.7 ? '#d97706' : 'var(--status-critical)' }}>{pct(o)}</span>
                        </Td>
                        <Td align="right" numeric strong>{l.ocorrencias || <span style={{ color: 'var(--ink-muted)' }}>0</span>}</Td>
                        <Td><BarraCategorias l={l} /></Td>
                        <Td align="right" numeric>{pct(taxa)}</Td>
                        <Td>{l.estrelas_media != null ? <Estrelas valor={l.estrelas_media} tamanho="sm" /> : <span style={{ color: 'var(--ink-muted)' }}>—</span>}</Td>
                        <Td>
                          {(() => {
                            const notaExibir = filtroSeg === 'MATERIAIS'
                              ? l.frm_mat_nota
                              : filtroSeg === 'SERVICOS'
                                ? l.frm_srv_nota
                                : l.frm_nota;
                            const dataExibir = filtroSeg === 'MATERIAIS'
                              ? l.frm_mat_data
                              : filtroSeg === 'SERVICOS'
                                ? l.frm_srv_data
                                : l.frm_data;
                            const tipoExibir = filtroSeg === 'MATERIAIS'
                              ? 'MATERIAIS'
                              : filtroSeg === 'SERVICOS'
                                ? 'SERVICOS'
                                : l.frm_tipo;
                            if (notaExibir == null) return <span style={{ color: 'var(--ink-muted)' }}>—</span>;
                            return (
                              <span className="whitespace-nowrap">
                                <b style={{ color: faixaDaNota(notaExibir).cor }}>{pct(notaExibir)}</b>
                                {tipoExibir && <span className="ml-1 font-mono text-[9px]" style={{ color: META_FRM[tipoExibir].cor }}>{tipoExibir === 'SERVICOS' ? '0003' : '0005'}</span>}
                                <span className="ml-1 text-[10px]" style={{ color: 'var(--ink-muted)' }}>{formatarDataBR(dataExibir)}</span>
                              </span>
                            );
                          })()}
                        </Td>
                        <Td>{statusDocs(l)}</Td>
                      </Tr>
                    );
                  })}
                </TableBody>
              </table>
            </TableShell>
          </TableDesktop>
        </>
      )}

      {solicitar && (
        <SolicitarDocumentosModal
          fornecedores={solicitar}
          contatos={contatos}
          user={user}
          onClose={() => setSolicitar(null)}
          onRegistrado={recarregarEnvios}
        />
      )}
    </div>
  );
}

function BarraCategorias({ l }: { l: LinhaPainel }) {
  const entradas = Object.entries(l.por_categoria || {});
  const total = entradas.reduce((s, [, n]) => s + n, 0);
  if (!total) return null;
  return (
    <span className="flex h-2 w-full min-w-[80px] overflow-hidden rounded-full" style={{ background: 'var(--surface-raised)' }}
      title={entradas.map(([c, n]) => `${CATEGORIA_POR_ID[c as CategoriaOcorrencia]?.rotulo || c}: ${n}`).join(' · ')}>
      {entradas.map(([c, n]) => (
        <span key={c} style={{ width: `${(n / total) * 100}%`, background: CATEGORIA_POR_ID[c as CategoriaOcorrencia]?.cor || '#64748b' }} />
      ))}
    </span>
  );
}
