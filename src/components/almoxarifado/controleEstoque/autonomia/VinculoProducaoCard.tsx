/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cartão de um material ligado à produção — "quanto falta para terminar a obra".
 *
 * A barra é a necessidade até o fim do escopo (tramos restantes × consumo por
 * tramo), dividida no que já está coberto: saldo efetivo (SAP menos o consumo
 * ainda não baixado), pedidos em aberto e a falta. Uma escala só, na unidade
 * do material.
 */

import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, Factory, Pencil, TrendingUp } from 'lucide-react';
import type { AnaliseVinculo } from '../../../../lib/autonomiaEstoque';
import { ROTULO_MARCO } from '../../../../lib/autonomiaEstoque';
import type { ControleEstoqueItem } from '../../../../types';
import { formatQtd } from '../../../../lib/almoxarifado';
import { formatDateBR, formatInt } from '../../../../lib/format';

interface Props {
  analise: AnaliseVinculo;
  item: ControleEstoqueItem;
  onEditar?: () => void;
  onAbrirMaterial: () => void;
}

const fmt1 = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const rotuloMes = (iso: string) => {
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${nomes[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
};

function Fato({ rotulo, valor, detalhe }: { rotulo: string; valor: React.ReactNode; detalhe?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg p-2.5" style={{ background: 'var(--surface-raised)' }}>
      <p className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>{rotulo}</p>
      <p className="mt-0.5 text-sm font-black tabular" style={{ color: 'var(--ink-primary)' }}>{valor}</p>
      {detalhe && <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--ink-muted)' }}>{detalhe}</p>}
    </div>
  );
}

export default function VinculoProducaoCard({ analise: a, item, onEditar, onAbrirMaterial }: Props) {
  const [verMeses, setVerMeses] = useState(false);
  const un = item.umb ?? '';
  const semBase = a.porTramo === null;
  const cobertura = a.saldoEfetivo + a.pedidosEmAberto;
  const total = Math.max(a.necessidade ?? 0, cobertura, 1);
  const largura = (v: number) => `${Math.max(0, (v / total) * 100)}%`;
  const falta = a.falta ?? 0;
  const sobra = a.necessidade !== null ? cobertura - a.necessidade : null;
  const marcoTexto = ROTULO_MARCO[a.marco].toLowerCase();
  const produzAcelerou = a.ritmoTramosAnterior > 0 && a.ritmoTramosSemana >= a.ritmoTramosAnterior * 1.25;
  const tramoGastaMais = a.variacaoPorTramo !== null && a.variacaoPorTramo >= 1.25;
  const tipos = Object.entries(a.restantesPorTipo).sort(([x], [y]) => x.localeCompare(y));

  return (
    <article className="flex flex-col gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
      <header className="flex items-start justify-between gap-3">
        <button type="button" onClick={onAbrirMaterial} className="min-w-0 cursor-pointer text-left" aria-label={`Ver autonomia de ${item.material}`}>
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-sm font-black" style={{ color: 'var(--ink-primary)' }}>{item.material}</span>
            <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide" style={{ background: 'var(--surface-raised)', color: 'var(--ink-secondary)' }}>
              <Factory className="h-3 w-3" aria-hidden="true" /> por tramo {marcoTexto}
            </span>
          </p>
          <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--ink-muted)' }} title={item.descricao ?? ''}>{item.descricao}</p>
        </button>
        {onEditar && (
          <button
            type="button"
            onClick={onEditar}
            aria-label={`Editar vínculo de ${item.material} com a produção`}
            className="shrink-0 cursor-pointer rounded-lg border p-1.5 transition hover:opacity-80"
            style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
      </header>

      {/* Manchete */}
      {semBase ? (
        <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
          Sem baixa do material depois do primeiro tramo {marcoTexto}: não dá para calcular o consumo por tramo.
          Informe o valor no vínculo para projetar a necessidade.
        </p>
      ) : falta > 0 ? (
        <p className="text-sm leading-snug" style={{ color: 'var(--ink-secondary)' }}>
          Faltam{' '}
          <strong className="text-xl font-black tabular" style={{ color: 'var(--status-critical)' }}>{formatQtd(falta)} {un}</strong>{' '}
          para os <strong style={{ color: 'var(--ink-primary)' }}>{formatInt(a.restantes)} tramos</strong> que ainda passam pelo marco,
          já contando saldo e pedidos.
        </p>
      ) : (
        <p className="text-sm leading-snug" style={{ color: 'var(--ink-secondary)' }}>
          Saldo e pedidos cobrem os <strong style={{ color: 'var(--ink-primary)' }}>{formatInt(a.restantes)} tramos</strong> restantes
          {sobra !== null && sobra > 0 && <> e sobram <strong className="tabular" style={{ color: 'var(--ink-primary)' }}>{formatQtd(sobra)} {un}</strong></>}.
        </p>
      )}

      {/* Barra da necessidade */}
      {!semBase && a.necessidade !== null && (
        <div>
          <div
            className="flex h-5 w-full gap-0.5 overflow-hidden rounded-full"
            style={{ background: 'var(--surface-sunken)' }}
            role="img"
            aria-label={`Necessidade ${formatQtd(a.necessidade)} ${un}: saldo efetivo ${formatQtd(a.saldoEfetivo)}, pedidos ${formatQtd(a.pedidosEmAberto)}, falta ${formatQtd(falta)}`}
          >
            {a.saldoEfetivo > 0 && <div style={{ width: largura(a.saldoEfetivo), background: 'var(--status-good)' }} />}
            {a.pedidosEmAberto > 0 && <div style={{ width: largura(a.pedidosEmAberto), background: 'var(--series-1)' }} />}
            {falta > 0 && (
              <div style={{
                width: largura(falta),
                background: 'repeating-linear-gradient(135deg, var(--status-critical) 0 4px, color-mix(in srgb, var(--status-critical) 35%, transparent) 4px 8px)',
              }} />
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular" style={{ color: 'var(--ink-secondary)' }}>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--status-good)' }} /> Saldo efetivo {formatQtd(a.saldoEfetivo)}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--series-1)' }} /> Pedidos {formatQtd(a.pedidosEmAberto)}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--status-critical)' }} /> Falta {formatQtd(falta)}</span>
            <span className="ml-auto font-bold" style={{ color: 'var(--ink-primary)' }}>Necessidade {formatQtd(a.necessidade)} {un}</span>
          </div>
        </div>
      )}

      {/* Fatos */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Fato
          rotulo={a.origem === 'MANUAL' ? 'Consumo/tramo (informado)' : 'Consumo/tramo'}
          valor={a.porTramo !== null ? `${fmt1(a.porTramo)} ${un}` : '—'}
          detalhe={a.periodo
            ? <>{formatQtd(a.periodo.consumo)} {un} ÷ {formatInt(a.periodo.tramos)} tramos ({formatDateBR(a.periodo.inicio)} a {formatDateBR(a.periodo.fim)}){a.origem === 'MANUAL' && a.porTramoCalculado !== null ? ` · calculado ${fmt1(a.porTramoCalculado)}` : ''}</>
            : 'Sem período com baixa e tramos.'}
        />
        <Fato
          rotulo="Saldo efetivo"
          valor={`${formatQtd(a.saldoEfetivo)} ${un}`}
          detalhe={a.consumoNaoBaixado > 0
            ? <>SAP {formatQtd(a.saldoSap)} − {formatQtd(a.consumoNaoBaixado)} de {formatInt(a.tramosSemBaixa)} tramos sem baixa desde {a.ultimaBaixa ? formatDateBR(a.ultimaBaixa) : '—'}</>
            : <>Igual ao saldo SAP (baixas em dia).</>}
        />
        <Fato
          rotulo="Autonomia"
          valor={a.autonomiaTramos !== null ? `${fmt1(a.autonomiaTramos)} tramos` : '—'}
          detalhe={a.dataEsgota ? <>sem pedido, acaba ~{formatDateBR(a.dataEsgota)}</> : 'sem ritmo de produção recente'}
        />
        <Fato
          rotulo="Ritmo de produção"
          valor={`${fmt1(a.ritmoTramosSemana)} tramos/sem.`}
          detalhe={<>últimas 8 semanas{a.ritmoTramosAnterior > 0 ? ` · antes ${fmt1(a.ritmoTramosAnterior)}` : ''}</>}
        />
        <Fato
          rotulo="Escopo"
          valor={`${formatInt(a.passados)} de ${formatInt(a.escopo)}`}
          detalhe={tipos.length > 0 ? <>faltam {tipos.map(([t, n]) => `${t} ${n}`).join(' · ')}</> : 'tramos já passaram'}
        />
        <Fato
          rotulo="Fim do escopo"
          valor={a.dataFimEscopo ? formatDateBR(a.dataFimEscopo) : '—'}
          detalhe="no ritmo das últimas 8 semanas"
        />
      </div>

      {(tramoGastaMais || produzAcelerou) && (
        <ul className="space-y-1.5">
          {tramoGastaMais && (
            <li className="flex items-start gap-2 rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--status-serious)', color: 'var(--ink-secondary)' }}>
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--status-serious)' }} aria-hidden="true" />
              <span>
                <strong style={{ color: 'var(--ink-primary)' }}>Cada tramo está gastando mais:</strong>{' '}
                {fmt1(a.porTramoRecente!)} {un}/tramo nas últimas 12 semanas, {fmt1(a.variacaoPorTramo!)}× o histórico.
                Perda, retrabalho ou tramo maior? A projeção usa o histórico.
              </span>
            </li>
          )}
          {produzAcelerou && (
            <li className="flex items-start gap-2 rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--status-warning)', color: 'var(--ink-secondary)' }}>
              <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--status-warning)' }} aria-hidden="true" />
              <span>
                <strong style={{ color: 'var(--ink-primary)' }}>Produção acelerou:</strong>{' '}
                {fmt1(a.ritmoTramosSemana)} tramos/sem. contra {fmt1(a.ritmoTramosAnterior)} nas 8 semanas anteriores. O consumo do material sobe junto.
              </span>
            </li>
          )}
        </ul>
      )}

      {a.meses.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setVerMeses(v => !v)}
            aria-expanded={verMeses}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold"
            style={{ color: 'var(--brand)' }}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${verMeses ? 'rotate-180' : ''}`} aria-hidden="true" />
            Consumo × tramos por mês
          </button>
          {verMeses && (
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr style={{ color: 'var(--ink-muted)' }}>
                  <th className="py-1 text-left text-[10px] font-black uppercase tracking-wider">Mês</th>
                  <th className="py-1 text-right text-[10px] font-black uppercase tracking-wider">Baixado ({un})</th>
                  <th className="py-1 text-right text-[10px] font-black uppercase tracking-wider">Tramos</th>
                  <th className="py-1 text-right text-[10px] font-black uppercase tracking-wider">{un}/tramo</th>
                </tr>
              </thead>
              <tbody>
                {a.meses.map(m => (
                  <tr key={m.mes} className="border-t tabular" style={{ borderColor: 'var(--hairline)' }}>
                    <td className="py-1 font-bold">{rotuloMes(m.mes)}</td>
                    <td className="py-1 text-right">{formatQtd(m.consumo)}</td>
                    <td className="py-1 text-right">{formatInt(m.tramos)}</td>
                    <td className="py-1 text-right">{m.tramos > 0 && m.consumo > 0 ? fmt1(m.consumo / m.tramos) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {verMeses && (
            <p className="mt-1.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              A baixa pode vir no fechamento do mês: a razão mês a mês oscila; o consumo por tramo usa o período inteiro.
            </p>
          )}
        </div>
      )}
    </article>
  );
}
