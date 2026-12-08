/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regras puras dos relatórios da Avaliação de Fornecedores:
 *  - FRM.SUP-0013 (Rev. 06): Lista de Avaliação de Desempenho de Fornecedores
 *    (quadro resumo Positivo / Regular / Negativo / Total + tabela oficial).
 *  - Relatório das Respostas: detalhamento questão a questão, notas por
 *    critério, justificativas e consolidação de atendimento por questão.
 */

import {
  DECISOES_FRM,
  META_FRM,
  criteriosDoFrm,
  faixaDaNota,
  formatarResumoPlanoDesenvolvimento,
  normalizarBusca,
  questoesDoFrm,
  type DecisaoFrm,
  type TipoAvaliacaoFrm,
} from './avaliacaoFornecedores';
import type { AvaliacaoFrm } from './avaliacaoFornecedoresApi';

export type FiltroTipoRelatorio = 'TODOS' | TipoAvaliacaoFrm;
export type FiltroClassificacaoRelatorio = 'TODAS' | 'POSITIVA' | 'REGULAR' | 'NEGATIVA';

export interface FiltrosRelatorioAvaliacoes {
  tipo?: FiltroTipoRelatorio;
  classificacao?: FiltroClassificacaoRelatorio;
  inicio?: string;
  fim?: string;
  busca?: string;
  /** Quando true (padrão do FRM.SUP-0013), mantém só a avaliação mais recente por fornecedor + tipo. */
  apenasUltimaPorFornecedor?: boolean;
  unidade?: string;
}

export const ROTULO_RESULTADO_0013: Record<string, string> = {
  POSITIVA: 'Positivo',
  REGULAR: 'Regular',
  NEGATIVA: 'Negativo',
};

export function rotuloResultado0013(classificacao: string | null | undefined, notaFinal?: number): string {
  const key = classificacao || (notaFinal != null ? faixaDaNota(notaFinal).classificacao : '');
  return ROTULO_RESULTADO_0013[key] || key || '-';
}

export function rotuloAcaoPlanejada(decisao: DecisaoFrm | string | null | undefined): string {
  return DECISOES_FRM.find(d => d.valor === decisao)?.rotulo || String(decisao || '-');
}

function chaveFornecedorTipo(a: Pick<AvaliacaoFrm, 'fornecedor_codigo' | 'fornecedor_nome' | 'tipo'>): string {
  const base = a.fornecedor_codigo?.trim() || `NOME:${normalizarBusca(a.fornecedor_nome)}`;
  return `${base}|${a.tipo}`;
}

export function filtrarAvaliacoesRelatorio(
  avaliacoes: AvaliacaoFrm[],
  filtros: FiltrosRelatorioAvaliacoes = {},
): AvaliacaoFrm[] {
  const {
    tipo = 'TODOS',
    classificacao = 'TODAS',
    inicio,
    fim,
    busca,
    apenasUltimaPorFornecedor = false,
  } = filtros;
  const termo = normalizarBusca(busca);

  const filtradas = avaliacoes.filter(a => {
    if (tipo !== 'TODOS' && a.tipo !== tipo) return false;
    const cls = a.classificacao || faixaDaNota(a.nota_final).classificacao;
    if (classificacao !== 'TODAS' && cls !== classificacao) return false;
    if (inicio && a.data_avaliacao < inicio) return false;
    if (fim && a.data_avaliacao > fim) return false;
    if (termo) {
      const alvo = normalizarBusca(
        `${a.codigo} ${a.fornecedor_codigo} ${a.fornecedor_nome} ${a.fornecedor_cnpj} ${a.resp_avaliacao} ${a.justificativa_final}`,
      );
      if (!alvo.includes(termo)) return false;
    }
    return true;
  });

  // Ordena mais recente primeiro para desempate determinístico
  const ordenadas = [...filtradas].sort((a, b) => {
    const d = b.data_avaliacao.localeCompare(a.data_avaliacao);
    if (d !== 0) return d;
    return (b.created_at || '').localeCompare(a.created_at || '');
  });

  if (!apenasUltimaPorFornecedor) return ordenadas;

  const vistos = new Set<string>();
  const ultimas: AvaliacaoFrm[] = [];
  for (const a of ordenadas) {
    const k = chaveFornecedorTipo(a);
    if (vistos.has(k)) continue;
    vistos.add(k);
    ultimas.push(a);
  }
  return ultimas;
}

function resumirJustificativa(a: AvaliacaoFrm): string {
  if (a.justificativa_final?.trim()) return a.justificativa_final.trim();
  const partes = Object.entries(a.justificativas || {})
    .filter(([, v]) => v?.trim())
    .map(([q, v]) => `Q${q}: ${v.trim()}`);
  return partes.join(' | ');
}

