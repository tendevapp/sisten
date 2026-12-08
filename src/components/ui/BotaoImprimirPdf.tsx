/**
 * Botão "Imprimir" das pré-visualizações de PDF: manda o arquivo que está na
 * tela direto para a impressão do aparelho, sem baixar (ver lib/imprimirPdf).
 */

import { useState } from 'react';
import { Loader2, Printer } from 'lucide-react';
import { imprimirPdf } from '../../lib/imprimirPdf';
import { useToast } from './Toast';

interface Props {
  bytes?: Uint8Array | null;
  disabled?: boolean;
  /** Chamado ao mandar imprimir (ex.: registrar que o documento saiu). */
  onImprimir?: () => void;
}

export default function BotaoImprimirPdf({ bytes, disabled, onImprimir }: Props) {
  const toast = useToast();
  const [preparando, setPreparando] = useState(false);

  const imprimir = async () => {
    if (!bytes || preparando) return;
    setPreparando(true);
    try {
      await imprimirPdf(bytes);
      onImprimir?.();
    } catch (e) {
      console.error('Falha ao imprimir o PDF:', e);
      toast.error('Não foi possível abrir a impressão. Use "Baixar PDF" e imprima o arquivo.');
    } finally {
      setPreparando(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void imprimir()}
      disabled={!bytes || disabled || preparando}
      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
    >
      {preparando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
      {preparando ? 'Preparando…' : 'Imprimir'}
    </button>
  );
}
