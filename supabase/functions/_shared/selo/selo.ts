/**
 * Selo de autenticidade do SISTEN — lacre criptográfico de PDF sem serviço
 * pago (plano: docs/superpowers/specs/2026-11-30-assinatura-biometrica-epi-design.md §12).
 *
 *  - Chave e certificado PRÓPRIOS da empresa (gerados por
 *    ferramentas/selo/gerar-identidade.ts; chave privada só em segredo da Edge
 *    Function). Não é ICP-Brasil: vale entre as partes pelo termo de adesão
 *    (MP 2.200-2, art. 10 §2º), e a impressão do certificado é publicada.
 *  - Assinatura PAdES (ETSI.CAdES.detached) dentro do PDF: qualquer leitor de
 *    PDF mostra "documento não foi modificado desde a assinatura".
 *  - Carimbo do tempo RFC 3161 de TERCEIRO, gratuito (DigiCert, Sectigo,
 *    FreeTSA — tenta na ordem): prova a data sem depender do relógio do SISTEN.
 *
 * Roda igual no Deno (Edge Function) e no Node (testes): só WebCrypto,
 * pkijs/asn1js, pdf-lib e @signpdf. Na Edge Function os nomes dos pacotes
 * vêm do deno.json da função.
 */
import { Buffer } from 'node:buffer';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { PDFDocument } from 'pdf-lib';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { SignPdf } from '@signpdf/signpdf';
import { Signer, SUBFILTER_ETSI_CADES_DETACHED, extractSignature } from '@signpdf/utils';

const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  signatureTimeStampToken: '1.2.840.113549.1.9.16.2.14',
  sha256: '2.16.840.1.101.3.4.2.1',
  cn: '2.5.4.3',
  o: '2.5.4.10',
  ou: '2.5.4.11',
  c: '2.5.4.6',
  basicConstraints: '2.5.29.19',
  keyUsage: '2.5.29.15',
  subjectKeyIdentifier: '2.5.29.14',
};

/**
 * Carimbadoras RFC 3161 públicas e gratuitas, na ordem de tentativa.
 * A DigiCert recusa (HTTP 400) pedidos feitos pelo `fetch` do Node — aceita o
 * mesmo pedido pelo curl/http —, por isso vai por último.
 */
export const TSAS_GRATUITAS = [
  'http://timestamp.sectigo.com',
  'https://freetsa.org/tsr',
  'http://timestamp.digicert.com',
];

const ALG_CHAVE = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

let engineOk = false;
function crypto(): SubtleCrypto {
  if (!engineOk) {
    pkijs.setEngine('sisten', new pkijs.CryptoEngine({ name: 'sisten', crypto: globalThis.crypto }));
    engineOk = true;
  }
  return globalThis.crypto.subtle;
}

/**
 * Cópia exata em ArrayBuffer. `new Uint8Array(v)` e não `v.slice()`: num
 * Buffer do Node, `slice` é uma janela sobre o pool inteiro, e o `.buffer`
 * traria bytes de outros objetos (o hash sairia errado).
 */
const buf = (v: ArrayBuffer | Uint8Array): ArrayBuffer =>
  v instanceof Uint8Array ? new Uint8Array(v).buffer : v;