// ---------------------------------------------------------------------------
// FRM.SUP-0013 — Lista de Avaliação de Desempenho de Fornecedores
// ---------------------------------------------------------------------------

export interface LinhaFrm0013 {
  id: string;
  codigoAvaliacao: string;
  dataAvaliacao: string;
  tipo: TipoAvaliacaoFrm;
  codigoFormulario: string;
  sapFornecedor: string;
  fornecedor: string;
  classe: string;
  notaFinal: number;
  classificacao: 'POSITIVA' | 'REGULAR' | 'NEGATIVA';
  resultado: string;
  decisao: DecisaoFrm;
  acaoPlanejada: string;
  justificativa: string;
  planoAcao: string;
}

export interface ContagemResultado0013 {
  qtd: number;
  pct: number;
}

export interface RelatorioFrm0013 {
  formCode: 'FRM.SUP-0013';
  revisao: 'Rev.: 06';
  dataRevisao: '21/11/2023';
  procedimento: 'Monitorar - PO.SUP-0003 / PO.SUP-0005';
  unidade: string;
  ultimaAtualizacao: string | null;
  resumo: {
    positivo: ContagemResultado0013;
    regular: ContagemResultado0013;
    negativo: ContagemResultado0013;
    total: ContagemResultado0013;
  };
  linhas: LinhaFrm0013[];
}

export function montarRelatorioFrm0013(
  avaliacoes: AvaliacaoFrm[],
  filtros: FiltrosRelatorioAvaliacoes = {},
): RelatorioFrm0013 {
  const selecionadas = filtrarAvaliacoesRelatorio(avaliacoes, {
    apenasUltimaPorFornecedor: true,
    ...filtros,
  });

  const linhas: LinhaFrm0013[] = selecionadas
    .map(a => {
      const cls = (a.classificacao || faixaDaNota(a.nota_final).classificacao) as 'POSITIVA' | 'REGULAR' | 'NEGATIVA';
      const meta = META_FRM[a.tipo];
      return {
        id: a.id,
        codigoAvaliacao: a.codigo || '-',
        dataAvaliacao: a.data_avaliacao,
        tipo: a.tipo,
        codigoFormulario: meta.codigoForm,
        sapFornecedor: a.fornecedor_codigo || '-',
        fornecedor: a.fornecedor_nome,
        classe: meta.rotuloClasse,
        notaFinal: a.nota_final,
        classificacao: cls,
        resultado: rotuloResultado0013(cls, a.nota_final),
        decisao: a.decisao,
        acaoPlanejada: rotuloAcaoPlanejada(a.decisao),
        justificativa: resumirJustificativa(a),
        planoAcao: formatarResumoPlanoDesenvolvimento(a.plano_desenvolvimento),
      };
    })
    .sort((a, b) => a.fornecedor.localeCompare(b.fornecedor, 'pt-BR') || a.classe.localeCompare(b.classe, 'pt-BR'));

  const totalQtd = linhas.length;
  const posQtd = linhas.filter(l => l.classificacao === 'POSITIVA').length;
  const regQtd = linhas.filter(l => l.classificacao === 'REGULAR').length;
  const negQtd = linhas.filter(l => l.classificacao === 'NEGATIVA').length;
  const pct = (q: number) => (totalQtd > 0 ? Math.round((q / totalQtd) * 10000) / 10000 : 0);

  const ultimaAtualizacao = selecionadas.reduce<string | null>(
    (max, a) => (!max || a.data_avaliacao > max ? a.data_avaliacao : max),
    null,
  );

  return {
    formCode: 'FRM.SUP-0013',
    revisao: 'Rev.: 06',
    dataRevisao: '21/11/2023',
    procedimento: 'Monitorar - PO.SUP-0003 / PO.SUP-0005',
    unidade: filtros.unidade || '1130',
    ultimaAtualizacao,
    resumo: {
      positivo: { qtd: posQtd, pct: pct(posQtd) },
      regular: { qtd: regQtd, pct: pct(regQtd) },
      negativo: { qtd: negQtd, pct: pct(negQtd) },
      total: { qtd: totalQtd, pct: totalQtd > 0 ? 1 : 0 },
    },
    linhas,
  };
}

// ---------------------------------------------------------------------------
// Relatório das Respostas (questão a questão + resumo por pergunta)
// ---------------------------------------------------------------------------

export interface RespostaQuestaoDetalhe {
  questaoId: string;
  criterioId: string;
  criterioRotulo: string;
  texto: string;
  valor: number | null;
  rotuloOpcao: string;
  nota: number | null;
  justificativa: string;
}

