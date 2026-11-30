/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A tela da Requisição no Balcão carrega as 500 mais recentes (pela data da
 * requisição) e todas as que ainda têm trabalho. A concluída e antiga fica fora,
 * e a busca e o filtro de período, que só filtravam o que estava na tela, não a
 * achavam — em 19/11 a RQB-101126-17 (retirada sem saldo de 10/11) ganhou doc.
 * SAP e sumiu da lista. Estas regras dizem o que buscar no banco além da lista.
 */

import { dataLocalDeTimestamp, dentroDoPeriodo, periodoAtivo, type FiltroPeriodo } from './requisicaoBalcaoAuditoria';

export type BuscaNoHistorico =
  | { tipo: 'codigo'; prefixo: string }
  | { tipo: 'doc'; doc: string };

/**
 * Código RQB (a partir de "RQB-10") ou doc. SAP (8 a 10 dígitos) vão ao banco.
 * Nome, aplicação e material ficam só na lista: pelo histórico todo seriam
 * centenas de requisições a cada tecla.
 */
export function buscaNoHistorico(busca: string): BuscaNoHistorico | null {
  const t = busca.trim().toUpperCase();
  const cod = /^RQB-?(\d{2,6})(-\d{0,3})?$/.exec(t);
  if (cod) return { tipo: 'codigo', prefixo: `RQB-${cod[1]}${cod[2] ?? ''}` };
  if (/^\d{8,10}$/.test(t)) return { tipo: 'doc', doc: t };
  return null;
}

/**
 * Faixa de datas de criação do período que a lista não cobre. `completoDesde`
 * é a data da última das recentes ('' = a lista tem todas); o próprio dia pode
 * ter ficado pela metade, então entra na faixa. null = nada a buscar.
 */
export function faixaForaDaLista(p: FiltroPeriodo, completoDesde: string): { de: string; ate: string } | null {
  if (!completoDesde || !periodoAtivo(p) || p.base !== 'criacao') return null;
  const ate = p.ate && p.ate < completoDesde ? p.ate : completoDesde;
  if (p.de && p.de > ate) return null;
  return { de: p.de, ate };
}

/** Lotes exportados no período (base exportação): as requisições deles podem ser bem mais antigas. */
export function lotesNoPeriodo(p: FiltroPeriodo, lotes: { id: string; created_at: string }[]): string[] {
  if (!periodoAtivo(p) || p.base !== 'exportacao') return [];
  return lotes.filter((l) => dentroDoPeriodo(p, null, dataLocalDeTimestamp(l.created_at))).map((l) => l.id);
}

/** Junta o que veio do banco à lista (a versão nova vence) e mantém a ordem da tela: data e criação, mais recente primeiro. */
export function mesclarRequisicoes<T extends { id: string; data: string; created_at?: string | null }>(lista: T[], extras: T[]): T[] {
  if (extras.length === 0) return lista;
  const porId = new Map(lista.map((r) => [r.id, r]));
  for (const r of extras) porId.set(r.id, r);
  return [...porId.values()].sort((a, b) => (b.data === a.data
    ? (b.created_at || '').localeCompare(a.created_at || '')
    : b.data.localeCompare(a.data)));
}

export interface ExportacaoBalcaoBuscavel {
  id: string;
  arquivo: string;
  exportado_por_nome: string | null;
  codigos: string[];
  created_at: string;
}

export interface RequisicaoBalcaoResumoBusca {
  codigo: string;
  exportacao_id: string | null;
  colaborador_nome?: string | null;
  colaborador_registro?: string | null;
  aplicacao?: string | null;
  aplicacao_pep?: string | null;
  doc_sap?: string | null;
  itens?: { material?: string | null; descricao?: string | null; doc_sap?: string | null }[];
}

export interface ExportacaoBalcaoEncontrada<T extends ExportacaoBalcaoBuscavel> {
  lote: T;
  /** Codigos RQB do lote que bateram diretamente com a busca (por codigo ou dados da requisicao). */
  codigosEncontrados: string[];
}

