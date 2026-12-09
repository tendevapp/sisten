/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Almoxarifado > Análise de Inventário Cíclico — regras puras.
 *
 * Lê os inventários já gravados (`listarInventarios`) e responde: o estoque
 * está batendo com o sistema? onde erra mais? quanto vale o erro? o que ainda
 * não foi contado?
 *
 * Duas origens convivem na base:
 * - SISTEN: contagem cega feita no formulário; `diferenca` = físico − saldo e
 *   o valor do erro não é gravado (estimado pelo preço médio da ZL0024);
 * - Histórico importado (`dados_origem`): a planilha de papel, que já traz
 *   "Valor Divergente" em R$ e o nº de contagens feitas. O sinal de
 *   "Diferença" da planilha é o que vale para falta/sobra.
 *
 * Acuracidade = itens conferidos ÷ itens encerrados (mesma conta da tela do
 * inventário). Item pendente ou aguardando decisão não entra: ainda não tem
 * resultado.
 *
 * Valor do erro, faltas e sobras contam só os itens que terminaram
 * DIVERGENTES. O histórico importado traz itens que a planilha fechou como
 * "OK" mas com "Diferença" e valor preenchidos (a diferença é contra outra
 * contagem, não contra o saldo); somá-los ao erro o inflaria, então eles
 * ficam à parte, como "conferidos com diferença", para revisão.
 *
 * Valor do erro em ABERTO (09/12/2026): divergência que uma contagem
 * posterior do mesmo material × depósito já resolveu não soma mais no erro —
 * ver `marcarRegularizadas`. Ela continua contando na acuracidade (o item
 * divergiu naquele inventário), mas o valor que resta regularizar é só o da
 * divergência mais recente que ninguém recontou.
 *
 * Item cuja última contagem foi feita com "Baixa pendente" (retirada do
 * balcão sem doc. SAP — ver `inventarioBaixaPendente.ts`) também fica à
 * parte: não entra na acuracidade, no valor do erro, nos gráficos nem nos
 * reincidentes, até ser recontado depois da regularização.
 */

import { normalizeCode } from './almoxarifado';
import {
  chaveItem, chaveMaterial, depositoForaDoInventario, diasEntre, historicoPorMaterial, itemEncerrado,
  type HistoricoItem, type ItemInventario,
} from './inventarioCiclico';
import { baixaPendenteDoItem, type MovimentoRetrato } from './inventarioBaixaPendente';
import { casarTokens, extrairPalavrasChave } from './buscaKeywords';
import { paraISOLocal } from './dataLocal';
import type { EstoqueItem } from '../types';

export type OrigemInventario = 'sisten' | 'historico';

export const ROTULO_ORIGEM: Record<OrigemInventario, string> = {
  sisten: 'SISTEN (contagem cega)',
  historico: 'Histórico importado',
};

/** Rótulo da classe sem curva (histórico importado e itens avulsos do QR). */
export const SEM_CLASSE = 'Sem classe';

/** Inventário como a tela o recebe — só os campos de que a análise precisa. */
export interface InventarioAnalise {
  id: string;
  codigo: string;
  data: string;
  criterio: string | null;
  itens: ItemInventario[];
}

/** O que aconteceu na contagem seguinte de um item que encerrou divergente. */
export interface Regularizacao {
  /** `conferiu` = a contagem seguinte bateu; `nova_divergencia` = divergiu de novo (vale a mais recente). */
  tipo: 'conferiu' | 'nova_divergencia';
  inventarioId: string;
  inventario: string;
  /** Quando a contagem seguinte foi lançada (ISO) ou, sem contagem, o dia do inventário. */
  momento: string;
}

