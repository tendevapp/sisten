/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ShoppingBag, ClipboardCopy, Radio, Plus, Trash2, Calendar,
  AlertTriangle, Save, Loader2, Search, Circle, CheckCircle2,
  AlertCircle, Siren, Laptop2, Building2, Wrench, X, Scale, Clock,
  ListChecks, Gauge, Send, Link as LinkIcon, ExternalLink, FileText, HelpCircle, Bug, Lightbulb, RotateCcw,
  ReceiptText, Info, Layers, HardHat, ShieldCheck, Camera, Eye, Check,
} from 'lucide-react';
import {
  buscarFotosCatalogoPorCodigosSap,
  converterItemCatalogoEmAnexo,
  type CatalogoItem,
} from '../lib/almoxCatalogoApi';
import { localDb } from '../db/localDb';
import { listarRhSetores } from '../lib/rhApi';
import { separarJustificativaCadastroSap } from '../lib/cadastroSapTexto';
import { supabase } from '../db/supabaseClient';
import { Profile, RequestItem, RequestType, RequestStatus, RequestAttachment } from '../types';
import { formatBRL, formatDateBR } from '../lib/format';
import { NOME_SETOR_JURIDICO, TIPOS_CHAMADO_JURIDICO, TIPOS_CONTRATO_JURIDICO, CHAMADO_JURIDICO_ASSINATURA_DOCUMENTO, calcularPrazoSlaJuridico, isJuridicoSector } from '../lib/juridico';
import { buscarMateriais, resumoSinais, ehCodigoSapInativo, type MaterialResultado, type SinalChip } from '../lib/materiais';
import { AttachmentPicker, AttachmentGallery } from '../components/ui/Attachments';
import { SinalChips } from '../components/ui/SinalChips';
import MaterialSearchModal from '../components/MaterialSearchModal';
import { PreparedAttachment, limiteAnexosCadastroSap } from '../lib/imageCompression';
import { novoItemId } from '../lib/ids';
import {
  consultarCnpj, formatarCnpj, formatarCpf, cpfValido,
  REGIMES_TRIBUTARIOS, type CnpjInfo,
} from '../lib/cnpjLookup';
import {
  podeEditar, statusAposEdicao, avisoEdicao, formatarObservacaoItemGenerico, desformatarObservacaoItemGenerico,
  ehItemImobilizado, marcarObservacaoImobilizado, temMarcaImobilizado, carimbarAvisoAlmoxarifado,
  normalizarQuantidadeSolicitacao,
} from '../lib/solicitacoes';
import TourSpotlight from '../components/help/TourSpotlight';
import { usePageTour } from '../components/help/TourRegistryContext';
import type { TourStep } from '../components/help/types';
import { useToast } from '../components/ui/Toast';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { obterConfigEmail, montarMailtoComConfig } from '../lib/emailConfigApi';
import {
  CATEGORIA_PENDENCIA_PROCESSAMENTO,
  CATEGORIA_AJUSTE_PEDIDO,
  CATEGORIAS_SUPRIMENTOS,
  isSuprimentosSector,
  parseColagemPlanilha,
  somarValores,
  resumoColunas,
  resumoValores,
  gerarProtocoloSup,
  assuntoEmailPendencias,
  montarCorpoEmailPendencias,
  assuntoEmailChamadosPendencia,
  montarCorpoEmailChamadosPendencia,
  aplicarCompradoresDoPo,
  justificativaPendenciaDocumento,
  rotuloNumero,
  type CompradorDoPo,
  type ChamadoPendenciaEmail,
  assuntoEmailAjustePedido,
  montarCorpoEmailAjustePedido,
  CLASSIF_CAUSA,
  CLASSIF_RESPONSAVEL,
  CLASSIF_IMPACTO,
  CLASSIF_RECORRENCIA,
} from '../lib/supPendenciasProcessamento';
import { proximoIndiceProtocoloDia, criarPendencias, criarAjustePedido, salvarImagensAjuste, compradoresDosPos } from '../lib/supPendenciasApi';
import { justificativaAjustePedido } from '../lib/chamadosSuprimentosGrupo';
import { listarNomesServicosFacilities, SERVICOS_FACILITIES_PADRAO } from '../lib/facilitiesApi';
import ImagesPasteInput from '../components/ui/ImagesPasteInput';
import {
  aplicarCaNaObservacao,
  buscarStatusEpiMateriais,
  chaveCodigoSap as chaveCodigoSapEpi,
  formatarCas,
  removerCaDaObservacao,
  situacaoEpi,
  type StatusEpiMaterial,
} from '../lib/epiCompras';
import { dataHojeLocal } from '../lib/dataLocal';
import {
  CATEGORIAS_TI, SETOR_TI_ID, camposTiPendentes, descricaoObrigatoriaTi, montarEmailChamadoTi,
  montarJustificativaTi, placeholderDescricaoTi, separarJustificativaTi, type DadosChamadoTi,
} from '../lib/chamadoTi';
import CamposChamadoTi from '../components/solicitacoes/CamposChamadoTi';

const NOVA_SOLICITACAO_TOUR_STEPS: TourStep[] = [
  {
    icon: ShoppingBag,
    title: 'Bem-vindo à Nova Solicitação',
    description: 'Aqui você abre pedidos de compra, cadastro no SAP ou chamados de suporte. Vamos conhecer as partes principais da tela.',
  },
  {
    target: 'novasol-canais',
    icon: CheckCircle2,
    title: 'Escolha o tipo de solicitação',
    description: 'Compra pede itens de material. Cadastro SAP registra um item ou fornecedor novo no sistema. Chamado abre um suporte (TI, Facilities, Jurídico...). O formulário abaixo muda conforme a escolha.',
  },
  {
    target: 'novasol-formulario',
    icon: Search,
    title: 'Preencha os dados do pedido',
    description: 'Em Compra, o item começa pela busca no catálogo SAP: escolha o material e código, descrição e ficha técnica vêm preenchidos.',
  },
  {
    target: 'novasol-descricao-busca',
    icon: Search,
    title: 'Busque o material no catálogo',
    description: 'O item começa pelo botão "Buscar no catálogo SAP": a janela abre com a lista inteira à vista e, ao escolher, código e descrição vêm preenchidos. Material que não existe no catálogo não vira texto livre — o link abaixo leva à solicitação de Cadastro SAP.',
  },
  {
    target: 'novasol-item-generico',
    icon: CheckCircle2,
    title: 'Item genérico',
    description: 'Marque "Item Genérico" quando o material do SAP for só a referência (ex.: código genérico de notebook) e descreva na Observação o que comprar. Todo item precisa de código SAP: se o material não existe no SAP, abra o cadastro do item antes da compra.',
  },
  {
    target: 'novasol-add-item',
    icon: Plus,
    title: 'Peça mais de um item na mesma solicitação',
    description: 'Cada clique adiciona uma nova linha de item, com seus próprios campos, observações e anexos.',
  },
  {
    target: 'novasol-justificativa',
    icon: FileText,
    title: 'Justifique tecnicamente o pedido',
    description: 'Descreva a necessidade com detalhes — é o que o comprador ou o setor responsável usa para entender e aprovar mais rápido.',
  },
  {
    target: 'novasol-prazo',
    icon: Calendar,
    title: 'Informe o prazo necessário',
    description: 'A data limite de necessidade ajuda o comprador a priorizar sua solicitação junto às demais.',
  },
  {
    target: 'novasol-criticidade',
    icon: Gauge,
    title: 'Defina a criticidade',
    description: 'Grau 4 ou 5 notifica os gestores automaticamente e prioriza a numeração. Escolha com honestidade — isso afeta o SLA de atendimento.',
  },
  {
    target: 'novasol-enviar',
    icon: Send,
    title: 'Envie quando estiver pronto',
    description: 'Um rascunho é salvo automaticamente a cada 30 segundos, então você pode sair e continuar depois.',
  },
  {
    target: 'help-button',
    icon: HelpCircle,
    title: 'Reabra o tour a qualquer momento',
    description: 'Ficou com alguma dúvida ou quer rever as dicas desta tela? Clique neste botão a qualquer momento no canto inferior e escolha "Tour guiado desta página".',
  },
  {
    target: 'help-button',
    icon: Bug,
    title: 'Encontrou um erro nesta tela?',
    description: 'No mesmo botão, escolha "Reportar um erro" para descrever o problema — o histórico técnico recente da sessão vai junto, direto para o time responsável.',
  },
  {
    target: 'help-button',
    icon: Lightbulb,
    title: 'Tem uma ideia de melhoria?',
    description: 'Escolha "Enviar sugestão" no mesmo botão para propor uma melhoria a qualquer momento, sem sair da tela.',
  },
];

interface NewRequestProps {
  user: Profile;
  onNavigate: (path: string) => void;
}

interface PurchaseItemState {
  /**
   * Id estável, gerado quando a linha nasce. Os anexos apontam para ele, então
   * ele não pode derivar da posição: índice escorrega assim que um item é
   * removido ou reordenado numa edição.
   */
  id: string;
  description: string;
  sap_code: string;
  status_geral?: string;
  /**
   * Texto técnico do catálogo SAP — vem junto quando o item é selecionado no
   * dropdown de busca ou autopreenchido pelo código. Não é enviado no
   * payload: é um dado do catálogo, não do item da solicitação; existe só
   * para o solicitante conferir a ficha técnica sem reabrir o dropdown.
   */
  technical_text?: string;
  /** Chips de estoque/RM/pedido — vêm junto com `technical_text`, mesmo motivo. */
  sinais?: SinalChip[];
  quantity: number | string;
  unit: string;
  brand: string;
  is_similar_allowed: boolean;
  is_generic?: boolean;
  /** Serviço: "Regularização de Serviço" — exige documento anexado. */
  regularizacao_servico?: boolean;
  /** Item de imobilizado (código SAP de 5 dígitos): confirmação do solicitante. */
  imobilizado_confirmado?: boolean;
  /** Item de imobilizado: solicitante já avisou a contabilidade. */
  contabilidade_avisada?: boolean;
  observation?: string;
  reference_link?: string;
  suggested_supplier: string;
  estimated_value: number;
  /** Compra direta: setor que vai receber o material (nome do cadastro de setores do RH). */
  setor_destinatario?: string;
  /**
   * Anexos já comprimidos, aguardando o submit para subir. Ficam presos ao item
   * (e não num mapa por índice à parte) para acompanharem naturalmente a
   * inclusão e a remoção de linhas. Não entram no rascunho: `Blob` não
   * sobrevive a `JSON.stringify` — ver `saveDraft`.
   */
  attachments?: PreparedAttachment[];
  /** Anexos reaproveitados do banco de imagens (já existem no Storage — ver Attachments.tsx). */
  reusedAttachments?: RequestAttachment[];
}

/* --------------------------------------------------------------------- */
/* Estilos de campo compartilhados nesta página                           */
/* --------------------------------------------------------------------- */

const fieldClass = 'w-full rounded-lg border py-2 px-3 text-sm transition-colors duration-150 focus:outline-2 focus:outline-offset-1';
const fieldStyle: React.CSSProperties = {
  borderColor: 'var(--hairline)',
  background: 'var(--surface-card)',
  color: 'var(--ink-primary)',
  outlineColor: 'var(--brand)',
};
const labelClass = 'text-sm font-bold block mb-1';
const labelStyle: React.CSSProperties = { color: 'var(--ink-secondary)' };

const itemVazio = (): PurchaseItemState => ({
  id: novoItemId(),
  description: '', sap_code: '', status_geral: undefined, technical_text: '', quantity: '', unit: '', brand: '',
  is_similar_allowed: true, is_generic: false, observation: '', reference_link: '',
  suggested_supplier: '', estimated_value: 0, setor_destinatario: '',
});

/**
 * Aviso do Book de EPIs no card do item: verde quando o EPI está no Book (o CA
 * já foi para a observação), âmbar quando é EPI fora do Book ou inativo.
 */
function AvisoBookEpi({ status }: { status?: StatusEpiMaterial }) {
  const situacao = situacaoEpi(status);
  if (!status || situacao === 'nao_epi') return null;
  if (situacao === 'no_book') {
    const cas = formatarCas(status.cas);
    return (
      <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/30">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <div className="text-[12px] text-emerald-900 dark:text-emerald-200">
          <p className="font-bold">EPI cadastrado no Book de EPIs</p>
          <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
            {status.descricao_book ? `${status.descricao_book}. ` : ''}
            {cas
              ? <>CA <span className="font-bold">{cas}</span> incluído na observação do item.</>
              : 'O Book não informa número de CA para este EPI.'}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
      <HardHat className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
      <div className="text-[12px] text-amber-900 dark:text-amber-200">
        <p className="font-bold">
          {situacao === 'book_inativo' ? 'EPI inativo no Book de EPIs' : 'EPI não cadastrado no Book de EPIs'}
        </p>
        <p className="text-[11px] text-amber-800 dark:text-amber-300">
          Entre em contato com a equipe de Segurança do Trabalho (SSMA) para validar o EPI e o CA antes da compra.
        </p>
      </div>
    </div>
  );
}

/** UN até PAC, em ordem alfabética visual — "M²"/"M³" lidos como "M2"/"M3". */
const UNIDADES = ['GAL', 'KG', 'L', 'M', 'M²', 'M³', 'PAC', 'UN'] as const;


const cardStyle: React.CSSProperties = {
  borderColor: 'var(--hairline)',
  background: 'var(--surface-card)',
  boxShadow: '0 1px 2px 0 rgb(0 0 0 / 0.04)',
};

/* Criticidade é gravidade, não identidade: usa a mesma escala de status
   reservada dos gráficos (bom → crítico), com o grau 1 fora da escala porque
   "posso aguardar" não é um estado bom nem ruim — é ausência de urgência. */
function criticalityToken(level: number): string {
  switch (level) {
    case 1: return 'var(--ink-muted)';
    case 2: return 'var(--status-good)';
    case 3: return 'var(--status-warning)';
    case 4: return 'var(--status-serious)';
    default: return 'var(--status-critical)';
  }
}

function criticalityIcon(level: number) {
  switch (level) {
    case 1: return Circle;
    case 2: return CheckCircle2;
    case 3: return AlertCircle;
    case 4: return AlertTriangle;
    default: return Siren;
  }
}

const SECTOR_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  'TI': Laptop2,
  'Facilities': Building2,
  'Manutenção': Wrench,
  'Suprimentos': ReceiptText,
  [NOME_SETOR_JURIDICO]: Scale,
};

