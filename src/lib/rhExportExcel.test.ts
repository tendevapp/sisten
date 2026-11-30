import { describe, expect, it } from 'vitest';
import {
  colunaExcel, linhasPercentualHeExcel, linhasSetoresExcel, linhasTreinamentosExcel, linhasTurnosExcel,
} from './rhExportExcel';
import type { RhTreinamento } from '../types';

const dia = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${v.getMonth() + 1}-${v.getDate()}` : v);

describe('colunaExcel', () => {
  it('converte índice em letra', () => {
    expect([0, 25, 26, 27].map(colunaExcel)).toEqual(['A', 'Z', 'AA', 'AB']);
  });
});

describe('planilhas do RH', () => {
  it('setores, turnos (ordem alfabética) e percentual de HE', () => {
    expect(linhasSetoresExcel([{ id: '1', nome: 'SUPR', ativo: false, created_at: '2026-01-02' }])[1].slice(0, 2)).toEqual(['SUPR', 'Inativo']);
    expect(linhasTurnosExcel([
      { id: '1', nome: '2º TURNO', created_at: '' },
      { id: '2', nome: '1º TURNO', created_at: '' },
    ]).slice(1).map((l) => l[0])).toEqual(['1º TURNO', '2º TURNO']);
    const [, he] = linhasPercentualHeExcel([{ id: '1', dia: '2026-09-07', percentual_he: 100, created_at: '' }]);
    expect([dia(he[0]), he[1], he[2]]).toEqual(['2026-9-7', 'Segunda-feira', 100]);
  });

  it('treinamentos: rótulo do planejamento, realizado e eficácia vazia', () => {
    const t: RhTreinamento = {
      id: '1', data_treinamento: '2026-11-30', dia_semana: '', semana: 'S49', tipo_planejamento: 'NP',
      treinamento: 'NR-35', turma_horario: '08:00', tipo_treinamento: 'B', data_eficacia: null, realizado: false,
      criado_por: null, atualizado_por: null, created_at: '', updated_at: '', excluido_em: null, excluido_por: null,
    };
    const [cab, linha] = linhasTreinamentosExcel([t]);
    expect(linha).toHaveLength(cab.length);
    expect([linha[1], linha[3], linha[4], linha[7], linha[8]]).toEqual(['Segunda-feira', 'NP — Não planejado', 'NR-35', '', 'Não']);
  });
});
