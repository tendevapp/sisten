/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Ava. Fornecedor › Painel › "Solicitar documentos": e-mail de homologação
 * (certificado ISO ou Termo de Compromisso) aberto no Outlook com os
 * fornecedores em cópia oculta.
 *
 * Os e-mails vêm do cadastro da página Fornecedores (`sup_fornecedores_contatos`:
 * e-mail geral + e-mail do representante). O casamento é por código SAP e, sem
 * ele, por CNPJ ou nome exato — nunca por "contém", para não mandar a
 * solicitação ao fornecedor errado.
 *
 * O `mailto:` tem teto (~2 KB no handler do Windows, ver `LIMITE_MAILTO`): o
 * texto vai pela área de transferência quando não cabe, e a lista de cópia
 * oculta é dividida em lotes que cabem — um fornecedor nunca fica dividido
 * entre dois lotes.
 *
 * Regras sem React nem consulta ao banco, testadas em `avaliacaoSolicitacaoDocs.test.ts`.
 */

import type { ContatoFornecedor } from '../types';
import { LIMITE_MAILTO } from './expedicaoEmail';
import { montarMailtoComConfig } from './emailConfigApi';

export const ASSUNTO_SOLICITACAO_DOCS = 'Documentos para Homologação';

export const CORPO_SOLICITACAO_DOCS = `Prezados, bom dia!

Estamos em processo de auditoria interna e, como parte dos procedimentos de conformidade e regularização documental de nossos fornecedores, estamos realizando a atualização dos registros referentes à certificação ISO.

Dessa forma, solicitamos, por gentileza, que verifiquem a situação de sua empresa e procedam conforme uma das orientações abaixo:

Caso possuam certificação ISO: solicitamos o envio de uma cópia da certificação vigente.
Caso não possuam certificação ISO: solicitamos o preenchimento e a assinatura do Termo de Compromisso encaminhado em anexo.

Ressaltamos que essa documentação é necessária para atender aos requisitos do processo de auditoria. Por esse motivo, pedimos, gentilmente, que o envio seja realizado impreterivelmente em até 48 horas do recebimento, considerando a necessidade de concluirmos a regularização documental dentro do prazo estabelecido.

Contamos com a colaboração e compreensão de vocês e agradecemos, desde já, pela atenção e parceria.

Atenciosamente,`;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** E-mails válidos de um texto livre (separados por vírgula, ponto e vírgula, barra, espaço ou linha), sem repetir. */
export function extrairEmails(texto: string | null | undefined): string[] {
  if (!texto) return [];
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const parte of texto.split(/[,;/\s]+/)) {
    const e = parte.trim().replace(/^<|>$/g, '').toLowerCase();
    if (!e || !EMAIL_RE.test(e) || vistos.has(e)) continue;
    vistos.add(e);
    saida.push(e);
  }
  return saida;
}

