/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Detalhe da autonomia de um material: por que está no nível em que está.
 *  - Consumo semanal (24 semanas completas) com a média da base e a recente;
 *  - Saldo projetado: ritmo atual descontado semana a semana, pedidos somados
 *    na semana da remessa, com o mínimo e a semana do lead time marcados.
 * Cada gráfico tem um eixo só; os números exatos vão no tooltip e nos fatos.
 */

import React, { useMemo } from 'react';
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { CalendarClock, ExternalLink, LineChart as IconeLinha, BarChart3 } from 'lucide-react';
import type { AnaliseVinculo, AutonomiaMaterial } from '../../../../lib/autonomiaEstoque';
import { EXPLICA_NIVEL, projetarSaldo, somarDiasUteis } from '../../../../lib/autonomiaEstoque';
import { SEMANAS_RECENTES } from '../../../../lib/alertaConsumo';
import { inicioDaSemana, rotuloSemana, intervaloSemana } from '../../../../lib/consumoSemanal';
import type { ControleEstoqueItem } from '../../../../types';
import type { FaixaPlanilha } from '../../../../lib/controleEstoque';
import { formatQtd } from '../../../../lib/almoxarifado';
import { formatDateBR } from '../../../../lib/format';
import { useChartConfig } from '../../../charts/chartDefaults';
import ChartCard from '../../../charts/ChartCard';
import ChartTooltip from '../../../charts/ChartTooltip';
import Modal, { ModalBody, ModalHeader } from '../../../ui/Modal';
import { SeloNivel, textoDias } from './nivel';

interface Props {
  item: ControleEstoqueItem;
  faixa: FaixaPlanilha;
  autonomia: AutonomiaMaterial;
  vinculo?: AnaliseVinculo | null;
  hojeIso: string;
  onClose: () => void;
  onAbrirControle: () => void;
}

function Fato({ rotulo, valor, detalhe }: { rotulo: string; valor: React.ReactNode; detalhe?: React.ReactNode }) {
  return (
    <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-raised)' }}>
      <p className="text-[10px] font-black uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>{rotulo}</p>
      <p className="mt-0.5 text-sm font-black tabular" style={{ color: 'var(--ink-primary)' }}>{valor}</p>
      {detalhe && <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>{detalhe}</p>}
    </div>
  );
}

