/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Almoxarifado > Inventário Cíclico (FRM.ALM-0015) — regras puras.
 *
 * Seleção dos itens a contar pela curva 80/20 e a montagem das linhas de
 * resultado usadas na tela, na planilha e no PDF. A comparação com a ZL0024
 * NÃO mora aqui: é feita no banco (`alm_inv_registrar_contagem`) para a
 * contagem continuar cega — o aparelho só recebe o saldo quando o item
 * encerra.
 */

import { normalizeCode } from './almoxarifado';
import { baixaPendenteDoItem, type MovimentoRetrato } from './inventarioBaixaPendente';
import type { EstoqueGiro, EstoqueItem } from '../types';

export const PREFIXO_INVENTARIO = 'INV';
export const FORM_CODIGO_INVENTARIO = 'FRM.ALM-0015';

/** Espelha `alm_inv_max_contagens()` do banco. */
export const MAX_CONTAGENS = 3;

export type StatusItemInventario = 'pendente' | 'aguardando_decisao' | 'conferido' | 'divergente';

export const ROTULO_STATUS_ITEM: Record<StatusItemInventario, string> = {
  pendente: 'A contar',
  aguardando_decisao: 'Divergente — recontar?',
  conferido: 'Conferido',
  divergente: 'Divergente',
};

/**
 * Base da curva 80/20:
 * - `consumo`: valor consumido na janela da MB51 (`vw_estoque_giro`) — os
 *   itens que mais giram, que é o que o inventário cíclico costuma cobrir;
 * - `valor`: valor imobilizado na ZL0024.
 */
export type CriterioCurva = 'consumo' | 'valor';

export const ROTULO_CRITERIO: Record<CriterioCurva, string> = {
  consumo: 'Consumo (MB51)',
  valor: 'Valor em estoque',
};

export type ClasseCurva = 'A' | 'B' | 'C';

/**
 * Depósitos que não entram no inventário: 0105 (transferência para a
 * Produção), 0006 (ajuste sistêmico do inventário), 0090 (depósito virtual de
 * faturamento dos tramos) e 0300 (segregados: validade vencida ou material
 * segregado, à parte do estoque). Espelha `alm_inv_deposito_conta()` do banco.
 */
export const DEPOSITOS_FORA_DO_INVENTARIO: ReadonlySet<string> = new Set(['0105', '0006', '0090', '0300']);

export function depositoForaDoInventario(deposito?: string | null): boolean {
  const d = String(deposito ?? '').trim();
  return d !== '' && DEPOSITOS_FORA_DO_INVENTARIO.has(d.padStart(4, '0'));
}

export interface CandidatoInventario {
  /** `chaveMaterial` — o inventário conta o material, não o material × depósito. */
  chave: string;
  material: string;
  descricao: string;
  /** Depósito de referência do item: o de maior quantidade entre os escolhidos. */
  deposito: string;
  /** Depósitos cujo saldo entra na comparação (todos, menos os de fora do inventário). */
  depositos: string[];
  unidade: string;
  classe: ClasseCurva;
  /** Posição na curva, 1 = maior. */
  posicao: number;
}

export function chaveItem(material: string, deposito: string): string {
  return `${normalizeCode(material)}|${String(deposito).trim().padStart(4, '0')}`;
}

/** Chave do item no Inventário Cíclico: o material, sem zeros à esquerda. */
export function chaveMaterial(material: string): string {
  return normalizeCode(material);
}

/**
 * Candidatos a contagem: uma linha por material, classificada na curva.
 *
 * O saldo comparado é a soma de todos os depósitos da ZL0024, menos os de
 * `DEPOSITOS_FORA_DO_INVENTARIO` — material que chegou no 1000 (recebimento)
 * e já está na prateleira do 0002 bate com a contagem (28/11, INV-281126-03).
 * Os depósitos escolhidos (lista vazia = todos) dizem quais materiais entram,
 * e a classe é calculada sobre esse conjunto. Item entra na classe A enquanto
 * o acumulado ANTES dele não passou de 80%, então sempre há ao menos um A
 * quando existe valor; sem valor nenhum (score 0) é C.
 */
