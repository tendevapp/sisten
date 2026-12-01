/**
 * SSMA › Biometria › Laboratório — Fase 0 do plano de assinatura por digital
 * (docs/superpowers/specs/2026-11-30-assinatura-biometrica-epi-design.md).
 *
 * Testa o leitor HID U.are.U e o motor NBIS com as pessoas reais do pátio
 * ANTES de existir cadastro e assinatura de verdade:
 *  - conecta no agente local do leitor e mostra o que ele vê;
 *  - cadastra participantes por CÓDIGO (4 leituras cada);
 *  - em "Verificar", compara a leitura com todos os cadastros e registra se a
 *    pessoa certa passou e se alguém errado passou, no limiar escolhido;
 *  - mede o tempo do motor no navegador e na Edge Function `biometria`;
 *  - exporta CSV só com códigos e escores.
 *
 * Nada é gravado no banco nem no aparelho: fechar a aba apaga tudo.
 * Acesso: página `ssma_biometria` (nasce só admin — regra 4).
 */
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, CheckCircle2, Cpu, Download, FileSignature, Fingerprint, Loader2, PlugZap, Server, ShieldCheck, Trash2, TriangleAlert, UserPlus, XCircle,
} from 'lucide-react';
import type { Profile } from '../../types';
import { useToast } from '../../components/ui/Toast';
import { confirmar } from '../../lib/confirmar';
import { abrirLeitor, type CapturaDigital, type InfoLeitor, type SessaoLeitor } from '../../lib/biometria/leitorDigital';
import {
  carregarMotor, diagnosticarNoServidor, gerarFichaTesteSelada, pngParaCinza,
  type DiagnosticoServidor, type FichaTesteSelada, type ImagemCinza,
} from '../../lib/biometria/motorNavegador';
import type { SsmaFichaEpi, SsmaFichaEpiItem } from '../../lib/ssmaFichaEpiApi';
import {
  AMOSTRAS_CADASTRO, LIMIAR_PADRAO, curvaLimiares, escoresContraCadastros, resumirTentativas, tentativasParaCsv,
  validarCodigoParticipante, type AmostraLab, type ParticipanteLab, type TentativaLab,
} from '../../lib/biometria/laboratorio';

interface Props {
  user: Profile;
  onNavigate: (path: string) => void;
}

type EstadoLeitor = 'desconectado' | 'conectando' | 'pronto' | 'sem-agente' | 'sem-leitor' | 'erro';
type Modo = { tipo: 'livre' } | { tipo: 'cadastrar'; codigo: string } | { tipo: 'verificar'; codigo: string };

interface UltimaLeitura {
  pngBase64: string;
  img: ImagemCinza;
  minucias: number;
  nfiq: number;
  msExtracao: number;
  msNfiq: number;
  destino: string;
}

const NFIQ_TEXTO: Record<number, string> = { 1: 'ótima', 2: 'boa', 3: 'regular', 4: 'ruim', 5: 'inútil' };
const NFIQ_COR: Record<number, string> = {
  1: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  2: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  3: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  4: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  5: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
};

/** No cadastro, só entra leitura com NFIQ até 3 — a mesma regra do cadastro real. */
const NFIQ_MAX_CADASTRO = 3;

const novoId = () => Math.random().toString(36).slice(2, 10);

