import { describe, expect, it } from 'vitest';
import type { PortRegistroTransporte } from '../types';
import {
  atrasosPorDiaDaSemana,
  ausenciasDeRotasRegulares,
  avaliarChegadas,
  padronizarEmpresaTransporte,
  resumirChegadas,
  resumoPorJanela,
  type JanelaChegada,
} from './relatorioChegadasTransporte';
import {
  criarAbasLancamentosTransportesExcel,
  criarAbasRelatorioChegadasExcel,
} from './portariaTransportesExcel';

const MANHA: JanelaChegada = {
  id: 'm',
  nome: 'Manhã',
  inicio: '05:00',
  fim: '09:00',
  limite: '06:45',
  tolerancia_min: 10,
  ordem: 1,
  ativo: true,
};

let seq = 0;
const reg = (o: Partial<PortRegistroTransporte> = {}): PortRegistroTransporte => ({
  id: `t-${++seq}`,
  codigo_formulario: 'FRM.SGP-0009',
  numero_protocolo: `TRP-021226-0${seq}`,
  data: '2026-12-01',
  turno: 'MANHA',
  vigilante: 'CARLOS',
  veiculo: 'Ônibus',
  placa: 'AAA1A11',
  empresa: 'GUIMARÃES',
  hora_chegada: '06:40',
  hora_saida: '07:05',
  motorista: 'JOSE SILVA',
  motorista_doc_tipo: 'CNH',
  motorista_documento: '12345678901',
  rota: 'R1',
  ocupacao: 'SIM',
  observacoes: null,
  status: 'FINALIZADO',
  criado_por: null,
  created_at: '',
  updated_at: '',
  ...o,
});

describe('padronizarEmpresaTransporte', () => {
  it('padroniza todas as grafias de Guimarães / Guimaraes para GUIMARAES', () => {
    expect(padronizarEmpresaTransporte('Guimarães')).toBe('GUIMARAES');
    expect(padronizarEmpresaTransporte('GUIMARÃES')).toBe('GUIMARAES');
    expect(padronizarEmpresaTransporte('Guimaraes ')).toBe('GUIMARAES');
    expect(padronizarEmpresaTransporte('  guimarães  ')).toBe('GUIMARAES');
    expect(padronizarEmpresaTransporte('LOCACAO GUIMARÃES')).toBe('LOCACAO GUIMARAES');
  });

  it('mantém outras empresas em maiúsculo sem alterar o nome', () => {
    expect(padronizarEmpresaTransporte('pedro taxi')).toBe('PEDRO TAXI');
    expect(padronizarEmpresaTransporte('  PARTICULAR ')).toBe('PARTICULAR');
    expect(padronizarEmpresaTransporte('')).toBe('');
    expect(padronizarEmpresaTransporte(null)).toBe('');
  });
});

describe('criarAbasLancamentosTransportesExcel', () => {
  it('monta aba Lançamentos com empresa padronizada e data local segura', () => {
    const abas = criarAbasLancamentosTransportesExcel([
      reg({ empresa: 'Guimarães', status: 'NO_PATIO', hora_saida: null }),
    ]);

    expect(abas).toHaveLength(1);
    expect(abas[0].nome).toBe('Lançamentos');
    expect(abas[0].datas).toEqual([0]);

    const [cabecalho, linha] = abas[0].linhas;
    expect(cabecalho).toContain('Empresa');
    expect(linha[0]).toBeInstanceOf(Date);
    expect((linha[0] as Date).getDate()).toBe(1);
    expect(linha[1]).toBe('Manhã');
    expect(linha[4]).toBe('No Pátio');
    expect(linha[7]).toBe('GUIMARAES');
  });
});

describe('criarAbasRelatorioChegadasExcel', () => {
  it('gera todas as abas do relatório com empresa padronizada para GUIMARAES', () => {
    const dias = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
    const registros = [
      ...dias.map((d) => reg({ data: d, rota: 'R1', empresa: 'Guimarães', hora_chegada: '06:40' })),
      ...dias.slice(0, 4).map((d, i) =>
        reg({
          data: d,
          rota: 'R2',
          empresa: i % 2 === 0 ? 'GUIMARÃES' : 'Guimaraes',
          placa: 'BBB2B22',
          hora_chegada: i < 3 ? '07:10' : '06:40',
        }),
      ),
    ];

    const chegadas = avaliarChegadas(registros, [MANHA]);
    const abas = criarAbasRelatorioChegadasExcel({
      de: '2026-11-23',
      ate: '2026-11-27',
      filtros: { rota: '', empresa: 'Guimarães', ocupacao: 'todas' },
      chegadas,
      resumo: resumirChegadas(chegadas),
      porJanela: resumoPorJanela(chegadas, [MANHA]),
      ausencias: ausenciasDeRotasRegulares(chegadas, [MANHA]),
      semana: atrasosPorDiaDaSemana(chegadas),
    });

    expect(abas.map((a) => a.nome)).toEqual([
      'Resumo',
      'Por Leva',
      'Chegadas',
      'Atrasos',
      'Recorrências',
      'Faltas de Rotas',
      'Dia da Semana',
    ]);

    const abaResumo = abas.find((a) => a.nome === 'Resumo')!;
    const linhaFiltroEmpresa = abaResumo.linhas.find((l) => l[0] === 'Filtro — Empresa');
    expect(linhaFiltroEmpresa?.[1]).toBe('GUIMARAES');

    const abaAtrasos = abas.find((a) => a.nome === 'Atrasos')!;
    expect(abaAtrasos.linhas).toHaveLength(4); // cabeçalho + 3 atrasos
    expect(abaAtrasos.linhas.slice(1).every((l) => l[3] === 'GUIMARAES')).toBe(true);

    const abaRecorrencias = abas.find((a) => a.nome === 'Recorrências')!;
    const empresasRec = abaRecorrencias.linhas.filter((l) => l[0] === 'Empresa');
    expect(empresasRec).toHaveLength(1);
    expect(empresasRec[0][1]).toBe('GUIMARAES');

    const abaFaltas = abas.find((a) => a.nome === 'Faltas de Rotas')!;
    expect(abaFaltas.linhas).toHaveLength(2); // cabeçalho + R2 faltou em 27/11
    expect(abaFaltas.linhas[1][1]).toBe('R2');
  });
});
