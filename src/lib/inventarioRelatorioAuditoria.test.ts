import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/supabaseClient', () => ({ supabase: {} }));
vi.mock('../db/localDb', () => ({ localDb: {} }));

import { PDFDocument } from 'pdf-lib';
import { coberturaAnalise, linhasAnalise, precosPorMaterial } from './inventarioAnalise';
import { filtrarItensRelatorio, montarRelatorioAuditoria, type InventarioRelatorio } from './inventarioRelatorioAuditoria';
import { diasContagensLancadas, gerarRelatorioInventarioAuditoriaPdf } from './pdfExport/exportInventarioAuditoriaPdf';
import type { ContagemInventario, ItemInventario } from './inventarioCiclico';
import type { EstoqueItem } from '../types';

const contagem = (numero: number, quantidade: number, quando: string, divergente = false): ContagemInventario => ({
  id: `c${numero}-${quando}`, numero, quantidade, divergente, endereco_encontrado: null, validade: null,
  observacao: null, contado_por_nome: 'JOAO', created_at: quando,
});

const item = (p: Partial<ItemInventario> & Pick<ItemInventario, 'material' | 'deposito' | 'status'>): ItemInventario => ({
  id: `${p.material}-${p.deposito}`, ordem: 1, descricao: `ITEM ${p.material}`, unidade: 'UN', classe: 'A',
  saldo_sistema: 10, qtd_final: 10, diferenca: 0, alerta: null, encerrado_em: null, contagens: [], ...p,
});

const inventarios: InventarioRelatorio[] = [
  {
    id: 'inv1', codigo: 'INV-101126-01', data: '2026-11-10', criterio: 'Classe A', status: 'concluido',
    criado_por_nome: 'MARIA', conferente_nome: 'JOSE',
    itens: [
      item({ material: '100', deposito: '0001', status: 'conferido', contagens: [contagem(1, 10, '2026-11-10T12:00:00Z')] }),
      item({
        material: '200', deposito: '0001', status: 'divergente', saldo_sistema: 10, qtd_final: 8, diferenca: -2,
        contagens: [contagem(1, 8, '2026-11-10T12:30:00Z', true), contagem(2, 8, '2026-11-10T14:00:00Z', true)],
      }),
    ],
  },
  {
    id: 'inv2', codigo: 'INV-201126-01', data: '2026-11-20', criterio: null, status: 'concluido',
    criado_por_nome: 'MARIA', conferente_nome: null,
    itens: [
      item({ material: '100', deposito: '0001', status: 'conferido', contagens: [contagem(1, 10, '2026-11-20T11:00:00Z')] }),
      item({ material: '300', deposito: '0004', status: 'conferido', contagens: [contagem(1, 5, '2026-11-20T11:30:00Z')] }),
    ],
  },
];

const estoque: EstoqueItem[] = [
  { id: 1, material: '100', deposito: '0001', quantidade: 10, valor_total: 100, umb: 'UN', txt_breve_material: 'PARAFUSO' },
  { id: 2, material: '200', deposito: '0001', quantidade: 8, valor_total: 4000, umb: 'KG', txt_breve_material: 'TINTA' },
  { id: 3, material: '300', deposito: '0004', quantidade: 5, valor_total: 50, umb: 'UN', txt_breve_material: 'LUVA' },
  { id: 4, material: '400', deposito: '0004', quantidade: 1, valor_total: 999, umb: 'UN', txt_breve_material: 'NUNCA CONTADO' },
] as EstoqueItem[];

function relatorio() {
  const linhas = linhasAnalise(inventarios, precosPorMaterial(estoque));
  return montarRelatorioAuditoria(linhas, inventarios, estoque, coberturaAnalise(estoque, inventarios, '2026-12-02'));
}

