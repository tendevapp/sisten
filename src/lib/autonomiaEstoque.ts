/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Controle de Estoque › Autonomia — regras puras.
 *
 * Duas perguntas, duas réguas:
 *
 * 1. **Quanto tempo o estoque dura?** (todo material com consumo). O ritmo vem
 *    da série semanal de consumo real (`vw_almox_consumo_semanal`: saída
 *    líquida dos depósitos de reposição; transferência entre eles soma zero).
 *    Tendência, aumento e pico reaproveitam `analisarConsumo` (8 × 16
 *    semanas, ver o porquê em `alertaConsumo.ts`). A autonomia anda dia útil
 *    a dia útil somando os pedidos em aberto na data de remessa — assim dá
 *    para dizer se o pedido chega antes de o saldo acabar.
 *
 * 2. **Quanto falta para terminar a obra?** (material ligado a um marco de
 *    produção, ex.: arame de metalização × "liberado para Jato"). O consumo
 *    por tramo sai do próprio histórico — consumo ÷ tramos que passaram pelo
 *    marco no mesmo período — e multiplica os tramos que ainda vão passar.
 *
 *    A baixa no SAP pode vir atrasada: o arame sai do 0105 por 261 só no
 *    fechamento do mês. Os tramos que passaram pelo marco depois da última
 *    baixa já gastaram material que o SAP ainda mostra em estoque; esse
 *    "consumo ainda não baixado" sai do saldo antes de calcular a autonomia.
 */

import { analisarConsumo, DIAS_UTEIS_SEMANA, type AnaliseConsumo } from './alertaConsumo';
import { inicioDaSemana, semanasDoPeriodo } from './consumoSemanal';
import type { ControleEstoqueItem } from '../types';
import type { FaixaPlanilha } from './controleEstoque';

/* ------------------------------------------------------------------ */
/* Tipos                                                               */
/* ------------------------------------------------------------------ */

export type MarcoProducao = 'inicio' | 'liberado_nav02' | 'liberado_jato' | 'liberado_patio' | 'expedido';

export const MARCOS_PRODUCAO: MarcoProducao[] = ['inicio', 'liberado_nav02', 'liberado_jato', 'liberado_patio', 'expedido'];

export const ROTULO_MARCO: Record<MarcoProducao, string> = {
  inicio: 'Início do tramo',
  liberado_nav02: 'Liberado para a Nave 2',
  liberado_jato: 'Liberado para o Jato',
  liberado_patio: 'Liberado para o Pátio',
  expedido: 'Expedido',
};

/** Série semanal esparsa como vem do banco: [início da semana, consumo]. */
export type PontoSemanaBanco = [string, number];

export interface SerieConsumoMaterial {
  material: string;
  centro: string;
  pontos: PontoSemanaBanco[];
}

export interface RitmoMarco {
  escopo: number;
  passados: number;
  restantes: number;
  restantesPorTipo: Record<string, number>;
  /** Tramos que passaram pelo marco, por semana (esparso). */
  semanas: PontoSemanaBanco[];
}

export type RitmoTramos = Partial<Record<MarcoProducao, RitmoMarco>>;

export interface VinculoConsumo {
  id: string;
  material: string;
  marco: MarcoProducao;
  /** Digitado; nulo = calculado pelo histórico. */
  consumo_por_tramo: number | null;
  observacao: string | null;
  ativo: boolean;
  updated_at?: string | null;
}

/** Do mais grave ao mais tranquilo. */
export type NivelAutonomia = 'ZERADO' | 'RUPTURA' | 'PEDIDO' | 'ATENCAO' | 'OK' | 'PARADO';

export const ORDEM_NIVEL: NivelAutonomia[] = ['ZERADO', 'RUPTURA', 'PEDIDO', 'ATENCAO', 'OK', 'PARADO'];

