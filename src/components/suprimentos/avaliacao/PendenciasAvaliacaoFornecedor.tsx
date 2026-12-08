/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Geral › Pendências › Ava. Fornecedor: os fornecedores que um comprador
 * pediu para o usuário avaliar (Indicar avaliador). Cada cartão mostra o que
 * foi comprado — descrição, RM e PO, sem valores — e abre o questionário
 * FRM.SUP-0005/0003 já com o fornecedor e o formulário escolhidos.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ClipboardCheck, Loader2, RefreshCw } from 'lucide-react';
import type { Profile } from '../../../types';
import { META_FRM } from '../../../lib/avaliacaoFornecedores';
import { listarIndicacoes, type IndicacaoAvaliacao } from '../../../lib/avaliacaoFornecedoresApi';
import { formatarDataBR } from '../../../lib/fichaEpi';
import FrmFormModal from './FrmFormModal';
import ItensIndicacao from './ItensIndicacao';
import { Etiqueta } from './ui';

export default function PendenciasAvaliacaoFornecedor({ user, onTotal }: { user: Profile; onTotal?: (n: number) => void }) {
  const [pendentes, setPendentes] = useState<IndicacaoAvaliacao[] | null>(null);
  const [respondidas, setRespondidas] = useState<IndicacaoAvaliacao[]>([]);
  const [erro, setErro] = useState('');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [respondendo, setRespondendo] = useState<IndicacaoAvaliacao | null>(null);

  const carregar = useCallback(async () => {
    setErro('');
    try {
      const todas = await listarIndicacoes({ avaliadorId: user.id, status: ['pendente', 'respondida'] });
      const p = todas.filter(i => i.status === 'pendente');
      setPendentes(p);
      setRespondidas(todas.filter(i => i.status === 'respondida').slice(0, 5));
      onTotal?.(p.length);
      // Um pedido só: já abre a lista do que foi comprado.
      if (p.length === 1) setAbertos(new Set([p[0].id]));
    } catch (e: any) {
      setErro(e?.message || 'Falha ao carregar os pedidos de avaliação.');
      setPendentes([]);
    }
  }, [user.id, onTotal]);

  useEffect(() => { void carregar(); }, [carregar]);

  const alternar = (id: string) => setAbertos(a => {
    const n = new Set(a);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  if (pendentes == null) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm" style={{ color: 'var(--ink-muted)' }}>
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando pedidos de avaliação…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
          Suprimentos pediu sua avaliação destes fornecedores. Veja o que foi comprado e responda o questionário.
        </p>
        <button type="button" onClick={() => void carregar()} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
          style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' }}>
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </button>
      </div>

      {erro && <p className="text-xs" style={{ color: 'var(--status-critical)' }}>{erro}</p>}

      {pendentes.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-12 text-center" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
          <CheckCircle2 className="h-8 w-8 text-emerald-500" />
          <p className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>Nenhuma avaliação de fornecedor pendente</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pendentes.map(ind => {
            const meta = META_FRM[ind.tipo];
            const aberto = abertos.has(ind.id);
            return (
              <article key={ind.id} className="rounded-2xl border" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Etiqueta cor={meta.cor}>{meta.codigoForm}</Etiqueta>
                      <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>{meta.rotuloCurto}</span>
                    </div>
                    <h3 className="mt-1 text-base font-extrabold" style={{ color: 'var(--ink-primary)' }}>{ind.fornecedor_nome}</h3>
                    <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      Pedido por {ind.indicado_por_nome || 'Suprimentos'} em {formatarDataBR(ind.created_at)} · compras dos últimos {ind.periodo_meses} meses
                    </p>
                    {ind.mensagem && (
                      <p className="mt-1.5 text-xs italic" style={{ color: 'var(--ink-secondary)' }}>“{ind.mensagem}”</p>
                    )}
                  </div>
                  <button type="button" onClick={() => setRespondendo(ind)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white"
                    style={{ background: meta.cor }}>
                    <ClipboardCheck className="h-4 w-4" /> Responder questionário
                  </button>
                </div>
                <button type="button" onClick={() => alternar(ind.id)} aria-expanded={aberto}
                  className="flex w-full items-center gap-1.5 border-t px-4 py-2 text-left text-xs font-bold"
                  style={{ borderColor: 'var(--hairline)', color: 'var(--brand)' }}>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${aberto ? 'rotate-180' : ''}`} />
                  {aberto ? 'Esconder o que foi comprado' : 'Ver o que foi comprado'}
                </button>
                {aberto && (
                  <div className="px-4 pb-4">
                    <ItensIndicacao indicacaoId={ind.id} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {respondidas.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>Respondidas recentemente</div>
          {respondidas.map(ind => (
            <p key={ind.id} className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-emerald-500" />
              {ind.fornecedor_nome} · {META_FRM[ind.tipo].codigoForm} · {formatarDataBR(ind.respondida_em)}
            </p>
          ))}
        </div>
      )}

      {respondendo && (
        <FrmFormModal
          user={user}
          indicacao={respondendo}
          onClose={() => setRespondendo(null)}
          onSalvo={() => {
            // Sem rede a releitura viria da cópia do aparelho, com o pedido ainda aberto.
            const id = respondendo.id;
            setRespondendo(null);
            setPendentes(p => {
              const resto = (p || []).filter(i => i.id !== id);
              onTotal?.(resto.length);
              return resto;
            });
            if (navigator.onLine) void carregar();
          }}
        />
      )}
    </div>
  );
}
