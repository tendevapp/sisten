/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Inventário Cíclico — inventários importados da planilha (Base Lançamento)
 * na lista da tela, junto com os do SISTEN: o cartão de cada um e a vista que
 * abre o conteúdo da planilha, com busca. Só leitura — a planilha é o
 * registro; nada aqui é recontado.
 */

import React, { useMemo, useState } from 'react';
import { ArrowLeft, FileSpreadsheet, Search, Trash2 } from 'lucide-react';
import { filtrarImportados, type FiltroStatusImportado, type InventarioImportado, type LinhaImportada } from '../../lib/inventarioImportado';
import { formatDateBR, formatQtd } from '../../lib/format';
import { TableBody, TableCardRow, TableCards, TableDesktop, TableHeadRow, TableShell, Td, Th, Tr } from '../ui/DataTable';

const inputCls =
  'w-full rounded-lg border py-2 px-3 text-sm font-medium focus:outline-2 focus:outline-offset-1 ' +
  'border-[var(--hairline)] bg-[var(--surface-raised)] text-[var(--ink-primary)] focus:outline-[var(--brand)]';

const qtd = (v: number | null) => (v == null ? '—' : formatQtd(v));
const reais = (v: number | null) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const validade = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDateBR(v) : v || '—');
const arquivoDe = (inv: InventarioImportado) => (inv.observacao || '').replace(/^Base Lançamento:\s*/, '');

function Selo({ token, children }: { token: string; children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold"
      style={{ background: `color-mix(in srgb, ${token} 12%, transparent)`, color: token }}
    >
      {children}
    </span>
  );
}

function StatusPlanilha({ divergente }: { divergente: boolean }) {
  return divergente
    ? <Selo token="var(--status-critical)">Divergência</Selo>
    : <Selo token="var(--status-good)">OK</Selo>;
}