export const ROTULO_NIVEL: Record<NivelAutonomia, string> = {
  ZERADO: 'Zerado com consumo',
  RUPTURA: 'Acaba antes da reposição',
  PEDIDO: 'Depende do pedido chegar',
  ATENCAO: 'Abaixo do ciclo de compra',
  OK: 'Coberto',
  PARADO: 'Sem consumo recente',
};

export const EXPLICA_NIVEL: Record<NivelAutonomia, string> = {
  ZERADO: 'Saldo zero e o material continua saindo.',
  RUPTURA: 'No ritmo atual o saldo, somado aos pedidos em aberto, acaba antes de uma compra nova chegar (lead time).',
  PEDIDO: 'O saldo sozinho não cobre o lead time; só não falta se o pedido em aberto chegar na data.',
  ATENCAO: 'Cobre o lead time, mas não o ciclo inteiro (lead time + intervalo de compra).',
  OK: 'Cobre o ciclo de compra inteiro.',
  PARADO: 'Nenhuma saída nas últimas 8 semanas completas.',
};

export interface ChegadaPedido {
  data: string | null;
  quantidade: number;
  pedido: string | null;
  atrasado: boolean;
}

export interface AutonomiaMaterial {
  material: string;
  analise: AnaliseConsumo;
  /** Ritmo usado (unid./semana) — o maior entre recente e base. */
  ritmoSemana: number;
  consumoDiaUtil: number;
  saldo: number;
  /** Dias úteis que o saldo dura sem nenhuma entrada. */
  autonomiaDias: number | null;
  /** Dias úteis até zerar contando os pedidos nas datas de remessa (teto `HORIZONTE_DIAS`). */
  autonomiaComPedidosDias: number | null;
  dataRuptura: string | null;
  dataRupturaComPedidos: string | null;
  chegadas: ChegadaPedido[];
  quantidadeAtrasada: number;
  leadTimeDias: number | null;
  cicloDias: number | null;
  nivel: NivelAutonomia;
  /** Série das últimas semanas completas (base + recente), para sparkline e gráfico. */
  janela: number[];
  semanasJanela: string[];
}

/** Projeção não passa de um ano útil: além disso o número só serve para ordenar. */
export const HORIZONTE_DIAS = 260;
const SEMANAS_JANELA = 24;

/* ------------------------------------------------------------------ */
/* Datas                                                               */
/* ------------------------------------------------------------------ */

const ehDiaUtil = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;
const paraData = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
const paraIso = (d: Date) => d.toISOString().slice(0, 10);

/** Soma `n` dias úteis a `iso` (seg–sex). */
export function somarDiasUteis(iso: string, n: number): string {
  const d = paraData(iso);
  let restantes = Math.max(0, Math.floor(n));
  while (restantes > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (ehDiaUtil(d)) restantes -= 1;
  }
  return paraIso(d);
}

/** Dias úteis entre duas datas (exclusivo no início, inclusivo no fim); 0 se fim ≤ início. */
export function diasUteisEntre(inicioIso: string, fimIso: string): number {
  const d = paraData(inicioIso);
  const fim = paraData(fimIso);
  let n = 0;
  while (d < fim) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (ehDiaUtil(d)) n += 1;
  }
  return n;
}

export function somarSemanas(iso: string, semanas: number): string {
  const d = paraData(iso);
  d.setUTCDate(d.getUTCDate() + Math.round(semanas * 7));
  return paraIso(d);
}

/* ------------------------------------------------------------------ */
/* Séries                                                              */
/* ------------------------------------------------------------------ */

/** Série densa alinhada a `semanas` (semana sem lançamento = 0). */
export function densificar(pontos: PontoSemanaBanco[], semanas: string[]): number[] {
  const mapa = new Map<string, number>();
  pontos.forEach(([s, v]) => mapa.set(inicioDaSemana(s), (mapa.get(inicioDaSemana(s)) ?? 0) + Number(v)));
  return semanas.map(s => mapa.get(s) ?? 0);
}

/**
 * Semanas completas de consumo: da primeira semana com dado até a última que
 * terminou (domingo) dentro da base MB51. A semana da última importação pela
 * metade puxaria a média recente para baixo.
 */