/** Uma linha por item de inventário, já com o que a análise precisa. */
export interface LinhaAnalise {
  causa?: string | null;
  causaDetalhe?: string | null;
  chave: string;
  inventarioId: string;
  inventario: string;
  data: string;
  origem: OrigemInventario;
  material: string;
  descricao: string;
  deposito: string;
  classe: string;
  status: ItemInventario['status'];
  encerrado: boolean;
  saldo: number | null;
  contado: number | null;
  diferenca: number | null;
  /** Valor absoluto do erro em R$; `null` quando não há como calcular. */
  valor: number | null;
  /** `true` quando o valor foi estimado pelo preço médio atual (não veio da planilha). */
  valorEstimado: boolean;
  /** Contagens feitas até encerrar (o histórico informa o nº pela planilha). */
  contagens: number;
  /**
   * Quantidade da última contagem — o que se sabe de item ainda em aberto
   * (pendente/aguardando decisão), cujo saldo só aparece ao encerrar.
   */
  ultimaContagem: number | null;
  /** A última contagem divergiu do saldo (item em aberto aguardando decisão). */
  ultimaDivergente: boolean;
  /** Encerrou na 1ª contagem e bateu. */
  acertouNaPrimeira: boolean;
  /** Retrato da baixa pendente da última contagem; `null` = conta na acuracidade. */
  baixaPendente: MovimentoRetrato[] | null;
  /**
   * Quando o item terminou: a última contagem lançada (ISO) ou, sem contagem
   * (histórico importado), o dia do inventário. Ordena as contagens de um
   * mesmo material × depósito.
   */
  momento: string;
  /**
   * Divergência já resolvida por contagem posterior do mesmo material ×
   * depósito — fora do valor do erro em aberto. `null` = ainda em aberto
   * (ou o item não terminou divergente).
   */
  regularizadaPor: Regularizacao | null;
}

/** Divergência encerrada com diferença — a que tem valor de erro. */
export const ehDivergenciaComValor = (l: LinhaAnalise): boolean =>
  !l.baixaPendente && l.status === 'divergente' && l.diferenca !== null && l.diferenca !== 0;

/** Divergência que ainda precisa ser regularizada: nenhuma contagem posterior a resolveu. */
export const ehDivergenciaEmAberto = (l: LinhaAnalise): boolean => ehDivergenciaComValor(l) && !l.regularizadaPor;

const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/**
 * Achata os inventários em linhas. `precoPorMaterial` (preço médio da ZL0024,
 * por código normalizado) só serve para estimar o valor dos itens SISTEN.
 */
export function linhasAnalise(
  inventarios: InventarioAnalise[],
  precoPorMaterial: Map<string, number> = new Map(),
): LinhaAnalise[] {
  const linhas: LinhaAnalise[] = [];
  for (const inv of inventarios) {
    for (const item of inv.itens) {
      const origemDados = item.dados_origem ?? null;
      const origem: OrigemInventario = origemDados ? 'historico' : 'sisten';
      const encerrado = itemEncerrado(item);
      const diferenca = item.diferenca ?? null;

      let valor: number | null = null;
      let valorEstimado = false;
      const valorPlanilha = origemDados ? numero(origemDados['Valor Divergente']) : null;
      if (valorPlanilha !== null) {
        valor = Math.abs(valorPlanilha);
      } else if (encerrado && diferenca !== null) {
        const preco = precoPorMaterial.get(normalizeCode(item.material));
        if (preco !== undefined) {
          valor = Math.abs(diferenca) * preco;
          valorEstimado = true;
        } else if (diferenca === 0) {
          valor = 0;
        }
      }

      const contagensPlanilha = origemDados ? numero(origemDados['Nº Contagem']) ?? 0 : 0;
      const contagens = Math.max(item.contagens.length, contagensPlanilha);
      const ultima = [...item.contagens].sort((a, b) => b.numero - a.numero)[0];
      const ultimoLancamento = item.contagens.reduce((m, c) => (c.created_at && c.created_at > m ? c.created_at : m), '');
      const dia = String(inv.data ?? '');

      linhas.push({
        causa: item.causa_encerramento || [...item.contagens].sort((a, b) => b.numero - a.numero).find(c => c.causa)?.causa || null,
        causaDetalhe: item.causa_encerramento_detalhe || [...item.contagens].sort((a, b) => b.numero - a.numero).find(c => c.causa)?.causa_detalhe || null,
        chave: chaveItem(item.material, item.deposito),
        inventarioId: inv.id,
        inventario: inv.codigo,
        data: inv.data,
        origem,
        material: item.material,
        descricao: item.descricao || '',
        deposito: String(item.deposito ?? '').trim().padStart(4, '0'),
        classe: item.classe || SEM_CLASSE,
        status: item.status,
        encerrado,
        saldo: item.saldo_sistema ?? null,
        contado: item.qtd_final ?? null,
        diferenca,
        valor,
        valorEstimado,
        contagens,
        ultimaContagem: ultima ? ultima.quantidade : null,
        ultimaDivergente: !!ultima?.divergente,
        acertouNaPrimeira: item.status === 'conferido' && contagens <= 1,
        baixaPendente: baixaPendenteDoItem(item),
        momento: ultimoLancamento > dia ? ultimoLancamento : dia,
        regularizadaPor: null,
      });
    }
  }
  return marcarRegularizadas(linhas);
}

