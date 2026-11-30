/**
 * Assinar fichas de EPI PENDENTES com a digital do colaborador. A leitura vai
 * para a Edge Function, que confere com o cadastro, gera o comprovante selado
 * e fecha as fichas. Sem cadastro, oferece cadastrar (quem tem permissão).
 */
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Fingerprint, Loader2, ShieldCheck, UserPlus } from 'lucide-react';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../ui/Modal';
import EstadoLeitor from './EstadoLeitor';
import CadastroDigitaisModal from './CadastroDigitaisModal';
import { useLeitorDigital } from '../../lib/biometria/useLeitorDigital';
import {
  assinarFichasComDigital, nomeDedo, situacaoDigitais, type ResultadoAssinatura, type SituacaoDedo,
} from '../../lib/biometria/api';

interface Props {
  pessoa: { id: string; nome: string; registro: string };
  fichas: { id: string; codigo: string }[];
  podeCadastrar: boolean;
  onClose: () => void;
  onAssinadas: (resultado: ResultadoAssinatura) => void;
}

/** Depois de tantas recusas seguidas, sugere outro dedo ou o desenho. */
const TENTATIVAS_ANTES_DO_AVISO = 3;

export default function AssinaturaDigitalModal({ pessoa, fichas, podeCadastrar, onClose, onAssinadas }: Props) {
  const [situacao, setSituacao] = useState<SituacaoDedo[] | null>(null);
  const [cadastrando, setCadastrando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [recusas, setRecusas] = useState(0);
  const [ultima, setUltima] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoAssinatura | null>(null);
  const enviandoRef = useRef(false);

  const carregar = () => { situacaoDigitais(pessoa.id).then(setSituacao).catch(() => setSituacao([])); };
  useEffect(carregar, [pessoa.id]);

  const temCadastro = !!situacao?.length;
  const leitor = useLeitorDigital((c) => {
    // Uma leitura por vez: ignora o dedo que fica no leitor enquanto o servidor confere.
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    setUltima(c.pngBase64);
    setEnviando(true);
    setErro('');
    assinarFichasComDigital({ fichaIds: fichas.map((f) => f.id), png: c.pngBase64, leitorUid: leitor.leitorUid, estacao: 'Ficha de EPI' })
      .then((r) => {
        setResultado(r);
        onAssinadas(r);
      })
      .catch((e) => {
        setErro(e instanceof Error ? e.message : 'Falha ao assinar.');
        setRecusas((n) => n + 1);
        if ((e as { extra?: { semCadastro?: boolean } }).extra?.semCadastro) setSituacao([]);
      })
      .finally(() => { enviandoRef.current = false; setEnviando(false); });
  }, temCadastro && !resultado && !cadastrando);

  const titulo = fichas.length === 1 ? `Ficha ${fichas[0].codigo}` : `${fichas.length} fichas pendentes`;
  const okFichas = resultado?.fichas.filter((f) => f.ok) ?? [];
  const falhas = resultado?.fichas.filter((f) => !f.ok) ?? [];

  return (
    <>
      <Modal onClose={() => !enviando && onClose()} maxWidth="max-w-xl" ariaLabel={`Assinar com digital — ${pessoa.nome}`} disableOutsideClose>
        <ModalHeader onClose={enviando ? undefined : onClose}>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-50">
            <Fingerprint className="h-5 w-5 text-emerald-600" /> Assinar com digital
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{pessoa.nome} · {titulo}</p>
        </ModalHeader>
        <ModalBody className="space-y-3">
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
            Ao pôr o dedo, <strong>{pessoa.nome}</strong> declara que recebeu os EPIs relacionados
            {fichas.length > 1 ? ` nas ${fichas.length} fichas` : ''}, nos termos do FRM.SEG-0008.
          </p>

          {situacao === null ? (
            <p className="text-xs text-slate-500"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> Conferindo o cadastro…</p>
          ) : !temCadastro ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-bold">{pessoa.nome} ainda não tem digital cadastrada.</p>
              {podeCadastrar ? (
                <button type="button" onClick={() => setCadastrando(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-2.5 py-1.5 font-bold text-white hover:bg-amber-700">
                  <UserPlus className="h-3.5 w-3.5" /> Cadastrar digitais agora
                </button>
              ) : (
                <p className="mt-1">Peça o cadastro ao SSMA/RH. Enquanto isso, a ficha pode ser assinada no desenho.</p>
              )}
            </div>
          ) : resultado ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p className="flex items-center gap-1.5 text-sm font-bold"><CheckCircle2 className="h-4 w-4" /> Digital conferida</p>
              <p className="mt-1">{nomeDedo(resultado.dedo)} · escore {resultado.escore} (mínimo {resultado.limiar}).</p>
              {okFichas.length > 0 && <p className="mt-1"><ShieldCheck className="mr-1 inline h-3.5 w-3.5" />Assinada{okFichas.length > 1 ? 's' : ''} e selada{okFichas.length > 1 ? 's' : ''}: {okFichas.map((f) => f.codigo).join(', ')}.</p>}
              {falhas.length > 0 && <p className="mt-1 font-semibold text-red-700 dark:text-red-300">Não assinou: {falhas.map((f) => `${f.codigo} (${f.erro})`).join('; ')}</p>}
              {resultado.seloProvisorio && <p className="mt-1 text-[11px]">Selo com certificado provisório: falta configurar SELO_CHAVE / SELO_CERTIFICADO na função.</p>}
            </div>
          ) : (
            <>
              <EstadoLeitor leitor={leitor} />
              <div className="flex items-center gap-3">
                <div className="flex h-32 w-28 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950">
                  {ultima ? <img src={`data:image/png;base64,${ultima}`} alt="Última leitura" className="h-full w-full rounded-lg object-contain" /> : <Fingerprint className="h-10 w-10 text-slate-300" />}
                </div>
                <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  {enviando
                    ? <p className="font-semibold"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> Conferindo a digital e selando a ficha…</p>
                    : <p>Dedos cadastrados: {situacao.map((s) => nomeDedo(s.dedo)).join(', ')}.</p>}
                  {erro && <p className="font-semibold text-red-700 dark:text-red-300">{erro}</p>}
                  {recusas >= TENTATIVAS_ANTES_DO_AVISO && (
                    <p className="text-amber-700 dark:text-amber-400">
                      Várias recusas: tente o outro dedo cadastrado, limpe o leitor e o dedo, ou feche e assine no desenho.
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <button type="button" onClick={onClose} disabled={enviando} className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            {resultado ? 'Fechar' : 'Cancelar'}
          </button>
        </ModalFooter>
      </Modal>
      {cadastrando && (
        <CadastroDigitaisModal pessoa={pessoa} onClose={() => { setCadastrando(false); carregar(); }} onCadastrado={carregar} />
      )}
    </>
  );
}