const cartao = 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900';
const botao = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const botaoPrimario = `${botao} bg-emerald-600 text-white hover:bg-emerald-700`;
const botaoSecundario = `${botao} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

export default function SsmaBiometriaLab({ onNavigate }: Props) {
  const toast = useToast();
  const idCodigo = useId();
  const idLimiar = useId();

  const [estado, setEstado] = useState<EstadoLeitor>('desconectado');
  const [mensagemLeitor, setMensagemLeitor] = useState('');
  const [leitores, setLeitores] = useState<InfoLeitor[]>([]);
  const [qualidadeAoVivo, setQualidadeAoVivo] = useState('');
  const [processando, setProcessando] = useState(false);
  const sessaoRef = useRef<SessaoLeitor | null>(null);

  const [participantes, setParticipantes] = useState<ParticipanteLab[]>([]);
  const [tentativas, setTentativas] = useState<TentativaLab[]>([]);
  const [modo, setModo] = useState<Modo>({ tipo: 'livre' });
  const [codigoNovo, setCodigoNovo] = useState('');
  const [limiar, setLimiar] = useState(LIMIAR_PADRAO);
  const [ultima, setUltima] = useState<UltimaLeitura | null>(null);
  const [diag, setDiag] = useState<DiagnosticoServidor | null>(null);
  const [diagCarregando, setDiagCarregando] = useState(false);

  // O callback do leitor é criado uma vez: lê o estado atual pelos refs.
  const modoRef = useRef(modo);
  const participantesRef = useRef(participantes);
  useEffect(() => { modoRef.current = modo; }, [modo]);
  useEffect(() => { participantesRef.current = participantes; }, [participantes]);

  // Já carrega o motor (WASM, ~170 KB) ao abrir a tela.
  useEffect(() => { carregarMotor().catch(() => toast.error('Não foi possível carregar o motor biométrico.')); }, [toast]);

  useEffect(() => () => { sessaoRef.current?.encerrar(); }, []);

  const processarCaptura = useCallback(async (c: CapturaDigital) => {
    setProcessando(true);
    try {
      const motor = await carregarMotor();
      const img = await pngParaCinza(c.pngBase64);
      let t = performance.now();
      const minucias = motor.extrair(img);
      const msExtracao = performance.now() - t;
      t = performance.now();
      const { nfiq } = motor.qualidade(img);
      const msNfiq = performance.now() - t;
      const n = minucias.length / 4;
      const amostra: AmostraLab = { id: novoId(), pngBase64: c.pngBase64, minucias, nfiq, msExtracao };
      const m = modoRef.current;
      let destino = 'Só visualização';

      if (m.tipo === 'cadastrar') {
        if (nfiq > NFIQ_MAX_CADASTRO) {
          destino = `Recusada no cadastro de ${m.codigo} (qualidade ${NFIQ_TEXTO[nfiq]})`;
          toast.warning(`Qualidade ${NFIQ_TEXTO[nfiq]} — peça para recolocar o dedo.`);
        } else {
          const atual = participantesRef.current.find((p) => p.codigo === m.codigo);
          const qtd = (atual?.cadastro.length ?? 0) + 1;
          setParticipantes((ps) => ps.map((p) => (p.codigo === m.codigo ? { ...p, cadastro: [...p.cadastro, amostra] } : p)));
          destino = `Cadastro de ${m.codigo}: leitura ${qtd}/${AMOSTRAS_CADASTRO}`;
          if (qtd >= AMOSTRAS_CADASTRO) {
            setModo({ tipo: 'livre' });
            toast.success(`${m.codigo} cadastrado com ${AMOSTRAS_CADASTRO} leituras.`);
          }
        }
      } else if (m.tipo === 'verificar') {
        t = performance.now();
        const escores = escoresContraCadastros(minucias, participantesRef.current, motor.compararComVarios);
        const msComparacao = performance.now() - t;
        setTentativas((ts) => [{
          id: novoId(), hora: c.capturadaEm, declarado: m.codigo, pngBase64: c.pngBase64, escores, nfiq, minucias: n, msExtracao, msComparacao,
        }, ...ts]);
        const proprio = escores[m.codigo] ?? 0;
        destino = `Verificação de ${m.codigo}: escore ${proprio}`;
      }

      setUltima({ pngBase64: c.pngBase64, img, minucias: n, nfiq, msExtracao, msNfiq, destino });
      setDiag(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao processar a leitura.');
    } finally {
      setProcessando(false);
    }
  }, [toast]);

  const conectar = useCallback(async () => {
    sessaoRef.current?.encerrar();
    sessaoRef.current = null;
    setEstado('conectando');
    setMensagemLeitor('');
    try {
      const sessao = await abrirLeitor({
        onCaptura: (c) => { void processarCaptura(c); },
        onQualidade: (_codigo, texto) => setQualidadeAoVivo(texto),
        onConectado: () => { void sessaoRef.current?.listar().then(setLeitores); },
        onDesconectado: () => { setEstado('sem-leitor'); setLeitores([]); },
        onErro: (msg) => setMensagemLeitor(msg),
        onSemAgente: () => { setEstado('sem-agente'); setMensagemLeitor('A conexão com o agente do leitor caiu.'); },
      });
      sessaoRef.current = sessao;
      const lista = await sessao.listar();
      setLeitores(lista);
      if (!lista.length) { setEstado('sem-leitor'); return; }
      await sessao.iniciar(lista[0].uid);
      setEstado('pronto');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Falha ao conectar.';
      setEstado(/agente|responder|Tempo esgotado|Communication failure/i.test(msg) ? 'sem-agente' : 'erro');
      setMensagemLeitor(msg);
    }
  }, [processarCaptura]);

  const adicionarParticipante = () => {
    const erro = validarCodigoParticipante(codigoNovo, participantes.map((p) => p.codigo));
    if (erro) { toast.warning(erro); return; }
    const codigo = codigoNovo.trim();
    setParticipantes((ps) => [...ps, { codigo, cadastro: [] }]);
    setCodigoNovo('');
    setModo({ tipo: 'cadastrar', codigo });
  };

  const removerParticipante = async (codigo: string) => {
    if (!await confirmar({
      titulo: 'Remover participante?',
      mensagem: `Remove ${codigo}, as leituras do cadastro e as tentativas dele.`,
      confirmarLabel: 'Remover',
      variante: 'perigo',
    })) return;
    setParticipantes((ps) => ps.filter((p) => p.codigo !== codigo));
    setTentativas((ts) => ts
      .filter((t) => t.declarado !== codigo)
      .map((t) => { const { [codigo]: _, ...resto } = t.escores; return { ...t, escores: resto }; }));
    if (modo.tipo !== 'livre' && modo.codigo === codigo) setModo({ tipo: 'livre' });
  };

  const limparTudo = async () => {
    if (!await confirmar({
      titulo: 'Apagar o teste inteiro?',
      mensagem: 'Apaga participantes, leituras e tentativas desta aba. Exporte o CSV antes se quiser guardar os escores.',
      confirmarLabel: 'Apagar tudo',
      variante: 'perigo',
    })) return;
    setParticipantes([]);
    setTentativas([]);
    setUltima(null);
    setDiag(null);
    setModo({ tipo: 'livre' });
  };

  const exportarCsv = () => {
    const blob = new Blob(['﻿' + tentativasParaCsv(tentativas, limiar)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laboratorio-biometrico-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const medirNoServidor = async () => {
    if (!ultima) return;
    setDiagCarregando(true);
    try {
      setDiag(await diagnosticarNoServidor(ultima.img));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao medir no servidor.');
    } finally {
      setDiagCarregando(false);
    }
  };

  const resumo = useMemo(() => resumirTentativas(tentativas, limiar), [tentativas, limiar]);
  const curva = useMemo(() => curvaLimiares(tentativas), [tentativas]);
  const cadastrados = participantes.filter((p) => p.cadastro.length >= AMOSTRAS_CADASTRO);

  const textoModo = modo.tipo === 'livre'
    ? 'Leituras só aparecem abaixo, sem entrar no teste.'
    : modo.tipo === 'cadastrar'
      ? `Próximas leituras entram no cadastro de ${modo.codigo}.`
      : `Próximas leituras são de ${modo.codigo} e serão comparadas com todos os cadastros.`;

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-16">
      <div>
        <button type="button" onClick={() => onNavigate('/formularios/ssma')} className={`${botaoSecundario} mb-3`}>
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para SSMA
        </button>
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white">
            <Fingerprint className="h-6 w-6" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">Laboratório biométrico</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Piloto da assinatura por digital. Nada é gravado: fechar a aba apaga tudo.
            </p>
          </div>
        </div>
      </div>

      {/* Leitor */}
      <section className={cartao}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <PlugZap className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">Leitor</h2>
            <EstadoPill estado={estado} />
            {processando && <Loader2 className="h-4 w-4 animate-spin text-emerald-600" aria-label="Processando leitura" />}
          </div>
          <button type="button" className={botaoPrimario} onClick={() => void conectar()} disabled={estado === 'conectando'}>
            {estado === 'conectando' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
            {estado === 'pronto' ? 'Reconectar' : 'Conectar leitor'}
          </button>
        </div>

        {leitores.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
            {leitores.map((l) => (
              <li key={l.uid}>
                Leitor {l.tecnologia} · id <code className="text-[11px]">{l.uid}</code>
                {!l.uidPersistente && ' (id muda a cada conexão)'}
              </li>
            ))}
          </ul>
        )}
        {estado === 'pronto' && (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            Ponha o dedo no leitor. {qualidadeAoVivo && <>Leitor diz: <strong>{qualidadeAoVivo}</strong></>}
          </p>
        )}
        {(estado === 'sem-agente' || estado === 'erro' || estado === 'sem-leitor') && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {mensagemLeitor && <p className="mb-2 font-semibold">{mensagemLeitor}</p>}
            {estado === 'sem-leitor' ? (
              <p>O agente respondeu, mas não há leitor conectado. Ligue o U.are.U na USB e clique em Conectar.</p>
            ) : (
              <ol className="list-decimal space-y-1 pl-4">
                <li>
                  Já tem o <strong>DigitalPersona U.are.U SDK</strong> instalado? O agente que fala com o navegador é o{' '}
                  <code className="text-[11px]">C:\Program Files (x86)\DigitalPersona\Bin\DPAgent.exe</code> e só sobe sozinho
                  no próximo login: abra-o (ou saia e entre no Windows) e conecte de novo.
                </li>
                <li>
                  Sem o SDK: instale o <strong>HID Authentication Device Client</strong> (antigo Lite Client), gratuito:{' '}
                  <a className="font-semibold underline" href="https://digitalpersona.hidglobal.com/lite-client/" target="_blank" rel="noreferrer">
                    digitalpersona.hidglobal.com/lite-client
                  </a>.
                </li>
                <li>Ligue o leitor na USB.</li>
                <li>Se o navegador perguntar se o SISTEN pode acessar apps e serviços deste dispositivo, clique em <strong>Permitir</strong>.</li>
                <li>Clique em Conectar leitor de novo.</li>
              </ol>
            )}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        {/* Última leitura */}
        <section className={cartao}>
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-50">Última leitura</h2>
          {!ultima ? (
            <p className="text-xs text-slate-500">Nenhuma leitura ainda.</p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row">
              <img
                src={`data:image/png;base64,${ultima.pngBase64}`}
                alt="Última digital lida"
                className="h-48 w-auto self-start rounded-lg border border-slate-200 bg-white dark:border-slate-700"
              />
              <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold">{ultima.destino}</p>
                <p>
                  Qualidade NFIQ{' '}
                  <span className={`rounded-md px-1.5 py-0.5 font-bold ${NFIQ_COR[ultima.nfiq] ?? ''}`}>
                    {ultima.nfiq} · {NFIQ_TEXTO[ultima.nfiq] ?? '?'}
                  </span>
                </p>
                <p>{ultima.minucias} minúcias · {ultima.img.largura}×{ultima.img.altura} px</p>
                <p className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" /> Navegador: extração {ultima.msExtracao.toFixed(0)} ms · NFIQ {ultima.msNfiq.toFixed(0)} ms</p>
                <button type="button" className={botaoSecundario} onClick={() => void medirNoServidor()} disabled={diagCarregando}>
                  {diagCarregando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Server className="h-3.5 w-3.5" />}
                  Medir no servidor
                </button>
                {diag && (
                  <p className="flex items-center gap-1">
                    <Server className="h-3.5 w-3.5" /> Edge Function: extração {diag.msExtracao} ms · NFIQ {diag.msNfiq} ms ·
                    8 comparações {diag.msOitoComparacoes} ms · total {diag.msTotal} ms (limite 2.000 ms)
                  </p>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Participantes */}
        <section className={cartao}>
          <h2 className="mb-1 text-sm font-bold text-slate-900 dark:text-slate-50">Participantes</h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Use um código por dedo (ex.: P01-indD), nunca o nome. Anote fora do sistema quem é cada código.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor={idCodigo} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Código</label>
              <input
                id={idCodigo}
                value={codigoNovo}
                onChange={(e) => setCodigoNovo(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') adicionarParticipante(); }}
                placeholder="P01-indD"
                className="w-40 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button type="button" className={botaoPrimario} onClick={adicionarParticipante}>
              <UserPlus className="h-3.5 w-3.5" /> Adicionar e cadastrar
            </button>
          </div>

          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
            {textoModo}
            {modo.tipo !== 'livre' && (
              <button type="button" className="ml-2 underline" onClick={() => setModo({ tipo: 'livre' })}>parar</button>
            )}
          </p>

          {participantes.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {participantes.map((p) => {
                const completo = p.cadastro.length >= AMOSTRAS_CADASTRO;
                const ativo = modo.tipo !== 'livre' && modo.codigo === p.codigo;
                return (
                  <li key={p.codigo} className={`flex flex-wrap items-center gap-2 py-2 text-xs ${ativo ? 'font-bold' : ''}`}>
                    <span className="w-28 truncate text-slate-900 dark:text-slate-100">{p.codigo}</span>
                    <span className="text-slate-500">{p.cadastro.length}/{AMOSTRAS_CADASTRO} leituras</span>
                    <div className="ml-auto flex gap-1.5">
                      {!completo && (
                        <button type="button" className={botaoSecundario} onClick={() => setModo({ tipo: 'cadastrar', codigo: p.codigo })}>
                          Cadastrar
                        </button>
                      )}
                      <button
                        type="button"
                        className={botaoSecundario}
                        disabled={cadastrados.length === 0}
                        onClick={() => setModo({ tipo: 'verificar', codigo: p.codigo })}
                      >
                        <Fingerprint className="h-3.5 w-3.5" /> Verificar
                      </button>
                      <button type="button" className={botaoSecundario} aria-label={`Remover ${p.codigo}`} onClick={() => void removerParticipante(p.codigo)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <PainelFichaTeste participantes={participantes} tentativas={tentativas} limiar={limiar} leitorUid={leitores[0]?.uid ?? ''} />

      {/* Resultados */}
      <section className={cartao}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">Resultados</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cada verificação compara com o cadastro de todos: o próprio conta como genuína, os outros como impostoras.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor={idLimiar} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Limiar</label>
              <input
                id={idLimiar}
                type="number"
                min={10}
                max={150}
                value={limiar}
                onChange={(e) => setLimiar(Math.max(1, Number(e.target.value) || LIMIAR_PADRAO))}
                className="w-20 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button type="button" className={botaoSecundario} onClick={exportarCsv} disabled={!tentativas.length}>
              <Download className="h-3.5 w-3.5" /> Exportar CSV
            </button>
            <button type="button" className={botaoSecundario} onClick={() => void limparTudo()} disabled={!participantes.length && !tentativas.length}>
              <Trash2 className="h-3.5 w-3.5" /> Apagar teste
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Indicador titulo="Verificações" valor={String(resumo.tentativas)} />
          <Indicador
            titulo="Pessoa certa recusada"
            valor={`${resumo.taxaRecusaIndevida.toFixed(1)}%`}
            detalhe={`${resumo.recusasIndevidas} de ${resumo.genuinas} · menor escore ${resumo.menorEscoreGenuino ?? '—'}`}
            alerta={resumo.taxaRecusaIndevida > 3}
          />
          <Indicador
            titulo="Pessoa errada aceita"
            valor={`${resumo.taxaAceiteIndevido.toFixed(2)}%`}
            detalhe={`${resumo.aceitesIndevidos} de ${resumo.impostoras} · maior escore ${resumo.maiorEscoreImpostor}`}
            alerta={resumo.aceitesIndevidos > 0}
          />
          <Indicador titulo="Cadastros completos" valor={`${cadastrados.length}/${participantes.length}`} />
        </div>

        {tentativas.length > 0 && (
          <>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[480px] text-xs">
                <caption className="mb-1 text-left text-xs font-semibold text-slate-600 dark:text-slate-300">Taxas por limiar</caption>
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="py-1 pr-3 font-semibold">Limiar</th>
                    <th className="py-1 pr-3 font-semibold">Pessoa certa recusada</th>
                    <th className="py-1 font-semibold">Pessoa errada aceita</th>
                  </tr>
                </thead>
                <tbody>
                  {curva.map((c) => (
                    <tr key={c.limiar} className={`border-t border-slate-100 dark:border-slate-800 ${c.limiar === limiar ? 'font-bold' : ''}`}>
                      <td className="py-1 pr-3">{c.limiar}</td>
                      <td className="py-1 pr-3">{c.taxaRecusaIndevida.toFixed(1)}%</td>
                      <td className="py-1">{c.taxaAceiteIndevido.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-xs">
                <caption className="mb-1 text-left text-xs font-semibold text-slate-600 dark:text-slate-300">Últimas verificações</caption>
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="py-1 pr-3 font-semibold">Hora</th>
                    <th className="py-1 pr-3 font-semibold">Quem pôs o dedo</th>
                    <th className="py-1 pr-3 font-semibold">Escore próprio</th>
                    <th className="py-1 pr-3 font-semibold">Maior de outro</th>
                    <th className="py-1 pr-3 font-semibold">NFIQ</th>
                    <th className="py-1 font-semibold">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {tentativas.slice(0, 50).map((t) => {
                    const proprio = t.escores[t.declarado];
                    const outros = Object.entries(t.escores).filter(([c]) => c !== t.declarado);
                    const maiorOutro = outros.reduce<[string, number] | null>((m, e) => (!m || e[1] > m[1] ? e : m), null);
                    const recusa = proprio !== undefined && proprio < limiar;
                    const aceiteErrado = !!maiorOutro && maiorOutro[1] >= limiar;
                    return (
                      <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="py-1 pr-3">{t.hora.toLocaleTimeString('pt-BR')}</td>
                        <td className="py-1 pr-3">{t.declarado}</td>
                        <td className="py-1 pr-3">{proprio ?? 'sem cadastro'}</td>
                        <td className="py-1 pr-3">{maiorOutro ? `${maiorOutro[1]} (${maiorOutro[0]})` : '—'}</td>
                        <td className="py-1 pr-3">{t.nfiq}</td>
                        <td className="py-1">
                          {aceiteErrado ? (
                            <span className="inline-flex items-center gap-1 font-bold text-rose-700 dark:text-rose-400"><TriangleAlert className="h-3.5 w-3.5" /> Aceitou pessoa errada</span>
                          ) : recusa ? (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-400"><XCircle className="h-3.5 w-3.5" /> Recusou a pessoa certa</span>
                          ) : proprio !== undefined ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Correto</span>
                          ) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function EstadoPill({ estado }: { estado: EstadoLeitor }) {
  const mapa: Record<EstadoLeitor, [string, string]> = {
    desconectado: ['Desconectado', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'],
    conectando: ['Conectando…', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'],
    pronto: ['Pronto', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'],
    'sem-agente': ['Agente não encontrado', 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'],
    'sem-leitor': ['Sem leitor', 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'],
    erro: ['Erro', 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'],
  };
  const [texto, cor] = mapa[estado];
  return <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${cor}`}>{texto}</span>;
}

