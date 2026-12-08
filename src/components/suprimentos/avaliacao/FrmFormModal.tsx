/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Avaliação periódica de fornecedores:
 *  - FRM.SUP-0005 — Materiais (12 questões)
 *  - FRM.SUP-0003 — Serviços e Contratos (13 questões + Plano de Desenvolvimento)
 * Código AVF-DDMMYY-NN.
 *
 * Ao escolher o fornecedor, a tela carrega o período (pedidos da ZL0132 /
 * contratos da ME3N e ocorrências registradas) e marca as respostas sugeridas
 * de cada pergunta, com o porquê ao lado. O avaliador confirma ou troca; a nota
 * segue exatamente os pesos da planilha oficial.
 *
 * Com `indicacao` (Pendências › Ava. Fornecedor) é o avaliador indicado pelo
 * comprador quem responde: fornecedor e formulário fixos, sem valores nem
 * sugestões (ele não lê a ZL0132 do módulo) — só a lista do que foi comprado —
 * e a gravação passa pela RPC que confere o pedido.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Loader2, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import type { Profile } from '../../../types';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import {
  CATEGORIA_POR_ID, DECISOES_FRM, META_FRM,
  calcularNotaFrm, criteriosDoFrm, faixaDaNota, limparPlanoDesenvolvimento,
  novoItemPlanoDesenvolvimento, otd, subtrairMeses, sugerirRespostasFrm,
  type CategoriaOcorrencia, type DecisaoFrm, type ItemPlanoDesenvolvimento,
  type LinhaPainel, type RespostasFrm, type SugestaoFrm, type TipoAvaliacaoFrm,
} from '../../../lib/avaliacaoFornecedores';
import {
  atualizarAvaliacaoFrm, carregarPainel, criarAvaliacaoFrm, listarRegistros, responderIndicacao,
  type AvaliacaoFrm, type FornecedorOpcao, type IndicacaoAvaliacao, type RegistroOcorrencia,
} from '../../../lib/avaliacaoFornecedoresApi';
import ItensIndicacao from './ItensIndicacao';
import { formatBRLCompacto, formatInt } from '../../../lib/format';
import { hojeISO } from '../../../lib/fichaEpi';
import { BarraPct, BuscaFornecedor, Etiqueta, formatarCnpj, inputCls, rotuloCls } from './ui';

interface Props {
  user: Profile;
  onClose: () => void;
  onSalvo: () => void;
  avaliacao?: AvaliacaoFrm | null;
  fornecedorInicial?: FornecedorOpcao | null;
  tipoInicial?: TipoAvaliacaoFrm;
  /** Resposta a um pedido de avaliação (avaliador indicado). */
  indicacao?: IndicacaoAvaliacao | null;
}

