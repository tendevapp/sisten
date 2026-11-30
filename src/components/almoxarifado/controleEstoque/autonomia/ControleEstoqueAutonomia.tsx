/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Controle de Estoque › Autonomia — quanto tempo o estoque dura, onde o
 * consumo está acelerando e, para material ligado à produção, quanto falta
 * para os tramos que ainda vão passar pela etapa.
 *
 * Ordem da tela = ordem da decisão:
 *  1. Indicadores (clicáveis: filtram a pista);
 *  2. Ligados à produção — a necessidade até o fim do escopo;
 *  3. Mapa de risco — autonomia × aceleração, para achar o canto perigoso;
 *  4. Pista de autonomia — lista priorizada, um clique abre a projeção.
 *
 * Usa o mesmo recorte dos filtros da página. Regras em `lib/autonomiaEstoque.ts`.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { AlertCircle, Clock, Factory, Link2, PackageX, AlertOctagon, TrendingUp, Truck, Gauge } from 'lucide-react';
import type { ControleEstoqueAnalise } from '../../../../lib/controleEstoque';
import type { ControleEstoqueItem } from '../../../../types';
import {
  analisarAutonomia, analisarVinculo, densificar, estaAcelerando, prioridadeAutonomia, semanasCompletasConsumo,
  type AnaliseVinculo, type NivelAutonomia, type RitmoTramos, type SerieConsumoMaterial, type VinculoConsumo,
} from '../../../../lib/autonomiaEstoque';
import { buscarRitmoTramos, listarSeriesConsumo, listarVinculosConsumo } from '../../../../lib/autonomiaEstoqueApi';
import { isProjetoItem } from '../../../../lib/almoxarifado';
import { formatDateBR, formatInt } from '../../../../lib/format';
import KpiCard from '../../../charts/KpiCard';
import { TableEmpty } from '../../../ui/DataTable';
import PistaAutonomia, { LegendaPista, type LinhaPista } from './PistaAutonomia';
import MapaRiscoAutonomia from './MapaRiscoAutonomia';
import VinculoProducaoCard from './VinculoProducaoCard';
import VinculoProducaoModal from './VinculoProducaoModal';
import AutonomiaDetalheModal from './AutonomiaDetalheModal';
import { COR_NIVEL } from './nivel';

type Filtro = 'RISCO' | 'TODOS' | 'ACELERANDO' | NivelAutonomia;

interface Props {
  linhas: ControleEstoqueAnalise[];
  /** Todos os itens (sem filtro), para o formulário de vínculo. */
  itens: ControleEstoqueItem[];
  podeEditar: boolean;
  /** Último lançamento da MB51 — define a última semana completa. */
  ultimaDataMb51: string | null;
  onAbrirControle: (linha: ControleEstoqueAnalise) => void;
}

const POR_PAGINA = 50;
const RISCO: NivelAutonomia[] = ['ZERADO', 'RUPTURA', 'PEDIDO', 'ATENCAO'];

const chave = (material: string, centro: string) => `${material}|${centro}`;

