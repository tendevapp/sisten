/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de separacao espacial e equalizacao de carga das fichas de contagem
 * por duplas no Inventario Ciclico (FRM.ALM-0015), a partir da base ZL0024.
 */

import type { EstoqueItem } from '../types';
import { doisDigitos, extrairBlocosDaPosicao, interpretarPosicao, separarPosicoes } from './gembaEndereco';
import { descreverPosicao } from './gembaLayout';
import { chaveMaterial, depositoForaDoInventario, type ClasseCurva } from './inventarioCiclico';
import { grupoDoRoteiro } from './inventarioRoteiro';

export type ModoBalanceamentoDuplas = 'esforco' | 'itens';

export interface DuplaConfig {
  codigo: string;
  integrantes: string;
  rotulo: string;
}

export interface ItemExtraInventario {
  material: string;
  descricao?: string | null;
  umb?: string | null;
  deposito?: string | null;
  classe?: ClasseCurva | string | null;
  marcador?: string;
  contagensIniciais?: (number | null)[];
}

export interface ItemBaseZl0024 {
  chave: string;
  material: string;
  descricao: string;
  umb: string;
  stockUl: number;
  valorTotal: number;
  pmm: number;
  depositoPrincipal: string;
  depositos: string[];
  posicoes: string[];
  posicaoPrincipal: string;
  localDescricao: string;
  grupoArea: string;
  chavePrateleira: string;
  rotuloPrateleira: string;
  ordemRoteiro: string;
  semPosicao: boolean;
  pesoEsforco: number;
  classe: string;
  contagensIniciais: (number | null)[];
}

export interface ItemFichaDupla {
  ordemNaFicha: number;
  item: ItemBaseZl0024;
  dupla1: string;
  dupla2: string;
  marcadorSelecao: string;
}

export interface FichaDupla {
  dupla: DuplaConfig;
  duplaRecontagem: string;
  itens: ItemFichaDupla[];
  totalItens: number;
  esforcoEstimadoMin: number;
  cargaTotal: number;
  prateleiras: string[];
  areasResumo: string;
}

export interface LinhaMasterInventarioTen {
  item: ItemBaseZl0024;
  selecionado: boolean;
  marcadorSelecao: string;
  dupla1: string;
  dupla2: string;
  ordemNaFicha: number | null;
}

export interface OpcoesPacoteFichasDuplas {
  estoque: EstoqueItem[];
  quantidadeDuplas: number;
  integrantesPorDupla?: string[];
  modoBalanceamento?: ModoBalanceamentoDuplas;
  depositosFiltro?: string[];
  apenasComSaldo?: boolean;
  materiaisSelecionados?: Iterable<string>;
  itensExtras?: ItemExtraInventario[];
  posicoesExtras?: Map<string, string[]>;
  incluirNaoSelecionadosNaMaster?: boolean;
  marcadorPadrao?: string;
}

export interface PacoteFichasDuplas {
  duplas: DuplaConfig[];
  fichas: FichaDupla[];
  linhasMaster: LinhaMasterInventarioTen[];
  baseZl0024: ItemBaseZl0024[];
  totalSelecionados: number;
  esforcoTotalMin: number;
}

const comparadorNatural = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const UNIDADES_MEDICAO_PESAGEM = /^(KG|G|L|M|M2|M3|LT|TON|TO|GAL)$/i;

/**
 * Previsão de tempo em horas: 135 min -> "2h15", 40 min -> "0h40".
 * O esforço é calculado em minutos; a tela, o PDF e a planilha mostram em horas.
 */
export function formatarHorasEstimadas(minutos: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(minutos) ? minutos : 0));
  return `${Math.floor(total / 60)}h${String(total % 60).padStart(2, '0')}`;
}