export function montarCandidatos(
  estoque: EstoqueItem[],
  giro: EstoqueGiro[],
  criterio: CriterioCurva,
  depositos: string[],
): CandidatoInventario[] {
  const filtro = new Set(depositos.map((d) => d.trim().padStart(4, '0')));
  const consumo = new Map<string, number>();
  giro.forEach((g) => consumo.set(normalizeCode(g.material), Number(g.valor_consumido) || 0));

  const porMaterial = new Map<string, {
    material: string; descricao: string; unidade: string; score: number; qtdPorDeposito: Map<string, number>;
  }>();
  estoque.forEach((e) => {
    // O material vai à RPC como está na ZL0024; o código normalizado casa com
    // o giro e forma a chave.
    const material = String(e.material ?? '').trim();
    const deposito = String(e.deposito ?? '').trim().padStart(4, '0');
    if (!material || !e.deposito || depositoForaDoInventario(deposito)) return;
    const chave = chaveMaterial(material);
    let atual = porMaterial.get(chave);
    if (!atual) {
      atual = {
        material,
        descricao: e.txt_breve_material || '',
        unidade: e.umb || '',
        score: criterio === 'valor' ? 0 : consumo.get(chave) || 0,
        qtdPorDeposito: new Map(),
      };
      porMaterial.set(chave, atual);
    }
    if (criterio === 'valor') atual.score += Number(e.valor_total) || 0;
    atual.qtdPorDeposito.set(deposito, (atual.qtdPorDeposito.get(deposito) ?? 0) + (Number(e.quantidade) || 0));
  });

  const lista = Array.from(porMaterial.entries())
    .filter(([, v]) => filtro.size === 0 || [...v.qtdPorDeposito.keys()].some((d) => filtro.has(d)))
    .sort((a, b) => b[1].score - a[1].score || a[1].material.localeCompare(b[1].material));
  const total = lista.reduce((s, [, v]) => s + Math.max(v.score, 0), 0);
  let acumulado = 0;
  return lista.map(([chave, v], i) => {
    const antes = total > 0 ? acumulado / total : 1;
    acumulado += Math.max(v.score, 0);
    const classe: ClasseCurva = v.score <= 0 || total <= 0 ? 'C' : antes < 0.8 ? 'A' : antes < 0.95 ? 'B' : 'C';
    const todos = [...v.qtdPorDeposito.keys()].sort();
    const referencia = [...v.qtdPorDeposito.entries()]
      .filter(([d]) => filtro.size === 0 || filtro.has(d))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    return {
      chave,
      material: v.material,
      descricao: v.descricao,
      deposito: referencia,
      depositos: todos,
      unidade: v.unidade,
      classe,
      posicao: i + 1,
    };
  });
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface ContagemInventario {
  id: string;
  numero: number;
  quantidade: number;
  divergente: boolean;
  endereco_encontrado: string | null;
  validade: string | null;
  observacao: string | null;
  contado_por_nome: string | null;
  created_at: string;
  causa?: string | null;
  causa_detalhe?: string | null;
  preparacao_id?: string | null;
  iniciada_em?: string | null;
  duracao_segundos?: number | null;
  movimentacoes_controladas?: boolean | null;
  /** Retiradas do material sem doc. SAP na hora desta contagem (ver `inventarioBaixaPendente.ts`). */
  baixa_pendente?: MovimentoRetrato[] | null;
}

export interface ItemInventario {
  id: string;
  ordem: number;
  material: string;
  descricao: string | null;
  unidade: string | null;
  deposito: string;
  classe: string | null;
  status: StatusItemInventario;
  saldo_sistema: number | null;
  qtd_final: number | null;
  diferenca: number | null;
  alerta: string | null;
  encerrado_em: string | null;
  /** Linha e campos originais, presentes apenas no histórico importado. */
  origem_linha?: number | null;
  dados_origem?: Record<string, unknown> | null;
  causa_encerramento?: string | null;
  causa_encerramento_detalhe?: string | null;
  contagens: ContagemInventario[];
}

export function itemEncerrado(item: Pick<ItemInventario, 'status'>): boolean {
  return item.status === 'conferido' || item.status === 'divergente';
}

/** Próxima contagem que o item aceita, ou `null` se encerrado/esgotado. */
export function proximaContagem(item: ItemInventario): number | null {
  if (itemEncerrado(item)) return null;
  const n = item.contagens.length + 1;
  return n > MAX_CONTAGENS ? null : n;
}

export interface ResumoInventario {
  total: number;
  pendentes: number;
  aguardando: number;
  conferidos: number;
  divergentes: number;
  /** Contados = já têm ao menos uma contagem. */
  contados: number;
  /** Encerrados cuja última contagem foi feita com baixa pendente — fora da acuracidade. */
  baixaPendente: number;
  /**
   * % de itens encerrados que bateram com a ZL0024 (acuracidade), sem os
   * contados com baixa pendente: a ZL0024 deles ainda não abateu a saída.
   */
  acuracidade: number | null;
}

export function resumirInventario(itens: ItemInventario[]): ResumoInventario {
  const r = { total: itens.length, pendentes: 0, aguardando: 0, conferidos: 0, divergentes: 0, contados: 0, baixaPendente: 0 };
  let encerradosValidos = 0;
  let conferidosValidos = 0;
  itens.forEach((i) => {
    if (i.status === 'pendente') r.pendentes += 1;
    else if (i.status === 'aguardando_decisao') r.aguardando += 1;
    else if (i.status === 'conferido') r.conferidos += 1;
    else r.divergentes += 1;
    if (i.contagens.length > 0) r.contados += 1;
    if (!itemEncerrado(i)) return;
    if (baixaPendenteDoItem(i)) { r.baixaPendente += 1; return; }
    encerradosValidos += 1;
    if (i.status === 'conferido') conferidosValidos += 1;
  });
  return { ...r, acuracidade: encerradosValidos > 0 ? (conferidosValidos / encerradosValidos) * 100 : null };
}

/** Uma linha do resultado — mesma forma para planilha e PDF. */
export interface LinhaResultado {
  item: number;
  material: string;
  descricao: string;
  deposito: string;
  unidade: string;
  classe: string;
  contagens: (number | null)[];
  /** Mesma posição de `contagens`: `true` quando aquela contagem não bateu com a ZL0024. */
  contagensDivergentes: boolean[];
  /** Item encerrado como divergente. */
  divergente: boolean;
  qtdFinal: number | null;
  /** Só com o item encerrado — antes disso a contagem é cega. */
  saldo: number | null;
  diferenca: number | null;
  status: string;
  situacao: StatusItemInventario;
  endereco: string;
  validade: string;
  alerta: string;
}

export function linhasResultado(itens: ItemInventario[]): LinhaResultado[] {
  return [...itens]
    .sort((a, b) => a.ordem - b.ordem)
    .map((i, idx) => {
      const cont = [...i.contagens].sort((a, b) => a.numero - b.numero);
      const encerrado = itemEncerrado(i);
      const ultimaComEndereco = [...cont].reverse().find((c) => c.endereco_encontrado);
      const ultimaComValidade = [...cont].reverse().find((c) => c.validade);
      return {
        item: idx + 1,
        material: i.material,
        descricao: i.descricao || '',
        deposito: i.deposito,
        unidade: i.unidade || '',
        classe: i.classe || '',
        contagens: Array.from({ length: MAX_CONTAGENS }, (_, n) => cont.find((c) => c.numero === n + 1)?.quantidade ?? null),
        contagensDivergentes: Array.from({ length: MAX_CONTAGENS }, (_, n) => !!cont.find((c) => c.numero === n + 1)?.divergente),
        divergente: i.status === 'divergente',
        qtdFinal: encerrado ? i.qtd_final : null,
        saldo: encerrado ? i.saldo_sistema : null,
        diferenca: encerrado ? i.diferenca : null,
        status: ROTULO_STATUS_ITEM[i.status],
        situacao: i.status,
        endereco: ultimaComEndereco?.endereco_encontrado || '',
        validade: ultimaComValidade?.validade || '',
        alerta: i.alerta || '',
      };
    });
}

/** `inventario_INV-240926-01.xlsx` */
export function nomeArquivoInventario(codigo: string, ext: 'xlsx' | 'pdf'): string {
  return `inventario_${codigo}.${ext}`;
}

// ---------------------------------------------------------------------------
// Histórico e cobertura
// ---------------------------------------------------------------------------

export interface HistoricoItem {
  /** Data (ISO) do inventário mais recente em que o item foi contado. */
  ultimaData: string;
  /** Vezes em que o item foi contado (inventários distintos). */
  vezes: number;
  /** Já terminou divergente em algum inventário. */
  jaDivergiu: boolean;
}

/** Dias corridos entre duas datas ISO (AAAA-MM-DD), sem passar por fuso. */
export function diasEntre(deISO: string, ateISO: string): number {
  const utc = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(ateISO) - utc(deISO)) / 86_400_000);
}

