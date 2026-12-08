import { describe, expect, it } from 'vitest';
import {
  FRM_SUP_0003,
  FRM_SUP_0005,
  QUESTOES_FRM,
  QUESTOES_FRM_SERVICOS,
  TIPOS_OCORRENCIA,
  atuaEmMateriais,
  atuaEmServicos,
  calcularNotaFrm,
  faixaDaNota,
  formatarResumoPlanoDesenvolvimento,
  frmVencida,
  novoItemOcorrencia,
  ocorrenciasDasPendencias,
  otd,
  subtrairMeses,
  sugerirRespostasFrm,
  taxaPedidosComOcorrencia,
  tipoSugeridoDaPendencia,
  validarLancamento,
  type RefPendencia,
} from './avaliacaoFornecedores';
import type { AvaliacaoFrm } from './avaliacaoFornecedoresApi';
import { montarRelatorioFrm0013, montarRelatorioRespostas } from './avaliacaoFornecedoresRelatorio';
import { montarWorkbookFrm0013, montarWorkbookRelatorioRespostas } from './exportAvaliacaoFornecedoresExcel';
import {
  gerarPdfAvaliacaoFrm,
  gerarPdfFrm0013,
  gerarPdfRelatorioRespostas,
} from './pdfExport/exportAvaliacaoFornecedorPdf';

describe('FRM.SUP-0005 — pesos', () => {
  it('critérios somam 100% e as questões de cada critério também', () => {
    const total = FRM_SUP_0005.reduce((s, c) => s + c.peso, 0);
    expect(total).toBeCloseTo(1, 10);
    for (const c of FRM_SUP_0005) {
      expect(c.questoes.reduce((s, q) => s + q.peso, 0)).toBeCloseTo(1, 10);
    }
    expect(QUESTOES_FRM).toHaveLength(12);
  });

  it('toda pergunta citada no catálogo de ocorrências existe no FRM', () => {
    const ids = new Set(QUESTOES_FRM.map(q => q.id));
    for (const t of TIPOS_OCORRENCIA) {
      if (t.questaoFrm) expect(ids.has(t.questaoFrm)).toBe(true);
    }
  });
});

describe('calcularNotaFrm', () => {
  // Respostas da planilha anexada (TECNOTEXTIL, 30/11/2021): nota final 95%
  const planilha = {
    '1.1': 1, '1.2': 2, '2.1': 2, '2.2': 2, '3.1': 1,
    '4.1': 3, '4.2': 1, '4.3': 1, '5.1': 3, '6.1': 3, '7.1': 1, '8.1': 1,
  };

  it('reproduz a planilha: 95%, com Custo valendo 5%', () => {
    const r = calcularNotaFrm(planilha);
    expect(r.notaFinal).toBeCloseTo(0.95, 4);
    expect(r.porCriterio.CUSTO).toBeCloseTo(0.05, 4);
    expect(r.porCriterio.PRAZO).toBeCloseTo(0.2, 4);
    expect(r.porCriterio.QUALIDADE).toBeCloseTo(0.2, 4);
    expect(r.completo).toBe(true);
  });

  it('4.1 "Médio — até 5%" vale metade da questão (3 p.p. de 6)', () => {
    const r = calcularNotaFrm({ ...planilha, '4.1': 2 });
    expect(r.porCriterio.QUALIDADE).toBeCloseTo(0.17, 4);
    expect(r.notaFinal).toBeCloseTo(0.92, 4);
  });

  it('"Não aplicável" conta como atendido', () => {
    expect(calcularNotaFrm({ ...planilha, '4.3': 3 }).porCriterio.QUALIDADE).toBeCloseTo(0.2, 4);
  });

  it('marca incompleto quando falta resposta', () => {
    const r = calcularNotaFrm({ '1.1': 2 });
    expect(r.completo).toBe(false);
    expect(r.respondidas).toBe(1);
  });
});