/** Converte indice 0-based em codigo alfabetico de planilha/dupla: 0->A, 25->Z, 26->AA. */
export function codigoLetraDupla(indice: number): string {
  let n = Math.max(0, Math.floor(indice));
  let codigo = '';
  do {
    codigo = String.fromCharCode(65 + (n % 26)) + codigo;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return codigo;
}

export function gerarCodigosDuplas(quantidade: number, integrantesPorDupla: string[] = []): DuplaConfig[] {
  const qtd = Math.max(1, Math.min(50, Math.floor(Number(quantidade) || 1)));
  return Array.from({ length: qtd }, (_, i) => {
    const codigo = codigoLetraDupla(i);
    const integrantes = (integrantesPorDupla[i] ?? '').trim();
    return {
      codigo,
      integrantes,
      rotulo: integrantes ? `Dupla ${codigo} — ${integrantes}` : `Dupla ${codigo}`,
    };
  });
}

function extrairFamiliaMaterial(descricao: string): string {
  const limpo = descricao
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  const primeira = limpo.split(/\s+/)[0] ?? '';
  return primeira.length >= 2 ? primeira : 'GERAL';
}

function calcularPesoEsforco(umb: string, qtdPosicoes: number): number {
  const base = 2;
  const medicao = UNIDADES_MEDICAO_PESAGEM.test(umb.trim()) ? 2 : 0;
  const deslocamentoLocal = qtdPosicoes === 0 ? 1 : Math.max(0, qtdPosicoes - 1);
  return base + medicao + deslocamentoLocal;
}

function classificarPrateleira(posicaoPrincipal: string, depositoPrincipal: string, descricao: string) {
  if (!posicaoPrincipal) {
    const familia = extrairFamiliaMaterial(descricao);
    return {
      chavePrateleira: `SEM_POS|${depositoPrincipal}|${familia}`,
      rotuloPrateleira: `Sem posição (Dep. ${depositoPrincipal})`,
      ordemRoteiro: `99|${depositoPrincipal}|${familia}`,
      grupoArea: 'Sem posição na ZL0024',
      localDescricao: `Depósito ${depositoPrincipal} · Sem endereço na ZL0024`,
      semPosicao: true,
    };
  }

  const end = interpretarPosicao(posicaoPrincipal);
  const grupoArea = grupoDoRoteiro(posicaoPrincipal);
  const localDescricao = descreverPosicao(posicaoPrincipal) ?? grupoArea;

  if (end?.tipo === 'prateleira') {
    const bl = doisDigitos(end.bloco);
    const ehAnexo = end.deposito === '0004' && end.bloco >= 13;
    const ordemArea = ehAnexo
      ? '06|0004_anexo'
      : end.deposito === '0001'
      ? '01|0001'
      : end.deposito === '0002'
      ? '02|0002'
      : end.deposito === '0003'
      ? '03|0003'
      : end.deposito === '0004'
      ? '04|0004_hall'
      : end.deposito === '0005'
      ? '05|0005'
      : `07|${end.deposito}`;

    return {
      chavePrateleira: `PRAT|${end.deposito}|${bl}`,
      rotuloPrateleira: `${grupoArea.replace(/\s*›\s*/g, ' · ')} · Bl. ${bl}`,
      ordemRoteiro: `${ordemArea}|${bl}`,
      grupoArea,
      localDescricao,
      semPosicao: false,
    };
  }

  if (end?.tipo === 'zona') {
    return {
      chavePrateleira: `ZONA|${end.zona}`,
      rotuloPrateleira: grupoArea,
      ordemRoteiro: `08|${end.zona}`,
      grupoArea,
      localDescricao,
      semPosicao: false,
    };
  }

  if (end?.tipo === 'deposito') {
    return {
      chavePrateleira: `DEP|${end.deposito}|${end.bruto}`,
      rotuloPrateleira: end.bruto,
      ordemRoteiro: `07|${end.deposito}|99|${end.bruto}`,
      grupoArea,
      localDescricao,
      semPosicao: false,
    };
  }

  const blocosExt = extrairBlocosDaPosicao(posicaoPrincipal);
  const idExt = blocosExt[0] ? `BL${blocosExt[0]}` : (end?.bruto ?? posicaoPrincipal);
  return {
    chavePrateleira: `FORA|${idExt}`,
    rotuloPrateleira: blocosExt[0] ? `Externo · Bl. ${blocosExt[0]}` : posicaoPrincipal,
    ordemRoteiro: `09|${idExt}`,
    grupoArea,
    localDescricao,
    semPosicao: false,
  };
}

export function consolidarBaseZl0024(
  estoque: EstoqueItem[],
  opcoes?: {
    depositos?: string[];
    posicoesExtras?: Map<string, string[]>;
    itensExtras?: ItemExtraInventario[];
  },
): ItemBaseZl0024[] {
  const filtroDep = new Set((opcoes?.depositos ?? []).map((d) => d.trim().padStart(4, '0')).filter(Boolean));
  const extrasPorChave = new Map<string, ItemExtraInventario>();
  for (const ex of opcoes?.itensExtras ?? []) {
    const ch = chaveMaterial(ex.material);
    if (ch) extrasPorChave.set(ch, ex);
  }

  interface Acumulador {
    material: string;
    descricao: string;
    umb: string;
    stockUl: number;
    valorTotal: number;
    precoMedioFallback: number;
    qtdPorDeposito: Map<string, number>;
    posicoes: Set<string>;
  }

  const porChave = new Map<string, Acumulador>();

  for (const e of estoque) {
    const material = String(e.material ?? '').trim();
    const dep = String(e.deposito ?? '').trim().padStart(4, '0');
    if (!material || !e.deposito || depositoForaDoInventario(dep)) continue;
    const chave = chaveMaterial(material);
    if (!chave) continue;

    let acc = porChave.get(chave);
    if (!acc) {
      acc = {
        material,
        descricao: String(e.txt_breve_material ?? '').trim(),
        umb: String(e.umb ?? 'UN').trim() || 'UN',
        stockUl: 0,
        valorTotal: 0,
        precoMedioFallback: Number(e.preco_medio) || 0,
        qtdPorDeposito: new Map(),
        posicoes: new Set(),
      };
      porChave.set(chave, acc);
    }

    const qtd = Number(e.quantidade) || 0;
    const val = Number(e.valor_total) || 0;
    acc.stockUl += qtd;
    acc.valorTotal += val;
    if (!acc.precoMedioFallback && Number(e.preco_medio) > 0) {
      acc.precoMedioFallback = Number(e.preco_medio);
    }
    acc.qtdPorDeposito.set(dep, (acc.qtdPorDeposito.get(dep) ?? 0) + qtd);
    for (const p of separarPosicoes(e.posicao_estoque)) acc.posicoes.add(p);
    const posExtra = opcoes?.posicoesExtras?.get(`${chave}|${dep}`) ?? opcoes?.posicoesExtras?.get(chave);
    if (posExtra) for (const p of posExtra) acc.posicoes.add(p);
  }

  // Garante inclusao de itens extras (ex.: itens ja gravados num inventario aberto mesmo sem saldo atual)
  for (const [chave, ex] of extrasPorChave.entries()) {
    if (porChave.has(chave)) continue;
    const dep = String(ex.deposito ?? '0001').trim().padStart(4, '0');
    const posSet = new Set<string>();
    const posExtra = opcoes?.posicoesExtras?.get(`${chave}|${dep}`) ?? opcoes?.posicoesExtras?.get(chave);
    if (posExtra) for (const p of posExtra) posSet.add(p);
    porChave.set(chave, {
      material: String(ex.material).trim(),
      descricao: String(ex.descricao ?? '').trim(),
      umb: String(ex.umb ?? 'UN').trim() || 'UN',
      stockUl: 0,
      valorTotal: 0,
      precoMedioFallback: 0,
      qtdPorDeposito: new Map([[dep, 0]]),
      posicoes: posSet,
    });
  }

  const resultado: ItemBaseZl0024[] = [];
  for (const [chave, acc] of porChave.entries()) {
    const extra = extrasPorChave.get(chave);
    if (filtroDep.size > 0 && !extra) {
      const temNoFiltro = [...acc.qtdPorDeposito.keys()].some((d) => filtroDep.has(d));
      if (!temNoFiltro) continue;
    }

    const depositos = [...acc.qtdPorDeposito.keys()].sort();
    const depCandidatos = [...acc.qtdPorDeposito.entries()].filter(
      ([d]) => filtroDep.size === 0 || filtroDep.has(d),
    );
    const depositoPrincipal =
      (depCandidatos.length > 0 ? depCandidatos : [...acc.qtdPorDeposito.entries()])
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '0001';

    const posicoes = [...acc.posicoes].sort(comparadorNatural.compare);
    const posicaoPrincipal = posicoes[0] ?? '';
    const infoPrat = classificarPrateleira(posicaoPrincipal, depositoPrincipal, acc.descricao);
    const pmm = acc.stockUl > 0 ? acc.valorTotal / acc.stockUl : acc.precoMedioFallback;

    resultado.push({
      chave,
      material: acc.material,
      descricao: acc.descricao || String(extra?.descricao ?? ''),
      umb: acc.umb || String(extra?.umb ?? 'UN'),
      stockUl: Math.round(acc.stockUl * 1000) / 1000,
      valorTotal: Math.round(acc.valorTotal * 100) / 100,
      pmm,
      depositoPrincipal,
      depositos,
      posicoes,
      posicaoPrincipal,
      localDescricao: infoPrat.localDescricao,
      grupoArea: infoPrat.grupoArea,
      chavePrateleira: infoPrat.chavePrateleira,
      rotuloPrateleira: infoPrat.rotuloPrateleira,
      ordemRoteiro: infoPrat.ordemRoteiro,
      semPosicao: infoPrat.semPosicao,
      pesoEsforco: calcularPesoEsforco(acc.umb, posicoes.length),
      classe: String(extra?.classe ?? ''),
      contagensIniciais: extra?.contagensIniciais ?? [null, null, null],
    });
  }

  return resultado.sort(
    (a, b) => comparadorNatural.compare(a.descricao, b.descricao) || comparadorNatural.compare(a.material, b.material),
  );
}

/**
 * Programacao dinamica exata para fatiar `m` clusters contiguos em `k` intervalos
 * nao vazios minimizando o gargalo (maior carga de uma dupla) e, em empate, a
 * soma dos quadrados das cargas (menor variancia entre todas as duplas).
 */
function particionarClustersContiguos(pesos: number[], k: number): [number, number][] {
  const m = pesos.length;
  if (m === 0 || k <= 0) return [];
  if (k === 1) return [[0, m]];
  if (k >= m) return pesos.map((_, idx) => [idx, idx + 1]);

  const pref = new Array<number>(m + 1).fill(0);
  for (let i = 0; i < m; i++) pref[i + 1] = pref[i] + pesos[i];

  const INF = Number.POSITIVE_INFINITY;
  const dpMax: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(m + 1).fill(INF));
  const dpSq: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(m + 1).fill(INF));
  const corte: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(m + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    const s = pref[i];
    dpMax[1][i] = s;
    dpSq[1][i] = s * s;
  }

  const EPS = 1e-9;
  for (let p = 2; p <= k; p++) {
    for (let i = p; i <= m; i++) {
      for (let t = p - 1; t < i; t++) {
        const seg = pref[i] - pref[t];
        const candMax = Math.max(dpMax[p - 1][t], seg);
        const candSq = dpSq[p - 1][t] + seg * seg;
        if (
          candMax < dpMax[p][i] - EPS ||
          (Math.abs(candMax - dpMax[p][i]) <= EPS && candSq < dpSq[p][i] - EPS)
        ) {
          dpMax[p][i] = candMax;
          dpSq[p][i] = candSq;
          corte[p][i] = t;
        }
      }
    }
  }

  const intervalos: [number, number][] = [];
  let fim = m;
  for (let p = k; p >= 2; p--) {
    const ini = corte[p][fim];
    intervalos.push([ini, fim]);
    fim = ini;
  }
  intervalos.push([0, fim]);
  return intervalos.reverse();
}

