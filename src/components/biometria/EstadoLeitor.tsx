import { Loader2, PlugZap, RefreshCw } from 'lucide-react';
import type { LeitorDigital } from '../../lib/biometria/useLeitorDigital';

/** Faixa de estado do leitor, igual no cadastro e na assinatura. */
export default function EstadoLeitor({ leitor }: { leitor: LeitorDigital }) {
  if (leitor.estado === 'pronto') {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
        <PlugZap className="h-4 w-4" />
        Leitor pronto — o colaborador põe o dedo no leitor.
        {leitor.qualidade && <span className="font-normal">Leitor diz: <strong>{leitor.qualidade}</strong></span>}
      </p>
    );
  }
  if (leitor.estado === 'conectando') {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
        <Loader2 className="h-4 w-4 animate-spin" /> Conectando ao leitor…
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <span>{leitor.mensagem || 'Leitor indisponível.'}</span>
      <button
        type="button"
        onClick={leitor.reconectar}
        className="inline-flex items-center gap-1 rounded-lg border border-amber-400 px-2 py-1 font-bold hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/40"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Reconectar
      </button>
    </div>
  );
}