export default function NewRequest({ user, onNavigate }: NewRequestProps) {
  const toast = useToast();
  const tour = usePageTour('nova-solicitacao', NOVA_SOLICITACAO_TOUR_STEPS.length);
  const [activeTab, setActiveTab] = useState<RequestType>('compra');
  const [itemParaRemover, setItemParaRemover] = useState<{ index: number; item: PurchaseItemState } | null>(null);
  const [confirmLimparRascunho, setConfirmLimparRascunho] = useState(false);
  const [confirmSolicitarCadastro, setConfirmSolicitarCadastro] = useState(false);
  // Item de compra sem código SAP: o envio para e pergunta se procura no catálogo ou abre o cadastro.
  const [itemSemCodigoSap, setItemSemCodigoSap] = useState<number | null>(null);
  const [confirmItensObsoletosEnvio, setConfirmItensObsoletosEnvio] = useState(false);
  // Depois de criar a solicitação de Cadastro SAP, um aviso segura o fluxo até
  // o usuário confirmar — é ele quem precisa abrir e ENVIAR o e-mail no Outlook
  // (o mailto: não manda sozinho, e sem esse e-mail o setor não recebe a demanda).
  const [avisoEmailCadastro, setAvisoEmailCadastro] = useState<
    { mailtoUrl: string; reqId: string; temAnexos: boolean } | null
  >(null);
  const [sectorId, setSectorId] = useState('');
  // Tipo de compra inicia nulo para exigir escolha explícita do usuário:
  const [tipoCompra, setTipoCompra] = useState<'Direta' | 'Estoque' | 'Serviço' | null>(null);
  // Compra Direta: solicitante sugere cadastrar os itens com estoque mínimo.
  const [sugereEstoqueMinimo, setSugereEstoqueMinimo] = useState(false);
  // Alinhamento prévio com o almoxarifado caso tipo de compra seja Estoque
  const [almoxarifadoAvisado, setAlmoxarifadoAvisado] = useState<boolean | null>(null);
  // Serviço não tem catálogo SAP para consultar neste momento: a descrição é
  // livre e o bloco de busca some inteiro em vez de oferecer um campo morto.
  const ehServico = tipoCompra === 'Serviço';
  // Sem valor padrão: criticidade é decisão do solicitante, não um "grau 3"
  // silencioso que ele nem percebeu que escolheu.
  const [criticality, setCriticality] = useState<number | null>(null);
  const [dataNecessidade, setDataNecessidade] = useState('');
  const [justificativa, setJustificativa] = useState('');

  // Memoizado: localDb.getSectors() lê e faz JSON.parse do localStorage a
  // cada chamada, devolvendo um array novo sempre. Sem isto, `sectors` vira
  // dependência "sempre diferente" do efeito de busca (abaixo) e o reexecuta
  // a cada render — inclusive os que o próprio efeito provoca ao terminar,
  // criando um loop de requisições repetidas à RPC enquanto o dropdown fica
  // aberto.
  const sectors = useMemo(() => localDb.getSectors(), []);

  // Setores destinatários da compra direta: o cadastro de setores do RH, o mesmo
  // da ASE. Só ativos; se a leitura falhar a lista fica vazia e o envio avisa.
  const [setoresDestino, setSetoresDestino] = useState<string[]>([]);
  useEffect(() => {
    let ativo = true;
    listarRhSetores()
      .then(lista => {
        if (ativo) setSetoresDestino(lista.filter(s => s.ativo).map(s => s.nome).sort((a, b) => a.localeCompare(b, 'pt-BR')));
      })
      .catch(err => console.warn('Falha ao carregar os setores destinatários:', err));
    return () => { ativo = false; };
  }, []);

  // Identifica se o solicitante é do Almoxarifado (setor id 2 ou nome Almoxarifado).
  // Usuários do Almoxarifado não precisam do aviso de alinhamento consigo mesmos.
  const ehUsuarioAlmoxarifado = useMemo(() => {
    const setorUser = sectors.find(s => s.id === user.sector_id);
    const nomeSetorUser = (setorUser?.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (user.sector_id === '2' || nomeSetorUser.includes('almoxarif')) {
      return true;
    }
    const setorForm = sectors.find(s => s.id === sectorId);
    const nomeSetorForm = (setorForm?.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (sectorId === '2' || nomeSetorForm.includes('almoxarif')) {
      return true;
    }
    return false;
  }, [user.sector_id, sectorId, sectors]);

  // Área SAP do setor selecionado, para o sinal "sua área já pediu" na busca
  // de material. Depende de `sectorId` (não da lista `sectors` inteira, que
  // fica congelada no mount acima) para não perder um sync de setores que
  // termine depois da montagem do componente.
  const areaUsuario = useMemo(
    () => localDb.getSectors().find(s => s.id === sectorId)?.sap_area_code ?? null,
    [sectorId],
  );

  // Repeated items for Purchase
  const [items, setItems] = useState<PurchaseItemState[]>([itemVazio()]);

  // Book de EPIs: situação de cada código SAP da solicitação. Item de EPI no
  // Book leva o CA para a observação; fora do Book, avisa para procurar a
  // Segurança do Trabalho. Nada bloqueia o envio.
  const [epiPorCodigo, setEpiPorCodigo] = useState<Map<string, StatusEpiMaterial>>(new Map());
  const epiConsultadosRef = useRef<Set<string>>(new Set());
  /** item.id → código cujo CA já foi para a observação (não reescreve se o usuário apagar). */
  const epiCaAplicadoRef = useRef<Map<string, string>>(new Map());
  /** Itens escolhidos agora (catálogo/vários itens) — só eles disparam toast. */
  const epiAvisarRef = useRef<Set<string>>(new Set());
  const chaveCodigosSap = [...new Set(items.map(it => chaveCodigoSapEpi(it.sap_code)).filter(Boolean))].sort().join(',');

  useEffect(() => {
    const novos = chaveCodigosSap.split(',').filter(c => c && !epiConsultadosRef.current.has(c));
    if (!novos.length) return;
    novos.forEach(c => epiConsultadosRef.current.add(c));
    buscarStatusEpiMateriais(novos)
      .then(resultado => {
        if (!resultado.size) return;
        setEpiPorCodigo(prev => new Map([...prev, ...resultado]));
      })
      .catch(erro => {
        // Consulta de apoio: se falhar, a compra segue sem o aviso.
        console.error('Falha ao consultar o Book de EPIs:', erro);
        novos.forEach(c => epiConsultadosRef.current.delete(c));
      });
  }, [chaveCodigosSap]);

  // Catálogo do Almoxarifado (FRM.ALM-0016): fotos cadastradas dos materiais consumíveis
  const [catalogoPorCodigo, setCatalogoPorCodigo] = useState<Map<string, CatalogoItem>>(new Map());
  const catalogoConsultadosRef = useRef<Set<string>>(new Set());
  const [zoomFotoCatalogo, setZoomFotoCatalogo] = useState<{ url: string; titulo: string; codigo: string } | null>(null);

  useEffect(() => {
    const codigosLimpos = items
      .map(it => it.sap_code?.trim())
      .filter((c): c is string => Boolean(c) && !catalogoConsultadosRef.current.has(c));

    if (codigosLimpos.length === 0) return;
    codigosLimpos.forEach(c => catalogoConsultadosRef.current.add(c));

    buscarFotosCatalogoPorCodigosSap(codigosLimpos)
      .then(resultado => {
        if (!resultado.size) return;
        setCatalogoPorCodigo(prev => new Map([...prev, ...resultado]));
      })
      .catch(erro => {
        console.warn('Falha ao consultar fotos do catálogo do almoxarifado:', erro);
        codigosLimpos.forEach(c => catalogoConsultadosRef.current.delete(c));
      });
  }, [items]);

  const vincularFotoCatalogoAoItem = (itemIndex: number, itemCat: CatalogoItem) => {
    try {
      const anexo = converterItemCatalogoEmAnexo(itemCat);
      const itemAtual = items[itemIndex];
      const jaTem = (itemAtual.reusedAttachments || []).some(
        a => a.storage_path === anexo.storage_path || a.url === anexo.url
      );
      if (!jaTem) {
        handleItemChange(itemIndex, 'reusedAttachments', [...(itemAtual.reusedAttachments || []), anexo]);
        toast.success(`Foto do material ${itemCat.codigo_sap} vinculada aos anexos da solicitação.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao vincular foto do catálogo.');
    }
  };

  useEffect(() => {
    const patches = new Map<string, string>();
    for (const it of items) {
      const codigo = chaveCodigoSapEpi(it.sap_code);
      const status = codigo ? epiPorCodigo.get(codigo) : undefined;
      if (!codigo || !status) continue;
      const situacao = situacaoEpi(status);

      if (epiAvisarRef.current.has(it.id)) {
        epiAvisarRef.current.delete(it.id);
        const nome = it.description || codigo;
        if (situacao === 'fora_do_book') {
          toast.warning(`${nome}: EPI não cadastrado no Book de EPIs. Entre em contato com a equipe de Segurança do Trabalho.`);
        } else if (situacao === 'book_inativo') {
          toast.warning(`${nome}: EPI inativo no Book de EPIs. Confirme com a equipe de Segurança do Trabalho.`);
        } else if (situacao === 'no_book') {
          const cas = formatarCas(status.cas);
          toast.success(`${nome}: cadastrado no Book de EPIs${cas ? ` — CA ${cas} incluído na observação` : ''}.`);
        }
      }

      if (situacao === 'no_book' && epiCaAplicadoRef.current.get(it.id) !== codigo) {
        epiCaAplicadoRef.current.set(it.id, codigo);
        const observacao = aplicarCaNaObservacao(it.observation, status.cas);
        if (observacao !== (it.observation || '')) patches.set(it.id, observacao);
      }
    }
    if (patches.size) {
      setItems(prev => prev.map(it => (patches.has(it.id) ? { ...it, observation: patches.get(it.id)! } : it)));
    }
  }, [items, epiPorCodigo]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Item cujo modal de busca no catálogo está aberto, ou null. */
  const [buscaModalIndex, setBuscaModalIndex] = useState<number | null>(null);

  // "Vários itens": campo para colar uma lista de códigos SAP e adicionar todos
  // de uma vez, cada um já resolvido no catálogo (descrição, unidade, sinais).
  const [colarVariosAberto, setColarVariosAberto] = useState(false);
  const [codigosColados, setCodigosColados] = useState('');
  const [adicionandoVarios, setAdicionandoVarios] = useState(false);

  // Specific for SAP registration
  const [registrationType, setRegistrationType] = useState<'Item' | 'Fornecedor'>('Item');
  const [sapFornecedorOperacao, setSapFornecedorOperacao] = useState<'novo' | 'atualizacao'>('novo');
  const [sapVendorCode, setSapVendorCode] = useState('');
  const [sapRegName, setSapRegName] = useState('');
  const [sapRegSpecs, setSapRegSpecs] = useState('');
  const [sapRegBrand, setSapRegBrand] = useState('');
  const [sapRegVendorInfo, setSapRegVendorInfo] = useState(''); // CNPJ / Site or vendor suggestion
  // Consulta de CNPJ (novo fornecedor): busca em base pública, regime a
  // confirmar e — quando MEI — CPF do titular. Ver src/lib/cnpjLookup.ts.
  const [sapCnpjBuscando, setSapCnpjBuscando] = useState(false);
  const [sapCnpjErro, setSapCnpjErro] = useState('');
  const [sapCnpjInfo, setSapCnpjInfo] = useState<CnpjInfo | null>(null);
  const [sapRegimeTributario, setSapRegimeTributario] = useState('');
  const [sapMeiCpf, setSapMeiCpf] = useState('');
  const [sapRepresentanteNome, setSapRepresentanteNome] = useState('');
  const [sapRepresentanteCargo, setSapRepresentanteCargo] = useState('');
  const [sapRepresentanteTelefone, setSapRepresentanteTelefone] = useState('');
  const [sapRepresentanteEmail, setSapRepresentanteEmail] = useState('');
  // Cadastro SAP não tem itens, então os anexos se prendem à solicitação. Fora
  // do rascunho pelo mesmo motivo dos anexos de item (Blob não serializa).
  const [sapAttachments, setSapAttachments] = useState<PreparedAttachment[]>([]);

  // Specific for Helpdesk Chamados
  const [chamadoSectorId, setChamadoSectorId] = useState(''); // Setor solicitante — sem pré-seleção
  const [helpdeskSectorId, setHelpdeskSectorId] = useState(''); // E.g., '9' for TI, '3' for Facilities
  const [helpdeskCategory, setHelpdeskCategory] = useState('');
  const [helpdeskLocal, setHelpdeskLocal] = useState('');
  // Campos fixos do chamado de TI (Pasta de Rede, Conta e E-mail) — ver lib/chamadoTi.
  const [dadosTi, setDadosTi] = useState<DadosChamadoTi>({});
  // Específicos do destino Jurídico
  const [juridicoTitulo, setJuridicoTitulo] = useState('');
  const [juridicoTipoContrato, setJuridicoTipoContrato] = useState('');
  const [juridicoFornecedor, setJuridicoFornecedor] = useState('');
  // Específico do destino Suprimentos: texto da planilha de pendências colado
  // pelo solicitante, interpretado em linhas de NF na prévia e no envio.
  const [pendenciasTexto, setPendenciasTexto] = useState('');
  // Observação livre + classificação da demanda (para análise de causas).
  const [pendObservacao, setPendObservacao] = useState('');
  const [pendCausa, setPendCausa] = useState('');
  const [pendResponsavel, setPendResponsavel] = useState('');
  const [pendImpacto, setPendImpacto] = useState('');
  const [pendRecorrencia, setPendRecorrencia] = useState('');
  // Específicos da categoria "Ajuste de Pedido" (destino Suprimentos).
  const [ajusteDemanda, setAjusteDemanda] = useState('');
  const [ajusteNf, setAjusteNf] = useState('');
  const [ajustePedido, setAjustePedido] = useState('');
  const [ajusteFornecedor, setAjusteFornecedor] = useState('');
  const [ajusteComprador, setAjusteComprador] = useState(''); // opcional
  // Imagens comprimidas; fora do rascunho (Blob não serializa), como sapAttachments.
  const [ajusteImagens, setAjusteImagens] = useState<PreparedAttachment[]>([]);

  // States
  const [uploadProgress, setUploadProgress] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<'saved' | 'saving' | 'idle'>('idle');

  // Lista de compradores (grupo_compras/nome_comprador). Serve ao seletor
  // opcional do "Ajuste de Pedido"; a solicitação de compra não escolhe mais
  // comprador responsável — ver `comprador_id` no payload.
  const [compradoresList, setCompradoresList] = useState<{ grupo_compras: string; nome_comprador: string }[]>([]);
  useEffect(() => {
    supabase.from('sup_compradores').select('*').order('nome_comprador').then(({ data, error }) => {
      if (error || !data || data.length === 0) {
        setCompradoresList(localDb.getCompradores());
        return;
      }
      setCompradoresList(data);
    });
  }, []);

  // Categorias do chamado de Facilities: cadastro editável em
  // "Facilities > Lista de Serviços" (`fac_servicos`). Enquanto a consulta não
  // volta — e se ela falhar —, vale a lista padrão, para o select nunca ficar
  // vazio no meio de uma abertura de chamado.
  const [servicosFacilities, setServicosFacilities] = useState<string[]>(SERVICOS_FACILITIES_PADRAO);
  useEffect(() => {
    listarNomesServicosFacilities().then(setServicosFacilities);
  }, []);

  // Nomes de comprador únicos, para o seletor opcional do "Ajuste de Pedido".
  const compradorNomes = Array.from(
    new Set(compradoresList.map(c => c.nome_comprador).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, 'pt-BR'));

  // Modo edição: `?editar=<id>` carrega uma solicitação já existente neste
  // mesmo formulário. Enquanto ele estiver ativo, o rascunho automático fica
  // fora do caminho — ver `saveDraft`.
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [carregandoEdicao, setCarregandoEdicao] = useState(true);
  const editLoadedRef = useRef(false);
  const draftLoadedRef = useRef(false);

  useEffect(() => {
    if (editLoadedRef.current) return;
    const params = new URLSearchParams(window.location.hash.split('?')[1]);
    const alvo = params.get('editar');
    if (!alvo) {
      setCarregandoEdicao(false);
      return;
    }
    editLoadedRef.current = true;

    const req = localDb.getRequests().find(r => r.id === alvo);
    if (!req || !podeEditar(req, user)) {
      onNavigate('/solicitacoes?escopo=minhas');
      return;
    }

    setEditandoId(req.id);
    setActiveTab(req.type);
    setCriticality(req.criticality);
    setSectorId(req.solicitante_sector_id || '');
    setJustificativa(req.justificativa || '');
    if (req.tipo_compra) setTipoCompra(req.tipo_compra);
    if (req.data_necessidade) setDataNecessidade(req.data_necessidade);
    if (req.registration_type) setRegistrationType(req.registration_type);
    if (req.fornecedor_operacao) setSapFornecedorOperacao(req.fornecedor_operacao);
    if (req.codigo_fornecedor_sap) setSapVendorCode(req.codigo_fornecedor_sap);
    if (req.type === 'cadastro_sap' && req.justificativa) {
      // Ao criar, Nome/Specs/Justificativa são compostos num único texto (ver
      // handleSubmit) porque o Request não tem campos próprios pra eles. Ao
      // editar, faz o parse reverso pra não deixar os campos em branco.
      const partes = separarJustificativaCadastroSap(req.justificativa);
      if (partes.tipo === 'item') {
        setSapRegName(partes.nome);
        setSapRegSpecs(partes.specs);
        setJustificativa(partes.justificativa);
      } else if (partes.tipo === 'atualizacao') {
        setSapFornecedorOperacao('atualizacao');
        if (!req.codigo_fornecedor_sap) setSapVendorCode(partes.codigoFornecedor);
        setSapRegName(partes.nome);
        setJustificativa(partes.justificativa);
      } else if (partes.tipo === 'fornecedor') {
        setSapRegName(partes.nome);
        if (partes.cnpj) setSapRegBrand(partes.cnpj);
        if (partes.regime) setSapRegimeTributario(partes.regime);
        if (partes.cpfMei) setSapMeiCpf(partes.cpfMei);
        setJustificativa(partes.justificativa);
      }
      if (req.brand) setSapRegBrand(req.brand);
      if (req.suggested_supplier) setSapRegVendorInfo(req.suggested_supplier);
      if (req.representante_nome) setSapRepresentanteNome(req.representante_nome);
      if (req.representante_cargo) setSapRepresentanteCargo(req.representante_cargo);
      if (req.representante_telefone) setSapRepresentanteTelefone(req.representante_telefone);
      if (req.representante_email) setSapRepresentanteEmail(req.representante_email);
    }
    if (req.target_sector_id) setHelpdeskSectorId(req.target_sector_id);
    if (req.category_id) setHelpdeskCategory(req.category_id);
    if (req.local) setHelpdeskLocal(req.local);
    if (req.type === 'chamado' && req.target_sector_id === SETOR_TI_ID && req.category_id) {
      const { dados, descricao } = separarJustificativaTi(req.category_id, req.justificativa || '');
      setDadosTi(dados);
      setJustificativa(descricao);
    }
    if (req.titulo) setJuridicoTitulo(req.titulo);
    if (req.contrato_tipo) setJuridicoTipoContrato(req.contrato_tipo);
    if (req.fornecedor_terceiro) setJuridicoFornecedor(req.fornecedor_terceiro);
    if (req.solicitante_sector_id) setChamadoSectorId(req.solicitante_sector_id);

    const itensExistentes = localDb.getRequestItems(req.id);
    if (itensExistentes.length > 0) {
      setSugereEstoqueMinimo(itensExistentes.some(it => it.sugere_estoque_minimo));
      // O id vem do banco e é preservado: é o que mantém os anexos colados ao
      // item certo depois de salvar.
      setItems(itensExistentes.map(it => ({
        id: it.id,
        description: it.description,
        sap_code: it.sap_code || '',
        quantity: it.quantity,
        unit: it.unit,
        brand: it.brand || '',
        is_similar_allowed: it.is_similar_allowed ?? true,
        is_generic: it.is_generic || false,
        regularizacao_servico: it.regularizacao_servico || false,
        imobilizado_confirmado: temMarcaImobilizado(it.observation),
        contabilidade_avisada: temMarcaImobilizado(it.observation),
        observation: it.observation || '',
        reference_link: it.reference_link || '',
        suggested_supplier: it.suggested_supplier || '',
        estimated_value: it.estimated_value || 0,
        setor_destinatario: it.setor_destinatario || '',
      })));
    }

    setCarregandoEdicao(false);
  }, [user.id, onNavigate]);

  // Abre o tour sozinho na primeira visita — só para quem está criando uma
  // solicitação nova, nunca durante uma edição (o fluxo e o foco são outros).
  useEffect(() => {
    tour.autoOpenWhenReady(!carregandoEdicao && !editandoId);
  }, [carregandoEdicao, editandoId, tour.autoOpenWhenReady]);

  // Load draft if exists (executa estritamente uma única vez no carregamento inicial)
  useEffect(() => {
    // Em modo edição o rascunho não entra: sobrescreveria os dados da
    // solicitação real que acabou de ser carregada.
    if (carregandoEdicao || editandoId) return;
    if (draftLoadedRef.current) return;
    draftLoadedRef.current = true;

    const draftKey = `sisten_draft_${user.id}`;
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.activeTab) setActiveTab(parsed.activeTab);
        if (parsed.sectorId) setSectorId(parsed.sectorId);
        if (parsed.tipoCompra) setTipoCompra(parsed.tipoCompra);
        if (parsed.almoxarifadoAvisado !== undefined) setAlmoxarifadoAvisado(parsed.almoxarifadoAvisado);
        if (parsed.criticality !== undefined && parsed.criticality !== null) setCriticality(parsed.criticality);
        if (parsed.dataNecessidade) setDataNecessidade(parsed.dataNecessidade);
        if (parsed.justificativa) setJustificativa(parsed.justificativa);
        // Rascunho salvo antes do id estável de item não traz `id`; sem este
        // preenchimento o item iria para o banco sem identidade e o anexo
        // perderia a que se prender.
        if (parsed.items && Array.isArray(parsed.items) && parsed.items.length > 0) {
          setItems(parsed.items.map((it: PurchaseItemState) => ({
            ...it,
            id: it.id || novoItemId(),
          })));
        }
        if (parsed.registrationType) setRegistrationType(parsed.registrationType);
        if (parsed.sapFornecedorOperacao) setSapFornecedorOperacao(parsed.sapFornecedorOperacao);
        if (parsed.sapVendorCode) setSapVendorCode(parsed.sapVendorCode);
        if (parsed.sapRegName) setSapRegName(parsed.sapRegName);
        if (parsed.sapRegSpecs) setSapRegSpecs(parsed.sapRegSpecs);
        if (parsed.sapRegBrand) setSapRegBrand(parsed.sapRegBrand);
        if (parsed.sapRegVendorInfo) setSapRegVendorInfo(parsed.sapRegVendorInfo);
        if (parsed.sapRegimeTributario) setSapRegimeTributario(parsed.sapRegimeTributario);
        if (parsed.sapMeiCpf) setSapMeiCpf(parsed.sapMeiCpf);
        if (parsed.sapRepresentanteNome) setSapRepresentanteNome(parsed.sapRepresentanteNome);
        if (parsed.sapRepresentanteCargo) setSapRepresentanteCargo(parsed.sapRepresentanteCargo);
        if (parsed.sapRepresentanteTelefone) setSapRepresentanteTelefone(parsed.sapRepresentanteTelefone);
        if (parsed.sapRepresentanteEmail) setSapRepresentanteEmail(parsed.sapRepresentanteEmail);
        if (parsed.chamadoSectorId) setChamadoSectorId(parsed.chamadoSectorId);
        if (parsed.helpdeskSectorId) {
          setHelpdeskSectorId(parsed.helpdeskSectorId);
        } else {
          const supportSectors = sectors.filter(s => s.helpdesk_enabled);
          if (supportSectors.length > 0) setHelpdeskSectorId(supportSectors[0].id);
        }
        if (parsed.helpdeskCategory) setHelpdeskCategory(parsed.helpdeskCategory);
        if (parsed.helpdeskLocal) setHelpdeskLocal(parsed.helpdeskLocal);
        if (parsed.dadosTi && typeof parsed.dadosTi === 'object') setDadosTi(parsed.dadosTi);
        if (parsed.juridicoTitulo) setJuridicoTitulo(parsed.juridicoTitulo);
        if (parsed.juridicoTipoContrato) setJuridicoTipoContrato(parsed.juridicoTipoContrato);
        if (parsed.juridicoFornecedor) setJuridicoFornecedor(parsed.juridicoFornecedor);
        if (parsed.pendenciasTexto) setPendenciasTexto(parsed.pendenciasTexto);
        if (parsed.pendObservacao) setPendObservacao(parsed.pendObservacao);
        if (parsed.pendCausa) setPendCausa(parsed.pendCausa);
        if (parsed.pendResponsavel) setPendResponsavel(parsed.pendResponsavel);
        if (parsed.pendImpacto) setPendImpacto(parsed.pendImpacto);
        if (parsed.pendRecorrencia) setPendRecorrencia(parsed.pendRecorrencia);
        if (parsed.ajusteDemanda) setAjusteDemanda(parsed.ajusteDemanda);
        if (parsed.ajusteNf) setAjusteNf(parsed.ajusteNf);
        if (parsed.ajustePedido) setAjustePedido(parsed.ajustePedido);
        if (parsed.ajusteFornecedor) setAjusteFornecedor(parsed.ajusteFornecedor);
        if (parsed.ajusteComprador) setAjusteComprador(parsed.ajusteComprador);
      } catch (err) {
        console.error('Error loading draft', err);
      }
    } else {
      // Se não há rascunho anterior, define o setor de helpdesk padrão
      const supportSectors = sectors.filter(s => s.helpdesk_enabled);
      if (supportSectors.length > 0) {
        setHelpdeskSectorId(supportSectors[0].id);
      }
    }
  }, [user.id, carregandoEdicao, editandoId, sectors]);

  // Draft autosave com debounce ao alterar campos + intervalo periódico de garantia
  useEffect(() => {
    if (!draftLoadedRef.current || editandoId) return;

    const timeout = setTimeout(() => {
      saveDraft();
    }, 1200);

    return () => clearTimeout(timeout);
  }, [
    activeTab, sectorId, tipoCompra, almoxarifadoAvisado, criticality, dataNecessidade, justificativa,
    items, registrationType, sapFornecedorOperacao, sapVendorCode, sapRegName, sapRegSpecs, sapRegBrand, sapRegVendorInfo,
    sapRegimeTributario, sapMeiCpf,
    sapRepresentanteNome, sapRepresentanteCargo, sapRepresentanteTelefone, sapRepresentanteEmail,
    chamadoSectorId, helpdeskSectorId, helpdeskCategory, helpdeskLocal, dadosTi,
    juridicoTitulo, juridicoTipoContrato, juridicoFornecedor, pendenciasTexto,
    pendObservacao, pendCausa, pendResponsavel, pendImpacto, pendRecorrencia,
    ajusteDemanda, ajusteNf, ajustePedido, ajusteFornecedor, ajusteComprador,
  ]);

  const saveDraft = () => {
    // O rascunho pertence a uma solicitação sendo criada. Salvá-lo durante a
    // edição de uma solicitação real sobrescreveria o rascunho que o usuário
    // talvez estivesse montando em paralelo.
    if (editandoId) return;

    setAutosaveStatus('saving');
    const draftData = {
      activeTab, sectorId, tipoCompra, almoxarifadoAvisado, criticality, dataNecessidade, justificativa,
      // Anexos ficam de fora: `Blob` vira `{}` no JSON e `previewUrl` vira um
      // object URL morto, o que reencheria o rascunho de chips quebrados.
      items: items.map(({ attachments, ...resto }) => resto),
      registrationType, sapFornecedorOperacao, sapVendorCode, sapRegName, sapRegSpecs, sapRegBrand, sapRegVendorInfo,
      sapRegimeTributario, sapMeiCpf,
      sapRepresentanteNome, sapRepresentanteCargo, sapRepresentanteTelefone, sapRepresentanteEmail,
      chamadoSectorId, helpdeskSectorId, helpdeskCategory, helpdeskLocal, dadosTi,
      juridicoTitulo, juridicoTipoContrato, juridicoFornecedor, pendenciasTexto,
    pendObservacao, pendCausa, pendResponsavel, pendImpacto, pendRecorrencia,
      ajusteDemanda, ajusteNf, ajustePedido, ajusteFornecedor, ajusteComprador,
    };
    localStorage.setItem(`sisten_draft_${user.id}`, JSON.stringify(draftData));
    setTimeout(() => setAutosaveStatus('saved'), 600);
  };

  const clearDraft = () => {
    localStorage.removeItem(`sisten_draft_${user.id}`);
  };

  const handleResetForm = () => {
    if (editandoId) return;
    setConfirmLimparRascunho(true);
  };

  const confirmarResetForm = () => {
    setConfirmLimparRascunho(false);
    clearDraft();
    draftLoadedRef.current = true;
    setActiveTab('compra');
    setSectorId('');
    setTipoCompra(null);
    setSugereEstoqueMinimo(false);
    setAlmoxarifadoAvisado(null);
    setCriticality(null);
    setDataNecessidade('');
    setJustificativa('');
    setItems([itemVazio()]);
    setRegistrationType('Item');
    setSapFornecedorOperacao('novo');
    setSapVendorCode('');
    setSapRegName('');
    setSapRegSpecs('');
    setSapRegBrand('');
    setSapRegVendorInfo('');
    setSapCnpjErro('');
    setSapCnpjInfo(null);
    setSapRegimeTributario('');
    setSapMeiCpf('');
    setSapRepresentanteNome('');
    setSapRepresentanteCargo('');
    setSapRepresentanteTelefone('');
    setSapRepresentanteEmail('');
    setSapAttachments([]);
    setChamadoSectorId('');
    const supportSectors = sectors.filter(s => s.helpdesk_enabled);
    setHelpdeskSectorId(supportSectors.length > 0 ? supportSectors[0].id : '');
    setHelpdeskCategory('');
    setHelpdeskLocal('');
    setDadosTi({});
    setJuridicoTitulo('');
    setJuridicoTipoContrato('');
    setJuridicoFornecedor('');
    setPendenciasTexto('');
    setPendObservacao('');
    setPendCausa('');
    setPendResponsavel('');
    setPendImpacto('');
    setPendRecorrencia('');
    setAjusteDemanda('');
    setAjusteNf('');
    setAjustePedido('');
    setAjusteFornecedor('');
    setAjusteComprador('');
    setAjusteImagens([]);
    setBuscaModalIndex(null);
    setAutosaveStatus('idle');

    toast.info('Formulário reiniciado e rascunho apagado.');
  };

  /** Atualiza um item pelo índice, sem passar pelo `handleItemChange`. */
  const patchItem = (index: number, patch: Partial<PurchaseItemState>) => {
    setItems(prev => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  };

  /** Escolha de um material — vem da janela do catálogo. */
  const selecionarMaterial = (index: number, mat: MaterialResultado, chips: SinalChip[]) => {
    // Unidade vem do cadastro do material no catálogo SAP e fica travada: quem
    // abre a compra não escolhe unidade, herda a que o item já tem no SAP.
    const itemAtual = items[index];
    if (itemAtual) epiAvisarRef.current.add(itemAtual.id);
    const ehGen = Boolean(itemAtual?.is_generic);
    patchItem(index, {
      description: ehGen && itemAtual?.description?.trim()
        ? itemAtual.description.toUpperCase()
        : mat.description.toUpperCase(),
      sap_code: mat.materialCode,
      status_geral: mat.statusGeral || undefined,
      unit: mat.unit || itemAtual?.unit || '',
      technical_text: mat.technicalText || '',
      sinais: chips,
    });
  };

  /** Descarta o material escolhido e volta o item ao estado de busca. */
  const trocarMaterial = (index: number) => {
    const itemAtual = items[index];
    if (itemAtual) epiCaAplicadoRef.current.delete(itemAtual.id);
    patchItem(index, {
      observation: removerCaDaObservacao(itemAtual?.observation),
      sap_code: '',
      status_geral: undefined,
      description: itemAtual?.is_generic ? itemAtual.description : '',
      unit: '',
      technical_text: '',
      sinais: [],
    });
  };

  /**
   * Material que não existe no catálogo não vira texto livre na compra: vira
   * pedido de cadastro. Leva o usuário para o canal "Cadastro SAP" com o
   * mesmo formulário aberto — o rascunho da compra continua guardado no
   * estado, então dá para voltar depois que o item existir.
   */
  const solicitarCadastroSap = (_index: number) => {
    setConfirmSolicitarCadastro(true);
  };

  const confirmarSolicitarCadastro = () => {
    setConfirmSolicitarCadastro(false);
    setRegistrationType('Item');
    setActiveTab('cadastro_sap');
    setCriticality(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Novo item nasce no topo: a linha vazia fica sempre à vista em cima e as já
  // preenchidas descem, em vez de o usuário ter que rolar até o fim da lista.
  const handleAddItem = () => {
    setItems(prev => [itemVazio(), ...prev]);
  };

  /** Normaliza um código SAP para comparar (sem zeros à esquerda, sem espaços). */
  const chaveCodigoSap = (c: string) => (c || '').trim().replace(/^0+/, '');

  /**
   * "Vários itens": o usuário cola uma lista de códigos SAP (um por linha,
   * vírgula, ponto e vírgula ou espaço) e cada um vira uma linha já resolvida
   * no catálogo. Códigos não encontrados são reportados e nada é inventado —
   * material fora do catálogo continua sendo caso de Cadastro SAP.
   */
  const handleAdicionarVariosItens = async () => {
    const codigos = Array.from(new Set(
      codigosColados
        .split(/[\s,;]+/)
        .map(c => c.trim())
        .filter(Boolean),
    )).slice(0, 50);

    if (codigos.length === 0) {
      toast.info('Cole ao menos um código SAP.');
      return;
    }

    setAdicionandoVarios(true);
    try {
      const novos: PurchaseItemState[] = [];
      const inativos: string[] = [];
      const naoEncontrados: string[] = [];

      for (const codigo of codigos) {
        if (ehCodigoSapInativo(codigo)) {
          inativos.push(codigo);
          continue;
        }

        try {
          const achados = await buscarMateriais(codigo, { limite: 5 });
          const mat = achados.find(m => chaveCodigoSap(m.materialCode) === chaveCodigoSap(codigo)) || null;
          if (!mat) {
            naoEncontrados.push(codigo);
            continue;
          }
          const novo = itemVazio();
          epiAvisarRef.current.add(novo.id);
          novos.push({
            ...novo,
            description: mat.description.toUpperCase(),
            sap_code: mat.materialCode,
            status_geral: mat.statusGeral || undefined,
            unit: mat.unit || '',
            technical_text: mat.technicalText || '',
            sinais: resumoSinais(mat),
          });
        } catch {
          naoEncontrados.push(codigo);
        }
      }

      if (novos.length > 0) {
        // Descarta a linha inicial ainda intocada — senão fica uma vazia órfã no topo.
        setItems(prev => {
          const semVaziaInicial = prev.length === 1 && !prev[0].description.trim() && !prev[0].sap_code
            ? []
            : prev;
          return [...novos, ...semVaziaInicial];
        });
      }

      if (inativos.length > 0) {
        toast.warning(`Códigos inativos no SAP ignorados (iniciam com 9 ou letras): ${inativos.join(', ')}.`);
      }

      if (novos.length > 0 && naoEncontrados.length === 0) {
        toast.success(`${novos.length} ${novos.length === 1 ? 'item adicionado' : 'itens adicionados'}.`);
      } else if (novos.length > 0) {
        toast.warning(
          `${novos.length} ${novos.length === 1 ? 'item adicionado' : 'itens adicionados'}. ` +
          `Sem correspondência no catálogo: ${naoEncontrados.join(', ')}.`,
        );
      } else if (inativos.length === 0) {
        toast.error(`Nenhum código foi encontrado no catálogo: ${naoEncontrados.join(', ')}.`);
      }

      if (novos.length > 0) {
        setCodigosColados('');
        setColarVariosAberto(false);
      }
    } finally {
      setAdicionandoVarios(false);
    }
  };

  const handleRemoveItem = (index: number) => {
    if (items.length > 1) {
      setItemParaRemover({ index, item: items[index] });
    }
  };

  const confirmarRemoverItem = () => {
    if (!itemParaRemover) return;
    const { index, item } = itemParaRemover;
    setItems(prev => prev.filter((_, i) => i !== index));
    setItemParaRemover(null);
    toast.undo(
      `Item #${index + 1} removido da solicitação.`,
      () => {
        setItems(prev => {
          const proximo = [...prev];
          proximo.splice(index, 0, item);
          return proximo;
        });
        toast.info(`Item #${index + 1} restaurado.`);
      },
      6000
    );
  };

  const handleItemChange = (index: number, key: keyof PurchaseItemState, val: any) => {
    const updated = [...items];
    const current = updated[index];
    let valorFinal = val;
    if (current?.is_generic) {
      if (key === 'attachments' && Array.isArray(val)) {
        valorFinal = val.map((att: PreparedAttachment) => ({ ...att, name: 'Uso Genérico' }));
      } else if (key === 'reusedAttachments' && Array.isArray(val)) {
        valorFinal = val.map((att: RequestAttachment) => ({ ...att, name: 'Uso Genérico' }));
      }
    }
    updated[index] = {
      ...current,
      [key]: valorFinal
    };
    setItems(updated);
  };

  // Criticality selector details
  const getCriticalityCards = () => {
    if (activeTab === 'chamado') {
      return [
        { level: 1, label: 'Melhoria ou dúvida. Sem impacto no trabalho.' },
        { level: 2, label: 'Incômodo contornável. Consigo trabalhar normalmente.' },
        { level: 3, label: 'Impacto parcial. Parte do meu trabalho está travada.' },
        { level: 4, label: 'Impacto severo. Não consigo executar minha função.' },
        { level: 5, label: 'Parada de setor ou risco de segurança. Vários afetados.' }
      ];
    } else {
      return [
        { level: 1, label: 'Posso aguardar. Demanda planejada, sem pressão de prazo.' },
        { level: 2, label: 'Tem prazo, mas há fôlego. Preciso em 2–4 semanas.' },
        { level: 3, label: 'Começa a apertar. Preciso em 1–2 semanas.' },
        { level: 4, label: 'Situação crítica. Preciso em menos de 7 dias.' },
        { level: 5, label: 'Produção parada ou risco de segurança. Preciso imediatamente.' }
      ];
    }
  };

  const getHelpdeskCategories = (secId: string) => {
    if (secId === SETOR_TI_ID) { // TI
      return [...CATEGORIAS_TI];
    } else if (secId === '3') { // Facilities
      return servicosFacilities;
    } else if (isJuridicoSector(sectors.find(s => s.id === secId))) {
      return [...TIPOS_CHAMADO_JURIDICO];
    } else if (isSuprimentosSector(sectors.find(s => s.id === secId))) {
      return [...CATEGORIAS_SUPRIMENTOS];
    } else { // Manutenção / Others
      return ['Elétrica', 'Hidráulica', 'Climatização', 'Equipamento', 'Outro'];
    }
  };

  const isDestinoJuridico = isJuridicoSector(sectors.find(s => s.id === helpdeskSectorId));
  const isDestinoTi = helpdeskSectorId === SETOR_TI_ID;
  // "Assinatura de Documento": só encaminha um documento já fechado — tipo de
  // contrato, fornecedor/terceiro e descrição ficam opcionais.
  const isJuridicoAssinatura = isDestinoJuridico && helpdeskCategory === CHAMADO_JURIDICO_ASSINATURA_DOCUMENTO;
  const isDestinoSuprimentos = isSuprimentosSector(sectors.find(s => s.id === helpdeskSectorId));
  // Categorias do destino Suprimentos.
  const isSupPendencia = isDestinoSuprimentos && helpdeskCategory === CATEGORIA_PENDENCIA_PROCESSAMENTO;
  const isAjustePedido = isDestinoSuprimentos && helpdeskCategory === CATEGORIA_AJUSTE_PEDIDO;

  // Prévia das notas reconhecidas no texto colado (categoria "Pendência de Processamento").
  const pendenciasParse = useMemo(
    () => parseColagemPlanilha(pendenciasTexto),
    [pendenciasTexto],
  );
  // Comprador de cada PO colado (lançamentos SAP): sai de quem colocou o PO,
  // não da coluna COMPRADOR da planilha. O gatilho no banco aplica a mesma regra.
  const [compradoresPo, setCompradoresPo] = useState<Map<string, CompradorDoPo>>(new Map());
  const [buscandoCompradores, setBuscandoCompradores] = useState(false);
  const posColados = isSupPendencia && pendenciasParse.modelo === 'documento'
    ? [...new Set(pendenciasParse.linhas.map(l => l.documento_compras.trim()).filter(Boolean))].sort().join('|')
    : '';
  useEffect(() => {
    if (!posColados) { setCompradoresPo(new Map()); return; }
    let vivo = true;
    setBuscandoCompradores(true);
    const t = setTimeout(() => {
      compradoresDosPos(posColados.split('|'))
        .then(m => { if (vivo) setCompradoresPo(m); })
        .finally(() => { if (vivo) setBuscandoCompradores(false); });
    }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [posColados]);
  const linhasPendencia = useMemo(
    () => aplicarCompradoresDoPo(pendenciasParse.linhas, compradoresPo),
    [pendenciasParse.linhas, compradoresPo],
  );

  const pendenciasProntas = isSupPendencia
    && pendenciasParse.linhas.length > 0
    && pendenciasParse.erros.length === 0
    && pendCausa !== '';
  const ajustePronto = isAjustePedido
    && ajusteDemanda.trim() !== ''
    && ajusteNf.trim() !== ''
    && ajustePedido.trim() !== ''
    && ajusteFornecedor.trim() !== ''
    && ajusteImagens.length > 0
    && pendCausa !== '';
  /** O envio deste chamado Suprimentos está bloqueado por falta de dados? */
  const suprimentosBloqueado = isDestinoSuprimentos && !pendenciasProntas && !ajustePronto;

  /** Bloco "Classificação da demanda" — reaproveitado por Pendência e Ajuste. */
  const renderClassificacao = (incluirObservacao: boolean) => (
    <div className="rounded-lg border p-4 space-y-3" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}>
      <p className="text-sm font-bold" style={{ color: 'var(--ink-secondary)' }}>Classificação da demanda</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass} style={labelStyle}>Causa provável *</label>
          <select
            value={pendCausa}
            onChange={(e) => setPendCausa(e.target.value)}
            required
            className={`${fieldClass} cursor-pointer`}
            style={fieldStyle}
          >
            <option value="">Selecione a causa...</option>
            {CLASSIF_CAUSA.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} style={labelStyle}>Área responsável pela ação</label>
          <select
            value={pendResponsavel}
            onChange={(e) => setPendResponsavel(e.target.value)}
            className={`${fieldClass} cursor-pointer`}
            style={fieldStyle}
          >
            <option value="">Não sei / não se aplica</option>
            {CLASSIF_RESPONSAVEL.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} style={labelStyle}>Impacto</label>
          <select
            value={pendImpacto}
            onChange={(e) => setPendImpacto(e.target.value)}
            className={`${fieldClass} cursor-pointer`}
            style={fieldStyle}
          >
            <option value="">Não informado</option>
            {CLASSIF_IMPACTO.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} style={labelStyle}>Recorrência</label>
          <select
            value={pendRecorrencia}
            onChange={(e) => setPendRecorrencia(e.target.value)}
            className={`${fieldClass} cursor-pointer`}
            style={fieldStyle}
          >
            <option value="">Não informado</option>
            {CLASSIF_RECORRENCIA.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        </div>
      </div>
      {incluirObservacao && (
        <div>
          <label className={labelClass} style={labelStyle}>Observação (opcional)</label>
          <textarea
            rows={3}
            placeholder="Contexto adicional, o que já foi tentado, prazos, links de referência..."
            value={pendObservacao}
            onChange={(e) => setPendObservacao(e.target.value)}
            className="w-full rounded-lg border py-2 px-3 text-sm leading-relaxed transition-colors duration-150 focus:outline-2 focus:outline-offset-1 resize-y"
            style={fieldStyle}
          />
        </div>
      )}
    </div>
  );

  // O responsável pelo serviço recebe a contagem de anexos e o link do SISTEN.
  const buildCompraServicoEmailBody = (reqId: string, reqNumero: string): string => {
    const setorNome = sectors.find(sec => sec.id === sectorId)?.name || '—';
    const totalAnexos = items.reduce(
      (acc, it) => acc + (it.attachments?.length || 0) + (it.reusedAttachments?.length || 0),
      0,
    );

    const linhas: string[] = [
      'Olá',
      '',
      'Abri uma solicitação de compra de SERVIÇO no SISTEN:',
      '',
      `Número da solicitação: #${reqNumero}`,
      `Solicitante: ${user.name}${user.cargo ? ` (${user.cargo})` : ''}`,
      `Setor: ${setorNome}`,
      `Criticidade: ${criticality ?? '—'}`,
      `Data de necessidade: ${dataNecessidade ? dataNecessidade.split('-').reverse().join('/') : '—'}`,
      '',
      `Serviços solicitados (${items.length}):`,
    ];

    items.forEach((it, i) => {
      linhas.push(
        '',
        `${i + 1}. ${it.description || '—'}${it.is_generic ? ' [GENÉRICO]' : ''}${it.regularizacao_servico ? ' [REGULARIZAÇÃO]' : ''}`,
        `   Quantidade: ${it.quantity || '—'}`,
        `   Prestador sugerido: ${it.suggested_supplier || '—'}`,
        `   Estimativa: ${it.estimated_value ? `R$ ${Number(it.estimated_value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '—'}`,
        `   Escopo: ${it.observation || '—'}`,
      );
      if (it.reference_link) linhas.push(`   Link de referência: ${it.reference_link}`);
    });

    linhas.push(
      '',
      `Justificativa: ${justificativa}`,
      '',
      `Anexos (${totalAnexos}) - ${totalAnexos > 0 ? 'Essa solicitação contém anexos' : 'Essa solicitação não contém anexos'}`,
      '',
      `Acompanhe a solicitação no SISTEN: ${window.location.origin}/#/solicitacoes?id=${reqId}`,
    );

    return linhas.join('\n');
  };

  // Monta o corpo do e-mail de aviso ao Suprimentos com o conteúdo preenchido no
  // formulário. Um mailto: não consegue anexar arquivos (restrição de segurança
  // do navegador/SO) — por isso os anexos entram como lista + link para a
  // solicitação no SISTEN, e o usuário precisa anexá-los manualmente no Outlook.
  const buildCadastroSapEmailBody = (reqId: string, reqNumero: string): string => {
    const isAtualizacao = registrationType === 'Fornecedor' && sapFornecedorOperacao === 'atualizacao';
    const linhas: string[] = [
      'Olá!',
      '',
      'Abri uma solicitação de cadastro no SAP:',
      '',
      `Número da solicitação: #${reqNumero}`,
      `Tipo de cadastro: ${registrationType}`,
    ];

    if (registrationType === 'Fornecedor') {
      linhas.push(`Operação: ${isAtualizacao ? 'Atualização de Cadastro' : 'Novo Cadastro'}`);
      if (isAtualizacao) {
        linhas.push(`Código Fornecedor SAP: ${sapVendorCode || '—'}`);
      }
    }

    linhas.push(
      `Solicitante: ${user.name}${user.cargo ? ` (${user.cargo})` : ''}`,
      '',
      registrationType === 'Item'
        ? `Nome / Descrição: ${sapRegName}`
        : `${isAtualizacao ? 'NOVO ' : ''}Razão Social / Nome Fantasia: ${sapRegName || '—'}`,
      registrationType === 'Item'
        ? `Fabricante: ${sapRegBrand}`
        : `${isAtualizacao ? 'NOVO ' : ''}CNPJ / Site corporativo: ${sapRegBrand || '—'}`,
      registrationType === 'Item'
        ? `Fornecedor de referência: ${sapRegVendorInfo || '—'}`
        : `${isAtualizacao ? 'NOVO ' : ''}Representante / Contato: ${sapRegVendorInfo || '—'}`,
    );

    if (registrationType === 'Fornecedor') {
      linhas.push(
        `${isAtualizacao ? 'NOVO ' : ''}Nome do representante: ${sapRepresentanteNome || '—'}`,
        `${isAtualizacao ? 'NOVO ' : ''}Cargo: ${sapRepresentanteCargo || '—'}`,
        `${isAtualizacao ? 'NOVO ' : ''}Telefone: ${sapRepresentanteTelefone || '—'}`,
        `${isAtualizacao ? 'NOVO ' : ''}E-mail: ${sapRepresentanteEmail || '—'}`
      );
    }

    if (registrationType === 'Fornecedor' && !isAtualizacao) {
      linhas.push('', `Regime tributário (confirmado pelo solicitante): ${sapRegimeTributario || '—'}`);
      if (sapCnpjInfo) {
        linhas.push(
          `Situação cadastral na Receita: ${sapCnpjInfo.situacaoCadastral || '—'}`,
          `Porte: ${sapCnpjInfo.porte || '—'}`,
          `Endereço: ${[sapCnpjInfo.endereco, sapCnpjInfo.municipio, sapCnpjInfo.uf].filter(Boolean).join(' - ') || '—'}`
        );
      }
      if (sapRegimeTributario === 'MEI') {
        linhas.push(
          `CPF do titular (MEI): ${sapMeiCpf || '—'}`,
          'PENDENTE: o solicitante deve enviar por e-mail a cópia do documento com CPF do titular e o comprovante de residência atualizado. O cadastro só avança após o recebimento.'
        );
      }
    }

    if (registrationType === 'Item') {
      linhas.push('', `Especificações técnicas: ${sapRegSpecs}`);
    }

    linhas.push('', `Justificativa: ${justificativa}`);

    linhas.push(
      '',
      `Anexos (${sapAttachments.length}) - ${sapAttachments.length > 0 ? 'Essa solicitação contém anexos' : 'Essa solicitação não contém anexos'}`
    );

    linhas.push(
      '',
      `Acompanhe a solicitação no SISTEN: ${window.location.origin}/#/solicitacoes?id=${reqId}`
    );

    return linhas.join('\n');
  };

  const meiExigeCpf = registrationType === 'Fornecedor'
    && sapFornecedorOperacao === 'novo'
    && sapRegimeTributario === 'MEI';

  // Consulta o CNPJ digitado em base pública e mostra o resultado no painel de
  // referência — sem preencher os campos do formulário (decisão do time: o
  // solicitante digita/confere manualmente). Só o próprio campo de CNPJ é
  // normalizado com a máscara; `sapRegBrand` segue no payload e no e-mail.
  const handleBuscarCnpj = async () => {
    setSapCnpjErro('');
    try {
      setSapCnpjBuscando(true);
      const info = await consultarCnpj(sapRegBrand);
      setSapCnpjInfo(info);
      setSapRegBrand(info.cnpj);
      if (info.situacaoCadastral && info.situacaoCadastral !== 'ATIVA') {
        toast.info(`Atenção: situação cadastral "${info.situacaoCadastral}" na Receita.`);
      } else {
        toast.success('Dados do CNPJ carregados no painel. Copie o que precisar e confirme o regime.');
      }
    } catch (err) {
      setSapCnpjInfo(null);
      setSapCnpjErro(err instanceof Error ? err.message : 'Não foi possível consultar o CNPJ.');
    } finally {
      setSapCnpjBuscando(false);
    }
  };

  /**
   * "Pendência de Processamento": cada documento colado vira um chamado próprio
   * (protocolo SUP-DDMMAA-NN próprio), vinculado ao comprador que colocou o PO
   * — `comprador_id` do chamado + notificação para ele. Um e-mail só ao
   * Suprimentos com todos os chamados (o navegador abre um mailto por vez).
   */
  const enviarPendenciasPorDocumento = async () => {
    const meta = {
      observacao: pendObservacao.trim() || undefined,
      classif_causa: pendCausa || undefined,
      classif_responsavel: pendResponsavel || undefined,
      classif_impacto: pendImpacto || undefined,
      classif_recorrencia: pendRecorrencia || undefined,
    };
    // Busca de novo no envio: a prévia pode não ter terminado (ou estar sem rede).
    const mapa = posColados ? await compradoresDosPos(posColados.split('|')) : new Map<string, CompradorDoPo>();
    const linhas = aplicarCompradoresDoPo(pendenciasParse.linhas, mapa.size > 0 ? mapa : compradoresPo);

    const hojeISO = dataHojeLocal();
    const indiceInicial = await proximoIndiceProtocoloDia(hojeISO);
    const abertos: ChamadoPendenciaEmail[] = [];
    const semRelacao: string[] = [];
    let primeiroId = '';

    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      const protocolo = gerarProtocoloSup(indiceInicial + i, hojeISO);
      let req;
      try {
        req = await localDb.submitRequest({
          type: 'chamado',
          criticality,
          justificativa: justificativaPendenciaDocumento(protocolo, linha),
          solicitante_sector_id: chamadoSectorId,
          target_sector_id: helpdeskSectorId,
          category_id: helpdeskCategory,
          local: '',
          titulo: protocolo,
          comprador_id: linha.comprador_id || undefined,
        }, false);
      } catch (err) {
        console.error('Falha ao abrir o chamado do documento', linha.numero_nfse, err);
        break;
      }
      if (!primeiroId) { primeiroId = req.id; clearDraft(); }
      try {
        await criarPendencias(req.id, protocolo, [linha], meta);
      } catch {
        semRelacao.push(`#${req.number}`);
      }
      if (linha.comprador_id && linha.comprador_id !== user.id) {
        localDb.createNotification(
          linha.comprador_id,
          `Pendência de processamento — PO ${linha.documento_compras}`,
          `${protocolo} · ${rotuloNumero(linha.modelo)} ${linha.numero_nfse}${linha.nome_fornecedor ? ` (${linha.nome_fornecedor})` : ''} aberto por ${user.name}. Você é o comprador do PO.`,
          criticality >= 4 ? 'critical' : 'alert',
          req.id,
          req.number,
        );
      }
      abertos.push({
        protocolo,
        numeroChamado: req.number,
        linkChamado: `${window.location.origin}/#/solicitacoes?id=${req.id}`,
        linha,
      });
    }

    if (abertos.length === 0) {
      alert('Não foi possível abrir os chamados. Tente novamente.');
      return;
    }
    if (abertos.length < linhas.length) {
      alert(
        `Foram abertos ${abertos.length} de ${linhas.length} chamados (até o documento ${abertos[abertos.length - 1].linha.numero_nfse}). ` +
        'Cole de novo só os documentos que faltaram.',
      );
    }
    if (semRelacao.length > 0) {
      alert(`Os chamados ${semRelacao.join(', ')} foram criados, mas o documento não pôde ser gravado neles. Contate o suporte.`);
    }

    const configEmail = await obterConfigEmail('helpdesk_suprimentos');
    window.location.href = montarMailtoComConfig({
      destinatarios: configEmail?.destinatarios || 'suprimentosten@ten.ind.br',
      copia: configEmail?.copia,
      copiaOculta: configEmail?.copia_oculta,
      assunto: assuntoEmailChamadosPendencia(abertos),
      corpo: montarCorpoEmailChamadosPendencia({ solicitante: user.name, chamados: abertos, meta }),
    });

    if (abertos.length === 1) {
      onNavigate(`/solicitacoes?id=${primeiroId}`);
    } else {
      toast.success(`${abertos.length} chamados abertos (${abertos[0].protocolo} a ${abertos[abertos.length - 1].protocolo}), um por documento.`);
      onNavigate('/solicitacoes');
    }
  };

  const handleSubmit = async (e?: React.FormEvent, confirmarObsoletoPassado = false) => {
    e?.preventDefault();

    // Criticidade é obrigatória em todos os canais — não é um <select>
    // nativo, então o `required` do HTML não cobre; valida antes de montar
    // o payload, com o mesmo padrão de aviso já usado nesta tela.
    if (criticality === null) {
      alert('Selecione a criticidade antes de enviar.');
      return;
    }

    // Item sem material escolhido: no modo de busca não existe campo
    // `required` que o HTML segure, então a checagem é aqui.
    if (activeTab === 'compra') {
      if (!tipoCompra) {
        alert('Selecione o tipo de compra (Direta, Estoque ou Serviço) antes de enviar.');
        return;
      }

      if (tipoCompra === 'Estoque' && !ehUsuarioAlmoxarifado && almoxarifadoAvisado === null) {
        alert('Informe se o almoxarifado foi avisado sobre a compra para estoque antes de enviar.');
        return;
      }

      // Compra de material só com código SAP — inclusive item genérico, que usa
      // o código de referência. Sem código: procurar no catálogo ou cadastrar.
      if (!ehServico) {
        const semCodigo = items.findIndex(it => !it.sap_code?.trim());
        if (semCodigo !== -1) {
          setItemSemCodigoSap(semCodigo);
          return;
        }
      }

      const semDescricao = items.findIndex(it => !it.description.trim());
      if (semDescricao !== -1) {
        alert(
          ehServico
            ? `Serviço ${semDescricao + 1}: descreva o serviço antes de enviar.`
            : `Item ${semDescricao + 1}: descreva o item genérico antes de enviar.`,
        );
        return;
      }

      if (tipoCompra === 'Direta') {
        const semDestino = items.findIndex(it => !it.setor_destinatario?.trim());
        if (semDestino !== -1) {
          alert(`Item ${semDestino + 1}: escolha o setor destinatário. O almoxarifado usa essa informação para separar e entregar o material.`);
          return;
        }
      }

      const itemSemQtd = items.findIndex(it => {
        const q = normalizarQuantidadeSolicitacao(it.quantity);
        return !q || q <= 0;
      });
      if (itemSemQtd !== -1) {
        alert(
          ehServico
            ? `Serviço ${itemSemQtd + 1}: informe uma quantidade válida maior que zero antes de enviar.`
            : `Item ${itemSemQtd + 1}: informe uma quantidade válida maior que zero antes de enviar.`,
        );
        return;
      }

      // Regularização de serviço: o serviço já aconteceu, então a prova vem anexada.
      if (ehServico) {
        const semDocumento = items.findIndex(it =>
          it.regularizacao_servico
          && (it.attachments?.length ?? 0) === 0
          && (it.reusedAttachments?.length ?? 0) === 0
          && (!editandoId || localDb.getAttachments(editandoId, it.id).length === 0));
        if (semDocumento !== -1) {
          alert(`Serviço ${semDocumento + 1}: na Regularização de Serviço é obrigatório anexar um documento (cotação, NF, print do e-mail...).`);
          return;
        }
      }

      // Código SAP de 5 dígitos = item de imobilizado: exige as duas confirmações.
      const imobPendente = items.findIndex(
        it => !it.is_generic
          && ehItemImobilizado(it.sap_code)
          && (!it.imobilizado_confirmado || !it.contabilidade_avisada),
      );
      if (imobPendente !== -1) {
        alert(
          `Item ${imobPendente + 1}: o código SAP tem 5 dígitos, ou seja, é um item de imobilizado. ` +
          'Confirme que é um item de imobilizado e que a contabilidade já foi avisada antes de enviar.',
        );
        return;
      }

      // Material com status obsoleto no SAP (Z1): exige confirmação via janela de alerta
      const itensObsoletos = items.filter(
        it => !it.is_generic && it.sap_code && it.status_geral === 'Z1',
      );
      if (itensObsoletos.length > 0 && !confirmarObsoletoPassado) {
        setConfirmItensObsoletosEnvio(true);
        return;
      }
    }

    if (activeTab === 'cadastro_sap') {
      if (registrationType === 'Fornecedor') {
        if (sapFornecedorOperacao === 'atualizacao') {
          if (!sapVendorCode.trim()) {
            alert('Informe o Código Fornecedor SAP.');
            return;
          }
          if (!justificativa.trim()) {
            alert('Informe a justificativa da alteração.');
            return;
          }
        } else {
          if (!sapRegBrand.trim()) {
            alert('Informe o CNPJ do fornecedor.');
            return;
          }
          if (!sapRegName.trim()) {
            alert('Informe a Razão Social / Nome Fantasia.');
            return;
          }
          if (sapRegimeTributario === 'MEI' && !cpfValido(sapMeiCpf)) {
            alert('Fornecedor MEI: informe um CPF do titular válido.');
            return;
          }
          if (!justificativa.trim()) {
            alert('Informe a justificativa de necessidade.');
            return;
          }
        }
      } else {
        if (!sapRegName.trim()) {
          alert('Informe o Nome / Descrição Curta do material.');
          return;
        }
        if (!sapRegBrand.trim()) {
          alert('Informe o Fabricante.');
          return;
        }
        if (!sapRegSpecs.trim()) {
          alert('Informe as Especificações Técnicas.');
          return;
        }
        if (!justificativa.trim()) {
          alert('Informe a justificativa de necessidade.');
          return;
        }
      }
    }

    if (activeTab === 'chamado' && isDestinoTi) {
      const faltando = camposTiPendentes(helpdeskCategory, dadosTi);
      if (faltando.length > 0) {
        alert(`Preencha: ${faltando.join(', ')}.`);
        return;
      }
    }
    if (activeTab === 'chamado' && isDestinoSuprimentos && !helpdeskCategory) {
      alert('Selecione a categoria do chamado.');
      return;
    }
    if (activeTab === 'chamado' && isSupPendencia && !pendenciasProntas) {
      alert('Cole o texto da planilha de pendências. Nenhum registro foi reconhecido no conteúdo colado.');
      return;
    }
    if (activeTab === 'chamado' && isAjustePedido && !ajustePronto) {
      alert('Preencha a demanda, o número da NF, o número do pedido, o fornecedor e anexe ao menos uma imagem ou PDF.');
      return;
    }

    setUploadProgress(true);

    if (activeTab === 'chamado' && isSupPendencia && !editandoId) {
      try {
        await enviarPendenciasPorDocumento();
      } catch (err) {
        console.error('Falha ao abrir os chamados de pendência.', err);
        alert('Não foi possível abrir os chamados. Tente novamente.');
      } finally {
        setUploadProgress(false);
      }
      return;
    }

    // Protocolo SUP-DDMMAA-NN do chamado de pendências — gerado antes do payload
    // para já entrar em `titulo` e acompanhar a solicitação nas listagens.
    let protocoloSup = '';

    try {
      let justificativaEnvio = justificativa;
      if (activeTab === 'compra' && tipoCompra === 'Estoque' && !ehUsuarioAlmoxarifado && almoxarifadoAvisado !== null) {
        justificativaEnvio = carimbarAvisoAlmoxarifado(justificativaEnvio, almoxarifadoAvisado);
      }

      // Structure base request payload
      let payload: any = {
        type: activeTab,
        criticality,
        justificativa: activeTab === 'compra' ? justificativaEnvio : '',
      };

      if (activeTab === 'compra') {
        payload = {
          ...payload,
          solicitante_sector_id: sectorId,
          // Sem comprador definido na abertura: a compra entra na fila comum e
          // um comprador a assume depois (ver "Assumir a compra" em
          // lib/solicitacoesCentral.ts).
          comprador_id: null,
          tipo_compra: tipoCompra,
          data_necessidade: dataNecessidade,
          items: items.map(it => {
            const ehGen = !ehServico && Boolean(it.is_generic);
            let observation = ehGen ? formatarObservacaoItemGenerico(it.observation) : (it.observation || '');
            // Item de imobilizado (código de 5 dígitos): carimba a confirmação na
            // observação, para o comprador e a contabilidade verem no chamado e no PDF.
            if (!ehGen && ehItemImobilizado(it.sap_code)) {
              observation = marcarObservacaoImobilizado(observation);
            }
            return {
              // O id acompanha o item: na criação ele já nasceu no formulário,
              // na edição veio do banco. É o que amarra os anexos.
              id: it.id,
              description: ehGen ? (it.description || '').toUpperCase() : it.description,
              sap_code: it.sap_code,
              has_no_sap_code: !it.sap_code || it.sap_code.trim().length !== 8,
              is_generic: ehGen,
              regularizacao_servico: ehServico && Boolean(it.regularizacao_servico),
              sugere_estoque_minimo: tipoCompra === 'Direta' && !ehGen && sugereEstoqueMinimo,
              setor_destinatario: tipoCompra === 'Direta' ? (it.setor_destinatario?.trim() || null) : null,
              observation,
              reference_link: it.reference_link || '',
              quantity: normalizarQuantidadeSolicitacao(it.quantity),
              unit: it.unit,
              brand: it.brand,
              is_similar_allowed: it.is_similar_allowed,
              suggested_supplier: it.suggested_supplier,
              estimated_value: it.estimated_value
            };
          })
        };
      } else if (activeTab === 'cadastro_sap') {
        const isAtualizacao = registrationType === 'Fornecedor' && sapFornecedorOperacao === 'atualizacao';
        payload = {
          ...payload,
          registration_type: registrationType,
          fornecedor_operacao: registrationType === 'Fornecedor' ? sapFornecedorOperacao : undefined,
          codigo_fornecedor_sap: isAtualizacao ? sapVendorCode.trim() : undefined,
          justificativa: registrationType === 'Item'
            ? `Nome: ${sapRegName}. Specs: ${sapRegSpecs}. Justificativa: ${justificativa}`
            : isAtualizacao
              ? `Operação: Atualização de Cadastro. Cód. Fornecedor SAP: ${sapVendorCode.trim()}.${sapRegName.trim() ? ` NOVO Nome: ${sapRegName.trim()}.` : ''} Justificativa: ${justificativa}`
              : `Nome: ${sapRegName}. CNPJ: ${sapRegBrand.trim() || '—'}. Regime: ${sapRegimeTributario || '—'}.${sapRegimeTributario === 'MEI' ? ` CPF do titular: ${sapMeiCpf.trim()}. Pendente: enviar por e-mail o documento do CPF e o comprovante de residência do titular.` : ''} Justificativa: ${justificativa}`,
          brand: sapRegBrand,
          suggested_supplier: sapRegVendorInfo,
          ...(registrationType === 'Fornecedor' && {
            representante_nome: sapRepresentanteNome,
            representante_cargo: sapRepresentanteCargo,
            representante_telefone: sapRepresentanteTelefone,
            representante_email: sapRepresentanteEmail,
          })
        };
      } else if (activeTab === 'chamado') {
        if (isDestinoSuprimentos) {
          const hojeISO = dataHojeLocal();
          const indice = await proximoIndiceProtocoloDia(hojeISO);
          protocoloSup = gerarProtocoloSup(indice, hojeISO);
        }
        payload = {
          ...payload,
          solicitante_sector_id: chamadoSectorId,
          target_sector_id: helpdeskSectorId,
          category_id: isDestinoSuprimentos
            ? helpdeskCategory
            : (helpdeskCategory || getHelpdeskCategories(helpdeskSectorId)[0]),
          justificativa: isSupPendencia
            ? `${pendenciasParse.linhas.length} ${pendenciasParse.modelo === 'documento' ? 'lançamento(s)' : 'nota(s) fiscal(is)'} para processamento (protocolo ${protocoloSup}). Ver a relação no chamado.`
            : isAjustePedido
              ? justificativaAjustePedido(protocoloSup, ajusteNf, ajustePedido, ajusteFornecedor)
              : isDestinoTi
                ? montarJustificativaTi(helpdeskCategory, dadosTi, justificativa)
                : justificativa,
          // TI não pede local de ocorrência.
          local: isDestinoSuprimentos || isDestinoTi ? '' : helpdeskLocal,
          ...(isDestinoJuridico && {
            titulo: juridicoTitulo,
            contrato_tipo: juridicoTipoContrato,
            fornecedor_terceiro: juridicoFornecedor,
          }),
          ...(isDestinoSuprimentos && { titulo: protocoloSup }),
        };
      }

      // Os anexos se prendem ao id do item, que já existe neste ponto: nasceu
      // no formulário na criação, ou veio do banco na edição.
      const anexosDeItens = () => activeTab === 'compra'
        ? items.flatMap(item =>
            (item.attachments || []).map(prepared => ({
              prepared: item.is_generic ? { ...prepared, name: 'Uso Genérico' } : prepared,
              requestItemId: item.id
            }))
          )
        : sapAttachments.map(prepared => ({ prepared }));

      // Fotos reaproveitadas do banco de imagens (já existem no Storage —
      // ver "Buscar imagem" no AttachmentPicker): vinculam sem reenviar bytes.
      const anexosReaproveitados = () => activeTab === 'compra'
        ? items.flatMap(item =>
            (item.reusedAttachments || []).map(attachment => ({ attachment, requestItemId: item.id }))
          )
        : [];

      let reqId: string;
      let reqNumero: string;

      if (editandoId) {
        const { items: itensCompra, ...camposPayload } = payload;
        const erro = await localDb.saveRequestEdit(
          editandoId,
          camposPayload,
          activeTab === 'compra' ? itensCompra : undefined,
          statusAposEdicao(activeTab)
        );
        if (erro) {
          alert(erro);
          return;
        }
        reqId = editandoId;
        reqNumero = localDb.getRequests().find(r => r.id === editandoId)?.number || '';
      } else {
        const req = await localDb.submitRequest(payload, false);
        reqId = req.id;
        reqNumero = req.number;
        clearDraft();
      }

      const { failed } = await localDb.uploadAttachments(reqId, anexosDeItens());
      const { failed: falhasReaproveitadas } = await localDb.linkExistingAttachments(reqId, anexosReaproveitados());
      const todasAsFalhas = [...failed, ...falhasReaproveitadas];

      if (todasAsFalhas.length > 0) {
        // A solicitação já foi gravada; perder um anexo não pode desfazê-la — o
        // usuário reenviar o arquivo em Minhas Solicitações é o caminho.
        alert(
          `A solicitação #${reqNumero} foi ${editandoId ? 'atualizada' : 'criada'}, mas ${todasAsFalhas.length === 1 ? 'este anexo não subiu' : 'estes anexos não subiram'}: ` +
          `${todasAsFalhas.join(', ')}. Você pode reenviá-${todasAsFalhas.length === 1 ? 'lo' : 'los'} em Minhas Solicitações.`
        );
      }

      if (activeTab === 'chamado' && isDestinoSuprimentos) {
        const configEmail = await obterConfigEmail('helpdesk_suprimentos');
        const destinatarios = configEmail?.destinatarios || 'suprimentosten@ten.ind.br';
        const linkChamado = `${window.location.origin}/#/solicitacoes?id=${reqId}`;
        let assunto = '';
        let corpo = '';

        // Classificação da demanda — comum às duas categorias do Suprimentos.
        const metaPendencia = {
          observacao: pendObservacao.trim() || undefined,
          classif_causa: pendCausa || undefined,
          classif_responsavel: pendResponsavel || undefined,
          classif_impacto: pendImpacto || undefined,
          classif_recorrencia: pendRecorrencia || undefined,
        };

        if (isAjustePedido) {
          const dados = {
            demanda: ajusteDemanda.trim(),
            nf: ajusteNf.trim(),
            pedido: ajustePedido.trim(),
            fornecedor: ajusteFornecedor.trim(),
            comprador: ajusteComprador.trim() || undefined,
          };
          try {
            const rowId = await criarAjustePedido(reqId, protocoloSup, dados, metaPendencia);
            if (rowId && ajusteImagens.length > 0) {
              const ok = await salvarImagensAjuste(
                rowId,
                reqId,
                ajusteImagens.map(i => ({ blob: i.blob, mimeType: i.mimeType })),
              );
              if (!ok) toast.warning('O chamado foi criado, mas as imagens não subiram. Reenvie pela página de Pendências.');
            }
          } catch {
            alert(`O chamado #${reqNumero} foi criado, mas o ajuste de pedido não pôde ser gravado. Contate o suporte.`);
          }
          assunto = assuntoEmailAjustePedido(protocoloSup, dados);
          corpo = montarCorpoEmailAjustePedido({
            protocolo: protocoloSup,
            solicitante: user.name,
            numeroChamado: reqNumero,
            dados,
            qtdImagens: ajusteImagens.length,
            meta: metaPendencia,
            linkChamado,
          });
        } else {
          try {
            await criarPendencias(reqId, protocoloSup, pendenciasParse.linhas, metaPendencia);
          } catch {
            alert(
              `O chamado #${reqNumero} foi criado, mas a relação de notas não pôde ser gravada. ` +
              `Abra um novo chamado ou contate o suporte.`
            );
          }
          assunto = assuntoEmailPendencias(protocoloSup);
          corpo = montarCorpoEmailPendencias({
            protocolo: protocoloSup,
            solicitante: user.name,
            numeroChamado: reqNumero,
            linkChamado,
            linhas: pendenciasParse.linhas,
            meta: metaPendencia,
          });
        }

        // O corpo vai sempre montado no e-mail — nada de "copie e cole".
        window.location.href = montarMailtoComConfig({
          destinatarios,
          copia: configEmail?.copia,
          copiaOculta: configEmail?.copia_oculta,
          assunto,
          corpo,
        });
      }

      // Chamado novo para a TI: abre o Outlook para a equipe (Cadastros > E-mails,
      // gatilho helpdesk_ti). Na edição não reenvia.
      if (activeTab === 'chamado' && isDestinoTi && !editandoId) {
        const configEmail = await obterConfigEmail('helpdesk_ti');
        const email = montarEmailChamadoTi({
          numero: reqNumero,
          categoria: helpdeskCategory,
          solicitante: user.name,
          cargo: user.cargo,
          setorSolicitante: sectors.find(sec => sec.id === chamadoSectorId)?.name || '',
          criticidade: criticality,
          justificativa: montarJustificativaTi(helpdeskCategory, dadosTi, justificativa),
          totalAnexos: sapAttachments.length,
          link: `${window.location.origin}/#/solicitacoes?id=${reqId}`,
          assuntoPadrao: configEmail?.assunto_padrao,
        });
        window.location.href = montarMailtoComConfig({
          destinatarios: configEmail?.destinatarios || 'moab.barbosa@ten.ind.br; elaine.luz@ten.ind.br',
          copia: configEmail?.copia,
          copiaOculta: configEmail?.copia_oculta,
          assunto: email.assunto,
          corpo: email.corpo,
        });
        toast.info(sapAttachments.length > 0
          ? 'E-mail aberto no Outlook para a TI. Anexe os arquivos manualmente antes de enviar — o link não inclui anexos.'
          : 'E-mail aberto no Outlook para a TI. Confira e envie.');
      }

      if (activeTab === 'compra' && ehServico) {
        const configEmail = await obterConfigEmail('compra_servico');
        if (configEmail?.ativo) {
          window.location.href = montarMailtoComConfig({
            destinatarios: configEmail.destinatarios,
            copia: configEmail.copia,
            copiaOculta: configEmail.copia_oculta,
            assunto: `${configEmail.assunto_padrao || 'Solicitação de Serviço'} #${reqNumero}`,
            corpo: buildCompraServicoEmailBody(reqId, reqNumero),
          });
          toast.info(`E-mail aberto no Outlook para ${configEmail.destinatarios}. Anexe os arquivos antes de enviar.`);
        }
      }

      if (activeTab === 'cadastro_sap') {
        // Cadastro de item e de fornecedor têm cada um seu responsável, escolhido
        // em Cadastros Gerais › E-mails (bloco "Responsáveis pelas solicitações").
        const ehFornecedor = registrationType === 'Fornecedor';
        const chaveEmail = ehFornecedor ? 'cadastro_sap_fornecedor' : 'cadastro_sap';
        const destinoPadrao = ehFornecedor ? 'ana.leite@ten.ind.br' : 'jefferson.santana@ten.ind.br';
        const assuntoPadrao = ehFornecedor ? 'Cadastro SAP - Fornecedor' : 'Cadastro SAP - Item';

        const configEmail = await obterConfigEmail(chaveEmail);
        const subject = `${configEmail?.assunto_padrao || assuntoPadrao} #${reqNumero}`;
        const body = buildCadastroSapEmailBody(reqId, reqNumero);
        const mailtoUrl = montarMailtoComConfig({
          destinatarios: configEmail?.destinatarios || destinoPadrao,
          copia: configEmail?.copia,
          copiaOculta: configEmail?.copia_oculta,
          assunto: subject,
          corpo: body,
        });
        // Não abre o e-mail direto: mostra o aviso primeiro. A confirmação
        // dispara o mailto: e navega para a solicitação (ver confirmarAvisoEmailCadastro).
        setAvisoEmailCadastro({ mailtoUrl, reqId, temAnexos: sapAttachments.length > 0 });
        return;
      }

      // Navigate to tracking
      onNavigate(`/solicitacoes?id=${reqId}`);
    } catch (err) {
      console.error('Falha ao enviar a solicitação.', err);
      alert('Não foi possível enviar a solicitação. Tente novamente.');
    } finally {
      setUploadProgress(false);
    }
  };

  // Confirmação do aviso de e-mail do Cadastro SAP: abre o Outlook com o mailto:
  // já montado e leva o usuário para a solicitação criada.
  const confirmarAvisoEmailCadastro = () => {
    const aviso = avisoEmailCadastro;
    if (!aviso) return;
    setAvisoEmailCadastro(null);
    window.location.href = aviso.mailtoUrl;
    if (aviso.temAnexos) {
      toast.info('E-mail aberto no Outlook. Anexe os arquivos manualmente antes de enviar — o link não inclui anexos.');
    }
    onNavigate(`/solicitacoes?id=${aviso.reqId}`);
  };

  // Fechou o aviso sem abrir o e-mail: a solicitação já existe, então segue para
  // ela, mas lembra que sem o e-mail o setor não recebe a demanda.
  const dispensarAvisoEmailCadastro = () => {
    const aviso = avisoEmailCadastro;
    if (!aviso) return;
    setAvisoEmailCadastro(null);
    toast.warning('Solicitação criada, mas o e-mail não foi aberto. Você precisa enviá-lo ao setor responsável para dar andamento.');
    onNavigate(`/solicitacoes?id=${aviso.reqId}`);
  };

  // A categoria já escolhida entra na lista mesmo que tenha saído do cadastro
  // (serviço inativado ou excluído depois): ao reabrir um rascunho ou editar um
  // chamado antigo, o select mostraria "Selecione..." e o valor se perderia no
  // primeiro submit.
  const categoriasDoDestino = getHelpdeskCategories(helpdeskSectorId);
  const activeCategoryList = helpdeskCategory && !categoriasDoDestino.includes(helpdeskCategory)
    ? [...categoriasDoDestino, helpdeskCategory]
    : categoriasDoDestino;

  const CHANNELS: { id: RequestType; icon: React.ComponentType<{ className?: string }>; label: string; hint: string }[] = [
    { id: 'compra', icon: ShoppingBag, label: 'Compra', hint: 'Solicitar compra de itens' },
    { id: 'cadastro_sap', icon: ClipboardCopy, label: 'Cadastro SAP', hint: 'Cadastrar item/fornecedor' },
    { id: 'chamado', icon: Radio, label: 'Chamado', hint: 'Helpdesk (TI, Facilities...)' },
  ];

  return (
    <div className="space-y-6 text-left w-full pb-12">
      <div className="reveal">
        <h2 className="text-3xl font-bold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
          {editandoId ? 'Editar Solicitação' : 'Nova Solicitação'}
        </h2>
        <p className="mt-1 text-base" style={{ color: 'var(--ink-secondary)' }}>
          {editandoId ? avisoEdicao(activeTab) : 'Escolha o tipo e preencha o formulário abaixo.'}
        </p>
      </div>

      {/* Seletor de canal — três opções reais, então cabe lado a lado mesmo em
          telas largas; cresce um pouco de porte para preencher a largura sem
          ficar vazio.

          Em modo edição o tipo fica travado: trocar o tipo de uma solicitação
          existente descartaria os campos e itens que só existem no tipo atual. */}
      <div data-tour="novasol-canais" className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger">
        {CHANNELS.map(ch => {
          const active = activeTab === ch.id;
          const Icon = ch.icon;
          if (editandoId && !active) return null;
          return (
            <button
              key={ch.id}
              type="button"
              disabled={!!editandoId}
              onClick={() => { setActiveTab(ch.id); setCriticality(null); }}
              aria-pressed={active}
              className="flex flex-col items-center justify-center p-5 rounded-xl border text-center transition-[transform,box-shadow] duration-200 cursor-pointer hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:hover:translate-y-0"
              style={{
                borderColor: active ? 'var(--brand)' : 'var(--hairline)',
                background: active ? 'var(--brand-wash)' : 'var(--surface-card)',
                color: active ? 'var(--brand-strong)' : 'var(--ink-secondary)',
                boxShadow: active ? '0 1px 2px 0 rgb(0 0 0 / 0.04)' : undefined,
                outlineColor: 'var(--brand)',
              }}
            >
              <Icon className="h-7 w-7" />
              <span className={`mt-2.5 text-base ${active ? 'font-bold' : 'font-semibold'}`}>{ch.label}</span>
              <span className="text-[12px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>{ch.hint}</span>
            </button>
          );
        })}
      </div>

      {/*
        Layout em duas colunas a partir de xl: o conteúdo principal (o que
        precisa) fica largo o bastante para os campos respirarem, e "pra
        quando" / "criticidade" / envio formam um painel lateral fixo — só
        eles, sozinhos ocupando a largura inteira da tela, deixavam a metade
        direita vazia em qualquer monitor largo. O painel fica `sticky`, então
        o botão de enviar permanece alcançável mesmo com a lista de itens
        crescendo. Abaixo de xl (tablet/celular) as colunas empilham na ordem
        de leitura natural: o que precisa → quando → criticidade → enviar.
      */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 xl:grid-cols-[1fr_400px] gap-6 items-start">
        {/* Coluna principal */}
        <div className="space-y-6 min-w-0">
        <div data-tour="novasol-formulario" className="rounded-xl border p-6 shadow-xs space-y-4 reveal" style={cardStyle}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--hairline)' }}>
            <h3 className="font-bold text-base flex items-center gap-2" style={{ color: 'var(--ink-primary)' }}>
              <ListChecks className="h-4 w-4" style={{ color: 'var(--ink-muted)' }} />
              O que você precisa?
            </h3>
            <div className="flex items-center gap-3">
              {autosaveStatus === 'saving' && (
                <span className="text-[11px] flex items-center gap-1" style={{ color: 'var(--ink-muted)' }}>
                  <Loader2 className="animate-spin h-3 w-3" /> Salvando rascunho...
                </span>
              )}
              {autosaveStatus === 'saved' && (
                <span className="text-[11px] font-bold flex items-center gap-1" style={{ color: 'var(--status-good)' }}>
                  <CheckCircle2 className="h-3 w-3" /> Rascunho salvo
                </span>
              )}
              <button
                type="button"
                onClick={saveDraft}
                className="text-[11px] inline-flex items-center gap-1 font-bold cursor-pointer transition-colors duration-150 hover:text-[var(--ink-primary)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                <Save className="h-3 w-3" /> Salvar agora
              </button>
              {!editandoId && (
                <button
                  type="button"
                  onClick={handleResetForm}
                  className="text-[11px] inline-flex items-center gap-1 font-bold cursor-pointer transition-colors duration-150 hover:text-[var(--status-critical)]"
                  style={{ color: 'var(--ink-muted)' }}
                  title="Limpar todos os campos e apagar rascunho"
                >
                  <RotateCcw className="h-3 w-3" /> Limpar / Novo
                </button>
              )}
            </div>
          </div>

          {activeTab === 'compra' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass} style={labelStyle}>Setor solicitante *</label>
                  <select
                    value={sectorId}
                    onChange={(e) => setSectorId(e.target.value)}
                    required
                    className={`${fieldClass} cursor-pointer`}
                    style={fieldStyle}
                  >
                    <option value="">Selecione seu setor...</option>
                    {sectors.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className={labelClass} style={labelStyle}>Tipo de compra *</label>
                    {tipoCompra === null && (
                      <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                        Obrigatório escolher
                      </span>
                    )}
                  </div>
                  <div
                    className={`grid grid-cols-3 gap-1 rounded-lg border p-0.5 transition-colors ${
                      tipoCompra === null ? 'border-amber-300 dark:border-amber-700/60 ring-1 ring-amber-300/40' : ''
                    }`}
                    style={{
                      borderColor: tipoCompra === null ? undefined : 'var(--hairline)',
                      background: 'var(--surface-sunken)',
                    }}
                  >
                    {(['Direta', 'Estoque', 'Serviço'] as const).map(type => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => {
                          setTipoCompra(type);
                          // O que veio do catálogo SAP não vale para serviço —
                          // sai da tela e do payload junto com os campos.
                          if (type === 'Serviço') {
                            setBuscaModalIndex(null);
                            setItems(prev => prev.map(it => ({
                              ...it,
                              // Item genérico é do catálogo de material; no serviço vale a Regularização.
                              is_generic: false,
                              observation: it.is_generic ? desformatarObservacaoItemGenerico(it.observation) : it.observation,
                              sap_code: '',
                              technical_text: '',
                              sinais: undefined,
                              unit: '',
                            })));
                          } else {
                            setItems(prev => prev.map(it => ({ ...it, regularizacao_servico: false })));
                          }
                        }}
                        aria-pressed={tipoCompra === type}
                        className="rounded py-1 text-center text-[11px] font-bold uppercase cursor-pointer transition-colors duration-150"
                        style={
                          tipoCompra === type
                            ? { background: 'var(--brand)', color: '#ffffff' }
                            : { color: 'var(--ink-muted)' }
                        }
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                  {tipoCompra === 'Direta' && (
                    <label className="mt-2 inline-flex items-center gap-2 text-sm font-semibold cursor-pointer select-none" style={{ color: 'var(--ink-secondary)' }}>
                      <input
                        type="checkbox"
                        checked={sugereEstoqueMinimo}
                        onChange={(e) => setSugereEstoqueMinimo(e.target.checked)}
                        className="rounded cursor-pointer"
                        style={{ accentColor: 'var(--brand)' }}
                      />
                      Sugerir os itens para cadastro de estoque mínimo
                    </label>
                  )}
                </div>
              </div>

              {/* Aviso e seleção: Avisou ao almoxarifado sobre a compra? (exceto se for do setor de almoxarifado) */}
              {tipoCompra === 'Estoque' && !ehUsuarioAlmoxarifado && (
                <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 text-sky-950 dark:text-sky-100 transition-all shadow-2xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-sky-900 dark:text-sky-200">
                          Avisou ao almoxarifado sobre a compra? *
                        </p>
                        <p className="text-[11px] text-sky-700 dark:text-sky-300/90 leading-tight mt-0.5">
                          Compras para estoque geram entrada física no depósito. É necessário alinhamento prévio com o Almoxarifado.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => setAlmoxarifadoAvisado(true)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                          almoxarifadoAvisado === true
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Sim, avisei
                      </button>
                      <button
                        type="button"
                        onClick={() => setAlmoxarifadoAvisado(false)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                          almoxarifadoAvisado === false
                            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                            : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700'
                        }`}
                      >
                        <AlertCircle className="h-3.5 w-3.5" />
                        Não avisei
                      </button>
                    </div>
                  </div>
                  {almoxarifadoAvisado === false && (
                    <div className="mt-2.5 pt-2 border-t border-sky-200 dark:border-sky-800/60 text-[11px] font-medium text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>
                        Atenção: Comunique a equipe do Almoxarifado para que eles estejam cientes da previsão de chegada e espaço para estocagem.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Repeatable Items Area */}
              <div className="space-y-3 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    {ehServico ? 'Serviços solicitados *' : 'Itens solicitados *'}
                  </span>
                  <div className="flex items-center gap-2">
                    {!ehServico && (
                      <button
                        type="button"
                        onClick={() => setColarVariosAberto(v => !v)}
                        aria-expanded={colarVariosAberto}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold cursor-pointer transition-colors duration-150 hover:bg-[var(--surface-raised)]"
                        style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
                      >
                        <Layers className="h-4 w-4" /> Vários itens
                      </button>
                    )}
                    <button
                      type="button"
                      data-tour="novasol-add-item"
                      onClick={handleAddItem}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold text-white cursor-pointer transition-opacity duration-150 hover:opacity-90"
                      style={{ background: 'var(--brand)' }}
                    >
                      <Plus className="h-4 w-4" /> {ehServico ? 'Serviço' : 'Item'}
                    </button>
                  </div>
                </div>

                {colarVariosAberto && !ehServico && (
                  <div
                    className="rounded-xl border p-3 space-y-2"
                    style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
                  >
                    <label className="text-[11px] font-bold block" style={{ color: 'var(--ink-muted)' }}>
                      Cole os códigos SAP — um por linha, ou separados por vírgula, ponto e vírgula ou espaço (até 50)
                    </label>
                    <textarea
                      rows={4}
                      value={codigosColados}
                      onChange={(e) => setCodigosColados(e.target.value)}
                      placeholder={'10000123\n10000456\n10000789'}
                      className="w-full rounded-lg border py-2 px-3 text-sm font-mono transition-colors duration-150 focus:outline-2 focus:outline-offset-1 resize-y"
                      style={fieldStyle}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => { setColarVariosAberto(false); setCodigosColados(''); }}
                        className="rounded-lg px-3 py-1.5 text-sm font-bold cursor-pointer"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleAdicionarVariosItens}
                        disabled={adicionandoVarios || !codigosColados.trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold text-white cursor-pointer transition-opacity duration-150 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{ background: 'var(--brand)' }}
                      >
                        {adicionandoVarios ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                        Adicionar todos
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-3 stagger">
                {items.map((it, index) => (
                  <div
                    key={it.id}
                    className={`relative rounded-xl border p-4 space-y-3 transition-colors ${
                      it.is_generic
                        ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20'
                        : ''
                    }`}
                    style={{
                      ...(!it.is_generic ? { borderColor: 'var(--hairline)', background: 'var(--surface-raised)' } : {})
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--ink-muted)' }}>
                          {ehServico ? 'Serviço' : 'Item'} {index + 1}
                        </span>
                        {it.is_generic && (
                          <span className="text-[10px] bg-rose-600 text-white font-black px-2 py-0.5 rounded uppercase tracking-wider shadow-2xs">
                            ITEM GENÉRICO
                          </span>
                        )}
                        {ehServico && it.regularizacao_servico && (
                          <span className="text-[10px] bg-amber-600 text-white font-black px-2 py-0.5 rounded uppercase tracking-wider shadow-2xs">
                            REGULARIZAÇÃO
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        {ehServico ? (
                        <label className="inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer select-none" style={{ color: it.regularizacao_servico ? 'var(--status-warning)' : 'var(--ink-secondary)' }}>
                          <input
                            type="checkbox"
                            checked={it.regularizacao_servico || false}
                            onChange={(e) => patchItem(index, { regularizacao_servico: e.target.checked })}
                            className="rounded cursor-pointer"
                            style={{ accentColor: 'var(--brand)' }}
                          />
                          Regularização de Serviço
                        </label>
                        ) : (
                        <label data-tour="novasol-item-generico" className="inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer select-none" style={{ color: it.is_generic ? 'var(--status-critical)' : 'var(--ink-secondary)' }}>
                          <input
                            type="checkbox"
                            checked={it.is_generic || false}
                            onChange={(e) => {
                              const generico = e.target.checked;
                              if (generico) {
                                patchItem(index, {
                                  is_generic: true,
                                  description: (it.description || '').toUpperCase(),
                                  observation: formatarObservacaoItemGenerico(it.observation),
                                  attachments: (it.attachments || []).map(att => ({ ...att, name: 'Uso Genérico' })),
                                  reusedAttachments: (it.reusedAttachments || []).map(att => ({ ...att, name: 'Uso Genérico' })),
                                });
                              } else {
                                patchItem(index, {
                                  is_generic: false,
                                  observation: desformatarObservacaoItemGenerico(it.observation),
                                });
                              }
                            }}
                            className="rounded cursor-pointer"
                            style={{ accentColor: 'var(--brand)' }}
                          />
                          Item Genérico
                        </label>
                        )}
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(index)}
                            className="cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 rounded"
                            style={{ color: 'var(--status-critical)', outlineColor: 'var(--status-critical)' }}
                            title={ehServico ? 'Remover Serviço' : 'Remover Item'}
                            aria-label={`Remover ${ehServico ? 'serviço' : 'item'} ${index + 1}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Crítica de Item Genérico em compra para Estoque */}
                    {it.is_generic && tipoCompra === 'Estoque' && (
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold block text-sm text-amber-800 dark:text-amber-300">
                              Crítica: Compras para Estoque não devem utilizar Item Genérico
                            </span>
                            <p className="text-amber-700 dark:text-amber-300/90 text-xs leading-relaxed mt-0.5">
                              Itens de estoque necessitam de código SAP no catálogo para controle de saldo físico, movimentação e inventário no almoxarifado. Recomendamos cadastrar o item no SAP.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => solicitarCadastroSap(index)}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold text-xs bg-amber-600 hover:bg-amber-700 text-white transition shadow-xs cursor-pointer"
                        >
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          Cadastrar item no SAP
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      {/* Escolha do material — só pela janela do catálogo.
                          Digitar aqui e ver sugestões aparecendo embaixo
                          convidava a inventar descrição em vez de escolher o
                          item que existe no SAP; agora a busca acontece num
                          lugar só, com a lista inteira à vista. Material que
                          não existe no catálogo não vira texto livre: vira
                          pedido de cadastro. */}
                      <div className="sm:col-span-8">
                        {ehServico ? (
                          <div>
                            <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--ink-muted)' }}>
                              Descrição do serviço *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="Ex: Manutenção preventiva da ponte rolante"
                              value={it.description}
                              onChange={(e) => handleItemChange(index, 'description', e.target.value)}
                              className="w-full rounded border py-1 px-2 text-sm font-medium transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                              style={fieldStyle}
                            />
                          </div>
                        ) : it.is_generic ? (
                          /* Item genérico: usa o código SAP do item selecionado e descrição em caixa alta */
                          <div className="space-y-2">
                            {it.sap_code ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center gap-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60">
                                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                                    Código SAP vinculado:
                                  </span>
                                  <span className="font-mono font-bold text-xs bg-white dark:bg-rose-900/60 text-rose-800 dark:text-rose-200 px-2 py-0.5 rounded border border-rose-300 dark:border-rose-700">
                                    {it.sap_code}
                                  </span>
                                  {it.status_geral === 'Z1' && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                      <AlertTriangle className="h-3 w-3 text-amber-700" />
                                      Z1 · Obsoleto
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setBuscaModalIndex(index)}
                                    className="text-[11px] font-bold underline cursor-pointer text-rose-700 hover:text-rose-900 dark:text-rose-300 ml-auto"
                                  >
                                    Trocar código SAP
                                  </button>
                                </div>
                                {it.status_geral === 'Z1' && (
                                  <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs">
                                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                    <div>
                                      <span className="font-bold">Atenção (Status Z1 - Obsoleto no SAP):</span> Solicitar ativação deste código com o setor Fiscal.
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1.5 p-2 rounded-lg bg-rose-50/50 dark:bg-rose-950/30 border border-dashed border-rose-300 dark:border-rose-800">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                                    Código SAP de referência obrigatório *
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setBuscaModalIndex(index)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer"
                                  >
                                    <Search className="h-3.5 w-3.5" />
                                    Buscar código SAP
                                  </button>
                                </div>
                                <p className="text-[11px] text-rose-700 dark:text-rose-300">
                                  Sem código SAP a solicitação não é enviada. Não existe no SAP?{' '}
                                  <button type="button" onClick={() => solicitarCadastroSap(index)} className="font-bold underline cursor-pointer">
                                    Abrir cadastro do item
                                  </button>
                                </p>
                              </div>
                            )}

                            <div>
                              <label className="text-[11px] font-bold block mb-1 text-rose-700 dark:text-rose-300">
                                Descrição do item genérico (Caixa Alta) *
                              </label>
                              <input
                                type="text"
                                required
                                placeholder="DESCREVA O MATERIAL GENÉRICO"
                                value={it.description}
                                onChange={(e) => handleItemChange(index, 'description', e.target.value.toUpperCase())}
                                className="w-full rounded border py-1.5 px-2 text-sm font-bold uppercase transition-colors duration-150 focus:outline-2 focus:outline-offset-1 border-rose-300 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/20 text-rose-950 dark:text-rose-100 placeholder:text-rose-300"
                              />
                            </div>
                          </div>
                        ) : it.sap_code ? (
                          /* Material escolhido: ficha compacta. */
                          <div className="space-y-2">
                            <div
                              className="rounded-lg border p-2.5"
                              style={{ borderColor: 'var(--brand)', background: 'var(--brand-wash)' }}
                            >
                              <div className="flex items-start gap-2">
                                <span
                                  className="font-mono px-1.5 py-0.5 rounded font-bold text-[11px] shrink-0"
                                  style={{ background: 'var(--surface-card)', color: 'var(--ink-secondary)' }}
                                >
                                  {it.sap_code}
                                </span>
                                {it.status_geral === 'Z1' && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                    <AlertTriangle className="h-3 w-3 text-amber-700" />
                                    Z1 · Obsoleto
                                  </span>
                                )}
                                <p className="flex-1 min-w-0 text-sm font-semibold leading-snug" style={{ color: 'var(--ink-primary)' }}>
                                  {it.description || '—'}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => trocarMaterial(index)}
                                  className="shrink-0 text-[11px] font-bold underline cursor-pointer"
                                  style={{ color: 'var(--brand-strong)' }}
                                >
                                  Trocar
                                </button>
                              </div>
                            </div>

                            {it.status_geral === 'Z1' && (
                              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs">
                                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-bold">Atenção (Status Z1 - Obsoleto no SAP):</span> É necessário solicitar a ativação deste código com o setor Fiscal.
                                </div>
                              </div>
                            )}
                            {/* Imagem do Catálogo do Almoxarifado (FRM.ALM-0016) */}
                            {catalogoPorCodigo.get(it.sap_code?.trim())?.imagem_path && (
                              <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 dark:border-blue-900/60 dark:bg-blue-950/30">
                                <button
                                  type="button"
                                  onClick={() => setZoomFotoCatalogo({
                                    url: catalogoPorCodigo.get(it.sap_code!.trim())!.url_imagem || '',
                                    titulo: it.description || it.sap_code,
                                    codigo: it.sap_code,
                                  })}
                                  className="relative h-14 w-14 shrink-0 rounded-lg overflow-hidden border border-blue-300 dark:border-blue-800 bg-white group cursor-pointer"
                                  title="Clique para ampliar a foto do catálogo"
                                >
                                  <img
                                    src={catalogoPorCodigo.get(it.sap_code!.trim())!.url_imagem || ''}
                                    alt=""
                                    className="h-full w-full object-cover transition group-hover:scale-105"
                                  />
                                  <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                                    <Eye className="h-3.5 w-3.5" />
                                  </span>
                                </button>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-blue-600 text-white">
                                      <Camera className="h-3 w-3" />
                                      Catálogo Almoxarifado
                                    </span>
                                    {catalogoPorCodigo.get(it.sap_code!.trim())!.classificacao_nivel2 && (
                                      <span className="text-[10px] font-bold text-blue-900 dark:text-blue-300">
                                        {catalogoPorCodigo.get(it.sap_code!.trim())!.classificacao_nivel2}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-blue-950 dark:text-blue-200 mt-1 line-clamp-1">
                                    {catalogoPorCodigo.get(it.sap_code!.trim())!.texto_tecnico || 'Item com foto cadastrada no catálogo de almoxarifado.'}
                                  </p>
                                  {(() => {
                                    const cat = catalogoPorCodigo.get(it.sap_code!.trim())!;
                                    const jaVinculado = (it.reusedAttachments || []).some(
                                      a => a.storage_path === cat.imagem_path || a.url === cat.imagem_path
                                    );
                                    return (
                                      <button
                                        type="button"
                                        disabled={jaVinculado}
                                        onClick={() => vincularFotoCatalogoAoItem(index, cat)}
                                        className={`mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                                          jaVinculado ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-blue-700 hover:text-blue-900 dark:text-blue-300 underline'
                                        }`}
                                      >
                                        {jaVinculado ? (
                                          <>
                                            <Check className="h-3 w-3" />
                                            Foto vinculada aos anexos da solicitação
                                          </>
                                        ) : (
                                          <>
                                            <Plus className="h-3 w-3" />
                                            Vincular esta foto aos anexos da compra
                                          </>
                                        )}
                                      </button>
                                    );
                                  })()}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div data-tour="novasol-descricao-busca" className="space-y-2">
                            <label className="text-[11px] font-bold block" style={{ color: 'var(--ink-muted)' }}>
                              Material *
                            </label>
                            <button
                              type="button"
                              onClick={() => setBuscaModalIndex(index)}
                              className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90 cursor-pointer"
                              style={{ background: 'var(--brand)' }}
                            >
                              <Search className="h-4 w-4" />
                              Buscar no catálogo SAP
                            </button>
                            <button
                              type="button"
                              onClick={() => solicitarCadastroSap(index)}
                              className="text-[11px] font-bold underline cursor-pointer"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              Não encontrei o material — solicitar cadastro no SAP
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Qtd — aceita números inteiros ou dízimas/fracionários (ex: 0,35 ou 1.5) */}
                      <div className="sm:col-span-2 sm:max-w-[160px]">
                        <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--ink-muted)' }}>Qtd *</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          placeholder="Ex.: 1 ou 0,35"
                          value={it.quantity}
                          onChange={(e) => {
                            const val = e.target.value.trimStart();
                            const normalizado = val.replace(',', '.');
                            if (val === '' || val === ',' || val === '.' || /^\d+(\.\d*)?$/.test(normalizado) || /^\.\d*$/.test(normalizado)) {
                              handleItemChange(index, 'quantity', val);
                            }
                          }}
                          onBlur={(e) => {
                            const val = String(e.target.value ?? '').trim();
                            if (val.startsWith(',')) {
                              handleItemChange(index, 'quantity', '0' + val);
                            } else if (val.startsWith('.')) {
                              handleItemChange(index, 'quantity', '0' + val);
                            } else if (val.endsWith(',') || val.endsWith('.')) {
                              handleItemChange(index, 'quantity', val.slice(0, -1));
                            }
                          }}
                          className="w-full rounded border py-1 px-2 text-sm tabular transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                          style={fieldStyle}
                        />
                      </div>

                      {/* Un — quando o material vem do catálogo, a unidade é a
                          do cadastro SAP e fica travada (sem opção de mudar). Só
                          item genérico e item ainda sem código escolhem à mão. */}
                      {!ehServico && (
                        <div className="sm:col-span-2 sm:max-w-[160px]">
                          <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--ink-muted)' }}>Un. *</label>
                          {!it.is_generic && it.sap_code && it.unit ? (
                            <div
                              title="Unidade definida pelo cadastro do material no SAP"
                              className="w-full rounded border py-1 px-1.5 text-sm font-bold flex items-center"
                              style={{ ...fieldStyle, background: 'var(--surface-sunken)', color: 'var(--ink-secondary)' }}
                            >
                              {it.unit}
                            </div>
                          ) : (
                            <select
                              required
                              value={it.unit}
                              onChange={(e) => handleItemChange(index, 'unit', e.target.value)}
                              className="w-full rounded border py-1 px-1.5 text-sm cursor-pointer transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                              style={fieldStyle}
                            >
                              <option value="">Selecione...</option>
                              {UNIDADES.map(un => (
                                <option key={un} value={un}>{un}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Chips de estoque/RM/pedido + texto técnico do catálogo
                        SAP — só aparecem depois que o item é selecionado no
                        dropdown ou autopreenchido pelo código; são ficha do
                        catálogo, não dado do item. Chips vêm em cima do texto
                        técnico: são o resumo, o texto é o detalhe. */}
                    {((it.sinais && it.sinais.length > 0) || it.technical_text) && (
                      <div className="space-y-1.5">
                        <SinalChips chips={it.sinais || []} />
                        {it.technical_text && (
                          <div>
                            <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--ink-muted)' }}>
                              Texto Técnico (Catálogo SAP)
                            </label>
                            <p
                              className="w-full rounded border py-1.5 px-2 text-[12px] leading-relaxed"
                              style={{ ...fieldStyle, background: 'var(--surface-sunken)', color: 'var(--ink-secondary)' }}
                            >
                              {it.technical_text}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Book de EPIs — só para EPI (grupo SAP de EPI ou item do Book). */}
                    <AvisoBookEpi status={epiPorCodigo.get(chaveCodigoSapEpi(it.sap_code))} />

                    {/* Item de imobilizado — código SAP de 5 dígitos. Precisa de
                        número de imobilizado e de aviso prévio à contabilidade. */}
                    {!ehServico && !it.is_generic && ehItemImobilizado(it.sap_code) && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 dark:border-amber-800 dark:bg-amber-950/30">
                        <p className="text-[12px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Código de 5 dígitos: item de imobilizado
                        </p>
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">
                          Itens de imobilizado precisam de número de imobilizado e a contabilidade
                          tem que ser avisada antes da compra. Confirme os dois pontos abaixo para enviar.
                        </p>
                        <label className="flex items-start gap-2 text-[12px] font-semibold text-amber-900 dark:text-amber-200 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={it.imobilizado_confirmado || false}
                            onChange={(e) => patchItem(index, { imobilizado_confirmado: e.target.checked })}
                            className="mt-0.5 rounded cursor-pointer"
                            style={{ accentColor: 'var(--status-warning)' }}
                          />
                          Confirmo que este é um item de imobilizado (ativo).
                        </label>
                        <label className="flex items-start gap-2 text-[12px] font-semibold text-amber-900 dark:text-amber-200 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={it.contabilidade_avisada || false}
                            onChange={(e) => patchItem(index, { contabilidade_avisada: e.target.checked })}
                            className="mt-0.5 rounded cursor-pointer"
                            style={{ accentColor: 'var(--status-warning)' }}
                          />
                          Já avisei a contabilidade sobre este item.
                        </label>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {/* Marca — só faz sentido para material; serviço não tem
                          fabricante nem "ou similar". */}
                      {!ehServico && (
                        <div>
                          <label className="text-[11px] font-bold flex items-center justify-between mb-1" style={{ color: 'var(--ink-muted)' }}>
                            <span>Marca / Fabricante</span>
                            <label className="inline-flex items-center gap-1 text-[11px] font-normal cursor-pointer" style={{ color: 'var(--ink-muted)' }}>
                              <input
                                type="checkbox"
                                checked={it.is_similar_allowed}
                                onChange={(e) => handleItemChange(index, 'is_similar_allowed', e.target.checked)}
                                style={{ accentColor: 'var(--brand)' }}
                              /> ou similar
                            </label>
                          </label>
                          <input
                            type="text"
                            placeholder="Marca sugerida"
                            value={it.brand}
                            onChange={(e) => handleItemChange(index, 'brand', e.target.value)}
                            className="w-full rounded border py-1 px-2 text-sm transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                            style={fieldStyle}
                          />
                        </div>
                      )}

                      {/* Fornecedor */}
                      <div>
                        <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--ink-muted)' }}>
                          {ehServico ? 'Prestador sugerido' : 'Fornecedor sugerido'}
                        </label>
                        <input
                          type="text"
                          placeholder={ehServico ? 'Sugestão de prestador' : 'Sugestão de distribuidor'}
                          value={it.suggested_supplier}
                          onChange={(e) => handleItemChange(index, 'suggested_supplier', e.target.value)}
                          className="w-full rounded border py-1 px-2 text-sm transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                          style={fieldStyle}
                        />
                      </div>

                      {/* Setor destinatário — só compra direta: o almoxarifado separa o material para ele no recebimento */}
                      {tipoCompra === 'Direta' && (
                        <div>
                          <label className="text-[11px] font-bold flex items-center gap-1 mb-1" style={{ color: 'var(--ink-muted)' }}>
                            <Building2 className="h-3 w-3" /> Setor destinatário *
                          </label>
                          <select
                            value={it.setor_destinatario || ''}
                            onChange={(e) => patchItem(index, { setor_destinatario: e.target.value })}
                            className="w-full rounded border py-1 px-2 text-sm transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                            style={fieldStyle}
                          >
                            <option value="">Selecione o setor…</option>
                            {setoresDestino.map(nome => <option key={nome} value={nome}>{nome}</option>)}
                            {/* Valor já gravado que saiu da lista (setor inativado): não some ao editar. */}
                            {it.setor_destinatario && !setoresDestino.includes(it.setor_destinatario) && (
                              <option value={it.setor_destinatario}>{it.setor_destinatario}</option>
                            )}
                          </select>
                        </div>
                      )}

                      {/* Link de Referência de Compra (opcional) */}
                      <div>
                        <label className="text-[11px] font-bold flex items-center gap-1 mb-1" style={{ color: 'var(--ink-muted)' }}>
                          <LinkIcon className="h-3 w-3" /> Link de referência
                        </label>
                        <input
                          type="url"
                          placeholder="https://site.com.br/produto"
                          value={it.reference_link || ''}
                          onChange={(e) => handleItemChange(index, 'reference_link', e.target.value)}
                          className="w-full rounded border py-1 px-2 text-sm transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                          style={fieldStyle}
                        />
                      </div>

                      {/* Estimativa de valor */}
                      <div>
                        <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--ink-muted)' }}>Estimativa (R$)</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          placeholder="R$ Estimado"
                          value={it.estimated_value}
                          onChange={(e) => handleItemChange(index, 'estimated_value', Number(e.target.value))}
                          className="w-full rounded border py-1 px-2 text-sm tabular transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                          style={fieldStyle}
                        />
                      </div>
                    </div>

                    {/* Observação / Informações Técnicas — obrigatória para
                        item genérico: sem código SAP nem ficha de catálogo,
                        é o único lugar onde o comprador sabe o que comprar. */}
                    <div>
                      <label className="text-[11px] font-bold block mb-1" style={{ color: it.is_generic ? 'var(--status-critical)' : 'var(--ink-muted)' }}>
                        {ehServico ? 'Escopo / Detalhamento do serviço *' : `Observação / Informações Técnicas${it.is_generic ? ' * (ITEM GENÉRICO)' : ''}`}
                      </label>
                      <textarea
                        rows={ehServico ? 3 : 2}
                        required={ehServico || it.is_generic || false}
                        placeholder={ehServico
                          ? 'O que será executado, onde, prazo, periodicidade, requisitos de segurança...'
                          : it.is_generic
                            ? 'ITEM GENÉRICO: Detalhe as especificações técnicas, aplicação e requisitos do material...'
                            : 'Informações técnicas adicionais, observações ou especificações...'}
                        value={it.observation || ''}
                        onChange={(e) => handleItemChange(index, 'observation', e.target.value)}
                        onBlur={() => {
                          if (it.is_generic) {
                            patchItem(index, { observation: formatarObservacaoItemGenerico(it.observation) });
                          }
                        }}
                        className={`w-full rounded border py-1.5 px-2 text-sm transition-colors duration-150 focus:outline-2 focus:outline-offset-1 ${
                          it.is_generic ? 'border-rose-300 dark:border-rose-800 font-semibold' : ''
                        }`}
                        style={it.is_generic ? {} : fieldStyle}
                      />
                    </div>

                    {/* Anexos do item — foto da peça, etiqueta com código,
                        ficha técnica. O comprador vê a imagem ao lado do item
                        certo, não solta na solicitação. */}
                    <div>
                      <label className="text-[11px] font-bold block mb-1" style={{ color: ehServico && it.regularizacao_servico ? 'var(--status-warning)' : 'var(--ink-muted)' }}>
                        {ehServico
                          ? it.regularizacao_servico
                            ? 'Documento da regularização * (cotação, NF, print do e-mail...)'
                            : 'Fotos / documentos do serviço'
                          : 'Fotos / documentos do item'}
                      </label>
                      {/* Em edição, os anexos já enviados aparecem como
                          somente-leitura; os novos entram pelo seletor abaixo. */}
                      {editandoId && (
                        <div className="mb-2">
                          <AttachmentGallery
                            requestId={editandoId}
                            itemId={it.id}
                            onDelete={(anexoId) => localDb.deleteAttachment(anexoId)}
                          />
                        </div>
                      )}
                      <AttachmentPicker
                        value={it.attachments || []}
                        onChange={(anexos) => handleItemChange(index, 'attachments', anexos)}
                        reusedValue={it.reusedAttachments || []}
                        onReusedChange={(anexos) => handleItemChange(index, 'reusedAttachments', anexos)}
                        materialCode={it.sap_code?.trim() ? it.sap_code.trim() : undefined}
                        label="Anexar foto ou PDF"
                      />
                    </div>
                  </div>
                ))}
                </div>
              </div>

              {/* Justificativa text */}
              <div data-tour="novasol-justificativa" className="pt-2">
                <label className={labelClass} style={labelStyle}>Justificativa e Especificações Técnicas *</label>
                <textarea
                  required
                  rows={4}
                  placeholder="Detalhamento técnico do que se busca e justificativa da aplicação na Torres Eólicas do Nordeste."
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  className="w-full rounded-lg border py-2 px-3 text-base transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                  style={fieldStyle}
                />
              </div>
            </div>
          )}

          {activeTab === 'cadastro_sap' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass} style={labelStyle}>Tipo de cadastro</label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-sunken)' }}>
                    {(['Item', 'Fornecedor'] as const).map(type => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setRegistrationType(type)}
                        aria-pressed={registrationType === type}
                        className="rounded py-1.5 text-center text-sm font-bold uppercase cursor-pointer transition-colors duration-150"
                        style={
                          registrationType === type
                            ? { background: 'var(--brand)', color: '#ffffff' }
                            : { color: 'var(--ink-muted)' }
                        }
                      >
                        {type === 'Item' ? 'Item' : 'Fornecedor'}
                      </button>
                    ))}
                  </div>
                </div>

                {registrationType === 'Fornecedor' ? (
                  <div>
                    <label className={labelClass} style={labelStyle}>Operação</label>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--hairline)', background: 'var(--surface-sunken)' }}>
                      <button
                        type="button"
                        onClick={() => setSapFornecedorOperacao('novo')}
                        aria-pressed={sapFornecedorOperacao === 'novo'}
                        className="rounded py-1.5 text-center text-sm font-bold cursor-pointer transition-colors duration-150"
                        style={
                          sapFornecedorOperacao === 'novo'
                            ? { background: 'var(--brand)', color: '#ffffff' }
                            : { color: 'var(--ink-muted)' }
                        }
                      >
                        Novo Cadastro
                      </button>
                      <button
                        type="button"
                        onClick={() => setSapFornecedorOperacao('atualizacao')}
                        aria-pressed={sapFornecedorOperacao === 'atualizacao'}
                        className="rounded py-1.5 text-center text-sm font-bold cursor-pointer transition-colors duration-150"
                        style={
                          sapFornecedorOperacao === 'atualizacao'
                            ? { background: 'var(--brand)', color: '#ffffff' }
                            : { color: 'var(--ink-muted)' }
                        }
                      >
                        Atualização de cadastro
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className={labelClass} style={labelStyle}>Nome / Descrição Curta *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: CHAPA DE AÇO 12MM"
                      value={sapRegName}
                      onChange={(e) => setSapRegName(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>
                )}
              </div>

              {registrationType === 'Fornecedor' && sapFornecedorOperacao === 'atualizacao' && (
                <div
                  className="rounded-lg border p-3 flex items-start gap-2.5"
                  style={{
                    borderColor: 'color-mix(in srgb, var(--brand-amber, #d97706) 30%, transparent)',
                    background: 'color-mix(in srgb, var(--brand-amber, #f59e0b) 8%, var(--surface-card))'
                  }}
                >
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div className="text-xs">
                    <p className="font-bold text-amber-900">Atualização de cadastro</p>
                    <p className="text-amber-800/90 mt-0.5">
                      Preencha apenas os campos que vão mudar. Os campos marcados com NOVO são opcionais.
                    </p>
                  </div>
                </div>
              )}

              {registrationType === 'Fornecedor' && sapFornecedorOperacao === 'novo' && (
                <div className="space-y-3">
                  <div>
                    <label className={labelClass} style={labelStyle}>CNPJ *</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        placeholder="00.000.000/0001-00"
                        value={sapRegBrand}
                        onChange={(e) => { setSapRegBrand(formatarCnpj(e.target.value)); setSapCnpjErro(''); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleBuscarCnpj(); } }}
                        className={fieldClass}
                        style={fieldStyle}
                      />
                      <button
                        type="button"
                        onClick={handleBuscarCnpj}
                        disabled={sapCnpjBuscando || !sapRegBrand.trim()}
                        className="shrink-0 inline-flex items-center gap-1.5 rounded-lg px-4 text-sm font-bold text-white disabled:opacity-50 cursor-pointer transition-colors"
                        style={{ background: 'var(--brand)' }}
                      >
                        {sapCnpjBuscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                        Buscar
                      </button>
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                      Consulta a base pública da Receita (BrasilAPI) e mostra os dados no painel de referência.
                      Os campos abaixo <strong>não são preenchidos</strong> — copie o que precisar e confirme o regime.
                    </p>
                    {sapCnpjErro && <p className="mt-1 text-xs font-semibold text-red-600">{sapCnpjErro}</p>}
                  </div>

                  {sapCnpjInfo && (
                    <div
                      className="rounded-lg border p-3 text-xs space-y-1"
                      style={{ borderColor: 'var(--hairline)', background: 'var(--surface-sunken)' }}
                    >
                      <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                        Consulta Receita — referência (não preenche o formulário)
                      </p>
                      <p className="font-bold" style={{ color: 'var(--ink)' }}>{sapCnpjInfo.razaoSocial || '—'}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5" style={{ color: 'var(--ink-muted)' }}>
                        {sapCnpjInfo.nomeFantasia && <span className="sm:col-span-2">Nome fantasia: {sapCnpjInfo.nomeFantasia}</span>}
                        <span>CNPJ: {sapCnpjInfo.cnpj}</span>
                        <span>Situação: <strong>{sapCnpjInfo.situacaoCadastral || '—'}</strong></span>
                        <span>Porte: {sapCnpjInfo.porte || '—'}</span>
                        <span>Natureza jurídica: {sapCnpjInfo.naturezaJuridica || '—'}</span>
                        {sapCnpjInfo.cnaePrincipal && <span className="sm:col-span-2">CNAE: {sapCnpjInfo.cnaePrincipal}</span>}
                        {sapCnpjInfo.endereco && (
                          <span className="sm:col-span-2">
                            {[sapCnpjInfo.endereco, sapCnpjInfo.municipio, sapCnpjInfo.uf, sapCnpjInfo.cep].filter(Boolean).join(' - ')}
                          </span>
                        )}
                        {sapCnpjInfo.email && <span>E-mail: {sapCnpjInfo.email}</span>}
                        {sapCnpjInfo.telefone && <span>Telefone: {sapCnpjInfo.telefone}</span>}
                      </div>
                      <p className="pt-0.5" style={{ color: 'var(--ink-muted)' }}>
                        Regime sugerido pela Receita: <strong>{sapCnpjInfo.regimeSugerido}</strong> — confirme abaixo.
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClass} style={labelStyle}>Regime tributário (confirmar)</label>
                      <select
                        value={sapRegimeTributario}
                        onChange={(e) => { setSapRegimeTributario(e.target.value); if (e.target.value !== 'MEI') setSapMeiCpf(''); }}
                        className={`${fieldClass} cursor-pointer`}
                        style={fieldStyle}
                      >
                        <option value="">Selecione...</option>
                        {REGIMES_TRIBUTARIOS.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </div>

                    {meiExigeCpf && (
                      <div>
                        <label className={labelClass} style={labelStyle}>CPF do titular (MEI) *</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          placeholder="000.000.000-00"
                          value={sapMeiCpf}
                          onChange={(e) => setSapMeiCpf(formatarCpf(e.target.value))}
                          className={fieldClass}
                          style={fieldStyle}
                        />
                      </div>
                    )}
                  </div>

                  {meiExigeCpf && (
                    <div
                      className="rounded-lg border p-3 flex items-start gap-2.5"
                      style={{
                        borderColor: 'color-mix(in srgb, var(--brand-amber, #d97706) 30%, transparent)',
                        background: 'color-mix(in srgb, var(--brand-amber, #f59e0b) 8%, var(--surface-card))'
                      }}
                    >
                      <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                      <div className="text-xs">
                        <p className="font-bold text-amber-900">Fornecedor MEI — documentos por e-mail</p>
                        <p className="text-amber-800/90 mt-0.5">
                          Envie para o Suprimentos (ana.leite@ten.ind.br), por e-mail, a cópia do documento de
                          identificação com CPF do titular e um comprovante de residência atualizado. O cadastro
                          só avança após o recebimento — o CPF e este aviso seguem anexados à solicitação.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {registrationType === 'Fornecedor' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {sapFornecedorOperacao === 'atualizacao' ? (
                    <>
                      <div>
                        <label className={labelClass} style={labelStyle}>Código Fornecedor SAP *</label>
                        <input
                          type="text"
                          required
                          placeholder="Ex: 20004567"
                          value={sapVendorCode}
                          onChange={(e) => setSapVendorCode(e.target.value)}
                          className={fieldClass}
                          style={fieldStyle}
                        />
                      </div>
                      <div>
                        <label className={labelClass} style={labelStyle}>NOVO Razão Social / Nome Fantasia</label>
                        <input
                          type="text"
                          placeholder="Preencha apenas se for alterar"
                          value={sapRegName}
                          onChange={(e) => setSapRegName(e.target.value)}
                          className={fieldClass}
                          style={fieldStyle}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="sm:col-span-2">
                      <label className={labelClass} style={labelStyle}>Razão Social / Nome Fantasia *</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: METALURGICA JACOBINA LTDA"
                        value={sapRegName}
                        onChange={(e) => setSapRegName(e.target.value)}
                        className={fieldClass}
                        style={fieldStyle}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Fornecedor novo já capturou o CNPJ no campo de busca acima. */}
                {!(registrationType === 'Fornecedor' && sapFornecedorOperacao === 'novo') && (
                  <div>
                    <label className={labelClass} style={labelStyle}>
                      {registrationType === 'Item'
                        ? 'Fabricante *'
                        : 'NOVO CNPJ / Site corporativo'}
                    </label>
                    <input
                      type="text"
                      required={registrationType === 'Item'}
                      placeholder={registrationType === 'Item' ? 'Ex: Belgo Bekaert' : 'Ex: 00.000.000/0001-00'}
                      value={sapRegBrand}
                      onChange={(e) => setSapRegBrand(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>
                )}

                <div className={registrationType === 'Fornecedor' && sapFornecedorOperacao === 'novo' ? 'sm:col-span-2' : ''}>
                  <label className={labelClass} style={labelStyle}>
                    {registrationType === 'Item'
                      ? 'Fornecedor de Referência'
                      : sapFornecedorOperacao === 'atualizacao'
                        ? 'NOVO Representante / Contato'
                        : 'Representante / Contato'}
                  </label>
                  <input
                    type="text"
                    placeholder="Nome ou e-mail de contato do parceiro"
                    value={sapRegVendorInfo}
                    onChange={(e) => setSapRegVendorInfo(e.target.value)}
                    className={fieldClass}
                    style={fieldStyle}
                  />
                </div>
              </div>

              {registrationType === 'Fornecedor' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass} style={labelStyle}>
                      {sapFornecedorOperacao === 'atualizacao' ? 'NOVO Nome do Representante' : 'Nome do Representante'}
                    </label>
                    <input
                      type="text"
                      placeholder="Nome completo"
                      value={sapRepresentanteNome}
                      onChange={(e) => setSapRepresentanteNome(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>

                  <div>
                    <label className={labelClass} style={labelStyle}>
                      {sapFornecedorOperacao === 'atualizacao' ? 'NOVO Cargo' : 'Cargo'}
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Gerente de Vendas"
                      value={sapRepresentanteCargo}
                      onChange={(e) => setSapRepresentanteCargo(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>

                  <div>
                    <label className={labelClass} style={labelStyle}>
                      {sapFornecedorOperacao === 'atualizacao' ? 'NOVO Telefone' : 'Telefone'}
                    </label>
                    <input
                      type="tel"
                      placeholder="Ex: (11) 99999-9999"
                      value={sapRepresentanteTelefone}
                      onChange={(e) => setSapRepresentanteTelefone(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>

                  <div>
                    <label className={labelClass} style={labelStyle}>
                      {sapFornecedorOperacao === 'atualizacao' ? 'NOVO E-mail' : 'E-mail'}
                    </label>
                    <input
                      type="email"
                      placeholder="Ex: email@empresa.com"
                      value={sapRepresentanteEmail}
                      onChange={(e) => setSapRepresentanteEmail(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>
                </div>
              )}

              {registrationType === 'Item' && (
                <div>
                  <label className={labelClass} style={labelStyle}>Especificações Técnicas *</label>
                  <textarea
                    required
                    rows={3}
                    placeholder="Dimensões, padrão de materiais, certificado de calibração necessário ou outras informações mínimas para que o setor de Suprimentos valide o cadastro."
                    value={sapRegSpecs}
                    onChange={(e) => setSapRegSpecs(e.target.value)}
                    className="w-full rounded-lg border py-2 px-3 text-base transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                    style={fieldStyle}
                  />
                </div>
              )}

              <div data-tour="novasol-justificativa">
                <label className={labelClass} style={labelStyle}>
                  {registrationType === 'Fornecedor' && sapFornecedorOperacao === 'atualizacao'
                    ? 'Justificativa da alteração *'
                    : 'Justificativa de necessidade *'}
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder={
                    registrationType === 'Item'
                      ? 'Por que é necessário criar este novo item ou homologar este fornecedor?'
                      : sapFornecedorOperacao === 'atualizacao'
                        ? 'Explique o motivo da alteração cadastral e o que vai mudar.'
                        : 'Por que é necessário homologar este novo fornecedor?'
                  }
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  className="w-full rounded-lg border py-2 px-3 text-base transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                  style={fieldStyle}
                />
              </div>

              {/* Anexos da solicitação: é o que evita o vaivém de
                  "Solicitar Esclarecimento" pedindo a ficha técnica que o
                  solicitante já tinha em mãos. */}
              <div>
                <label className={labelClass} style={labelStyle}>
                  {registrationType === 'Item'
                    ? 'Fotos do item, etiqueta ou ficha técnica'
                    : 'Cartão CNPJ, catálogo ou documentos do fornecedor (até 10 arquivos)'}
                </label>
                {editandoId && (
                  <div className="mb-2">
                    <AttachmentGallery
                      requestId={editandoId}
                      onDelete={(anexoId) => localDb.deleteAttachment(anexoId)}
                    />
                  </div>
                )}
                <AttachmentPicker
                  value={sapAttachments}
                  onChange={setSapAttachments}
                  max={limiteAnexosCadastroSap(registrationType)}
                  label="Anexar imagem ou PDF"
                />
              </div>
            </div>
          )}

          {activeTab === 'chamado' && (
            <div className="space-y-4">
              <div>
                <label className={labelClass} style={labelStyle}>Setor solicitante *</label>
                <select
                  value={chamadoSectorId}
                  onChange={(e) => setChamadoSectorId(e.target.value)}
                  required
                  className={`${fieldClass} cursor-pointer`}
                  style={fieldStyle}
                >
                  <option value="">Selecione seu setor...</option>
                  {sectors.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              {/* Step 1: Support Sector Card Selectors */}
              <div className="space-y-1.5">
                <label className={labelClass} style={labelStyle}>Destino do chamado *</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {sectors.filter(s => s.helpdesk_enabled).map(s => {
                    const Icon = SECTOR_ICON[s.name] || Wrench;
                    const active = helpdeskSectorId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => { setHelpdeskSectorId(s.id); setHelpdeskCategory(''); setDadosTi({}); }}
                        aria-pressed={active}
                        className="flex items-center gap-3 p-4 rounded-xl border text-left cursor-pointer transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
                        style={{
                          borderColor: active ? 'var(--brand)' : 'var(--hairline)',
                          background: active ? 'var(--brand-wash)' : 'var(--surface-card)',
                          color: active ? 'var(--brand-strong)' : 'var(--ink-secondary)',
                          outlineColor: 'var(--brand)',
                        }}
                      >
                        <Icon className="h-6 w-6 shrink-0" />
                        <div>
                          <p className="text-sm font-bold" style={{ color: active ? 'var(--brand-strong)' : 'var(--ink-primary)' }}>{s.name}</p>
                          <p className="text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>Suporte habilitado</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {isDestinoJuridico && (
                <div>
                  <label className={labelClass} style={labelStyle}>Título da solicitação *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex.: Análise de minuta - fornecimento de EPIs"
                    value={juridicoTitulo}
                    onChange={(e) => setJuridicoTitulo(e.target.value)}
                    className={fieldClass}
                    style={fieldStyle}
                  />
                </div>
              )}

              {isDestinoSuprimentos ? (
                <div>
                  <label className={labelClass} style={labelStyle}>Categoria *</label>
                  <select
                    value={helpdeskCategory}
                    onChange={(e) => setHelpdeskCategory(e.target.value)}
                    required
                    className={`${fieldClass} cursor-pointer`}
                    style={fieldStyle}
                  >
                    <option value="">Selecione a categoria...</option>
                    {CATEGORIAS_SUPRIMENTOS.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
              ) : (
              <div className={`grid grid-cols-1 gap-4 ${isDestinoTi ? '' : 'sm:grid-cols-2'}`}>
                <div>
                  <label className={labelClass} style={labelStyle}>Categoria do incidente/pedido *</label>
                  <select
                    value={helpdeskCategory}
                    onChange={(e) => { setHelpdeskCategory(e.target.value); setDadosTi({}); }}
                    required
                    className={`${fieldClass} cursor-pointer`}
                    style={fieldStyle}
                  >
                    <option value="">Selecione a categoria...</option>
                    {activeCategoryList.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                {isDestinoJuridico ? (
                  <div>
                    <label className={labelClass} style={labelStyle}>Tipo de contrato {isJuridicoAssinatura ? '(opcional)' : '*'}</label>
                    <select
                      value={juridicoTipoContrato}
                      onChange={(e) => setJuridicoTipoContrato(e.target.value)}
                      required={!isJuridicoAssinatura}
                      className={`${fieldClass} cursor-pointer`}
                      style={fieldStyle}
                    >
                      <option value="">Selecione...</option>
                      {TIPOS_CONTRATO_JURIDICO.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                ) : isDestinoTi ? null : (
                  <div>
                    <label className={labelClass} style={labelStyle}>
                      Local de ocorrência {helpdeskSectorId === '3' ? '*' : '(Opcional)'}
                    </label>
                    <input
                      type="text"
                      required={helpdeskSectorId === '3'} // Required for Facilities
                      placeholder="Ex: Galpão B, Ponte Rolante ou Sala de Reunião 104"
                      value={helpdeskLocal}
                      onChange={(e) => setHelpdeskLocal(e.target.value)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>
                )}
              </div>
              )}

              {isDestinoTi && (
                <CamposChamadoTi categoria={helpdeskCategory} dados={dadosTi} onChange={setDadosTi} />
              )}

              {isDestinoJuridico && (
                <div>
                  <label className={labelClass} style={labelStyle}>Fornecedor / terceiro {isJuridicoAssinatura ? '(opcional)' : '*'}</label>
                  <input
                    type="text"
                    required={!isJuridicoAssinatura}
                    placeholder="Razão social"
                    value={juridicoFornecedor}
                    onChange={(e) => setJuridicoFornecedor(e.target.value)}
                    className={fieldClass}
                    style={fieldStyle}
                  />
                </div>
              )}

              {isSupPendencia ? (
                <div data-tour="novasol-justificativa" className="space-y-3">
                  {renderClassificacao(true)}

                  <div>
                    <label className={labelClass} style={labelStyle}>
                      Pendências de processamento — cole o texto da planilha *
                    </label>
                    <textarea
                      required
                      rows={8}
                      placeholder={
                        'Cole aqui o bloco copiado da planilha, com o cabeçalho. Dois modelos são aceitos:\n' +
                        '• NFS-e: Número da NFS-e · NFS-e Cancelada · Data Emissão NFS-e · Fornecedor · Nome Fornecedor · OBSERVAÇÃO · Valor da NFS-e · Mês de Competência\n' +
                        '• Lançamentos SAP: STATUS · Número de documento de nove posições · Data da Emissão · Séries · UF emissor · Chegou ? · Nome do Fornecedor · Documento de compras · OBSERVAÇÕES · COMPRADOR · DATA ENVIO'
                      }
                      value={pendenciasTexto}
                      onChange={(e) => setPendenciasTexto(e.target.value)}
                      className="w-full rounded-lg border py-2 px-3 text-sm font-mono transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                      style={fieldStyle}
                    />
                    <p className="text-[11px] mt-1" style={{ color: 'var(--ink-muted)' }}>
                      Aceita a colagem direta do Excel (colunas separadas por tabulação) ou uma célula por linha.
                      O modelo é reconhecido pelo cabeçalho colado.
                    </p>
                  </div>

                  {pendenciasParse.erros.length > 0 && (
                    <div
                      className="rounded-lg border p-3 text-[12px] space-y-1"
                      style={{
                        borderColor: 'var(--status-serious)',
                        background: 'color-mix(in srgb, var(--status-serious) 8%, transparent)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {pendenciasParse.erros.map((msg, i) => (
                        <p key={i} className="flex items-start gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" style={{ color: 'var(--status-serious)' }} />
                          <span>{msg}</span>
                        </p>
                      ))}
                    </div>
                  )}

                  {pendenciasParse.linhas.length > 0 && (
                    <div className="rounded-lg border overflow-hidden" style={{ borderColor: 'var(--hairline)' }}>
                      <div
                        className="px-3 py-1.5 text-[11px] font-bold flex items-center justify-between"
                        style={{ background: 'var(--surface-sunken)', color: 'var(--ink-secondary)' }}
                      >
                        <span>
                          {pendenciasParse.linhas.length} registro(s) reconhecido(s)
                          {' · '}
                          {pendenciasParse.modelo === 'documento' ? 'Lançamentos SAP' : 'NFS-e'}
                          {' · '}
                          {pendenciasParse.linhas.length === 1 ? 'abre 1 chamado' : `abre ${pendenciasParse.linhas.length} chamados, um por documento`}
                        </span>
                        {pendenciasParse.modelo === 'nfse' && (
                          <span>Total: {formatBRL(somarValores(pendenciasParse.linhas))}</span>
                        )}
                      </div>
                      <div className="max-h-56 overflow-auto">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr style={{ color: 'var(--ink-muted)' }}>
                              {resumoColunas(pendenciasParse.modelo).map(col => (
                                <th key={col} className="text-left font-bold px-2 py-1 whitespace-nowrap">{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {linhasPendencia.map((l, i) => (
                              <tr key={i} className="border-t" style={{ borderColor: 'var(--hairline)' }}>
                                {resumoValores(l).map((val, c) => (
                                  <td
                                    key={c}
                                    className={`px-2 py-1 ${c === 0 ? 'font-mono' : ''} ${c === 2 ? 'truncate max-w-[200px]' : ''}`}
                                    style={{ color: c === 0 ? 'var(--ink-primary)' : 'var(--ink-secondary)' }}
                                    title={c === 2 ? val : undefined}
                                  >
                                    {val || '—'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {pendenciasParse.modelo === 'documento' && (
                        <p className="px-3 py-1.5 text-[11px] border-t" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-muted)' }}>
                          {buscandoCompradores
                            ? 'Buscando o comprador de cada PO…'
                            : `Comprador = quem colocou o PO (ZL0132), com o grupo de compras. ${
                                linhasPendencia.filter(l => !l.comprador_grupo).length > 0
                                  ? `${linhasPendencia.filter(l => !l.comprador_grupo).length} PO(s) não encontrado(s): fica o nome da planilha.`
                                  : ''
                              }`}
                        </p>
                      )}
                    </div>
                  )}

                  <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    Ao enviar, cada documento vira um chamado próprio, vinculado ao comprador que colocou o PO (ele é
                    notificado). Abre um e-mail para <strong>suprimentosten@ten.ind.br</strong> com todos os chamados e a
                    classificação — você é notificado a cada baixa.
                  </p>
                </div>
              ) : isAjustePedido ? (
                <div data-tour="novasol-justificativa" className="space-y-4">
                  <div>
                    <label className={labelClass} style={labelStyle}>Demanda *</label>
                    <textarea
                      required
                      rows={10}
                      placeholder="Descreva o ajuste necessário no pedido: o que precisa mudar e por quê."
                      value={ajusteDemanda}
                      onChange={(e) => setAjusteDemanda(e.target.value)}
                      className="w-full rounded-lg border py-2 px-3 text-base leading-relaxed transition-colors duration-150 focus:outline-2 focus:outline-offset-1 resize-y min-h-[10rem]"
                      style={fieldStyle}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className={labelClass} style={labelStyle}>Número da NF *</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: 000014252"
                        value={ajusteNf}
                        onChange={(e) => setAjusteNf(e.target.value)}
                        className={fieldClass}
                        style={fieldStyle}
                      />
                    </div>
                    <div>
                      <label className={labelClass} style={labelStyle}>Número do Pedido *</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: 4100455805"
                        value={ajustePedido}
                        onChange={(e) => setAjustePedido(e.target.value)}
                        className={fieldClass}
                        style={fieldStyle}
                      />
                    </div>
                    <div>
                      <label className={labelClass} style={labelStyle}>Nome do Fornecedor *</label>
                      <input
                        type="text"
                        required
                        placeholder="RAZÃO SOCIAL DO FORNECEDOR"
                        value={ajusteFornecedor}
                        onChange={(e) => setAjusteFornecedor(e.target.value.toLocaleUpperCase('pt-BR'))}
                        className={fieldClass}
                        style={{ ...fieldStyle, textTransform: 'uppercase' }}
                      />
                    </div>
                    <div>
                      <label className={labelClass} style={labelStyle}>Comprador (opcional)</label>
                      <select
                        value={ajusteComprador}
                        onChange={(e) => setAjusteComprador(e.target.value)}
                        className={`${fieldClass} cursor-pointer`}
                        style={fieldStyle}
                      >
                        <option value="">Sem comprador definido</option>
                        {compradorNomes.map(nome => (
                          <option key={nome} value={nome}>{nome}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {renderClassificacao(false)}

                  <div>
                    <label className={labelClass} style={labelStyle}>Anexos do pedido — imagem, print ou PDF *</label>
                    <ImagesPasteInput
                      value={ajusteImagens}
                      onChange={setAjusteImagens}
                      hint="Aceita imagem (comprimida automaticamente) e PDF — a NF ou o pedido do fornecedor podem ir como vieram. Os anexos aparecem no chamado, na página de Pendências do Suprimentos."
                    />
                  </div>

                  <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    NF, Pedido e Fornecedor vão no título do e-mail enviado para{' '}
                    <strong>suprimentosten@ten.ind.br</strong>. As imagens ficam anexadas ao chamado no SISTEN — o Suprimentos
                    dá baixa e você é notificado.
                  </p>
                </div>
              ) : isDestinoSuprimentos ? (
                <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
                  Selecione a categoria acima para continuar.
                </p>
              ) : (
              <div data-tour="novasol-justificativa">
                <label className={labelClass} style={labelStyle}>
                  {isDestinoTi && !descricaoObrigatoriaTi(helpdeskCategory)
                    ? 'Observações (opcional)'
                    : `Descrição detalhada ${isJuridicoAssinatura ? '(opcional)' : '*'}`}
                </label>
                <textarea
                  required={!isJuridicoAssinatura && !(isDestinoTi && !descricaoObrigatoriaTi(helpdeskCategory))}
                  rows={4}
                  placeholder={isDestinoTi
                    ? placeholderDescricaoTi(helpdeskCategory)
                    : 'Descreva as características do erro, mensagens de sistema apresentadas, impactos causados no setor, e passos já efetuados para tentar resolver.'}
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  className="w-full rounded-lg border py-2 px-3 text-base transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                  style={fieldStyle}
                />
              </div>
              )}
            </div>
          )}
        </div>
        </div>
        {/* fim da coluna principal */}

        {/* Painel lateral: quando + criticidade + envio. Fica sticky para
            continuar alcançável enquanto a lista de itens cresce na coluna
            principal, e some do fluxo sticky abaixo de xl (empilha normal). */}
        <div className="space-y-6 xl:sticky xl:top-6">
          {activeTab === 'compra' && (
            <div data-tour="novasol-prazo" className="rounded-xl border p-5 shadow-xs space-y-3 reveal" style={cardStyle}>
              <h3 className="font-bold text-base flex items-center gap-2 border-b pb-3" style={{ color: 'var(--ink-primary)', borderColor: 'var(--hairline)' }}>
                <Calendar className="h-4 w-4" style={{ color: 'var(--ink-muted)' }} />
                Pra quando?
              </h3>
              <div className="space-y-2">
                <label className={labelClass} style={labelStyle}>Data Limite de Necessidade no Almoxarifado *</label>
                <input
                  type="date"
                  required
                  min="2026-07-05" // Standard min local date
                  value={dataNecessidade}
                  onChange={(e) => setDataNecessidade(e.target.value)}
                  className="w-full rounded-lg border py-2 px-3 text-base cursor-pointer transition-colors duration-150 focus:outline-2 focus:outline-offset-1"
                  style={fieldStyle}
                />
                <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>Considere o SLA de compra e o lead time logístico da empresa.</p>
              </div>
            </div>
          )}

          <div data-tour="novasol-criticidade" className="rounded-xl border p-5 shadow-xs space-y-3 reveal" style={cardStyle}>
            <h3 className="font-bold text-base flex items-center gap-2 border-b pb-3" style={{ color: 'var(--ink-primary)', borderColor: 'var(--hairline)' }}>
              <Gauge className="h-4 w-4" style={{ color: 'var(--ink-muted)' }} />
              Qual a criticidade?
            </h3>
            {/* Lista vertical: no painel lateral de 360px, uma grade de 5
                colunas ficaria ilegível. Abaixo de xl a coluna volta a ser
                larga (a página é uma só até lá), e 5 colunas cabem bem. */}
            <div className="grid grid-cols-1 sm:grid-cols-5 xl:grid-cols-1 gap-2 stagger">
              {getCriticalityCards().map((card) => {
                const active = criticality === card.level;
                const token = criticalityToken(card.level);
                const Icon = criticalityIcon(card.level);
                return (
                  <button
                    key={card.level}
                    type="button"
                    onClick={() => setCriticality(card.level)}
                    aria-pressed={active}
                    className="flex flex-col xl:flex-row xl:items-start xl:gap-2.5 text-left p-3 rounded-xl border transition-[transform,box-shadow] duration-200 cursor-pointer hover:-translate-y-0.5 xl:hover:translate-y-0 xl:hover:translate-x-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{
                      borderColor: active ? token : 'var(--hairline)',
                      background: active ? `color-mix(in srgb, ${token} 10%, transparent)` : 'var(--surface-card)',
                      outlineColor: token,
                    }}
                  >
                    <div className="flex items-center gap-1.5 font-extrabold text-sm shrink-0" style={{ color: active ? token : 'var(--ink-primary)' }}>
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>Grau {card.level}</span>
                    </div>
                    <p className="mt-2 xl:mt-0 text-[11px] leading-relaxed font-medium" style={{ color: 'var(--ink-secondary)' }}>
                      {card.label}
                    </p>
                  </button>
                );
              })}
            </div>

            {criticality !== null && criticality >= 4 && (
              <div
                className="rounded-lg border p-3 flex items-start gap-2.5 text-[12px] reveal"
                style={{
                  borderColor: 'var(--status-serious)',
                  background: 'color-mix(in srgb, var(--status-serious) 8%, transparent)',
                  color: 'var(--ink-primary)',
                }}
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--status-serious)' }} />
                <div>
                  <strong>Criticidade alta.</strong>
                  <p className="mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                    Dispara notificação aos gestores e gera numeração prioritária. Justifique tecnicamente o prazo ou risco.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'chamado' && isDestinoJuridico && criticality !== null && (
              <div
                className="rounded-lg border p-3 flex items-start gap-2.5 text-[12px] reveal"
                style={{
                  borderColor: 'var(--brand)',
                  background: 'var(--brand-wash)',
                  color: 'var(--ink-primary)',
                }}
              >
                <Clock className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--brand-strong)' }} />
                <div>
                  <strong>Prazo estimado: {formatDateBR(calcularPrazoSlaJuridico(criticality))}</strong>
                  <p className="mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                    O SLA é calculado automaticamente pela criticidade selecionada.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Envio: botão primário cheio, sempre a vista dentro do painel
              fixo — antes ficava no fim da página, e uma lista longa de itens
              obrigava rolar tudo de volta pra enviar. */}
          <div data-tour="novasol-enviar" className="rounded-xl border p-5 shadow-xs space-y-2.5 reveal" style={cardStyle}>
            <button
              type="submit"
              disabled={uploadProgress || (activeTab === 'chamado' && suprimentosBloqueado)}
              className="w-full rounded-lg disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm py-2.5 px-6 transition-[background-color,transform] duration-150 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{ background: 'var(--brand)', outlineColor: 'var(--brand)' }}
            >
              {uploadProgress ? (
                <>
                  <Loader2 className="animate-spin h-4.5 w-4.5" />
                  <span>{editandoId ? 'Salvando alterações...' : 'Enviando solicitação...'}</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>{editandoId ? 'Salvar alterações' : 'Enviar solicitação'}</span>
                </>
              )}
            </button>

            {editandoId && (
              <p className="text-[12px] text-center" style={{ color: 'var(--ink-muted)' }}>
                {avisoEdicao(activeTab)}
              </p>
            )}

            {!editandoId && (
              <button
                type="button"
                onClick={handleResetForm}
                className="w-full rounded-lg border py-2 text-sm font-bold cursor-pointer transition-colors duration-150 hover:bg-[var(--surface-raised)] flex items-center justify-center gap-1.5"
                style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Limpar / Novo</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (editandoId) { onNavigate(`/solicitacoes?id=${editandoId}`); return; }
                clearDraft();
                onNavigate('/');
              }}
              className="w-full rounded-lg border py-2 text-sm font-bold cursor-pointer transition-colors duration-150 hover:bg-[var(--surface-raised)]"
              style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}
            >
              Cancelar
            </button>
          </div>
        </div>
      </form>

      {buscaModalIndex !== null && (
        <MaterialSearchModal
          // Leva o que já foi digitado na busca do item: quem clicou em
          // "Buscar" não deveria redigitar as palavras.
          termoInicial={items[buscaModalIndex]?.description || ''}
          areaUsuario={areaUsuario}
          onClose={() => setBuscaModalIndex(null)}
          onSelect={(mat, chips) => selecionarMaterial(buscaModalIndex, mat, chips)}
        />
      )}

      {tour.isOpen && (
        <TourSpotlight
          steps={NOVA_SOLICITACAO_TOUR_STEPS}
          stepIndex={tour.stepIndex}
          onNext={tour.next}
          onBack={tour.back}
          onClose={tour.close}
        />
      )}

      {confirmLimparRascunho && (
        <ConfirmDialog
          titulo="Limpar campos e apagar rascunho?"
          mensagem="Tem certeza de que deseja limpar todos os campos e apagar o rascunho salvo para começar uma nova solicitação?"
          confirmarLabel="Sim, limpar rascunho"
          variante="perigo"
          onConfirmar={confirmarResetForm}
          onCancelar={() => setConfirmLimparRascunho(false)}
        />
      )}

      {confirmSolicitarCadastro && (
        <ConfirmDialog
          titulo="Solicitar Cadastro SAP?"
          mensagem="Material fora do catálogo precisa ser cadastrado no SAP antes de ser comprado. Deseja abrir a solicitação de Cadastro SAP agora? Os itens já preenchidos nesta compra ficam guardados no rascunho."
          confirmarLabel="Abrir Cadastro SAP"
          onConfirmar={confirmarSolicitarCadastro}
          onCancelar={() => setConfirmSolicitarCadastro(false)}
        />
      )}

      {avisoEmailCadastro && (
        <ConfirmDialog
          titulo="Falta enviar o e-mail no Outlook"
          mensagem={
            <span>
              A solicitação foi criada. Ao confirmar, o SISTEN vai <strong>abrir uma janela de e-mail no Outlook</strong> já
              preenchida com os dados do cadastro. <strong>Você precisa enviar esse e-mail</strong> — a solicitação só entra na
              fila do setor responsável depois do envio.
              {avisoEmailCadastro.temAnexos && (
                <> Os anexos não vão no link: <strong>anexe os arquivos manualmente</strong> antes de enviar.</>
              )}
            </span>
          }
          confirmarLabel="Abrir e-mail no Outlook"
          cancelarLabel="Agora não"
          onConfirmar={confirmarAvisoEmailCadastro}
          onCancelar={dispensarAvisoEmailCadastro}
        />
      )}

      {itemParaRemover && (
        <ConfirmDialog
          titulo={`Remover item #${itemParaRemover.index + 1}?`}
          mensagem={
            <span>
              Tem certeza de que deseja remover o item <strong>{itemParaRemover.item.description || `#${itemParaRemover.index + 1}`}</strong> da solicitação?
            </span>
          }
          confirmarLabel="Sim, remover"
          variante="perigo"
          onConfirmar={confirmarRemoverItem}
          onCancelar={() => setItemParaRemover(null)}
        />
      )}

      {itemSemCodigoSap !== null && (
        <ConfirmDialog
          titulo={`Item ${itemSemCodigoSap + 1} sem código SAP`}
          confirmarLabel="Abrir cadastro do item"
          cancelarLabel="Voltar"
          mensagem={
            <div className="space-y-2 text-xs">
              <p>
                <strong>{items[itemSemCodigoSap]?.description || `Item ${itemSemCodigoSap + 1}`}</strong> está sem código SAP.
                Solicitação de compra só é aberta com o material do catálogo SAP — inclusive item genérico, que usa o código de referência.
              </p>
              <p>
                Procure o item no catálogo. Se ele não existir no SAP, abra o cadastro do item: os itens desta compra ficam guardados no rascunho.
              </p>
              <button
                type="button"
                onClick={() => { const i = itemSemCodigoSap; setItemSemCodigoSap(null); setBuscaModalIndex(i); }}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-bold cursor-pointer"
                style={{ borderColor: 'var(--hairline)', color: 'var(--ink-primary)' }}
              >
                <Search className="h-3.5 w-3.5" />
                Procurar no catálogo SAP
              </button>
            </div>
          }
          onConfirmar={() => { setItemSemCodigoSap(null); confirmarSolicitarCadastro(); }}
          onCancelar={() => setItemSemCodigoSap(null)}
        />
      )}

      {confirmItensObsoletosEnvio && (
        <ConfirmDialog
          titulo="Item Obsoleto no SAP (Z1)"
          confirmarLabel="Sim, enviar solicitação"
          cancelarLabel="Voltar e revisar"
          mensagem={
            <div className="space-y-2 text-xs">
              <p>
                A solicitação contém material com status <strong>obsoleto no SAP (Z1)</strong>:
              </p>
              <ul className="list-disc pl-4 space-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                {items
                  .filter(it => !it.is_generic && it.status_geral === 'Z1')
                  .map((it, idx) => (
                    <li key={idx}>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">{it.sap_code}</span> — {it.description}
                    </li>
                  ))}
              </ul>
              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200">
                <p className="font-bold mb-1 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  Atenção: Ativação necessária com o setor Fiscal
                </p>
                <p className="leading-relaxed">
                  Para que a compra deste material seja autorizada e processada, é necessário <strong>solicitar a ativação deste código com o setor Fiscal</strong>.
                </p>
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Deseja prosseguir com o envio da solicitação mesmo assim?
              </p>
            </div>
          }
          onConfirmar={() => {
            setConfirmItensObsoletosEnvio(false);
            void handleSubmit(undefined, true);
          }}
          onCancelar={() => setConfirmItensObsoletosEnvio(false)}
        />
      )}

      {zoomFotoCatalogo && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in"
          onClick={() => setZoomFotoCatalogo(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-w-3xl max-h-[90vh] bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-slate-950 flex items-center justify-between border-b border-slate-800">
              <div>
                <span className="font-mono text-xs text-blue-400 font-bold mr-2">
                  SAP {zoomFotoCatalogo.codigo}
                </span>
                <span className="text-sm font-semibold text-white">
                  {zoomFotoCatalogo.titulo}
                </span>
              </div>
              <button aria-label="Fechar"
                type="button"
                onClick={() => setZoomFotoCatalogo(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3 flex items-center justify-center bg-black/50 overflow-auto max-h-[75vh]">
              <img
                src={zoomFotoCatalogo.url}
                alt={zoomFotoCatalogo.titulo}
                className="max-h-[70vh] w-auto object-contain rounded-lg shadow-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