async function sha256(dados: ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
  return crypto().digest('SHA-256', buf(dados));
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

// ── Identidade do selo ──────────────────────────────────────────────────────

export interface IdentidadeSelo {
  /** Chave privada PKCS#8 (DER). Só em segredo da Edge Function. */
  chavePkcs8: Uint8Array;
  /** Certificado X.509 autoassinado (DER). Público. */
  certificadoDer: Uint8Array;
}

export interface DadosIdentidade {
  nome: string;
  organizacao: string;
  unidade?: string;
  validadeAnos?: number;
}

/**
 * Nome X.500 com UM atributo por RDN (C=BR, O=…, OU=…, CN=…). Montado à mão:
 * o `toSchema` do pkijs junta tudo num RDN só ("C=BR + O=… + CN=…"), e o
 * leitor de PDF mostraria o titular estranho.
 */
function nomeX500(d: DadosIdentidade): pkijs.RelativeDistinguishedNames {
  const attrs: [string, asn1js.BaseBlock][] = [
    [OID.c, new asn1js.PrintableString({ value: 'BR' })],
    [OID.o, new asn1js.Utf8String({ value: d.organizacao })],
    ...(d.unidade ? [[OID.ou, new asn1js.Utf8String({ value: d.unidade })] as [string, asn1js.BaseBlock]] : []),
    [OID.cn, new asn1js.Utf8String({ value: d.nome })],
  ];
  const seq = new asn1js.Sequence({
    value: attrs.map(([oid, v]) => new asn1js.Set({
      value: [new asn1js.Sequence({ value: [new asn1js.ObjectIdentifier({ value: oid }), v] })],
    })),
  });
  const der = seq.toBER(false);
  return new pkijs.RelativeDistinguishedNames({ schema: asn1js.fromBER(der).result });
}

/** Gera chave RSA-2048 e certificado autoassinado para o selo. */
export async function gerarIdentidadeSelo(d: DadosIdentidade): Promise<IdentidadeSelo> {
  const sub = crypto();
  const par = await sub.generateKey(
    { ...ALG_CHAVE, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify'],
  ) as CryptoKeyPair;

  const cert = new pkijs.Certificate();
  cert.version = 2;
  const serial = globalThis.crypto.getRandomValues(new Uint8Array(16));
  serial[0] &= 0x7f;
  cert.serialNumber = new asn1js.Integer({ valueHex: serial.buffer });
  cert.issuer = nomeX500(d);
  cert.subject = nomeX500(d);
  const agora = new Date();
  // X.509: datas até 2049 em UTCTime, a partir de 2050 em GeneralizedTime.
  const tempo = (v: Date) => new pkijs.Time({ type: v.getUTCFullYear() >= 2050 ? 1 : 0, value: v });
  cert.notBefore = tempo(agora);
  cert.notAfter = tempo(new Date(agora.getFullYear() + (d.validadeAnos ?? 30), agora.getMonth(), agora.getDate()));
  await cert.subjectPublicKeyInfo.importKey(par.publicKey);

  const ski = await sub.digest('SHA-1', cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView.slice().buffer);
  cert.extensions = [
    new pkijs.Extension({
      extnID: OID.basicConstraints, critical: true,
      extnValue: new pkijs.BasicConstraints({ cA: false }).toSchema().toBER(false),
    }),
    // digitalSignature + nonRepudiation (contentCommitment)
    new pkijs.Extension({
      extnID: OID.keyUsage, critical: true,
      extnValue: new asn1js.BitString({ valueHex: new Uint8Array([0xc0]).buffer, unusedBits: 6 }).toBER(false),
    }),
    new pkijs.Extension({
      extnID: OID.subjectKeyIdentifier, critical: false,
      extnValue: new asn1js.OctetString({ valueHex: ski }).toBER(false),
    }),
  ];
  await cert.sign(par.privateKey, 'SHA-256');

  return {
    chavePkcs8: new Uint8Array(await sub.exportKey('pkcs8', par.privateKey)),
    certificadoDer: new Uint8Array(cert.toSchema(true).toBER(false)),
  };
}

/** SHA-256 do certificado em hex — a "impressão" que se publica e vai no termo de adesão. */
export async function impressaoCertificado(certificadoDer: Uint8Array): Promise<string> {
  return hex(await sha256(certificadoDer)).toUpperCase().match(/.{2}/g)!.join(':');
}

// ── Carimbo do tempo RFC 3161 ───────────────────────────────────────────────

export interface Carimbo {
  tsa: string;
  horario: Date;
  token: pkijs.ContentInfo;
}

/** Pede carimbo do tempo sobre `hash` (SHA-256). Tenta cada TSA na ordem. */
export async function pedirCarimbo(hash: ArrayBuffer, tsas = TSAS_GRATUITAS, prazoMs = 8000): Promise<Carimbo> {
  crypto();
  const erros: string[] = [];
  for (const tsa of tsas) {
    try {
      const req = new pkijs.TimeStampReq({
        version: 1,
        messageImprint: new pkijs.MessageImprint({
          // Parâmetros NULL explícitos, como o OpenSSL manda: DigiCert e
          // Sectigo recusam (HTTP 400) o identificador sem eles.
          hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256, algorithmParams: new asn1js.Null() }),
          hashedMessage: new asn1js.OctetString({ valueHex: hash }),
        }),
        nonce: new asn1js.Integer({ value: Math.floor(Math.random() * 2 ** 31) }),
        certReq: true,
      });
      const r = await fetch(tsa, {
        method: 'POST',
        headers: { 'Content-Type': 'application/timestamp-query' },
        body: new Uint8Array(req.toSchema().toBER(false)),
        signal: AbortSignal.timeout(prazoMs),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const resp = pkijs.TimeStampResp.fromBER(await r.arrayBuffer());
      if (resp.status.status > 1 || !resp.timeStampToken) throw new Error(`recusado (status ${resp.status.status})`);
      const tst = lerTstInfo(resp.timeStampToken);
      const conferido = new Uint8Array(tst.messageImprint.hashedMessage.valueBlock.valueHexView);
      if (hex(conferido.slice().buffer) !== hex(hash)) throw new Error('carimbo sobre outro hash');
      return { tsa, horario: tst.genTime, token: resp.timeStampToken };
    } catch (e) {
      erros.push(`${tsa}: ${e instanceof Error ? e.message : e}`);
    }
  }
  throw new Error(`Nenhuma carimbadora respondeu (${erros.join('; ')})`);
}

function lerTstInfo(token: pkijs.ContentInfo): pkijs.TSTInfo {
  const sd = new pkijs.SignedData({ schema: token.content });
  const conteudo = sd.encapContentInfo.eContent;
  if (!conteudo) throw new Error('Carimbo sem TSTInfo.');
  return pkijs.TSTInfo.fromBER(conteudo.valueBlock.valueHexView.slice().buffer);
}

// ── Assinatura CAdES (o "Signer" que o @signpdf chama) ──────────────────────

class AssinadorSelo extends Signer {
  carimbo: Carimbo | null = null;
  erroCarimbo: string | null = null;

  private id: IdentidadeSelo;
  private tsas: string[];

  constructor(id: IdentidadeSelo, tsas: string[]) {
    super();
    this.id = id;
    this.tsas = tsas;
  }

  async sign(conteudo: Buffer): Promise<Buffer> {
    const sub = crypto();
    const chave = await sub.importKey('pkcs8', buf(this.id.chavePkcs8), ALG_CHAVE, false, ['sign']);
    const cert = pkijs.Certificate.fromBER(buf(this.id.certificadoDer));
    const digest = await sha256(conteudo);
    const hashCert = await sha256(this.id.certificadoDer);

    // ESS signing-certificate-v2: amarra a assinatura a ESTE certificado.
    const signingCertV2 = new asn1js.Sequence({
      value: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.OctetString({ valueHex: hashCert })] })] })],
    });

    const signedData = new pkijs.SignedData({
      version: 1,
      encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID.data }),
      signerInfos: [
        new pkijs.SignerInfo({
          version: 1,
          sid: new pkijs.IssuerAndSerialNumber({ issuer: cert.issuer, serialNumber: cert.serialNumber }),
          signedAttrs: new pkijs.SignedAndUnsignedAttributes({
            type: 0,
            attributes: [
              new pkijs.Attribute({ type: OID.contentType, values: [new asn1js.ObjectIdentifier({ value: OID.data })] }),
              new pkijs.Attribute({ type: OID.messageDigest, values: [new asn1js.OctetString({ valueHex: digest })] }),
              new pkijs.Attribute({ type: OID.signingCertificateV2, values: [signingCertV2] }),
            ],
          }),
        }),
      ],
      certificates: [cert],
    });
    await signedData.sign(chave, 0, 'SHA-256');

    // Carimbo sobre o valor da assinatura (PAdES-B-T). Sem rede: sela sem
    // carimbo e avisa — a âncora diária da cadeia cobre a data depois.
    if (this.tsas.length) {
      try {
        const valor = signedData.signerInfos[0].signature.valueBlock.valueHexView;
        this.carimbo = await pedirCarimbo(await sha256(valor), this.tsas);
        signedData.signerInfos[0].unsignedAttrs = new pkijs.SignedAndUnsignedAttributes({
          type: 1,
          attributes: [new pkijs.Attribute({ type: OID.signatureTimeStampToken, values: [this.carimbo.token.toSchema()] })],
        });
      } catch (e) {
        this.erroCarimbo = e instanceof Error ? e.message : String(e);
      }
    }

    const ci = new pkijs.ContentInfo({ contentType: OID.signedData, content: signedData.toSchema(true) });
    return Buffer.from(ci.toSchema().toBER(false));
  }
}

