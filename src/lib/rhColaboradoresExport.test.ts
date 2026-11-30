import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/supabaseClient', () => ({ supabase: {} }));
vi.mock('../db/localDb', () => ({ localDb: {} }));

import { PDFDocument } from 'pdf-lib';
import {
  TODOS_CAMPOS_COLABORADOR, camposNaOrdem, gerarColaboradoresPdf, linhasColaboradoresExcel, pdfEmPaisagem, separarPorVinculo,
} from './rhColaboradoresExport';
import type { RhPessoa } from '../types';

const pessoa = (i: number): RhPessoa => ({
  id: String(i), registro: String(173019600 + i), nome: `COLABORADOR ${i} DA SILVA`, chave_nome: null,
  macroarea: 'OPERAÇÃO', area: 'PRODUÇÃO', subsetor: 'SOLDA', cargo: 'SOLDADOR DE ESTRUTURAS METÁLICAS',
  lideranca: 'FULANO DE TAL', turno: '1º TURNO', situacao: 'ATIVO', ativo: i % 5 !== 0,
  created_at: '2026-09-01T03:00:00Z', updated_at: '2026-09-01T02:00:00+00:00', atualizado_por: null,
});

const dia = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${v.getMonth() + 1}-${v.getDate()}` : v);

describe('exportação de colaboradores', () => {
  it('todos os campos: cabeçalho, vínculo padrão CLT e data sem trocar o dia', () => {
    const [cab, linha] = linhasColaboradoresExcel([pessoa(1)]);
    expect(cab).toHaveLength(TODOS_CAMPOS_COLABORADOR.length);
    expect(linha.slice(0, 4)).toEqual(['173019601', 'COLABORADOR 1 DA SILVA', '', 'CLT']);
    expect(dia(linha[cab.indexOf('Atualizado em')])).toBe('2026-9-1');
  });

  it('só os campos escolhidos, na ordem da lista (não do clique)', () => {
    const [cab, linha] = linhasColaboradoresExcel([pessoa(5)], ['ativo', 'nome', 'registro']);
    expect(cab).toEqual(['Matrícula / CPF', 'Colaborador', 'Ativo']);
    expect(linha).toEqual(['173019605', 'COLABORADOR 5 DA SILVA', 'Não']);
  });

  it('separa CLT (sem vínculo conta como CLT) de PJ, nessa ordem', () => {
    const pj = { ...pessoa(2), tipo_vinculo: 'PJ' as const, registro: '123.456.789-00' };
    const grupos = separarPorVinculo([pj, pessoa(1), { ...pessoa(3), tipo_vinculo: 'CLT' as const }]);
    expect(grupos.map(([v, l]) => [v, l.map(p => p.id)])).toEqual([['CLT', ['1', '3']], ['PJ', ['2']]]);
    expect(separarPorVinculo([pj]).map(([v]) => v)).toEqual(['PJ']);
  });

  it('nenhum campo válido = todos', () => {
    expect(camposNaOrdem([])).toHaveLength(TODOS_CAMPOS_COLABORADOR.length);
    expect(camposNaOrdem(['xyz'])).toHaveLength(TODOS_CAMPOS_COLABORADOR.length);
  });

  it('PDF: retrato com poucas colunas, paisagem com todas', async () => {
    expect(pdfEmPaisagem(['registro', 'nome', 'cargo'])).toBe(false);
    expect(pdfEmPaisagem(TODOS_CAMPOS_COLABORADOR)).toBe(true);

    const pessoas = Array.from({ length: 120 }, (_, i) => (i % 7 === 0
      ? { ...pessoa(i + 1), tipo_vinculo: 'PJ' as const, registro: '123.456.789-00' }
      : pessoa(i + 1)));
    const paisagem = await gerarColaboradoresPdf(pessoas, TODOS_CAMPOS_COLABORADOR, { filtros: 'Ativos', geradoPor: 'TESTE' });
    const docP = await PDFDocument.load(paisagem.bytes);
    expect(docP.getPageCount()).toBeGreaterThan(1);
    const { width, height } = docP.getPage(0).getSize();
    expect(width).toBeGreaterThan(height);
    expect(paisagem.nomeArquivo).toMatch(/^RH_COLABORADORES_\d{4}-\d{2}-\d{2}\.pdf$/);

    const retrato = await gerarColaboradoresPdf(pessoas.slice(0, 3), ['registro', 'nome'], { filtros: '', geradoPor: 'TESTE' });
    const pagina = (await PDFDocument.load(retrato.bytes)).getPage(0).getSize();
    expect(pagina.height).toBeGreaterThan(pagina.width);
  });
});

describe('tabela do PDF: coluna ajustada ao texto', () => {
  it('Matrícula / CPF cabe inteira mesmo com todas as colunas em paisagem', async () => {
    const { createDoc, PdfTextWriter } = await import('./pdfExport/core');
    const { desenharTabela } = await import('./pdfExport/tabelaPdf');
    const { doc, font, fontBold } = await createDoc();
    const w = new PdfTextWriter(doc, font, fontBold, null, true);
    const desenhados: string[] = [];
    const pagina = w.getPage();
    const original = pagina.drawText.bind(pagina);
    pagina.drawText = ((texto: string, opcoes?: any) => { desenhados.push(texto); return original(texto, opcoes); }) as any;
    desenharTabela(
      w,
      Array.from({ length: 14 }, (_, i) => ({ rotulo: i === 0 ? 'Matrícula / CPF' : `Campo ${i}`, largura: i === 0 ? 50 : 90, ajustar: i === 0 })),
      [{ celulas: ['123.456.789-00', ...Array.from({ length: 13 }, () => 'TEXTO LONGO DE EXEMPLO PARA CORTAR')] }],
    );
    expect(desenhados).toContain('123.456.789-00');
    expect(desenhados).toContain('Matrícula / CPF');
  });
});
