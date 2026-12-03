import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// Pré-bundle das dependências (node_modules/.vite) fora do OneDrive no Windows:
// o projeto mora numa pasta sincronizada, e a sincronização apagava/travava
// os chunks que o Vite reescreve a cada otimização — o _metadata.json ficava
// apontando para `chunk-*.js` inexistente e a página dava 404 no import
// (18/11/2026, Recebimento do almoxarifado). Fora do Windows (Vercel/CI) fica
// o padrão.
const cacheDir = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'sisten-vite') : undefined;

// ---------------------------------------------------------------------------
// Divisão dos arquivos do build — 27/11/2026, a Vercel suspendeu o projeto
// por uso. Tudo o que a abertura do app carrega ia num só `index-<hash>.js`,
// e 405 dos 427 arquivos importavam dele: qualquer mudança nele (metade dos
// commits) trocava o hash de quase todos — 409 arquivos, 12,9 MB que cada
// aparelho baixava de novo a cada deploy (o conteúdo era o mesmo, só mudava
// a linha `import … from "./index-<hash>.js"`).
//
// Agora cada módulo nosso da abertura vira um arquivo (`m-…`), como no modo
// dev — mesma ordem de avaliação dos módulos ES, sem risco novo de ciclo — e
// as bibliotecas ficam em blocos estáveis (`vendor-…`). Uma mudança só troca
// o arquivo dela e os que dependem dele. Módulos só das telas lazy seguem a
// divisão padrão do Rollup.
// ---------------------------------------------------------------------------

// Ícone (`m-icone-`) fica de fora: o pacote todo cai no grafo da abertura, mas
// o ícone só de tela lazy não carrega na abertura.
const PREFIXO_ABERTURA = /(^|\/)(m-(?!icone-)|vendor-)[^/]*$/;
function ehArquivoDaAbertura(arquivo: string): boolean {
  return PREFIXO_ABERTURA.test(arquivo);
}

type InfoModulo = { isEntry: boolean; importedIds: readonly string[] } | null;
interface MetaChunks { getModuleInfo: (id: string) => InfoModulo; getModuleIds: () => IterableIterator<string> }

/** Módulos que a entrada importa estaticamente (direto ou não) — os que carregam na abertura. */
let abertura: Set<string> | null = null;
function modulosDaAbertura(meta: MetaChunks): Set<string> {
  if (abertura) return abertura;
  const vistos = new Set<string>();
  const fila = [...meta.getModuleIds()].filter((id) => meta.getModuleInfo(id)?.isEntry);
  while (fila.length) {
    const id = fila.pop()!;
    if (vistos.has(id)) continue;
    vistos.add(id);
    for (const dep of meta.getModuleInfo(id)?.importedIds ?? []) fila.push(dep);
  }
  return (abertura = vistos);
}