/** "hoje", "ontem", "há 12 dias". */
export function rotuloDias(dias: number): string {
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

/**
 * Histórico por material × depósito a partir dos inventários gravados. Só
 * conta item que recebeu ao menos uma contagem — item só listado não foi
 * inventariado.
 */
export function historicoPorItem(
  // Só a quantidade de contagens importa: aceita a lista leve do histórico completo.
  inventarios: { data: string; itens: (Pick<ItemInventario, 'material' | 'deposito' | 'status'> & { contagens: readonly unknown[] })[] }[],
  /** Chave do item; padrão material × depósito (Análise). O Inventário Cíclico usa só o material. */
  chaveDe: (i: Pick<ItemInventario, 'material' | 'deposito'>) => string = (i) => chaveItem(i.material, i.deposito),
): Map<string, HistoricoItem> {
  const mapa = new Map<string, HistoricoItem>();
  const datasPorItem = new Map<string, Set<string>>();
  inventarios.forEach((inv) => {
    inv.itens.forEach((i) => {
      if (i.contagens.length === 0) return;
      const chave = chaveDe(i);
      const atual = mapa.get(chave);
      const divergiu = i.status === 'divergente';
      if (!atual) {
        mapa.set(chave, { ultimaData: inv.data, vezes: 1, jaDivergiu: divergiu });
        datasPorItem.set(chave, new Set([inv.data]));
      } else {
        const datas = datasPorItem.get(chave)!;
        if (!datas.has(inv.data)) {
          datas.add(inv.data);
          atual.vezes += 1;
        }
        atual.jaDivergiu ||= divergiu;
        if (inv.data > atual.ultimaData) atual.ultimaData = inv.data;
      }
    });
  });
  return mapa;
}

/** Histórico do Inventário Cíclico: por material, qualquer que seja o depósito do item. */
export function historicoPorMaterial(
  inventarios: Parameters<typeof historicoPorItem>[0],
): Map<string, HistoricoItem> {
  return historicoPorItem(inventarios, (i) => chaveMaterial(i.material));
}

export interface CoberturaInventario {
  /** Materiais na ZL0024 (fora dos depósitos que não entram no inventário). */
  total: number;
  /** Desses, quantos já foram contados ao menos uma vez. */
  inventariados: number;
  pct: number;
}

/**
 * Quanto do almoxarifado já passou por inventário. Base = materiais da posição
 * atual da ZL0024 com saldo nos depósitos escolhidos (vazio = todos, menos os
 * de fora do inventário). `historico` vem de `historicoPorMaterial`.
 */
export function coberturaInventario(
  estoque: EstoqueItem[],
  historico: Map<string, HistoricoItem>,
  depositos: string[] = [],
): CoberturaInventario {
  const filtro = new Set(depositos.map((d) => d.trim().padStart(4, '0')));
  const chaves = new Set<string>();
  estoque.forEach((e) => {
    if (!e.material || !e.deposito) return;
    const dep = String(e.deposito).trim().padStart(4, '0');
    if (depositoForaDoInventario(dep)) return;
    if (filtro.size > 0 && !filtro.has(dep)) return;
    chaves.add(chaveMaterial(String(e.material)));
  });
  let inventariados = 0;
  chaves.forEach((c) => { if (historico.has(c)) inventariados += 1; });
  const total = chaves.size;
  return { total, inventariados, pct: total > 0 ? (inventariados / total) * 100 : 0 };
}

/**
 * Indica se um usuário tem permissão para excluir um inventário cíclico:
 * - Administradores (`admin`) podem excluir qualquer inventário cíclico criado (mesmo com contagens ou concluído).
 * - O autor do inventário pode excluir apenas enquanto nenhum item tiver contagem registrada.
 */
export function podeExcluirInventario(
  user: { id: string; roles?: readonly string[] | null } | null | undefined,
  inv: { criado_por_id?: string | null; itens?: readonly { contagens?: readonly unknown[] }[] } | null | undefined,
): boolean {
  if (!user) return false;
  if (user.roles?.includes('admin')) return true;
  if (!inv) return false;
  const dono = inv.criado_por_id != null && inv.criado_por_id === user.id;
  if (!dono) return false;
  const algumContado = inv.itens?.some((i) => (i.contagens?.length ?? 0) > 0) ?? false;
  return !algumContado;
}
