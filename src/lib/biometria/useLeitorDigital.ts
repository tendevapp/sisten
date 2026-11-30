/**
 * Hook do leitor de digital: conecta ao montar, entrega cada leitura (PNG) e
 * desliga ao desmontar. Usado no cadastro de digitais e na assinatura.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { abrirLeitor, type CapturaDigital, type SessaoLeitor } from './leitorDigital';

export type EstadoLeitorDigital = 'conectando' | 'pronto' | 'sem-agente' | 'sem-leitor' | 'erro';

export interface LeitorDigital {
  estado: EstadoLeitorDigital;
  mensagem: string;
  /** Último aviso do leitor ("Boa", "Dedo molhado"…). */
  qualidade: string;
  leitorUid: string;
  reconectar: () => void;
}

export const MENSAGEM_SEM_AGENTE =
  'O leitor não respondeu. Confira se o leitor está na USB e se o agente DigitalPersona está aberto ' +
  '(C:\\Program Files (x86)\\DigitalPersona\\Bin\\DPAgent.exe, ou o HID Authentication Device Client).';

export function useLeitorDigital(onCaptura: (c: CapturaDigital) => void, ativo = true): LeitorDigital {
  const [estado, setEstado] = useState<EstadoLeitorDigital>('conectando');
  const [mensagem, setMensagem] = useState('');
  const [qualidade, setQualidade] = useState('');
  const [leitorUid, setLeitorUid] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const sessaoRef = useRef<SessaoLeitor | null>(null);
  const capturaRef = useRef(onCaptura);
  useEffect(() => { capturaRef.current = onCaptura; }, [onCaptura]);

  useEffect(() => {
    if (!ativo) return;
    let cancelado = false;
    setEstado('conectando');
    setMensagem('');
    (async () => {
      try {
        const sessao = await abrirLeitor({
          onCaptura: (c) => capturaRef.current(c),
          onQualidade: (_c, texto) => setQualidade(texto),
          // Religar o leitor na USB pede "Reconectar" (reconectar sozinho no
          // evento de conexão poderia entrar em ciclo se ele vier na abertura).
          onDesconectado: () => { setEstado('sem-leitor'); setMensagem('O leitor foi desconectado. Ligue de novo e clique em Reconectar.'); },
          onErro: (m) => setMensagem(m),
          onSemAgente: () => { setEstado('sem-agente'); setMensagem(MENSAGEM_SEM_AGENTE); },
        });
        if (cancelado) { sessao.encerrar(); return; }
        sessaoRef.current = sessao;
        const leitores = await sessao.listar();
        if (cancelado) return;
        if (!leitores.length) { setEstado('sem-leitor'); setMensagem('Nenhum leitor conectado. Ligue o leitor na USB.'); return; }
        setLeitorUid(leitores[0].uid);
        await sessao.iniciar(leitores[0].uid);
        if (!cancelado) setEstado('pronto');
      } catch (e) {
        if (cancelado) return;
        const m = e instanceof Error ? e.message : String(e);
        const semAgente = /agente|responder|Tempo esgotado|Communication failure/i.test(m);
        setEstado(semAgente ? 'sem-agente' : 'erro');
        setMensagem(semAgente ? MENSAGEM_SEM_AGENTE : m);
      }
    })();
    return () => {
      cancelado = true;
      sessaoRef.current?.encerrar();
      sessaoRef.current = null;
    };
  }, [ativo, tentativa]);

  const reconectar = useCallback(() => setTentativa((n) => n + 1), []);
  return { estado, mensagem, qualidade, leitorUid, reconectar };
}