function normalizarTextoBusca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function formatarDataBrDeIso(iso: string): string {
  if (!iso || iso.length < 10) return '';
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

function textoDaRequisicao(r: RequisicaoBalcaoResumoBusca): string {
  const partes: string[] = [
    r.codigo,
    r.colaborador_nome ?? '',
    r.colaborador_registro ?? '',
    r.aplicacao ?? '',
    r.aplicacao_pep ?? '',
    r.doc_sap ?? '',
  ];
  for (const it of r.itens ?? []) {
    if (it.material) partes.push(it.material);
    if (it.descricao) partes.push(it.descricao);
    if (it.doc_sap) partes.push(it.doc_sap);
  }
  return normalizarTextoBusca(partes.join(' '));
}

function casaToken(texto: string, textoSemHifen: string, token: string, tokenSemHifen: string): boolean {
  return texto.includes(token) || (tokenSemHifen.length >= 3 && textoSemHifen.includes(tokenSemHifen));
}

/**
 * Filtra os lotes do Historico de Exportacoes por codigo RQB (com ou sem hifen),
 * arquivo, responsavel pela exportacao, data (DD/MM/AAAA) ou dados das requisicoes
 * vinculadas em memoria (colaborador, material, aplicacao, doc. SAP).
 */
export function filtrarExportacoesBalcao<T extends ExportacaoBalcaoBuscavel>(
  exportacoes: T[],
  busca: string,
  requisicoes: RequisicaoBalcaoResumoBusca[] = [],
): ExportacaoBalcaoEncontrada<T>[] {
  const limpa = normalizarTextoBusca(busca).trim();
  if (!limpa) {
    return exportacoes.map((lote) => ({ lote, codigosEncontrados: [] }));
  }

  const tokens = limpa.split(/\s+/).filter(Boolean);
  const tokensSemHifen = tokens.map((t) => t.replace(/-/g, ''));

  const reqPorCodigo = new Map<string, { req: RequisicaoBalcaoResumoBusca; texto: string; textoSemHifen: string }>();
  for (const r of requisicoes) {
    const texto = textoDaRequisicao(r);
    reqPorCodigo.set(r.codigo.toUpperCase(), {
      req: r,
      texto,
      textoSemHifen: texto.replace(/-/g, ''),
    });
  }

  const resultados: ExportacaoBalcaoEncontrada<T>[] = [];

  for (const lote of exportacoes) {
    const dataLocal = dataLocalDeTimestamp(lote.created_at);
    const cabecalho = normalizarTextoBusca([
      lote.arquivo,
      lote.exportado_por_nome ?? '',
      dataLocal,
      formatarDataBrDeIso(dataLocal),
    ].join(' '));
    const cabecalhoSemHifen = cabecalho.replace(/-/g, '');

    const codigosEncontrados: string[] = [];
    const textosCodigos: string[] = [];

    for (const codigo of lote.codigos) {
      const codNorm = normalizarTextoBusca(codigo);
      const codSemHifen = codNorm.replace(/-/g, '');
      const reqInfo = reqPorCodigo.get(codigo.toUpperCase());
      const textoItem = reqInfo ? `${codNorm} ${reqInfo.texto}` : codNorm;
      const textoItemSemHifen = reqInfo ? `${codSemHifen} ${reqInfo.textoSemHifen}` : codSemHifen;
      textosCodigos.push(textoItem);

      const bateTodosNoItem = tokens.every((tok, idx) =>
        casaToken(textoItem, textoItemSemHifen, tok, tokensSemHifen[idx]),
      );
      if (bateTodosNoItem) {
        codigosEncontrados.push(codigo);
      }
    }

    if (codigosEncontrados.length > 0) {
      resultados.push({ lote, codigosEncontrados });
      continue;
    }

    const textoLote = `${cabecalho} ${textosCodigos.join(' ')}`;
    const textoLoteSemHifen = `${cabecalhoSemHifen} ${textosCodigos.join(' ').replace(/-/g, '')}`;
    const bateNoLote = tokens.every((tok, idx) =>
      casaToken(textoLote, textoLoteSemHifen, tok, tokensSemHifen[idx]),
    );

    if (bateNoLote) {
      // Destaca codigos individuais que batem com algum token especifico (ex.: busca "celso rqb-271126-16").
      const codigosParciais = lote.codigos.filter((codigo) => {
        const codNorm = normalizarTextoBusca(codigo);
        const codSemHifen = codNorm.replace(/-/g, '');
        return tokens.some((tok, idx) =>
          !casaToken(cabecalho, cabecalhoSemHifen, tok, tokensSemHifen[idx])
          && casaToken(codNorm, codSemHifen, tok, tokensSemHifen[idx]),
        );
      });
      resultados.push({ lote, codigosEncontrados: codigosParciais });
    }
  }

  return resultados;
}
