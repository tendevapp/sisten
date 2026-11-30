/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pista de autonomia — uma barra por material, em dias úteis:
 *  - trecho cheio: o que o saldo dura sozinho no ritmo atual;
 *  - trecho listrado: o que os pedidos em aberto acrescentam (na data de remessa);
 *  - traço escuro: lead time — a barra que não passa dele acaba antes de uma
 *    compra nova chegar; traço tracejado: ciclo (lead + intervalo de compra).
 * Escala única para todas as linhas: barras do mesmo tamanho são a mesma duração.
 */

import React from 'react';
import { ChevronRight, TrendingUp } from 'lucide-react';
import type { AutonomiaMaterial } from '../../../../lib/autonomiaEstoque';
import { estaAcelerando, HORIZONTE_DIAS } from '../../../../lib/autonomiaEstoque';
import type { ControleEstoqueItem } from '../../../../types';
import { formatQtd } from '../../../../lib/almoxarifado';
import { formatDateBR } from '../../../../lib/format';
import Sparkline from '../../Sparkline';
import { COR_NIVEL, SeloNivel, textoDias } from './nivel';

export interface LinhaPista {
  item: ControleEstoqueItem;
  autonomia: AutonomiaMaterial;
}

interface Props {
  linhas: LinhaPista[];
  escalaDias: number;
  onSelecionar: (material: string) => void;
}

const pct = (dias: number, escala: number) => `${Math.max(0, Math.min(100, (dias / escala) * 100))}%`;

function Barra({ a, escala }: { a: AutonomiaMaterial; escala: number }) {
  const cor = COR_NIVEL[a.nivel];
  const sem = a.autonomiaDias ?? 0;
  const com = Math.max(sem, a.autonomiaComPedidosDias ?? sem);
  const estoura = com > escala;
  return (
    <div className="relative h-4 w-full rounded-full" style={{ background: 'var(--surface-sunken)' }} aria-hidden="true">
      {com > sem && (
        <div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            width: pct(com, escala),
            background: `repeating-linear-gradient(135deg, color-mix(in srgb, ${cor} 55%, transparent) 0 3px, color-mix(in srgb, ${cor} 18%, transparent) 3px 6px)`,
          }}
        />
      )}
      <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(sem, escala), background: cor, minWidth: sem > 0 ? 4 : 0 }} />
      {a.leadTimeDias !== null && a.leadTimeDias <= escala && (
        <div className="absolute -inset-y-1 w-0.5 rounded" style={{ left: pct(a.leadTimeDias, escala), background: 'var(--ink-primary)' }} />
      )}
      {a.cicloDias !== null && a.cicloDias <= escala && a.cicloDias !== a.leadTimeDias && (
        <div className="absolute -inset-y-1 border-l-2 border-dashed" style={{ left: pct(a.cicloDias, escala), borderColor: 'var(--ink-muted)' }} />
      )}
      {estoura && (
        <ChevronRight className="absolute -right-1 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--ink-primary)' }} />
      )}
    </div>
  );
}

export function LegendaPista() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-full" style={{ background: 'var(--ink-muted)' }} /> Saldo atual</span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-5 rounded-full" style={{ background: 'repeating-linear-gradient(135deg, var(--ink-muted) 0 3px, transparent 3px 6px)' }} /> + pedidos em aberto
      </span>
      <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5" style={{ background: 'var(--ink-primary)' }} /> Lead time</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-3 border-l-2 border-dashed" style={{ borderColor: 'var(--ink-muted)' }} /> Ciclo de compra</span>
      <span className="inline-flex items-center gap-1.5"><TrendingUp className="h-3 w-3" style={{ color: 'var(--status-serious)' }} /> Consumo acelerando</span>
    </div>
  );
}

export default function PistaAutonomia({ linhas, escalaDias, onSelecionar }: Props) {
  return (
    <ul className="divide-y rounded-xl border" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
      <li className="hidden lg:grid grid-cols-[minmax(0,2.2fr)_minmax(0,3fr)_7rem_7rem_6.5rem] gap-4 px-4 py-2 text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--ink-muted)', borderColor: 'var(--hairline)' }}>
        <span>Material</span>
        <span>Autonomia em dias úteis (escala 0–{escalaDias})</span>
        <span className="text-right">Saldo · ritmo/sem.</span>
        <span className="text-right">Acaba em</span>
        <span className="text-right">24 semanas</span>
      </li>
      {linhas.map(({ item, autonomia: a }) => {
        const acelerando = estaAcelerando(a);
        const dataFim = a.dataRupturaComPedidos ?? a.dataRuptura;
        const umb = item.umb ? ` ${item.umb}` : '';
        return (
          <li key={`${item.centro}-${item.material}`} style={{ borderColor: 'var(--hairline)' }}>
            <button
              type="button"
              onClick={() => onSelecionar(item.material)}
              className="grid w-full cursor-pointer grid-cols-1 gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-raised)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] lg:grid-cols-[minmax(0,2.2fr)_minmax(0,3fr)_7rem_7rem_6.5rem] lg:items-center lg:gap-4"
              style={{ outlineColor: 'var(--brand)' }}
              aria-label={`Ver autonomia de ${item.material} ${item.descricao ?? ''}`}
            >
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-black" style={{ color: 'var(--ink-primary)' }}>{item.material}</span>
                  <SeloNivel nivel={a.nivel} curto />
                  {acelerando && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-black" style={{ color: 'var(--ink-primary)' }} title="Consumo acelerando">
                      <TrendingUp className="h-3 w-3" style={{ color: 'var(--status-serious)' }} aria-hidden="true" />
                      {a.analise.variacao !== null ? `${a.analise.variacao.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×` : 'alta'}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block truncate text-xs" style={{ color: 'var(--ink-muted)' }} title={item.descricao ?? ''}>{item.descricao || 'Sem descrição'}</span>
              </span>

              <span className="flex items-center gap-2">
                <span className="flex-1"><Barra a={a} escala={escalaDias} /></span>
                <span className="w-16 shrink-0 text-right text-xs font-black tabular" style={{ color: 'var(--ink-primary)' }}>
                  {textoDias(a.autonomiaDias, HORIZONTE_DIAS)}
                </span>
              </span>

              <span className="flex justify-between text-xs tabular lg:block lg:text-right">
                <span className="lg:hidden" style={{ color: 'var(--ink-muted)' }}>Saldo · ritmo</span>
                <span>
                  <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>{formatQtd(a.saldo)}{umb}</span>
                  <span className="block text-[11px]" style={{ color: 'var(--ink-muted)' }}>{formatQtd(a.ritmoSemana)}{umb}/sem.</span>
                </span>
              </span>

              <span className="flex justify-between text-xs tabular lg:block lg:text-right">
                <span className="lg:hidden" style={{ color: 'var(--ink-muted)' }}>Acaba em</span>
                <span>
                  <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>{dataFim ? formatDateBR(dataFim) : '—'}</span>
                  {a.chegadas.length > 0 && (
                    <span className="block text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {a.quantidadeAtrasada > 0 ? 'com PO atrasado' : 'com pedidos'}
                    </span>
                  )}
                </span>
              </span>

              <span className="hidden justify-end lg:flex">
                {/* Escala própria de propósito: aqui importa a forma (acelerando ou não),
                    e materiais diferentes têm unidades diferentes. */}
                <Sparkline serie={a.janela} largura={96} altura={24} rotulo={`Consumo semanal de ${item.material}`} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
