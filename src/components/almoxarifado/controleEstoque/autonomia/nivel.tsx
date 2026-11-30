/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cor, ícone e selo de cada nível de autonomia. Cor de status é reservada:
 * sempre acompanha ícone e rótulo, nunca sozinha.
 */

import React from 'react';
import { AlertOctagon, CheckCircle2, Clock, PackageX, PauseCircle, Truck, type LucideIcon } from 'lucide-react';
import { ROTULO_NIVEL, type NivelAutonomia } from '../../../../lib/autonomiaEstoque';

export const COR_NIVEL: Record<NivelAutonomia, string> = {
  ZERADO: 'var(--status-critical)',
  RUPTURA: 'var(--status-critical)',
  PEDIDO: 'var(--status-serious)',
  ATENCAO: 'var(--status-warning)',
  OK: 'var(--status-good)',
  PARADO: 'var(--ink-muted)',
};

export const ICONE_NIVEL: Record<NivelAutonomia, LucideIcon> = {
  ZERADO: PackageX,
  RUPTURA: AlertOctagon,
  PEDIDO: Truck,
  ATENCAO: Clock,
  OK: CheckCircle2,
  PARADO: PauseCircle,
};

export function SeloNivel({ nivel, curto = false }: { nivel: NivelAutonomia; curto?: boolean }) {
  const Icone = ICONE_NIVEL[nivel];
  const cor = COR_NIVEL[nivel];
  const rotulo = curto
    ? { ZERADO: 'Zerado', RUPTURA: 'Ruptura', PEDIDO: 'Depende do PO', ATENCAO: 'Atenção', OK: 'Coberto', PARADO: 'Parado' }[nivel]
    : ROTULO_NIVEL[nivel];
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide"
      style={{
        color: 'var(--ink-primary)',
        borderColor: `color-mix(in srgb, ${cor} 55%, transparent)`,
        background: `color-mix(in srgb, ${cor} 14%, transparent)`,
      }}
    >
      <Icone className="h-3 w-3 shrink-0" style={{ color: cor }} aria-hidden="true" />
      {rotulo}
    </span>
  );
}

const fmtDias = (d: number) => d.toLocaleString('pt-BR', { maximumFractionDigits: d < 10 ? 1 : 0 });

/** "12 d úteis" / "> 260 d" / "—". */
export function textoDias(dias: number | null, horizonte = 260): string {
  if (dias === null || !Number.isFinite(dias)) return '—';
  if (dias >= horizonte) return `> ${horizonte} d`;
  return `${fmtDias(dias)} d`;
}
