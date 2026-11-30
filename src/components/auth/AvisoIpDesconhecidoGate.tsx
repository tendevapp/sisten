/**
 * Aviso exibido como primeira tela quando o usuario faz login a partir de um IP
 * fora da whitelist corporativa (classificacao = 'desconhecido').
 *
 * Permite ao usuario informar que esta na TEN e solicitar o cadastro da rede
 * ao administrador, ou apenas fechar/continuar para acessar o sistema normalmente.
 */

import { useEffect, useState } from 'react';
import { Building2, Globe, Loader2, ShieldAlert } from 'lucide-react';
import type { Profile } from '../../types';
import { usuarioSessaoPermanente } from '../../lib/sessaoDiaria';
import {
  obterUltimoResultadoRegistroIp,
  onResultadoRegistroIp,
  solicitarCadastroRedeIp,
  type ResultadoRegistroIp,
} from '../../lib/monitoramentoIpApi';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../ui/Modal';
import { useToast } from '../ui/Toast';

const PREFIXO_SESSAO = 'sisten_aviso_ip_desconhecido_visto:';

function chaveAvisoSessao(userId: string, ip: string): string {
  return `${PREFIXO_SESSAO}${userId}:${ip}`;
}

function avisoJaVistoNaSessao(userId: string, ip: string): boolean {
  try {
    return sessionStorage.getItem(chaveAvisoSessao(userId, ip)) === '1';
  } catch {
    return false;
  }
}

function marcarAvisoVistoNaSessao(userId: string, ip: string): void {
  try {
    sessionStorage.setItem(chaveAvisoSessao(userId, ip), '1');
  } catch {
    // Ignora ambientes sem sessionStorage.
  }
}

export function limparAvisoIpDesconhecidoSessao(): void {
  try {
    const remover: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const chave = sessionStorage.key(i);
      if (chave && chave.startsWith(PREFIXO_SESSAO)) {
        remover.push(chave);
      }
    }
    remover.forEach(c => sessionStorage.removeItem(c));
  } catch {
    // Ignora ambientes sem sessionStorage.
  }
}

interface AvisoIpDesconhecidoGateProps {
  user: Profile;
}

interface EstadoAviso {
  ip: string;
  pais: string | null;
  solicitacaoPendente: boolean;
}

export default function AvisoIpDesconhecidoGate({ user }: AvisoIpDesconhecidoGateProps) {
  const toast = useToast();
  const [aviso, setAviso] = useState<EstadoAviso | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (usuarioSessaoPermanente(user)) return;

    const avaliar = (res: ResultadoRegistroIp | null) => {
      if (!res?.ok || !res.ip || res.classificacao !== 'desconhecido') return;
      if (avisoJaVistoNaSessao(user.id, res.ip)) return;
      setAviso({
        ip: res.ip,
        pais: res.pais ?? null,
        solicitacaoPendente: Boolean(res.solicitacao_pendente),
      });
    };

    avaliar(obterUltimoResultadoRegistroIp());
    return onResultadoRegistroIp(avaliar);
  }, [user]);

  if (!aviso) return null;

  const fechar = () => {
    if (enviando) return;
    marcarAvisoVistoNaSessao(user.id, aviso.ip);
    setAviso(null);
  };

  const handleSolicitarCadastro = async () => {
    setEnviando(true);
    try {
      const res = await solicitarCadastroRedeIp();
      if (res.ja_confiavel) {
        toast.success(`Rede ${aviso.ip} já está cadastrada como confiável.`);
      } else if (res.ja_pendente) {
        toast.success(`Já existe uma solicitação pendente para cadastrar a rede ${aviso.ip}.`);
      } else {
        toast.success(`Solicitação de cadastro da rede ${aviso.ip} enviada ao administrador.`);
      }
      marcarAvisoVistoNaSessao(user.id, aviso.ip);
      setAviso(null);
    } catch (err) {
      toast.error((err as Error).message || 'Não foi possível enviar a solicitação.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      onClose={fechar}
      maxWidth="max-w-md"
      layout="dialog"
      zIndexClassName="z-[110]"
      ariaLabel="Login em rede desconhecida"
    >
      <ModalHeader onClose={fechar}>
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Login em rede desconhecida
            </h3>
            <p className="text-xs text-slate-500">
              Acesso fora das redes corporativas cadastradas
            </p>
          </div>
        </div>
      </ModalHeader>

      <ModalBody className="space-y-4">
        <p className="text-sm text-slate-700 leading-relaxed">
          Você está fazendo login a partir de uma <strong>rede desconhecida</strong>. Se você estiver na <strong>TEN</strong>, solicite o cadastro desta rede ao administrador.
        </p>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Globe className="h-4 w-4 text-slate-400" />
            IP detectado
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-slate-900">
            {aviso.ip}
            {aviso.pais && (
              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-sans text-[10px] font-bold text-slate-600">
                {aviso.pais}
              </span>
            )}
          </span>
        </div>

        {aviso.solicitacaoPendente && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Já existe uma solicitação pendente para cadastrar esta rede. Você pode fechar esta janela e continuar normalmente.
          </p>
        )}

        <p className="text-xs text-slate-500">
          Caso esteja em uma rede externa (casa, celular ou viagem), basta fechar esta janela para acessar o sistema normalmente.
        </p>
      </ModalBody>

      <ModalFooter className="flex-col-reverse sm:flex-row sm:justify-between">
        <button
          type="button"
          onClick={fechar}
          disabled={enviando}
          className="w-full sm:w-auto rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          Fechar e acessar
        </button>
        <button
          type="button"
          onClick={handleSolicitarCadastro}
          disabled={enviando}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
        >
          {enviando ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Building2 className="h-4 w-4" />
          )}
          Estou na TEN, solicitar cadastro da rede
        </button>
      </ModalFooter>
    </Modal>
  );
}
