/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Fichas de EPI emitidas: busca por colaborador, matrícula, código ou função.
 * Cartões no celular, tabela no desktop (padrão TableCards/TableDesktop).
 */

import { useEffect, useState } from 'react';
import { ClipboardList, FileUser, History, Loader2, Search, X } from 'lucide-react';
import { TableCardRow, TableCards, TableDesktop } from '../../ui/DataTable';
import { useToast } from '../../ui/Toast';
import type { Profile } from '../../../types';
import FichaEpiDetalheModal from './FichaEpiDetalheModal';
import { formatarDataBR, formatarDataHoraBrasilia, formatarQuantidade } from '../../../lib/fichaEpi';
import { listarExtraordinariasDasFichas, listarFichas, listarLogsFichaEpi, mensagemErroFichaEpi, type SsmaFichaEpi, type SsmaFichaEpiLog } from '../../../lib/ssmaFichaEpiApi';

interface Props {
  user: Profile;
  /** Filtro inicial (ex.: nome do colaborador vindo da nova ficha). */
  buscaInicial?: string;
}

function resumoItens(ficha: SsmaFichaEpi) {
  const unidades = ficha.itens.reduce((s, i) => s + Number(i.quantidade), 0);
  const devolvidos = ficha.itens.filter(i => i.data_devolucao).length;
  return { unidades, devolvidos };
}

function Situacao({ ficha }: { ficha: SsmaFichaEpi }) {
  const { devolvidos } = resumoItens(ficha);
  if (ficha.status === 'CANCELADA') {
    return <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300">Cancelada</span>;
  }
  if (ficha.assinatura_pendente) {
    return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Assinatura pendente</span>;
  }
  if (devolvidos === ficha.itens.length && devolvidos > 0) {
    return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">Devolvida</span>;
  }
  return (
    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
      {ficha.assinatura_tipo === 'biometria' ? 'Assinada por digital' : 'Assinada'}{devolvidos ? ` · ${devolvidos} devolv.` : ''}
    </span>
  );
}

/** Abre a ficha completa do colaborador (todas as entregas + dados do RH) sem abrir a linha. */
function BotaoFichaCompleta({ onAbrir }: { onAbrir: () => void }) {
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); onAbrir(); }}
      onKeyDown={e => e.stopPropagation()}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
    >
      <FileUser className="h-3.5 w-3.5" /> Ficha completa
    </button>
  );
}

