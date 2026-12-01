/**
 * Edge Function "biometria" — assinatura por digital (plano em
 * docs/superpowers/specs/2026-11-30-assinatura-biometrica-epi-design.md).
 *
 * O motor é o NBIS do NIST compilado em WebAssembly (_shared/nbis): extração
 * de minúcias, comparação e qualidade rodam AQUI. O navegador só captura e
 * manda o PNG; toda decisão é desta função.
 *
 * Ações e quem pode (admin sempre; os demais pela flag em
 * core_perfis.page_access, dada na Gestão de Acessos):
 *   diagnostico            ssma_biometria   mede o motor neste runtime (não grava)
 *   ficha_teste            ssma_biometria   ficha de TESTE do Laboratório (não grava)
 *   cadastrar_dedo         bio_cadastrar    grava 3–4 amostras de um dedo
 *   assinar_ficha_epi      bio_assinar      confere a digital, gera o comprovante
 *                                           no servidor, sela e fecha as fichas
 *   comprovante_ficha_epi  quem vê a ficha  devolve o comprovante selado (PDF)
 *
 * Nada de imagem ou template vai para log.
 *
 * Selo: SELO_CHAVE / SELO_CERTIFICADO (ferramentas/selo/gerar-identidade.ts).
 * Sem eles, identidade temporária da instância e a assinatura fica marcada
 * `selo_provisorio` — o comprovante continua íntegro, mas com certificado
 * que não é o publicado.
 *
 * Deploy: npx supabase functions deploy biometria
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { bytesParaMinucias, carregarMotorNbis, minuciasParaBytes, type ImagemCinza, type Minucias } from '../_shared/nbis/motor.ts';
import {
  anexarEvidencia, base64ParaBytes, conferirComTemplates, conferirDigital, pngParaCinza, sha256Hex, type TemplateCadastro,
} from '../_shared/biometria/evidencia.ts';
import { hashFicha, paginaFichaComprovante, type FichaParaComprovante } from '../_shared/biometria/comprovanteFichaEpi.ts';
import { gerarIdentidadeSelo, impressaoCertificado, selarPdf, verificarPdf, type IdentidadeSelo } from '../_shared/selo/selo.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Limiar do bozorth3 (melhor das amostras). Calibrar com o piloto. */
const LIMIAR = 40;
/** No cadastro só entra leitura com NFIQ até 3 (1 ótima … 5 inútil). */
const NFIQ_MAX_CADASTRO = 3;
const MAX_PIXELS = 1_000_000;
const MAX_PDF = 4 * 1024 * 1024;
const MAX_PNG = 1024 * 1024;
const BUCKET = 'biometria';

const texto = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max);

function paraBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function lerImagem(v: unknown): ImagemCinza | string {
  const o = v as { largura?: unknown; altura?: unknown; ppi?: unknown; pixels?: unknown } | null;
  const w = Number(o?.largura), h = Number(o?.altura), ppi = Number(o?.ppi ?? 500);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 100 || h < 100) return 'Dimensões da imagem inválidas.';
  if (w * h > MAX_PIXELS) return 'Imagem grande demais.';
  if (!Number.isFinite(ppi) || ppi < 250 || ppi > 1000) return 'Resolução (ppi) inválida.';
  if (typeof o?.pixels !== 'string') return 'Pixels não enviados.';
  let bin: string;
  try { bin = atob(o.pixels); } catch { return 'Pixels em base64 inválido.'; }
  if (bin.length !== w * h) return 'Quantidade de pixels não bate com largura × altura.';
  const pixels = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) pixels[i] = bin.charCodeAt(i);
  return { largura: w, altura: h, ppi, pixels };
}