const pct = (n: number) => `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export default function FrmFormModal({ user, onClose, onSalvo, avaliacao, fornecedorInicial, tipoInicial, indicacao }: Props) {
  const toast = useToast();
  const editando = !!avaliacao;
  const indicado = !!indicacao;

  const [tipo, setTipo] = useState<TipoAvaliacaoFrm>(() => {
    if (avaliacao) return avaliacao.tipo;
    if (indicacao) return indicacao.tipo;
    if (tipoInicial) return tipoInicial;
    if (fornecedorInicial?.segmento === 'SERVICOS') return 'SERVICOS';
    return 'MATERIAIS';
  });
  const meta = META_FRM[tipo];
  const criterios = useMemo(() => criteriosDoFrm(tipo), [tipo]);

  const [fornecedor, setFornecedor] = useState<FornecedorOpcao | null>(() =>
    avaliacao
      ? { fornecedor_codigo: avaliacao.fornecedor_codigo, fornecedor_nome: avaliacao.fornecedor_nome, cnpj: avaliacao.fornecedor_cnpj }
      : indicacao
        ? { fornecedor_codigo: indicacao.fornecedor_codigo, fornecedor_nome: indicacao.fornecedor_nome, cnpj: indicacao.fornecedor_cnpj }
        : fornecedorInicial ?? null);
  const [data, setData] = useState(avaliacao?.data_avaliacao || hojeISO());
  const [meses, setMeses] = useState(avaliacao?.periodo_meses || indicacao?.periodo_meses || 12);
  const [resp, setResp] = useState(avaliacao?.resp_avaliacao || user.name || '');
  const [respostas, setRespostas] = useState<RespostasFrm>(avaliacao?.respostas || {});
  const [justificativas, setJustificativas] = useState<Record<string, string>>(avaliacao?.justificativas || {});
  const [decisao, setDecisao] = useState<DecisaoFrm | null>(avaliacao?.decisao || null);
  const [justificativaFinal, setJustificativaFinal] = useState(avaliacao?.justificativa_final || '');
  const [plano, setPlano] = useState<ItemPlanoDesenvolvimento[]>(() =>
    avaliacao?.plano_desenvolvimento?.length ? avaliacao.plano_desenvolvimento : [],
  );
  const [salvando, setSalvando] = useState(false);

  // Período
  const inicio = useMemo(() => subtrairMeses(data, meses), [data, meses]);
  const [linha, setLinha] = useState<LinhaPainel | null>(null);
  const [registros, setRegistros] = useState<RegistroOcorrencia[]>([]);
  const [carregandoPeriodo, setCarregandoPeriodo] = useState(false);
  const chavePeriodo = fornecedor ? `${tipo}|${fornecedor.fornecedor_codigo || fornecedor.fornecedor_nome}|${inicio}|${data}` : '';
  const [chaveCarregada, setChaveCarregada] = useState('');

  useEffect(() => {
    if (!fornecedor || indicado) { setLinha(null); setRegistros([]); return; }
    let vivo = true;
    const chave = chavePeriodo;
    setCarregandoPeriodo(true);
    Promise.all([
      fornecedor.fornecedor_codigo ? carregarPainel(inicio, data, fornecedor.fornecedor_codigo, tipo) : Promise.resolve([] as LinhaPainel[]),
      listarRegistros({
        desde: inicio,
        fornecedorCodigo: fornecedor.fornecedor_codigo,
        fornecedorNome: fornecedor.fornecedor_codigo ? null : fornecedor.fornecedor_nome,
      }),
    ])
      .then(([painel, regs]) => {
        if (!vivo) return;
        setLinha(painel[0] || null);
        setRegistros(regs.filter(r => r.data_registro <= data));
        setChaveCarregada(chave);
      })
      .catch(e => vivo && toast.error(e?.message || 'Falha ao carregar o período.'))
      .finally(() => vivo && setCarregandoPeriodo(false));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fornecedor, inicio, data, tipo, chavePeriodo]);

  const sugestoes = useMemo<Record<string, SugestaoFrm>>(() => {
    if (!fornecedor || indicado) return {};
    const pedidosRef = tipo === 'SERVICOS' ? (linha?.pedidos_servicos ?? linha?.pedidos ?? 0) : (linha?.pedidos_materiais ?? linha?.pedidos ?? 0);
    return sugerirRespostasFrm({
      pedidos: pedidosRef,
      ocorrencias: registros.flatMap(r => (r.ocorrencias || []).map(o => ({
        tipo: o.tipo, codigo: r.codigo, nro_pedido: r.nro_pedido, impactos: r.impactos,
      }))),
    }, tipo);
  }, [fornecedor, linha, registros, tipo]);

  // Avaliação nova: marca as sugestões nas perguntas ainda sem resposta
  useEffect(() => {
    if (editando || !fornecedor || !chavePeriodo || chaveCarregada !== chavePeriodo) return;
    setRespostas(atual => {
      const novo = { ...atual };
      for (const [q, s] of Object.entries(sugestoes)) if (novo[q] == null) novo[q] = s.valor;
      return novo;
    });
  }, [sugestoes, editando, fornecedor, chavePeriodo, chaveCarregada]);

  const nota = useMemo(() => calcularNotaFrm(respostas, tipo), [respostas, tipo]);
  const faixa = faixaDaNota(nota.notaFinal);
  const decisaoFinal = decisao ?? faixa.decisao;

  // Abre uma linha pronta no Plano de Desenvolvimento ao marcar DESENVOLVER
  useEffect(() => {
    if (decisaoFinal === 'DESENVOLVER' && plano.length === 0) {
      setPlano([novoItemPlanoDesenvolvimento()]);
    }
  }, [decisaoFinal, plano.length]);

  const trocarTipo = (novoTipo: TipoAvaliacaoFrm) => {
    if (novoTipo === tipo || editando) return;
    setTipo(novoTipo);
    setRespostas({});
    setJustificativas({});
    setChaveCarregada('');
  };

  const aplicarSugestoes = () => setRespostas(Object.fromEntries(Object.entries(sugestoes).map(([q, s]) => [q, s.valor])));

  const atualizarItemPlano = (id: string, campo: keyof ItemPlanoDesenvolvimento, valor: string) => {
    setPlano(atual => atual.map(item => (item.id === id ? { ...item, [campo]: valor } : item)));
  };

  const porCategoria = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of registros) for (const o of r.ocorrencias || []) out[o.categoria] = (out[o.categoria] || 0) + 1;
    return out;
  }, [registros]);
  const totalOcorrencias = Object.values(porCategoria).reduce((a, b) => a + b, 0);
  const otdPeriodo = linha ? otd(linha) : null;

  const salvar = async () => {
    if (!fornecedor) { toast.error('Escolha o fornecedor.'); return; }
    if (!nota.completo) { toast.error(`Responda todas as perguntas (${nota.respondidas} de ${nota.total}).`); return; }
    if (decisaoFinal !== 'MANTER' && !justificativaFinal.trim()) {
      toast.error('Justifique a avaliação final (desenvolvimento ou desqualificação).');
      return;
    }
    const planoLimpo = decisaoFinal === 'DESENVOLVER' ? limparPlanoDesenvolvimento(plano) : [];
    setSalvando(true);
    try {
      const dados = {
        data_avaliacao: data,
        periodo_meses: meses,
        tipo,
        fornecedor_codigo: fornecedor.fornecedor_codigo,
        fornecedor_nome: fornecedor.fornecedor_nome,
        fornecedor_cnpj: fornecedor.cnpj,
        respostas,
        justificativas: Object.fromEntries(Object.entries(justificativas).filter(([, v]) => v.trim())),
        notas_criterio: nota.porCriterio,
        nota_final: nota.notaFinal,
        classificacao: faixa.classificacao,
        decisao: decisaoFinal,
        justificativa_final: justificativaFinal.trim() || null,
        plano_desenvolvimento: planoLimpo,
        resp_avaliacao: resp.trim() || null,
        resumo_periodo: {
          inicio, fim: data,
          pedidos: linha?.pedidos || 0, itens: linha?.itens || 0, valor: linha?.valor || 0,
          otd: otdPeriodo,
          registros: registros.length, ocorrencias: totalOcorrencias, por_categoria: porCategoria,
        },
      };
      if (indicacao) {
        // O avaliador não vê valores: o resumo do período vai só com as datas.
        const r = await responderIndicacao(indicacao.id, { ...dados, resumo_periodo: { inicio, fim: data } });
        toast.success(r.offline
          ? 'Avaliação guardada no aparelho; sobe quando a conexão voltar.'
          : r.codigo ? `Avaliação ${r.codigo} (${meta.codigoForm}) enviada a Suprimentos.` : 'Avaliação enviada a Suprimentos.');
      } else if (avaliacao) {
        await atualizarAvaliacaoFrm(avaliacao.id, dados);
        toast.success(`${avaliacao.codigo || 'Avaliação'} atualizada.`);
      } else {
        const a = await criarAvaliacaoFrm(dados);
        toast.success(a.codigo ? `Avaliação ${a.codigo} (${meta.codigoForm}) registrada.` : 'Avaliação registrada.');
      }
      onSalvo();
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao salvar a avaliação.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal onClose={onClose} maxWidth="max-w-5xl" ariaLabel={`Avaliação ${meta.codigoForm}`} disableOutsideClose>
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-extrabold flex items-center gap-2" style={{ color: 'var(--ink-primary)' }}>
          <ClipboardCheck className="h-5 w-5" style={{ color: meta.cor }} />
          {editando ? `Editar ${avaliacao?.codigo || 'avaliação'} (${meta.codigoForm})` : `Avaliação de desempenho — ${meta.rotuloCurto}`}
        </h3>
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>{meta.codigoForm} ({meta.revisao}) · {meta.titulo}</p>
      </ModalHeader>

      <ModalBody>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5">
          {/* Coluna das perguntas */}
          <div className="space-y-5 min-w-0">
            <section className="space-y-3">
              {!editando && !indicado && (
                <div>
                  <span className={rotuloCls}>Tipo de avaliação / Formulário</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(['MATERIAIS', 'SERVICOS'] as TipoAvaliacaoFrm[]).map(t => {
                      const m = META_FRM[t];
                      const ativo = tipo === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => trocarTipo(t)}
                          className="rounded-xl border-2 px-3.5 py-2.5 text-left transition-all"
                          style={ativo
                            ? { borderColor: m.cor, background: `color-mix(in srgb, ${m.cor} 9%, transparent)` }
                            : { borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold" style={{ color: ativo ? m.cor : 'var(--ink-primary)' }}>{m.rotuloCurto}</span>
                            <span className="font-mono text-[11px] font-bold" style={{ color: ativo ? m.cor : 'var(--ink-muted)' }}>{m.codigoForm}</span>
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            {t === 'MATERIAIS' ? 'Fornecedores de materiais · 12 questões' : 'Serviços e contratos · 13 questões + plano'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <span className={rotuloCls}>Empresa *</span>
                {indicado ? (
                  <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
                    <div className="text-sm font-extrabold" style={{ color: 'var(--ink-primary)' }}>{indicacao!.fornecedor_nome}</div>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      Pedido por {indicacao!.indicado_por_nome || 'Suprimentos'}
                      {indicacao!.fornecedor_cnpj ? ` · CNPJ ${formatarCnpj(indicacao!.fornecedor_cnpj)}` : ''}
                    </div>
                    {indicacao!.mensagem && (
                      <p className="mt-1 text-xs italic" style={{ color: 'var(--ink-secondary)' }}>“{indicacao!.mensagem}”</p>
                    )}
                  </div>
                ) : (
                <BuscaFornecedor
                  valor={fornecedor}
                  onChange={f => {
                    setFornecedor(f);
                    if (!editando) {
                      setRespostas({});
                      setChaveCarregada('');
                      if (f?.segmento === 'SERVICOS' && !tipoInicial) setTipo('SERVICOS');
                      else if (f?.segmento === 'MATERIAIS' && !tipoInicial) setTipo('MATERIAIS');
                    }
                  }}
                  autoFocus={!fornecedor}
                />
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label>
                  <span className={rotuloCls}>Data</span>
                  <input type="date" value={data} onChange={e => setData(e.target.value)} className={inputCls} />
                </label>
                <label>
                  <span className={rotuloCls}>Período</span>
                  <select value={meses} onChange={e => setMeses(Number(e.target.value))} className={inputCls}>
                    {[3, 6, 12, 24].map(m => <option key={m} value={m}>{m} meses</option>)}
                  </select>
                </label>
                <label className="col-span-2">
                  <span className={rotuloCls}>Resp. avaliação</span>
                  <input value={resp} onChange={e => setResp(e.target.value)} className={inputCls} />
                </label>
              </div>
            </section>

            {fornecedor && Object.keys(sugestoes).length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs" style={{ borderColor: 'color-mix(in srgb, #7c3aed 35%, transparent)', background: 'color-mix(in srgb, #7c3aed 6%, transparent)' }}>
                <span className="flex items-center gap-1.5 font-semibold" style={{ color: '#6d28d9' }}>
                  <Sparkles className="h-4 w-4" />
                  {carregandoPeriodo ? 'Lendo o período…' : `Respostas sugeridas pelas ${totalOcorrencias} ocorrência(s) e ${linha?.pedidos || 0} pedido(s) do período — confira cada uma.`}
                </span>
                {!carregandoPeriodo && (
                  <button type="button" onClick={aplicarSugestoes} className="inline-flex items-center gap-1 font-bold" style={{ color: '#6d28d9' }}>
                    <Wand2 className="h-3.5 w-3.5" /> Aplicar todas as sugestões
                  </button>
                )}
              </div>
            )}

            {criterios.map(c => (
              <section key={c.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b pb-1.5" style={{ borderColor: 'var(--hairline)' }}>
                  <h4 className="text-sm font-extrabold uppercase tracking-wide" style={{ color: 'var(--ink-primary)' }}>{c.titulo}</h4>
                  <span className="text-[11px] font-bold" style={{ color: 'var(--ink-muted)' }}>
                    {pct(nota.porCriterio[c.id] ?? 0)} de {pct(c.peso)}
                  </span>
                </div>
                {c.questoes.map(q => {
                  const s = sugestoes[q.id];
                  const atual = respostas[q.id];
                  const notaQ = nota.porQuestao[q.id];
                  const negativa = notaQ === 0;
                  const permiteJustificativa = negativa || !!justificativas[q.id] || (tipo === 'SERVICOS' && !q.id.startsWith('1.') && !q.id.startsWith('2.'));
                  return (
                    <div key={q.id} className="rounded-xl border p-3 space-y-2" style={{ borderColor: negativa ? 'color-mix(in srgb, #dc2626 40%, transparent)' : 'var(--hairline)', background: 'var(--surface-card)' }}>
                      <p className="text-sm" style={{ color: 'var(--ink-primary)' }}>
                        <b className="font-mono text-xs mr-1" style={{ color: 'var(--ink-muted)' }}>{q.id}</b>{q.texto}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {q.opcoes.map(o => {
                          const ativo = atual === o.valor;
                          const cor = o.nota >= 1 ? '#16a34a' : o.nota > 0 ? '#d97706' : '#dc2626';
                          return (
                            <button
                              key={o.valor}
                              type="button"
                              onClick={() => setRespostas(r => ({ ...r, [q.id]: o.valor }))}
                              className="relative rounded-lg border px-3.5 py-1.5 text-xs font-bold transition-all"
                              style={ativo
                                ? { borderColor: cor, color: '#fff', background: cor }
                                : { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)', background: 'var(--surface-raised)' }}
                            >
                              {o.rotulo}
                              {s?.valor === o.valor && (
                                <Sparkles className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 rounded-full p-[1px]" style={{ color: '#7c3aed', background: 'var(--surface-card)' }} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {s && (
                        <p className="text-[11px] flex items-start gap-1" style={{ color: s.valor === atual ? '#6d28d9' : 'var(--ink-muted)' }}>
                          <Sparkles className="h-3 w-3 mt-0.5 shrink-0" />
                          <span>Sugestão: <b>{q.opcoes.find(o => o.valor === s.valor)?.rotulo}</b> — {s.motivo}</span>
                        </p>
                      )}
                      {permiteJustificativa && (
                        <input
                          value={justificativas[q.id] || ''}
                          onChange={e => setJustificativas(j => ({ ...j, [q.id]: e.target.value }))}
                          placeholder={negativa ? 'Justificativa (recomendada para resposta negativa)' : 'Justificativa (opcional)'}
                          className={`${inputCls} text-xs`}
                        />
                      )}
                    </div>
                  );
                })}
              </section>
            ))}

            {/* Avaliação final */}
            <section className="space-y-3">
              <div className="border-b pb-1.5" style={{ borderColor: 'var(--hairline)' }}>
                <h4 className="text-sm font-extrabold uppercase tracking-wide" style={{ color: 'var(--ink-primary)' }}>Avaliação final</h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {DECISOES_FRM.map(d => {
                  const ativo = decisaoFinal === d.valor;
                  return (
                    <button
                      key={d.valor}
                      type="button"
                      onClick={() => setDecisao(d.valor)}
                      className="rounded-xl border-2 px-3 py-2.5 text-left text-xs font-bold transition-all"
                      style={ativo
                        ? { borderColor: d.cor, color: d.cor, background: `color-mix(in srgb, ${d.cor} 9%, transparent)` }
                        : { borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
                    >
                      {d.rotulo}
                      {faixa.decisao === d.valor && <span className="block text-[10px] font-semibold opacity-80">sugerido pela nota</span>}
                    </button>
                  );
                })}
              </div>
              <label className="block">
                <span className={rotuloCls}>Justificativa para avaliação final{decisaoFinal !== 'MANTER' ? ' *' : ''}</span>
                <textarea value={justificativaFinal} onChange={e => setJustificativaFinal(e.target.value)} rows={3} className={inputCls} />
              </label>

              {/* Plano de Desenvolvimento (aba oficial do FRM.SUP-0003 e disponível para 0005 ao desenvolver) */}
              {(decisaoFinal === 'DESENVOLVER' || plano.length > 0) && (
                <div className="rounded-xl border p-3.5 space-y-3" style={{ borderColor: 'color-mix(in srgb, #d97706 40%, transparent)', background: 'color-mix(in srgb, #d97706 4%, var(--surface-card))' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: '#b45309' }}>Plano de Desenvolvimento do Fornecedor</h5>
                      <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        Liste os pontos a desenvolver, ação corretiva, responsável e prazo — alimenta a coluna "Plano de Ação" no FRM.SUP-0013.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlano(p => [...p, novoItemPlanoDesenvolvimento()])}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold"
                      style={{ borderColor: '#d97706', color: '#b45309', background: 'var(--surface-card)' }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Adicionar ponto
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {plano.map((item, idx) => (
                      <div key={item.id} className="rounded-lg border p-2.5 space-y-2" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold uppercase" style={{ color: 'var(--ink-muted)' }}>Ponto {idx + 1}</span>
                          {plano.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setPlano(p => p.filter(x => x.id !== item.id))}
                              className="rounded p-1 hover:bg-[var(--surface-raised)]"
                              style={{ color: 'var(--status-critical)' }}
                              aria-label={`Remover ponto ${idx + 1}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            value={item.desvio}
                            onChange={e => atualizarItemPlano(item.id, 'desvio', e.target.value)}
                            placeholder="Desvio observado"
                            className={`${inputCls} text-xs`}
                          />
                          <input
                            value={item.acao_corretiva}
                            onChange={e => atualizarItemPlano(item.id, 'acao_corretiva', e.target.value)}
                            placeholder="Ação corretiva necessária"
                            className={`${inputCls} text-xs`}
                          />
                          <input
                            value={item.responsavel}
                            onChange={e => atualizarItemPlano(item.id, 'responsavel', e.target.value)}
                            placeholder="Responsável pela ação"
                            className={`${inputCls} text-xs`}
                          />
                          <input
                            type="date"
                            value={item.prazo}
                            onChange={e => atualizarItemPlano(item.id, 'prazo', e.target.value)}
                            className={`${inputCls} text-xs`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Coluna do placar */}
          <aside className="lg:sticky lg:top-0 self-start space-y-3">
            <div className="rounded-2xl border p-4 text-center" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <Etiqueta cor={meta.cor}>{meta.codigoForm}</Etiqueta>
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>Nota final</div>
              <div className="text-5xl font-black tabular-nums leading-tight" style={{ color: faixa.cor }}>{pct(nota.notaFinal)}</div>
              <Etiqueta cor={faixa.cor}>{faixa.rotulo}</Etiqueta>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>{nota.respondidas} de {nota.total} respondidas</div>
              <div className="mt-3 space-y-1.5 text-left">
                {criterios.map(c => (
                  <div key={c.id}>
                    <div className="flex justify-between text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                      <span>{c.rotuloCurto}</span>
                      <span className="tabular-nums">{pct(nota.porCriterio[c.id] ?? 0)} / {pct(c.peso)}</span>
                    </div>
                    <BarraPct valor={(nota.porCriterio[c.id] ?? 0) / c.peso} cor={(nota.porCriterio[c.id] ?? 0) >= c.peso - 1e-9 ? '#16a34a' : '#d97706'} />
                  </div>
                ))}
              </div>
            </div>

            {indicado && (
              <div className="space-y-2">
                <div className="text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>O que foi comprado</div>
                <ItensIndicacao indicacaoId={indicacao!.id} compacto />
              </div>
            )}

            {fornecedor && !indicado && (
              <div className="rounded-2xl border p-4 space-y-2 text-xs" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}>
                <div className="font-bold" style={{ color: 'var(--ink-primary)' }}>Período avaliado ({meta.rotuloClasse})</div>
                <div style={{ color: 'var(--ink-muted)' }}>
                  {inicio.split('-').reverse().join('/')} a {data.split('-').reverse().join('/')}
                  {fornecedor.cnpj ? <><br />CNPJ {formatarCnpj(fornecedor.cnpj)}</> : null}
                </div>
                {carregandoPeriodo ? (
                  <div className="flex items-center gap-1.5" style={{ color: 'var(--ink-muted)' }}><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando…</div>
                ) : (
                  <dl className="grid grid-cols-2 gap-x-2 gap-y-1">
                    <dt style={{ color: 'var(--ink-muted)' }}>Pedidos</dt><dd className="text-right font-bold">{formatInt(linha?.pedidos || 0)}</dd>
                    {tipo === 'SERVICOS' && (
                      <>
                        <dt style={{ color: 'var(--ink-muted)' }}>Contratos (ME3N)</dt><dd className="text-right font-bold">{formatInt(linha?.contratos || 0)}</dd>
                      </>
                    )}
                    <dt style={{ color: 'var(--ink-muted)' }}>Itens</dt><dd className="text-right font-bold">{formatInt(linha?.itens || 0)}</dd>
                    <dt style={{ color: 'var(--ink-muted)' }}>Valor</dt><dd className="text-right font-bold">{formatBRLCompacto(tipo === 'SERVICOS' ? (linha?.valor_servicos ?? linha?.valor ?? 0) : (linha?.valor_materiais ?? linha?.valor ?? 0))}</dd>
                    <dt style={{ color: 'var(--ink-muted)' }}>OTD (SAP)</dt><dd className="text-right font-bold">{otdPeriodo == null ? '—' : pct(otdPeriodo)}</dd>
                    <dt style={{ color: 'var(--ink-muted)' }}>Ocorrências</dt><dd className="text-right font-bold">{totalOcorrencias}</dd>
                  </dl>
                )}
                {totalOcorrencias > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {Object.entries(porCategoria).map(([cat, n]) => {
                      const def = CATEGORIA_POR_ID[cat as CategoriaOcorrencia] ?? CATEGORIA_POR_ID.OUTROS;
                      return <Etiqueta key={cat} cor={def.cor}>{def.rotulo} · {n}</Etiqueta>;
                    })}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      </ModalBody>

      <ModalFooter>
        <div className="flex w-full items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm font-bold" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={salvando}
            className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
            style={{ background: meta.cor }}
          >
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
            {editando ? 'Salvar alterações' : indicado ? `Enviar ${meta.codigoForm}` : `Registrar ${meta.codigoForm}`}
          </button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