describe('montarRelatorioAuditoria', () => {
  it('itens: um por material × depósito, do maior valor de estoque atual para o menor', () => {
    const rel = relatorio();
    expect(rel.itens.map((i) => i.material)).toEqual(['200', '100', '300']);
    expect(rel.itens[0]).toMatchObject({ valorEstoqueAtual: 4000, saldoAtual: 8, unidade: 'UN', diferenca: -2, status: 'divergente' });
    expect(rel.valorEstoqueItensContados).toBe(4150);
  });

  it('item contado em dois inventários fica com o mais recente e as datas das contagens dele', () => {
    const i100 = relatorio().itens.find((i) => i.material === '100')!;
    expect(i100).toMatchObject({ inventario: 'INV-201126-01', ultimaData: '2026-11-20', vezesContado: 2 });
    expect(i100.datasContagens).toEqual(['2026-11-20T11:00:00Z']);
    const i200 = relatorio().itens.find((i) => i.material === '200')!;
    expect(i200.datasContagens).toEqual(['2026-11-10T12:30:00Z', '2026-11-10T14:00:00Z']);
  });

  it('inventários: mais recente primeiro, com 1ª e última contagem lançada', () => {
    const [recente, antigo] = relatorio().inventarios;
    expect(recente).toMatchObject({ codigo: 'INV-201126-01', itens: 2, acuracidade: 100, responsavel: 'MARIA' });
    expect(antigo).toMatchObject({
      codigo: 'INV-101126-01', conferidos: 1, divergentes: 1, acuracidade: 50, conferente: 'JOSE',
      primeiraContagem: '2026-11-10T12:00:00Z', ultimaContagem: '2026-11-10T14:00:00Z', totalContagens: 3,
    });
  });

  it('filtro de itens: "já tiveram divergência" inclui quem divergiu e bateu na recontagem', () => {
    const recontado: InventarioRelatorio = {
      id: 'inv9', codigo: 'INV-280126-01', data: '2026-11-28', criterio: null, status: 'concluido',
      criado_por_nome: null, conferente_nome: null,
      itens: [item({
        material: '300', deposito: '0004', status: 'conferido',
        contagens: [contagem(1, 4, '2026-11-28T12:00:00Z', true), contagem(2, 5, '2026-11-28T13:00:00Z')],
      })],
    };
    const invs = [...inventarios, recontado];
    const rel = montarRelatorioAuditoria(
      linhasAnalise(invs, precosPorMaterial(estoque)), invs, estoque, coberturaAnalise(estoque, invs, '2026-12-02'),
    );
    const de = (f: Parameters<typeof filtrarItensRelatorio>[1]) => filtrarItensRelatorio(rel.itens, f).map((i) => i.material).sort();
    expect(de('todos')).toEqual(['100', '200', '300']);
    expect(de('divergentes')).toEqual(['200']);
    expect(de('ja_divergiram')).toEqual(['200', '300']);
    expect(de('conferidos')).toEqual(['100', '300']);
    expect(de('em_aberto')).toEqual([]);
  });

  it('depósitos: acuracidade do recorte junto da cobertura da ZL0024', () => {
    const rel = relatorio();
    const d1 = rel.depositos.find((d) => d.deposito === '0001')!;
    const d4 = rel.depositos.find((d) => d.deposito === '0004')!;
    expect(d1).toMatchObject({ encerrados: 3, conferidos: 2, divergentes: 1, itensEstoque: 2, itensContados: 2 });
    expect(d4).toMatchObject({ encerrados: 1, acuracidade: 100, itensEstoque: 2, itensContados: 1, pctCobertura: 50, valorEstoque: 1049 });
    expect(rel.divergencias.map((l) => l.material)).toEqual(['200']);
  });
});

