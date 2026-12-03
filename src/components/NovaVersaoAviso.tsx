/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Aviso de versão nova do SISTEN publicada.
 *
 * Uma aba aberta antes do deploy segue rodando o código antigo até alguém
 * recarregar — em 28/10/2026 as abas antigas continuaram fazendo as consultas
 * que tinham derrubado o banco horas depois da correção estar no ar. Quando o
 * service worker novo assume e a tela não pôde recarregar sozinha
 * (`atualizacaoApp.ts`), mostra a faixa "Recarregar". Não recarrega sozinho:
 * pode haver formulário preenchido na tela.
 *
 * Não busca nada no servidor: até 12/2026 baixava o `index.html` sem cache a
 * cada 10 min em toda aba visível só para comparar o nome do pacote — o mesmo
 * trabalho que o service worker já faz com o sw.js. Era parte das requisições
 * que estouraram a cota da Vercel em novembro.
 */

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { EVENTO_VERSAO_NOVA } from '../lib/atualizacaoApp';

export default function NovaVersaoAviso() {
  const [novaVersao, setNovaVersao] = useState(false);

  useEffect(() => {
    const mostrar = () => setNovaVersao(true);
    window.addEventListener(EVENTO_VERSAO_NOVA, mostrar);
    return () => window.removeEventListener(EVENTO_VERSAO_NOVA, mostrar);
  }, []);

  if (!novaVersao) return null;
  return (
    <div className="fixed bottom-4 left-1/2 z-[120] -translate-x-1/2 flex items-center gap-3 rounded-xl border border-blue-300 bg-white px-4 py-2.5 text-sm shadow-lg dark:border-blue-800 dark:bg-slate-900">
      <span className="font-semibold text-slate-800 dark:text-slate-100">Há uma versão nova do SISTEN.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0056c6] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#004bb0]"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Recarregar
      </button>
    </div>
  );
}