export default function FichasEpiLista({ user, buscaInicial = '' }: Props) {
  const toast = useToast();
  const [busca, setBusca] = useState(buscaInicial);
  const [fichas, setFichas] = useState<SsmaFichaEpi[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [aberta, setAberta] = useState<{ ficha: SsmaFichaEpi; completa: boolean } | null>(null);
  const [soPendentesAssinatura, setSoPendentesAssinatura] = useState(false);
  // Fichas com item que saiu por extraordinária (sem saldo na entrega): só filtro, a ficha não mostra.
  const [comExtraordinaria, setComExtraordinaria] = useState<Set<string>>(new Set());
  const [soExtraordinarias, setSoExtraordinarias] = useState(false);
  const [logAberto, setLogAberto] = useState(false);
  const [logs, setLogs] = useState<SsmaFichaEpiLog[]>([]);
  const [carregandoLogs, setCarregandoLogs] = useState(false);
  const [buscaLog, setBuscaLog] = useState('');

  const abrirLogs = async () => {
    setLogAberto(true);
    setCarregandoLogs(true);
    try {
      setLogs(await listarLogsFichaEpi({ limite: 200 }));
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    } finally {
      setCarregandoLogs(false);
    }
  };

  const logsFiltrados = logs.filter(l => {
    const t = buscaLog.trim().toLowerCase();
    if (!t) return true;
    return [l.ficha_codigo, l.colaborador_nome, l.colaborador_registro, l.item_resumo, l.motivo, l.por_nome]
      .filter(Boolean)
      .some(v => String(v).toLowerCase().includes(t));
  });

  useEffect(() => {
    let vivo = true;
    listarExtraordinariasDasFichas()
      .then(m => { if (vivo) setComExtraordinaria(new Set(m.keys())); })
      .catch(erro => console.warn('Extraordinárias das fichas indisponíveis:', erro));
    return () => { vivo = false; };
  }, []);

  const pendentesAssinatura = fichas.filter(f => f.assinatura_pendente && f.status === 'ATIVA');
  const extraordinarias = fichas.filter(f => comExtraordinaria.has(f.id));
  const listadas = fichas
    .filter(f => !soPendentesAssinatura || (f.assinatura_pendente && f.status === 'ATIVA'))
    .filter(f => !soExtraordinarias || comExtraordinaria.has(f.id));

  const carregar = async (termo: string) => {
    setCarregando(true);
    try {
      setFichas(await listarFichas({ busca: termo }));
    } catch (erro) {
      toast.error(mensagemErroFichaEpi(erro));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => carregar(busca), 300);
    return () => clearTimeout(t);
  }, [busca]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <Search className="h-4 w-4 text-slate-500" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por colaborador, matrícula, código da ficha ou função" className="w-full bg-transparent py-2.5 text-sm outline-none" />
          {carregando && <Loader2 className="h-4 w-4 animate-spin text-slate-500" />}
        </label>
        <button
          type="button"
          onClick={() => void abrirLogs()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 shadow-sm hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-700 cursor-pointer"
        >
          <History className="h-4 w-4" /> Log de cancelamentos
        </button>
      </div>

      {(extraordinarias.length > 0 || soExtraordinarias) && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSoExtraordinarias(v => !v)}
            aria-pressed={soExtraordinarias}
            title="Fichas em que algum EPI estava sem saldo no depósito na entrega e saiu pela Retirada sem Saldo"
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${soExtraordinarias
              ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}
          >
            {soExtraordinarias ? 'Mostrar todas' : `Só com saída extraordinária (${extraordinarias.length})`}
          </button>
        </div>
      )}

      {pendentesAssinatura.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <span>
            <strong>{pendentesAssinatura.length}</strong> {pendentesAssinatura.length === 1 ? 'ficha pendente' : 'fichas pendentes'} de assinatura do colaborador.
          </span>
          <button
            type="button"
            onClick={() => setSoPendentesAssinatura(v => !v)}
            className="rounded-md border border-amber-400 px-2 py-1 font-bold hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/40"
          >
            {soPendentesAssinatura ? 'Mostrar todas' : 'Ver só as pendentes'}
          </button>
        </div>
      )}

      {!carregando && listadas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 px-6 py-14 text-center dark:border-slate-700">
          <ClipboardList className="mx-auto h-9 w-9 text-slate-500" />
          <h2 className="mt-3 text-sm font-bold text-slate-800 dark:text-slate-100">{busca ? 'Nenhuma ficha encontrada' : 'Nenhuma ficha lançada ainda'}</h2>
          <p className="mt-1 text-xs text-slate-500">As fichas aparecem aqui assim que o colaborador assina a entrega.</p>
        </div>
      ) : (
        <>
          <TableCards>
            {listadas.map(f => {
              const { unidades } = resumoItens(f);
              return (
                <TableCardRow key={f.id} onClick={() => setAberta({ ficha: f, completa: false })} accent={f.status === 'CANCELADA' ? '#dc2626' : undefined}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">{f.nome}</p>
                      <p className="text-xs text-slate-500">{f.funcao_nome}</p>
                    </div>
                    <Situacao ficha={f} />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-mono">{f.codigo}</span> · {formatarDataBR(f.data_entrega)} · {f.itens.length} EPIs / {formatarQuantidade(unidades)} un.
                  </p>
                  <BotaoFichaCompleta onAbrir={() => setAberta({ ficha: f, completa: true })} />
                </TableCardRow>
              );
            })}
          </TableCards>

          <TableDesktop>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-bold">Código</th>
                    <th className="px-3 py-3 font-bold">Entrega</th>
                    <th className="px-3 py-3 font-bold">Colaborador</th>
                    <th className="px-3 py-3 font-bold">Função</th>
                    <th className="px-3 py-3 text-right font-bold">EPIs</th>
                    <th className="px-3 py-3 text-right font-bold">Unidades</th>
                    <th className="px-3 py-3 font-bold">Lançada por</th>
                    <th className="px-3 py-3 text-right font-bold">Situação</th>
                    <th className="px-4 py-3 text-right font-bold">Ficha do colaborador</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {listadas.map(f => {
                    const { unidades } = resumoItens(f);
                    return (
                      <tr
                        key={f.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setAberta({ ficha: f, completa: false })}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAberta({ ficha: f, completa: false }); } }}
                        className={`cursor-pointer transition-colors hover:bg-emerald-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 dark:hover:bg-emerald-950/20 ${f.status === 'CANCELADA' ? 'opacity-60' : ''}`}
                      >
                        <td className="px-4 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">{f.codigo}</td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">{formatarDataBR(f.data_entrega)}</td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{f.nome}</p>
                          <p className="font-mono text-[11px] text-slate-500">{f.registro}</p>
                        </td>
                        <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{f.funcao_nome}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{f.itens.length}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatarQuantidade(unidades)}</td>
                        <td className="px-3 py-3 text-slate-500">{f.criado_por_nome || '—'}</td>
                        <td className="px-3 py-3 text-right"><Situacao ficha={f} /></td>
                        <td className="px-4 py-3 text-right"><BotaoFichaCompleta onAbrir={() => setAberta({ ficha: f, completa: true })} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </TableDesktop>
        </>
      )}

      {aberta && (
        <FichaEpiDetalheModal
          user={user}
          pessoaId={aberta.ficha.pessoa_id}
          fichaId={aberta.completa ? null : aberta.ficha.id}
          onClose={() => setAberta(null)}
          onAlterada={() => carregar(busca)}
        />
      )}

      {logAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3" onMouseDown={e => { if (e.target === e.currentTarget) setLogAberto(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-log-ficha-epi" className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-white p-4 shadow-2xl sm:p-5 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h3 id="titulo-log-ficha-epi" className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-50">
                  <History className="h-4 w-4 text-emerald-600" /> Log de cancelamentos e retiradas de itens
                </h3>
                <p className="text-xs text-slate-500">Registro imutável de fichas canceladas e itens retirados na Ficha de EPI.</p>
              </div>
              <button type="button" onClick={() => setLogAberto(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3">
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 dark:border-slate-700 dark:bg-slate-800/60">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                <input
                  value={buscaLog}
                  onChange={e => setBuscaLog(e.target.value)}
                  placeholder="Filtrar por código, colaborador, item, motivo ou responsável..."
                  className="w-full bg-transparent py-2 text-xs outline-none"
                />
              </label>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto pr-1">
              {carregandoLogs ? (
                <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
              ) : logsFiltrados.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">Nenhum registro de cancelamento ou retirada de item encontrado.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {logsFiltrados.map(log => (
                    <li key={log.id} className="py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            log.operacao === 'cancelar_ficha'
                              ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}>
                            {log.operacao === 'cancelar_ficha' ? 'Ficha cancelada' : 'Item retirado'}
                          </span>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{log.ficha_codigo}</span>
                          {log.colaborador_nome && (
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              · {log.colaborador_nome}{log.colaborador_registro ? ` (${log.colaborador_registro})` : ''}
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {formatarDataHoraBrasilia(log.created_at)} · {log.por_nome || log.por_id}
                        </span>
                      </div>
                      {log.item_resumo && (
                        <p className="mt-1 font-medium text-slate-700 dark:text-slate-200">
                          Item: {log.item_resumo}
                        </p>
                      )}
                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Motivo:</span> {log.motivo}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