// ── Selar e verificar PDF ───────────────────────────────────────────────────

export interface OpcoesSelo {
  motivo: string;
  local: string;
  /** Nome que o leitor de PDF mostra como signatário. */
  nome: string;
  contato?: string;
  /** Carimbadoras a tentar. [] = sem carimbo (testes / sem rede). */
  tsas?: string[];
}

export interface ResultadoSelo {
  pdf: Uint8Array;
  /** SHA-256 do PDF selado (o que vai para o registro encadeado). */
  hashPdf: string;
  carimbo: { tsa: string; horario: Date } | null;
  /** Por que ficou sem carimbo, se ficou. */
  erroCarimbo: string | null;
}

/** Espaço reservado para a assinatura: certificado + carimbo com a cadeia da TSA. */
const TAMANHO_ASSINATURA = 24_576;

export async function selarPdf(pdfBytes: Uint8Array, id: IdentidadeSelo, op: OpcoesSelo): Promise<ResultadoSelo> {
  const doc = await PDFDocument.load(pdfBytes);
  pdflibAddPlaceholder({
    pdfDoc: doc,
    reason: op.motivo,
    location: op.local,
    name: op.nome,
    contactInfo: op.contato ?? '',
    signatureLength: TAMANHO_ASSINATURA,
    subFilter: SUBFILTER_ETSI_CADES_DETACHED,
    appName: 'SISTEN',
  });
  const comEspaco = await doc.save({ useObjectStreams: false });
  const assinador = new AssinadorSelo(id, op.tsas ?? TSAS_GRATUITAS);
  const selado = new Uint8Array(await new SignPdf().sign(Buffer.from(comEspaco), assinador));
  return {
    pdf: selado,
    hashPdf: hex(await sha256(selado)),
    carimbo: assinador.carimbo ? { tsa: assinador.carimbo.tsa, horario: assinador.carimbo.horario } : null,
    erroCarimbo: assinador.erroCarimbo,
  };
}