function ordenarItensNoRoteiro(itens: ItemBaseZl0024[]): ItemBaseZl0024[] {
  return [...itens].sort((a, b) => {
    if (a.semPosicao !== b.semPosicao) return a.semPosicao ? 1 : -1;
    return (
      comparadorNatural.compare(a.ordemRoteiro, b.ordemRoteiro) ||
      comparadorNatural.compare(a.posicaoPrincipal, b.posicaoPrincipal) ||
      comparadorNatural.compare(a.descricao, b.descricao) ||
      comparadorNatural.compare(a.material, b.material)
    );
  });
}

function resumirPrateleiras(prateleiras: string[]): string {
  if (prateleiras.length === 0) return 'Nenhum item atribuído';
  // Agrupa prefixos de area com blocos (ex.: "Rua 02 · Bl. 01", "Rua 02 · Bl. 02" -> "Rua 02 (Bl. 01–02)")
  const grupos = new Map<string, string[]>();
  const avulsos: string[] = [];

  for (const p of prateleiras) {
    const m = /^(.+?)\s*·\s*Bl\.\s*(\d+)$/.exec(p);
    if (m) {
      const area = m[1].trim();
      const lista = grupos.get(area) ?? [];
      if (!lista.includes(m[2])) lista.push(m[2]);
      grupos.set(area, lista);
    } else if (!avulsos.includes(p)) {
      avulsos.push(p);
    }
  }

  const partes: string[] = [];
  for (const [area, blocos] of grupos.entries()) {
    const ord = [...blocos].sort((a, b) => Number(a) - Number(b));
    if (ord.length === 1) {
      partes.push(`${area} (Bl. ${ord[0]})`);
    } else {
      partes.push(`${area} (Bl. ${ord[0]}–${ord[ord.length - 1]})`);
    }
  }
  partes.push(...avulsos);
  return partes.join(' · ');
}