describe('PDF do relatório de inventário para auditoria', () => {
  it('contagem lançada: quantas vezes e dia/mês, sem hora', () => {
    expect(diasContagensLancadas(['2026-11-10T13:00:00Z'], '2026-11-10')).toBe('1x: 10/11');
    expect(diasContagensLancadas(['2026-11-10T13:00:00Z', '2026-11-10T15:00:00Z'], '2026-11-10')).toBe('2x: 10/11');
    expect(diasContagensLancadas(['2026-11-10T13:00:00Z', '2026-11-12T13:00:00Z', '2026-11-12T15:00:00Z'], '2026-11-10'))
      .toBe('3x: 10/11, 12/11');
    expect(diasContagensLancadas([], '2026-08-19')).toBe('1x: 19/08');
  });

  it('gera o documento com várias páginas quando há muitos itens', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const muitos: InventarioRelatorio[] = [...inventarios, {
      id: 'inv3', codigo: 'INV-251126-01', data: '2026-11-25', criterio: 'Rua 04 – “anexo”', status: 'aberto',
      criado_por_nome: 'ANDRÉ', conferente_nome: 'CONCEIÇÃO',
      itens: Array.from({ length: 90 }, (_, n) => item({
        material: String(5000 + n), deposito: n % 3 === 0 ? '0004' : '0002',
        status: n % 7 === 0 ? 'divergente' : n % 11 === 0 ? 'pendente' : 'conferido',
        saldo_sistema: 20, qtd_final: n % 7 === 0 ? 17 : 20, diferenca: n % 7 === 0 ? -3 : 0,
        descricao: `MATERIAL DE TESTE COM DESCRIÇÃO LONGA NÚMERO ${n} PARA TRUNCAR NA COLUNA`,
        contagens: [contagem(1, 20, '2026-11-25T10:00:00Z')],
      })),
    }];
    const est = [...estoque, ...Array.from({ length: 90 }, (_, n) => ({
      id: 100 + n, material: String(5000 + n), deposito: n % 3 === 0 ? '0004' : '0002',
      quantidade: 20, valor_total: 1000 * (n + 1), umb: 'UN', txt_breve_material: `MATERIAL ${n}`,
    }))] as EstoqueItem[];
    const linhas = linhasAnalise(muitos, precosPorMaterial(est));
    const rel = montarRelatorioAuditoria(linhas, muitos, est, coberturaAnalise(est, muitos, '2026-12-02'));
    const pdf = await gerarRelatorioInventarioAuditoriaPdf(rel, {
      periodo: 'Todo o histórico', depositos: [], outrosFiltros: '', posicaoEstoqueEm: '2026-12-01T09:00:00Z', emitidoPor: 'ANDRÉ',
    });
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBeGreaterThan(2);
    expect(pdf.nomeArquivo).toMatch(/^relatorio-inventario-auditoria-analitico-\d{4}-\d{2}-\d{2}\.pdf$/);

    const sintetico = await gerarRelatorioInventarioAuditoriaPdf(rel, {
      periodo: 'Todo o histórico', depositos: ['0002'], outrosFiltros: 'Classe A', posicaoEstoqueEm: null, emitidoPor: 'ANDRÉ',
    }, { modo: 'sintetico', itens: 'todos', divergencias: true });
    expect((await PDFDocument.load(sintetico.bytes)).getPageCount()).toBeLessThan(doc.getPageCount());
    expect(sintetico.nomeArquivo).toMatch(/-sintetico-/);

    const soDivergentes = await gerarRelatorioInventarioAuditoriaPdf(rel, {
      periodo: 'Todo o histórico', depositos: [], outrosFiltros: '', posicaoEstoqueEm: null, emitidoPor: 'ANDRÉ',
    }, { modo: 'analitico', itens: 'ja_divergiram', divergencias: false });
    expect((await PDFDocument.load(soDivergentes.bytes)).getPageCount()).toBeLessThan(doc.getPageCount());

    const destino = process.env.RELATORIO_PDF_DIR;
    if (destino) {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(`${destino}/inventario-auditoria.pdf`, pdf.bytes);
      writeFileSync(`${destino}/inventario-auditoria-sintetico.pdf`, sintetico.bytes);
      writeFileSync(`${destino}/inventario-auditoria-ja-divergiram.pdf`, soDivergentes.bytes);
    }
  });
});
