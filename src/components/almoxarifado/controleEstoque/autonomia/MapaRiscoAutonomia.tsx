/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Mapa de risco — autonomia (x, dias úteis com pedidos) × aceleração do
 * consumo (y, média das últimas 8 semanas ÷ 16 anteriores). O canto de cima à
 * esquerda é o que pede ação já: dura pouco e está saindo cada vez mais.
 *
 * Duas grandezas, dois eixos de verdade (é dispersão, não eixo duplo). Só
 * entram materiais com base confiável para a razão (ver alertaConsumo.ts).
 * Valores além da escala ficam presos na borda, para o ponto não sumir.
 */

import React from 'react';
import { CartesianGrid, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Crosshair } from 'lucide-react';
import { ROTULO_NIVEL, type NivelAutonomia } from '../../../../lib/autonomiaEstoque';
import { formatQtd } from '../../../../lib/almoxarifado';
import { useChartConfig } from '../../../charts/chartDefaults';
import ChartCard from '../../../charts/ChartCard';
import ChartTooltip from '../../../charts/ChartTooltip';
import type { LinhaPista } from './PistaAutonomia';
import { COR_NIVEL, textoDias } from './nivel';

interface Props {
  linhas: LinhaPista[];
  escalaDias: number;
  leadTimeDias: number;
  onSelecionar: (material: string) => void;
}

const Y_MAX = 4;

interface Ponto {
  x: number;
  y: number;
  material: string;
  descricao: string;
  nivel: NivelAutonomia;
  dias: number | null;
  variacao: number;
  ritmo: number;
  umb: string;
}

function Dica({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as Ponto;
  return (
    <ChartTooltip
      title={p.material}
      subtitle={p.descricao}
      rows={[
        { label: 'Situação', value: ROTULO_NIVEL[p.nivel], color: COR_NIVEL[p.nivel] },
        { label: 'Autonomia c/ pedidos', value: textoDias(p.dias) },
        { label: 'Consumo recente', value: `${p.variacao.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}× a base` },
        { label: 'Ritmo', value: `${formatQtd(p.ritmo)} ${p.umb}/sem.` },
      ]}
      footer="Clique para ver a projeção."
    />
  );
}

export default function MapaRiscoAutonomia({ linhas, escalaDias, leadTimeDias, onSelecionar }: Props) {
  const c = useChartConfig();
  const pontos: Ponto[] = linhas
    .filter(l => l.autonomia.analise.variacao !== null && l.autonomia.nivel !== 'PARADO')
    .map(({ item, autonomia: a }) => {
      const dias = a.autonomiaComPedidosDias ?? a.autonomiaDias;
      return {
        x: Math.min(dias ?? escalaDias, escalaDias),
        y: Math.min(a.analise.variacao ?? 0, Y_MAX),
        material: item.material,
        descricao: item.descricao ?? '',
        nivel: a.nivel,
        dias,
        variacao: a.analise.variacao ?? 0,
        ritmo: a.ritmoSemana,
        umb: item.umb ?? '',
      };
    });

  // Um <Scatter> por nível: a legenda e a ordem de desenho (grave por cima) saem disso.
  const niveis: NivelAutonomia[] = ['OK', 'ATENCAO', 'PEDIDO', 'RUPTURA', 'ZERADO'];

  return (
    <ChartCard
      title="Mapa de risco: autonomia × aceleração"
      icon={Crosshair}
      description={`${pontos.length} materiais com histórico para comparar. Em cima e à esquerda: dura pouco e está saindo cada vez mais.`}
      height={340}
      empty={pontos.length === 0}
      emptyMessage="Nenhum material com histórico suficiente neste recorte."
      footer={
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
          {niveis.slice().reverse().map(n => (
            <span key={n} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: COR_NIVEL[n] }} /> {ROTULO_NIVEL[n]}
            </span>
          ))}
        </div>
      }
    >
      <ResponsiveContainer width="100%" height={340}>
        <ScatterChart margin={{ top: 12, right: 16, left: 0, bottom: 16 }}>
          <CartesianGrid {...c.grid} />
          <ReferenceArea x1={0} x2={Math.min(leadTimeDias, escalaDias)} y1={1.5} y2={Y_MAX} fill="var(--status-critical)" fillOpacity={0.07} stroke="none" />
          <XAxis
            type="number"
            dataKey="x"
            domain={[0, escalaDias]}
            {...c.xAxis}
            tick={{ fontSize: 11, fill: c.tokens.label }}
            tickFormatter={(v: number) => (v >= escalaDias ? `${v}+` : String(v))}
            label={{ value: 'Autonomia com pedidos (dias úteis)', position: 'insideBottom', offset: -10, fontSize: 11, fill: c.tokens.inkMuted }}
          />
          <YAxis
            type="number"
            dataKey="y"
            domain={[0, Y_MAX]}
            {...c.yAxis}
            width={44}
            tickFormatter={(v: number) => `${v}×`}
          />
          <ReferenceLine x={leadTimeDias} stroke={c.tokens.inkPrimary} strokeWidth={1.5}
            label={{ value: 'lead time', position: 'insideTopRight', fontSize: 10, fill: c.tokens.inkSecondary }} />
          <ReferenceLine y={1} stroke={c.tokens.inkMuted} strokeDasharray="3 3" />
          <ReferenceLine y={1.5} stroke="var(--status-serious)" strokeDasharray="4 3"
            label={{ value: 'aumento (1,5×)', position: 'insideTopLeft', fontSize: 10, fill: c.tokens.inkSecondary }} />
          <Tooltip content={<Dica />} cursor={{ strokeDasharray: '3 3', stroke: c.tokens.axis }} />
          {niveis.map(n => (
            <Scatter
              key={n}
              data={pontos.filter(p => p.nivel === n)}
              fill={COR_NIVEL[n]}
              isAnimationActive={false}
              onClick={(d: any) => { const m = d?.payload?.material ?? d?.material; if (m) onSelecionar(m); }}
              shape={(props: any) => (
                <circle cx={props.cx} cy={props.cy} r={5.5} fill={COR_NIVEL[n]} stroke={c.tokens.surface} strokeWidth={2} style={{ cursor: 'pointer' }} />
              )}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
