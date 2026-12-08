/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Ficha do fornecedor: o que o próximo comprador precisa ver antes de emitir
 * um PO — números do período (ZL0132), recados dos colegas, ocorrências e a
 * última avaliação FRM.SUP-0005. Daqui sai o relatório em PDF para o fornecedor.
 * O nome fantasia e a lista de itens comprados (PO, RM e descrição) ajudam a
 * reconhecer o fornecedor pelo que ele fornece.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2, ClipboardCheck, ClipboardList, FileDown, Loader2, MessageSquareQuote, UserPlus, X,
} from 'lucide-react';
import type { Profile } from '../../../types';
import Modal, { ModalBody, ModalHeader } from '../../ui/Modal';
import PdfPreviewModal from '../../ui/PdfPreviewModal';
import {
  CATEGORIA_POR_ID, CLASSES_FORNECEDOR, DECISOES_FRM, META_FRM, ORDEM_CLASSES, atuaEmMateriais, atuaEmServicos, faixaDaNota, otd, subtrairMeses, taxaPedidosComOcorrencia,
  type CategoriaOcorrencia, type ClasseFornecedor, type LinhaPainel, type TipoAvaliacaoFrm,
} from '../../../lib/avaliacaoFornecedores';
import {
  cancelarIndicacao, carregarPainel, definirClasseFornecedor, listarIndicacoes, listarItensFornecedor, listarRegistros, nomeFantasiaFornecedor,
  type AvaliacaoFrm, type ClasseFornecedorInfo, type FornecedorOpcao, type IndicacaoAvaliacao, type ItemCompradoFornecedor, type RegistroOcorrencia,
} from '../../../lib/avaliacaoFornecedoresApi';
import { confirmar } from '../../../lib/confirmar';
import { useToast } from '../../ui/Toast';
import { gerarPdfRelatorioFornecedor } from '../../../lib/pdfExport/exportAvaliacaoFornecedorPdf';
import { formatBRLCompacto, formatInt } from '../../../lib/format';
import { formatarDataBR, hojeISO } from '../../../lib/fichaEpi';
import { podeEditarFormulario } from '../../../lib/permissoesFormularios';
import { Estrelas, Etiqueta, TagClasse, formatarCnpj, inputCls } from './ui';
import RegistroCartao from './RegistroCartao';
import ItensCompradosFornecedor from './ItensCompradosFornecedor';
import IndicarAvaliadorModal from './IndicarAvaliadorModal';