export function semanasCompletasConsumo(series: SerieConsumoMaterial[], ultimaDataMb51: string | null): string[] {
  if (!ultimaDataMb51) return [];
  let primeira: string | null = null;
  series.forEach(s => s.pontos.forEach(([semana]) => { if (!primeira || semana < primeira) primeira = semana; }));
  if (!primeira) return [];
  const domingo = paraData(ultimaDataMb51).getUTCDay() === 0;
  const ultimaSemana = inicioDaSemana(ultimaDataMb51);
  const fim = domingo ? ultimaSemana : somarSemanas(ultimaSemana, -1);
  if (fim < primeira) return [];
  return semanasDoPeriodo(primeira, fim);
}

/* ------------------------------------------------------------------ */
/* Autonomia de um material                                            */
/* ------------------------------------------------------------------ */

/** Pedidos em aberto com data de chegada; o que a lista não detalha entra sem data. */
export function chegadasDoItem(item: ControleEstoqueItem, hojeIso: string): ChegadaPedido[] {
  const listados = item.pedidos
    .filter(p => (p.quantidade_pendente ?? 0) > 0)
    .map(p => ({
      data: p.remessa_prevista ? p.remessa_prevista.slice(0, 10) : null,
      quantidade: p.quantidade_pendente,
      pedido: p.pedido,
      atrasado: !!p.remessa_prevista && p.remessa_prevista.slice(0, 10) < hojeIso,
    }));
  const somaListada = listados.reduce((s, p) => s + p.quantidade, 0);
  const resto = Math.max(0, (item.po_quantidade_pendente ?? 0) - somaListada);
  if (resto > 0.0001) listados.push({ data: null, quantidade: resto, pedido: null, atrasado: false });
  return listados.sort((a, b) => (a.data ?? '9999').localeCompare(b.data ?? '9999'));
}

/**
 * Dias úteis até o saldo zerar, somando cada pedido na data de remessa.
 * Pedido atrasado ou sem data entra "hoje" — é a hipótese otimista; o nível
 * PEDIDO avisa que a cobertura depende dele.
 */
export function simularAutonomia(
  saldo: number,
  consumoDia: number,
  chegadas: ChegadaPedido[],
  hojeIso: string,
): number | null {
  if (consumoDia <= 0) return null;
  let estoque = saldo;
  const porDia = new Map<number, number>();
  chegadas.forEach(c => {
    const dia = c.data && c.data > hojeIso ? diasUteisEntre(hojeIso, c.data) : 0;
    porDia.set(dia, (porDia.get(dia) ?? 0) + c.quantidade);
  });
  estoque += porDia.get(0) ?? 0;
  if (estoque <= 0) return 0;
  for (let dia = 1; dia <= HORIZONTE_DIAS; dia += 1) {
    estoque -= consumoDia;
    if (estoque < 0) return dia - 1 + (estoque + consumoDia) / consumoDia;
    estoque += porDia.get(dia) ?? 0;
  }
  return HORIZONTE_DIAS;
}

export function classificarAutonomia(p: {
  saldo: number;
  ativo: boolean;
  autonomiaDias: number | null;
  autonomiaComPedidosDias: number | null;
  leadTimeDias: number | null;
  cicloDias: number | null;
}): NivelAutonomia {
  if (!p.ativo) return 'PARADO';
  if (p.saldo <= 0 && (p.autonomiaComPedidosDias ?? 0) <= 0) return 'ZERADO';
  const lead = p.leadTimeDias ?? 0;
  const ciclo = p.cicloDias ?? lead;
  const sem = p.autonomiaDias ?? Infinity;
  const com = p.autonomiaComPedidosDias ?? sem;
  if (com < lead) return p.saldo <= 0 ? 'ZERADO' : 'RUPTURA';
  if (sem < lead) return 'PEDIDO';
  if (sem < ciclo) return 'ATENCAO';
  return 'OK';
}

