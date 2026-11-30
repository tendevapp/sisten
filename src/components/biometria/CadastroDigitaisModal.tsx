/**
 * Cadastro das digitais de um colaborador — aberto pela Ficha de EPI e por
 * RH › Colaboradores. 4 leituras por dedo; o servidor confere qualidade,
 * se as leituras batem entre si e se o dedo já é de outra pessoa.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { CheckCircle2, Fingerprint, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import EstadoLeitor from './EstadoLeitor';
import { useLeitorDigital } from '../../lib/biometria/useLeitorDigital';
import {
  DEDOS, LEITURAS_CADASTRO, cadastrarDedo, nomeDedo, situacaoDigitais, type SituacaoDedo,
} from '../../lib/biometria/api';

interface Props {
  pessoa: { id: string; nome: string; registro: string };
  onClose: () => void;
  onCadastrado?: () => void;
}

export default function CadastroDigitaisModal({ pessoa, onClose, onCadastrado }: Props) {
  const toast = useToast();
  const idDedo = useId();
  const idTermo = useId();
  const [situacao, setSituacao] = useState<SituacaoDedo[] | null>(null);
  const [dedo, setDedo] = useState(2);
  const [termo, setTermo] = useState(false);
  const [leituras, setLeituras] = useState<string[]>([]);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState('');

  const carregarSituacao = useCallback(() => {
    situacaoDigitais(pessoa.id).then(setSituacao).catch(() => setSituacao([]));
  }, [pessoa.id]);
  useEffect(carregarSituacao, [carregarSituacao]);

  // Sugere o próximo dedo ainda sem cadastro (indicador D, depois E…).
  useEffect(() => {
    if (!situacao) return;
    const livre = DEDOS.find((d) => !situacao.some((s) => s.dedo === d.numero));
    if (livre) setDedo(livre.numero);
  }, [situacao]);

  const completo = leituras.length >= LEITURAS_CADASTRO;
  const leitor = useLeitorDigital((c) => {
    setErro('');
    setLeituras((l) => (l.length >= LEITURAS_CADASTRO ? l : [...l, c.pngBase64]));
  }, !gravando);

  const gravar = async () => {
    setGravando(true);
    setErro('');
    try {
      const r = await cadastrarDedo({ pessoaId: pessoa.id, dedo, amostras: leituras });
      toast.success(`${nomeDedo(r.dedo)} de ${pessoa.nome} cadastrado (${r.amostras} leituras).`);
      setLeituras([]);
      carregarSituacao();
      onCadastrado?.();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Falha ao cadastrar.';
      setErro(msg);
      // Leitura ruim apontada pelo servidor: tira só ela para refazer.
      const ruim = (e as { extra?: { amostraRuim?: number } }).extra?.amostraRuim;
      if (typeof ruim === 'number') setLeituras((l) => l.filter((_, i) => i !== ruim));
    } finally {
      setGravando(false);
    }
  };

  return (
    <Modal onClose={() => !gravando && onClose()} maxWidth="max-w-2xl" ariaLabel={`Digitais de ${pessoa.nome}`} disableOutsideClose>
      <ModalHeader onClose={gravando ? undefined : onClose}>
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-50">
          <Fingerprint className="h-5 w-5 text-emerald-600" /> Digitais de {pessoa.nome}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Registro {pessoa.registro}</p>
      </ModalHeader>
      <ModalBody className="space-y-4">
        <section>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Cadastradas</h3>
          {situacao === null ? (
            <p className="text-xs text-slate-500"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> Carregando…</p>
          ) : situacao.length ? (
            <ul className="flex flex-wrap gap-2">
              {situacao.map((s) => (
                <li key={s.dedo} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                  {nomeDedo(s.dedo)} · {new Date(s.cadastrado_em).toLocaleDateString('pt-BR')}
                  {s.cadastrado_por_nome && <span className="font-normal"> por {s.cadastrado_por_nome}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">Nenhuma digital cadastrada. Cadastre ao menos 2 dedos (se um machucar, o outro assina).</p>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor={idDedo} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Dedo</label>
              <select
                id={idDedo}
                value={dedo}
                onChange={(e) => { setDedo(Number(e.target.value)); setLeituras([]); }}
                disabled={gravando}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {DEDOS.map((d) => (
                  <option key={d.numero} value={d.numero}>
                    {d.nome}{situacao?.some((s) => s.dedo === d.numero) ? ' (recadastrar)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Leituras: <strong>{leituras.length}/{LEITURAS_CADASTRO}</strong> — tire e recoloque o mesmo dedo entre uma e outra.
            </p>
          </div>

          <EstadoLeitor leitor={leitor} />

          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: LEITURAS_CADASTRO }, (_, i) => (
              <div key={i} className="relative flex aspect-square items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950">
                {leituras[i] ? (
                  <>
                    <img src={`data:image/png;base64,${leituras[i]}`} alt={`Leitura ${i + 1}`} className="h-full w-full rounded-lg object-contain" />
                    <button
                      type="button"
                      aria-label={`Refazer leitura ${i + 1}`}
                      disabled={gravando}
                      onClick={() => setLeituras((l) => l.filter((_, j) => j !== i))}
                      className="absolute right-1 top-1 rounded-md bg-white/90 p-1 text-slate-600 shadow hover:text-red-600 dark:bg-slate-900/90"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-slate-500">{i + 1}</span>
                )}
              </div>
            ))}
          </div>

          <label htmlFor={idTermo} className="flex cursor-pointer items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
            <input id={idTermo} type="checkbox" checked={termo} onChange={(e) => setTermo(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
            <span>
              Confirmo que <strong>{pessoa.nome}</strong> está presente, conferi o documento dele e ele assinou o
              <strong> termo de adesão à assinatura biométrica</strong> (arquivado pelo SSMA/RH).
            </span>
          </label>

          {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">{erro}</p>}
        </section>
      </ModalBody>
      <ModalFooter>
        <button
          type="button"
          onClick={() => setLeituras([])}
          disabled={gravando || !leituras.length}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-4 w-4" /> Recomeçar
        </button>
        <button
          type="button"
          onClick={() => void gravar()}
          disabled={gravando || !completo || !termo}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {gravando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
          Gravar {nomeDedo(dedo).toLowerCase()}
        </button>
      </ModalFooter>
    </Modal>
  );
}