function pngValido(b64: unknown): Uint8Array | null {
  try {
    const b = base64ParaBytes(String(b64 ?? ''));
    // Assinatura PNG: 89 50 4E 47
    if (b.length < 100 || b.length > MAX_PNG || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
    return b;
  } catch {
    return null;
  }
}

// ── Identidade do selo ──────────────────────────────────────────────────────

let temporaria: Promise<IdentidadeSelo> | null = null;
async function identidadeSelo(prefixo: 'SELO' | 'SELO_TESTE'): Promise<{ identidade: IdentidadeSelo; provisoria: boolean }> {
  const chave = Deno.env.get(`${prefixo}_CHAVE`);
  const cert = Deno.env.get(`${prefixo}_CERTIFICADO`);
  if (chave && cert) return { identidade: { chavePkcs8: base64ParaBytes(chave), certificadoDer: base64ParaBytes(cert) }, provisoria: false };
  // Laboratório sem identidade própria de teste: usa a definitiva (o PDF de
  // teste já diz "DOCUMENTO DE TESTE — SEM VALIDADE").
  if (prefixo === 'SELO_TESTE') return identidadeSelo('SELO');
  temporaria ??= gerarIdentidadeSelo({ nome: 'SISTEN — SELO PROVISÓRIO (certificado não publicado)', organizacao: 'TEN', unidade: 'SISTEN', validadeAnos: 1 });
  return { identidade: await temporaria, provisoria: true };
}

// ── Contexto da chamada ─────────────────────────────────────────────────────

interface Contexto {
  servico: SupabaseClient;
  /** Cliente com o JWT de quem chamou (RLS valendo). */
  chamador: SupabaseClient;
  operadorId: string;
  operadorNome: string;
  pode: (flag: string) => boolean;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método não permitido. Utilize POST.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: 'Função sem SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return json({ error: 'Sessão não enviada. Faça login novamente.' }, 401);
  const chamador = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userErr } = await chamador.auth.getUser();
  if (userErr || !userData?.user) return json({ error: 'Sessão inválida ou expirada.' }, 401);

  const servico = createClient(supabaseUrl, serviceKey);
  const { data: perfil, error: perfilErr } = await servico
    .from('core_perfis')
    .select('name, roles, status, page_access')
    .eq('id', userData.user.id)
    .maybeSingle();
  if (perfilErr) return json({ error: 'Falha ao verificar o perfil.' }, 500);
  if (perfil?.status !== 'ativo') return json({ error: 'Usuário inativo.' }, 403);
  const admin = ((perfil?.roles as string[] | null) ?? []).includes('admin');
  const acessos = (perfil?.page_access as Record<string, boolean> | null) ?? {};
  const ctx: Contexto = {
    servico,
    chamador,
    operadorId: userData.user.id,
    operadorNome: String(perfil?.name || userData.user.email || userData.user.id),
    pode: (flag) => admin || acessos[flag] === true,
  };

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const acao = String(body?.acao ?? '');
  const exigir = (flag: string) => (ctx.pode(flag) ? null : json({ error: 'Sem acesso a esta ação da biometria.' }, 403));

  try {
    switch (acao) {
      case 'diagnostico': return exigir('ssma_biometria') ?? await diagnostico(body!);
      case 'ficha_teste': return exigir('ssma_biometria') ?? await fichaTeste(body!, ctx);
      case 'cadastrar_dedo': return exigir('bio_cadastrar') ?? await cadastrarDedo(body!, ctx);
      case 'assinar_ficha_epi': return exigir('bio_assinar') ?? await assinarFichaEpi(body!, ctx);
      case 'comprovante_ficha_epi': return await comprovanteFichaEpi(body!, ctx);
      default: return json({ error: 'Ação desconhecida.' }, 400);
    }
  } catch (e) {
    console.error(`biometria/${acao} falhou`, e instanceof Error ? e.message : e);
    return json({ error: 'Falha no servidor da biometria. Tente de novo.' }, 500);
  }
});

// ── diagnostico ─────────────────────────────────────────────────────────────

async function diagnostico(body: Record<string, unknown>): Promise<Response> {
  const img = lerImagem(body.imagem);
  if (typeof img === 'string') return json({ error: img }, 400);
  const t0 = performance.now();
  const motor = await carregarMotorNbis();
  const t1 = performance.now();
  const minucias = motor.extrair(img);
  const t2 = performance.now();
  const { nfiq } = motor.qualidade(img);
  const t3 = performance.now();
  motor.compararComVarios(minucias, Array.from({ length: 8 }, () => minucias));
  const t4 = performance.now();
  return json({
    motor: motor.motor,
    minucias: minucias.length / 4,
    nfiq,
    msCarga: Math.round(t1 - t0),
    msExtracao: Math.round(t2 - t1),
    msNfiq: Math.round(t3 - t2),
    msOitoComparacoes: Math.round((t4 - t3) * 10) / 10,
    msTotal: Math.round(t4 - t1),
  });
}

