/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * RH › Colaboradores — janela de exportação: escolhe os campos (com "Todos")
 * e o formato, Excel ou PDF. Exporta a lista da tela, com os filtros. A
 * escolha fica guardada no aparelho para a próxima vez.
 */

import { useId, useState } from 'react';
import { FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import type { RhPessoa } from '../../types';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../ui/Modal';
import PdfPreviewModal, { type PdfGerado } from '../ui/PdfPreviewModal';
import { useToast } from '../ui/Toast';
import {
  CAMPOS_COLABORADOR, TODOS_CAMPOS_COLABORADOR, exportarColaboradoresExcel, gerarColaboradoresPdf, pdfEmPaisagem,
  type CampoColaborador,
} from '../../lib/rhColaboradoresExport';

type Formato = 'excel' | 'pdf';
const CHAVE_PREF = 'sisten.rh.colaboradores.exportar';

function lerPreferencia(): { campos: CampoColaborador[]; formato: Formato } {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_PREF) || 'null');
    const validos = new Set<string>(TODOS_CAMPOS_COLABORADOR);
    const campos = Array.isArray(salvo?.campos) ? salvo.campos.filter((c: string) => validos.has(c)) : [];
    return {
      campos: campos.length > 0 ? campos : [...TODOS_CAMPOS_COLABORADOR],
      formato: salvo?.formato === 'pdf' ? 'pdf' : 'excel',
    };
  } catch {
    return { campos: [...TODOS_CAMPOS_COLABORADOR], formato: 'excel' };
  }
}

export default function ExportarColaboradoresModal({ pessoas, filtros, geradoPor, onClose }: {
  /** A lista da tela, já filtrada. */
  pessoas: RhPessoa[];
  /** Resumo dos filtros, para o cabeçalho do PDF. */
  filtros: string;
  geradoPor: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const idTodos = useId();
  const inicial = useState(lerPreferencia)[0];
  const [campos, setCampos] = useState<Set<CampoColaborador>>(new Set(inicial.campos));
  const [formato, setFormato] = useState<Formato>(inicial.formato);
  const [exportando, setExportando] = useState(false);
  // PDF: a pré-visualização substitui a janela (o `gerar` fica fixo, senão o PDF é refeito a cada render).
  const [previa, setPrevia] = useState<(() => Promise<PdfGerado>) | null>(null);

  const todos = campos.size === TODOS_CAMPOS_COLABORADOR.length;
  const nenhum = campos.size === 0;
  const escolhidos = TODOS_CAMPOS_COLABORADOR.filter(c => campos.has(c));

  const alternar = (id: CampoColaborador) => setCampos(atual => {
    const novo = new Set(atual);
    if (novo.has(id)) novo.delete(id); else novo.add(id);
    return novo;
  });

  const exportar = async () => {
    if (nenhum) { toast.warning('Marque ao menos um campo.'); return; }
    try { localStorage.setItem(CHAVE_PREF, JSON.stringify({ campos: escolhidos, formato })); } catch { /* só não lembra */ }
    if (formato === 'pdf') {
      const lista = [...escolhidos];
      setPrevia(() => () => gerarColaboradoresPdf(pessoas, lista, { filtros, geradoPor }));
      return;
    }
    setExportando(true);
    try {
      await exportarColaboradoresExcel(pessoas, escolhidos);
      toast.success(`Planilha com ${pessoas.length} colaborador(es) exportada.`);
      onClose();
    } catch (e) {
      toast.error(`Falha ao exportar: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExportando(false);
    }
  };

  if (previa) {
    return <PdfPreviewModal gerar={previa} onClose={onClose} tituloPadrao="Colaboradores — RH" />;
  }

  return (
    <>
      <Modal onClose={onClose} maxWidth="max-w-lg" ariaLabel="Exportar colaboradores" disableOutsideClose={exportando}>
        <ModalHeader onClose={onClose}>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">Exportar colaboradores</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {pessoas.length} colaborador(es) da lista, com os filtros da tela.
          </p>
        </ModalHeader>

        <ModalBody className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Formato</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['excel', 'Excel', FileSpreadsheet, 'Planilha .xlsx com filtro nas colunas'],
                ['pdf', 'PDF', FileText, 'Relatório para imprimir ou enviar'],
              ] as const).map(([id, rotulo, Icone, dica]) => {
                const ativo = formato === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={ativo}
                    onClick={() => setFormato(id)}
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${ativo
                      ? 'border-blue-500 bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100'
                      : 'border-slate-200 text-slate-700 hover:border-blue-300 dark:border-slate-700 dark:text-slate-200'}`}
                  >
                    <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="block text-sm font-bold">{rotulo}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">{dica}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Campos ({campos.size} de {TODOS_CAMPOS_COLABORADOR.length})
            </legend>
            <label htmlFor={idTodos} className="mb-2 flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100">
              <input
                id={idTodos}
                type="checkbox"
                checked={todos}
                ref={el => { if (el) el.indeterminate = !todos && !nenhum; }}
                onChange={() => setCampos(todos ? new Set() : new Set(TODOS_CAMPOS_COLABORADOR))}
                className="h-4 w-4 accent-blue-600"
              />
              Todos os campos
            </label>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {CAMPOS_COLABORADOR.map(c => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60">
                  <input
                    type="checkbox"
                    checked={campos.has(c.id)}
                    onChange={() => alternar(c.id)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  {c.rotulo}
                </label>
              ))}
            </div>
            {formato === 'pdf' && !nenhum && (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                PDF em {pdfEmPaisagem(escolhidos) ? 'paisagem' : 'retrato'}
                {pdfEmPaisagem(escolhidos) ? ' (muitas colunas); textos longos são cortados com "...".' : '.'}
              </p>
            )}
          </fieldset>
        </ModalBody>

        <ModalFooter>
          <button type="button" onClick={onClose} disabled={exportando} className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60 dark:text-slate-300 dark:hover:bg-slate-800">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void exportar()}
            disabled={exportando || nenhum || pessoas.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {exportando ? <Loader2 className="h-4 w-4 animate-spin" /> : formato === 'pdf' ? <FileText className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />}
            {formato === 'pdf' ? 'Gerar PDF' : 'Exportar Excel'}
          </button>
        </ModalFooter>
      </Modal>

    </>
  );
}