describe('faixaDaNota', () => {
  it('classifica pelas faixas', () => {
    expect(faixaDaNota(0.95).classificacao).toBe('POSITIVA');
    expect(faixaDaNota(0.8).decisao).toBe('MANTER');
    expect(faixaDaNota(0.7).classificacao).toBe('REGULAR');
    expect(faixaDaNota(0.3).decisao).toBe('DESQUALIFICAR');
  });
});

describe('pendências → ocorrências', () => {
  const rec = (motivo: string, extra: Partial<RefPendencia> = {}): RefPendencia => ({
    ref: `REC:${motivo}-${Math.random()}`, origem: 'PEND_RECEBIMENTO', motivo, ...extra,
  });

  it('mapeia motivo do recebimento e causa da NF', () => {
    expect(tipoSugeridoDaPendencia(rec('parcial'))).toBe('PARCIAL_NAO_ALINHADA');
    expect(tipoSugeridoDaPendencia(rec('avaria'))).toBe('AVARIA');
    expect(tipoSugeridoDaPendencia({ ref: 'NF:1', origem: 'PEND_NF', causa: 'Divergência de valor, ICMS ou base de cálculo' })).toBe('NF_IMPOSTO');
    expect(tipoSugeridoDaPendencia({ ref: 'NF:2', origem: 'PEND_NF', causa: 'Outro' })).toBe('NF_DESACORDO');
  });

  it('parcial + pendência na NF viram 2 ocorrências no mesmo lançamento', () => {
    const itens = ocorrenciasDasPendencias([
      rec('parcial', { material_code: '1324813', descricao: 'FITA', qtd_pedido: 28, qtd_recebida: 10, unidade: 'UN' }),
      { ref: 'NF:9', origem: 'PEND_NF', causa: 'Nota fiscal em desacordo com o pedido', nota_fiscal: '123' },
    ]);
    expect(itens.map(i => i.tipo)).toEqual(['PARCIAL_NAO_ALINHADA', 'NF_DESACORDO']);
    expect(itens[0].descricao).toContain('pedido 28, recebido 10 UN');
    expect(itens[1].deteccao).toBe('CONFERENCIA_FISCAL');
  });

  it('várias avarias no mesmo PO viram uma ocorrência moderada', () => {
    const itens = ocorrenciasDasPendencias([rec('avaria'), rec('avaria')]);
    expect(itens).toHaveLength(1);
    expect(itens[0].gravidade).toBe(2);
    expect(itens[0].ref?.split(',')).toHaveLength(2);
  });
});

describe('validarLancamento', () => {
  it('exige fornecedor, tipo e estrelas', () => {
    expect(validarLancamento({ fornecedor_nome: '', estrelas: 3, ocorrencias: [novoItemOcorrencia('AVARIA')] })).toMatch(/fornecedor/);
    expect(validarLancamento({ fornecedor_nome: 'X', estrelas: 3, ocorrencias: [novoItemOcorrencia('')] })).toMatch(/tipo/);
    expect(validarLancamento({ fornecedor_nome: 'X', estrelas: null, ocorrencias: [novoItemOcorrencia('AVARIA')] })).toMatch(/estrelas/);
    expect(validarLancamento({ fornecedor_nome: 'X', estrelas: 3, ocorrencias: [novoItemOcorrencia('OUTRA')] })).toMatch(/Descreva/);
    expect(validarLancamento({ fornecedor_nome: 'X', estrelas: 4, ocorrencias: [novoItemOcorrencia('AVARIA')] })).toBeNull();
  });

  it('"Outros" da nota fiscal exige o texto digitado', () => {
    const sem = novoItemOcorrencia('NF_OUTROS');
    expect(sem.categoria).toBe('NOTA_FISCAL');
    expect(validarLancamento({ fornecedor_nome: 'X', estrelas: 3, ocorrencias: [sem] })).toMatch(/Outros/);
    expect(validarLancamento({ fornecedor_nome: 'X', estrelas: 3, ocorrencias: [{ ...sem, descricao: 'CST errado' }] })).toBeNull();
  });
});

