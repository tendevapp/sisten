/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal de configuracao e previa para exportacao do Pacote de Inventario por Duplas:
 *  1. Fichas de Contagem Cegas em PDF (para impressao e entrega em campo, sem saldo);
 *  2. Planilha Excel (.xlsx) no modelo INVENTARIO TEN + abas individuais das Fichas
 *     com saldo ZL0024, formulas automaticas de resultado e consolidacao.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  MapPin,
  Minus,
  Plus,
  Printer,
  Scale,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { EstoqueGiro, EstoqueItem, Profile } from '../../types';
import { formatDeposito, ordenarDepositos } from '../../lib/almoxarifado';
import {
  exportarPlanilhaInventarioFichas,
  type MetadadosExportacaoFichas,
} from '../../lib/exportInventarioFichasExcel';
import {
  chaveMaterial,
  depositoForaDoInventario,
  MAX_CONTAGENS,
  montarCandidatos,
  type HistoricoItem,
} from '../../lib/inventarioCiclico';
import type { InventarioRow } from '../../lib/inventarioCiclicoApi';
import {
  formatarHorasEstimadas,
  gerarCodigosDuplas,
  gerarPacoteFichasDuplas,
  type ItemExtraInventario,
  type ModoBalanceamentoDuplas,
} from '../../lib/inventarioFichasDuplas';
import {
  gerarInventarioFichasDuplasPdf,
  type PdfGerado,
} from '../../lib/pdfExport/exportInventarioFichasPdf';
import { hojeISO } from '../../lib/recebimentoAlmox';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../ui/Modal';
import PdfPreviewModal from '../ui/PdfPreviewModal';
import { useToast } from '../ui/Toast';

type EscopoGeral = 'com_saldo' | 'classe_a' | 'classe_ab' | 'nunca_contados' | 'toda_zl0024';

const ROTULO_ESCOPO_GERAL: Record<EscopoGeral, string> = {
  com_saldo: 'Todos os itens com saldo > 0',
  classe_a: 'Curva ABC — Somente Classe A (80%)',
  classe_ab: 'Curva ABC — Classes A e B (95%)',
  nunca_contados: 'Somente itens nunca contados (cobertura)',
  toda_zl0024: 'Toda a base ZL0024 (incluindo saldo zero)',
};

export interface ExportarFichasDuplasModalProps {
  user: Profile;
  estoque: EstoqueItem[];
  giro?: EstoqueGiro[];
  historico?: Map<string, HistoricoItem>;
  /** Quando aberto de dentro de um inventario existente, usa os itens dele como selecao. */
  inventario?: InventarioRow | null;
  posicoesExtras?: Map<string, string[]>;
  onClose: () => void;
}