export function analisarAutonomia(
  item: ControleEstoqueItem,
  faixa: FaixaPlanilha,
  serie: number[],
  semanas: string[],
  hojeIso: string,
): AutonomiaMaterial {
  const leadTimeDias = item.lead_time_dias;
  const cicloDias = leadTimeDias !== null && item.intervalo_compra_dias !== null
    ? leadTimeDias + item.intervalo_compra_dias
    : leadTimeDias;
  const saldo = item.saldo_reposicao;
  const analise = analisarConsumo(serie, {
    saldo,
    minimo: faixa.estoqueMinimo,
    leadTimeDias,
    intervaloCompraDias: item.intervalo_compra_dias,
  }, item.umb ?? '');
  const ritmoSemana = analise.consumoSemanalRitmo;
  const consumoDiaUtil = ritmoSemana / DIAS_UTEIS_SEMANA;
  const ativo = analise.semanasAtivasRecentes > 0 && consumoDiaUtil > 0;
  const chegadas = chegadasDoItem(item, hojeIso);

  const autonomiaDias = ativo ? Math.max(0, saldo) / consumoDiaUtil : null;
  const autonomiaComPedidosDias = ativo ? simularAutonomia(Math.max(0, saldo), consumoDiaUtil, chegadas, hojeIso) : null;
  const nivel = classificarAutonomia({ saldo, ativo, autonomiaDias, autonomiaComPedidosDias, leadTimeDias, cicloDias });

  return {
    material: item.material,
    analise,
    ritmoSemana,
    consumoDiaUtil,
    saldo,
    autonomiaDias,
    autonomiaComPedidosDias,
    dataRuptura: autonomiaDias !== null && autonomiaDias < HORIZONTE_DIAS ? somarDiasUteis(hojeIso, autonomiaDias) : null,
    dataRupturaComPedidos: autonomiaComPedidosDias !== null && autonomiaComPedidosDias < HORIZONTE_DIAS
      ? somarDiasUteis(hojeIso, autonomiaComPedidosDias)
      : null,
    chegadas,
    quantidadeAtrasada: chegadas.filter(c => c.atrasado).reduce((s, c) => s + c.quantidade, 0),
    leadTimeDias,
    cicloDias,
    nivel,
    janela: serie.slice(-SEMANAS_JANELA),
    semanasJanela: semanas.slice(-SEMANAS_JANELA),
  };
}

/** Menor = mais urgente: nível, depois aceleração do consumo, depois autonomia. */
export function prioridadeAutonomia(a: AutonomiaMaterial): number {
  const nivel = ORDEM_NIVEL.indexOf(a.nivel) * 1_000_000;
  const acelerando = a.analise.alertas.some(x => x.tipo === 'AUMENTO' || x.tipo === 'TENDENCIA') ? 0 : 100_000;
  return nivel + acelerando + Math.min(a.autonomiaComPedidosDias ?? a.autonomiaDias ?? HORIZONTE_DIAS, 99_999);
}

export const estaAcelerando = (a: AutonomiaMaterial) =>
  a.analise.alertas.some(x => x.tipo === 'AUMENTO' || x.tipo === 'TENDENCIA');

/**
 * Projeção semanal do saldo para o gráfico: começa hoje, desconta o ritmo e
 * soma cada pedido na semana da remessa. Para no horizonte ou quando o saldo
 * fica 8 semanas abaixo de zero (o resto é a mesma reta).
 */
export function projetarSaldo(
  saldo: number,
  ritmoSemana: number,
  chegadas: ChegadaPedido[],
  hojeIso: string,
  semanas = 26,
): { semana: string; saldo: number; chegada: number }[] {
  const inicio = inicioDaSemana(hojeIso);
  const chegadaPorSemana = new Map<string, number>();
  chegadas.forEach(c => {
    const s = c.data && c.data > hojeIso ? inicioDaSemana(c.data) : inicio;
    chegadaPorSemana.set(s, (chegadaPorSemana.get(s) ?? 0) + c.quantidade);
  });
  const pontos: { semana: string; saldo: number; chegada: number }[] = [];
  let atual = saldo;
  for (let i = 0; i <= semanas; i += 1) {
    const semana = somarSemanas(inicio, i);
    const chegada = chegadaPorSemana.get(semana) ?? 0;
    if (i > 0) atual -= ritmoSemana;
    atual += chegada;
    pontos.push({ semana, saldo: atual, chegada });
  }
  return pontos;
}

