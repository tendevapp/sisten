import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/supabaseClient', () => ({ supabase: {} }));

import { separarDocsSap } from './solicitacaoExtraApi';

describe('separarDocsSap', () => {
  it('aceita vírgula, espaço, ponto e vírgula e quebra de linha, sem repetir', () => {
    expect(separarDocsSap('4904107765, 4904107766')).toEqual(['4904107765', '4904107766']);
    expect(separarDocsSap(' 4904107765;4904107766\n4904107765 ')).toEqual(['4904107765', '4904107766']);
  });

  it('vazio ou sem número = nenhum documento', () => {
    expect(separarDocsSap('')).toEqual([]);
    expect(separarDocsSap('doc ,  ')).toEqual([]);
  });
});