// ── cadastrar_dedo ──────────────────────────────────────────────────────────

/**
 * { pessoa_id, dedo (1–10), amostras: png[3..4], termo_confirmado: true }
 * Confere qualidade de cada amostra, que as amostras batem entre si e que o
 * dedo não pertence a outra pessoa (1:N). Grava imagens no bucket privado e
 * templates em bio.digitais (o cadastro anterior do mesmo dedo é revogado).
 */
async function cadastrarDedo(body: Record<string, unknown>, ctx: Contexto): Promise<Response> {
  const pessoaId = texto(body.pessoa_id, 40);
  const dedo = Number(body.dedo);
  if (!/^[0-9a-f-]{36}$/i.test(pessoaId)) return json({ error: 'Colaborador inválido.' }, 400);
  if (!Number.isInteger(dedo) || dedo < 1 || dedo > 10) return json({ error: 'Dedo inválido.' }, 400);
  if (body.termo_confirmado !== true) return json({ error: 'Confirme que o colaborador assinou o termo de adesão à assinatura biométrica.' }, 400);
  const brutas = Array.isArray(body.amostras) ? body.amostras.slice(0, 4) : [];
  const pngs = brutas.map(pngValido);
  if (pngs.length < 3 || pngs.some((p) => !p)) return json({ error: 'Envie de 3 a 4 leituras do dedo (PNG do leitor).' }, 400);

  const { data: pessoa } = await ctx.servico.from('rh_pessoas').select('id, nome, registro').eq('id', pessoaId).maybeSingle();
  if (!pessoa) return json({ error: 'Colaborador não encontrado.' }, 404);

  const motor = await carregarMotorNbis();
  const amostras: { png: Uint8Array; mi: Minucias; nfiq: number }[] = [];
  for (const [i, png] of (pngs as Uint8Array[]).entries()) {
    const img = pngParaCinza(png);
    const nfiq = motor.qualidade(img).nfiq;
    if (nfiq > NFIQ_MAX_CADASTRO) {
      return json({ error: `A leitura ${i + 1} ficou com qualidade ruim (NFIQ ${nfiq}). Refaça essa leitura.`, amostraRuim: i }, 422);
    }
    amostras.push({ png, mi: motor.extrair(img), nfiq });
  }

  // As amostras precisam bater entre si (mesmo dedo, bem colocado).
  for (let i = 0; i < amostras.length; i++) {
    const outras = amostras.filter((_, j) => j !== i).map((a) => a.mi);
    const melhor = Math.max(...motor.compararComVarios(amostras[i].mi, outras));
    if (melhor < LIMIAR) {
      return json({ error: `A leitura ${i + 1} não bate com as outras (escore ${melhor}). Refaça essa leitura com o mesmo dedo.`, amostraRuim: i }, 422);
    }
  }

  // 1:N — o dedo já está cadastrado para outra pessoa?
  const probe = [...amostras].sort((a, b) => a.nfiq - b.nfiq)[0].mi;
  let apos: string | null = null;
  for (;;) {
    const { data: pagina, error } = await ctx.servico.rpc('bio_templates_outros', { p_pessoa_id: pessoaId, p_apos: apos, p_limite: 1000 });
    if (error) throw error;
    const linhas = (pagina ?? []) as { id: string; pessoa_id: string; dedo: number; template: string }[];
    if (!linhas.length) break;
    const escores = motor.compararComVarios(probe, linhas.map((l) => bytesParaMinucias(base64ParaBytes(l.template))));
    const i = escores.findIndex((e) => e >= LIMIAR);
    if (i >= 0) {
      const { data: outra } = await ctx.servico.from('rh_pessoas').select('nome, registro').eq('id', linhas[i].pessoa_id).maybeSingle();
      return json({
        error: `Esta digital já está cadastrada para outro colaborador (${outra?.registro ?? '?'} — ${outra?.nome ?? '?'}). Confira quem está no leitor.`,
      }, 409);
    }
    if (linhas.length < 1000) break;
    apos = linhas[linhas.length - 1].id;
  }

  const lote = new Date().toISOString().replace(/[:.]/g, '-');
  const registros = [];
  for (const [i, a] of amostras.entries()) {
    const caminho = `cadastro/${pessoaId}/${dedo}/${lote}-${i + 1}.png`;
    const { error } = await ctx.servico.storage.from(BUCKET).upload(caminho, a.png, { contentType: 'image/png', upsert: false });
    if (error) throw error;
    registros.push({
      amostra: i + 1,
      template: paraBase64(minuciasParaBytes(a.mi)),
      motor: motor.motor,
      nfiq: a.nfiq,
      imagem_path: caminho,
      hash_imagem: await sha256Hex(a.png),
    });
  }
  const { error } = await ctx.servico.rpc('bio_cadastrar_dedo', {
    p: { pessoa_id: pessoaId, dedo, operador_id: ctx.operadorId, operador_nome: ctx.operadorNome, amostras: registros },
  });
  if (error) throw error;
  return json({ ok: true, dedo, amostras: registros.length, nfiq: amostras.map((a) => a.nfiq) });
}