export interface VerificacaoSelo {
  /** O conteúdo coberto pela assinatura não mudou e a assinatura confere. */
  integro: boolean;
  /** Impressão do certificado que assinou — compare com a publicada. */
  impressaoCertificado: string;
  titular: string;
  carimbo: { horario: Date; conferido: boolean; emissor: string } | null;
  /** A assinatura cobre o arquivo inteiro (nada foi acrescentado depois). */
  cobreArquivoInteiro: boolean;
  erro?: string;
}

export async function verificarPdf(pdfBytes: Uint8Array): Promise<VerificacaoSelo> {
  crypto();
  const vazio = { integro: false, impressaoCertificado: '', titular: '', carimbo: null, cobreArquivoInteiro: false };
  let extraido: { ByteRange: number[]; signature: string; signedData: Buffer };
  try {
    extraido = extractSignature(Buffer.from(pdfBytes)) as typeof extraido;
  } catch (e) {
    return { ...vazio, erro: `PDF sem selo legível: ${e instanceof Error ? e.message : e}` };
  }
  const [, , inicio2, tamanho2] = extraido.ByteRange;
  const cobreArquivoInteiro = inicio2 + tamanho2 === pdfBytes.length;

  const der = Buffer.from(extraido.signature, 'binary');
  const ci = pkijs.ContentInfo.fromBER(der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength));
  const sd = new pkijs.SignedData({ schema: ci.content });
  const cert = sd.certificates?.[0] as pkijs.Certificate | undefined;
  if (!cert) return { ...vazio, cobreArquivoInteiro, erro: 'Selo sem certificado.' };
  const certDer = new Uint8Array(cert.toSchema(true).toBER(false));
  const titular = cert.subject.typesAndValues.find((t) => t.type === OID.cn)?.value.valueBlock.value ?? '';

  let integro = false;
  let erro: string | undefined;
  try {
    const r = await sd.verify({ signer: 0, data: buf(extraido.signedData), checkChain: false, extendedMode: true });
    integro = r.signatureVerified === true;
  } catch (e) {
    erro = e instanceof Error ? e.message : String(e);
  }

  let carimbo: VerificacaoSelo['carimbo'] = null;
  const attr = sd.signerInfos[0].unsignedAttrs?.attributes.find((a) => a.type === OID.signatureTimeStampToken);
  if (attr) {
    const token = new pkijs.ContentInfo({ schema: attr.values[0] });
    const tst = lerTstInfo(token);
    const valor = sd.signerInfos[0].signature.valueBlock.valueHexView;
    const esperado = hex(await sha256(valor));
    const noCarimbo = hex(tst.messageImprint.hashedMessage.valueBlock.valueHexView.slice().buffer);
    let assinaturaTsaOk = false;
    try {
      const tsd = new pkijs.SignedData({ schema: token.content });
      // Para carimbo, o pkijs confere o TSTInfo contra a MENSAGEM carimbada —
      // aqui, o valor da assinatura do selo.
      const r = await tsd.verify({ signer: 0, data: new Uint8Array(valor).buffer, checkChain: false, extendedMode: true });
      assinaturaTsaOk = r.signatureVerified === true;
    } catch { /* fica false */ }
    const tsaCert = (new pkijs.SignedData({ schema: token.content }).certificates ?? [])
      .find((c): c is pkijs.Certificate => c instanceof pkijs.Certificate);
    const emissor = tsaCert?.subject.typesAndValues.find((t) => t.type === OID.cn)?.value.valueBlock.value ?? 'desconhecido';
    carimbo = { horario: tst.genTime, conferido: assinaturaTsaOk && esperado === noCarimbo, emissor };
  }

  return {
    integro: integro && cobreArquivoInteiro,
    impressaoCertificado: await impressaoCertificado(certDer),
    titular,
    carimbo,
    cobreArquivoInteiro,
    erro,
  };
}