describe('sugerirRespostasFrm', () => {
  it('sem ocorrência sugere o cenário limpo (MA/SMS não aplicável)', () => {
    const s = sugerirRespostasFrm({ ocorrencias: [], pedidos: 10 });
    expect(s['1.1'].valor).toBe(2);
    expect(s['3.1'].valor).toBe(1);
    expect(s['4.1'].valor).toBe(3);
    expect(s['5.1'].valor).toBe(3);
    const respostas = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.valor]));
    expect(calcularNotaFrm(respostas).notaFinal).toBeCloseTo(1, 4);
  });

  it('atraso, NF com problema e falta de retorno pesam nas perguntas certas', () => {
    const s = sugerirRespostasFrm({
      pedidos: 40,
      ocorrencias: [
        { tipo: 'PARCIAL_NAO_ALINHADA', codigo: 'OCF-1', nro_pedido: 'A' },
        { tipo: 'NF_DESACORDO', codigo: 'OCF-1', nro_pedido: 'A' },
        { tipo: 'SEM_RETORNO', codigo: 'OCF-2', nro_pedido: 'B' },
        { tipo: 'OUTRA', codigo: 'OCF-3', nro_pedido: 'C', impactos: ['PARADA'] },
      ],
    });
    expect(s['2.1'].valor).toBe(1);
    expect(s['2.2'].valor).toBe(1);
    expect(s['3.1'].valor).toBe(2);
    // 1 de 40 pedidos = 2,5% → Médio
    expect(s['4.1'].valor).toBe(2);
    expect(s['4.1'].motivo).toContain('1 de 40');
  });

  it('ocorrências de entrega pesam em Atendimento (3.1) e Qualidade (4.1)', () => {
    const s = sugerirRespostasFrm({
      pedidos: 100,
      ocorrencias: [
        { tipo: 'ENTREGA_SEM_AGENDAMENTO', nro_pedido: 'A' },
        { tipo: 'ENTREGA_DANO_TRANSPORTE', nro_pedido: 'B' },
      ],
    });
    expect(s['3.1'].valor).toBe(2);
    expect(s['4.1'].valor).toBe(2);
    expect(s['2.1'].valor).toBe(2);
  });

  it('valor diferente da cotação pesa no 1.1; NCM e alíquota no 4.1', () => {
    const s = sugerirRespostasFrm({
      pedidos: 100,
      ocorrencias: [
        { tipo: 'NF_VALOR_COTACAO', nro_pedido: 'A' },
        { tipo: 'NF_NCM', nro_pedido: 'B' },
        { tipo: 'NF_ALIQUOTA', nro_pedido: 'B' },
      ],
    });
    expect(s['1.1'].valor).toBe(1);
    expect(s['4.1'].valor).toBe(2);
    expect(s['4.1'].motivo).toContain('1 de 100');
  });

  it('4.1 acima de 5% dos pedidos vira "Alto"', () => {
    const s = sugerirRespostasFrm({
      pedidos: 10,
      ocorrencias: [{ tipo: 'AVARIA', nro_pedido: 'A' }, { tipo: 'NF_IMPOSTO', nro_pedido: 'B' }],
    });
    expect(s['4.1'].valor).toBe(1);
  });
});