// ── assinar_ficha_epi ───────────────────────────────────────────────────────

interface FichaBanco extends FichaParaComprovante {
  status: string;
  assinatura_pendente: boolean;
}

/**
 * { ficha_ids: uuid[], png, leitor_uid?, estacao? }
 * Uma leitura assina uma ou mais fichas PENDENTES do mesmo colaborador. Para
 * cada ficha: comprovante gerado do banco + evidência + selo → bucket → RPC
 * que grava a evidência encadeada e fecha a ficha.
 */
async function assinarFichaEpi(body: Record<string, unknown>, ctx: Contexto): Promise<Response> {
  const ids = (Array.isArray(body.ficha_ids) ? body.ficha_ids : []).map((v) => texto(v, 40)).filter((v) => /^[0-9a-f-]{36}$/i.test(v));
  // Cada comprovante custa ~200 ms de CPU (limite da Edge: 2 s): até 6 por chamada.
  if (!ids.length || ids.length > 6) return json({ error: 'Informe de 1 a 6 fichas por vez.' }, 400);
  const png = pngValido(body.png);
  if (!png) return json({ error: 'Leitura da digital inválida.' }, 400);

  const { data: fichasData, error: fErr } = await ctx.servico
    .from('ssma_fichas_epi')
    .select('id, codigo, pessoa_id, registro, nome, funcao_nome, setor, data_entrega, status, assinatura_pendente, itens:ssma_fichas_epi_itens(ordem, descricao, ca, codigo_sap, tamanho, quantidade, motivo)')
    .in('id', ids);
  if (fErr) throw fErr;
  const fichas = (fichasData ?? []) as FichaBanco[];
  if (fichas.length !== ids.length) return json({ error: 'Ficha não encontrada.' }, 404);
  const pessoaId = fichas[0].pessoa_id;
  if (fichas.some((f) => f.pessoa_id !== pessoaId)) return json({ error: 'As fichas são de colaboradores diferentes.' }, 400);
  const fora = fichas.filter((f) => f.status !== 'ATIVA' || !f.assinatura_pendente);
  if (fora.length) return json({ error: `Já assinada ou cancelada: ${fora.map((f) => f.codigo).join(', ')}.` }, 409);

  const { data: tpl, error: tErr } = await ctx.servico.rpc('bio_templates_pessoa', { p_pessoa_id: pessoaId });
  if (tErr) throw tErr;
  const cadastro: TemplateCadastro[] = ((tpl ?? []) as { dedo: number; amostra: number; template: string }[])
    .map((t) => ({ dedo: t.dedo, amostra: t.amostra, template: base64ParaBytes(t.template) }));
  if (!cadastro.length) return json({ error: 'Este colaborador ainda não tem digital cadastrada.', semCadastro: true }, 409);

  const conferencia = await conferirComTemplates(png, cadastro, LIMIAR);
  if (!conferencia.aceita) {
    return json({ error: `A digital não confere com o cadastro (escore ${conferencia.escore}; mínimo ${LIMIAR}). Recoloque o dedo.`, escore: conferencia.escore }, 422);
  }

  const verificadoEm = new Date();
  const imagemPath = `assinaturas/${pessoaId}/${verificadoEm.toISOString().replace(/[:.]/g, '-')}.png`;
  const { error: upErr } = await ctx.servico.storage.from(BUCKET).upload(imagemPath, png, { contentType: 'image/png', upsert: false });
  if (upErr) throw upErr;

  const { identidade, provisoria } = await identidadeSelo('SELO');
  const impressao = await impressaoCertificado(identidade.certificadoDer);
  const estacao = texto(body.estacao, 80) || 'Ficha de EPI';
  const leitorUid = texto(body.leitor_uid, 80) || '-';
  const resultados = [];

  for (const ficha of fichas) {
    const hashDoc = await hashFicha(ficha);
    const base = await paginaFichaComprovante(ficha);
    const [a, m, d] = ficha.data_entrega.slice(0, 10).split('-');
    const comEvidencia = await anexarEvidencia(base, {
      teste: false,
      fichaCodigo: ficha.codigo,
      colaborador: ficha.nome,
      registro: ficha.registro,
      dataEntrega: `${d}/${m}/${a}`,
      operador: ctx.operadorNome,
      estacao,
      leitorUid,
      verificadoEm,
      conferencia,
      hashFicha: hashDoc,
      impressaoSelo: impressao + (provisoria ? ' (PROVISÓRIO)' : ''),
      assinaturaPng: png,
      cadastroPng: [],
      dedo: conferencia.dedo,
    });
    const selado = await selarPdf(comEvidencia, identidade, {
      motivo: `Assinatura biométrica da Ficha de EPI ${ficha.codigo}`,
      local: 'TEN — SISTEN',
      nome: 'SISTEN — Selo de Documentos',
      contato: ctx.operadorNome,
    });
    const comprovantePath = `comprovantes/ssma_ficha_epi/${ficha.id}.pdf`;
    const { error: cErr } = await ctx.servico.storage.from(BUCKET).upload(comprovantePath, selado.pdf, { contentType: 'application/pdf', upsert: false });
    if (cErr) throw cErr;

    const { data: assinaturaId, error: rErr } = await ctx.servico.rpc('bio_registrar_assinatura_ficha_epi', {
      p: {
        ficha_id: ficha.id,
        pessoa_id: pessoaId,
        dedo: conferencia.dedo,
        escore: conferencia.escore,
        limiar: LIMIAR,
        motor: conferencia.motor,
        nfiq: conferencia.nfiqAssinatura,
        hash_documento: hashDoc,
        hash_imagem: conferencia.hashAssinatura,
        imagem_path: imagemPath,
        comprovante_path: comprovantePath,
        hash_comprovante: selado.hashPdf,
        impressao_certificado: impressao,
        selo_provisorio: provisoria,
        carimbo_tsa: selado.carimbo?.tsa ?? null,
        carimbo_em: selado.carimbo?.horario.toISOString() ?? null,
        leitor_uid: leitorUid,
        estacao,
        operador_id: ctx.operadorId,
        operador_nome: ctx.operadorNome,
        verificado_em: verificadoEm.toISOString(),
      },
    });
    if (rErr) {
      await ctx.servico.storage.from(BUCKET).remove([comprovantePath]);
      resultados.push({ ficha_id: ficha.id, codigo: ficha.codigo, ok: false, erro: rErr.message });
      continue;
    }
    resultados.push({
      ficha_id: ficha.id,
      codigo: ficha.codigo,
      ok: true,
      assinatura_id: assinaturaId,
      carimbo: selado.carimbo ? { tsa: selado.carimbo.tsa, horario: selado.carimbo.horario.toISOString() } : null,
    });
  }

  return json({
    escore: conferencia.escore,
    limiar: LIMIAR,
    dedo: conferencia.dedo,
    seloProvisorio: provisoria,
    impressaoCertificado: impressao,
    fichas: resultados,
  });
}