export default function ExportarFichasDuplasModal({
  user,
  estoque,
  giro = [],
  historico,
  inventario = null,
  posicoesExtras,
  onClose,
}: ExportarFichasDuplasModalProps) {
  const toast = useToast();
  const [qtdDuplas, setQtdDuplas] = useState<number>(2);
  const [integrantes, setIntegrantes] = useState<string[]>(['', '']);
  const [mostrarNomes, setMostrarNomes] = useState<boolean>(false);
  const [modoBalanceamento, setModoBalanceamento] = useState<ModoBalanceamentoDuplas>('esforco');
  const [incluirTodaZlNaMaster, setIncluirTodaZlNaMaster] = useState<boolean>(true);
  const [preencherContagens, setPreencherContagens] = useState<boolean>(true);

  // Filtros exclusivos do modo direto pela ZL0024 (sem inventario especifico aberto)
  const [depositosSelecionados, setDepositosSelecionados] = useState<string[]>([]);
  const [escopoGeral, setEscopoGeral] = useState<EscopoGeral>('com_saldo');

  // Previa do PDF (todas as duplas ou uma dupla especifica)
  const [duplaPdfFiltro, setDuplaPdfFiltro] = useState<string>('TODAS');
  const [pdfAberto, setPdfAberto] = useState<boolean>(false);

  const alterarQtdDuplas = (novoValor: number) => {
    const v = Math.max(1, Math.min(20, Math.floor(novoValor || 1)));
    setQtdDuplas(v);
    setIntegrantes((atual) =>
      Array.from({ length: v }, (_, i) => atual[i] ?? ''),
    );
  };

  const atualizarIntegrante = (indice: number, texto: string) => {
    setIntegrantes((atual) => atual.map((v, i) => (i === indice ? texto : v)));
  };

  const depositosDisponiveis = useMemo(() => {
    const validos = new Set<string>();
    for (const e of estoque) {
      const dep = String(e.deposito ?? '').trim().padStart(4, '0');
      if (dep && dep !== '0000' && !depositoForaDoInventario(dep)) validos.add(dep);
    }
    return ordenarDepositos(validos);
  }, [estoque]);

  const alternarDeposito = (dep: string) => {
    setDepositosSelecionados((atual) =>
      atual.includes(dep) ? atual.filter((d) => d !== dep) : [...atual, dep].sort(),
    );
  };

  // Quando vem de um inventario especifico, preserva itens e contagens eventualmente ja lançadas
  const itensExtrasInventario = useMemo<ItemExtraInventario[] | undefined>(() => {
    if (!inventario) return undefined;
    return inventario.itens.map((it) => {
      const cont = [...it.contagens].sort((a, b) => a.numero - b.numero);
      const contagensIniciais = Array.from(
        { length: MAX_CONTAGENS },
        (_, n) => cont.find((c) => c.numero === n + 1)?.quantidade ?? null,
      );
      return {
        material: it.material,
        descricao: it.descricao,
        umb: it.unidade,
        deposito: it.deposito,
        classe: it.classe,
        marcador: 'X',
        contagensIniciais,
      };
    });
  }, [inventario]);

  const temContagensNoInventario = useMemo(
    () => Boolean(inventario?.itens.some((i) => i.contagens.length > 0)),
    [inventario],
  );

  // Calcula lista de materiais selecionados conforme origem (inventario aberto vs recorte ZL0024)
  const materiaisSelecionados = useMemo<string[] | undefined>(() => {
    if (inventario) {
      return inventario.itens.map((i) => i.material);
    }
    if (escopoGeral === 'toda_zl0024') return undefined;

    const candidatos = montarCandidatos(
      estoque,
      giro,
      giro.length > 0 ? 'consumo' : 'valor',
      depositosSelecionados,
    );

    if (escopoGeral === 'classe_a') {
      return candidatos.filter((c) => c.classe === 'A').map((c) => c.material);
    }
    if (escopoGeral === 'classe_ab') {
      return candidatos.filter((c) => c.classe === 'A' || c.classe === 'B').map((c) => c.material);
    }
    if (escopoGeral === 'nunca_contados') {
      return candidatos
        .filter((c) => !(historico?.has(chaveMaterial(c.material)) ?? false))
        .map((c) => c.material);
    }
    // 'com_saldo': tratado via apenasComSaldo ou filtro explícito de saldo > 0
    const somaPorMat = new Map<string, number>();
    for (const e of estoque) {
      const dep = String(e.deposito ?? '').trim().padStart(4, '0');
      if (!e.material || depositoForaDoInventario(dep)) continue;
      if (depositosSelecionados.length > 0 && !depositosSelecionados.includes(dep)) continue;
      const ch = chaveMaterial(String(e.material));
      somaPorMat.set(ch, (somaPorMat.get(ch) ?? 0) + (Number(e.quantidade) || 0));
    }
    return candidatos.filter((c) => (somaPorMat.get(c.chave) ?? 0) > 0).map((c) => c.material);
  }, [inventario, escopoGeral, estoque, giro, depositosSelecionados, historico]);

  const pacote = useMemo(
    () =>
      gerarPacoteFichasDuplas({
        estoque,
        quantidadeDuplas: qtdDuplas,
        integrantesPorDupla: integrantes,
        modoBalanceamento,
        depositosFiltro: inventario ? undefined : depositosSelecionados,
        apenasComSaldo: !inventario && escopoGeral === 'com_saldo' && !incluirTodaZlNaMaster,
        materiaisSelecionados,
        itensExtras: itensExtrasInventario,
        posicoesExtras,
        incluirNaoSelecionadosNaMaster: incluirTodaZlNaMaster,
      }),
    [
      estoque,
      qtdDuplas,
      integrantes,
      modoBalanceamento,
      inventario,
      depositosSelecionados,
      escopoGeral,
      incluirTodaZlNaMaster,
      materiaisSelecionados,
      itensExtrasInventario,
      posicoesExtras,
    ],
  );

  const metadados = useMemo<MetadadosExportacaoFichas>(
    () => ({
      codigoInventario: inventario?.codigo,
      data: inventario?.data ?? hojeISO(),
      responsavel: inventario?.criado_por_nome || user.name,
      observacao: inventario?.observacao ?? undefined,
      preencherContagensExistentes: preencherContagens,
    }),
    [inventario, user.name, preencherContagens],
  );

  const duplasConfig = useMemo(
    () => gerarCodigosDuplas(qtdDuplas, integrantes),
    [qtdDuplas, integrantes],
  );

  const baixarExcel = () => {
    if (pacote.totalSelecionados === 0) {
      toast.error('Nenhum item selecionado para gerar as fichas de contagem.');
      return;
    }
    try {
      const arquivo = exportarPlanilhaInventarioFichas(pacote, metadados);
      toast.success(`Planilha ${arquivo} gerada com ${pacote.fichas.length} ficha(s) e fórmulas.`);
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao gerar planilha do inventário.');
    }
  };

  const abrirPreviaPdf = (codigoDupla = 'TODAS') => {
    if (pacote.totalSelecionados === 0) {
      toast.error('Nenhum item selecionado para gerar o PDF das fichas.');
      return;
    }
    setDuplaPdfFiltro(codigoDupla);
    setPdfAberto(true);
  };

  const gerarPdfCallback = useCallback(async (): Promise<PdfGerado> => {
    const filtro = duplaPdfFiltro === 'TODAS' ? undefined : duplaPdfFiltro;
    return gerarInventarioFichasDuplasPdf(pacote, metadados, filtro);
  }, [pacote, metadados, duplaPdfFiltro]);

  const maiorCarga = Math.max(1, ...pacote.fichas.map((f) => f.cargaTotal));

  return (
    <>
      <Modal
        onClose={onClose}
        maxWidth="max-w-4xl"
        ariaLabel="Configurar fichas e planilha por duplas"
      >
        <ModalHeader onClose={onClose}>
          <span className="flex items-center gap-2">
            <Users className="h-5 w-5" style={{ color: 'var(--brand)' }} aria-hidden="true" />
            <span>
              Exportar Planilha e Fichas por Duplas
              {inventario ? ` · ${inventario.codigo}` : ' · Base ZL0024'}
            </span>
          </span>
        </ModalHeader>

        <ModalBody>
          <div className="space-y-5 text-xs" style={{ color: 'var(--ink-primary)' }}>
            {/* Configuracao principal: Quantidade de Duplas + Criterio de Equalizacao */}
            <section
              className="rounded-xl border p-4 space-y-4"
              style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="input-qtd-duplas"
                    className="block text-[11px] font-extrabold uppercase tracking-wide mb-1.5"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    Quantidade de Duplas de Contagem
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className="inline-flex items-center rounded-lg border"
                      style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}
                    >
                      <button
                        type="button"
                        onClick={() => alterarQtdDuplas(qtdDuplas - 1)}
                        disabled={qtdDuplas <= 1}
                        aria-label="Diminuir quantidade de duplas"
                        className="flex h-9 w-9 items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        id="input-qtd-duplas"
                        type="number"
                        min={1}
                        max={20}
                        value={qtdDuplas}
                        onChange={(e) => alterarQtdDuplas(Number(e.target.value))}
                        className="w-14 text-center text-sm font-extrabold tabular-nums bg-transparent focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => alterarQtdDuplas(qtdDuplas + 1)}
                        disabled={qtdDuplas >= 20}
                        aria-label="Aumentar quantidade de duplas"
                        className="flex h-9 w-9 items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1" role="group" aria-label="Atalhos de duplas">
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => alterarQtdDuplas(n)}
                          aria-pressed={qtdDuplas === n}
                          className="h-8 min-w-8 rounded-lg border px-2 text-xs font-extrabold tabular-nums cursor-pointer transition-colors"
                          style={
                            qtdDuplas === n
                              ? { background: 'var(--brand)', borderColor: 'var(--brand)', color: '#fff' }
                              : { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }
                          }
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <span
                    className="block text-[11px] font-extrabold uppercase tracking-wide mb-1.5"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    Equalização de Trabalho entre Duplas
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['esforco', 'Por esforço estimado', 'Pesa medição (KG/M/L) e endereços'],
                        ['itens', 'Por nº de itens', 'Mesma quantidade de linhas'],
                      ] as const
                    ).map(([modo, titulo, desc]) => {
                      const ativo = modoBalanceamento === modo;
                      return (
                        <button
                          key={modo}
                          type="button"
                          onClick={() => setModoBalanceamento(modo)}
                          aria-pressed={ativo}
                          className="rounded-lg border p-2 text-left cursor-pointer transition-colors"
                          style={
                            ativo
                              ? {
                                  borderColor: 'var(--brand)',
                                  background: 'color-mix(in srgb, var(--brand) 10%, transparent)',
                                }
                              : { borderColor: 'var(--hairline)' }
                          }
                        >
                          <span className="flex items-center gap-1.5 font-bold" style={{ color: 'var(--ink-primary)' }}>
                            <Scale className="h-3.5 w-3.5 shrink-0" style={{ color: ativo ? 'var(--brand)' : 'var(--ink-muted)' }} />
                            {titulo}
                          </span>
                          <span className="block text-[10px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                            {desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Nomes opcionais dos integrantes */}
              <div>
                <button
                  type="button"
                  onClick={() => setMostrarNomes((v) => !v)}
                  className="text-[11px] font-bold underline cursor-pointer"
                  style={{ color: 'var(--brand)' }}
                >
                  {mostrarNomes
                    ? 'Ocultar nomes dos integrantes das duplas'
                    : 'Identificar nomes dos integrantes de cada dupla (opcional)'}
                </button>

                {mostrarNomes && (
                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                    {duplasConfig.map((d, idx) => (
                      <label key={d.codigo} className="block">
                        <span className="block text-[10px] font-bold mb-0.5" style={{ color: 'var(--ink-muted)' }}>
                          Dupla {d.codigo}
                        </span>
                        <input
                          type="text"
                          value={integrantes[idx] ?? ''}
                          onChange={(e) => atualizarIntegrante(idx, e.target.value)}
                          placeholder="Ex.: João / Pedro"
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs font-medium focus:outline-2"
                          style={{
                            borderColor: 'var(--hairline)',
                            background: 'var(--surface-card)',
                            color: 'var(--ink-primary)',
                          }}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Escopo da selecao */}
            <section
              className="rounded-xl border p-4 space-y-3"
              style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide" style={{ color: 'var(--ink-secondary)' }}>
                  <Layers className="h-3.5 w-3.5" style={{ color: 'var(--brand)' }} />
                  Escopo dos Itens (Fonte: ZL0024)
                </span>
                <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                  {pacote.totalSelecionados} item(ns) nas fichas · ~{formatarHorasEstimadas(pacote.esforcoTotalMin)} estimadas
                </span>
              </div>

              {!inventario ? (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="select-escopo-zl"
                      className="block text-[11px] font-bold mb-1"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      Recorte para contagem
                    </label>
                    <select
                      id="select-escopo-zl"
                      value={escopoGeral}
                      onChange={(e) => setEscopoGeral(e.target.value as EscopoGeral)}
                      className="w-full rounded-lg border px-3 py-2 text-xs font-semibold"
                      style={{
                        borderColor: 'var(--hairline)',
                        background: 'var(--surface-card)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {(Object.keys(ROTULO_ESCOPO_GERAL) as EscopoGeral[]).map((op) => (
                        <option key={op} value={op}>
                          {ROTULO_ESCOPO_GERAL[op]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {depositosDisponiveis.length > 0 && (
                    <div>
                      <span className="block text-[11px] font-bold mb-1" style={{ color: 'var(--ink-muted)' }}>
                        Depósitos ({depositosSelecionados.length === 0 ? 'Todos os inventariáveis' : `${depositosSelecionados.length} selecionado(s)`})
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {depositosDisponiveis.map((dep) => {
                          const ativo = depositosSelecionados.includes(dep);
                          return (
                            <button
                              key={dep}
                              type="button"
                              onClick={() => alternarDeposito(dep)}
                              aria-pressed={ativo}
                              className="rounded-full border px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors"
                              style={
                                ativo
                                  ? { background: 'var(--brand)', borderColor: 'var(--brand)', color: '#fff' }
                                  : { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }
                              }
                            >
                              {formatDeposito(dep)}
                            </button>
                          );
                        })}
                        {depositosSelecionados.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setDepositosSelecionados([])}
                            className="px-2 py-1 text-[11px] font-bold underline cursor-pointer"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            Limpar
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  Usando os <strong>{inventario.itens.length} item(ns)</strong> selecionados no inventário{' '}
                  <strong className="font-mono">{inventario.codigo}</strong>.
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={incluirTodaZlNaMaster}
                    onChange={(e) => setIncluirTodaZlNaMaster(e.target.checked)}
                    className="h-4 w-4 rounded accent-sky-700"
                  />
                  <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    Manter todos os itens da ZL0024 na aba consolidada <strong>INVENTÁRIO TEN</strong> (marcando{' '}
                    <code className="font-mono font-bold">X</code> apenas nos selecionados, igual ao modelo padrão)
                  </span>
                </label>

                {temContagensNoInventario && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preencherContagens}
                      onChange={(e) => setPreencherContagens(e.target.checked)}
                      className="h-4 w-4 rounded accent-sky-700"
                    />
                    <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      Trazer na planilha as contagens já lançadas no aplicativo para este inventário
                    </span>
                  </label>
                )}
              </div>
            </section>

            {/* Previa em tempo real da divisao espacial e equalizacao */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold" style={{ color: 'var(--ink-primary)' }}>
                  <MapPin className="h-4 w-4" style={{ color: 'var(--status-good)' }} />
                  Divisão Otimizada das Fichas por Localização (Sem Colisão de Prateleira)
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--status-good)' }}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Blocos físicos isolados e carga balanceada
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {pacote.fichas.map((ficha) => {
                  const pctCarga = Math.round((ficha.cargaTotal / maiorCarga) * 100);
                  return (
                    <div
                      key={ficha.dupla.codigo}
                      className="rounded-xl border p-3 flex flex-col justify-between gap-2"
                      style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-extrabold text-xs" style={{ color: 'var(--ink-primary)' }}>
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-extrabold text-white"
                              style={{ background: 'var(--brand)' }}
                            >
                              {ficha.dupla.codigo}
                            </span>
                            {ficha.dupla.rotulo}
                          </span>
                          <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                            {ficha.totalItens} item(ns) · ~{formatarHorasEstimadas(ficha.esforcoEstimadoMin)}
                          </span>
                        </div>

                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ background: 'color-mix(in srgb, var(--ink-muted) 15%, transparent)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${Math.min(100, pctCarga)}%`, background: 'var(--brand)' }}
                          />
                        </div>

                        <p className="text-[11px] leading-snug line-clamp-2" style={{ color: 'var(--ink-secondary)' }} title={ficha.areasResumo}>
                          <strong>Roteiro:</strong> {ficha.areasResumo}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t" style={{ borderColor: 'var(--hairline)' }}>
                        <span className="text-[10px] font-semibold" style={{ color: 'var(--ink-muted)' }}>
                          {ficha.duplaRecontagem
                            ? `2ª Contagem cruzada → Dupla ${ficha.duplaRecontagem}`
                            : 'Dupla única'}
                        </span>
                        {ficha.totalItens > 0 && (
                          <button
                            type="button"
                            onClick={() => abrirPreviaPdf(ficha.dupla.codigo)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold underline cursor-pointer"
                            style={{ color: 'var(--brand)' }}
                          >
                            <Printer className="h-3 w-3" /> PDF Dupla {ficha.dupla.codigo}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Aviso operacional claro sobre Contagem Cega x Planilha com Saldo */}
            <div
              className="flex items-start gap-2.5 rounded-xl border p-3 text-[11px]"
              style={{
                borderColor: 'color-mix(in srgb, var(--status-serious) 40%, var(--hairline))',
                background: 'color-mix(in srgb, var(--status-serious) 8%, transparent)',
                color: 'var(--ink-secondary)',
              }}
            >
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--status-serious)' }} />
              <div>
                <strong style={{ color: 'var(--ink-primary)' }}>Fluxo de Contagem Cega e Digitação:</strong> Imprima o{' '}
                <strong>PDF das Fichas Cegas</strong> (sem saldo) para entregar às duplas em campo. Use a{' '}
                <strong>Planilha (.xlsx)</strong> no computador para digitar as contagens diretamente nas abas{' '}
                <code className="font-mono">Ficha Dupla A, B…</code> (mesma ordem do papel): ela já contém o saldo da
                ZL0024, indica o resultado (<code className="font-mono">OK</code> / <code className="font-mono">Ñ OK</code> / recontagem) e consolida tudo automaticamente na aba{' '}
                <code className="font-mono">INVENTÁRIO TEN</code>.
              </div>
            </div>
          </div>
        </ModalBody>

        <ModalFooter>
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border px-3.5 py-2 text-xs font-bold cursor-pointer"
              style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
            >
              Fechar
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => abrirPreviaPdf('TODAS')}
                disabled={pacote.totalSelecionados === 0}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ borderColor: 'var(--brand)', color: 'var(--brand)' }}
              >
                <FileText className="h-4 w-4" />
                Imprimir Fichas Cegas (PDF)
              </button>

              <button
                type="button"
                onClick={baixarExcel}
                disabled={pacote.totalSelecionados === 0}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ background: 'var(--brand)' }}
              >
                <FileSpreadsheet className="h-4 w-4" />
                <Download className="h-3.5 w-3.5" />
                Baixar Planilha (.xlsx c/ Saldo)
              </button>
            </div>
          </div>
        </ModalFooter>
      </Modal>

      {pdfAberto && (
        <PdfPreviewModal
          gerar={gerarPdfCallback}
          tituloPadrao={
            duplaPdfFiltro === 'TODAS'
              ? `Fichas de Contagem Cegas (${pacote.duplas.length} Duplas)`
              : `Ficha de Contagem Cega — Dupla ${duplaPdfFiltro}`
          }
          onClose={() => setPdfAberto(false)}
          acoesExtras={
            <select
              value={duplaPdfFiltro}
              onChange={(e) => setDuplaPdfFiltro(e.target.value)}
              aria-label="Filtrar ficha por dupla no PDF"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="TODAS">Todas as duplas ({pacote.duplas.length})</option>
              {pacote.fichas
                .filter((f) => f.totalItens > 0)
                .map((f) => (
                  <option key={f.dupla.codigo} value={f.dupla.codigo}>
                    Somente {f.dupla.rotulo} ({f.totalItens} itens)
                  </option>
                ))}
            </select>
          }
        />
      )}
    </>
  );
}
