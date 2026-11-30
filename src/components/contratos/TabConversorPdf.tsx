/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aba "Conversor PDF" da pagina Contratos (Suprimentos).
 * Converte um ou varios arquivos PDF em Markdown (GFM) usando apenas
 * ferramentas gratuitas e 100% locais no navegador (`pdfjs-dist` para PDFs
 * digitais + `tesseract.js` em portugues sob demanda para paginas escaneadas),
 * com copia em 1 clique (individual ou consolidada), download `.md` e
 * conferencia lado a lado com o PDF original.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  ExternalLink,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  RotateCcw,
  ScanText,
  ShieldCheck,
  Square,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useToast } from '../ui/Toast';
import MarkdownPreview from '../markdown/MarkdownPreview';
import PdfPaginasCanvas, { navegadorSemPdfEmbutido } from '../ui/PdfPaginasCanvas';
import { consolidarMarkdown } from '../../lib/markdownConvert';
import {
  ConversaoCanceladaError,
  converterPdfGratuitoParaMarkdown,
  type ModoConversaoPdf,
  type ProgressoConversaoPdf,
  type ResultadoConversaoPdfGratuito,
} from '../../lib/pdfConversorGratuito';
import { formatDuration, formatFileSize } from '../../lib/format';
import { useObjectUrl } from '../../lib/useObjectUrl';

type StatusItemPdf = 'pendente' | 'processando' | 'concluido' | 'erro' | 'cancelado';
type ModoPainel = 'markdown' | 'preview' | 'dividido';

interface ItemPdfFila {
  id: string;
  nome: string;
  tamanho: number;
  file: File;
  status: StatusItemPdf;
  modoUsado: ModoConversaoPdf;
  progresso?: ProgressoConversaoPdf;
  resultado?: ResultadoConversaoPdfGratuito;
  erro?: string;
}

const OPCOES_MODO: { id: ModoConversaoPdf; label: string; descricao: string }[] = [
  {
    id: 'auto',
    label: 'Automático (Nativo + OCR)',
    descricao: 'Extrai texto digital instantaneamente e usa OCR local grátis só nas páginas escaneadas.',
  },
  {
    id: 'nativo',
    label: 'Somente texto nativo',
    descricao: 'Mais rápido (pdf.js). Ideal para PDFs gerados no Word, SAP ou sistema.',
  },
  {
    id: 'ocr',
    label: 'Forçar OCR local',
    descricao: 'Lê todas as páginas via imagem (Tesseract.js, idioma português).',
  },
];

function gerarIdArquivo(file: File): string {
  return `${file.name}__${file.size}__${file.lastModified}`;
}

function ehArquivoPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function nomeArquivoMarkdown(nomePdf: string): string {
  return nomePdf.replace(/\.pdf$/i, '') + '.md';
}