// ── comprovante_ficha_epi ───────────────────────────────────────────────────

/** { ficha_id } → PDF selado (base64). Só quem enxerga a ficha (RLS). */
async function comprovanteFichaEpi(body: Record<string, unknown>, ctx: Contexto): Promise<Response> {
  const fichaId = texto(body.ficha_id, 40);
  if (!/^[0-9a-f-]{36}$/i.test(fichaId)) return json({ error: 'Ficha inválida.' }, 400);
  // Pelo cliente do chamador: a RLS de bio_assinaturas decide se ele pode ver.
  const { data: ass, error } = await ctx.chamador
    .from('bio_assinaturas')
    .select('documento_codigo, comprovante_path, hash_comprovante')
    .eq('documento_tipo', 'ssma_ficha_epi')
    .eq('documento_id', fichaId)
    .order('verificado_em', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!ass?.comprovante_path) return json({ error: 'Comprovante não encontrado.' }, 404);
  const { data: arq, error: dErr } = await ctx.servico.storage.from(BUCKET).download(ass.comprovante_path);
  if (dErr || !arq) throw dErr ?? new Error('download vazio');
  const bytes = new Uint8Array(await arq.arrayBuffer());
  const verificacao = await verificarPdf(bytes);
  return json({
    pdf: paraBase64(bytes),
    nomeArquivo: `comprovante-biometria-${ass.documento_codigo}.pdf`,
    confereComRegistro: (await sha256Hex(bytes)) === ass.hash_comprovante,
    verificacao,
  });
}