const soDigitos = (s: string | null | undefined) => (s || '').replace(/\D/g, '');
const semZeros = (s: string | null | undefined) => (s || '').trim().replace(/^0+/, '');
const nomeNorm = (s: string | null | undefined) =>
  (s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export interface FornecedorAlvo {
  fornecedor_codigo: string | null;
  fornecedor_nome: string;
  cnpj: string | null;
}

/**
 * E-mails cadastrados do fornecedor (geral + representante, de todos os
 * cadastros que casam). Código SAP decide; sem código, CNPJ; sem os dois,
 * razão social ou nome fantasia idênticos.
 */
export function emailsDoFornecedor(f: FornecedorAlvo, contatos: ContatoFornecedor[]): string[] {
  return criarBuscaEmails(contatos)(f);
}

/** Mesma regra de `emailsDoFornecedor`, com o cadastro indexado uma vez (para a tabela inteira). */
export function criarBuscaEmails(contatos: ContatoFornecedor[]): (f: FornecedorAlvo) => string[] {
  const porCod = new Map<string, ContatoFornecedor[]>();
  const porCnpj = new Map<string, ContatoFornecedor[]>();
  const porNome = new Map<string, ContatoFornecedor[]>();
  const add = (m: Map<string, ContatoFornecedor[]>, k: string, c: ContatoFornecedor) => {
    if (!k) return;
    const l = m.get(k);
    if (l) { if (!l.includes(c)) l.push(c); } else m.set(k, [c]);
  };
  for (const c of contatos) {
    add(porCod, semZeros(c.cod_vendor), c);
    const cnpj = soDigitos(c.cnpj);
    if (cnpj.length >= 11) add(porCnpj, cnpj, c);
    add(porNome, nomeNorm(c.fornecedor), c);
    add(porNome, nomeNorm(c.nome_fantasia), c);
  }
  return (f: FornecedorAlvo) => {
    const cod = semZeros(f.fornecedor_codigo);
    const cnpj = soDigitos(f.cnpj);
    const nome = nomeNorm(f.fornecedor_nome);
    const casam = (cod && porCod.get(cod))
      || (cnpj.length >= 11 && porCnpj.get(cnpj))
      || (nome && porNome.get(nome))
      || [];
    return extrairEmails(casam.flatMap(c => [c.email, c.representante_email]).filter(Boolean).join(';'));
  };
}

/** Chave do envio por fornecedor: código SAP sem zeros à esquerda; sem código, o nome normalizado. */
export function chaveSolicitacao(f: { fornecedor_codigo: string | null; fornecedor_nome: string }): string {
  const cod = semZeros(f.fornecedor_codigo);
  return cod ? `COD:${cod}` : `NOME:${nomeNorm(f.fornecedor_nome)}`;
}

export interface DestinoSolicitacao<T> {
  fornecedor: T;
  emails: string[];
}

export interface LoteSolicitacao<T> {
  destinos: DestinoSolicitacao<T>[];
  /** Link pronto para o Outlook. */
  mailto: string;
  /** `false` = o texto não coube no link: vai pela área de transferência (Ctrl+V no Outlook). */
  corpoNoLink: boolean;
}

/**
 * Divide os destinos em lotes cujo `mailto:` cabe no limite. Quando tudo cabe
 * num link só com o texto, é um lote com corpo; senão o texto sai do link
 * (área de transferência) e a cópia oculta é fatiada por fornecedor.
 */
export function montarLotesSolicitacao<T>(args: {
  destinos: DestinoSolicitacao<T>[];
  para: string;
  assunto: string;
  corpo: string;
  limite?: number;
}): LoteSolicitacao<T>[] {
  const limite = args.limite ?? LIMITE_MAILTO;
  const destinos = args.destinos.filter(d => d.emails.length > 0);
  if (!destinos.length) return [];
  const link = (ds: DestinoSolicitacao<T>[], comCorpo: boolean) =>
    montarMailtoComConfig({
      destinatarios: args.para,
      copiaOculta: unicos(ds.flatMap(d => d.emails)).join(';'),
      assunto: args.assunto,
      corpo: comCorpo ? args.corpo : '',
    });

  const unico = link(destinos, true);
  if (unico.length <= limite) return [{ destinos, mailto: unico, corpoNoLink: true }];

  const lotes: LoteSolicitacao<T>[] = [];
  let atual: DestinoSolicitacao<T>[] = [];
  for (const d of destinos) {
    const tentativa = [...atual, d];
    if (atual.length && link(tentativa, false).length > limite) {
      lotes.push({ destinos: atual, mailto: link(atual, false), corpoNoLink: false });
      atual = [d];
    } else {
      atual = tentativa;
    }
  }
  if (atual.length) lotes.push({ destinos: atual, mailto: link(atual, false), corpoNoLink: false });
  return lotes;
}

function unicos(lista: string[]): string[] {
  return Array.from(new Set(lista.map(e => e.toLowerCase())));
}
