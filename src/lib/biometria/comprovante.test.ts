import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  conteudoCanonicoFicha, hashFicha, paginaFichaComprovante, type FichaParaComprovante,
} from '../../../supabase/functions/_shared/biometria/comprovanteFichaEpi';

const ficha: FichaParaComprovante = {
  id: '00000000-0000-0000-0000-000000000001',
  codigo: 'EPI-301126-01',
  pessoa_id: '00000000-0000-0000-0000-000000000002',
  registro: '000123',
  nome: 'JOÃO DA SILVA',
  funcao_nome: 'MONTADOR',
  setor: 'PRODUÇÃO',
  data_entrega: '2026-11-30',
  itens: [
    { ordem: 1, descricao: 'ÓCULOS DE PROTEÇÃO', ca: '23456', codigo_sap: '400100', tamanho: null, quantidade: 1, motivo: 1 },
    { ordem: 0, descricao: 'LUVA DE VAQUETA', ca: '12345', codigo_sap: '400200', tamanho: 'G', quantidade: 2, motivo: 2 },
  ],
};

describe('comprovante da Ficha de EPI', () => {
  it('hash canônico não depende da ordem em que os itens chegam', async () => {
    const invertida = { ...ficha, itens: [...ficha.itens].reverse() };
    expect(await hashFicha(invertida)).toBe(await hashFicha(ficha));
    expect(JSON.parse(conteudoCanonicoFicha(ficha)).itens[0].descricao).toBe('LUVA DE VAQUETA');
  });

  it('qualquer mudança de item muda o hash', async () => {
    const outra = { ...ficha, itens: ficha.itens.map((i) => (i.ordem === 0 ? { ...i, quantidade: 3 } : i)) };
    expect(await hashFicha(outra)).not.toBe(await hashFicha(ficha));
  });

  it('gera a página do comprovante com acentos e muitos itens', async () => {
    const muitos = { ...ficha, itens: Array.from({ length: 60 }, (_, i) => ({ ...ficha.itens[0], ordem: i, descricao: `ITEM ${i} — PROTEÇÃO` })) };
    const pdf = await paginaFichaComprovante(muitos);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
});