/** Cartão do inventário importado na lista da tela. `encontrados` = linhas que casam com a busca. */
export function CartaoInventarioImportado({ inv, encontrados, onAbrir, onExcluir }: {
  inv: InventarioImportado;
  encontrados?: number;
  onAbrir: () => void;
  /** Só admin: tira da tela (exclusão lógica). */
  onExcluir?: () => void;
}) {
  const divergentes = inv.itens.filter((i) => {
    const s = String(i.dados_origem?.['Status'] ?? '').trim();
    return s ? s !== 'OK' : i.status === 'divergente';
  }).length;
  const arquivo = arquivoDe(inv);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onAbrir}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAbrir(); } }}
      className="block w-full cursor-pointer rounded-xl border px-4 py-3 text-left transition-colors hover:border-[var(--brand)]"
      style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>{inv.codigo}</span>
          <Selo token="var(--ink-secondary)"><FileSpreadsheet className="h-3 w-3" /> Planilha importada</Selo>
          {divergentes > 0 && <Selo token="var(--status-critical)">{divergentes} divergência(s)</Selo>}
          {encontrados != null && <Selo token="var(--brand)">{encontrados} item(ns) encontrado(s)</Selo>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold" style={{ color: 'var(--ink-muted)' }}>{formatDateBR(inv.data)}</span>
          {onExcluir && (
            <button
              type="button"
              aria-label="Excluir inventário importado"
              onClick={(e) => { e.stopPropagation(); onExcluir(); }}
              onKeyDown={(e) => e.stopPropagation()}
              className="rounded-lg p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-rose-500/10 hover:text-[var(--status-critical)]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <p className="mt-1 truncate text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
        {inv.itens.length} item(ns){arquivo ? ` · ${arquivo}` : ''}
      </p>
    </div>
  );
}

function ConteudoInventario({ linhas }: { linhas: LinhaImportada[] }) {
  return (
    <>
      <TableCards>
        {linhas.map((l) => (
          <TableCardRow key={l.id} accent={l.divergente ? 'var(--status-critical)' : undefined}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>{l.material} · {l.deposito || '—'}</p>
                <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>{l.descricao || '—'}</p>
              </div>
              <StatusPlanilha divergente={l.divergente} />
            </div>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
              <div><dt className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>Físico</dt><dd className="font-bold tabular-nums">{qtd(l.qtdFisica)}</dd></div>
              <div><dt className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>Sistema</dt><dd className="tabular-nums">{qtd(l.stockUl)}</dd></div>
              <div><dt className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>Diferença</dt><dd className="tabular-nums">{qtd(l.diferenca)}</dd></div>
              <div className="col-span-3"><dt className="inline text-[10px]" style={{ color: 'var(--ink-muted)' }}>Endereço SAP / encontrado: </dt><dd className="inline font-mono">{l.enderecoSap || '—'} / {l.enderecoEncontrado || '—'}</dd></div>
              <div className="col-span-3 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                {l.valorDivergente != null && <>Valor divergente {reais(l.valorDivergente)} · </>}
                {l.contagens != null && <>{l.contagens} contagem(ns) · </>}
                Validade {validade(l.validade)} · Linha {l.linha ?? '—'}
              </div>
            </dl>
          </TableCardRow>
        ))}
      </TableCards>
      <TableDesktop>
        <TableShell maxHeight="70vh">
          <table className="w-full text-xs">
            <TableHeadRow>
              <Th label="Linha" align="right" />
              <Th label="Material" />
              <Th label="Descrição" />
              <Th label="Dep." />
              <Th label="End. SAP" />
              <Th label="End. encontrado" />
              <Th label="Físico" align="right" />
              <Th label="Sistema" align="right" />
              <Th label="Dif." align="right" />
              <Th label="Valor div." align="right" />
              <Th label="Cont." align="right" />
              <Th label="Validade" />
              <Th label="Status" />
            </TableHeadRow>
            <TableBody>
              {linhas.map((l) => (
                <Tr key={l.id} accent={l.divergente ? 'var(--status-critical)' : undefined}>
                  <Td numeric>{l.linha ?? '—'}</Td>
                  <Td mono strong>{l.material}</Td>
                  <Td truncate title={l.descricao}>{l.descricao || '—'}</Td>
                  <Td mono>{l.deposito || '—'}</Td>
                  <Td mono>{l.enderecoSap || '—'}</Td>
                  <Td mono>{l.enderecoEncontrado || '—'}</Td>
                  <Td numeric strong>{qtd(l.qtdFisica)}</Td>
                  <Td numeric>{qtd(l.stockUl)}</Td>
                  <Td numeric>{qtd(l.diferenca)}</Td>
                  <Td numeric>{reais(l.valorDivergente)}</Td>
                  <Td numeric>{l.contagens ?? '—'}</Td>
                  <Td>{validade(l.validade)}</Td>
                  <Td><StatusPlanilha divergente={l.divergente} /></Td>
                </Tr>
              ))}
            </TableBody>
          </table>
        </TableShell>
      </TableDesktop>
    </>
  );
}

/** Conteúdo de um inventário importado, com busca e filtro de status. */
export function VistaInventarioImportado({ inv, buscaInicial = '', onVoltar }: {
  inv: InventarioImportado;
  buscaInicial?: string;
  onVoltar: () => void;
}) {
  const [busca, setBusca] = useState(buscaInicial);
  const [status, setStatus] = useState<FiltroStatusImportado>('todos');
  // Busca pelo código do próprio inventário traria tudo; aqui ela filtra os itens.
  const linhas = useMemo(() => filtrarImportados([{ ...inv, codigo: '' }], busca, status)[0]?.linhas ?? [], [inv, busca, status]);
  const arquivo = arquivoDe(inv);
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-6">
      <div>
        <button
          type="button"
          onClick={onVoltar}
          className="group mb-2 inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition-all hover:opacity-90 active:scale-95"
          style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-1" />
          Voltar para os inventários
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-lg font-extrabold" style={{ color: 'var(--ink-primary)' }}>{inv.codigo}</h1>
          <Selo token="var(--ink-secondary)"><FileSpreadsheet className="h-3 w-3" /> Planilha importada</Selo>
        </div>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
          {formatDateBR(inv.data)} · {inv.itens.length} item(ns){arquivo ? ` · ${arquivo}` : ''}. Só consulta: cada linha é como veio da aba Base Lançamento.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar material, descrição ou endereço..."
            aria-label="Buscar nos itens do inventário importado"
            className={`${inputCls} pl-8 text-xs`}
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as FiltroStatusImportado)}
          aria-label="Filtrar pelo status da planilha"
          className={`${inputCls} w-auto text-xs`}
        >
          <option value="todos">Todos os status</option>
          <option value="ok">Só OK</option>
          <option value="divergencia">Só divergência</option>
        </select>
      </div>
      <p className="text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>{linhas.length} de {inv.itens.length} item(ns)</p>
      {linhas.length === 0
        ? <div className="rounded-xl border border-dashed py-12 text-center text-xs" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>Nada encontrado com esse filtro.</div>
        : <ConteudoInventario linhas={linhas} />}
    </div>
  );
}
