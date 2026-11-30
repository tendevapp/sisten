/**
 * Leitor de digital HID DigitalPersona (U.are.U 4500/5100/5160…) no navegador.
 *
 * Os scripts do fabricante (public/vendor/digitalpersona) falam com o agente
 * local — *HID Authentication Device Client*, antigo *Lite Client* — em
 * https://127.0.0.1:52181. Sem o agente, a conexão nunca abre: toda espera
 * aqui tem prazo (CLAUDE.md §3).
 *
 * O navegador só CAPTURA. Quem decide se a digital é da pessoa é o servidor
 * (Edge Function `biometria`).
 */

const SCRIPTS = [
  '/vendor/digitalpersona/websdk-1.1.0.client.ui.min.js',
  '/vendor/digitalpersona/fingerprint-1.0.0.sdk.min.js',
];

/** SampleFormat.PngImage da API do fabricante. */
const FORMATO_PNG = 5;

/** Códigos de QualityReported (Fingerprint.QualityCode) em português. */
export const QUALIDADE_LEITOR: Record<number, string> = {
  0: 'Boa',
  1: 'Sem imagem',
  2: 'Clara demais',
  3: 'Escura demais',
  4: 'Com ruído',
  5: 'Pouco contraste',
  6: 'Poucos detalhes',
  7: 'Fora do centro',
  8: 'Não é um dedo',
  9: 'Alta demais',
  10: 'Baixa demais',
  11: 'Muito à esquerda',
  12: 'Muito à direita',
  13: 'Estranha',
  14: 'Rápida demais',
  15: 'Torta',
  16: 'Curta demais',
  17: 'Lenta demais',
  18: 'Movimento invertido',
  19: 'Pressão demais',
  20: 'Pressão de menos',
  21: 'Dedo molhado',
  22: 'Dedo falso',
  23: 'Pequena demais',
  24: 'Girada demais',
};

export const TECNOLOGIA_LEITOR: Record<number, string> = {
  0: 'desconhecida', 1: 'óptico', 2: 'capacitivo', 3: 'térmico', 4: 'pressão',
};

export interface InfoLeitor {
  uid: string;
  tecnologia: string;
  /** Persistente = o mesmo id em toda conexão (bom para registrar a estação). */
  uidPersistente: boolean;
}

export interface CapturaDigital {
  uid: string;
  /** PNG como veio do leitor — é a prova guardada. */
  pngBase64: string;
  capturadaEm: Date;
}

export interface EventosLeitor {
  onCaptura?: (c: CapturaDigital) => void;
  onQualidade?: (codigo: number, texto: string) => void;
  onConectado?: (uid: string) => void;
  onDesconectado?: (uid: string) => void;
  onErro?: (mensagem: string) => void;
  /** O agente local caiu ou não está instalado. */
  onSemAgente?: () => void;
}

// ── Tipos mínimos dos globais do fabricante ─────────────────────────────────

interface FingerprintWebApi {
  enumerateDevices(): Promise<string[]>;
  getDeviceInfo(uid: string): Promise<{ DeviceID: string; eUidType: number; eDeviceTech: number }>;
  startAcquisition(formato: number, uid?: string): Promise<void>;
  stopAcquisition(uid?: string): Promise<void>;
  onSamplesAcquired?: (e: { deviceUid: string; sampleFormat: number; samples: string }) => void;
  onQualityReported?: (e: { deviceUid: string; quality: number }) => void;
  onDeviceConnected?: (e: { deviceUid: string }) => void;
  onDeviceDisconnected?: (e: { deviceUid: string }) => void;
  onErrorOccurred?: (e: { deviceUid: string; error: number }) => void;
  onCommunicationFailed?: () => void;
}

interface GlobaisFabricante {
  Fingerprint?: {
    WebApi: new () => FingerprintWebApi;
    b64UrlTo64(s: string): string;
  };
}

// ── Carga dos scripts (uma vez por aba) ─────────────────────────────────────

let carregando: Promise<void> | null = null;

function carregarScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existente = document.querySelector<HTMLScriptElement>(`script[data-sisten-leitor="${src}"]`);
    if (existente?.dataset.carregado === '1') { resolve(); return; }
    const s = existente ?? document.createElement('script');
    const prazo = window.setTimeout(() => reject(new Error(`Tempo esgotado ao carregar ${src}`)), 15000);
    s.addEventListener('load', () => { window.clearTimeout(prazo); s.dataset.carregado = '1'; resolve(); }, { once: true });
    s.addEventListener('error', () => { window.clearTimeout(prazo); reject(new Error(`Falha ao carregar ${src}`)); }, { once: true });
    if (!existente) {
      s.src = src;
      s.async = false;
      s.dataset.sistenLeitor = src;
      document.head.appendChild(s);
    }
  });
}

