/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Detalhe de uma ficha de EPI: o documento no desenho do papel, alternando
 * entre a entrega escolhida e a ficha completa do colaborador, com a opção de
 * exibir/ocultar a assinatura — o PDF sai como está na tela.
 */

import { useEffect, useState } from 'react';
import { AlertTriangle, Ban, FileDown, Fingerprint, History, Loader2, PenTool, ShieldCheck, Trash2, X } from 'lucide-react';
import { useToast } from '../../ui/Toast';
import type { Profile } from '../../../types';
import FichaEpiDocumento from './FichaEpiDocumento';
import { formatarDataBR, formatarDataHoraBrasilia, hojeISO, type LinhaGradeFichaEpi } from '../../../lib/fichaEpi';
import {
  assinarFichaEpi,
  buscarCadastroRhColaborador,
  cancelarFichaEpi,
  listarFichasDoColaborador,
  listarLogsFichaEpi,
  mensagemErroFichaEpi,
  registrarDevolucaoEpi,
  removerItemFichaEpi,
  verificarSituacaoRqbItemFichaEpi,
  type CadastroRhColaborador,
  type SituacaoRqbItemFichaEpi,
  type SsmaFichaEpi,
  type SsmaFichaEpiLog,
} from '../../../lib/ssmaFichaEpiApi';
import FichaEpiColaboradorResumo from './FichaEpiColaboradorResumo';
import SignaturePadModal from '../../portaria/SignaturePadModal';
import FichaEpiPdfPreview from './FichaEpiPdfPreview';
import { confirmar } from '../../../lib/confirmar';
import { canAccessPage, canCancelarFichaEpi } from '../../../lib/pages';
import AssinaturaDigitalModal from '../../biometria/AssinaturaDigitalModal';
import { baixarComprovanteBiometria } from '../../../lib/biometria/api';
import { localDb } from '../../../db/localDb';

interface Props {
  user: Profile;
  pessoaId: string;
  /** Ficha aberta; sem ela abre direto a ficha completa do colaborador. */
  fichaId?: string | null;
  onClose: () => void;
  onAlterada: () => void;
}

const botao = 'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-60';