export default function ControleEstoqueAutonomia({ linhas, itens, podeEditar, ultimaDataMb51, onAbrirControle }: Props) {
  const [series, setSeries] = useState<SerieConsumoMaterial[]>([]);
  const [ritmo, setRitmo] = useState<RitmoTramos>({});
  const [vinculos, setVinculos] = useState<VinculoConsumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [avisoRitmo, setAvisoRitmo] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('RISCO');
  const [incluirProjeto, setIncluirProjeto] = useState(false);
  const [limite, setLimite] = useState(POR_PAGINA);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<{ vinculo: VinculoConsumo | null } | null>(null);

  const carregar = useCallback(async () => {
    setLoading(true);
    setErro(null);
    setAvisoRitmo(null);
    try {
      // Ritmo e vínculos são complementares: sem eles a autonomia segue, só
      // os cartões de produção somem.
      const [s, r, v] = await Promise.all([
        listarSeriesConsumo(),
        buscarRitmoTramos().catch(e => { setAvisoRitmo(e instanceof Error ? e.message : 'Ritmo de tramos indisponível.'); return {} as RitmoTramos; }),
        listarVinculosConsumo().catch(() => [] as VinculoConsumo[]),
      ]);
      setSeries(s);
      setRitmo(r);
      setVinculos(v);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar a série de consumo.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  const hojeIso = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);
  const semanas = useMemo(() => semanasCompletasConsumo(series, ultimaDataMb51), [series, ultimaDataMb51]);
  const pontosPorChave = useMemo(() => {
    const m = new Map<string, SerieConsumoMaterial>();
    series.forEach(s => { m.set(chave(s.material, s.centro), s); if (!m.has(s.material)) m.set(s.material, s); });
    return m;
  }, [series]);
  const pontosDe = useCallback(
    (item: ControleEstoqueItem) => pontosPorChave.get(chave(item.material, item.centro))?.pontos ?? pontosPorChave.get(item.material)?.pontos ?? [],
    [pontosPorChave],
  );

  const analises = useMemo<(LinhaPista & { linha: ControleEstoqueAnalise })[]>(() => {
    if (semanas.length === 0) return [];
    return linhas
      .filter(l => incluirProjeto || !isProjetoItem(l.item.material))
      .map(l => ({
        linha: l,
        item: l.item,
        autonomia: analisarAutonomia(l.item, l.faixa, densificar(pontosDe(l.item), semanas), semanas, hojeIso),
      }));
  }, [linhas, semanas, pontosDe, hojeIso, incluirProjeto]);

  const contagem = useMemo(() => {
    const c: Record<NivelAutonomia, number> = { ZERADO: 0, RUPTURA: 0, PEDIDO: 0, ATENCAO: 0, OK: 0, PARADO: 0 };
    let acelerando = 0;
    analises.forEach(a => { c[a.autonomia.nivel] += 1; if (a.autonomia.nivel !== 'PARADO' && estaAcelerando(a.autonomia)) acelerando += 1; });
    return { ...c, acelerando, ativos: analises.length - c.PARADO };
  }, [analises]);

  const listadas = useMemo(() => analises
    .filter(a => {
      if (filtro === 'TODOS') return a.autonomia.nivel !== 'PARADO';
      if (filtro === 'RISCO') return RISCO.includes(a.autonomia.nivel) || (a.autonomia.nivel !== 'PARADO' && estaAcelerando(a.autonomia));
      if (filtro === 'ACELERANDO') return a.autonomia.nivel !== 'PARADO' && estaAcelerando(a.autonomia);
      return a.autonomia.nivel === filtro;
    })
    .sort((x, y) => prioridadeAutonomia(x.autonomia) - prioridadeAutonomia(y.autonomia)), [analises, filtro]);

  useEffect(() => { setLimite(POR_PAGINA); }, [filtro, linhas, incluirProjeto]);

  const escalaDias = useMemo(() => {
    const ciclos = analises.map(a => a.autonomia.cicloDias ?? 0).filter(v => v > 0).sort((a, b) => a - b);
    const ciclo = ciclos.length ? ciclos[Math.floor(ciclos.length / 2)] : 45;
    return Math.min(120, Math.max(60, Math.ceil((ciclo * 1.5) / 10) * 10));
  }, [analises]);

  const leadMapa = useMemo(() => {
    const leads = analises.map(a => a.autonomia.leadTimeDias ?? 0).filter(v => v > 0).sort((a, b) => a - b);
    return leads.length ? leads[Math.floor(leads.length / 2)] : 15;
  }, [analises]);

  /* Ligados à produção ------------------------------------------------- */

  const vinculadas = useMemo(() => {
    const porMaterial = new Map(linhas.map(l => [l.item.material, l] as const));
    return vinculos
      .map(v => {
        const linha = porMaterial.get(v.material);
        if (!linha) return null;
        return { linha, analise: analisarVinculo(v, linha.item, pontosDe(linha.item), ritmo[v.marco], hojeIso) };
      })
      .filter((x): x is { linha: ControleEstoqueAnalise; analise: AnaliseVinculo } => x !== null)
      .sort((a, b) => (b.analise.falta ?? 0) - (a.analise.falta ?? 0));
  }, [vinculos, linhas, pontosDe, ritmo, hojeIso]);

  const vinculoDoDetalhe = vinculadas.find(v => v.linha.item.material === detalhe)?.analise ?? null;
  const detalheLinha = detalhe ? analises.find(a => a.item.material === detalhe)
    ?? (() => {
      const l = linhas.find(x => x.item.material === detalhe);
      return l && semanas.length ? { linha: l, item: l.item, autonomia: analisarAutonomia(l.item, l.faixa, densificar(pontosDe(l.item), semanas), semanas, hojeIso) } : undefined;
    })()
    : undefined;

  const alternar = (f: Filtro) => setFiltro(atual => (atual === f ? 'RISCO' : f));

  if (erro) {
    return (
      <div className="flex items-center gap-3 rounded-xl border p-4 text-sm" role="alert" style={{ borderColor: 'var(--status-critical)', color: 'var(--ink-secondary)' }}>
        <AlertCircle className="h-5 w-5 shrink-0" style={{ color: 'var(--status-critical)' }} />
        <span>{erro}</span>
        <button type="button" onClick={() => void carregar()} className="ml-auto cursor-pointer text-xs font-bold" style={{ color: 'var(--brand)' }}>Tentar de novo</button>
      </div>
    );
  }

  const semanaFinal = semanas.at(-1);

  return (
    <div className="space-y-6">
      <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
        Consumo real = saída líquida dos depósitos de reposição (baixa 261/221/201 e transferência para fora; transferência entre depósitos de reposição não conta).
        Ritmo = maior entre as últimas 8 semanas e as 16 anteriores
        {semanaFinal && <> · última semana completa: {formatDateBR(semanaFinal)}</>}.
      </p>

      {/* 1. Indicadores */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="Zerados com consumo" value={contagem.ZERADO} icon={PackageX} accent={COR_NIVEL.ZERADO}
          share={contagem.ativos ? contagem.ZERADO / contagem.ativos : 0} detail="saldo zero e ainda saindo" onClick={() => alternar('ZERADO')} emphasize={filtro === 'ZERADO'} />
        <KpiCard label="Acaba antes da reposição" value={contagem.RUPTURA} icon={AlertOctagon} accent={COR_NIVEL.RUPTURA}
          share={contagem.ativos ? contagem.RUPTURA / contagem.ativos : 0} detail="nem com os pedidos cobre o lead time" onClick={() => alternar('RUPTURA')} emphasize={filtro === 'RUPTURA'} />
        <KpiCard label="Depende do pedido" value={contagem.PEDIDO} icon={Truck} accent={COR_NIVEL.PEDIDO}
          share={contagem.ativos ? contagem.PEDIDO / contagem.ativos : 0} detail="só não falta se o PO chegar na data" onClick={() => alternar('PEDIDO')} emphasize={filtro === 'PEDIDO'} />
        <KpiCard label="Abaixo do ciclo" value={contagem.ATENCAO} icon={Clock} accent={COR_NIVEL.ATENCAO}
          share={contagem.ativos ? contagem.ATENCAO / contagem.ativos : 0} detail="cobre o lead, não o intervalo" onClick={() => alternar('ATENCAO')} emphasize={filtro === 'ATENCAO'} />
        <KpiCard label="Consumo acelerando" value={contagem.acelerando} icon={TrendingUp} accent="var(--status-serious)"
          share={contagem.ativos ? contagem.acelerando / contagem.ativos : 0} detail="≥1,5× a base ou virada de tendência" onClick={() => alternar('ACELERANDO')} emphasize={filtro === 'ACELERANDO'} />
      </div>

      {/* 2. Ligados à produção */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black" style={{ color: 'var(--ink-primary)' }}>
              <Factory className="h-4 w-4" style={{ color: 'var(--brand)' }} aria-hidden="true" /> Ligados à produção
            </h3>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              Quanto falta para os tramos que ainda passam pelo marco: consumo por tramo × tramos restantes, contra saldo e pedidos.
            </p>
          </div>
          {podeEditar && (
            <button type="button" onClick={() => setEdicao({ vinculo: null })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
              style={{ borderColor: 'var(--hairline)', color: 'var(--ink-primary)', background: 'var(--surface-raised)' }}>
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> Vincular material
            </button>
          )}
        </div>
        {avisoRitmo && <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>Ritmo de tramos indisponível: {avisoRitmo}</p>}
        {loading ? (
          <div className="h-40 animate-pulse rounded-xl" style={{ background: 'var(--surface-sunken)' }} />
        ) : vinculadas.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-xs" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
            {vinculos.length > 0
              ? 'Os materiais vinculados estão fora do recorte dos filtros.'
              : 'Nenhum material ligado à produção. Vincule um consumível a um marco (ex.: arame de metalização × liberado para o Jato).'}
          </p>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {vinculadas.map(v => (
              <VinculoProducaoCard
                key={v.analise.vinculo.id}
                analise={v.analise}
                item={v.linha.item}
                onEditar={podeEditar ? () => setEdicao({ vinculo: v.analise.vinculo }) : undefined}
                onAbrirMaterial={() => setDetalhe(v.linha.item.material)}
              />
            ))}
          </div>
        )}
      </section>

      {/* 3. Mapa de risco */}
      {!loading && <MapaRiscoAutonomia linhas={analises} escalaDias={escalaDias} leadTimeDias={leadMapa} onSelecionar={setDetalhe} />}

      {/* 4. Pista */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black" style={{ color: 'var(--ink-primary)' }}>
              <Gauge className="h-4 w-4" style={{ color: 'var(--brand)' }} aria-hidden="true" /> Pista de autonomia
            </h3>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {filtro === 'RISCO' ? 'Em risco ou acelerando' : filtro === 'TODOS' ? 'Todos com consumo' : filtro === 'ACELERANDO' ? 'Consumo acelerando' : 'Filtrado pelo indicador'}
              {' · '}{formatInt(listadas.length)} de {formatInt(contagem.ativos)} materiais com consumo
              {contagem.PARADO > 0 && <> · {formatInt(contagem.PARADO)} sem saída recente fora da lista</>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
              <input type="checkbox" checked={incluirProjeto} onChange={e => setIncluirProjeto(e.target.checked)} />
              Incluir itens de projeto
            </label>
            <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Quais materiais listar" style={{ borderColor: 'var(--hairline)' }}>
              {(['RISCO', 'TODOS'] as Filtro[]).map(f => (
                <button key={f} type="button" onClick={() => setFiltro(f)} aria-pressed={filtro === f}
                  className="cursor-pointer rounded-md px-3 py-1 text-xs font-bold"
                  style={filtro === f ? { background: 'var(--brand)', color: 'var(--ink-inverse)' } : { color: 'var(--ink-secondary)' }}>
                  {f === 'RISCO' ? 'Em risco' : 'Todos'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <LegendaPista />
        {loading ? (
          <div className="h-64 animate-pulse rounded-xl" style={{ background: 'var(--surface-sunken)' }} />
        ) : listadas.length === 0 ? (
          <TableEmpty icon={Gauge} title="Nada neste filtro" hint="Troque o indicador ou mostre todos os materiais." />
        ) : (
          <>
            <PistaAutonomia linhas={listadas.slice(0, limite)} escalaDias={escalaDias} onSelecionar={setDetalhe} />
            {listadas.length > limite && (
              <button type="button" onClick={() => setLimite(l => l + POR_PAGINA)}
                className="w-full cursor-pointer rounded-lg border py-2 text-xs font-bold" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}>
                Mostrar mais {Math.min(POR_PAGINA, listadas.length - limite)} de {formatInt(listadas.length - limite)}
              </button>
            )}
          </>
        )}
      </section>

      {detalheLinha && (
        <AutonomiaDetalheModal
          item={detalheLinha.item}
          faixa={detalheLinha.linha.faixa}
          autonomia={detalheLinha.autonomia}
          vinculo={vinculoDoDetalhe}
          hojeIso={hojeIso}
          onClose={() => setDetalhe(null)}
          onAbrirControle={() => { const l = detalheLinha.linha; setDetalhe(null); onAbrirControle(l); }}
        />
      )}

      {edicao && podeEditar && (
        <VinculoProducaoModal
          vinculo={edicao.vinculo}
          itens={itens}
          materiaisVinculados={new Set(vinculos.map(v => v.material))}
          onClose={() => setEdicao(null)}
          onSaved={async () => { setEdicao(null); setVinculos(await listarVinculosConsumo().catch(() => vinculos)); }}
        />
      )}
    </div>
  );
}