export function gerarPacoteFichasDuplas(opcoes: OpcoesPacoteFichasDuplas): PacoteFichasDuplas {
  const modo = opcoes.modoBalanceamento ?? 'esforco';
  const duplas = gerarCodigosDuplas(opcoes.quantidadeDuplas, opcoes.integrantesPorDupla);
  const k = duplas.length;
  const marcadorPadrao = opcoes.marcadorPadrao ?? 'X';

  const baseBruta = consolidarBaseZl0024(opcoes.estoque, {
    depositos: opcoes.depositosFiltro,
    posicoesExtras: opcoes.posicoesExtras,
    itensExtras: opcoes.itensExtras,
  });

  const chavesSelecionadas = opcoes.materiaisSelecionados
    ? new Set(Array.from(opcoes.materiaisSelecionados, (m) => chaveMaterial(m)).filter(Boolean))
    : null;

  const marcadorPorChave = new Map<string, string>();
  for (const ex of opcoes.itensExtras ?? []) {
    if (ex.marcador) marcadorPorChave.set(chaveMaterial(ex.material), ex.marcador);
  }

  const baseZl0024 = opcoes.apenasComSaldo
    ? baseBruta.filter((i) => i.stockUl > 0 || (chavesSelecionadas?.has(i.chave) ?? false))
    : baseBruta;

  const selecionados = chavesSelecionadas
    ? baseZl0024.filter((i) => chavesSelecionadas.has(i.chave))
    : baseZl0024;

  const pesoDe = (item: ItemBaseZl0024) => (modo === 'itens' ? 1 : item.pesoEsforco);

  // 1. Separa itens com endereco fisico (blocos/zonas indivisiveis) e itens sem posicao
  const localizados = ordenarItensNoRoteiro(selecionados.filter((i) => !i.semPosicao));
  const semPosicao = ordenarItensNoRoteiro(selecionados.filter((i) => i.semPosicao));

  interface Cluster {
    chave: string;
    itens: ItemBaseZl0024[];
    peso: number;
  }

  const mapaClustersLoc = new Map<string, Cluster>();
  for (const item of localizados) {
    let cl = mapaClustersLoc.get(item.chavePrateleira);
    if (!cl) {
      cl = { chave: item.chavePrateleira, itens: [], peso: 0 };
      mapaClustersLoc.set(item.chavePrateleira, cl);
    }
    cl.itens.push(item);
    cl.peso += pesoDe(item);
  }
  const clustersLoc = [...mapaClustersLoc.values()];

  const buckets: ItemBaseZl0024[][] = Array.from({ length: k }, () => []);
  const cargaBuckets = new Array<number>(k).fill(0);

  if (clustersLoc.length >= k) {
    // Caso ideal (M >= K): nenhum bloco/prateleira e dividido entre duas duplas!
    const intervalos = particionarClustersContiguos(
      clustersLoc.map((c) => c.peso),
      k,
    );
    intervalos.forEach(([ini, fim], idxDupla) => {
      for (let c = ini; c < fim; c++) {
        buckets[idxDupla].push(...clustersLoc[c].itens);
        cargaBuckets[idxDupla] += clustersLoc[c].peso;
      }
    });
  } else if (clustersLoc.length > 0) {
    // Menos blocos fisicos do que duplas (0 < M < K)
    const temSemPosSuficiente = clustersLoc.length + semPosicao.length >= k && semPosicao.length >= k - clustersLoc.length;
    if (temSemPosSuficiente) {
      // Mantem cada bloco 100% intacto em uma dupla e deixa as demais receberem os clusters sem posicao
      clustersLoc.forEach((cl, idx) => {
        buckets[idx].push(...cl.itens);
        cargaBuckets[idx] += cl.peso;
      });
    } else {
      // Unico caso em que ha menos blocos que duplas e quase nenhum item sem posicao:
      // reparte as duplas proporcionalmente ao peso de cada bloco, fatiando por andar/apto em ordem.
      const maxDuplasAtivas = Math.min(k, localizados.length);
      const quotas = new Array<number>(clustersLoc.length).fill(1);
      let restantes = Math.max(0, maxDuplasAtivas - clustersLoc.length);
      while (restantes > 0) {
        let melhor = 0;
        let maiorMedia = -1;
        for (let i = 0; i < clustersLoc.length; i++) {
          if (quotas[i] >= clustersLoc[i].itens.length) continue;
          const media = clustersLoc[i].peso / quotas[i];
          if (media > maiorMedia) {
            maiorMedia = media;
            melhor = i;
          }
        }
        if (maiorMedia < 0) break;
        quotas[melhor] += 1;
        restantes -= 1;
      }

      let cursorDupla = 0;
      clustersLoc.forEach((cl, i) => {
        const q = quotas[i];
        if (q <= 1) {
          buckets[cursorDupla].push(...cl.itens);
          cargaBuckets[cursorDupla] += cl.peso;
          cursorDupla += 1;
        } else {
          const subIntervalos = particionarClustersContiguos(
            cl.itens.map((it) => pesoDe(it)),
            q,
          );
          subIntervalos.forEach(([ini, fim]) => {
            for (let idxItem = ini; idxItem < fim; idxItem++) {
              buckets[cursorDupla].push(cl.itens[idxItem]);
              cargaBuckets[cursorDupla] += pesoDe(cl.itens[idxItem]);
            }
            cursorDupla += 1;
          });
        }
      });
    }
  }

  // 2. Distribui itens sem posicao na ZL0024 agrupados por deposito + familia (LPT na dupla mais leve)
  if (semPosicao.length > 0) {
    const mapaFamilias = new Map<string, Cluster>();
    for (const item of semPosicao) {
      let cl = mapaFamilias.get(item.chavePrateleira);
      if (!cl) {
        cl = { chave: item.chavePrateleira, itens: [], peso: 0 };
        mapaFamilias.set(item.chavePrateleira, cl);
      }
      cl.itens.push(item);
      cl.peso += pesoDe(item);
    }

    let clustersSemPos = [...mapaFamilias.values()].sort((a, b) => b.peso - a.peso);
    // Se nao havia nenhum item localizado e ha menos familias do que duplas, subdivide familias grandes
    if (clustersLoc.length === 0 && clustersSemPos.length < Math.min(k, semPosicao.length)) {
      clustersSemPos = semPosicao.map((it) => ({ chave: it.chave, itens: [it], peso: pesoDe(it) }));
    }

    for (const cl of clustersSemPos) {
      let idxMaisLeve = 0;
      for (let d = 1; d < k; d++) {
        if (cargaBuckets[d] < cargaBuckets[idxMaisLeve]) idxMaisLeve = d;
      }
      buckets[idxMaisLeve].push(...cl.itens);
      cargaBuckets[idxMaisLeve] += cl.peso;
    }
  }

  // 3. Monta as fichas finais ordenadas pelo roteiro do galpao e indexa cada material
  const atribuicaoPorChave = new Map<string, { dupla1: string; dupla2: string; ordemNaFicha: number; marcador: string }>();

  const fichas: FichaDupla[] = duplas.map((dupla, idx) => {
    const duplaRecontagem = k >= 2 ? duplas[(idx + 1) % k].codigo : '';
    const ordenados = ordenarItensNoRoteiro(buckets[idx]);
    const prateleiras: string[] = [];
    for (const it of ordenados) {
      if (!prateleiras.includes(it.rotuloPrateleira)) prateleiras.push(it.rotuloPrateleira);
    }

    const itensFicha: ItemFichaDupla[] = ordenados.map((it, pos) => {
      const ordemNaFicha = pos + 1;
      const marcadorSelecao = marcadorPorChave.get(it.chave) ?? marcadorPadrao;
      atribuicaoPorChave.set(it.chave, {
        dupla1: dupla.codigo,
        dupla2: duplaRecontagem,
        ordemNaFicha,
        marcador: marcadorSelecao,
      });
      return {
        ordemNaFicha,
        item: it,
        dupla1: dupla.codigo,
        dupla2: duplaRecontagem,
        marcadorSelecao,
      };
    });

    const esforcoEstimadoMin = ordenados.reduce((s, it) => s + it.pesoEsforco, 0);
    return {
      dupla,
      duplaRecontagem,
      itens: itensFicha,
      totalItens: itensFicha.length,
      esforcoEstimadoMin,
      cargaTotal: cargaBuckets[idx],
      prateleiras,
      areasResumo: resumirPrateleiras(prateleiras),
    };
  });

  // 4. Monta linhas da aba consolidada INVENTARIO TEN (ordem alfabetica de TxtBreveMaterial, igual ao modelo)
  const incluirTodos = opcoes.incluirNaoSelecionadosNaMaster ?? Boolean(chavesSelecionadas);
  const fonteMaster = incluirTodos ? baseZl0024 : selecionados;

  const linhasMaster: LinhaMasterInventarioTen[] = fonteMaster.map((it) => {
    const atrib = atribuicaoPorChave.get(it.chave);
    if (!atrib) {
      return {
        item: it,
        selecionado: false,
        marcadorSelecao: '',
        dupla1: '',
        dupla2: '',
        ordemNaFicha: null,
      };
    }
    return {
      item: it,
      selecionado: true,
      marcadorSelecao: atrib.marcador,
      dupla1: atrib.dupla1,
      dupla2: atrib.dupla2,
      ordemNaFicha: atrib.ordemNaFicha,
    };
  });

  return {
    duplas,
    fichas,
    linhasMaster,
    baseZl0024,
    totalSelecionados: selecionados.length,
    esforcoTotalMin: fichas.reduce((s, f) => s + f.esforcoEstimadoMin, 0),
  };
}
