/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Ava. Fornecedor › Painel › "Solicitar documentos": abre no Outlook o e-mail
 * "Documentos para Homologação" (certificado ISO ou Termo de Compromisso) com
 * os fornecedores marcados em cópia oculta. Os endereços vêm do cadastro da
 * página Fornecedores; quem não tem e-mail lá fica de fora e aparece como
 * "não enviado" na coluna Documentos, com botão para enviar à parte — nesse
 * caso (um fornecedor só) o campo de e-mails é editável.
 *
 * Texto padrão editável antes do envio. Quando o link não comporta o texto,
 * ele vai para a área de transferência e a cópia oculta é dividida em lotes
 * (regras em `lib/avaliacaoSolicitacaoDocs.ts`). Cada lote aberto é gravado em
 * `sup_aval_solicitacoes_docs`.
 */

import React, { useId, useMemo, useState } from 'react';
import { AlertTriangle, Check, FileCheck2, Mail, Paperclip, RotateCcw } from 'lucide-react';
import type { ContatoFornecedor, Profile } from '../../../types';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import {
  ASSUNTO_SOLICITACAO_DOCS, CORPO_SOLICITACAO_DOCS, chaveSolicitacao, criarBuscaEmails, extrairEmails, montarLotesSolicitacao,
  type DestinoSolicitacao, type FornecedorAlvo,
} from '../../../lib/avaliacaoSolicitacaoDocs';
import { registrarSolicitacoesDocs } from '../../../lib/avaliacaoFornecedoresApi';
import { inputCls, rotuloCls } from './ui';