async function copiarParaAreaTransferencia(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Segue para fallback sincrono quando permissao de clipboard e restrita
  }

  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function baixarMarkdown(nomeArquivo: string, conteudo: string): void {
  const blob = new Blob([conteudo], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function TabConversorPdf() {
  const toast = useToast();
  const [itens, setItens] = useState<ItemPdfFila[]>([]);
  const [modoPadrao, setModoPadrao] = useState<ModoConversaoPdf>('auto');
  const [arrastando, setArrastando] = useState(false);
  const [selecionadoId, setSelecionadoId] = useState<string | 'consolidado' | null>(null);
  const [modoPainel, setModoPainel] = useState<ModoPainel>('markdown');
  const [copiadoChave, setCopiadoChave] = useState<string | null>(null);
  const [bytesPdfMobile, setBytesPdfMobile] = useState<Uint8Array | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const processandoRef = useRef(false);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const semPdfEmbutido = useMemo(() => navegadorSemPdfEmbutido(), []);

  // Cancela jobs em andamento se o usuario sair da aba
  useEffect(() => {
    const mapa = abortControllersRef.current;
    return () => {
      for (const ctrl of mapa.values()) ctrl.abort();
      mapa.clear();
    };
  }, []);

  const itensConcluidos = useMemo(
    () => itens.filter((i): i is ItemPdfFila & { resultado: ResultadoConversaoPdfGratuito } => i.status === 'concluido' && !!i.resultado),
    [itens]
  );

  const markdownConsolidado = useMemo(() => {
    if (itensConcluidos.length === 0) return '';
    return consolidarMarkdown(
      itensConcluidos.map(i => ({ nome: i.nome, markdown: i.resultado.markdown }))
    );
  }, [itensConcluidos]);

  const itemSelecionado = useMemo(() => {
    if (selecionadoId === 'consolidado') return null;
    if (selecionadoId) {
      const encontrado = itens.find(i => i.id === selecionadoId);
      if (encontrado) return encontrado;
    }
    return itensConcluidos[0] ?? itens[0] ?? null;
  }, [itens, itensConcluidos, selecionadoId]);

  const visualizandoConsolidado = selecionadoId === 'consolidado' && itensConcluidos.length >= 2;
  const pdfUrl = useObjectUrl(!visualizandoConsolidado ? itemSelecionado?.file : null);

  // Carrega bytes apenas no celular quando o usuario abre o modo lado a lado
  useEffect(() => {
    if (!semPdfEmbutido || modoPainel !== 'dividido' || visualizandoConsolidado || !itemSelecionado?.file) {
      setBytesPdfMobile(null);
      return;
    }
    let ativo = true;
    void itemSelecionado.file.arrayBuffer().then(buf => {
      if (ativo) setBytesPdfMobile(new Uint8Array(buf));
    });
    return () => { ativo = false; };
  }, [semPdfEmbutido, modoPainel, visualizandoConsolidado, itemSelecionado]);

  const marcarCopiado = useCallback((chave: string, mensagem: string) => {
    setCopiadoChave(chave);
    toast.success(mensagem);
    window.setTimeout(() => {
      setCopiadoChave(atual => (atual === chave ? null : atual));
    }, 2000);
  }, [toast]);

  const handleCopiar = useCallback(async (texto: string, chave: string, rotulo: string) => {
    if (!texto.trim()) return;
    const ok = await copiarParaAreaTransferencia(texto);
    if (ok) {
      marcarCopiado(chave, `Markdown copiado (${rotulo}).`);
    } else {
      toast.error('Não foi possível acessar a área de transferência. Selecione o texto manualmente e copie.');
    }
  }, [marcarCopiado, toast]);

  const adicionarArquivos = useCallback((lista: FileList | File[]) => {
    const arquivos = Array.from(lista);
    if (arquivos.length === 0) return;

    const validos = arquivos.filter(ehArquivoPdf);
    const rejeitados = arquivos.length - validos.length;

    if (rejeitados > 0) {
      toast.warning(
        `${rejeitados} ${rejeitados === 1 ? 'arquivo ignorado' : 'arquivos ignorados'}: envie apenas arquivos PDF.`
      );
    }
    if (validos.length === 0) return;

    setItens(prev => {
      const idsExistentes = new Set(prev.map(i => i.id));
      const novos: ItemPdfFila[] = [];

      for (const file of validos) {
        const id = gerarIdArquivo(file);
        if (idsExistentes.has(id)) continue;
        idsExistentes.add(id);
        novos.push({
          id,
          nome: file.name,
          tamanho: file.size,
          file,
          status: 'pendente',
          modoUsado: modoPadrao,
        });
      }

      if (novos.length === 0) {
        toast.info('Todos os PDFs selecionados já estão na fila.');
        return prev;
      }

      if (!selecionadoId && novos.length > 0) {
        setSelecionadoId(novos[0].id);
      }
      return [...prev, ...novos];
    });
  }, [modoPadrao, selecionadoId, toast]);

  // Processa a fila sequencialmente (1 PDF por vez para nao sobrecarregar memoria em OCR local)
  useEffect(() => {
    if (processandoRef.current) return;
    const proximo = itens.find(i => i.status === 'pendente');
    if (!proximo) return;

    processandoRef.current = true;
    const controller = new AbortController();
    abortControllersRef.current.set(proximo.id, controller);

    setItens(prev =>
      prev.map(it =>
        it.id === proximo.id
          ? {
              ...it,
              status: 'processando',
              erro: undefined,
              progresso: {
                etapa: 'carregando',
                paginaAtual: 0,
                totalPaginas: 0,
                percentual: 5,
                mensagem: 'Iniciando conversão local…',
              },
            }
          : it
      )
    );

    converterPdfGratuitoParaMarkdown(proximo.file, {
      modo: proximo.modoUsado,
      signal: controller.signal,
      onProgresso: (prog) => {
        setItens(prev =>
          prev.map(it => (it.id === proximo.id ? { ...it, progresso: prog } : it))
        );
      },
    })
      .then((resultado) => {
        setItens(prev =>
          prev.map(it =>
            it.id === proximo.id
              ? { ...it, status: 'concluido', resultado, progresso: undefined, erro: undefined }
              : it
          )
        );
        setSelecionadoId(atual => atual ?? proximo.id);
      })
      .catch((err: unknown) => {
        if (err instanceof ConversaoCanceladaError) {
          setItens(prev =>
            prev.map(it =>
              it.id === proximo.id
                ? { ...it, status: 'cancelado', progresso: undefined, erro: 'Conversão cancelada.' }
                : it
            )
          );
          return;
        }
        const msg = err instanceof Error ? err.message : 'Erro desconhecido ao ler o PDF.';
        setItens(prev =>
          prev.map(it =>
            it.id === proximo.id
              ? { ...it, status: 'erro', progresso: undefined, erro: msg }
              : it
          )
        );
      })
      .finally(() => {
        abortControllersRef.current.delete(proximo.id);
        processandoRef.current = false;
      });
  }, [itens]);

  const handleCancelarItem = useCallback((id: string) => {
    abortControllersRef.current.get(id)?.abort();
  }, []);

  const handleReconverter = useCallback((id: string, modoOverride?: ModoConversaoPdf) => {
    const modoExec = modoOverride ?? modoPadrao;
    setItens(prev =>
      prev.map(it =>
        it.id === id
          ? { ...it, status: 'pendente', modoUsado: modoExec, erro: undefined, resultado: undefined, progresso: undefined }
          : it
      )
    );
    setSelecionadoId(id);
  }, [modoPadrao]);

  const handleRemoverItem = useCallback((id: string) => {
    abortControllersRef.current.get(id)?.abort();
    abortControllersRef.current.delete(id);
    setItens(prev => prev.filter(it => it.id !== id));
    setSelecionadoId(atual => (atual === id ? null : atual));
  }, []);

  const handleLimparFila = useCallback(() => {
    for (const ctrl of abortControllersRef.current.values()) ctrl.abort();
    abortControllersRef.current.clear();
    setItens([]);
    setSelecionadoId(null);
  }, []);

  const totaisLote = useMemo(() => {
    return itensConcluidos.reduce(
      (acc, it) => ({
        paginas: acc.paginas + it.resultado.paginas,
        caracteres: acc.caracteres + it.resultado.caracteres,
        tokens: acc.tokens + it.resultado.tokensEstimados,
      }),
      { paginas: 0, caracteres: 0, tokens: 0 }
    );
  }, [itensConcluidos]);

  const markdownAtivo = visualizandoConsolidado
    ? markdownConsolidado
    : itemSelecionado?.resultado?.markdown ?? '';

  const tituloAtivo = visualizandoConsolidado
    ? `Consolidado (${itensConcluidos.length} PDFs)`
    : itemSelecionado?.nome ?? '';

  const nomeDownloadAtivo = visualizandoConsolidado
    ? 'contratos-consolidado.md'
    : itemSelecionado
    ? nomeArquivoMarkdown(itemSelecionado.nome)
    : 'documento.md';

  const modoAtualEfetivo: ModoPainel =
    visualizandoConsolidado && modoPainel === 'dividido' ? 'markdown' : modoPainel;

  return (
    <div className="space-y-5">
      {/* Cabecalho tecnico e seletor de modo de leitura gratuito */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Conversor PDF para Markdown (100% Gratuito)
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60">
                <ShieldCheck className="h-3 w-3" />
                Local no navegador · R$ 0,00
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Extrai contratos e anexos em Markdown estruturado com <code className="font-mono text-[11px]">pdf.js</code> (texto digital) e OCR local gratuito via <code className="font-mono text-[11px]">Tesseract.js</code> (português) quando a página for escaneada. Nenhum documento sai do seu computador.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Modo de conversão de PDF">
            {OPCOES_MODO.map(op => {
              const ativo = modoPadrao === op.id;
              return (
                <button
                  key={op.id}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  title={op.descricao}
                  onClick={() => setModoPadrao(op.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border ${
                    ativo
                      ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {op.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Zona de upload / drag-and-drop */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setArrastando(true);
          }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastando(false);
            adicionarArquivos(e.dataTransfer.files);
          }}
          className={`mt-4 flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border-2 border-dashed px-5 py-5 transition-colors ${
            arrastando
              ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-400 dark:bg-emerald-950/30'
              : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-slate-600'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) adicionarArquivos(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="flex items-center gap-3.5 text-center sm:text-left">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Arraste um ou mais PDFs aqui para converter em Markdown
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {OPCOES_MODO.find(m => m.id === modoPadrao)?.descricao}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
          >
            <UploadCloud className="h-4 w-4" />
            Selecionar PDF(s)
          </button>
        </div>
      </div>

      {/* Barra de resumo e acoes do lote */}
      {itens.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-bold text-slate-900 dark:text-slate-50">
              {itensConcluidos.length}/{itens.length} {itens.length === 1 ? 'PDF convertido' : 'PDFs convertidos'}
            </span>
            {totaisLote.paginas > 0 && (
              <>
                <span>{totaisLote.paginas.toLocaleString('pt-BR')} {totaisLote.paginas === 1 ? 'página' : 'páginas'}</span>
                <span>{totaisLote.caracteres.toLocaleString('pt-BR')} caracteres</span>
                <span>~{totaisLote.tokens.toLocaleString('pt-BR')} tokens</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {itensConcluidos.length >= 2 && (
              <>
                <button
                  type="button"
                  onClick={() => setSelecionadoId('consolidado')}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    visualizandoConsolidado
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Ver consolidado
                </button>
                <button
                  type="button"
                  onClick={() => handleCopiar(markdownConsolidado, 'lote', `${itensConcluidos.length} arquivos`)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                  {copiadoChave === 'lote' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiadoChave === 'lote' ? 'Tudo copiado!' : 'Copiar tudo'}
                </button>
                <button
                  type="button"
                  onClick={() => baixarMarkdown('contratos-consolidado.md', markdownConsolidado)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar consolidado
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleLimparFila}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpar fila
            </button>
          </div>
        </div>
      )}

      {/* Workspace principal: fila de arquivos + area de leitura/copia */}
      {itens.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Coluna da fila */}
          <div className="space-y-2 lg:col-span-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Arquivos na fila ({itens.length})
              </span>
            </div>

            <ul className="space-y-2 max-h-[68vh] overflow-y-auto pr-0.5">
              {itens.map(item => {
                const ativo = !visualizandoConsolidado && itemSelecionado?.id === item.id;
                const copiadoItem = copiadoChave === item.id;

                return (
                  <li
                    key={item.id}
                    onClick={() => setSelecionadoId(item.id)}
                    className={`rounded-xl border p-3 transition-colors cursor-pointer ${
                      ativo
                        ? 'border-emerald-500 bg-emerald-50/50 dark:border-emerald-500/80 dark:bg-emerald-950/25'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <FileText className="h-4 w-4 shrink-0 text-rose-500" />
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100" title={item.nome}>
                            {item.nome}
                          </p>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatFileSize(item.tamanho)}
                          {item.resultado && (
                            <>
                              {' · '}{item.resultado.paginas} {item.resultado.paginas === 1 ? 'pág.' : 'págs.'}
                              {' · '}{formatDuration(item.resultado.duracaoMs)}
                              {' · '}{item.resultado.caracteres.toLocaleString('pt-BR')} chars
                            </>
                          )}
                        </p>
                      </div>

                      <BadgeStatusPdf status={item.status} />
                    </div>

                    {/* Progresso ao vivo durante leitura/OCR */}
                    {item.status === 'processando' && item.progresso && (
                      <div className="mt-2.5 space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-emerald-700 dark:text-emerald-300">
                          <span className="truncate pr-2">{item.progresso.mensagem}</span>
                          <span className="font-mono font-semibold">{item.progresso.percentual}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                            style={{ width: `${item.progresso.percentual}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Metodo utilizado */}
                    {item.resultado && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {item.resultado.paginasOcr > 0 && <ScanText className="h-3 w-3 text-amber-600 dark:text-amber-400" />}
                          {item.resultado.metodo}
                        </span>
                        {item.resultado.paginasSemTexto > 0 && (
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            {item.resultado.paginasSemTexto} sem texto
                          </span>
                        )}
                      </div>
                    )}

                    {/* Erro */}
                    {item.erro && (
                      <p className="mt-2 text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                        {item.erro}
                      </p>
                    )}

                    {/* Acoes rapidas do item */}
                    <div
                      className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {item.resultado && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCopiar(item.resultado!.markdown, item.id, item.nome)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                          >
                            {copiadoItem ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            {copiadoItem ? 'Copiado' : 'Copiar'}
                          </button>

                          <button
                            type="button"
                            onClick={() => baixarMarkdown(nomeArquivoMarkdown(item.nome), item.resultado!.markdown)}
                            title="Baixar arquivo .md"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Download className="h-3 w-3" />
                            .md
                          </button>
                        </>
                      )}

                      {item.status === 'processando' && (
                        <button
                          type="button"
                          onClick={() => handleCancelarItem(item.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 transition-colors cursor-pointer"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          Cancelar
                        </button>
                      )}

                      {(item.status === 'erro' || item.status === 'cancelado' || item.status === 'concluido') && (
                        <button
                          type="button"
                          onClick={() => handleReconverter(item.id, item.status === 'erro' && item.modoUsado === 'nativo' ? 'auto' : undefined)}
                          title={item.status === 'erro' && item.modoUsado === 'nativo' ? 'Tentar novamente com OCR local gratuito' : 'Reconverter com o modo selecionado'}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {item.status === 'erro' && item.modoUsado === 'nativo' ? 'Usar OCR' : 'Reconverter'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemoverItem(item.id)}
                        aria-label={`Remover ${item.nome}`}
                        title="Remover da fila"
                        className="ml-auto rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Coluna do resultado / conferencia */}
          <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-8 min-h-[62vh]">
            {/* Barra superior do painel de resultado */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-50" title={tituloAtivo}>
                  {tituloAtivo || 'Selecione um PDF'}
                </p>
                {!visualizandoConsolidado && itemSelecionado?.resultado && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {itemSelecionado.resultado.resumo} · ~{itemSelecionado.resultado.tokensEstimados.toLocaleString('pt-BR')} tokens · {itemSelecionado.resultado.metodo}
                  </p>
                )}
                {visualizandoConsolidado && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {markdownConsolidado.length.toLocaleString('pt-BR')} caracteres · ~{totaisLote.tokens.toLocaleString('pt-BR')} tokens
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Alternador de modo de visualizacao */}
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setModoPainel('markdown')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      modoAtualEfetivo === 'markdown'
                        ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    Markdown
                  </button>
                  <button
                    type="button"
                    onClick={() => setModoPainel('preview')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      modoAtualEfetivo === 'preview'
                        ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Visualização
                  </button>
                  {!visualizandoConsolidado && (
                    <button
                      type="button"
                      onClick={() => setModoPainel('dividido')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        modoAtualEfetivo === 'dividido'
                          ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      Lado a lado
                    </button>
                  )}
                </div>

                {markdownAtivo && (
                  <>
                    <button
                      type="button"
                      onClick={() => baixarMarkdown(nomeDownloadAtivo, markdownAtivo)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Baixar .md
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopiar(markdownAtivo, 'painel', tituloAtivo)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                    >
                      {copiadoChave === 'painel' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiadoChave === 'painel' ? 'Copiado!' : 'Copiar Markdown'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Corpo do painel */}
            <div className="flex-1 p-4 flex flex-col min-h-0">
              {!visualizandoConsolidado && itemSelecionado?.status === 'processando' ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
                  <div className="space-y-1 max-w-sm">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {itemSelecionado.progresso?.mensagem ?? 'Convertendo PDF localmente…'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {itemSelecionado.progresso?.etapa === 'carregando_ocr' || itemSelecionado.progresso?.etapa === 'ocr'
                        ? 'Na primeira vez que o OCR local roda, o navegador baixa o modelo de português (~15 MB) e guarda em cache.'
                        : 'Extraindo texto diretamente no navegador, sem custos de API.'}
                    </p>
                  </div>
                </div>
              ) : !visualizandoConsolidado && itemSelecionado?.status === 'erro' ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
                  <AlertCircle className="h-8 w-8 text-rose-500" />
                  <p className="max-w-md text-xs font-medium text-rose-600 dark:text-rose-400">
                    {itemSelecionado.erro}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleReconverter(itemSelecionado.id, itemSelecionado.modoUsado === 'nativo' ? 'auto' : undefined)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {itemSelecionado.modoUsado === 'nativo' ? 'Tentar com OCR local gratuito' : 'Tentar novamente'}
                  </button>
                </div>
              ) : !markdownAtivo ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center text-slate-400">
                  <FileCode2 className="h-8 w-8" />
                  <p className="text-xs">Aguardando conversão do PDF selecionado.</p>
                </div>
              ) : modoAtualEfetivo === 'markdown' ? (
                <textarea
                  readOnly
                  aria-label="Markdown convertido"
                  value={markdownAtivo}
                  className="h-[58vh] w-full resize-none rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              ) : modoAtualEfetivo === 'preview' ? (
                <div className="h-[58vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <MarkdownPreview markdown={markdownAtivo} />
                </div>
              ) : (
                <div className="grid h-[58vh] grid-cols-1 gap-3 xl:grid-cols-2 min-h-0">
                  <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/60 min-h-0">
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        PDF Original
                      </span>
                      {pdfUrl && (
                        <button
                          type="button"
                          onClick={() => window.open(pdfUrl, '_blank', 'noopener,noreferrer')}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Abrir em nova guia
                        </button>
                      )}
                    </div>
                    <div className="flex-1 min-h-0 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                      {semPdfEmbutido ? (
                        bytesPdfMobile ? (
                          <PdfPaginasCanvas bytes={bytesPdfMobile} />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-slate-500">
                            Carregando visualização…
                          </div>
                        )
                      ) : pdfUrl ? (
                        <iframe
                          src={pdfUrl}
                          title={`PDF original: ${tituloAtivo}`}
                          className="h-full w-full border-0 bg-white"
                        />
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/60 min-h-0">
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Markdown (GFM)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {markdownAtivo.length.toLocaleString('pt-BR')} caracteres
                      </span>
                    </div>
                    <textarea
                      readOnly
                      aria-label="Markdown convertido lado a lado"
                      value={markdownAtivo}
                      className="flex-1 w-full resize-none rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs leading-relaxed text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BadgeStatusPdf({ status }: { status: StatusItemPdf }) {
  const mapa: Record<StatusItemPdf, { label: string; cls: string; spin?: boolean }> = {
    pendente: {
      label: 'Na fila',
      cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    },
    processando: {
      label: 'Convertendo',
      cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
      spin: true,
    },
    concluido: {
      label: 'Pronto',
      cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    cancelado: {
      label: 'Cancelado',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    },
    erro: {
      label: 'Erro',
      cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
    },
  };

  const cfg = mapa[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${cfg.cls}`}>
      {status === 'processando' && <Loader2 className="h-3 w-3 animate-spin" />}
      {status === 'concluido' && <CheckCircle2 className="h-3 w-3" />}
      {status === 'erro' && <AlertCircle className="h-3 w-3" />}
      {cfg.label}
    </span>
  );
}