export function carregarSdkLeitor(): Promise<void> {
  if (!carregando) {
    carregando = (async () => {
      for (const src of SCRIPTS) await carregarScript(src);
      if (!(window as unknown as GlobaisFabricante).Fingerprint?.WebApi) {
        throw new Error('Scripts do leitor carregados, mas a API Fingerprint não apareceu.');
      }
    })();
    carregando.catch(() => { carregando = null; });
  }
  return carregando;
}

function comPrazo<T>(p: Promise<T>, ms: number, mensagem: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(mensagem)), ms);
    p.then((v) => { window.clearTimeout(t); resolve(v); }, (e) => { window.clearTimeout(t); reject(e); });
  });
}

/** Extrai o PNG (base64 padrão) de uma amostra, nos dois formatos que a API já usou. */
function pngDaAmostra(amostra: unknown, b64UrlTo64: (s: string) => string): string | null {
  if (typeof amostra === 'string') return b64UrlTo64(amostra);
  if (amostra && typeof amostra === 'object' && typeof (amostra as { Data?: unknown }).Data === 'string') {
    return b64UrlTo64((amostra as { Data: string }).Data);
  }
  return null;
}

// ── Sessão com o leitor ─────────────────────────────────────────────────────

export interface SessaoLeitor {
  listar(): Promise<InfoLeitor[]>;
  iniciar(uid?: string): Promise<void>;
  parar(uid?: string): Promise<void>;
  encerrar(): void;
}

/**
 * Abre a conexão com o agente local. Rejeita (com mensagem para a tela) se os
 * scripts não carregarem ou o agente não responder em `prazoMs`.
 */
export async function abrirLeitor(eventos: EventosLeitor, prazoMs = 8000): Promise<SessaoLeitor> {
  await carregarSdkLeitor();
  const g = window as unknown as GlobaisFabricante;
  const fp = g.Fingerprint!;
  const api = new fp.WebApi();
  let ativo = true;

  api.onSamplesAcquired = (e) => {
    if (!ativo) return;
    let amostras: unknown[];
    try {
      const v = JSON.parse(e.samples) as unknown;
      amostras = Array.isArray(v) ? v : [v];
    } catch {
      eventos.onErro?.('O leitor devolveu uma amostra ilegível.');
      return;
    }
    const png = amostras.map((a) => pngDaAmostra(a, fp.b64UrlTo64)).find(Boolean);
    if (!png) { eventos.onErro?.('O leitor não devolveu imagem PNG.'); return; }
    eventos.onCaptura?.({ uid: e.deviceUid, pngBase64: png, capturadaEm: new Date() });
  };
  api.onQualityReported = (e) => ativo && eventos.onQualidade?.(e.quality, QUALIDADE_LEITOR[e.quality] ?? `Código ${e.quality}`);
  api.onDeviceConnected = (e) => ativo && eventos.onConectado?.(e.deviceUid);
  api.onDeviceDisconnected = (e) => ativo && eventos.onDesconectado?.(e.deviceUid);
  api.onErrorOccurred = (e) => ativo && eventos.onErro?.(`Erro do leitor (código ${e.error}).`);
  api.onCommunicationFailed = () => ativo && eventos.onSemAgente?.();

  const sessao: SessaoLeitor = {
    async listar() {
      const uids = await comPrazo(api.enumerateDevices(), prazoMs,
        'O agente do leitor não respondeu. Confira se o HID Authentication Device Client está instalado e se o navegador permitiu o acesso a este computador.');
      return Promise.all(uids.map(async (uid) => {
        const info = await comPrazo(api.getDeviceInfo(uid), prazoMs, 'O leitor não respondeu.');
        return {
          uid,
          tecnologia: TECNOLOGIA_LEITOR[info.eDeviceTech] ?? 'desconhecida',
          uidPersistente: info.eUidType === 0,
        };
      }));
    },
    iniciar: (uid) => comPrazo(api.startAcquisition(FORMATO_PNG, uid), prazoMs, 'O leitor não iniciou a captura.'),
    parar: (uid) => comPrazo(api.stopAcquisition(uid), prazoMs, 'O leitor não parou a captura.').catch(() => undefined),
    encerrar() {
      ativo = false;
      api.stopAcquisition().catch(() => undefined);
    },
  };

  // Testa a conexão já na abertura: sem agente, falha aqui com a mensagem certa.
  await sessao.listar();
  return sessao;
}
