import { describe, expect, it } from 'vitest';
import type { ContatoFornecedor } from '../types';
import {
  ASSUNTO_SOLICITACAO_DOCS, CORPO_SOLICITACAO_DOCS, chaveSolicitacao, emailsDoFornecedor, extrairEmails, montarLotesSolicitacao,
} from './avaliacaoSolicitacaoDocs';

const contato = (p: Partial<ContatoFornecedor>): ContatoFornecedor => ({ id: Math.random().toString(), created_at: '', ...p });

describe('extrairEmails', () => {
  it('separa por ; , / espaço e linha, descarta inválidos e repetidos', () => {
    expect(extrairEmails('A@x.com; b@y.com.br, lixo / a@x.com\n<c@z.io>')).toEqual(['a@x.com', 'b@y.com.br', 'c@z.io']);
    expect(extrairEmails('')).toEqual([]);
    expect(extrairEmails(null)).toEqual([]);
  });
});

describe('emailsDoFornecedor', () => {
  const contatos = [
    contato({ cod_vendor: '0000123456', fornecedor: 'ACO FORTE LTDA', email: 'vendas@acoforte.com; fiscal@acoforte.com', representante_email: 'joao@acoforte.com' }),
    contato({ cod_vendor: '', cnpj: '12.345.678/0001-90', fornecedor: 'TINTAS SA', email: 'contato@tintas.com' }),
    contato({ fornecedor: 'Elétrica Bahia', email: 'eb@eb.com' }),
    contato({ fornecedor: 'ACO FORTE LTDA FILIAL', email: 'filial@acoforte.com' }),
  ];

  it('casa pelo código SAP sem zeros à esquerda e junta geral + representante', () => {
    expect(emailsDoFornecedor({ fornecedor_codigo: '123456', fornecedor_nome: 'Aço Forte', cnpj: null }, contatos))
      .toEqual(['vendas@acoforte.com', 'fiscal@acoforte.com', 'joao@acoforte.com']);
  });

  it('sem código, casa pelo CNPJ', () => {
    expect(emailsDoFornecedor({ fornecedor_codigo: '999', fornecedor_nome: 'X', cnpj: '12345678000190' }, contatos)).toEqual(['contato@tintas.com']);
  });

  it('por nome só quando idêntico (sem acento/caixa), nunca por "contém"', () => {
    expect(emailsDoFornecedor({ fornecedor_codigo: null, fornecedor_nome: 'ELETRICA BAHIA', cnpj: null }, contatos)).toEqual(['eb@eb.com']);
    expect(emailsDoFornecedor({ fornecedor_codigo: null, fornecedor_nome: 'ACO FORTE', cnpj: null }, contatos)).toEqual([]);
  });

  it('sem cadastro devolve vazio', () => {
    expect(emailsDoFornecedor({ fornecedor_codigo: '777', fornecedor_nome: 'Ninguém', cnpj: null }, contatos)).toEqual([]);
  });
});

describe('chaveSolicitacao', () => {
  it('usa código sem zeros; sem código, nome normalizado', () => {
    expect(chaveSolicitacao({ fornecedor_codigo: '000123', fornecedor_nome: 'A' })).toBe('COD:123');
    expect(chaveSolicitacao({ fornecedor_codigo: null, fornecedor_nome: ' Elétrica  Bahia ' })).toBe('NOME:eletrica bahia');
  });
});

describe('montarLotesSolicitacao', () => {
  const destino = (n: number) => ({ fornecedor: n, emails: [`fornecedor${n}@empresa-exemplo.com.br`] });

  it('poucos destinos com texto curto: um link com o corpo e todos em cópia oculta', () => {
    const lotes = montarLotesSolicitacao({ destinos: [destino(1), destino(2)], para: 'eu@ten.ind.br', assunto: 'A', corpo: 'Olá' });
    expect(lotes).toHaveLength(1);
    expect(lotes[0].corpoNoLink).toBe(true);
    expect(lotes[0].mailto).toContain('bcc=');
    expect(decodeURIComponent(lotes[0].mailto)).toContain('bcc=fornecedor1@empresa-exemplo.com.br,fornecedor2@empresa-exemplo.com.br');
    expect(decodeURIComponent(lotes[0].mailto).startsWith('mailto:eu@ten.ind.br?')).toBe(true);
  });

  it('texto padrão não cabe: corpo sai do link e a cópia oculta é fatiada dentro do limite', () => {
    const destinos = Array.from({ length: 120 }, (_, i) => destino(i));
    const lotes = montarLotesSolicitacao({ destinos, para: '', assunto: ASSUNTO_SOLICITACAO_DOCS, corpo: CORPO_SOLICITACAO_DOCS });
    expect(lotes.length).toBeGreaterThan(1);
    for (const l of lotes) {
      expect(l.corpoNoLink).toBe(false);
      expect(l.mailto.length).toBeLessThanOrEqual(1900);
      expect(l.mailto).not.toContain('body=');
    }
    expect(lotes.flatMap(l => l.destinos.map(d => d.fornecedor))).toEqual(destinos.map(d => d.fornecedor));
  });

  it('ignora destinos sem e-mail', () => {
    expect(montarLotesSolicitacao({ destinos: [{ fornecedor: 1, emails: [] }], para: '', assunto: 'A', corpo: 'B' })).toEqual([]);
  });
});