function Indicador({ titulo, valor, detalhe, alerta }: { titulo: string; valor: string; detalhe?: string; alerta?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? 'border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30' : 'border-slate-200 dark:border-slate-800'}`}>
      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{titulo}</p>
      <p className="text-lg font-bold text-slate-900 dark:text-slate-50">{valor}</p>
      {detalhe && <p className="text-[11px] text-slate-500 dark:text-slate-400">{detalhe}</p>}
    </div>
  );
}

// ── Ficha de EPI de teste assinada por digital + Selo SISTEN ────────────────

const ITENS_TESTE: Pick<SsmaFichaEpiItem, 'descricao' | 'ca' | 'quantidade'>[] = [
  { descricao: 'LUVA DE SEGURANÇA EM VAQUETA', ca: '12345', quantidade: 1 },
  { descricao: 'ÓCULOS DE PROTEÇÃO INCOLOR', ca: '23456', quantidade: 1 },
  { descricao: 'PROTETOR AURICULAR TIPO PLUG', ca: '34567', quantidade: 2 },
];

function fichaDeTeste(nome: string, registro: string, assinaturaPng: string): SsmaFichaEpi {
  const agora = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const iso = `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
  const codigo = `EPI-${p(agora.getDate())}${p(agora.getMonth() + 1)}${String(agora.getFullYear()).slice(2)}-TESTE`;
  const id = 'ficha-teste-biometria';
  return {
    id, codigo, pessoa_id: 'teste', registro, nome, cargo_rh: null, setor: 'TESTE',
    funcao_id: 'teste', funcao_nome: 'FUNÇÃO DE TESTE', data_admissao: null, data_demissao: null,
    // Como a ficha real assinada por digital: selo no lugar da imagem.
    data_entrega: iso, assinatura_tipo: 'biometria', assinatura_biometrica_id: `teste-${assinaturaPng.length}`,
    assinado_em: agora.toISOString(), assinatura_pendente: false, origem: 'DIGITAL',
    observacoes: 'FICHA DE TESTE — SEM VALIDADE', status: 'ATIVA', cancelamento_motivo: null,
    cancelado_por_nome: null, cancelado_em: null, criado_por: 'teste', criado_por_nome: null,
    created_at: agora.toISOString(),
    itens: ITENS_TESTE.map((it, i) => ({
      ...it, id: `item-teste-${i}`, ficha_id: id, ordem: i, epi_book_id: null, requisito_id: null,
      grupo_epi: 'TESTE', categoria: null, codigo_sap: null, tamanho: null, motivo: 1,
      fora_da_matriz: false, data_devolucao: null, devolucao_observacao: null,
      devolucao_registrada_por: null, devolucao_registrada_por_nome: null, devolucao_registrada_em: null,
    })) as SsmaFichaEpiItem[],
  };
}