/**
 * Para cada item que encerrou divergente, olha a contagem SEGUINTE do mesmo
 * material × depósito (qualquer inventário, inclusive o avulso do QR/"Contar"):
 * se ela bateu, a divergência foi regularizada; se divergiu de novo, a mais
 * nova substitui a antiga (é a mesma diferença física medida de novo — somar
 * as duas contaria o erro duas vezes). Só conta como contagem seguinte o item
 * ENCERRADO sem baixa pendente: aguardando decisão ainda não tem resultado, e
 * a baixa pendente distorce o físico × sistema.
 *
 * Roda sobre TODAS as linhas, antes do filtro de período: uma divergência de
 * novembro recontada em dezembro já não está em aberto, mesmo olhando só
 * novembro.
 */
export function marcarRegularizadas(linhas: LinhaAnalise[]): LinhaAnalise[] {
  const resultados = new Map<string, LinhaAnalise[]>();
  for (const l of linhas) {
    if (!l.encerrado || l.baixaPendente) continue;
    resultados.set(l.chave, [...(resultados.get(l.chave) ?? []), l]);
  }
  resultados.forEach((ls) => ls.sort((a, b) => a.momento.localeCompare(b.momento)));
  return linhas.map((l) => {
    if (!ehDivergenciaComValor(l)) return l;
    const seguinte = resultados.get(l.chave)?.find((x) => x !== l && x.momento > l.momento);
    if (!seguinte) return l;
    return {
      ...l,
      regularizadaPor: {
        tipo: seguinte.status === 'conferido' ? 'conferiu' : 'nova_divergencia',
        inventarioId: seguinte.inventarioId,
        inventario: seguinte.inventario,
        momento: seguinte.momento,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

export interface FiltroAnalise {
  /** AAAA-MM-DD, opcionais. */
  de: string;
  ate: string;
  /** Vazio = todos. */
  depositos: string[];
  /** `''` = todas. */
  classe: string;
  /** `''` = todas. */
  origem: OrigemInventario | '';
  /** Texto livre: material, descrição ou código do inventário (todas as palavras). */
  busca: string;
}

export const FILTRO_VAZIO: FiltroAnalise = { de: '', ate: '', depositos: [], classe: '', origem: '', busca: '' };

export function aplicarFiltro(linhas: LinhaAnalise[], f: FiltroAnalise): LinhaAnalise[] {
  const depositos = new Set(f.depositos.map((d) => d.trim().padStart(4, '0')));
  const tokens = extrairPalavrasChave(f.busca);
  return linhas.filter((l) => {
    const dia = l.data.slice(0, 10);
    if (f.de && dia < f.de) return false;
    if (f.ate && dia > f.ate) return false;
    if (depositos.size > 0 && !depositos.has(l.deposito)) return false;
    if (f.classe && l.classe !== f.classe) return false;
    if (f.origem && l.origem !== f.origem) return false;
    if (tokens.length > 0 && !casarTokens([l.material, l.descricao, l.inventario], tokens)) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Indicadores
// ---------------------------------------------------------------------------

export interface ResumoAnalise {
  inventarios: number;
  /** Itens com resultado (conferido ou divergente). */
  encerrados: number;
  conferidos: number;
  divergentes: number;
  /** Ainda sem resultado: pendente ou aguardando decisão. */
  emAberto: number;
  /** Encerrados com baixa pendente — fora de todos os outros indicadores. */
  comBaixaPendente: number;
  /** % de encerrados que bateram. `null` sem encerrados. */
  acuracidade: number | null;
  /** % de encerrados que bateram já na 1ª contagem. */
  acertoPrimeira: number | null;
  /** Encerrados que precisaram de mais de uma contagem. */
  recontados: number;
  /** Material × depósito distintos contados. */
  itensDistintos: number;
  /** Divergentes em aberto: menor que o saldo do sistema. */
  faltas: number;
  /** Divergentes em aberto: maior que o saldo do sistema. */
  sobras: number;
  /** Itens fechados como conferidos mas com diferença registrada (ver o cabeçalho do módulo). */
  conferidosComDiferenca: number;
  valorConferidosComDiferenca: number;
  /**
   * Divergências já resolvidas por contagem posterior (bateu ou foi medida de
   * novo) — contam em `divergentes` e na acuracidade, mas não no valor.
   */
  regularizados: number;
  valorRegularizado: number;
  /** Valor do erro EM ABERTO: divergentes que nenhuma contagem posterior resolveu. */
  valorTotal: number;
  valorFalta: number;
  valorSobra: number;
  /** Parte do valor que veio de estimativa pelo preço médio. */
  valorEstimado: number;
}

export function resumirAnalise(linhas: LinhaAnalise[]): ResumoAnalise {
  const r: ResumoAnalise = {
    inventarios: new Set(linhas.map((l) => l.inventarioId)).size,
    encerrados: 0, conferidos: 0, divergentes: 0, emAberto: 0, comBaixaPendente: 0,
    acuracidade: null, acertoPrimeira: null, recontados: 0,
    itensDistintos: new Set(linhas.map((l) => l.chave)).size,
    faltas: 0, sobras: 0, conferidosComDiferenca: 0, valorConferidosComDiferenca: 0,
    regularizados: 0, valorRegularizado: 0, valorTotal: 0, valorFalta: 0, valorSobra: 0, valorEstimado: 0,
  };
  let acertosPrimeira = 0;
  for (const l of linhas) {
    if (!l.encerrado) { r.emAberto += 1; continue; }
    if (l.baixaPendente) { r.comBaixaPendente += 1; continue; }
    r.encerrados += 1;
    if (l.status === 'conferido') r.conferidos += 1; else r.divergentes += 1;
    if (l.acertouNaPrimeira) acertosPrimeira += 1;
    if (l.contagens > 1) r.recontados += 1;
    if (l.diferenca === null || l.diferenca === 0) continue;
    const v = l.valor ?? 0;
    if (l.status === 'conferido') {
      r.conferidosComDiferenca += 1;
      r.valorConferidosComDiferenca += v;
      continue;
    }
    if (l.regularizadaPor) {
      r.regularizados += 1;
      r.valorRegularizado += v;
      continue;
    }
    if (l.diferenca < 0) { r.faltas += 1; r.valorFalta += v; } else { r.sobras += 1; r.valorSobra += v; }
    r.valorTotal += v;
    if (l.valorEstimado) r.valorEstimado += v;
  }
  if (r.encerrados > 0) {
    r.acuracidade = (r.conferidos / r.encerrados) * 100;
    r.acertoPrimeira = (acertosPrimeira / r.encerrados) * 100;
  }
  return r;
}

export interface GrupoAnalise {
  chave: string;
  encerrados: number;
  conferidos: number;
  divergentes: number;
  acuracidade: number | null;
  valor: number;
}

function agrupar(linhas: LinhaAnalise[], chaveDe: (l: LinhaAnalise) => string): GrupoAnalise[] {
  const mapa = new Map<string, GrupoAnalise>();
  for (const l of linhas) {
    if (!l.encerrado || l.baixaPendente) continue;
    const chave = chaveDe(l);
    const g = mapa.get(chave) ?? { chave, encerrados: 0, conferidos: 0, divergentes: 0, acuracidade: null, valor: 0 };
    g.encerrados += 1;
    if (l.status === 'conferido') g.conferidos += 1; else g.divergentes += 1;
    if (ehDivergenciaEmAberto(l)) g.valor += l.valor ?? 0;
    mapa.set(chave, g);
  }
  return [...mapa.values()].map((g) => ({ ...g, acuracidade: (g.conferidos / g.encerrados) * 100 }));
}

/** Um ponto por dia de inventário, em ordem cronológica. */
export function porDia(linhas: LinhaAnalise[]): GrupoAnalise[] {
  return agrupar(linhas, (l) => l.data.slice(0, 10)).sort((a, b) => a.chave.localeCompare(b.chave));
}

/** Um ponto por depósito, o de mais itens primeiro. */
export function porDeposito(linhas: LinhaAnalise[]): GrupoAnalise[] {
  return agrupar(linhas, (l) => l.deposito).sort((a, b) => b.encerrados - a.encerrados || a.chave.localeCompare(b.chave));
}

const ORDEM_CLASSE: Record<string, number> = { A: 0, B: 1, C: 2 };

/** Classes A, B, C e, por último, "Sem classe". */
export function porClasse(linhas: LinhaAnalise[]): GrupoAnalise[] {
  return agrupar(linhas, (l) => l.classe).sort((a, b) => (ORDEM_CLASSE[a.chave] ?? 9) - (ORDEM_CLASSE[b.chave] ?? 9));
}

const porValorDepoisQuantidade = (a: LinhaAnalise, b: LinhaAnalise) =>
  (b.valor ?? -1) - (a.valor ?? -1) || Math.abs(b.diferenca!) - Math.abs(a.diferenca!);

/**
 * Divergências EM ABERTO, do maior valor para o menor (sem valor: pela
 * quantidade). As já resolvidas por contagem posterior estão em
 * `divergenciasRegularizadas`.
 */
export function maioresDivergencias(linhas: LinhaAnalise[], limite = 15): LinhaAnalise[] {
  return linhas
    .filter(ehDivergenciaEmAberto)
    .sort(porValorDepoisQuantidade)
    .slice(0, limite);
}

/** Divergências que uma contagem posterior resolveu, as de maior valor primeiro. */
export function divergenciasRegularizadas(linhas: LinhaAnalise[], limite = Number.POSITIVE_INFINITY): LinhaAnalise[] {
  return linhas
    .filter((l) => ehDivergenciaComValor(l) && !!l.regularizadaPor)
    .sort(porValorDepoisQuantidade)
    .slice(0, limite);
}

/** Dia (AAAA-MM-DD, no fuso do aparelho) de um `momento` — o lançamento vem em UTC. */
export function diaDoMomento(momento: string): string {
  if (!momento.includes('T')) return momento.slice(0, 10);
  const d = new Date(momento);
  return Number.isNaN(d.getTime()) ? momento.slice(0, 10) : paraISOLocal(d);
}

export const ROTULO_REGULARIZACAO: Record<Regularizacao['tipo'], string> = {
  conferiu: 'Recontagem bateu',
  nova_divergencia: 'Contada de novo (vale a mais recente)',
};

/** Itens fechados como conferidos mas com diferença registrada, os de maior valor primeiro. */
export function conferidosComDiferenca(linhas: LinhaAnalise[], limite = 15): LinhaAnalise[] {
  return linhas
    .filter((l) => !l.baixaPendente && l.status === 'conferido' && l.diferenca !== null && l.diferenca !== 0)
    .sort(porValorDepoisQuantidade)
    .slice(0, limite);
}

export interface Reincidente {
  chave: string;
  material: string;
  descricao: string;
  deposito: string;
  /** Inventários (dias) distintos em que o item foi contado. */
  vezesContado: number;
  vezesDivergiu: number;
  valor: number;
  ultimaData: string;
}

/** Itens que terminaram divergentes mais de uma vez no recorte, os piores primeiro. */
export function reincidentes(linhas: LinhaAnalise[], minimo = 2): Reincidente[] {
  const mapa = new Map<string, Reincidente & { datas: Set<string> }>();
  for (const l of linhas) {
    if (!l.encerrado || l.baixaPendente) continue;
    const r = mapa.get(l.chave) ?? {
      chave: l.chave, material: l.material, descricao: l.descricao, deposito: l.deposito,
      vezesContado: 0, vezesDivergiu: 0, valor: 0, ultimaData: l.data, datas: new Set<string>(),
    };
    r.datas.add(l.data.slice(0, 10));
    if (l.status === 'divergente') {
      r.vezesDivergiu += 1;
      r.valor += l.valor ?? 0;
    }
    if (l.data > r.ultimaData) r.ultimaData = l.data;
    if (!r.descricao && l.descricao) r.descricao = l.descricao;
    mapa.set(l.chave, r);
  }
  return [...mapa.values()]
    .map(({ datas, ...r }) => ({ ...r, vezesContado: datas.size }))
    .filter((r) => r.vezesDivergiu >= minimo)
    .sort((a, b) => b.vezesDivergiu - a.vezesDivergiu || b.valor - a.valor);
}

/** Encerrados com baixa pendente (fora da acuracidade), o mais recente primeiro. */
export function contadosComBaixaPendente(linhas: LinhaAnalise[]): LinhaAnalise[] {
  return linhas
    .filter((l) => l.encerrado && l.baixaPendente)
    .sort((a, b) => b.data.localeCompare(a.data) || a.material.localeCompare(b.material));
}

// ---------------------------------------------------------------------------
// Cobertura — quanto da ZL0024 já passou por contagem
// ---------------------------------------------------------------------------

export type FaixaIdade = 'ate7' | 'ate30' | 'ate60' | 'mais60' | 'nunca';

export const ROTULO_FAIXA_IDADE: Record<FaixaIdade, string> = {
  ate7: 'Até 7 dias',
  ate30: '8 a 30 dias',
  ate60: '31 a 60 dias',
  mais60: 'Mais de 60 dias',
  nunca: 'Nunca contado',
};

export const ORDEM_FAIXA_IDADE: FaixaIdade[] = ['ate7', 'ate30', 'ate60', 'mais60', 'nunca'];

export function faixaDeIdade(dias: number | null): FaixaIdade {
  if (dias === null) return 'nunca';
  if (dias <= 7) return 'ate7';
  if (dias <= 30) return 'ate30';
  if (dias <= 60) return 'ate60';
  return 'mais60';
}

export interface CoberturaDeposito {
  deposito: string;
  itens: number;
  contados: number;
  pct: number;
  valorEstoque: number;
  valorContado: number;
  pctValor: number;
}

export interface CoberturaAnalise {
  total: number;
  contados: number;
  pct: number;
  valorEstoque: number;
  valorContado: number;
  pctValor: number;
  porDeposito: CoberturaDeposito[];
  /** Itens da ZL0024 por tempo desde a última contagem. */
  idade: { faixa: FaixaIdade; itens: number; valor: number }[];
}

/**
 * Cobertura sobre a posição atual da ZL0024 — a MESMA conta do card do
 * Inventário Cíclico (`coberturaInventario`): o inventário conta o MATERIAL
 * (contado em um depósito, conta em todos onde ele tem saldo) e os depósitos
 * fora do inventário (0105/0006/0090/0300) não entram. Antes era material ×
 * depósito com todos os depósitos, e a Análise mostrava 66% enquanto o card
 * mostrava 76% (02/12/2026).
 *
 * Usa TODOS os inventários, não o recorte de datas: o filtro de período
 * responde "o que foi contado neste período", a cobertura responde "o que já
 * foi contado alguma vez". Passe o histórico completo (`listarHistoricoInventarios`).
 */
export function coberturaAnalise(
  estoque: EstoqueItem[],
  inventarios: Parameters<typeof historicoPorMaterial>[0],
  hojeISO: string,
  depositos: string[] = [],
): CoberturaAnalise {
  const filtro = new Set(depositos.map((d) => d.trim().padStart(4, '0')));
  const historico: Map<string, HistoricoItem> = historicoPorMaterial(inventarios);

  // Material → valor total; e material × depósito → valor, para a quebra por depósito.
  const materiais = new Map<string, number>();
  const porDep = new Map<string, Map<string, number>>();
  for (const e of estoque) {
    if (!e.material || !e.deposito) continue;
    const deposito = String(e.deposito).trim().padStart(4, '0');
    if (depositoForaDoInventario(deposito)) continue;
    if (filtro.size > 0 && !filtro.has(deposito)) continue;
    const mat = chaveMaterial(String(e.material));
    const valor = Number(e.valor_total) || 0;
    materiais.set(mat, (materiais.get(mat) ?? 0) + valor);
    const doDep = porDep.get(deposito) ?? new Map<string, number>();
    doDep.set(mat, (doDep.get(mat) ?? 0) + valor);
    porDep.set(deposito, doDep);
  }

  const idade = new Map<FaixaIdade, { faixa: FaixaIdade; itens: number; valor: number }>(
    ORDEM_FAIXA_IDADE.map((f) => [f, { faixa: f, itens: 0, valor: 0 }]),
  );
  let contados = 0;
  let valorEstoque = 0;
  let valorContado = 0;
  materiais.forEach((valor, mat) => {
    const h = historico.get(mat);
    valorEstoque += valor;
    if (h) { contados += 1; valorContado += valor; }
    const f = idade.get(faixaDeIdade(h ? diasEntre(h.ultimaData, hojeISO) : null))!;
    f.itens += 1;
    f.valor += valor;
  });

  const deps = new Map<string, CoberturaDeposito>();
  porDep.forEach((mats, deposito) => {
    const d: CoberturaDeposito = { deposito, itens: 0, contados: 0, pct: 0, valorEstoque: 0, valorContado: 0, pctValor: 0 };
    mats.forEach((valor, mat) => {
      d.itens += 1;
      d.valorEstoque += valor;
      if (historico.has(mat)) { d.contados += 1; d.valorContado += valor; }
    });
    deps.set(deposito, d);
  });

  const itens = materiais;

  const porDeposito = [...deps.values()]
    .map((d) => ({
      ...d,
      pct: d.itens > 0 ? (d.contados / d.itens) * 100 : 0,
      pctValor: d.valorEstoque > 0 ? (d.valorContado / d.valorEstoque) * 100 : 0,
    }))
    .sort((a, b) => b.itens - a.itens || a.deposito.localeCompare(b.deposito));

  return {
    total: itens.size,
    contados,
    pct: itens.size > 0 ? (contados / itens.size) * 100 : 0,
    valorEstoque,
    valorContado,
    pctValor: valorEstoque > 0 ? (valorContado / valorEstoque) * 100 : 0,
    porDeposito,
    idade: ORDEM_FAIXA_IDADE.map((f) => idade.get(f)!),
  };
}

/** Preço médio (R$/un) por código de material normalizado, da posição da ZL0024. */
export function precosPorMaterial(estoque: EstoqueItem[]): Map<string, number> {
  const soma = new Map<string, { valor: number; qtd: number }>();
  for (const e of estoque) {
    if (!e.material) continue;
    const chave = normalizeCode(e.material);
    const atual = soma.get(chave) ?? { valor: 0, qtd: 0 };
    const qtd = Number(e.quantidade) || 0;
    if (qtd > 0) {
      atual.valor += Number(e.valor_total) || 0;
      atual.qtd += qtd;
    }
    soma.set(chave, atual);
  }
  const precos = new Map<string, number>();
  soma.forEach((v, chave) => { if (v.qtd > 0 && v.valor > 0) precos.set(chave, v.valor / v.qtd); });
  return precos;
}