export default function FichaEpiDetalheModal({ user, pessoaId, fichaId, onClose, onAlterada }: Props) {
  const toast = useToast();
  const [fichas, setFichas] = useState<SsmaFichaEpi[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [escopo, setEscopo] = useState<'entrega' | 'completa'>(fichaId ? 'entrega' : 'completa');
  const [mostrarAssinatura, setMostrarAssinatura] = useState(true);
  const [previewPdf, setPreviewPdf] = useState<SsmaFichaEpi[] | null>(null);
  const [devolucao, setDevolucao] = useState<{ linha: LinhaGradeFichaEpi; data: string; observacao: string } | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [removendoItem, setRemovendoItem] = useState<{
    linha: LinhaGradeFichaEpi;
    motivo: string;
    carregandoRqb: boolean;
    situacaoRqb: SituacaoRqbItemFichaEpi | null;
    erroRqb: string | null;
  } | null>(null);
  const [logs, setLogs] = useState<SsmaFichaEpiLog[]>([]);
  const [processando, setProcessando] = useState(false);
  // 'uma' = só a ficha aberta; 'todas' = todas as pendentes do colaborador com a mesma assinatura.
  const [assinando, setAssinando] = useState<false | 'uma' | 'todas'>(false);
  // Mesmo recorte, assinando com a digital do colaborador.
  const [assinandoDigital, setAssinandoDigital] = useState<false | 'uma' | 'todas'>(false);
  const [baixandoComprovante, setBaixandoComprovante] = useState(false);
  const podeAssinarDigital = canAccessPage(user, 'bio_assinar');
  const podeCadastrarDigital = canAccessPage(user, 'bio_cadastrar');
  const temPermissaoCancelar = canCancelarFichaEpi(user);

  const [cadastro, setCadastro] = useState<CadastroRhColaborador | null>(null);

  const carregar = async () => {
    setCarregando(true);
    try {
      const [lista, rh] = await Promise.all([
        listarFichasDoColaborador(pessoaId, true),
        // O cadastro do RH só enriquece o painel; sem ele a ficha abre normalmente.
        buscarCadastroRhColaborador(pessoaId).catch(() => null),
      ]);
      setFichas(lista);
      setCadastro(rh);
      if (lista.length > 0) {
        listarLogsFichaEpi({ fichaIds: lista.map(f => f.id) })
          .then(setLogs)
          .catch(() => setLogs([]));
      } else {
        setLogs([]);
      }
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); }, [pessoaId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape' && !devolucao && cancelando === null && !removendoItem && !previewPdf) onClose(); };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [onClose, devolucao, cancelando, removendoItem, previewPdf]);

  const fichaAberta = fichas.find(f => f.id === fichaId) ?? null;
  const exibidas = escopo === 'entrega' && fichaAberta ? [fichaAberta] : fichas;
  const referencia = fichaAberta ?? fichas[0] ?? null;
  const podeCancelar = temPermissaoCancelar && !!fichaAberta && fichaAberta.status === 'ATIVA';
  const idsExibidas = new Set(exibidas.map(f => f.id));
  const logsExibidos = logs.filter(l => idsExibidas.has(l.ficha_id));
  const fichaDoItemRemovendo = removendoItem ? fichas.find(f => f.id === removendoItem.linha.fichaId) ?? null : null;

  const salvarDevolucao = async () => {
    if (!devolucao) return;
    setProcessando(true);
    try {
      await registrarDevolucaoEpi(devolucao.linha.itemId, devolucao.data, devolucao.observacao);
      toast.success('Devolução registrada.');
      setDevolucao(null);
      await carregar();
      onAlterada();
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    } finally {
      setProcessando(false);
    }
  };

  const desfazerDevolucao = async (linha: LinhaGradeFichaEpi) => {
    if (!await confirmar({ titulo: 'Desfazer devolução?', mensagem: `Desfazer a devolução de "${linha.descricao}"?`, confirmarLabel: 'Desfazer', variante: 'perigo' })) return;
    try {
      await registrarDevolucaoEpi(linha.itemId, null);
      toast.success('Devolução desfeita.');
      await carregar();
      onAlterada();
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    }
  };

  const pendenteAssinatura = !!fichaAberta && fichaAberta.status === 'ATIVA' && !!fichaAberta.assinatura_pendente;

  /** Fichas ativas do colaborador ainda sem assinatura (o histórico feito à mão entra assim). */
  const pendentesDoColaborador = fichas.filter(f => f.status === 'ATIVA' && f.assinatura_pendente);

  const coletarAssinatura = async (assinatura: string) => {
    const alvo = assinando === 'todas' ? pendentesDoColaborador : fichaAberta ? [fichaAberta] : [];
    if (!alvo.length) return;
    setProcessando(true);
    try {
      // Uma RPC por ficha (cada uma trava depois de assinada). Segue nas demais se uma falhar e diz quais.
      const falhas: string[] = [];
      for (const ficha of alvo) {
        try {
          await assinarFichaEpi(ficha.id, assinatura);
        } catch (erro) {
          falhas.push(`${ficha.codigo} (${mensagemErroFichaEpi(erro)})`);
        }
      }
      const assinadas = alvo.length - falhas.length;
      if (assinadas) toast.success(assinadas === 1 ? `Ficha ${alvo[0].codigo} assinada.` : `${assinadas} fichas assinadas.`);
      if (falhas.length) toast.error(`Não assinou: ${falhas.join('; ')}`);
      setAssinando(false);
      await carregar();
      onAlterada();
    } finally {
      setProcessando(false);
    }
  };

  const baixarComprovante = async (fichaIdComprovante: string) => {
    setBaixandoComprovante(true);
    try {
      const { confere } = await baixarComprovanteBiometria(fichaIdComprovante);
      if (confere) toast.success('Comprovante baixado — selo íntegro e igual ao registrado.');
      else toast.error('Comprovante baixado, mas NÃO confere com o registro. Avise o administrador.');
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : 'Falha ao baixar o comprovante.');
    } finally {
      setBaixandoComprovante(false);
    }
  };

  const confirmarCancelamento = async () => {
    if (!fichaAberta || !cancelando?.trim()) {
      toast.error('Informe o motivo do cancelamento.');
      return;
    }
    setProcessando(true);
    try {
      const motivo = cancelando.trim();
      await cancelarFichaEpi(fichaAberta.id, motivo);
      localDb.logActivity(
        user.id,
        'SSMA - Ficha de EPI',
        'Cancelar Ficha',
        `Cancelou ficha ${fichaAberta.codigo} de ${fichaAberta.nome} (${fichaAberta.registro}). Motivo: ${motivo}`,
      );
      toast.success(`Ficha ${fichaAberta.codigo} cancelada e registrada no log. Ela sai da análise de consumo; a requisição e a retirada ainda não exportadas saem junto (as já exportadas aparecem nas Contingências para estorno).`);
      setCancelando(null);
      await carregar();
      onAlterada();
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    } finally {
      setProcessando(false);
    }
  };

  const iniciarRemocaoItem = (linha: LinhaGradeFichaEpi) => {
    setRemovendoItem({ linha, motivo: '', carregandoRqb: true, situacaoRqb: null, erroRqb: null });
    verificarSituacaoRqbItemFichaEpi(linha.itemId)
      .then(situacao => {
        setRemovendoItem(atual => (atual && atual.linha.itemId === linha.itemId
          ? { ...atual, carregandoRqb: false, situacaoRqb: situacao }
          : atual));
      })
      .catch(erro => {
        setRemovendoItem(atual => (atual && atual.linha.itemId === linha.itemId
          ? { ...atual, carregandoRqb: false, erroRqb: mensagemErroFichaEpi(erro) }
          : atual));
      });
  };

  const confirmarRemocaoItem = async () => {
    if (!removendoItem || removendoItem.carregandoRqb || removendoItem.situacaoRqb?.bloqueada) return;
    if (!removendoItem.motivo.trim()) {
      toast.error('Informe o motivo para retirar o item.');
      return;
    }
    setProcessando(true);
    try {
      const motivo = removendoItem.motivo.trim();
      const res = await removerItemFichaEpi(removendoItem.linha.itemId, motivo);
      const colaboradorNome = fichaDoItemRemovendo?.nome || referencia?.nome || '';
      localDb.logActivity(
        user.id,
        'SSMA - Ficha de EPI',
        res.ficha_cancelada ? 'Cancelar Ficha' : 'Retirar Item',
        res.ficha_cancelada
          ? `Retirou único item "${removendoItem.linha.descricao}" e cancelou a ficha ${res.ficha_codigo} (${colaboradorNome}). Motivo: ${motivo}`
          : `Retirou item "${removendoItem.linha.descricao}" (qtd ${removendoItem.linha.quantidade}) da ficha ${res.ficha_codigo} (${colaboradorNome}). Motivo: ${motivo}`,
      );
      const extras: string[] = [];
      if (res.atualizadas.length) extras.push(`baixa(s) ajustada(s): ${res.atualizadas.join(', ')}`);
      if (res.excluidas.length) extras.push(`baixa(s) excluída(s): ${res.excluidas.join(', ')}`);
      if (res.estorno.length) extras.push(`já exportada(s), pedir estorno: ${res.estorno.join(', ')}`);
      const sufixo = extras.length ? ` (${extras.join('; ')}).` : '.';
      if (res.ficha_cancelada) {
        toast.success(`Único item retirado — ficha ${res.ficha_codigo} cancelada e registrada no log.`);
      } else {
        toast.success(`Item "${removendoItem.linha.descricao}" retirado da ficha ${res.ficha_codigo} e registrado no log${sufixo}`);
      }
      setRemovendoItem(null);
      await carregar();
      onAlterada();
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    } finally {
      setProcessando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/55 p-2 sm:p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-ficha-epi" className="mx-auto my-2 max-w-5xl rounded-2xl bg-white p-4 shadow-2xl sm:my-4 sm:p-5 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Ficha de EPI · FRM.SEG-0008</p>
            <h2 id="titulo-ficha-epi" className="mt-0.5 truncate text-lg font-bold text-slate-900 dark:text-slate-50">
              {referencia?.nome ?? 'Carregando…'}
            </h2>
            {fichaAberta && (
              <p className="text-xs text-slate-500">
                {fichaAberta.codigo} · entrega de {formatarDataBR(fichaAberta.data_entrega)} · lançada por {fichaAberta.criado_por_nome || '—'}
                {fichaAberta.status === 'CANCELADA' && <span className="ml-1 font-bold text-red-600">· CANCELADA ({fichaAberta.cancelamento_motivo})</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        {carregando ? (
          <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-emerald-600" /></div>
        ) : (
          <>
            {(pendenteAssinatura || pendentesDoColaborador.length > 0) && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <span>
                  {pendenteAssinatura
                    ? <><strong>Ficha pendente de assinatura.</strong> O EPI foi entregue, mas {fichaAberta?.nome} ainda não assinou o termo.</>
                    : <><strong>{pendentesDoColaborador.length} {pendentesDoColaborador.length === 1 ? 'ficha pendente' : 'fichas pendentes'} de assinatura</strong> deste colaborador.</>}
                  {pendentesDoColaborador.length > 1 && pendenteAssinatura && <> Há mais {pendentesDoColaborador.length - 1} pendente(s) do mesmo colaborador.</>}
                </span>
                <span className="flex flex-wrap gap-2">
                  {pendenteAssinatura && (
                    <button type="button" onClick={() => setAssinando('uma')} className={`${botao} bg-amber-600 text-white hover:bg-amber-700`}>
                      <PenTool className="h-4 w-4" /> Assinar só esta
                    </button>
                  )}
                  {pendentesDoColaborador.length > 0 && (pendentesDoColaborador.length > 1 || !pendenteAssinatura) && (
                    <button type="button" onClick={() => setAssinando('todas')} className={`${botao} border border-amber-500 bg-white text-amber-800 hover:bg-amber-100 dark:bg-transparent dark:text-amber-200`}>
                      <PenTool className="h-4 w-4" /> Assinar todas ({pendentesDoColaborador.length}) de uma vez
                    </button>
                  )}
                  {podeAssinarDigital && pendenteAssinatura && (
                    <button type="button" onClick={() => setAssinandoDigital('uma')} className={`${botao} bg-emerald-600 text-white hover:bg-emerald-700`}>
                      <Fingerprint className="h-4 w-4" /> Digital: só esta
                    </button>
                  )}
                  {podeAssinarDigital && pendentesDoColaborador.length > 0 && (pendentesDoColaborador.length > 1 || !pendenteAssinatura) && (
                    <button type="button" onClick={() => setAssinandoDigital('todas')} className={`${botao} border border-emerald-600 bg-white text-emerald-800 hover:bg-emerald-50 dark:bg-transparent dark:text-emerald-300`}>
                      <Fingerprint className="h-4 w-4" /> Digital: todas ({pendentesDoColaborador.length})
                    </button>
                  )}
                </span>
              </div>
            )}
            <div className="my-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {fichaAberta && (
                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800" role="group" aria-label="Conteúdo exibido">
                    {(['entrega', 'completa'] as const).map(op => (
                      <button key={op} type="button" onClick={() => setEscopo(op)} aria-pressed={escopo === op} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${escopo === op ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-400' : 'text-slate-500'}`}>
                        {op === 'entrega' ? 'Esta entrega' : `Ficha completa do colaborador (${fichas.filter(f => f.status === 'ATIVA').length})`}
                      </button>
                    ))}
                  </div>
                )}
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input type="checkbox" role="switch" checked={mostrarAssinatura} onChange={e => setMostrarAssinatura(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
                  <PenTool className="h-3.5 w-3.5" /> Exibir assinatura
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {fichaAberta?.assinatura_tipo === 'biometria' && !fichaAberta.assinatura_pendente && (
                  <button type="button" disabled={baixandoComprovante} onClick={() => void baixarComprovante(fichaAberta.id)} className={`${botao} border border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500 dark:text-emerald-300 dark:hover:bg-emerald-950/40`}>
                    {baixandoComprovante ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Comprovante da digital (PDF selado)
                  </button>
                )}
                {podeCancelar && (
                  <button type="button" onClick={() => setCancelando('')} className={`${botao} border border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40`}>
                    <Ban className="h-4 w-4" /> Cancelar ficha
                  </button>
                )}
                <button type="button" disabled={!exibidas.length} onClick={() => setPreviewPdf(exibidas)} className={`${botao} bg-emerald-600 text-white hover:bg-emerald-700`}>
                  <FileDown className="h-4 w-4" /> Visualizar PDF
                </button>
              </div>
            </div>

            {escopo === 'completa' && fichas.length > 0 && <FichaEpiColaboradorResumo fichas={fichas} cadastro={cadastro} />}

            {exibidas.length ? (
              <FichaEpiDocumento
                fichas={exibidas}
                mostrarAssinatura={mostrarAssinatura}
                onRegistrarDevolucao={linha => setDevolucao({ linha, data: hojeISO(), observacao: '' })}
                onDesfazerDevolucao={desfazerDevolucao}
                onRemoverItem={temPermissaoCancelar ? iniciarRemocaoItem : undefined}
              />
            ) : (
              <p className="py-10 text-center text-sm text-slate-500">Nenhuma ficha ativa para este colaborador.</p>
            )}

            {exibidas.some(f => f.observacoes) && (
              <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {exibidas.filter(f => f.observacoes).map(f => <p key={f.id}><span className="font-bold">{f.codigo}:</span> {f.observacoes}</p>)}
              </div>
            )}

            {logsExibidos.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  <History className="h-3.5 w-3.5" /> Log de cancelamentos e retiradas ({logsExibidos.length})
                </h3>
                <ul className="mt-2 divide-y divide-slate-200/80 text-xs dark:divide-slate-700/70">
                  {logsExibidos.map(log => (
                    <li key={log.id} className="py-2 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            log.operacao === 'cancelar_ficha'
                              ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}>
                            {log.operacao === 'cancelar_ficha' ? 'Ficha cancelada' : 'Item retirado'}
                          </span>
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{log.ficha_codigo}</span>
                          {log.item_resumo && <span className="font-semibold text-slate-800 dark:text-slate-100">· {log.item_resumo}</span>}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {formatarDataHoraBrasilia(log.created_at)} · {log.por_nome || log.por_id}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Motivo:</span> {log.motivo}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {previewPdf && (
          <FichaEpiPdfPreview fichas={previewPdf} mostrarAssinaturaInicial={mostrarAssinatura} onClose={() => setPreviewPdf(null)} />
        )}

        {assinandoDigital && (fichaAberta ?? fichas[0]) && (
          <AssinaturaDigitalModal
            pessoa={{ id: pessoaId, nome: (fichaAberta ?? fichas[0]).nome, registro: (fichaAberta ?? fichas[0]).registro }}
            fichas={(assinandoDigital === 'todas' ? pendentesDoColaborador : fichaAberta ? [fichaAberta] : []).map(f => ({ id: f.id, codigo: f.codigo }))}
            podeCadastrar={podeCadastrarDigital}
            onClose={() => { setAssinandoDigital(false); void carregar(); onAlterada(); }}
            onAssinadas={() => { void carregar(); onAlterada(); }}
          />
        )}

        <SignaturePadModal
          isOpen={assinando !== false}
          onClose={() => !processando && setAssinando(false)}
          onSave={coletarAssinatura}
          title={`Assinatura de ${fichaAberta?.nome ?? fichas[0]?.nome ?? 'colaborador'}`}
          subtitle={assinando === 'todas'
            ? `Declaro que recebi os EPIs relacionados nas ${pendentesDoColaborador.length} fichas pendentes, nos termos do FRM.SEG-0008`
            : 'Declaro que recebi os EPIs relacionados, nos termos do FRM.SEG-0008'}
        />

        {devolucao && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
            <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">Registrar devolução</h3>
              <p className="mt-1 text-xs text-slate-500">{devolucao.linha.descricao} · entregue em {formatarDataBR(devolucao.linha.dataEntrega)}</p>
              <label className="mt-3 grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Data da devolução
                <input type="date" value={devolucao.data} min={devolucao.linha.dataEntrega} max={hojeISO()} onChange={e => setDevolucao({ ...devolucao, data: e.target.value })} className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
              </label>
              <label className="mt-2 grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Observação (opcional)
                <input value={devolucao.observacao} onChange={e => setDevolucao({ ...devolucao, observacao: e.target.value })} placeholder="Ex.: desgaste, desligamento" className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
              </label>
              <p className="mt-2 text-[11px] text-slate-400">A coluna ASS. DO TST registra {user.name} como responsável.</p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setDevolucao(null)} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Voltar</button>
                <button type="button" disabled={processando || !devolucao.data} onClick={salvarDevolucao} className={`${botao} bg-emerald-600 text-white hover:bg-emerald-700`}>
                  {processando && <Loader2 className="h-4 w-4 animate-spin" />} Registrar
                </button>
              </div>
            </div>
          </div>
        )}

        {cancelando !== null && fichaAberta && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
            <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">Cancelar ficha {fichaAberta.codigo}</h3>
              <p className="mt-1 text-xs text-slate-500">A ficha continua registrada, marcada como cancelada, sai do consumo e o cancelamento fica salvo no log.</p>
              <textarea autoFocus value={cancelando} onChange={e => setCancelando(e.target.value)} rows={3} placeholder="Motivo do cancelamento" className="mt-3 w-full rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setCancelando(null)} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Voltar</button>
                <button type="button" disabled={processando || !cancelando.trim()} onClick={confirmarCancelamento} className={`${botao} bg-red-600 text-white hover:bg-red-700`}>
                  {processando && <Loader2 className="h-4 w-4 animate-spin" />} Cancelar ficha
                </button>
              </div>
            </div>
          </div>
        )}

        {removendoItem && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4">
            <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-50">
                <Trash2 className="h-4 w-4 text-red-600" /> Retirar item da ficha {fichaDoItemRemovendo?.codigo || ''}
              </h3>
              <p className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                <strong>{removendoItem.linha.descricao}</strong> · qtd {removendoItem.linha.quantidade}
                {removendoItem.linha.ca ? ` · CA ${removendoItem.linha.ca}` : ''} · entregue em {formatarDataBR(removendoItem.linha.dataEntrega)}
              </p>

              {removendoItem.carregandoRqb ? (
                <p className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-600" /> Verificando se a RQB deste item já foi exportada ao SAP…
                </p>
              ) : removendoItem.erroRqb ? (
                <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Não foi possível consultar a RQB agora ({removendoItem.erroRqb}). A trava do banco continua ativa ao confirmar.
                </p>
              ) : removendoItem.situacaoRqb?.bloqueada ? (
                <div className="mt-3 space-y-1.5 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
                  <p className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    Retirada bloqueada — RQB já exportada ao SAP
                  </p>
                  <p>
                    Este item consta em baixa já exportada:{' '}
                    <strong className="font-mono">
                      {removendoItem.situacaoRqb.rqbs_exportadas
                        .map(r => (r.doc_sap ? `${r.codigo} (SAP ${r.doc_sap})` : r.codigo))
                        .join(', ')}
                    </strong>.
                  </p>
                  <p className="font-semibold">
                    Regularize/estorne ou reabra a baixa no Almoxarifado antes de retirar o item da ficha de EPI.
                  </p>
                </div>
              ) : (
                <>
                  {removendoItem.situacaoRqb && (removendoItem.situacaoRqb.rqbs_abertas.length > 0 || removendoItem.situacaoRqb.rss_abertas.length > 0) && (
                    <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                      Este item também sairá automaticamente de{' '}
                      <strong className="font-mono">
                        {[...removendoItem.situacaoRqb.rqbs_abertas, ...removendoItem.situacaoRqb.rss_abertas].join(', ')}
                      </strong>{' '}
                      (ainda não exportada).
                    </p>
                  )}
                  {fichaDoItemRemovendo && fichaDoItemRemovendo.itens.length <= 1 && (
                    <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      Este é o único item da ficha — ao retirar, a ficha inteira será cancelada.
                    </p>
                  )}
                  {fichaDoItemRemovendo && !fichaDoItemRemovendo.assinatura_pendente && (
                    <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      Esta ficha já está assinada. A retirada ficará gravada no log de auditoria com seu nome, data/hora e motivo.
                    </p>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    O item sai da ficha, da RQB ainda não exportada e da análise de consumo.
                  </p>
                  <textarea
                    autoFocus
                    value={removendoItem.motivo}
                    onChange={e => setRemovendoItem({ ...removendoItem, motivo: e.target.value })}
                    rows={3}
                    placeholder="Motivo da retirada (ex.: lançado por erro, não é EPI)"
                    className="mt-3 w-full rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </>
              )}

              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setRemovendoItem(null)} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Voltar</button>
                {!removendoItem.situacaoRqb?.bloqueada && (
                  <button
                    type="button"
                    disabled={processando || removendoItem.carregandoRqb || !removendoItem.motivo.trim()}
                    onClick={confirmarRemocaoItem}
                    className={`${botao} bg-red-600 text-white hover:bg-red-700`}
                  >
                    {processando && <Loader2 className="h-4 w-4 animate-spin" />}
                    {fichaDoItemRemovendo && fichaDoItemRemovendo.itens.length <= 1 ? 'Retirar e cancelar ficha' : 'Retirar item'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