const pct = (n: number | null) => (n == null ? '—' : `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);

export default function FornecedorHistoricoModal({
  user, fornecedor, avaliacoes, onClose, onRegistrar, onAvaliar, onEditarRegistro, versao, classe, onClasseAlterada,
}: {
  user: Profile;
  fornecedor: FornecedorOpcao;
  avaliacoes: AvaliacaoFrm[];
  onClose: () => void;
  onRegistrar: (f: FornecedorOpcao) => void;
  onAvaliar: (f: FornecedorOpcao, tipo?: TipoAvaliacaoFrm) => void;
  onEditarRegistro: (r: RegistroOcorrencia) => void;
  /** Muda quando algo foi salvo na página: recarrega. */
  versao?: number;
  /** Tipo A/B/C do fornecedor (12 meses); o comprador pode fixar à mão. */
  classe?: ClasseFornecedorInfo;
  onClasseAlterada?: () => void;
}) {
  const [meses, setMeses] = useState(12);
  const fim = hojeISO();
  const inicio = subtrairMeses(fim, meses);
  const [linha, setLinha] = useState<LinhaPainel | null>(null);
  const [registros, setRegistros] = useState<RegistroOcorrencia[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [pdfAberto, setPdfAberto] = useState(false);
  const [itens, setItens] = useState<ItemCompradoFornecedor[]>([]);
  const [indicacoes, setIndicacoes] = useState<IndicacaoAvaliacao[]>([]);
  const [indicando, setIndicando] = useState(false);
  const [versaoInd, setVersaoInd] = useState(0);
  const toast = useToast();
  const [fantasia, setFantasia] = useState<{ nome: string; fonte: 'cadastro' | 'receita' } | null>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    Promise.all([
      fornecedor.fornecedor_codigo ? carregarPainel(inicio, fim, fornecedor.fornecedor_codigo) : Promise.resolve([] as LinhaPainel[]),
      listarRegistros({
        fornecedorCodigo: fornecedor.fornecedor_codigo,
        fornecedorNome: fornecedor.fornecedor_codigo ? null : fornecedor.fornecedor_nome,
      }),
      fornecedor.fornecedor_codigo
        ? listarItensFornecedor(fornecedor.fornecedor_codigo, inicio, fim).catch(() => [] as ItemCompradoFornecedor[])
        : Promise.resolve([] as ItemCompradoFornecedor[]),
    ])
      .then(([p, regs, its]) => { if (vivo) { setLinha(p[0] || null); setRegistros(regs); setItens(its); } })
      .finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
  }, [fornecedor, inicio, fim, versao]);

  // Nome fantasia: cadastro de contatos; sem ele, Receita pelo CNPJ (não trava a ficha)
  const cnpjFornecedor = fornecedor.cnpj || linha?.cnpj || null;
  useEffect(() => {
    let vivo = true;
    setFantasia(null);
    nomeFantasiaFornecedor(fornecedor.fornecedor_codigo, cnpjFornecedor).then(f => { if (vivo) setFantasia(f); });
    return () => { vivo = false; };
  }, [fornecedor.fornecedor_codigo, cnpjFornecedor]);
  // Pedidos de avaliação feitos a outras pessoas (Indicar avaliador)
  useEffect(() => {
    let vivo = true;
    listarIndicacoes({
      fornecedorCodigo: fornecedor.fornecedor_codigo,
      fornecedorNome: fornecedor.fornecedor_codigo ? null : fornecedor.fornecedor_nome,
    }).then(l => { if (vivo) setIndicacoes(l); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [fornecedor, versao, versaoInd]);

  const cancelar = async (ind: IndicacaoAvaliacao) => {
    const ok = await confirmar({
      titulo: 'Cancelar pedido de avaliação?',
      mensagem: `${ind.avaliador_nome || 'O avaliador'} deixa de ver este fornecedor em Pendências.`,
      confirmarLabel: 'Cancelar pedido',
      variante: 'perigo',
    });
    if (!ok) return;
    try {
      await cancelarIndicacao(ind.id);
      setVersaoInd(v => v + 1);
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao cancelar.');
    }
  };

  const mostrarFantasia = fantasia && fantasia.nome.trim().toUpperCase() !== fornecedor.fornecedor_nome.trim().toUpperCase();

  const noPeriodo = useMemo(() => registros.filter(r => r.data_registro >= inicio), [registros, inicio]);
  const recados = registros.filter(r => r.recomendacao?.trim());
  const avs = avaliacoes.filter(a =>
    fornecedor.fornecedor_codigo ? a.fornecedor_codigo === fornecedor.fornecedor_codigo : a.fornecedor_nome === fornecedor.fornecedor_nome);
  const ultimaFrmMat = avs.find(a => a.tipo === 'MATERIAIS');
  const ultimaFrmSrv = avs.find(a => a.tipo === 'SERVICOS');
  const ultimaFrm = avs[0];
  const temServicos = linha ? atuaEmServicos(linha) : fornecedor.segmento === 'SERVICOS' || fornecedor.segmento === 'AMBOS';
  const temMateriais = linha ? atuaEmMateriais(linha) : fornecedor.segmento !== 'SERVICOS';

  // Linha do painel montada também para fornecedor fora da ZL0132
  const linhaPdf: LinhaPainel = linha ?? {
    chave: fornecedor.fornecedor_nome, fornecedor_codigo: fornecedor.fornecedor_codigo, fornecedor_nome: fornecedor.fornecedor_nome,
    cnpj: fornecedor.cnpj, pedidos: 0, itens: 0, valor: 0, itens_entregues: 0, itens_no_prazo: 0,
    registros: noPeriodo.length, ocorrencias: noPeriodo.reduce((s, r) => s + r.ocorrencias.length, 0),
    pedidos_com_ocorrencia: new Set(noPeriodo.map(r => r.nro_pedido).filter(Boolean)).size,
    por_categoria: {}, por_tipo: {}, estrelas_media: null, ultimo_registro: null,
    frm_codigo: null, frm_nota: null, frm_data: null, frm_decisao: null,
  };

  const porCategoria = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of noPeriodo) for (const o of r.ocorrencias || []) out[o.categoria] = (out[o.categoria] || 0) + 1;
    return Object.entries(out).sort((a, b) => b[1] - a[1]);
  }, [noPeriodo]);
  const totalOc = porCategoria.reduce((s, [, n]) => s + n, 0);
  const estrelas = noPeriodo.filter(r => r.estrelas).map(r => r.estrelas!);
  const mediaEstrelas = estrelas.length ? estrelas.reduce((a, b) => a + b, 0) / estrelas.length : null;

  return (
    <>
      <Modal onClose={onClose} maxWidth="max-w-4xl" ariaLabel={`Histórico de ${fornecedor.fornecedor_nome}`}>
        <ModalHeader onClose={onClose}>
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--brand) 12%, transparent)', color: 'var(--brand)' }}>
              <Building2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-lg font-extrabold" style={{ color: 'var(--ink-primary)' }}>{fornecedor.fornecedor_nome}</h3>
              {mostrarFantasia && (
                <p className="truncate text-sm font-semibold" style={{ color: 'var(--ink-secondary)' }}
                  title={fantasia!.fonte === 'receita' ? 'Nome fantasia na Receita Federal' : 'Nome fantasia no cadastro de fornecedores'}>
                  {fantasia!.nome}
                  <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                    nome fantasia{fantasia!.fonte === 'receita' ? ' · Receita' : ''}
                  </span>
                </p>
              )}
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-mono" style={{ color: 'var(--ink-muted)' }}>
                <TagClasse info={classe} />
                {fornecedor.fornecedor_codigo ? `SAP ${fornecedor.fornecedor_codigo}` : 'Sem código SAP'}
                {(fornecedor.cnpj || linha?.cnpj) ? ` · CNPJ ${formatarCnpj(fornecedor.cnpj || linha?.cnpj)}` : ''}
              </p>
            </div>
          </div>
        </ModalHeader>

        <ModalBody className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-lg border p-1" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
              {[3, 6, 12, 24].map(m => (
                <button key={m} type="button" onClick={() => setMeses(m)} className="rounded-md px-2.5 py-1 text-xs font-bold"
                  style={meses === m ? { background: 'var(--surface-card)', color: 'var(--brand)' } : { color: 'var(--ink-muted)' }}>
                  {m}m
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <BotaoAcao icon={UserPlus} onClick={() => setIndicando(true)}>Indicar avaliador</BotaoAcao>
              <BotaoAcao icon={ClipboardList} onClick={() => onRegistrar({ ...fornecedor, cnpj: fornecedor.cnpj || linha?.cnpj || null })}>Registrar ocorrência</BotaoAcao>
              {temMateriais && (
                <BotaoAcao icon={ClipboardCheck} onClick={() => onAvaliar({ ...fornecedor, cnpj: fornecedor.cnpj || linha?.cnpj || null }, 'MATERIAIS')}>Avaliar (0005)</BotaoAcao>
              )}
              {temServicos && (
                <BotaoAcao icon={ClipboardCheck} onClick={() => onAvaliar({ ...fornecedor, cnpj: fornecedor.cnpj || linha?.cnpj || null }, 'SERVICOS')}>Avaliar (0003)</BotaoAcao>
              )}
              {!temMateriais && !temServicos && (
                <BotaoAcao icon={ClipboardCheck} onClick={() => onAvaliar({ ...fornecedor, cnpj: fornecedor.cnpj || linha?.cnpj || null })}>Avaliar (FRM)</BotaoAcao>
              )}
              <BotaoAcao icon={FileDown} onClick={() => setPdfAberto(true)} primario>Relatório p/ fornecedor</BotaoAcao>
            </div>
          </div>

          {carregando ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm" style={{ color: 'var(--ink-muted)' }}>
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico…
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <Numero rotulo="Pedidos" valor={formatInt(linha?.pedidos || 0)} />
                <Numero rotulo="Itens comprados" valor={formatInt(linha?.itens || 0)} />
                <Numero rotulo="Valor" valor={formatBRLCompacto(linha?.valor || 0)} />
                <Numero rotulo="OTD (SAP)" valor={pct(linha ? otd(linha) : null)} />
                <Numero rotulo="Ocorrências" valor={String(totalOc)} destaque={totalOc > 0 ? '#d97706' : undefined}
                  sub={linha && taxaPedidosComOcorrencia(linha) != null ? `${pct(taxaPedidosComOcorrencia(linha))} dos POs` : undefined} />
                <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
                  <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>Nota média</div>
                  <Estrelas valor={mediaEstrelas} tamanho="sm" />
                  <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>{mediaEstrelas ? mediaEstrelas.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : 'sem nota'}</div>
                </div>
              </div>

              {fornecedor.fornecedor_codigo && (
                <ClasseEditor codigo={fornecedor.fornecedor_codigo} info={classe} onAlterada={onClasseAlterada} />
              )}

              {/* Últimas avaliações FRM (0005 Materiais e 0003 Serviços) */}
              <div className="rounded-xl border px-4 py-3 space-y-2" style={{ borderColor: 'var(--hairline)' }}>
                {ultimaFrm ? (
                  [ultimaFrmMat, ultimaFrmSrv].filter((x): x is AvaliacaoFrm => !!x).map(av => {
                    const m = META_FRM[av.tipo];
                    return (
                      <div key={av.id} className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                          <Etiqueta cor={m.cor}>{m.codigoForm}</Etiqueta>{' '}
                          <b style={{ color: 'var(--ink-primary)' }}>{av.codigo}</b> em {formatarDataBR(av.data_avaliacao)}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-lg font-black" style={{ color: faixaDaNota(av.nota_final).cor }}>{pct(av.nota_final)}</span>
                          <Etiqueta cor={DECISOES_FRM.find(d => d.valor === av.decisao)?.cor || '#64748b'}>
                            {DECISOES_FRM.find(d => d.valor === av.decisao)?.rotulo}
                          </Etiqueta>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>Ainda sem avaliação FRM.SUP-0005 / FRM.SUP-0003.</span>
                )}
              </div>

              {indicacoes.length > 0 && (
                <div className="rounded-xl border px-4 py-3 space-y-2" style={{ borderColor: 'var(--hairline)' }}>
                  <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>
                    <UserPlus className="h-3.5 w-3.5" /> Pedidos de avaliação
                  </div>
                  {indicacoes.slice(0, 8).map(ind => {
                    const cor = ind.status === 'respondida' ? '#16a34a' : ind.status === 'cancelada' ? '#64748b' : '#d97706';
                    return (
                      <div key={ind.id} className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                        <span className="min-w-0">
                          <b style={{ color: 'var(--ink-primary)' }}>@{ind.avaliador_nome || 'avaliador'}</b>
                          {' · '}{META_FRM[ind.tipo].codigoForm}
                          {' · '}pedido por {ind.indicado_por_nome?.split(' ')[0] || '—'} em {formatarDataBR(ind.created_at)}
                          {ind.respondida_em ? `, respondido em ${formatarDataBR(ind.respondida_em)}` : ''}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Etiqueta cor={cor}>{ind.status === 'pendente' ? 'Aguardando' : ind.status === 'respondida' ? 'Respondida' : 'Cancelada'}</Etiqueta>
                          {ind.status === 'pendente' && (
                            <button type="button" onClick={() => void cancelar(ind)} className="rounded p-1 hover:bg-[var(--surface-raised)]"
                              aria-label={`Cancelar pedido de avaliação de ${ind.avaliador_nome || 'avaliador'}`} style={{ color: 'var(--ink-muted)' }}>
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {porCategoria.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>Ocorrências por categoria ({meses} meses)</div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-raised)' }}>
                    {porCategoria.map(([cat, n]) => (
                      <span key={cat} title={`${CATEGORIA_POR_ID[cat as CategoriaOcorrencia]?.rotulo}: ${n}`}
                        style={{ width: `${(n / totalOc) * 100}%`, background: CATEGORIA_POR_ID[cat as CategoriaOcorrencia]?.cor || '#64748b' }} />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {porCategoria.map(([cat, n]) => (
                      <Etiqueta key={cat} cor={CATEGORIA_POR_ID[cat as CategoriaOcorrencia]?.cor || '#64748b'}>
                        {CATEGORIA_POR_ID[cat as CategoriaOcorrencia]?.rotulo || cat} · {n}
                      </Etiqueta>
                    ))}
                  </div>
                </div>
              )}

              {recados.length > 0 && (
                <div className="rounded-xl border px-4 py-3 space-y-2" style={{ borderColor: 'color-mix(in srgb, #d97706 45%, transparent)', background: 'color-mix(in srgb, #d97706 6%, transparent)' }}>
                  <div className="flex items-center gap-1.5 text-xs font-extrabold" style={{ color: '#b45309' }}>
                    <MessageSquareQuote className="h-4 w-4" /> Recados de quem já comprou deste fornecedor
                  </div>
                  {recados.slice(0, 6).map(r => (
                    <p key={r.id} className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      <b>{r.criado_por_nome?.split(' ')[0] || 'Comprador'}</b>, {formatarDataBR(r.data_registro)}{r.nro_pedido ? ` (PO ${r.nro_pedido})` : ''}: {r.recomendacao}
                    </p>
                  ))}
                </div>
              )}

              {fornecedor.fornecedor_codigo && <ItensCompradosFornecedor key={meses} itens={itens} meses={meses} />}

              <div className="space-y-2">
                <div className="text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>Registros ({registros.length})</div>
                {registros.length === 0 ? (
                  <p className="rounded-xl border py-8 text-center text-sm" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
                    Nenhuma ocorrência registrada para este fornecedor.
                  </p>
                ) : registros.map(r => (
                  <RegistroCartao key={r.id} registro={r} mostrarFornecedor={false}
                    podeEditar={podeEditarFormulario(user, r)} onEditar={() => onEditarRegistro(r)} />
                ))}
              </div>
            </>
          )}
        </ModalBody>
      </Modal>

      {indicando && (
        <IndicarAvaliadorModal
          fornecedor={{ ...fornecedor, cnpj: fornecedor.cnpj || linha?.cnpj || null }}
          tiposPossiveis={[...(temMateriais ? ['MATERIAIS' as const] : []), ...(temServicos ? ['SERVICOS' as const] : [])]}
          onClose={() => setIndicando(false)}
          onIndicado={() => { setIndicando(false); setVersaoInd(v => v + 1); }}
        />
      )}

      {pdfAberto && (
        <PdfPreviewModal
          gerar={() => gerarPdfRelatorioFornecedor({ linha: linhaPdf, registros: noPeriodo, inicio, fim })}
          onClose={() => setPdfAberto(false)}
        />
      )}
    </>
  );
}

function Numero({ rotulo, valor, sub, destaque }: { rotulo: string; valor: string; sub?: string; destaque?: string }) {
  return (
    <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
      <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>{rotulo}</div>
      <div className="text-lg font-extrabold tabular-nums" style={{ color: destaque || 'var(--ink-primary)' }}>{valor}</div>
      {sub && <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>{sub}</div>}
    </div>
  );
}

function BotaoAcao({ icon: Icon, children, onClick, primario }: { icon: typeof Building2; children: React.ReactNode; onClick: () => void; primario?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
      style={primario
        ? { background: 'var(--brand)', borderColor: 'var(--brand)', color: '#fff' }
        : { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-card)' }}
    >
      <Icon className="h-3.5 w-3.5" /> {children}
    </button>
  );
}

/** Tipo A/B/C: de onde veio e troca manual (vale sobre o automático). */
function ClasseEditor({ codigo, info, onAlterada }: { codigo: string; info?: ClasseFornecedorInfo; onAlterada?: () => void }) {
  const toast = useToast();
  const [escolha, setEscolha] = useState<ClasseFornecedor | ''>(info?.classe_manual ?? '');
  const [motivo, setMotivo] = useState(info?.motivo_manual ?? '');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { setEscolha(info?.classe_manual ?? ''); setMotivo(info?.motivo_manual ?? ''); }, [info]);

  const mudou = (escolha || null) !== (info?.classe_manual ?? null) || (escolha && motivo !== (info?.motivo_manual ?? ''));
  const salvar = async () => {
    setSalvando(true);
    try {
      await definirClasseFornecedor(codigo, escolha || null, motivo);
      toast.success(escolha ? `Fornecedor fixado como ${CLASSES_FORNECEDOR[escolha].rotulo}.` : 'Tipo volta a ser calculado pelos itens comprados.');
      onAlterada?.();
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao gravar o tipo.');
    } finally {
      setSalvando(false);
    }
  };

  const auto = info?.classe_auto;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-2.5 text-xs" style={{ borderColor: 'var(--hairline)' }}>
      <span className="font-bold" style={{ color: 'var(--ink-secondary)' }}>Tipo do fornecedor</span>
      <span style={{ color: 'var(--ink-muted)' }}>
        {auto
          ? <>Automático: <b style={{ color: CLASSES_FORNECEDOR[auto].cor }}>{CLASSES_FORNECEDOR[auto].rotulo}</b> ({info!.itens_a} item(ns) A · {info!.itens_b} B · {info!.itens_c} C em 12 meses)</>
          : 'Sem compra nos últimos 12 meses para calcular.'}
      </span>
      <label className="sr-only" htmlFor={`classe-${codigo}`}>Fixar tipo do fornecedor</label>
      <select id={`classe-${codigo}`} value={escolha} onChange={e => setEscolha(e.target.value as ClasseFornecedor | '')}
        className="rounded-lg border px-2 py-1 text-xs font-bold" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)', color: 'var(--ink-primary)' }}>
        <option value="">Automático</option>
        {ORDEM_CLASSES.map(c => <option key={c} value={c}>Fixar {CLASSES_FORNECEDOR[c].rotulo} — {CLASSES_FORNECEDOR[c].resumo}</option>)}
      </select>
      {escolha && (
        <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Motivo (opcional)" aria-label="Motivo do tipo fixado"
          className={`${inputCls} w-auto min-w-[180px] flex-1 py-1 text-xs`} />
      )}
      {mudou && (
        <button type="button" onClick={() => void salvar()} disabled={salvando}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-bold text-white disabled:opacity-60" style={{ background: 'var(--brand)' }}>
          {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Salvar tipo
        </button>
      )}
    </div>
  );
}