describe('indicadores do painel', () => {
  it('OTD e taxa de pedidos com ocorrência', () => {
    expect(otd({ itens_entregues: 0, itens_no_prazo: 0 })).toBeNull();
    expect(otd({ itens_entregues: 4, itens_no_prazo: 3 })).toBe(0.75);
    expect(taxaPedidosComOcorrencia({ pedidos: 0, pedidos_com_ocorrencia: 1 })).toBeNull();
    expect(taxaPedidosComOcorrencia({ pedidos: 20, pedidos_com_ocorrencia: 2 })).toBe(0.1);
  });

  it('FRM vence em 12 meses', () => {
    expect(frmVencida(null, '2026-11-03')).toBe(true);
    expect(frmVencida('2025-11-04', '2026-11-03')).toBe(false);
    expect(frmVencida('2025-11-02', '2026-11-03')).toBe(true);
  });

  it('subtrairMeses respeita fim de mês', () => {
    expect(subtrairMeses('2026-11-03', 12)).toBe('2025-11-03');
    expect(subtrairMeses('2026-03-31', 1)).toBe('2026-02-28');
  });

  it('separa fornecedores de Materiais e Serviços/Contratos', () => {
    const soMat = { pedidos: 5, pedidos_materiais: 5, pedidos_servicos: 0, contratos: 0, segmento: 'MATERIAIS' as const };
    const soSrv = { pedidos: 2, pedidos_materiais: 0, pedidos_servicos: 2, contratos: 1, segmento: 'SERVICOS' as const };
    const soContrato = { pedidos: 0, pedidos_materiais: 0, pedidos_servicos: 0, contratos: 1, segmento: 'SERVICOS' as const };
    const ambos = { pedidos: 4, pedidos_materiais: 3, pedidos_servicos: 1, contratos: 1, segmento: 'AMBOS' as const };

    expect(atuaEmMateriais(soMat)).toBe(true);
    expect(atuaEmServicos(soMat)).toBe(false);
    expect(atuaEmMateriais(soSrv)).toBe(false);
    expect(atuaEmServicos(soSrv)).toBe(true);
    expect(atuaEmMateriais(soContrato)).toBe(false);
    expect(atuaEmServicos(soContrato)).toBe(true);
    expect(atuaEmMateriais(ambos)).toBe(true);
    expect(atuaEmServicos(ambos)).toBe(true);
  });
});

describe('FRM.SUP-0003 (Serviços e Contratos)', () => {
  it('critérios somam 100%, questões somam 100% em cada critério e totaliza 13 questões', () => {
    const total = FRM_SUP_0003.reduce((s, c) => s + c.peso, 0);
    expect(total).toBeCloseTo(1, 10);
    for (const c of FRM_SUP_0003) {
      expect(c.questoes.reduce((s, q) => s + q.peso, 0)).toBeCloseTo(1, 10);
    }
    expect(QUESTOES_FRM_SERVICOS).toHaveLength(13);
  });

  it('reproduz a planilha oficial FRM.SUP-0003: 94% com Atendimento em 14% quando Q3.2 = Sim', () => {
    const respostasPlanilha = {
      '1.1': 2, '1.2': 2,
      '2.1': 2,
      '3.1': 1, '3.2': 1, '3.3': 1,
      '4.1': 1, '4.2': 1, '4.3': 1,
      '5.1': 1,
      '6.1': 1,
      '7.1': 1,
      '8.1': 1,
    };
    const r = calcularNotaFrm(respostasPlanilha, 'SERVICOS');
    expect(r.completo).toBe(true);
    expect(r.porCriterio.CUSTO).toBeCloseTo(0.10, 4);
    expect(r.porCriterio.PRAZO).toBeCloseTo(0.10, 4);
    expect(r.porCriterio.ATENDIMENTO).toBeCloseTo(0.14, 4);
    expect(r.porCriterio.QUALIDADE).toBeCloseTo(0.20, 4);
    expect(r.notaFinal).toBeCloseTo(0.94, 4);
  });

  it('sugere respostas para Serviços sem ocorrência com nota 100%', () => {
    const s = sugerirRespostasFrm({ ocorrencias: [], pedidos: 3 }, 'SERVICOS');
    expect(s['2.1'].valor).toBe(2);
    expect(s['3.2'].valor).toBe(2);
    expect(s['4.3'].valor).toBe(3);
    const resp = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.valor]));
    expect(calcularNotaFrm(resp, 'SERVICOS').notaFinal).toBeCloseTo(1, 4);
  });

  it('formata o Plano de Desenvolvimento para a coluna Plano de Ação', () => {
    const txt = formatarResumoPlanoDesenvolvimento([
      { id: '1', desvio: 'Falta de supervisão', acao_corretiva: 'Alocar encarregado fixo', responsavel: 'João', prazo: '2026-12-20' },
      { id: '2', desvio: '   ', acao_corretiva: '', responsavel: '', prazo: '' },
    ]);
    expect(txt).toBe('1. Falta de supervisão -> Alocar encarregado fixo (Resp.: João | Prazo: 20/12/2026)');
  });
});

