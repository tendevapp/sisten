/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Ava. Fornecedor › Indicar avaliador: o comprador marca com @ quem deve
 * responder o FRM.SUP-0005/0003 do fornecedor (quem recebeu o material ou
 * acompanhou o serviço). O indicado recebe a notificação e responde em
 * Geral › Pendências › Ava. Fornecedor, vendo só a descrição do que foi
 * comprado — sem valores.
 */

import React, { useId, useMemo, useRef, useState } from 'react';
import { AtSign, Loader2, Send, UserPlus, X } from 'lucide-react';
import type { Profile } from '../../../types';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import { localDb } from '../../../db/localDb';
import { META_FRM, type TipoAvaliacaoFrm } from '../../../lib/avaliacaoFornecedores';
import { indicarAvaliadores, type FornecedorOpcao } from '../../../lib/avaliacaoFornecedoresApi';
import { Chip, inputCls, rotuloCls } from './ui';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function IndicarAvaliadorModal({
  fornecedor, tiposPossiveis, onClose, onIndicado,
}: {
  fornecedor: FornecedorOpcao;
  /** Formulários que o fornecedor atende (materiais, serviços ou os dois). */
  tiposPossiveis: TipoAvaliacaoFrm[];
  onClose: () => void;
  onIndicado: () => void;
}) {
  const toast = useToast();
  const opcoesTipo = tiposPossiveis.length ? tiposPossiveis : (['MATERIAIS', 'SERVICOS'] as TipoAvaliacaoFrm[]);
  const [tipo, setTipo] = useState<TipoAvaliacaoFrm>(opcoesTipo[0]);
  const [meses, setMeses] = useState(12);
  const [escolhidos, setEscolhidos] = useState<Profile[]>([]);
  const [termo, setTermo] = useState('');
  const [aberto, setAberto] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const idBusca = useId();
  const idMensagem = useId();

  const setores = useMemo(() => new Map(localDb.getSectors().map(s => [s.id, s.name])), []);
  const ativos = useMemo(
    () => localDb.getProfiles()
      .filter(p => p.status === 'ativo' && p.name)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [],
  );

  const sugestoes = useMemo(() => {
    const t = semAcento(termo.replace(/^@/, '').trim());
    const ja = new Set(escolhidos.map(e => e.id));
    return ativos
      .filter(p => !ja.has(p.id))
      .filter(p => !t || semAcento(`${p.name} ${p.email || ''} ${setores.get(p.sector_id || '') || ''}`).includes(t))
      .slice(0, 8);
  }, [termo, ativos, escolhidos, setores]);

  const escolher = (p: Profile) => {
    setEscolhidos(e => [...e, p]);
    setTermo('');
    entrada.current?.focus();
  };

  const enviar = async () => {
    if (!escolhidos.length) { toast.error('Marque com @ quem vai avaliar.'); return; }
    setEnviando(true);
    try {
      const novos = await indicarAvaliadores({
        fornecedor, tipo, periodoMeses: meses, avaliadores: escolhidos.map(e => e.id), mensagem,
      });
      const nomes = escolhidos.map(e => e.name.split(' ')[0]).join(', ');
      toast.success(novos > 0
        ? `Pedido de avaliação enviado para ${nomes}.`
        : `${nomes} já tinha(m) este pedido em aberto; o recado foi atualizado.`);
      onIndicado();
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao indicar o avaliador.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal onClose={onClose} maxWidth="max-w-lg" ariaLabel="Indicar avaliador">
      <ModalHeader onClose={onClose}>
        <h3 className="flex items-center gap-2 text-lg font-extrabold" style={{ color: 'var(--ink-primary)' }}>
          <UserPlus className="h-5 w-5" style={{ color: 'var(--brand)' }} /> Indicar avaliador
        </h3>
        <p className="truncate text-xs" style={{ color: 'var(--ink-muted)' }}>{fornecedor.fornecedor_nome}</p>
      </ModalHeader>

      <ModalBody className="space-y-4">
        {opcoesTipo.length > 1 && (
          <div>
            <span className={rotuloCls}>Formulário</span>
            <div className="flex flex-wrap gap-1.5">
              {opcoesTipo.map(t => (
                <Chip key={t} ativo={tipo === t} cor={META_FRM[t].cor} onClick={() => setTipo(t)}>
                  {META_FRM[t].codigoForm} · {META_FRM[t].rotuloCurto}
                </Chip>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor={idBusca} className={rotuloCls}>Quem vai avaliar *</label>
          {escolhidos.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {escolhidos.map(p => (
                <span key={p.id} className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-xs font-bold"
                  style={{ color: 'var(--brand)', background: 'color-mix(in srgb, var(--brand) 12%, transparent)' }}>
                  @{p.name}
                  <button type="button" onClick={() => setEscolhidos(e => e.filter(x => x.id !== p.id))}
                    className="rounded-full p-0.5 hover:bg-[var(--surface-raised)]" aria-label={`Tirar ${p.name}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="relative">
            <AtSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
            <input
              id={idBusca}
              ref={entrada}
              value={termo}
              autoFocus
              autoComplete="off"
              onChange={e => { setTermo(e.target.value); setAberto(true); }}
              onFocus={() => setAberto(true)}
              onBlur={() => setTimeout(() => setAberto(false), 180)}
              onKeyDown={e => {
                if (e.key === 'Enter' && sugestoes[0]) { e.preventDefault(); escolher(sugestoes[0]); }
                if (e.key === 'Backspace' && !termo && escolhidos.length) setEscolhidos(x => x.slice(0, -1));
              }}
              placeholder="Nome, e-mail ou setor…"
              className={`${inputCls} pl-9`}
            />
            {aberto && sugestoes.length > 0 && (
              <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border shadow-lg"
                style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                {sugestoes.map(p => (
                  <button key={p.id} type="button" onMouseDown={e => e.preventDefault()} onClick={() => escolher(p)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--surface-raised)]">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>{p.name}</span>
                      <span className="block truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>{p.email}</span>
                    </span>
                    {setores.get(p.sector_id || '') && (
                      <span className="shrink-0 text-[11px] font-semibold" style={{ color: 'var(--ink-muted)' }}>{setores.get(p.sector_id || '')}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            O indicado recebe uma notificação e responde em Pendências › Ava. Fornecedor, vendo só a descrição do que foi comprado (sem valores).
          </p>
        </div>

        <div>
          <span className={rotuloCls}>Período das compras</span>
          <div className="flex flex-wrap gap-1.5">
            {[3, 6, 12, 24].map(m => (
              <Chip key={m} compacto ativo={meses === m} onClick={() => setMeses(m)}>{m} meses</Chip>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor={idMensagem} className={rotuloCls}>Recado (opcional)</label>
          <textarea id={idMensagem} value={mensagem} onChange={e => setMensagem(e.target.value)} rows={2}
            placeholder="Ex.: avalie os serviços de manutenção dos cilindros do pórtico."
            className={inputCls} />
        </div>
      </ModalBody>

      <ModalFooter>
        <div className="flex w-full items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm font-bold"
            style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}>
            Cancelar
          </button>
          <button type="button" onClick={() => void enviar()} disabled={enviando || !escolhidos.length}
            className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
            style={{ background: 'var(--brand)' }}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Enviar pedido
          </button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