export default function AutonomiaDetalheModal({ item, faixa, autonomia: a, vinculo, hojeIso, onClose, onAbrirControle }: Props) {
  const c = useChartConfig();
  const un = item.umb ?? '';
  // Com vínculo, a projeção parte do saldo efetivo (desconta o que já foi gasto e não baixado).
  const saldoInicial = vinculo ? vinculo.saldoEfetivo : a.saldo;
  const ritmoProjecao = vinculo && vinculo.porTramo !== null && vinculo.ritmoTramosSemana > 0
    ? vinculo.porTramo * vinculo.ritmoTramosSemana
    : a.ritmoSemana;

  const consumo = useMemo(() => a.semanasJanela.map((s, i) => ({
    semana: s, rotulo: rotuloSemana(s), intervalo: intervaloSemana(s), consumo: a.janela[i] ?? 0,
  })), [a]);
  const inicioRecente = a.semanasJanela.length >= SEMANAS_RECENTES ? a.semanasJanela[a.semanasJanela.length - SEMANAS_RECENTES] : null;

  const projecao = useMemo(() => projetarSaldo(saldoInicial, ritmoProjecao, a.chegadas, hojeIso, 26)
    .map(p => ({ ...p, rotulo: rotuloSemana(p.semana), intervalo: intervaloSemana(p.semana) })), [saldoInicial, ritmoProjecao, a.chegadas, hojeIso]);
  const semanaLead = a.leadTimeDias !== null ? rotuloSemana(inicioDaSemana(somarDiasUteis(hojeIso, a.leadTimeDias))) : null;
  const minimo = faixa.estoqueMinimo;

  return (
    <Modal onClose={onClose} maxWidth="max-w-5xl" ariaLabel={`Autonomia de ${item.material}`}>
      <ModalHeader onClose={onClose}>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-black" style={{ color: 'var(--ink-primary)' }}>{item.material}</span>
            <SeloNivel nivel={a.nivel} />
          </p>
          <p className="truncate text-xs" style={{ color: 'var(--ink-muted)' }}>{item.descricao}</p>
        </div>
      </ModalHeader>
      <ModalBody className="space-y-4">
        <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>{EXPLICA_NIVEL[a.nivel]}</p>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Fato rotulo="Saldo (reposição)" valor={`${formatQtd(a.saldo)} ${un}`} detalhe={vinculo && vinculo.consumoNaoBaixado > 0 ? `efetivo ${formatQtd(vinculo.saldoEfetivo)}` : undefined} />
          <Fato rotulo="Ritmo usado" valor={`${formatQtd(a.ritmoSemana)} ${un}/sem.`} detalhe={`base ${formatQtd(a.analise.mediaBase)} · recente ${formatQtd(a.analise.mediaRecente)}`} />
          <Fato rotulo="Autonomia" valor={textoDias(a.autonomiaDias)} detalhe={a.dataRuptura ? `zera ~${formatDateBR(a.dataRuptura)}` : 'dias úteis, só o saldo'} />
          <Fato rotulo="Com pedidos" valor={textoDias(a.autonomiaComPedidosDias)} detalhe={a.dataRupturaComPedidos ? `zera ~${formatDateBR(a.dataRupturaComPedidos)}` : `${a.chegadas.length} entrega(s) em aberto`} />
          <Fato rotulo="Lead time" valor={a.leadTimeDias !== null ? `${a.leadTimeDias} d` : '—'} detalhe={a.cicloDias !== null ? `ciclo ${a.cicloDias} d` : undefined} />
          <Fato rotulo="Mínimo da faixa" valor={minimo !== null ? `${formatQtd(minimo)} ${un}` : '—'} detalhe={a.analise.minimoSugerido !== null ? `no ritmo atual: ${formatQtd(a.analise.minimoSugerido)}` : undefined} />
        </div>

        {a.analise.alertas.length > 0 && (
          <ul className="space-y-1">
            {a.analise.alertas.map(al => (
              <li key={al.tipo} className="rounded-lg border px-3 py-2 text-xs" style={{
                borderColor: al.grau === 'CRITICO' ? 'var(--status-critical)' : 'var(--status-warning)', color: 'var(--ink-secondary)',
              }}>
                {al.motivo}
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard title="Consumo por semana" icon={BarChart3} height={260}
            description={`Saída líquida dos depósitos de reposição, ${a.semanasJanela.length} semanas completas.`}
            empty={consumo.length === 0} emptyMessage="Sem série semanal.">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={consumo} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid {...c.grid} />
                <XAxis dataKey="rotulo" {...c.xAxis} tick={{ fontSize: 10, fill: c.tokens.labelStrong, fontWeight: 600 }} interval={2} />
                <YAxis {...c.yAxis} width={56} tickFormatter={(v: number) => formatQtd(v)} />
                <Tooltip cursor={c.cursor} content={({ active, payload }: any) => active && payload?.length ? (
                  <ChartTooltip title={payload[0].payload.rotulo} subtitle={payload[0].payload.intervalo}
                    rows={[{ label: 'Consumo', value: `${formatQtd(payload[0].payload.consumo)} ${un}`, color: c.tokens.series[0] }]} />
                ) : null} />
                <Bar dataKey="consumo" fill={c.tokens.series[0]} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                {a.analise.mediaBase > 0 && (
                  <ReferenceLine y={a.analise.mediaBase} stroke={c.tokens.inkMuted} strokeDasharray="4 3"
                    label={{ value: `base ${formatQtd(a.analise.mediaBase)}`, position: 'insideTopLeft', fontSize: 10, fill: c.tokens.inkSecondary }} />
                )}
                {a.analise.mediaRecente > 0 && (
                  <ReferenceLine y={a.analise.mediaRecente} stroke="var(--status-serious)" strokeWidth={2}
                    label={{ value: `recente ${formatQtd(a.analise.mediaRecente)}`, position: 'insideTopRight', fontSize: 10, fill: c.tokens.inkSecondary }} />
                )}
                {inicioRecente && <ReferenceLine x={rotuloSemana(inicioRecente)} stroke={c.tokens.axis} strokeDasharray="2 3" />}
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Saldo projetado" icon={IconeLinha} height={260}
            description={vinculo && vinculo.porTramo !== null && vinculo.ritmoTramosSemana > 0
              ? `Ritmo da produção: ${formatQtd(ritmoProjecao)} ${un}/sem. (${vinculo.ritmoTramosSemana.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} tramos × ${formatQtd(vinculo.porTramo)}). Pedidos na semana da remessa.`
              : `Ritmo de ${formatQtd(ritmoProjecao)} ${un}/sem.; pedidos somados na semana da remessa (atrasado entra agora).`}
            empty={ritmoProjecao <= 0} emptyMessage="Sem consumo recente para projetar.">
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={projecao} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid {...c.grid} />
                <XAxis dataKey="rotulo" {...c.xAxis} tick={{ fontSize: 10, fill: c.tokens.labelStrong, fontWeight: 600 }} interval={3} />
                <YAxis {...c.yAxis} width={56} tickFormatter={(v: number) => formatQtd(v)} />
                <Tooltip cursor={{ stroke: c.tokens.axis }} content={({ active, payload }: any) => active && payload?.length ? (
                  <ChartTooltip title={payload[0].payload.rotulo} subtitle={payload[0].payload.intervalo}
                    rows={[
                      { label: 'Saldo projetado', value: `${formatQtd(payload[0].payload.saldo)} ${un}`, color: c.tokens.series[0] },
                      ...(payload[0].payload.chegada > 0 ? [{ label: 'Chegada de pedido', value: `+${formatQtd(payload[0].payload.chegada)} ${un}` }] : []),
                    ]} />
                ) : null} />
                <ReferenceLine y={0} stroke="var(--status-critical)" strokeWidth={1.5} />
                {minimo !== null && minimo > 0 && (
                  <ReferenceLine y={minimo} stroke="var(--status-warning)" strokeDasharray="4 3"
                    label={{ value: 'mínimo', position: 'insideTopRight', fontSize: 10, fill: c.tokens.inkSecondary }} />
                )}
                {semanaLead && projecao.some(p => p.rotulo === semanaLead) && (
                  <ReferenceLine x={semanaLead} stroke={c.tokens.inkPrimary}
                    label={{ value: 'compra nova chega', position: 'insideTopLeft', fontSize: 10, fill: c.tokens.inkSecondary }} />
                )}
                <Line type="stepAfter" dataKey="saldo" stroke={c.tokens.series[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>

        {a.chegadas.length > 0 && (
          <section>
            <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" style={{ color: 'var(--ink-primary)' }}>
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Pedidos em aberto
            </h3>
            <ul className="divide-y rounded-lg border text-xs" style={{ borderColor: 'var(--hairline)' }}>
              {a.chegadas.map((ch, i) => (
                <li key={`${ch.pedido}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2 tabular" style={{ borderColor: 'var(--hairline)' }}>
                  <span className="font-mono font-bold">{ch.pedido ?? 'Sem detalhe na lista'}</span>
                  <span style={{ color: ch.atrasado ? 'var(--ink-primary)' : 'var(--ink-muted)' }}>
                    {ch.data ? `remessa ${formatDateBR(ch.data)}` : 'sem data'}{ch.atrasado ? ' · atrasado' : ''}
                  </span>
                  <span className="font-bold">{formatQtd(ch.quantidade)} {un}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <button type="button" onClick={onAbrirControle} className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--brand)' }}>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Memória da faixa, RMs e pedidos deste material
        </button>
      </ModalBody>
    </Modal>
  );
}