describe('Relatórios FRM.SUP-0013 e Relatório das Respostas (dados + Excel + PDF)', () => {
  const mkAv = (over: Partial<AvaliacaoFrm>): AvaliacaoFrm => ({
    id: over.id || 'id-1',
    codigo: over.codigo || 'AVF-081226-01',
    data_avaliacao: over.data_avaliacao || '2026-12-08',
    periodo_meses: 12,
    tipo: over.tipo || 'MATERIAIS',
    fornecedor_codigo: over.fornecedor_codigo ?? '100001',
    fornecedor_nome: over.fornecedor_nome || 'FORNECEDOR A',
    fornecedor_cnpj: '12345678000199',
    respostas: over.respostas || { '1.1': 2, '1.2': 2, '2.1': 2, '2.2': 2, '3.1': 1, '4.1': 3, '4.2': 1, '4.3': 1, '5.1': 3, '6.1': 3, '7.1': 1, '8.1': 1 },
    justificativas: over.justificativas || {},
    notas_criterio: over.notas_criterio || { CUSTO: 0.1, PRAZO: 0.2, ATENDIMENTO: 0.1, QUALIDADE: 0.2, MEIO_AMBIENTE: 0.1, SMS: 0.1, RESP_SOCIAL: 0.1, CONDUTA: 0.1 },
    nota_final: over.nota_final ?? 1,
    classificacao: over.classificacao || 'POSITIVA',
    decisao: over.decisao || 'MANTER',
    justificativa_final: over.justificativa_final ?? null,
    plano_desenvolvimento: over.plano_desenvolvimento || [],
    resp_avaliacao: 'André',
    resumo_periodo: {},
    criado_por: 'u1',
    criado_por_nome: 'André',
    created_at: over.created_at || '2026-12-08T10:00:00Z',
    updated_at: '2026-12-08T10:00:00Z',
  });

  const base: AvaliacaoFrm[] = [
    mkAv({ id: 'a1', codigo: 'AVF-010126-01', data_avaliacao: '2026-01-10', fornecedor_codigo: '100001', fornecedor_nome: 'ALFA', tipo: 'MATERIAIS', nota_final: 0.7, classificacao: 'REGULAR', decisao: 'DESENVOLVER' }),
    mkAv({ id: 'a2', codigo: 'AVF-081226-01', data_avaliacao: '2026-12-08', fornecedor_codigo: '100001', fornecedor_nome: 'ALFA', tipo: 'MATERIAIS', nota_final: 0.95, classificacao: 'POSITIVA', decisao: 'MANTER' }),
    mkAv({
      id: 'a3', codigo: 'AVF-081226-02', data_avaliacao: '2026-12-08', fornecedor_codigo: '100001', fornecedor_nome: 'ALFA', tipo: 'SERVICOS',
      respostas: { '1.1': 2, '1.2': 2, '2.1': 1, '3.1': 1, '3.2': 1, '3.3': 2, '4.1': 1, '4.2': 1, '4.3': 1, '5.1': 1, '6.1': 1, '7.1': 1, '8.1': 1 },
      nota_final: 0.76, classificacao: 'REGULAR', decisao: 'DESENVOLVER',
      justificativa_final: 'Necessita reforçar supervisão de campo',
      plano_desenvolvimento: [{ id: 'p1', desvio: 'Supervisão', acao_corretiva: 'Treinar encarregado', responsavel: 'Carlos', prazo: '2026-12-30' }],
    }),
    mkAv({
      id: 'a4', codigo: 'AVF-081226-03', data_avaliacao: '2026-12-05', fornecedor_codigo: '200002', fornecedor_nome: 'BETA SERVICOS', tipo: 'SERVICOS',
      respostas: { '1.1': 1, '1.2': 1, '2.1': 1, '3.1': 2, '3.2': 1, '3.3': 2, '4.1': 2, '4.2': 2, '4.3': 2, '5.1': 2, '6.1': 2, '7.1': 2, '8.1': 2 },
      nota_final: 0, classificacao: 'NEGATIVA', decisao: 'DESQUALIFICAR',
      justificativa_final: 'Descumprimento recorrente',
    }),
  ];

  it('monta FRM.SUP-0013 mantendo a última avaliação por fornecedor + classe e calcula o quadro resumo', () => {
    const rel = montarRelatorioFrm0013(base);
    expect(rel.linhas).toHaveLength(3); // ALFA Materiais (a2), ALFA Serviços (a3), BETA Serviços (a4)
    expect(rel.resumo.positivo.qtd).toBe(1);
    expect(rel.resumo.regular.qtd).toBe(1);
    expect(rel.resumo.negativo.qtd).toBe(1);
    expect(rel.resumo.total.qtd).toBe(3);
    expect(rel.ultimaAtualizacao).toBe('2026-12-08');
    const alfaSrv = rel.linhas.find(l => l.fornecedor === 'ALFA' && l.classe === 'Serviços');
    expect(alfaSrv?.planoAcao).toContain('Treinar encarregado');
    expect(alfaSrv?.acaoPlanejada).toBe('Desenvolvimento do fornecedor');
  });

  it('monta Relatório das Respostas com consolidado por questão para Materiais e Serviços', () => {
    const rel = montarRelatorioRespostas(base);
    expect(rel.linhas).toHaveLength(4);
    expect(rel.resumoPorTipo.MATERIAIS).toHaveLength(12);
    expect(rel.resumoPorTipo.SERVICOS).toHaveLength(13);
    const q32 = rel.resumoPorTipo.SERVICOS.find(q => q.questaoId === '3.2');
    expect(q32?.respondidas).toBe(2);
    expect(q32?.negativas).toBe(2);
  });

  it('gera workbooks Excel no modelo FRM.SUP-0013 e Relatório das Respostas', () => {
    const wb13 = montarWorkbookFrm0013(montarRelatorioFrm0013(base));
    expect(wb13.SheetNames).toEqual(['FRM.SUP-0013']);
    const ws = wb13.Sheets['FRM.SUP-0013'];
    expect(ws['A12']?.v).toBe('Sap.Fornecedor');
    expect(ws['B12']?.v).toBe('Fornecedor');
    expect(ws['C12']?.v).toBe('Classe');
    expect(ws['D12']?.v).toBe('Resultado');
    expect(ws['E12']?.v).toBe('Ação Planejada');
    expect(ws['F12']?.v).toBe('Justificativa');
    expect(ws['G12']?.v).toBe('Plano de Ação');
    expect(ws['E8']?.v).toBe(3); // Total no quadro resumo

    const wbResp = montarWorkbookRelatorioRespostas(montarRelatorioRespostas(base));
    expect(wbResp.SheetNames).toContain('Resumo Questões');
    expect(wbResp.SheetNames).toContain('FRM.SUP-0005 Materiais');
    expect(wbResp.SheetNames).toContain('FRM.SUP-0003 Serviços');
    expect(wbResp.SheetNames).toContain('Detalhamento');
  });

  it('gera PDFs sem erro para FRM.SUP-0003, FRM.SUP-0013 e Relatório das Respostas', async () => {
    const pdfSrv = await gerarPdfAvaliacaoFrm(base[2]);
    expect(pdfSrv.bytes.length).toBeGreaterThan(1000);
    const pdf0013 = await gerarPdfFrm0013(montarRelatorioFrm0013(base));
    expect(pdf0013.bytes.length).toBeGreaterThan(1000);
    const pdfResp = await gerarPdfRelatorioRespostas(montarRelatorioRespostas(base), 'Todos');
    expect(pdfResp.bytes.length).toBeGreaterThan(1000);
  });
});
