/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * O que foi comprado do fornecedor, como o avaliador indicado vê: descrição,
 * RM, PO e entrega — sem valores (a RPC `sup_aval_indicacao_itens` nem os
 * devolve).
 */

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { listarItensIndicacao, type ItemIndicacao } from '../../../lib/avaliacaoFornecedoresApi';
import { formatQtd } from '../../../lib/format';
import { formatarDataBR } from '../../../lib/fichaEpi';
import { Etiqueta } from './ui';

/** Carrega uma vez por pedido; `compacto` para a coluna lateral do questionário. */
export default function ItensIndicacao({ indicacaoId, compacto }: { indicacaoId: string; compacto?: boolean }) {
  const [itens, setItens] = useState<ItemIndicacao[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    setItens(null);
    listarItensIndicacao(indicacaoId)
      .then(l => { if (vivo) setItens(l); })
      .catch(e => { if (vivo) { setErro(e?.message || 'Falha ao carregar os itens.'); setItens([]); } });
    return () => { vivo = false; };
  }, [indicacaoId]);

  if (itens == null) {
    return (
      <div className="flex items-center gap-1.5 py-3 text-xs" style={{ color: 'var(--ink-muted)' }}>
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando o que foi comprado…
      </div>
    );
  }
  if (erro) return <p className="text-xs" style={{ color: 'var(--status-critical)' }}>{erro}</p>;
  if (!itens.length) {
    return <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>Nenhum pedido deste fornecedor na ZL0132 no período.</p>;
  }

  return (
    <ul className={`divide-y divide-[var(--hairline)] overflow-y-auto rounded-xl border ${compacto ? 'max-h-80' : 'max-h-[28rem]'}`}
      style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
      {itens.map((i, n) => (
        <li key={`${i.nro_pedido}-${n}`} className="px-3 py-2">
          <div className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
            {i.descricao || 'Sem descrição'}{' '}
            {i.servico && !compacto && <Etiqueta cor="#7c3aed">Serviço</Etiqueta>}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span>{formatarDataBR(i.data_pedido)}</span>
            {i.rm && <span className="font-mono">RM {i.rm}</span>}
            <span className="font-mono">PO {i.nro_pedido}</span>
            {!compacto && <span>{formatQtd(i.qtd)} {i.unidade?.toLowerCase() === 'unidade' ? 'un' : i.unidade || ''}</span>}
            {!compacto && i.requisitante && <span>Requisitante {i.requisitante}</span>}
            <span style={{ color: i.data_migo ? '#047857' : undefined }}>
              {i.data_migo ? `Entregue ${formatarDataBR(i.data_migo)}` : 'Em aberto'}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