/* ------------------------------------------------------------------ */
/* Material ligado à produção                                          */
/* ------------------------------------------------------------------ */

export interface MesVinculo {
  mes: string;
  consumo: number;
  tramos: number;
}

export interface AnaliseVinculo {
  vinculo: VinculoConsumo;
  marco: MarcoProducao;
  /** Consumo por tramo usado nas contas (digitado ou calculado). */
  porTramo: number | null;
  porTramoCalculado: number | null;
  origem: 'MANUAL' | 'CALCULADO' | 'SEM_BASE';
  periodo: { inicio: string; fim: string; consumo: number; tramos: number } | null;
  /** Últimas 12 semanas até a última baixa ÷ histórico; null com menos de 10 tramos. */
  porTramoRecente: number | null;
  variacaoPorTramo: number | null;
  ultimaBaixa: string | null;
  tramosSemBaixa: number;
  consumoNaoBaixado: number;
  saldoSap: number;
  saldoEfetivo: number;
  pedidosEmAberto: number;
  escopo: number;
  passados: number;
  restantes: number;
  restantesPorTipo: Record<string, number>;
  necessidade: number | null;
  falta: number | null;
  /** Quantos tramos o saldo efetivo atende. */
  autonomiaTramos: number | null;
  ritmoTramosSemana: number;
  ritmoTramosAnterior: number;
  dataEsgota: string | null;
  dataFimEscopo: string | null;
  meses: MesVinculo[];
}

const SEMANAS_RITMO = 8;
const SEMANAS_RECENTE_POR_TRAMO = 12;
const MIN_TRAMOS_RECENTE = 10;

const soma = (v: number[]) => v.reduce((s, x) => s + x, 0);

/**
 * `pontosConsumo` é a série esparsa do material (com a semana corrente, se
 * houver); `ritmo` vem de `almox_ritmo_tramos()`.
 */