function separarModulosDaAbertura(id: string, meta: MetaChunks): string | undefined {
  if (/\.css($|\?)/.test(id) || id.includes('modulepreload-polyfill')) return undefined;
  if (!modulosDaAbertura(meta).has(id)) return undefined;
  const nm = id.split('node_modules/').pop()!;
  if (id.includes('node_modules/')) {
    if (/^(react|react-dom|scheduler)\//.test(nm)) return 'vendor-react';
    if (/^(@supabase\/|iceberg-js\/|tslib\/)/.test(nm)) return 'vendor-supabase';
    // Ícone usado na abertura: um arquivo cada, como os das telas lazy (senão
    // um ícone novo no cabeçalho trocaria o bloco que todo ícone importa).
    const icone = nm.match(/^lucide-react\/dist\/esm\/icons\/([\w-]+)\.js$/);
    if (icone) return `m-icone-${icone[1]}`;
    if (nm.startsWith('lucide-react/')) return 'vendor-lucide';
    return 'vendor';
  }
  if (id.startsWith('\0') || id.includes('vite/preload-helper')) return 'vendor';
  if (id.endsWith('/src/main.tsx')) return undefined;
  const rel = id.replace(/\\/g, '/').replace(/^.*?\/src\//, '');
  return `m-${rel.replace(/\.[jt]sx?$/, '').replace(/[^\w]+/g, '-')}`;
}

/**
 * O pacote de ícones entra inteiro no grafo da abertura (importado pelo
 * índice do lucide), e cada ícone ganha seu arquivo — os não usados saem
 * vazios. Descarta arquivo vazio que nenhum outro cita.
 */
const descartarArquivosVazios = {
  name: 'sisten-descartar-arquivos-vazios',
  generateBundle(_: unknown, bundle: Record<string, { type: string; code?: string }>) {
    const vazios = Object.entries(bundle)
      .filter(([, c]) => c.type === 'chunk' && !(c.code ?? '').replace(/\/\/# sourceMappingURL=.*$/m, '').trim())
      .map(([nome]) => nome);
    if (!vazios.length) return;
    const textos = Object.values(bundle).map((c) => (c.type === 'chunk' ? c.code ?? '' : ''));
    for (const nome of vazios) {
      const base = nome.split('/').pop()!;
      if (!textos.some((t) => t.includes(base))) delete bundle[nome];
    }
  },
};

export default defineConfig(() => {
  return {
    cacheDir,
    plugins: [
      react(),
      tailwindcss(),
      descartarArquivosVazios,
      // Service worker do módulo Produção (chão de fábrica, rede intermitente):
      // faz precache do app shell para o SISTEN ABRIR mesmo sem sinal — o
      // outbox (src/lib/outbox.ts) já cobre a GRAVAÇÃO offline, mas sem SW o
      // app nem carrega se a aba for fechada sem rede.
      //
      // `manifest: false` — o SISTEN já publica seu próprio
      // public/manifest.webmanifest, referenciado no <head> do index.html;
      // deixar o plugin gerar o dele duplicaria a tag `<link rel="manifest">`.
      //
      // Navegação (o HTML) usa NetworkFirst, não o precache do shell: depois
      // de um deploy, o `ErrorBoundary` (CHUNK_RELOAD_GUARD_KEY) recarrega a
      // página UMA vez ao pegar um chunk antigo — se o reload caísse num
      // `index.html` cacheado (stale), o guard já gasto viraria tela de erro
      // em vez de resolver sozinho. NetworkFirst tenta a rede primeiro (pega
      // o HTML novo, que aponta pros chunks novos) e só cai no cache — a
      // aplicação usada offline — quando a rede falha de verdade. Só os
      // assets com hash (JS/CSS/imagens) vão de precache: nome novo a cada
      // build, sem risco de servir versão velha.
      VitePWA({
        registerType: 'autoUpdate',
        manifest: false,
        injectRegister: 'auto',
        workbox: {
          cleanupOutdatedCaches: true,
          // O plugin liga por padrão um fallback de navegação para o
          // `index.html` precacheado. Aqui o HTML NÃO entra no precache (ver
          // `globPatterns` e o NetworkFirst de navegação abaixo), então o
          // `createHandlerBoundToURL('index.html')` gerado lança
          // `non-precached-url` ao iniciar o service worker — e, como esse
          // registro vem ANTES das rotas de runtime, as rotas de navegação e
          // do Qualidade offline nem chegam a ser registradas.
          navigateFallback: null,
          // Só o essencial do app shell — código, estilo, ícones vetoriais e
          // fontes. Fotos/logos em PNG (ex.: logo-ten.png, ~2 MB) ficam de
          // fora do precache: carregam sob demanda pelo cache HTTP normal do
          // navegador, sem inflar a instalação do service worker.
          globPatterns: ['**/*.{js,css,svg,woff2,ico}'],
          // Fora do precache, ~3 MB dos 12,7 MB que todo aparelho baixava na
          // instalação (e de novo a cada deploy, porque o nome muda): a cena 3D
          // do Gemba, o AdminPanel, o pdf.js (visualizador; só a Análise de
          // Cotações o importa direto) e o `xlsx.min` (5 telas de análise).
          // Conferido no build que NENHUM formulário importa esses chunks de
          // forma estática — formulário tem de abrir sem rede (CLAUDE.md §3).
          // NÃO inclua aqui o chunk `xlsx-*` (sem .min): ele é compartilhado e
          // carrega junto com Nova Solicitação, Inventário, Busca Global etc.
          // Os excluídos entram no cache na primeira vez que a tela é aberta
          // (regra `sisten-assets-sob-demanda` abaixo).
          globIgnores: [
            '**/GembaCena-*.js',
            '**/AdminPanel-*.js',
            '**/pdf-*.js',
            '**/xlsx.min-*.js',
            // Biometria: só os PCs com leitor de digital usam. O motor NBIS
            // (WASM embutido, ~170 KB), a tela do laboratório e os scripts do
            // fabricante do leitor (public/vendor/digitalpersona).
            '**/motor-*.js',
            '**/SsmaBiometriaLab-*.js',
            'vendor/digitalpersona/**',
          ],
          // O padrão (2 MiB) derruba o build inteiro quando o chunk principal
          // passa dele — e a Vercel segue servindo o deploy anterior sem avisar
          // ninguém (aconteceu em 27/10/2026 com o index em 2,13 MB). O
          // principal precisa estar no precache para o app abrir sem rede.
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          runtimeCaching: [
            // Chunks fora do precache (`globIgnores` acima) e o worker do
            // pdf.js (.mjs): baixam na primeira abertura da tela e ficam no
            // aparelho. O nome tem hash, então CacheFirst nunca serve versão
            // velha; o limite descarta os de deploys antigos.
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/assets/') && /\.(js|mjs|css)$/.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'sisten-assets-sob-demanda',
                expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'sisten-shell',
                networkTimeoutSeconds: 4,
                expiration: { maxEntries: 5 },
                // 27/11/2026: a Vercel desativou o projeto (402
                // DEPLOYMENT_DISABLED) e o NetworkFirst entregou a página de
                // erro dela — só cai no cache quando a rede FALHA, e uma
                // resposta de erro não é falha. Erro da plataforma (cabeçalho
                // x-vercel-error) ou do servidor (5xx) vira falha aqui, e o
                // app abre pela cópia do aparelho; os dados vêm do Supabase.
                // Sem cópia guardada, o navegador mostra a falha de rede.
                // A função vai serializada para o sw.js: nada de fora dela.
                plugins: [{
                  fetchDidSucceed: async ({ response }) => {
                    if (response.status >= 500 || response.headers.has('x-vercel-error')) {
                      throw new Error(`Hospedagem respondeu ${response.status}`);
                    }
                    return response;
                  },
                }],
              },
            },
            // Checklist de Internos Mecânicos preenchido sem sinal (Qualidade
            // offline, ver lib/qualidadeOffline.ts): o catálogo de modelos e
            // as ilustrações dos itens ficam fora do precache (PNG, ~1,6 MB,
            // só interessa a quem usa o checklist) e entram aqui na primeira
            // visita — `prepararIlustracoesOffline` baixa todas de uma vez.
            {
              urlPattern: ({ url }) => url.pathname === '/qualidade-internos-mecanicos/modelos.json',
              handler: 'NetworkFirst',
              options: { cacheName: 'sisten-qualidade-catalogo', networkTimeoutSeconds: 4, expiration: { maxEntries: 2 } },
            },
            // CacheFirst (era StaleWhileRevalidate, que ia à Vercel a cada
            // ilustração exibida — dezenas por checklist aberto). As imagens
            // não mudam desde 09/2026; se uma mudar, troque o nome do arquivo.
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/qualidade-internos-mecanicos/') || url.pathname.startsWith('/qualidade/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'sisten-qualidade-ilustracoes',
                expiration: { maxEntries: 1000, maxAgeSeconds: 60 * 60 * 24 * 90 },
              },
            },
          ],
        },
      }),
    ],
    build: {
      rollupOptions: { output: { manualChunks: separarModulosDaAbertura } },
      modulePreload: {
        // Os módulos da abertura já estão carregados quando uma tela lazy é
        // aberta: listá-los no preload de cada tela só inflaria o App e o
        // faria mudar de nome junto com eles.
        // No index.html a lista fica inteira (sem ela a abertura vira cascata).
        resolveDependencies: (_arquivo, deps, { hostType }) =>
          hostType === 'js' ? deps.filter((d) => !ehArquivoDaAbertura(d)) : deps,
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', '@dnd-kit/core', '@dnd-kit/utilities', '@dnd-kit/accessibility'],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: ['**/.agents/**', '**/.claude/**', '**/graphify-out/**'],
      },
    },
  };
});