export default function SolicitarDocumentosModal({
  fornecedores, contatos, user, onClose, onRegistrado,
}: {
  fornecedores: FornecedorAlvo[];
  contatos: ContatoFornecedor[];
  user: Profile;
  onClose: () => void;
  /** Chamado a cada lote aberto no Outlook (para a coluna Documentos atualizar). */
  onRegistrado: () => void;
}) {
  const toast = useToast();
  const idPara = useId();
  const idEmails = useId();
  const idAssunto = useId();
  const idCorpo = useId();
  const individual = fornecedores.length === 1;
  const buscaEmails = useMemo(() => criarBuscaEmails(contatos), [contatos]);
  const emailsCadastroIndividual = useMemo(
    () => (individual ? buscaEmails(fornecedores[0]) : []), [individual, buscaEmails, fornecedores]);

  const [para, setPara] = useState(user.email || '');
  const [assunto, setAssunto] = useState(ASSUNTO_SOLICITACAO_DOCS);
  const [corpo, setCorpo] = useState(CORPO_SOLICITACAO_DOCS);
  const [emailsManuais, setEmailsManuais] = useState(() =>
    individual ? criarBuscaEmails(contatos)(fornecedores[0]).join('; ') : '');
  const [abertos, setAbertos] = useState<Set<number>>(new Set());

  const { comEmail, semEmail } = useMemo(() => {
    const com: DestinoSolicitacao<FornecedorAlvo>[] = [];
    const sem: FornecedorAlvo[] = [];
    for (const f of fornecedores) {
      const emails = individual ? extrairEmails(emailsManuais) : buscaEmails(f);
      if (emails.length) com.push({ fornecedor: f, emails });
      else sem.push(f);
    }
    return { comEmail: com, semEmail: sem };
  }, [fornecedores, buscaEmails, individual, emailsManuais]);

  const lotes = useMemo(
    () => montarLotesSolicitacao({ destinos: comEmail, para, assunto: assunto.trim(), corpo }),
    [comEmail, para, assunto, corpo],
  );

  // Editar o texto ou os destinatários depois de abrir um lote invalida a marca de "aberto".
  const mudou = <T,>(set: (v: T) => void) => (v: T) => { set(v); setAbertos(new Set()); };

  const abrirLote = async (i: number) => {
    const lote = lotes[i];
    if (!lote) return;
    if (!lote.corpoNoLink) {
      try {
        await navigator.clipboard.writeText(corpo.replace(/\r?\n/g, '\r\n'));
      } catch {
        toast.error('Não consegui copiar o texto. Copie o texto do campo Mensagem antes de abrir o Outlook.');
        return;
      }
    }
    window.location.href = lote.mailto;
    setAbertos(prev => new Set(prev).add(i));
    if (!lote.corpoNoLink) toast.warning('Texto copiado: no Outlook, clique no corpo do e-mail e cole com Ctrl+V.');
    else toast.success('Abrindo o Outlook…');
    try {
      await registrarSolicitacoesDocs(
        lote.destinos.map(d => ({
          chave: chaveSolicitacao(d.fornecedor),
          fornecedor_codigo: d.fornecedor.fornecedor_codigo,
          fornecedor_nome: d.fornecedor.fornecedor_nome,
          cnpj: d.fornecedor.cnpj,
          emails: d.emails,
        })),
        assunto.trim(),
        user,
      );
      onRegistrado();
    } catch (e: any) {
      toast.error(`O Outlook abriu, mas o envio não foi registrado no painel: ${e?.message || 'erro desconhecido'}`);
    }
  };

  const totalEmails = new Set(comEmail.flatMap(d => d.emails)).size;

  return (
    <Modal onClose={onClose} maxWidth="max-w-2xl" ariaLabel="Solicitar documentos">
      <ModalHeader onClose={onClose}>
        <h3 className="flex items-center gap-2 text-lg font-extrabold" style={{ color: 'var(--ink-primary)' }}>
          <FileCheck2 className="h-5 w-5" style={{ color: 'var(--brand)' }} /> Solicitar documentos
        </h3>
        <p className="truncate text-xs" style={{ color: 'var(--ink-muted)' }}>
          {individual ? fornecedores[0].fornecedor_nome : `${fornecedores.length} fornecedores selecionados`} · fornecedores em cópia oculta
        </p>
      </ModalHeader>

      <ModalBody className="space-y-4">
        {individual ? (
          <div>
            <label htmlFor={idEmails} className={rotuloCls}>E-mails do fornecedor (cópia oculta)</label>
            <input id={idEmails} value={emailsManuais} onChange={e => mudou(setEmailsManuais)(e.target.value)}
              placeholder="contato@fornecedor.com.br; vendas@fornecedor.com.br" className={inputCls} />
            <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {emailsCadastroIndividual.length
                ? 'Preenchido com o cadastro da página Fornecedores. Pode editar.'
                : 'Sem e-mail no cadastro da página Fornecedores: digite o endereço. Separe vários com ponto e vírgula.'}
            </p>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <ListaFornecedores titulo={`Com e-mail (${comEmail.length})`} cor="var(--status-good)"
              itens={comEmail.map(d => ({ nome: d.fornecedor.fornecedor_nome, detalhe: d.emails.join(', ') }))} />
            <ListaFornecedores titulo={`Sem e-mail cadastrado (${semEmail.length})`} cor="var(--status-critical)"
              itens={semEmail.map(f => ({ nome: f.fornecedor_nome, detalhe: f.fornecedor_codigo || 'sem código' }))}
              vazio="Todos têm e-mail no cadastro."
              rodape={semEmail.length ? 'Ficam fora deste e-mail e aparecem como "não enviado" na coluna Documentos, com botão para enviar à parte.' : undefined} />
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={idPara} className={rotuloCls}>Para (opcional)</label>
            <input id={idPara} type="email" value={para} onChange={e => mudou(setPara)(e.target.value)} className={inputCls}
              placeholder="seu e-mail" />
          </div>
          <div>
            <label htmlFor={idAssunto} className={rotuloCls}>Assunto</label>
            <input id={idAssunto} value={assunto} onChange={e => mudou(setAssunto)(e.target.value)} className={inputCls} />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor={idCorpo} className={`${rotuloCls} mb-0`}>Mensagem</label>
            {corpo !== CORPO_SOLICITACAO_DOCS && (
              <button type="button" onClick={() => mudou(setCorpo)(CORPO_SOLICITACAO_DOCS)}
                className="inline-flex items-center gap-1 text-[11px] font-bold hover:underline" style={{ color: 'var(--brand)' }}>
                <RotateCcw className="h-3 w-3" /> Restaurar texto padrão
              </button>
            )}
          </div>
          <textarea id={idCorpo} value={corpo} onChange={e => mudou(setCorpo)(e.target.value)} rows={12} className={`${inputCls} text-xs leading-relaxed`} />
        </div>

        <p className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
          style={{ borderColor: '#f59e0b55', background: '#f59e0b14', color: 'var(--ink-secondary)' }}>
          <Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: '#b45309' }} />
          Anexe o Termo de Compromisso no Outlook antes de enviar — o link de e-mail não leva anexo.
        </p>

        {lotes.length > 1 && (
          <p className="flex items-start gap-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: '#b45309' }} />
            São {totalEmails} e-mails: não cabem num link só, então vão em {lotes.length} e-mails. Abra um de cada vez; o texto é copiado
            a cada clique — cole no corpo com Ctrl+V.
          </p>
        )}
      </ModalBody>

      <ModalFooter>
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm font-bold"
            style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}>
            {abertos.size ? 'Fechar' : 'Cancelar'}
          </button>
          {lotes.length === 0 ? (
            <button type="button" disabled className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white opacity-60"
              style={{ background: 'var(--brand)' }}>
              <Mail className="h-4 w-4" /> {individual ? 'Informe um e-mail' : 'Nenhum fornecedor com e-mail'}
            </button>
          ) : lotes.map((l, i) => (
            <button key={i} type="button" onClick={() => void abrirLote(i)}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold text-white"
              style={{ background: abertos.has(i) ? 'var(--status-good)' : 'var(--brand)' }}
              title={l.destinos.map(d => d.fornecedor.fornecedor_nome).join(', ')}>
              {abertos.has(i) ? <Check className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
              {lotes.length > 1
                ? `E-mail ${i + 1}/${lotes.length} (${l.destinos.length} forn.)`
                : 'Abrir no Outlook'}
            </button>
          ))}
        </div>
      </ModalFooter>
    </Modal>
  );
}

function ListaFornecedores({
  titulo, cor, itens, vazio, rodape,
}: {
  titulo: string;
  cor: string;
  itens: { nome: string; detalhe: string }[];
  vazio?: string;
  rodape?: string;
}) {
  return (
    <div className="rounded-lg border" style={{ borderColor: 'var(--hairline)' }}>
      <div className="border-b px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ borderColor: 'var(--hairline)', color: cor }}>
        {titulo}
      </div>
      <ul className="max-h-40 overflow-y-auto px-3 py-1.5">
        {itens.length === 0 && <li className="py-1 text-xs" style={{ color: 'var(--ink-muted)' }}>{vazio || '—'}</li>}
        {itens.map((it, i) => (
          <li key={i} className="py-1">
            <span className="block truncate text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>{it.nome}</span>
            <span className="block truncate text-[11px]" style={{ color: 'var(--ink-muted)' }} title={it.detalhe}>{it.detalhe}</span>
          </li>
        ))}
      </ul>
      {rodape && <p className="border-t px-3 py-1.5 text-[11px]" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>{rodape}</p>}
    </div>
  );
}