export function analisarVinculo(
  vinculo: VinculoConsumo,
  item: ControleEstoqueItem,
  pontosConsumo: PontoSemanaBanco[],
  ritmo: RitmoMarco | undefined,
  hojeIso: string,
): AnaliseVinculo {
  const semanaAtual = inicioDaSemana(hojeIso);
  const pontosTramos = ritmo?.semanas ?? [];
  const todas = [...pontosConsumo.map(p => p[0]), ...pontosTramos.map(p => p[0])].map(inicioDaSemana).sort();
  const semanas = todas.length > 0 ? semanasDoPeriodo(todas[0], semanaAtual) : [];
  const consumo = densificar(pontosConsumo, semanas);
  const tramos = densificar(pontosTramos, semanas);

  const iPrimeiroTramo = tramos.findIndex(t => t > 0);
  let iUltimaBaixa = -1;
  consumo.forEach((c, i) => { if (c > 0) iUltimaBaixa = i; });

  let periodo: AnaliseVinculo['periodo'] = null;
  let porTramoCalculado: number | null = null;
  let porTramoRecente: number | null = null;
  if (iPrimeiroTramo >= 0 && iUltimaBaixa >= iPrimeiroTramo) {
    const c = soma(consumo.slice(iPrimeiroTramo, iUltimaBaixa + 1));
    const t = soma(tramos.slice(iPrimeiroTramo, iUltimaBaixa + 1));
    if (t > 0 && c > 0) {
      porTramoCalculado = c / t;
      periodo = { inicio: semanas[iPrimeiroTramo], fim: somarSemanas(semanas[iUltimaBaixa], 6 / 7), consumo: c, tramos: t };
    }
    const iniRec = Math.max(iPrimeiroTramo, iUltimaBaixa - SEMANAS_RECENTE_POR_TRAMO + 1);
    const cRec = soma(consumo.slice(iniRec, iUltimaBaixa + 1));
    const tRec = soma(tramos.slice(iniRec, iUltimaBaixa + 1));
    if (tRec >= MIN_TRAMOS_RECENTE && iniRec > iPrimeiroTramo) porTramoRecente = cRec / tRec;
  }

  const porTramo = vinculo.consumo_por_tramo ?? porTramoCalculado;
  const origem: AnaliseVinculo['origem'] = vinculo.consumo_por_tramo != null ? 'MANUAL' : porTramoCalculado !== null ? 'CALCULADO' : 'SEM_BASE';

  // Tramos depois da última baixa: já gastaram, o SAP ainda não descontou.
  const tramosSemBaixa = iUltimaBaixa >= 0 ? soma(tramos.slice(iUltimaBaixa + 1)) : 0;
  const consumoNaoBaixado = porTramo !== null ? tramosSemBaixa * porTramo : 0;
  const saldoSap = item.saldo_reposicao;
  const saldoEfetivo = Math.max(0, saldoSap - consumoNaoBaixado);
  const pedidosEmAberto = item.po_quantidade_pendente ?? 0;

  const restantes = ritmo?.restantes ?? 0;
  const necessidade = porTramo !== null ? restantes * porTramo : null;
  const falta = necessidade !== null ? Math.max(0, necessidade - saldoEfetivo - pedidosEmAberto) : null;
  const autonomiaTramos = porTramo !== null && porTramo > 0 ? saldoEfetivo / porTramo : null;

  // Ritmo pelas semanas fechadas: a corrente ainda está sendo apontada.
  const fechadas = tramos.slice(0, -1);
  const ritmoTramosSemana = soma(fechadas.slice(-SEMANAS_RITMO)) / SEMANAS_RITMO;
  const ritmoTramosAnterior = soma(fechadas.slice(-2 * SEMANAS_RITMO, -SEMANAS_RITMO)) / SEMANAS_RITMO;

  const dataEsgota = autonomiaTramos !== null && ritmoTramosSemana > 0
    ? somarSemanas(hojeIso, autonomiaTramos / ritmoTramosSemana)
    : null;
  const dataFimEscopo = ritmoTramosSemana > 0 && restantes > 0 ? somarSemanas(hojeIso, restantes / ritmoTramosSemana) : null;

  const porMes = new Map<string, MesVinculo>();
  semanas.forEach((s, i) => {
    if (consumo[i] === 0 && tramos[i] === 0) return;
    const mes = `${s.slice(0, 7)}-01`;
    const m = porMes.get(mes) ?? { mes, consumo: 0, tramos: 0 };
    m.consumo += consumo[i];
    m.tramos += tramos[i];
    porMes.set(mes, m);
  });

  return {
    vinculo,
    marco: vinculo.marco,
    porTramo,
    porTramoCalculado,
    origem,
    periodo,
    porTramoRecente,
    variacaoPorTramo: porTramoRecente !== null && porTramoCalculado ? porTramoRecente / porTramoCalculado : null,
    ultimaBaixa: iUltimaBaixa >= 0 ? semanas[iUltimaBaixa] : null,
    tramosSemBaixa,
    consumoNaoBaixado,
    saldoSap,
    saldoEfetivo,
    pedidosEmAberto,
    escopo: ritmo?.escopo ?? 0,
    passados: ritmo?.passados ?? 0,
    restantes,
    restantesPorTipo: ritmo?.restantesPorTipo ?? {},
    necessidade,
    falta,
    autonomiaTramos,
    ritmoTramosSemana,
    ritmoTramosAnterior,
    dataEsgota,
    dataFimEscopo,
    meses: Array.from(porMes.values()).sort((a, b) => a.mes.localeCompare(b.mes)),
  };
}