// ── ficha_teste (Laboratório) ───────────────────────────────────────────────

async function fichaTeste(body: Record<string, unknown>, ctx: Contexto): Promise<Response> {
  let pdf: Uint8Array, assinatura: Uint8Array, cadastro: Uint8Array[];
  try {
    pdf = base64ParaBytes(String(body.pdf ?? ''));
    assinatura = base64ParaBytes(String(body.assinaturaPng ?? ''));
    cadastro = (Array.isArray(body.cadastroPng) ? body.cadastroPng : []).slice(0, 4).map((p) => base64ParaBytes(String(p)));
  } catch {
    return json({ error: 'PDF ou imagens em base64 inválido.' }, 400);
  }
  if (!pdf.length || pdf.length > MAX_PDF) return json({ error: 'PDF da ficha ausente ou grande demais.' }, 400);
  if (!assinatura.length || assinatura.length > MAX_PNG) return json({ error: 'Leitura da assinatura ausente ou grande demais.' }, 400);
  if (!cadastro.length || cadastro.some((c) => !c.length || c.length > MAX_PNG)) return json({ error: 'Amostras do cadastro ausentes ou grandes demais.' }, 400);
  const limiar = Math.min(150, Math.max(20, Number(body.limiar) || LIMIAR));
  const ficha = (body.ficha ?? {}) as Record<string, unknown>;

  const t0 = performance.now();
  const conferencia = await conferirDigital(assinatura, cadastro, limiar);
  if (!conferencia.aceita) {
    return json({ error: `A digital não confere com o cadastro (escore ${conferencia.escore}, limiar ${limiar}). Ficha não selada.`, conferencia }, 422);
  }
  const { identidade, provisoria } = await identidadeSelo('SELO_TESTE');
  const codigo = texto(ficha.codigo, 40) || 'EPI-TESTE';
  const comEvidencia = await anexarEvidencia(pdf, {
    teste: true,
    fichaCodigo: codigo,
    colaborador: texto(ficha.colaborador),
    registro: texto(ficha.registro, 40),
    dataEntrega: texto(ficha.dataEntrega, 20),
    operador: ctx.operadorNome,
    estacao: texto(body.estacao, 80) || 'Laboratório biométrico',
    leitorUid: texto(body.leitorUid, 80) || '-',
    verificadoEm: new Date(),
    conferencia,
    hashFicha: await sha256Hex(pdf),
    impressaoSelo: await impressaoCertificado(identidade.certificadoDer),
    assinaturaPng: assinatura,
    cadastroPng: cadastro,
  });
  const t1 = performance.now();
  const selado = await selarPdf(comEvidencia, identidade, {
    motivo: `Assinatura biométrica da Ficha de EPI ${codigo} (TESTE)`,
    local: 'TEN — SISTEN',
    nome: 'SISTEN — Selo de Documentos (TESTE)',
    contato: ctx.operadorNome,
  });
  const t2 = performance.now();
  const verificacao = await verificarPdf(selado.pdf);
  return json({
    seloEfemero: provisoria,
    pdf: paraBase64(selado.pdf),
    nomeArquivo: `ficha-epi-${codigo}-assinada-biometria-TESTE.pdf`,
    hashPdf: selado.hashPdf,
    conferencia: { escore: conferencia.escore, escoresPorAmostra: conferencia.escoresPorAmostra, limiar, nfiq: conferencia.nfiqAssinatura },
    carimbo: selado.carimbo,
    erroCarimbo: selado.erroCarimbo,
    verificacao,
    ms: { conferenciaEEvidencia: Math.round(t1 - t0), selo: Math.round(t2 - t1) },
  });
}