export interface LinhaRelatorioRespostas {
  avaliacao: AvaliacaoFrm;
  codigoForm: string;
  classe: string;
  resultado: string;
  acaoPlanejada: string;
  planoResumo: string;
  respostas: RespostaQuestaoDetalhe[];
}

export interface ResumoQuestaoAgregado {
  questaoId: string;
  criterioId: string;
  criterioTitulo: string;
  texto: string;
  respondidas: number;
  positivas: number;
  parciais: number;
  negativas: number;
  taxaAtendimento: number | null;
  contagemOpcoes: { valor: number; rotulo: string; qtd: number }[];
}

export interface RelatorioRespostas {
  linhas: LinhaRelatorioRespostas[];
  resumoPorTipo: Record<TipoAvaliacaoFrm, ResumoQuestaoAgregado[]>;
  mediaNotaGeral: number | null;
}

export function montarRelatorioRespostas(
  avaliacoes: AvaliacaoFrm[],
  filtros: FiltrosRelatorioAvaliacoes = {},
): RelatorioRespostas {
  const selecionadas = filtrarAvaliacoesRelatorio(avaliacoes, {
    apenasUltimaPorFornecedor: false,
    ...filtros,
  });

  const linhas: LinhaRelatorioRespostas[] = selecionadas.map(a => {
    const meta = META_FRM[a.tipo];
    const criterios = criteriosDoFrm(a.tipo);
    const respostas: RespostaQuestaoDetalhe[] = [];
    for (const c of criterios) {
      for (const q of c.questoes) {
        const val = a.respostas?.[q.id] ?? null;
        const opt = val != null ? q.opcoes.find(o => o.valor === val) : undefined;
        respostas.push({
          questaoId: q.id,
          criterioId: c.id,
          criterioRotulo: c.rotuloCurto,
          texto: q.texto,
          valor: val,
          rotuloOpcao: opt?.rotulo ?? 'Sem resposta',
          nota: opt ? opt.nota : null,
          justificativa: (a.justificativas?.[q.id] || '').trim(),
        });
      }
    }
    return {
      avaliacao: a,
      codigoForm: meta.codigoForm,
      classe: meta.rotuloClasse,
      resultado: rotuloResultado0013(a.classificacao, a.nota_final),
      acaoPlanejada: rotuloAcaoPlanejada(a.decisao),
      planoResumo: formatarResumoPlanoDesenvolvimento(a.plano_desenvolvimento),
      respostas,
    };
  });

  const montarResumoTipo = (tipo: TipoAvaliacaoFrm): ResumoQuestaoAgregado[] => {
    const doTipo = selecionadas.filter(a => a.tipo === tipo);
    const criterios = criteriosDoFrm(tipo);
    const out: ResumoQuestaoAgregado[] = [];
    for (const c of criterios) {
      for (const q of c.questoes) {
        let respondidas = 0;
        let positivas = 0;
        let parciais = 0;
        let negativas = 0;
        let somaNota = 0;
        const contagem = new Map<number, number>();
        for (const a of doTipo) {
          const val = a.respostas?.[q.id];
          const opt = val != null ? q.opcoes.find(o => o.valor === val) : undefined;
          if (!opt) continue;
          respondidas++;
          somaNota += opt.nota;
          contagem.set(opt.valor, (contagem.get(opt.valor) || 0) + 1);
          if (opt.nota >= 1) positivas++;
          else if (opt.nota > 0) parciais++;
          else negativas++;
        }
        out.push({
          questaoId: q.id,
          criterioId: c.id,
          criterioTitulo: c.titulo,
          texto: q.texto,
          respondidas,
          positivas,
          parciais,
          negativas,
          taxaAtendimento: respondidas > 0 ? Math.round((somaNota / respondidas) * 10000) / 10000 : null,
          contagemOpcoes: q.opcoes.map(o => ({ valor: o.valor, rotulo: o.rotulo, qtd: contagem.get(o.valor) || 0 })),
        });
      }
    }
    return out;
  };

  const mediaNotaGeral = selecionadas.length > 0
    ? Math.round((selecionadas.reduce((s, a) => s + a.nota_final, 0) / selecionadas.length) * 10000) / 10000
    : null;

  return {
    linhas,
    resumoPorTipo: {
      MATERIAIS: montarResumoTipo('MATERIAIS'),
      SERVICOS: montarResumoTipo('SERVICOS'),
    },
    mediaNotaGeral,
  };
}

/** Lista ordenada de IDs de questões de um formulário (para cabeçalhos de tabela/Excel). */
export function idsQuestoesPorTipo(tipo: TipoAvaliacaoFrm): string[] {
  return questoesDoFrm(tipo).map(q => q.id);
}
