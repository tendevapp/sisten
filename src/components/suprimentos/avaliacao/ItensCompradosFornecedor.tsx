/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Ficha do fornecedor › o que foi comprado: um item de PO por linha (ZL0132),
 * com a RM e a descrição, para o comprador reconhecer o fornecedor pelo que
 * ele fornece. Tabela no computador, cartões no celular.
 */

import React, { useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { ItemCompradoFornecedor } from '../../../lib/avaliacaoFornecedoresApi';
import { formatBRL, formatQtd } from '../../../lib/format';
import { formatarDataBR } from '../../../lib/fichaEpi';
import { TableCardRow, TableCards, TableDesktop } from '../../ui/DataTable';
import { Etiqueta, inputCls } from './ui';

const INICIAIS = 15;

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function ItensCompradosFornecedor({
  itens, meses, carregando,
}: { itens: ItemCompradoFornecedor[]; meses: number; carregando?: boolean }) {
  const [termo, setTermo] = useState('');
  const [todos, setTodos] = useState(false);
  const idBusca = useId();

  const filtrados = useMemo(() => {
    const t = semAcento(termo.trim());
    if (!t) return itens;
    return itens.filter(i => semAcento(
      [i.descricao, i.nro_pedido, i.rm, i.material, i.requisitante].filter(Boolean).join(' '),
    ).includes(t));
  }, [itens, termo]);
  const visiveis = todos || termo ? filtrados : filtrados.slice(0, INICIAIS);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>
          Itens comprados ({itens.length}{itens.length >= 500 ? '+' : ''}) · {meses} meses
        </div>
        {itens.length > 6 && (
          <div className="relative w-full sm:w-64">
            <label htmlFor={idBusca} className="sr-only">Buscar nos itens comprados</label>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
            <input id={idBusca} value={termo} onChange={e => setTermo(e.target.value)}
              placeholder="Descrição, PO, RM, material…" className={`${inputCls} py-1.5 pl-8 text-xs`} />
          </div>
        )}
      </div>

      {carregando ? null : itens.length === 0 ? (
        <p className="rounded-xl border py-6 text-center text-xs" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
          Nenhum PO deste fornecedor na ZL0132 nos últimos {meses} meses.
        </p>
      ) : filtrados.length === 0 ? (
        <p className="rounded-xl border py-6 text-center text-xs" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
          Nenhum item com “{termo}”.
        </p>
      ) : (
        <>
          <TableDesktop>
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--hairline)' }}>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)', background: 'var(--surface-raised)' }}>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">PO</th>
                    <th className="px-3 py-2">RM</th>
                    <th className="px-3 py-2">Descrição</th>
                    <th className="px-3 py-2 text-right">Qtd</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                    <th className="px-3 py-2">Entrega</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hairline)]">
                  {visiveis.map(i => (
                    <tr key={`${i.nro_pedido}-${i.item}`} style={{ color: 'var(--ink-secondary)' }}>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatarDataBR(i.data_pedido)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono">{i.nro_pedido}{i.item ? <span style={{ color: 'var(--ink-muted)' }}>/{i.item}</span> : null}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono">{i.rm || '—'}</td>
                      <td className="px-3 py-2">
                        <Descricao item={i} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatQtd(i.qtd)} <span style={{ color: 'var(--ink-muted)' }}>{abreviarUnidade(i.unidade)}</span></td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums font-semibold" style={{ color: 'var(--ink-primary)' }}>{formatBRL(i.valor)}</td>
                      <td className="whitespace-nowrap px-3 py-2"><Entrega item={i} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TableDesktop>

          <TableCards>
            {visiveis.map(i => (
              <TableCardRow key={`${i.nro_pedido}-${i.item}`}>
                <Descricao item={i} />
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  <span>{formatarDataBR(i.data_pedido)}</span>
                  <span className="font-mono">PO {i.nro_pedido}</span>
                  {i.rm && <span className="font-mono">RM {i.rm}</span>}
                  <span>{formatQtd(i.qtd)} {abreviarUnidade(i.unidade)}</span>
                  <span className="font-semibold" style={{ color: 'var(--ink-primary)' }}>{formatBRL(i.valor)}</span>
                  <Entrega item={i} />
                </div>
              </TableCardRow>
            ))}
          </TableCards>

          {!termo && filtrados.length > INICIAIS && (
            <button type="button" onClick={() => setTodos(v => !v)} className="text-xs font-bold" style={{ color: 'var(--brand)' }}>
              {todos ? 'Mostrar menos' : `Mostrar todos (${filtrados.length})`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Descricao({ item }: { item: ItemCompradoFornecedor }) {
  return (
    <div className="min-w-0">
      <div className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
        {item.descricao || 'Sem descrição'}{' '}
        {item.servico && <Etiqueta cor="#7c3aed">Serviço</Etiqueta>}
      </div>
      {(item.material || item.requisitante) && (
        <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          {[item.material ? `Material ${item.material}` : '', item.requisitante ? `Requisitante ${item.requisitante}` : ''].filter(Boolean).join(' · ')}
        </div>
      )}
    </div>
  );
}

function Entrega({ item }: { item: ItemCompradoFornecedor }) {
  if (item.data_migo) {
    const atrasou = !!item.dt_remessa && item.data_migo > item.dt_remessa;
    return (
      <span title={item.dt_remessa ? `Prevista ${formatarDataBR(item.dt_remessa)}` : undefined}
        style={{ color: atrasou ? '#b45309' : '#047857' }}>
        MIGO {formatarDataBR(item.data_migo)}{atrasou ? ' (atraso)' : ''}
      </span>
    );
  }
  return (
    <span style={{ color: 'var(--ink-muted)' }}>
      Em aberto{item.dt_remessa ? ` · prev. ${formatarDataBR(item.dt_remessa)}` : ''}
    </span>
  );
}

function abreviarUnidade(u: string | null): string {
  if (!u) return '';
  const t = u.trim().toLowerCase();
  if (t === 'unidade') return 'un';
  if (t === 'peça' || t === 'peca') return 'pç';
  return u.length > 6 ? u.slice(0, 5) + '.' : u;
}