function PainelFichaTeste({ participantes, tentativas, limiar, leitorUid }: {
  participantes: ParticipanteLab[];
  tentativas: TentativaLab[];
  limiar: number;
  leitorUid: string;
}) {
  const toast = useToast();
  const idNome = useId();
  const idRegistro = useId();
  const idPart = useId();
  const cadastrados = participantes.filter((p) => p.cadastro.length >= AMOSTRAS_CADASTRO);
  const [nome, setNome] = useState('ANDRÉ (TESTE)');
  const [registro, setRegistro] = useState('000000');
  const [codigo, setCodigo] = useState('');
  const [gerando, setGerando] = useState(false);
  const [resultado, setResultado] = useState<FichaTesteSelada | null>(null);

  const participante = cadastrados.find((p) => p.codigo === codigo) ?? cadastrados[0];
  // Assinatura = a verificação mais recente DESSA pessoa que passou no limiar.
  const assinatura = participante
    ? tentativas.find((t) => t.declarado === participante.codigo && (t.escores[participante.codigo] ?? 0) >= limiar && t.pngBase64)
    : undefined;

  const gerar = async () => {
    if (!participante || !assinatura) return;
    setGerando(true);
    setResultado(null);
    try {
      const ficha = fichaDeTeste(nome.trim() || 'ANDRÉ (TESTE)', registro.trim() || '000000', assinatura.pngBase64);
      const { gerarFichaEpiPdf } = await import('../../lib/pdfExport/exportSsmaFichaEpiPdf');
      const base = await gerarFichaEpiPdf({ fichas: [ficha], mostrarAssinatura: true });
      const [a, m, d] = ficha.data_entrega.split('-');
      const r = await gerarFichaTesteSelada({
        pdf: base.bytes,
        assinaturaPng: assinatura.pngBase64,
        cadastroPng: participante.cadastro.map((c) => c.pngBase64),
        limiar,
        ficha: { codigo: ficha.codigo, colaborador: ficha.nome, registro: ficha.registro, dataEntrega: `${d}/${m}/${a}` },
        estacao: 'Laboratório biométrico',
        leitorUid: leitorUid || '-',
      });
      setResultado(r);
      const url = URL.createObjectURL(new Blob([r.pdf], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = r.nomeArquivo;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('Ficha de teste assinada e selada — PDF baixado.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao gerar a ficha de teste.');
    } finally {
      setGerando(false);
    }
  };

  return (
    <section className={cartao}>
      <div className="mb-1 flex items-center gap-2">
        <FileSignature className="h-4 w-4 text-slate-500" />
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">Ficha de EPI de teste assinada por digital</h2>
      </div>
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
        Monta a FRM.SEG-0008 com a última verificação aprovada do participante como assinatura. O servidor confere a digital de novo,
        anexa a página de evidência e lacra o PDF com o Selo SISTEN de teste e carimbo do tempo. Nada é gravado.
      </p>
      {cadastrados.length === 0 ? (
        <p className="text-xs text-slate-500">Cadastre um participante (4 leituras) e faça uma verificação dele.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor={idPart} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Participante</label>
            <select id={idPart} value={participante?.codigo ?? ''} onChange={(e) => setCodigo(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              {cadastrados.map((p) => <option key={p.codigo} value={p.codigo}>{p.codigo}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={idNome} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Nome na ficha</label>
            <input id={idNome} value={nome} onChange={(e) => setNome(e.target.value)}
              className="w-48 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label htmlFor={idRegistro} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">Registro</label>
            <input id={idRegistro} value={registro} onChange={(e) => setRegistro(e.target.value)}
              className="w-28 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <button type="button" className={botaoPrimario} disabled={!assinatura || gerando} onClick={() => void gerar()}>
            {gerando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSignature className="h-3.5 w-3.5" />}
            Gerar ficha assinada (PDF)
          </button>
        </div>
      )}
      {participante && !assinatura && (
        <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
          Clique em Verificar no {participante.codigo} e ponha o dedo: a leitura que passar no limiar ({limiar}) vira a assinatura.
        </p>
      )}
      {participante && assinatura && !resultado && (
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
          Assinatura: leitura das {assinatura.hora.toLocaleTimeString('pt-BR')} (escore {assinatura.escores[participante.codigo]}).
        </p>
      )}
      {resultado && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <p className="mb-1 flex items-center gap-1 font-bold">
            <ShieldCheck className="h-4 w-4" /> {resultado.nomeArquivo}
          </p>
          <p>Digital conferida no servidor: escore {resultado.conferencia.escore} (limiar {resultado.conferencia.limiar}; amostras {resultado.conferencia.escoresPorAmostra.join(', ')}).</p>
          <p>
            Selo: {resultado.verificacao.integro ? 'íntegro' : 'FALHOU'} · {resultado.verificacao.titular}
            {' · '}carimbo do tempo {resultado.carimbo
              ? `${new Date(resultado.carimbo.horario).toLocaleString('pt-BR')} por ${resultado.carimbo.tsa.replace(/^https?:\/\//, '')}${resultado.verificacao.carimbo?.conferido ? ' (conferido)' : ''}`
              : `indisponível (${resultado.erroCarimbo ?? 'sem resposta'})`}
          </p>
          <p className="break-all">Impressão do certificado: <code className="text-[11px]">{resultado.verificacao.impressaoCertificado}</code></p>
          {resultado.seloEfemero && (
            <p className="text-[11px] font-semibold">Certificado de teste temporário: muda quando a função reinicia (falta configurar SELO_TESTE_*).</p>
          )}
          <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
            Servidor: conferência + evidência {resultado.ms.conferenciaEEvidencia} ms · selo {resultado.ms.selo} ms (inclui a espera da carimbadora).
          </p>
        </div>
      )}
    </section>
  );
}
