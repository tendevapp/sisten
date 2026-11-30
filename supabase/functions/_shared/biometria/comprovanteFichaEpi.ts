/**
 * Comprovante de assinatura biométrica da Ficha de EPI — gerado NO SERVIDOR a
 * partir do banco (não do que o navegador mandou), depois recebe a página de
 * evidência e o Selo SISTEN.
 *
 * Também calcula o hash canônico da ficha (o "conteúdo" assinado): JSON com
 * chaves em ordem fixa, itens na ordem da ficha. Mudar um item, quantidade ou
 * CA muda o hash.
 */
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import { sha256Hex } from './evidencia.ts';

export interface FichaParaComprovante {
  id: string;
  codigo: string;
  pessoa_id: string;
  registro: string;
  nome: string;
  funcao_nome: string;
  setor: string | null;
  data_entrega: string;
  itens: {
    ordem: number;
    descricao: string;
    ca: string | null;
    codigo_sap: string | null;
    tamanho: string | null;
    quantidade: number;
    motivo: number;
  }[];
}

export const DECLARACAO_FICHA_EPI = 'Declaro que recebi os EPIs relacionados, nos termos do FRM.SEG-0008.';

/** Conteúdo canônico da ficha — a mesma função gera e confere o hash. */
export function conteudoCanonicoFicha(f: FichaParaComprovante): string {
  return JSON.stringify({
    codigo: f.codigo,
    pessoa_id: f.pessoa_id,
    registro: f.registro,
    nome: f.nome,
    funcao: f.funcao_nome,
    data_entrega: f.data_entrega,
    declaracao: DECLARACAO_FICHA_EPI,
    itens: [...f.itens].sort((a, b) => a.ordem - b.ordem).map((i) => ({
      descricao: i.descricao,
      ca: i.ca ?? '',
      codigo_sap: i.codigo_sap ?? '',
      tamanho: i.tamanho ?? '',
      quantidade: Number(i.quantidade),
      motivo: i.motivo,
    })),
  });
}

export function hashFicha(f: FichaParaComprovante): Promise<string> {
  return sha256Hex(new TextEncoder().encode(conteudoCanonicoFicha(f)));
}

const PRETO = rgb(0, 0, 0);
const CINZA = rgb(0.38, 0.38, 0.38);
/** Mesmos textos de MOTIVOS_MED (src/lib/fichaEpi.ts). */
const MOTIVOS: Record<number, string> = {
  1: 'Admissão',
  2: 'Substituição por dano justificado',
  3: 'Substituição por dano injustificado/perda',
  4: 'Mudança de função/Necessidade primária',
};

/** WinAnsi (fontes padrão do PDF) não tem alguns caracteres: troca por equivalentes. */
const limpo = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E -ÿ—–…·•'"]/g, '?');

function cortar(s: string, f: PDFFont, size: number, largura: number): string {
  let t = limpo(s);
  if (f.widthOfTextAtSize(t, size) <= largura) return t;
  while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > largura) t = t.slice(0, -1);
  return `${t}...`;
}

const dataBR = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};

/** Página 1 do comprovante: o que foi entregue e a declaração. */
export async function paginaFichaComprovante(f: FichaParaComprovante): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Comprovante de assinatura biométrica — Ficha de EPI ${f.codigo}`);
  doc.setProducer('SISTEN');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 36;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const t = (s: string, x: number, yy: number, size: number, ft: PDFFont = font, color = PRETO) =>
    page.drawText(limpo(s), { x, y: yy, size, font: ft, color });

  t('COMPROVANTE DE ASSINATURA BIOMÉTRICA', M, y, 15, bold);
  y -= 16;
  t('Termo de Responsabilidade de EPI — FRM.SEG-0008', M, y, 10, font, CINZA);
  y -= 26;

  const campo = (rot: string, val: string) => {
    t(rot, M, y, 9, bold);
    t(cortar(val, font, 9, W - M * 2 - 120), M + 120, y, 9);
    y -= 14;
  };
  campo('Ficha', f.codigo);
  campo('Colaborador', f.nome);
  campo('Registro', f.registro);
  campo('Função', f.funcao_nome);
  if (f.setor) campo('Setor', f.setor);
  campo('Data da entrega', dataBR(f.data_entrega));
  y -= 8;

  // Tabela de itens
  const cols = [
    { t: 'C.A.', w: 60 }, { t: 'QTD.', w: 40 }, { t: 'DESCRIÇÃO', w: 255 }, { t: 'TAM.', w: 40 }, { t: 'SAP', w: 58 }, { t: 'MOTIVO', w: W - M * 2 - 453 },
  ];
  const cabecalho = () => {
    let x = M;
    page.drawRectangle({ x: M, y: y - 4, width: W - M * 2, height: 16, color: rgb(0.92, 0.92, 0.92) });
    for (const c of cols) { t(c.t, x + 3, y, 7.5, bold); x += c.w; }
    y -= 18;
  };
  cabecalho();
  for (const it of [...f.itens].sort((a, b) => a.ordem - b.ordem)) {
    if (y < M + 120) {
      page = doc.addPage([W, H]);
      y = H - M;
      cabecalho();
    }
    const valores = [
      it.ca ?? '', String(Number(it.quantidade)).replace('.', ','), it.descricao, it.tamanho ?? '', it.codigo_sap ?? '',
      `${it.motivo} · ${MOTIVOS[it.motivo] ?? ''}`,
    ];
    let x = M;
    valores.forEach((v, i) => { t(cortar(v, font, 7.5, cols[i].w - 6), x + 3, y, 7.5); x += cols[i].w; });
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.3, color: CINZA });
    y -= 15;
  }
  y -= 14;
  t(DECLARACAO_FICHA_EPI, M, y, 10, bold);
  y -= 14;
  t('Assinatura do colaborador: por digital, conferida no servidor (detalhes na página de evidência).', M, y, 8.5, font, CINZA);
  return doc.save();
}
