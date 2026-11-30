/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo Portaria — Relatório de Ocorrências (FRM.SGP-0010).
 * Livro de ocorrências digital contínuo:
 * - Entradas de veículos e visitantes (com suporte a múltiplas pessoas no mesmo lançamento);
 * - Sessão exclusiva de briefing gerada para cada formulário com pessoas que farão briefing;
 * - Saídas de colaboradores e baixas rápidas no pátio;
 * - Rondas patrimoniais e ocorrências com texto livre e fotos de câmera/upload;
 * - Conversão automática para maiúsculas e campo vigilante limpo para seleção a cada novo registro;
 * - Modais expandidos no desktop (max-w-4xl).
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowLeft, Plus, Search, FileDown,
  Trash2, X, Loader2, ClipboardList, Shield, Clock, AlertTriangle, Info,
  Check, UserCheck, Car, User, UserX, Building2,
  Sparkles, History, ShieldCheck, ChevronRight, CornerDownRight,
  Camera, Upload, Image as ImageIcon, Eye, LogOut, LogIn, Edit3, UserPlus, Users, CheckCircle2,
  HelpCircle, Bug, Lightbulb, Package,
} from 'lucide-react';
import TourSpotlight from '../../components/help/TourSpotlight';
import { usePageTour } from '../../components/help/TourRegistryContext';
import type { TourStep } from '../../components/help/types';
import type {
  Profile, PortRelatorioPortaria, PortRelatorioOcorrencia,
  PortRelatorioStatus, PortTurno, PortLocalSetor, PortSeveridade,
  PortTipoRegistroOcorrencia, PortPessoaVeiculoHistorico, RhPessoa,
  PortStatusPermanencia, FacVeiculoLeve, PortAlcoolemiaFoto, PortPassagemPlantao
} from '../../types';
import * as api from '../../lib/portariaApi';
import { horaCurta, trocarHorariosNaDescricao, validarHorariosOcorrencia } from '../../lib/portariaHorarioOcorrencia';
import { ocorrenciaCombina, trechosDestacados } from '../../lib/portariaBuscaOcorrencias';
import {
  aceitaEntregaMaterial, contarFotosOcorrencia, empresaSemFichaCega, fotosDaOcorrencia, validarEntregaMaterial,
} from '../../lib/portariaFotosOcorrencia';
import FotosOcorrenciaCampo, { type FotoNova } from '../../components/portaria/FotosOcorrenciaCampo';
import DetalheOcorrenciaModal from '../../components/portaria/DetalheOcorrenciaModal';
import { useLightbox } from '../../components/ui/Lightbox';
import { ehMesmoDiaPortaria, podeEditarRegistroPortaria } from '../../lib/permissoesFormularios';
import { listarRhPessoas } from '../../lib/rhApi';
import { listarVeiculosLeves } from '../../lib/facilitiesApi';
import PdfPreviewModal from '../../components/ui/PdfPreviewModal';
import type { PdfGerado } from '../../lib/pdfExport/core';
import { exportRelatorioPortariaPdf, gerarRelatorioPortariaPdf } from '../../lib/pdfExport/exportPortariaPdf';
import StatusPortariaBadge from '../../components/portaria/StatusPortariaBadge';
import VigilanteOperadorAtual from '../../components/portaria/VigilanteOperadorAtual';
import VeiculoLeveFormFields from '../../components/portaria/VeiculoLeveFormFields';
import CampoFaraBafometro from '../../components/portaria/CampoFaraBafometro';
import { montarTesteBafometroPortaria } from '../../lib/alcoolemiaLocal';
import { useToast } from '../../components/ui/Toast';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Modal, { ModalHeader, ModalBody, ModalFooter } from '../../components/ui/Modal';
import AvisoRascunho from '../../components/ui/AvisoRascunho';
import { useRascunhoFormulario } from '../../hooks/useRascunhoFormulario';
import { algumTextoPreenchido, chaveRascunho } from '../../lib/rascunhoFormulario';
import NavegadorRegistros, { ListaRegistrosSheet, rotuloDiaCompleto, vizinhos } from '../../components/portaria/NavegadorRegistros';
import {
  MostrarExcluidosToggle,
  BadgeExcluido,
  RestaurarButton,
  classeLinhaExcluida,
} from '../../components/ui/ExcluidosControls';

interface Props {
  user: Profile;
  onNavigate: (path: string) => void;
}

const PORTARIA_RELATORIO_TOUR_STEPS: TourStep[] = [
  {
    icon: ClipboardList,
    title: 'Relatório de Ocorrências da Portaria',
    description:
      'Livro digital oficial de ocorrências (FRM.SGP-0010) para controle contínuo de entradas, saídas, visitantes no pátio e rondas de vigilância.',
  },
  {
    target: 'relatorio-header',
    icon: Plus,
    title: 'Ações e Nova Ocorrência',
    description:
      'Clique em "Nova Ocorrência" para registrar uma movimentação de portaria (veículos com passageiros, visitantes, saída de funcionários ou ronda). Exporte o livro em PDF a qualquer momento.',
  },
  {
    target: 'relatorio-livros',
    icon: Clock,
    title: 'Livros por Data & Turno',
    description:
      'Navegue pelos plantões arquivados e em andamento. Clique em qualquer data para inspecionar os lançamentos correspondentes na linha do tempo.',
  },
  {
    target: 'relatorio-ocorrencias-detalhe',
    icon: Shield,
    title: 'Linha do Tempo e Controle de Pátio',
    description:
      'Visualize todas as movimentações do plantão selecionado, com fotos anexadas, histórico de briefing e botão de "Dar Baixa" para saída de visitantes.',
  },
  {
    target: 'help-button',
    icon: HelpCircle,
    title: 'Reabra o tour a qualquer momento',
    description:
      'Ficou com alguma dúvida ou quer rever as dicas desta tela? Clique neste botão a qualquer momento no canto inferior e escolha "Tour guiado desta página".',
  },
  {
    target: 'help-button',
    icon: Bug,
    title: 'Encontrou um erro nesta tela?',
    description:
      'No mesmo botão, escolha "Reportar um erro" para descrever o problema — o histórico técnico recente da sessão vai junto, direto para o time responsável.',
  },
  {
    target: 'help-button',
    icon: Lightbulb,
    title: 'Tem uma ideia de melhoria?',
    description:
      'Escolha "Enviar sugestão" no mesmo botão para propor uma melhoria a qualquer momento, sem sair da tela.',
  },
];

interface ItemPessoaForm {
  nome: string;
  cpf: string;
  cnh: string;
  funcao: string;
  /** "Fará teste de bafômetro?" — vira teste pendente no livro de alcoolemia ao salvar. */
  fara_bafometro?: boolean;
  /** Teste já criado no livro (lançamento salvo antes); não cria de novo. */
  alcoolemia_teste_id?: string | null;
  /** Id em rh_pessoas quando a pessoa veio da busca do RH. */
  pessoa_id?: string | null;
}

/** Lançamentos de gente entrando na fábrica: oferecem "Fará teste de bafômetro?". */
const TIPOS_ENTRADA_COM_BAFOMETRO: readonly PortTipoRegistroOcorrencia[] = [
  'ENTRADA_VEICULO', 'ENTRADA_VISITANTE', 'VEICULO_LEVE', 'ENTRADA_COLABORADOR',
];

const TIPOS_REGISTRO: {
  id: PortTipoRegistroOcorrencia;
  label: string;
  sublabel: string;
  icon: any;
  cor: string;
  badgeCor: string;
  isLivre: boolean;
}[] = [
  {
    id: 'ENTRADA_VEICULO',
    label: 'Entrada de Veículo',
    sublabel: 'Fornecedor / Prestador / Carga / Passeio',
    icon: Car,
    cor: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
    badgeCor: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300',
    isLivre: false,
  },
  {
    id: 'ENTRADA_VISITANTE',
    label: 'Entrada de Visitante',
    sublabel: 'Visitante / Terceiro / Prestador a Pé',
    icon: UserCheck,
    cor: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
    badgeCor: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300',
    isLivre: false,
  },
  {
    id: 'VEICULO_LEVE',
    label: 'Veículo leve',
    sublabel: 'Carro alugado cadastrado no Facilities',
    icon: Car,
    cor: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-950/60 dark:text-cyan-400',
    badgeCor: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300',
    isLivre: false,
  },
  {
    id: 'SAIDA_COLABORADOR',
    label: 'Saída de Colaborador',
    sublabel: 'Saída Temporária / Médico / Almoço',
    icon: UserX,
    cor: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
    badgeCor: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
    isLivre: false,
  },
  {
    // Não aparece como cartão próprio: o cartão "Colaborador" (SAIDA_COLABORADOR)
    // troca entre Entrada e Saída. Fica aqui para o selo e o rótulo da lista.
    id: 'ENTRADA_COLABORADOR',
    label: 'Entrada de Colaborador',
    sublabel: 'Chegada / Retorno / Entrega de material',
    icon: UserPlus,
    cor: 'text-teal-600 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-400',
    badgeCor: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300',
    isLivre: false,
  },
  {
    id: 'RONDA_PATRIMONIAL',
    label: 'Ronda Patrimonial',
    sublabel: 'Inspeção de posto / Perímetro / Ronda',
    icon: ShieldCheck,
    cor: 'text-purple-600 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-400',
    badgeCor: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300',
    isLivre: true,
  },
  {
    id: 'OCORRENCIA_GERAL',
    label: 'Ocorrência / Incidente',
    sublabel: 'Anomalia, desvio ou alerta no turno',
    icon: AlertTriangle,
    cor: 'text-rose-600 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-400',
    badgeCor: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
    isLivre: true,
  },
  {
    id: 'OUTRO_REGISTRO',
    label: 'Outro Registro',
    sublabel: 'Informação ou anotação livre da portaria',
    icon: ClipboardList,
    cor: 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300',
    badgeCor: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    isLivre: true,
  },
];

/** Lançamento de colaborador TEN, seja entrada ou saída (um cartão só no formulário). */
const ehColaborador = (tipo?: PortTipoRegistroOcorrencia | null) =>
  tipo === 'SAIDA_COLABORADOR' || tipo === 'ENTRADA_COLABORADOR';

const MOTIVOS_SAIDA_COLABORADOR = [
  'CONSULTA MÉDICA',
  'SERVIÇO EXTERNO',
  'PARTICULAR / FAMILIAR',
  'ALMOÇO / INTERVALO',
  'LIBERAÇÃO AMBULATÓRIO',
  'COMPENSAÇÃO DE HORAS',
  'TREINAMENTO EXTERNO',
];

const MOTIVOS_ENTRADA_COLABORADOR = [
  'RETORNO DE SERVIÇO EXTERNO',
  'RETORNO DE CONSULTA MÉDICA',
  'CHEGADA FORA DO HORÁRIO',
  'ENTREGA DE MATERIAL',
  'RETORNO DE TREINAMENTO EXTERNO',
];

const SETORES: { id: PortLocalSetor; label: string }[] = [
  { id: 'PORTARIA', label: 'Portaria Geral' },
  { id: 'RONDA_01', label: 'Ronda 01 (Perímetro Fábrica)' },
  { id: 'RONDA_02', label: 'Ronda 02 (Pátios & Tramos)' },
  { id: 'PATIO_CHAPAS', label: 'Pátio de Chapas' },
  { id: 'PATIO_TRAMOS', label: 'Pátio de Tramos' },
  { id: 'FABRICA', label: 'Área Produtiva' },
  { id: 'OUTRO', label: 'Outro Local' },
];

const PORTARIA_OCORRENCIA_NOVO_TOUR_STEPS: TourStep[] = [
  {
    icon: ClipboardList,
    title: 'Lançamento no Livro de Ocorrências',
    description:
      'Registre entradas de veículos e visitantes, saídas de colaboradores ou rondas patrimoniais com autocompletar e verificação de briefing.',
  },
  {
    target: 'relatorio-form-tipo',
    icon: Car,
    title: 'Tipo de Lançamento',
    description:
      'Escolha entre Entrada de Veículo, Entrada de Visitante, Colaborador (RH — entrada ou saída), Ronda Patrimonial, Ocorrência Geral ou Outro Registro.',
  },
  {
    target: 'relatorio-form-horario-local',
    icon: Clock,
    title: 'Horário, Posto e Vigilante',
    description:
      'Defina o horário do evento, o posto de serviço (Portaria, Rondas, Pátios ou Fábrica) e o vigilante responsável pelo registro.',
  },
  {
    target: 'relatorio-form-detalhes',
    icon: ShieldCheck,
    title: 'Dados da Visita ou Ocorrência',
    description:
      'Preencha empresa, placa, autorizador e fotos para veículos/visitantes; ou colaborador do RH com motivo rápido; ou texto livre e foto para rondas e incidentes.',
  },
  {
    target: 'relatorio-form-pessoas',
    icon: Users,
    title: 'Pessoas e Validade de Briefing',
    description:
      'Adicione condutor e múltiplos acompanhantes com CPF. O sistema consulta automaticamente a validade do briefing de segurança de cada pessoa nos últimos 6 meses.',
  },
  {
    target: 'relatorio-form-previa',
    icon: Eye,
    title: 'Prévia da Linha do Livro',
    description:
      'Veja em tempo real como a anotação oficial será gravada no livro e exibida no relatório PDF de auditoria.',
  },
  {
    target: 'relatorio-form-salvar',
    icon: Check,
    title: 'Confirmar Lançamento',
    description:
      'Grava a movimentação no plantão ativo e adiciona à linha do tempo da portaria.',
  },
  {
    target: 'help-button',
    icon: HelpCircle,
    title: 'Reabra o tour a qualquer momento',
    description:
      'Ficou com alguma dúvida ou quer rever as dicas desta tela? Clique neste botão a qualquer momento no canto inferior e escolha "Tour guiado desta página".',
  },
  {
    target: 'help-button',
    icon: Bug,
    title: 'Encontrou um erro nesta tela?',
    description:
      'No mesmo botão, escolha "Reportar um erro" para descrever o problema — o histórico técnico recente da sessão vai junto, direto para o time responsável.',
  },
  {
    target: 'help-button',
    icon: Lightbulb,
    title: 'Tem uma ideia de melhoria?',
    description:
      'Escolha "Enviar sugestão" no mesmo botão para propor uma melhoria a qualquer momento, sem sair da tela.',
  },
];

export default function PortariaRelatorio({ user, onNavigate }: Props) {
  const toast = useToast();
  const lightbox = useLightbox();
  /** Lançamento aberto no detalhe (clique no registro). */
  const [ocorrenciaDetalhe, setOcorrenciaDetalhe] = useState<PortRelatorioOcorrencia | null>(null);
  /** Fotos do formulário: as já gravadas (edição) e as novas, que sobem comprimidas ao salvar. */
  const [fotosSalvas, setFotosSalvas] = useState<PortAlcoolemiaFoto[]>([]);
  const [fotosNovas, setFotosNovas] = useState<FotoNova[]>([]);
  const [fotosNfSalvas, setFotosNfSalvas] = useState<PortAlcoolemiaFoto[]>([]);
  const [fotosNfNovas, setFotosNfNovas] = useState<FotoNova[]>([]);
  /** Foto antiga (base64) do lançamento em edição: carrega sob demanda; `removida` apaga ao salvar. */
  const [fotoLegado, setFotoLegado] = useState<{ url: string | null; carregando: boolean; removida: boolean } | null>(null);

  const [relatorios, setRelatorios] = useState<PortRelatorioPortaria[]>([]);
  const [loading, setLoading] = useState(true);
  const [relatorioAtivo, setRelatorioAtivo] = useState<PortRelatorioPortaria | null>(null);
  /** Celular: lista completa de livros num painel (a coluna da esquerda fica só no desktop). */
  const [livrosAbertos, setLivrosAbertos] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<{ gerar: () => Promise<PdfGerado>; titulo?: string } | null>(null);
  // Setor Portaria edita os registros do proprio dia (inclusive de outros aparelhos);
  // apos finalizar o dia, somente admin altera. Espelha `port_pode_editar_no_dia`.
  const podeEditarAtivo = podeEditarRegistroPortaria(user, relatorioAtivo);
  // O que chega tem que sair: veículos/visitantes sem saída de QUALQUER plantão.
  // Registrar a saída é de qualquer vigilante (o carro entra num turno e sai no
  // outro); editar/excluir o lançamento segue só do autor ou admin.
  const [semSaida, setSemSaida] = useState<api.OcorrenciaSemSaida[]>([]);
  const [semSaidaAberto, setSemSaidaAberto] = useState(true);
  const carregarSemSaida = useCallback(async () => {
    try {
      setSemSaida(await api.listarSemSaidaPortaria());
    } catch (e) {
      console.warn('Erro ao listar entradas sem saída:', e);
    }
  }, []);
  // Recarrega quando o plantão aberto muda (novo lançamento, edição, exclusão, saída).
  useEffect(() => { void carregarSemSaida(); }, [carregarSemSaida, relatorioAtivo]);

  // Modais
  const [modalNovaOcorrencia, setModalNovaOcorrencia] = useState(false);
  /** Plantão em aberto: dono do livro que recebe o lançamento novo (aviso no formulário). */
  const [plantaoAberto, setPlantaoAberto] = useState<PortPassagemPlantao | null | undefined>(undefined);
  useEffect(() => {
    if (!modalNovaOcorrencia) return;
    let ativo = true;
    api.ultimoPlantaoEmAberto()
      .then((p) => { if (ativo) setPlantaoAberto(p); })
      .catch(() => { if (ativo) setPlantaoAberto(null); });
    return () => { ativo = false; };
  }, [modalNovaOcorrencia]);

  const tour = usePageTour('portaria-relatorio', PORTARIA_RELATORIO_TOUR_STEPS.length, !modalNovaOcorrencia);
  const tourOcorrencia = usePageTour('portaria-relatorio-ocorrencia', PORTARIA_OCORRENCIA_NOVO_TOUR_STEPS.length, modalNovaOcorrencia);
  const [modalRegistrarSaida, setModalRegistrarSaida] = useState(false);
  const [itemParaExcluir, setItemParaExcluir] = useState<PortRelatorioPortaria | null>(null);
  const [ocorrenciaParaExcluir, setOcorrenciaParaExcluir] = useState<PortRelatorioOcorrencia | null>(null);
  const [ocorrenciaEmEdicao, setOcorrenciaEmEdicao] = useState<PortRelatorioOcorrencia | null>(null);
  const [ocorrenciaParaSaida, setOcorrenciaParaSaida] = useState<PortRelatorioOcorrencia | null>(null);
  /** Correção rápida do horário de entrada (e de saída, se já houver) de um lançamento. */
  const [ocorrenciaHorario, setOcorrenciaHorario] = useState<PortRelatorioOcorrencia | null>(null);
  const [formHorario, setFormHorario] = useState({ entrada: '', saida: '' });
  const idHorarioEntrada = React.useId();
  const idHorarioSaida = React.useId();
  const [salvando, setSalvando] = useState(false);

  // Filtros de Linha do Tempo
  const [filtroCategoria, setFiltroCategoria] = useState<string>('TODAS');
  const [termoBuscaPlantao, setTermoBuscaPlantao] = useState('');
  /** Busca no conteúdo dos lançamentos: filtra o livro aberto e conta nos outros. */
  const [termoConteudo, setTermoConteudo] = useState('');
  const idBuscaConteudo = React.useId();
  const idForm = React.useId();
  const [mostrarExcluidos, setMostrarExcluidos] = useState(false);

  // Form Novo Plantão
  // Lista de Pessoas no Form de Ocorrência
  const [pessoasForm, setPessoasForm] = useState<ItemPessoaForm[]>([
    { nome: '', cpf: '', cnh: '', funcao: '' },
  ]);

  // Form Nova Ocorrência
  const [formOcorrencia, setFormOcorrencia] = useState<{
    id?: string;
    tipo_registro: PortTipoRegistroOcorrencia;
    horario: string;
    hora_saida: string;
    vigilante_saida: string;
    local_setor: PortLocalSetor;
    severidade: PortSeveridade;
    vigilante: string;
    empresa: string;
    placa_veiculo: string;
    autorizado_por: string;
    motivo_observacao: string;
    fara_briefing: boolean;
    entrega_material: boolean;
    nf_verificada: boolean;
    /** "Vai para o Almoxarifado?" — nulo até a portaria responder. */
    vai_almoxarifado: boolean | null;
    veiculo_leve_id?: string | null;
    veiculo_leve_modelo?: string | null;
    condutor_pessoa_id?: string | null;
    condutor_origem?: 'rh_pessoas' | 'manual' | null;
  }>({
    tipo_registro: 'ENTRADA_VEICULO',
    horario: api.horaAgora(),
    hora_saida: '',
    vigilante_saida: '',
    local_setor: 'PORTARIA',
    severidade: 'INFO',
    vigilante: '',
    empresa: '',
    placa_veiculo: '',
    autorizado_por: '',
    motivo_observacao: '',
    fara_briefing: false,
    entrega_material: false,
    nf_verificada: false,
    vai_almoxarifado: null,
    veiculo_leve_id: null,
    veiculo_leve_modelo: null,
    condutor_pessoa_id: null,
    condutor_origem: null,
  });

  // Form Registrar Saída Rápida
  const [formSaidaRapida, setFormSaidaRapida] = useState({
    hora_saida: api.horaAgora(),
    vigilante_saida: user.name,
    motivo_observacao: '',
  });

  /** Foto antiga (base64) do lançamento em edição: mostra já se veio na linha, senão busca. */
  const carregarFotoLegado = (oc: PortRelatorioOcorrencia, removida = false) => {
    if (!oc.foto_url && !oc.tem_foto_legado) return;
    setFotoLegado({ url: oc.foto_url || null, carregando: !oc.foto_url, removida });
    if (!oc.foto_url) {
      api.obterFotoLegadoOcorrencia(oc.id)
        .then((url) => setFotoLegado((prev) => (prev ? { ...prev, url, carregando: false } : prev)))
        .catch(() => setFotoLegado((prev) => (prev ? { ...prev, carregando: false } : prev)));
    }
  };

  // Rascunho no aparelho: a página pode recarregar no meio do preenchimento
  // (o Android fecha a aba ao abrir a câmera, logoff da meia-noite, versão
  // nova). As fotos novas vão junto. Fechar o formulário descarta, como antes.
  const rascunhoOcorrencia = useRascunhoFormulario({
    chave: chaveRascunho(user.id, 'portaria-relatorio-ocorrencia'),
    aberto: modalNovaOcorrencia,
    dados: {
      formOcorrencia,
      pessoasForm,
      ocorrenciaEmEdicao,
      fotosSalvas,
      fotosNfSalvas,
      fotosNovas: fotosNovas.map((f) => ({ key: f.key, file: f.file as File | null })),
      fotosNfNovas: fotosNfNovas.map((f) => ({ key: f.key, file: f.file as File | null })),
      legadoRemovido: !!fotoLegado?.removida,
    },
    temConteudo: (d, aberto) => aberto && (
      !!d.ocorrenciaEmEdicao
      || d.fotosNovas.length > 0 || d.fotosNfNovas.length > 0
      || algumTextoPreenchido(d.formOcorrencia, ['tipo_registro', 'horario', 'local_setor', 'severidade', 'vigilante'])
      || d.pessoasForm.some((p) => algumTextoPreenchido({ ...p }))
    ),
    aplicar: (d) => {
      const reabrir = (lista: { key: string; file: File | null }[] | undefined): FotoNova[] =>
        (lista ?? []).flatMap((f) => (f.file ? [{ key: f.key, file: f.file, url: URL.createObjectURL(f.file) }] : []));
      setFormOcorrencia(d.formOcorrencia);
      setPessoasForm(d.pessoasForm?.length ? d.pessoasForm : [{ nome: '', cpf: '', cnh: '', funcao: '' }]);
      setOcorrenciaEmEdicao(d.ocorrenciaEmEdicao ?? null);
      setFotosSalvas(d.fotosSalvas ?? []);
      setFotosNfSalvas(d.fotosNfSalvas ?? []);
      setFotosNovas(reabrir(d.fotosNovas));
      setFotosNfNovas(reabrir(d.fotosNfNovas));
      setFotoLegado(null);
      if (d.ocorrenciaEmEdicao) carregarFotoLegado(d.ocorrenciaEmEdicao, d.legadoRemovido);
    },
    abrir: () => setModalNovaOcorrencia(true),
  });
  const rascunhoSaidaRapida = useRascunhoFormulario({
    chave: chaveRascunho(user.id, 'portaria-relatorio-saida'),
    aberto: modalRegistrarSaida,
    dados: { ocorrenciaParaSaida, formSaidaRapida },
    temConteudo: (d, aberto) => aberto && !!d.ocorrenciaParaSaida && !!d.formSaidaRapida.motivo_observacao.trim(),
    aplicar: (d) => {
      if (!d.ocorrenciaParaSaida) return;
      setOcorrenciaParaSaida(d.ocorrenciaParaSaida);
      setFormSaidaRapida(d.formSaidaRapida);
    },
    abrir: (d) => { if (d.ocorrenciaParaSaida) setModalRegistrarSaida(true); },
  });

  // Autocomplete e busca histórica (Visitantes e Veículos)
  const [buscaHistorico, setBuscaHistorico] = useState('');
  const [sugestoesHistorico, setSugestoesHistorico] = useState<PortPessoaVeiculoHistorico[]>([]);
  const [mostrandoSugestoes, setMostrandoSugestoes] = useState(false);

  // RH Pessoas — Saída de Colaborador
  const [colaboradoresRh, setColaboradoresRh] = useState<RhPessoa[]>([]);
  const [buscaColaborador, setBuscaColaborador] = useState('');
  const [mostrandoSugestoesColab, setMostrandoSugestoesColab] = useState(false);

  // Veículos leves do cadastro Facilities e condutor do lançamento.
  const [veiculosLeves, setVeiculosLeves] = useState<FacVeiculoLeve[]>([]);
  const [carregandoVeiculosLeves, setCarregandoVeiculosLeves] = useState(false);
  const [erroVeiculosLeves, setErroVeiculosLeves] = useState<string | null>(null);

  // Valores já digitados antes nos campos livres da ocorrência (empresa,
  // autorizado por, placa, motivo) — vira opção de preenchimento rápido
  // (datalist) em vez de redigitar o mesmo texto toda hora.
  const [historicoOcorrencia, setHistoricoOcorrencia] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const tabela = 'port_relatorio_ocorrencias';
    const campos = ['empresa', 'autorizado_por', 'placa', 'motivo_observacao'];
    Promise.all(campos.map((c) => api.buscarHistoricoCampoPortaria(tabela, c).then((v) => [c, v] as const)))
      .then((pares) => setHistoricoOcorrencia(Object.fromEntries(pares)))
      .catch(() => {});
  }, []);

  // Carrega lista de colaboradores do RH ao iniciar
  useEffect(() => {
    listarRhPessoas()
      .then((data) => setColaboradoresRh(data || []))
      .catch((err) => console.error('Erro ao carregar colaboradores do RH:', err));
  }, []);

  const carregarVeiculosLeves = useCallback(async () => {
    setCarregandoVeiculosLeves(true);
    try {
      const data = await listarVeiculosLeves();
      setVeiculosLeves(data.filter((veiculo) => veiculo.ativo));
      setErroVeiculosLeves(null);
    } catch (err) {
      const mensagem = err instanceof Error ? err.message : 'Falha ao consultar o cadastro de veículos leves.';
      console.error('Erro ao carregar veículos leves:', err);
      setVeiculosLeves([]);
      setErroVeiculosLeves(mensagem);
    } finally {
      setCarregandoVeiculosLeves(false);
    }
  }, []);

  useEffect(() => {
    void carregarVeiculosLeves();
  }, [carregarVeiculosLeves]);

  useEffect(() => {
    if (formOcorrencia.tipo_registro === 'VEICULO_LEVE') {
      void carregarVeiculosLeves();
    }
  }, [carregarVeiculosLeves, formOcorrencia.tipo_registro]);

  const colaboradoresFiltrados = useMemo(() => {
    if (!buscaColaborador.trim()) return [];
    const termo = buscaColaborador.trim().toUpperCase();
    return colaboradoresRh
      .filter(
        (p) =>
          (p.nome && p.nome.toUpperCase().includes(termo)) ||
          (p.registro && p.registro.toUpperCase().includes(termo)) ||
          (p.cargo && p.cargo.toUpperCase().includes(termo))
      )
      .slice(0, 10);
  }, [buscaColaborador, colaboradoresRh]);

  const aplicarColaborador = (p: RhPessoa) => {
    setPessoasForm((prev) => [
      {
        nome: p.nome.toUpperCase(),
        cpf: p.registro, // Salva o registro / matrícula como identificador
        cnh: '',
        funcao: (p.cargo || '').toUpperCase(),
        pessoa_id: p.id || null,
        fara_bafometro: prev[0]?.fara_bafometro,
      },
    ]);
    setFormOcorrencia((prev) => ({
      ...prev,
      empresa: 'TEN - TORRES EÓLICAS DO NORDESTE',
      tipo_registro: ehColaborador(prev.tipo_registro) ? prev.tipo_registro : 'SAIDA_COLABORADOR',
    }));
    setBuscaColaborador('');
    setMostrandoSugestoesColab(false);
    toast.success(`Colaborador ${p.nome} (Matrícula: ${p.registro}) preenchido com sucesso!`);
  };

  // Checagem de Validade de Briefing (Validade estrita: 6 meses)
  const [statusBriefingPorPessoa, setStatusBriefingPorPessoa] = useState<Record<number, api.ResultadoChecagemBriefing>>({});
  const [checandoBriefing, setChecandoBriefing] = useState(false);

  const handleChecarBriefing = async (index?: number) => {
    setChecandoBriefing(true);
    try {
      if (index !== undefined) {
        const p = pessoasForm[index];
        const doc = (p.cpf || p.cnh || '').replace(/\D/g, '');
        if (!doc) {
          toast.warning('Informe o CPF ou documento da pessoa para checar a validade do briefing.');
          return;
        }

        const res = await api.checarStatusBriefingCpf(doc);
        setStatusBriefingPorPessoa((prev) => ({ ...prev, [index]: res }));

        if (res.status === 'NUNCA_REALIZADO' || res.status === 'VENCIDO') {
          setFormOcorrencia((prev) => ({ ...prev, fara_briefing: true }));
        }
      } else {
        // Checar todas as pessoas cadastradas no formulário
        const novosStatus: Record<number, api.ResultadoChecagemBriefing> = {};
        let temInvalido = false;
        let checouAlgum = false;

        for (let i = 0; i < pessoasForm.length; i++) {
          const p = pessoasForm[i];
          const doc = (p.cpf || p.cnh || '').replace(/\D/g, '');
          if (doc) {
            checouAlgum = true;
            const res = await api.checarStatusBriefingCpf(doc);
            novosStatus[i] = res;
            if (res.status === 'NUNCA_REALIZADO' || res.status === 'VENCIDO') {
              temInvalido = true;
            }
          }
        }

        setStatusBriefingPorPessoa(novosStatus);

        if (!checouAlgum) {
          toast.warning('Informe o CPF/Documento dos visitantes para checar a validade.');
          return;
        }

        if (temInvalido) {
          setFormOcorrencia((prev) => ({ ...prev, fara_briefing: true }));
        } else {
          setFormOcorrencia((prev) => ({ ...prev, fara_briefing: false }));
        }
      }
    } catch (e: any) {
      toast.error('Erro ao consultar briefing: ' + (e.message || ''));
    } finally {
      setChecandoBriefing(false);
    }
  };

  const tipoAtual = useMemo(() => {
    return TIPOS_REGISTRO.find((t) => t.id === formOcorrencia.tipo_registro) || TIPOS_REGISTRO[0];
  }, [formOcorrencia.tipo_registro]);

  // Função estável para carregar relatórios sem loop de dependência
  const carregarRelatorios = useCallback(async (selecionarId?: string) => {
    try {
      const data = await api.listarRelatorios({ incluirExcluidos: mostrarExcluidos });
      setRelatorios(data);
      setRelatorioAtivo((prev) => {
        if (selecionarId) {
          const matchNovo = data.find((r) => r.id === selecionarId);
          if (matchNovo) return matchNovo;
        }
        if (prev) {
          const match = data.find((r) => r.id === prev.id);
          return match || data[0] || null;
        }
        return data[0] || null;
      });
    } catch (e) {
      toast.error(`Erro ao carregar relatórios: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [mostrarExcluidos, toast]);

  useEffect(() => {
    carregarRelatorios();
  }, [carregarRelatorios]);

  // Atualiza a lista ao voltar foco para a aba (com modais fechados),
  // para outros aparelhos enxergarem lancamentos salvos recentemente.
  useEffect(() => {
    let ultimoRefresh = 0;
    const atualizarAoFocar = () => {
      if (document.visibilityState !== 'visible') return;
      if (modalNovaOcorrencia || modalRegistrarSaida || ocorrenciaHorario) return;
      const agora = Date.now();
      if (agora - ultimoRefresh < 10_000) return;
      ultimoRefresh = agora;
      void carregarRelatorios(relatorioAtivo?.id);
    };
    window.addEventListener('focus', atualizarAoFocar);
    document.addEventListener('visibilitychange', atualizarAoFocar);
    return () => {
      window.removeEventListener('focus', atualizarAoFocar);
      document.removeEventListener('visibilitychange', atualizarAoFocar);
    };
  }, [carregarRelatorios, relatorioAtivo?.id, modalNovaOcorrencia, modalRegistrarSaida, ocorrenciaHorario]);

  // Busca sugestões no autocomplete
  useEffect(() => {
    let ativo = true;
    if (!buscaHistorico.trim()) {
      setSugestoesHistorico([]);
      return;
    }
    api.buscarHistoricoPessoasVeiculos(buscaHistorico).then((res) => {
      if (ativo) setSugestoesHistorico(res);
    });
    return () => {
      ativo = false;
    };
  }, [buscaHistorico]);

  const aplicarPerfilHistorico = (item: PortPessoaVeiculoHistorico) => {
    setFormOcorrencia((prev) => ({
      ...prev,
      empresa: (item.empresa || prev.empresa).toUpperCase(),
      placa_veiculo: (item.placa || prev.placa_veiculo).toUpperCase(),
      tipo_registro: item.tipo_padrao || prev.tipo_registro,
    }));

    // Atualiza a primeira pessoa ou preenche os dados
    setPessoasForm((prev) => {
      const nova = [...prev];
      if (nova.length === 0) {
        nova.push({
          nome: (item.nome || '').toUpperCase(),
          cpf: item.cpf || '',
          cnh: item.cnh || '',
          funcao: (item.funcao || '').toUpperCase(),
        });
      } else {
        nova[0] = {
          nome: (item.nome || nova[0].nome).toUpperCase(),
          cpf: item.cpf || nova[0].cpf,
          cnh: item.cnh || nova[0].cnh,
          funcao: (item.funcao || nova[0].funcao).toUpperCase(),
        };
      }
      return nova;
    });

    setMostrandoSugestoes(false);
    setBuscaHistorico('');
    toast.success(`Dados de ${item.nome || item.empresa || item.placa} preenchidos!`);
  };

  // Fotos do formulário: guardam o File até salvar; o upload comprime (comprimirImagemUpload).
  const LIMITE_FOTOS = 10;
  const novasFotos = (arquivos: File[], jaTem: number): FotoNova[] => {
    const imagens = arquivos.filter((f) => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
    if (imagens.length < arquivos.length) toast.warning('Só imagens podem ser anexadas.');
    const cabem = imagens.slice(0, Math.max(0, LIMITE_FOTOS - jaTem));
    if (cabem.length < imagens.length) toast.warning(`Máximo de ${LIMITE_FOTOS} fotos por campo.`);
    return cabem.map((file) => ({ key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, file, url: URL.createObjectURL(file) }));
  };
  const adicionarFotos = (arquivos: File[]) =>
    setFotosNovas((prev) => [...prev, ...novasFotos(arquivos, prev.length + fotosSalvas.length)]);
  const adicionarFotosNf = (arquivos: File[]) =>
    setFotosNfNovas((prev) => [...prev, ...novasFotos(arquivos, prev.length + fotosNfSalvas.length)]);
  const descartarNova = (lista: FotoNova[], key: string) => {
    const f = lista.find((x) => x.key === key);
    if (f) URL.revokeObjectURL(f.url);
    return lista.filter((x) => x.key !== key);
  };
  const limparFotosForm = () => {
    [...fotosNovas, ...fotosNfNovas].forEach((f) => URL.revokeObjectURL(f.url));
    setFotosNovas([]);
    setFotosNfNovas([]);
    setFotosSalvas([]);
    setFotosNfSalvas([]);
    setFotoLegado(null);
  };
  const abrirFotos = (urls: string[], indice: number) => lightbox.abrir(urls, indice);

  // Gerenciador de Lista de Pessoas no Form
  const handleAdicionarPessoa = () => {
    setPessoasForm((prev) => [...prev, { nome: '', cpf: '', cnh: '', funcao: '' }]);
  };

  const handleRemoverPessoa = (index: number) => {
    if (pessoasForm.length <= 1) return;
    setPessoasForm((prev) => prev.filter((_, i) => i !== index));
  };

  const marcarBafometro = (index: number, marcado: boolean) => {
    setPessoasForm((prev) => prev.map((p, i) => (i === index ? { ...p, fara_bafometro: marcado } : p)));
  };

  const handleAlterarPessoa = (index: number, campo: 'nome' | 'cpf' | 'cnh' | 'funcao', valor: string) => {
    setPessoasForm((prev) => {
      const nova = [...prev];
      nova[index] = {
        ...nova[index],
        [campo]: campo === 'cpf' || campo === 'cnh' ? valor : valor.toUpperCase(),
      };
      return nova;
    });
  };

  // Montagem do texto em tempo real
  const textoPrevia = useMemo(() => {
    return api.formatarTextoOcorrencia({
      ...formOcorrencia,
      pessoas: pessoasForm,
    });
  }, [formOcorrencia, pessoasForm]);
  const entregaAplicavel = aceitaEntregaMaterial(formOcorrencia.tipo_registro);

  const abrirModalOcorrencia = () => {
    setOcorrenciaEmEdicao(null);
    setPessoasForm([{ nome: '', cpf: '', cnh: '', funcao: '' }]);
    setFormOcorrencia({
      tipo_registro: 'ENTRADA_VEICULO',
      horario: api.horaAgora(),
      hora_saida: '',
      vigilante_saida: '',
      local_setor: 'PORTARIA',
      severidade: 'INFO',
      vigilante: user.name,
      empresa: '',
      placa_veiculo: '',
      autorizado_por: '',
      motivo_observacao: '',
      fara_briefing: false,
      entrega_material: false,
      nf_verificada: false,
      vai_almoxarifado: null,
      veiculo_leve_id: null,
      veiculo_leve_modelo: null,
      condutor_pessoa_id: null,
      condutor_origem: null,
    });
    limparFotosForm();
    setBuscaHistorico('');
    setMostrandoSugestoes(false);
    setBuscaColaborador('');
    setMostrandoSugestoesColab(false);
    setStatusBriefingPorPessoa({});
    setModalNovaOcorrencia(true);
  };

  const abrirModalEdicao = async (ocInicial: PortRelatorioOcorrencia) => {
    // Recarrega a versao mais recente do banco para nao sobrescrever edicoes feitas em outro aparelho.
    let oc = ocInicial;
    try {
      const recente = await api.obterOcorrencia(ocInicial.id);
      if (recente) oc = recente;
    } catch {
      // Sem rede: segue com os dados ja carregados na tela.
    }

    setOcorrenciaEmEdicao(oc);
    if (oc.pessoas && oc.pessoas.length > 0) {
      setPessoasForm(
        oc.pessoas.map((p) => ({
          nome: p.nome || '',
          cpf: p.cpf || '',
          cnh: p.cnh || '',
          funcao: p.funcao || '',
          fara_bafometro: !!p.fara_bafometro,
          alcoolemia_teste_id: p.alcoolemia_teste_id || null,
          pessoa_id: p.pessoa_id || null,
        }))
      );
    } else {
      setPessoasForm([
        {
          nome: oc.nome_pessoa || '',
          cpf: oc.documento_cpf || '',
          cnh: oc.documento_cnh || '',
          funcao: '',
        },
      ]);
    }

    setFormOcorrencia({
      id: oc.id,
      tipo_registro: oc.tipo_registro || (oc.descricao.includes('Veículo') ? 'ENTRADA_VEICULO' : 'OUTRO_REGISTRO'),
      horario: oc.horario,
      hora_saida: oc.hora_saida || '',
      vigilante_saida: oc.vigilante_saida || '',
      local_setor: oc.local_setor,
      severidade: oc.severidade,
      vigilante: oc.vigilante || user.name,
      empresa: (oc.empresa || '').toUpperCase(),
      placa_veiculo: (oc.placa || '').toUpperCase(),
      autorizado_por: (oc.autorizado_por || '').toUpperCase(),
      motivo_observacao: (oc.motivo_observacao || oc.descricao).toUpperCase(),
      fara_briefing: !!oc.fara_briefing,
      entrega_material: !!oc.entrega_material,
      nf_verificada: !!oc.nf_verificada,
      // Lançamento antigo não tem a resposta: vale o que o banco decidiu (PRC não vai, o resto vai).
      vai_almoxarifado: oc.entrega_material
        ? (oc.vai_almoxarifado ?? !empresaSemFichaCega(oc.empresa))
        : null,
      veiculo_leve_id: oc.veiculo_leve_id || null,
      veiculo_leve_modelo: oc.veiculo_leve_modelo || null,
      condutor_pessoa_id: oc.condutor_pessoa_id || null,
      condutor_origem: oc.condutor_origem || null,
    });
    limparFotosForm();
    setFotosSalvas(oc.fotos || []);
    setFotosNfSalvas(oc.fotos_nf || []);
    carregarFotoLegado(oc);
    setModalNovaOcorrencia(true);
  };

  const abrirModalDarSaida = (oc: PortRelatorioOcorrencia) => {
    setOcorrenciaParaSaida(oc);
    setFormSaidaRapida({
      hora_saida: api.horaAgora(),
      vigilante_saida: user.name,
      motivo_observacao: '',
    });
    setModalRegistrarSaida(true);
  };

  const handleSalvarSaidaRapida = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ocorrenciaParaSaida) return;

    setSalvando(true);
    try {
      const horaS = formSaidaRapida.hora_saida || api.horaAgora();
      const vigS = formSaidaRapida.vigilante_saida.trim().toUpperCase();

      const novaDescricao = api.formatarTextoOcorrencia({
        tipo_registro: ocorrenciaParaSaida.tipo_registro || 'ENTRADA_VEICULO',
        horario: ocorrenciaParaSaida.horario,
        hora_saida: horaS,
        vigilante_saida: vigS,
        empresa: ocorrenciaParaSaida.empresa,
        nome_pessoa: ocorrenciaParaSaida.nome_pessoa,
        documento_cnh: ocorrenciaParaSaida.documento_cnh,
        documento_cpf: ocorrenciaParaSaida.documento_cpf,
        placa_veiculo: ocorrenciaParaSaida.placa,
        autorizado_por: ocorrenciaParaSaida.autorizado_por,
        motivo_observacao: (formSaidaRapida.motivo_observacao || ocorrenciaParaSaida.motivo_observacao || '').toUpperCase(),
        fara_briefing: ocorrenciaParaSaida.fara_briefing,
        pessoas: ocorrenciaParaSaida.pessoas,
        veiculo_leve_modelo: ocorrenciaParaSaida.veiculo_leve_modelo || undefined,
        entrega_material: ocorrenciaParaSaida.entrega_material,
        nf_verificada: ocorrenciaParaSaida.nf_verificada,
        vai_almoxarifado: ocorrenciaParaSaida.vai_almoxarifado,
      });

      await api.atualizarOcorrencia(ocorrenciaParaSaida.id, {
        hora_saida: horaS,
        vigilante_saida: vigS,
        status_permanencia: 'FINALIZADO',
        descricao: novaDescricao,
        motivo_observacao: (formSaidaRapida.motivo_observacao || ocorrenciaParaSaida.motivo_observacao || '').toUpperCase(),
      });

      toast.success(`Saída registrada às ${horaS}!`);
      rascunhoSaidaRapida.concluir();
      setModalRegistrarSaida(false);
      setOcorrenciaParaSaida(null);

      void carregarSemSaida();
      if (relatorioAtivo) {
        const relAtualizado = await api.obterRelatorio(relatorioAtivo.id);
        if (relAtualizado) setRelatorioAtivo(relAtualizado);
        carregarRelatorios(relatorioAtivo.id);
      }
    } catch (err: any) {
      toast.error('Erro ao registrar saída: ' + (err.message || ''));
    } finally {
      setSalvando(false);
    }
  };

  const abrirModalHorario = (oc: PortRelatorioOcorrencia) => {
    setOcorrenciaHorario(oc);
    setFormHorario({ entrada: horaCurta(oc.horario), saida: horaCurta(oc.hora_saida) });
  };

  const handleSalvarHorario = async (e: React.FormEvent) => {
    e.preventDefault();
    const oc = ocorrenciaHorario;
    if (!oc) return;
    const temSaida = !!oc.hora_saida;
    const erro = validarHorariosOcorrencia(formHorario.entrada, formHorario.saida, temSaida);
    if (erro) {
      toast.error(erro);
      return;
    }
    const entradaMudou = formHorario.entrada !== horaCurta(oc.horario);
    const saidaMudou = temSaida && formHorario.saida !== horaCurta(oc.hora_saida);
    if (!entradaMudou && !saidaMudou) {
      setOcorrenciaHorario(null);
      return;
    }

    setSalvando(true);
    try {
      await api.atualizarOcorrencia(oc.id, {
        horario: formHorario.entrada,
        ...(saidaMudou ? { hora_saida: formHorario.saida } : {}),
        descricao: trocarHorariosNaDescricao(oc.descricao, {
          entrada: formHorario.entrada,
          saida: saidaMudou ? formHorario.saida : null,
        }),
      });
      toast.success(`Horário corrigido para ${formHorario.entrada}${saidaMudou ? ` (saída ${formHorario.saida})` : ''}.`);
      setOcorrenciaHorario(null);
      void carregarSemSaida();
      if (relatorioAtivo) {
        const relAtualizado = await api.obterRelatorio(relatorioAtivo.id);
        if (relAtualizado) setRelatorioAtivo(relAtualizado);
        carregarRelatorios(relatorioAtivo.id);
      }
    } catch (err: any) {
      toast.error('Erro ao corrigir o horário: ' + (err.message || ''));
    } finally {
      setSalvando(false);
    }
  };

  const handleSalvarOcorrencia = async (e: React.FormEvent) => {
    e.preventDefault();

    const descricaoFinal = textoPrevia.trim();
    if (!descricaoFinal) {
      toast.error('Preencha a descrição da ocorrência.');
      return;
    }

    const pessoasValidas = pessoasForm.filter((p) => p.nome.trim());
    const temIdentificacaoMinima =
      pessoasValidas.length > 0 || !!formOcorrencia.empresa.trim() || !!formOcorrencia.placa_veiculo.trim();
    if (!tipoAtual.isLivre && !temIdentificacaoMinima) {
      toast.error('Informe ao menos o nome de uma pessoa, empresa ou placa.');
      return;
    }
    if (formOcorrencia.tipo_registro === 'VEICULO_LEVE' && !formOcorrencia.veiculo_leve_id) {
      toast.error('Selecione o veículo leve no cadastro de Facilities.');
      return;
    }
    const comEntrega = entregaAplicavel && formOcorrencia.entrega_material;
    const entrega = validarEntregaMaterial({
      tipo: formOcorrencia.tipo_registro,
      entrega_material: formOcorrencia.entrega_material,
      nf_verificada: formOcorrencia.nf_verificada,
      fotosNf: fotosNfSalvas.length + fotosNfNovas.length,
      vai_almoxarifado: formOcorrencia.vai_almoxarifado,
    });
    if (!entrega.ok) {
      toast.error(entrega.erro!);
      return;
    }

    setSalvando(true);
    try {
      let relId: string;

      if (ocorrenciaEmEdicao?.id) {
        // Edições preservam o vínculo histórico já gravado. O livro vem da
        // própria ocorrência: a edição recuperada do rascunho reabre com outro
        // livro selecionado na tela.
        const livroDaOcorrencia = ocorrenciaEmEdicao.relatorio_id || relatorioAtivo?.id;
        if (!livroDaOcorrencia) {
          throw new Error('Livro da ocorrência não encontrado. Atualize a página e tente novamente.');
        }
        relId = livroDaOcorrencia;
      } else {
        // O livro é do plantão em aberto na Passagem de Plantão, não do dia.
        relId = await api.livroParaNovoLancamento({
          vigilante: formOcorrencia.vigilante,
          usuarioId: user.id,
        });
      }

      // Entrada de colaborador não fica "no pátio" aguardando saída.
      const entradaColaborador = formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR';
      const statusPermanencia: PortStatusPermanencia = tipoAtual.isLivre || entradaColaborador
        ? 'NAO_APLICA'
        : formOcorrencia.hora_saida
        ? 'FINALIZADO'
        : formOcorrencia.tipo_registro === 'SAIDA_COLABORADOR'
        ? 'AGUARDANDO_RETORNO'
        : 'NO_PATIO';

      const primeiraPessoa = pessoasValidas[0] || { nome: '', cpf: '', cnh: '', funcao: '' };

      // "Fará teste de bafômetro?": o id do teste é gerado aqui e gravado na
      // pessoa, então editar o lançamento não cadastra de novo (vale sem rede).
      const aceitaBafometro = TIPOS_ENTRADA_COM_BAFOMETRO.includes(formOcorrencia.tipo_registro);
      const pessoasGravadas: ItemPessoaForm[] = pessoasValidas.map((p) => {
        if (p.alcoolemia_teste_id) return p;
        if (aceitaBafometro && p.fara_bafometro) return { ...p, alcoolemia_teste_id: crypto.randomUUID() };
        return { ...p, fara_bafometro: false };
      });
      const novosBafometro = pessoasGravadas.filter((p, i) => p.alcoolemia_teste_id && !pessoasValidas[i].alcoolemia_teste_id);

      // Fotos sobem antes, na pasta do lançamento (id gerado aqui no lançamento novo).
      const ocorrenciaId = ocorrenciaEmEdicao?.id ?? crypto.randomUUID();
      const subidas = await api.subirFotosOcorrencia(ocorrenciaId, fotosNovas.map((f) => f.file), 'foto');
      const subidasNf = comEntrega
        ? await api.subirFotosOcorrencia(ocorrenciaId, fotosNfNovas.map((f) => f.file), 'nf')
        : { ok: [], falhas: 0 };
      const falhasFoto = subidas.falhas + subidasNf.falhas;
      if (comEntrega && fotosNfNovas.length > 0 && subidasNf.ok.length === 0) {
        throw new Error('A foto da nota fiscal não subiu. Tente de novo.');
      }
      const fotosFinais = [...fotosSalvas, ...subidas.ok];
      const fotosNfFinais = comEntrega ? [...fotosNfSalvas, ...subidasNf.ok] : [];
      // Removidas na edição (ou NF de quem desmarcou a entrega): apagam do Storage depois de salvar.
      const ficam = new Set([...fotosFinais, ...fotosNfFinais].map((f) => f.path));
      const removidas = [...(ocorrenciaEmEdicao?.fotos || []), ...(ocorrenciaEmEdicao?.fotos_nf || [])]
        .map((f) => f.path)
        .filter((p) => !ficam.has(p));

      const payloadOcorrencia = {
        horario: formOcorrencia.horario,
        hora_saida: entradaColaborador ? null : (formOcorrencia.hora_saida || null),
        vigilante_saida: !entradaColaborador && formOcorrencia.vigilante_saida ? formOcorrencia.vigilante_saida.toUpperCase() : null,
        tipo_registro: formOcorrencia.tipo_registro,
        status_permanencia: statusPermanencia,
        local_setor: formOcorrencia.local_setor,
        descricao: descricaoFinal,
        severidade: formOcorrencia.severidade,
        vigilante: formOcorrencia.vigilante.toUpperCase(),
        // Foto antiga (base64): só vai no payload para apagar; senão fica como está.
        ...(fotoLegado?.removida ? { foto_url: null } : {}),
        fotos: fotosFinais,
        fotos_nf: fotosNfFinais,
        entrega_material: comEntrega,
        nf_verificada: comEntrega && formOcorrencia.nf_verificada,
        vai_almoxarifado: comEntrega ? formOcorrencia.vai_almoxarifado : null,
        empresa: formOcorrencia.empresa.toUpperCase(),
        nome_pessoa: primeiraPessoa.nome.toUpperCase(),
        documento_cpf: primeiraPessoa.cpf,
        documento_cnh: primeiraPessoa.cnh,
        placa: formOcorrencia.placa_veiculo.toUpperCase(),
        autorizado_por: formOcorrencia.autorizado_por.toUpperCase(),
        fara_briefing: formOcorrencia.fara_briefing,
        motivo_observacao: formOcorrencia.motivo_observacao.toUpperCase(),
        pessoas: pessoasGravadas,
        veiculo_leve_id: formOcorrencia.veiculo_leve_id || null,
        veiculo_leve_modelo: formOcorrencia.veiculo_leve_modelo || null,
        condutor_pessoa_id: formOcorrencia.condutor_pessoa_id || null,
        condutor_origem: formOcorrencia.condutor_origem || null,
      };

      if (ocorrenciaEmEdicao?.id) {
        await api.atualizarOcorrencia(ocorrenciaEmEdicao.id, payloadOcorrencia);
        toast.success('Lançamento atualizado com sucesso!');
      } else {
        await api.adicionarOcorrencia(relId, { ...payloadOcorrencia, id: ocorrenciaId });
        toast.success(comEntrega && formOcorrencia.vai_almoxarifado
          ? 'Lançamento registrado. Ficha cega enviada ao almoxarifado.'
          : 'Lançamento registrado no livro de ocorrências!');
      }
      if (falhasFoto > 0) toast.warning(`${falhasFoto} foto(s) não subiram — o lançamento foi salvo sem elas.`);
      void api.removerFotosOcorrencia(removidas);

      if (novosBafometro.length > 0) {
        // Colaborador TEN (entrada ou condutor do RH): o campo "cpf" guarda a matrícula.
        const porMatricula =
          formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR'
          || (formOcorrencia.tipo_registro === 'VEICULO_LEVE' && formOcorrencia.condutor_origem === 'rh_pessoas');
        const { criados, falhas } = await api.cadastrarTestesBafometroPortaria(novosBafometro.map((p) => ({
          id: p.alcoolemia_teste_id!,
          teste: montarTesteBafometroPortaria(
            {
              nome: p.nome,
              matricula: porMatricula ? p.cpf : null,
              documento: porMatricula ? null : (p.cpf || p.cnh || null),
              pessoa_id: p.pessoa_id || (porMatricula ? formOcorrencia.condutor_pessoa_id : null) || null,
              empresa: porMatricula ? 'TEN' : formOcorrencia.empresa,
              cargo_funcao: p.funcao,
            },
            { data: api.hojeISO(), horario: formOcorrencia.horario, origem: `Relatório de Ocorrências (${tipoAtual.label})`, criadoPor: user },
          ),
        })));
        if (criados.length) toast.success(`${criados.length === 1 ? `${criados[0].nome} entrou` : `${criados.length} pessoas entraram`} no Teste de Alcoolemia (pendente).`);
        if (falhas) toast.error(`${falhas} pessoa(s) não entraram no Teste de Alcoolemia. Cadastre pela tela do teste.`);
      }
      limparFotosForm();

      // Salva no histórico para autocompletar futuramente
      for (const p of pessoasValidas) {
        api.salvarNoHistoricoLocal({
          nome: p.nome.trim().toUpperCase(),
          empresa: formOcorrencia.empresa.trim().toUpperCase(),
          cpf: p.cpf.trim(),
          cnh: p.cnh.trim(),
          placa: formOcorrencia.placa_veiculo.trim().toUpperCase(),
          funcao: p.funcao.trim().toUpperCase(),
          tipo_padrao: formOcorrencia.tipo_registro,
        });
      }

      // "Fará Briefing" abre uma sessão de Briefing ÚNICA para este lançamento:
      // no lançamento novo e também na edição que marca a opção antes desmarcada
      // (sem isso a ocorrência ficava "[BRIEFING PENDENTE]" sem turma no Briefing).
      const passouAFazerBriefing = formOcorrencia.fara_briefing && !ocorrenciaEmEdicao?.fara_briefing;
      if (passouAFazerBriefing && pessoasValidas.length > 0) {
        const sessao = await api.criarSessaoBriefingParaOcorrencia({
          empresa: formOcorrencia.empresa,
          pessoas: pessoasValidas,
          autorizado_por: formOcorrencia.autorizado_por,
          motivo: formOcorrencia.motivo_observacao,
          horario: formOcorrencia.horario,
          criado_por: user.id,
        });
        if (sessao) toast.success(`Sessão de Briefing criada para ${pessoasValidas.length} participante(s)!`);
        else toast.error('Lançamento salvo, mas a sessão de Briefing não foi criada. Abra-a pelo Briefing de Segurança.');
      }

      rascunhoOcorrencia.concluir();
      setModalNovaOcorrencia(false);
      setOcorrenciaEmEdicao(null);

      const relAtualizado = await api.obterRelatorio(relId);
      if (relAtualizado) setRelatorioAtivo(relAtualizado);
      carregarRelatorios(relId);
    } catch (err: any) {
      toast.error('Erro ao salvar ocorrência: ' + (err.message || ''));
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluirOcorrencia = async () => {
    if (!ocorrenciaParaExcluir || !relatorioAtivo) return;
    const oc = ocorrenciaParaExcluir;
    const relId = relatorioAtivo.id;
    try {
      await api.excluirOcorrencia(oc.id, user.id);
      setOcorrenciaParaExcluir(null);
      const relAtualizado = await api.obterRelatorio(relId);
      if (relAtualizado) setRelatorioAtivo(relAtualizado);
      carregarRelatorios(relId);
      toast.undo(
        `Lançamento das ${oc.horario} excluído.`,
        async () => {
          try {
            await api.restaurarOcorrencia(oc.id);
            toast.success('Lançamento restaurado com sucesso.');
            const rRec = await api.obterRelatorio(relId);
            if (rRec) setRelatorioAtivo(rRec);
            carregarRelatorios(relId);
          } catch (err: any) {
            toast.error('Erro ao desfazer exclusão: ' + (err?.message || ''));
          }
        },
        6000
      );
    } catch (err: any) {
      toast.error('Erro ao excluir ocorrência: ' + (err.message || ''));
    }
  };

  const handleExcluirPlantao = async () => {
    if (!itemParaExcluir) return;
    const item = itemParaExcluir;
    try {
      await api.excluirRelatorio(item.id, user.id);
      setItemParaExcluir(null);
      if (relatorioAtivo?.id === item.id) {
        setRelatorioAtivo(null);
      }
      carregarRelatorios();
      toast.undo(
        `Plantão ${item.numero_protocolo} excluído.`,
        async () => {
          try {
            await api.restaurarRelatorio(item.id);
            toast.success(`Plantão ${item.numero_protocolo} restaurado com sucesso.`);
            carregarRelatorios(item.id);
          } catch (err) {
            toast.error(`Erro ao desfazer exclusão: ${(err as Error).message}`);
          }
        },
        6000
      );
    } catch (e) {
      toast.error(`Erro ao excluir plantão: ${(e as Error).message}`);
    }
  };

  const handleRestaurarPlantao = async (r: PortRelatorioPortaria) => {
    try {
      await api.restaurarRelatorio(r.id);
      toast.success(`Plantão ${r.numero_protocolo} restaurado!`);
      carregarRelatorios(r.id);
    } catch (e) {
      toast.error(`Erro ao restaurar plantão: ${(e as Error).message}`);
    }
  };

  // Filtragem de ocorrências
  const ocorrenciasDaCategoria = useMemo(() => {
    if (!relatorioAtivo) return [];
    const lista = relatorioAtivo.ocorrencias || [];

    if (filtroCategoria === 'TODAS') return lista;
    if (filtroCategoria === 'PATIO') {
      return lista.filter(
        (o) =>
          o.status_permanencia === 'NO_PATIO' ||
          (!o.hora_saida && (o.tipo_registro === 'ENTRADA_VEICULO' || o.tipo_registro === 'VEICULO_LEVE' || o.tipo_registro === 'ENTRADA_VISITANTE'))
      );
    }
    if (filtroCategoria === 'VEICULOS') {
      return lista.filter(
        (o) =>
          o.tipo_registro === 'ENTRADA_VEICULO' ||
          o.tipo_registro === 'VEICULO_LEVE' ||
          o.descricao.toLowerCase().includes('veículo') ||
          o.descricao.toLowerCase().includes('placa')
      );
    }
    if (filtroCategoria === 'PESSOAS') {
      return lista.filter(
        (o) =>
          o.tipo_registro === 'ENTRADA_VISITANTE' ||
          ehColaborador(o.tipo_registro) ||
          o.descricao.toLowerCase().includes('acessou') ||
          o.descricao.toLowerCase().includes('saiu')
      );
    }
    if (filtroCategoria === 'RONDAS') {
      return lista.filter(
        (o) =>
          o.tipo_registro === 'RONDA_PATRIMONIAL' ||
          o.local_setor.includes('RONDA') ||
          o.descricao.toLowerCase().includes('ronda')
      );
    }
    if (filtroCategoria === 'ALERTAS') {
      return lista.filter((o) => o.severidade === 'ALERTA' || o.severidade === 'GRAVE');
    }
    return lista;
  }, [relatorioAtivo, filtroCategoria]);

  const buscandoConteudo = termoConteudo.trim().length > 0;
  const ocorrenciasFiltradas = useMemo(
    () => (buscandoConteudo ? ocorrenciasDaCategoria.filter((o) => ocorrenciaCombina(o, termoConteudo)) : ocorrenciasDaCategoria),
    [ocorrenciasDaCategoria, termoConteudo, buscandoConteudo],
  );

  /** Quantos lançamentos de cada livro casam com a busca de conteúdo (só livros com achado). */
  const achadosPorLivro = useMemo(() => {
    const m = new Map<string, number>();
    if (!buscandoConteudo) return m;
    for (const rel of relatorios) {
      const n = (rel.ocorrencias || []).filter((o) => ocorrenciaCombina(o, termoConteudo)).length;
      if (n > 0) m.set(rel.id, n);
    }
    return m;
  }, [relatorios, termoConteudo, buscandoConteudo]);
  const livrosComAchado = useMemo(
    () => relatorios.filter((r) => achadosPorLivro.has(r.id)),
    [relatorios, achadosPorLivro],
  );
  const destacar = (texto: string) =>
    buscandoConteudo
      ? trechosDestacados(texto, termoConteudo).map((t, i) =>
          t.achado ? (
            <mark key={i} className="rounded-sm bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-500/40 dark:text-amber-50">{t.texto}</mark>
          ) : (
            <React.Fragment key={i}>{t.texto}</React.Fragment>
          ),
        )
      : texto;

  const plantoesFiltrados = useMemo(() => {
    if (!termoBuscaPlantao.trim()) return relatorios;
    const t = termoBuscaPlantao.toLowerCase();
    return relatorios.filter(
      (r) =>
        r.data.includes(t) ||
        r.numero_protocolo.toLowerCase().includes(t) ||
        r.vigilante_principal.toLowerCase().includes(t) ||
        r.turno.toLowerCase().includes(t)
    );
  }, [relatorios, termoBuscaPlantao]);

  /* Navegação do celular entre livros, na ordem da lista (do mais novo para o mais antigo). */
  const hojeLivro = api.hojeISO();
  const { anterior: livroAnterior, proximo: livroSeguinte } = vizinhos(
    relatorios,
    relatorios.findIndex((r) => r.id === relatorioAtivo?.id),
  );
  const livroDeHoje = relatorios.find((r) => r.data === hojeLivro && !r.excluido_em) ?? null;
  const contarNoPatio = (rel: PortRelatorioPortaria) =>
    (rel.ocorrencias || []).filter(
      (o) =>
        o.status_permanencia === 'NO_PATIO' ||
        (!o.hora_saida && (o.tipo_registro === 'ENTRADA_VEICULO' || o.tipo_registro === 'VEICULO_LEVE' || o.tipo_registro === 'ENTRADA_VISITANTE'))
    ).length;

  const escolherLivro = (rel: PortRelatorioPortaria) => {
    setRelatorioAtivo(rel);
    setLivrosAbertos(false);
  };

  /** Busca + lista da coluna da esquerda: no desktop fica na coluna, no celular abre num painel. */
  const painelLivros = (
    <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Filtrar por data, vigilante, protocolo..."
              value={termoBuscaPlantao}
              onChange={(e) => setTermoBuscaPlantao(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs uppercase text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {loading ? (
            <div className="flex h-32 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <Loader2 className="h-5 w-5 animate-spin text-purple-600" />
            </div>
          ) : plantoesFiltrados.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500 dark:text-slate-400">Nenhum plantão encontrado.</p>
            </div>
          ) : (
            <div className="space-y-2.5 lg:max-h-[700px] lg:overflow-y-auto lg:pr-1">
              {plantoesFiltrados.map((rel) => {
                const isSelected = relatorioAtivo?.id === rel.id;
                const countOcorrencias = (rel.ocorrencias || []).length;
                const countNoPatio = (rel.ocorrencias || []).filter(
                  (o) =>
                    o.status_permanencia === 'NO_PATIO' ||
                    (!o.hora_saida && (o.tipo_registro === 'ENTRADA_VEICULO' || o.tipo_registro === 'VEICULO_LEVE' || o.tipo_registro === 'ENTRADA_VISITANTE'))
                ).length;

                return (
                  <div
                    key={rel.id}
                    onClick={() => escolherLivro(rel)}
                    className={`cursor-pointer rounded-2xl border p-4 transition-all ${classeLinhaExcluida(rel.excluido_em)} ${
                      isSelected
                        ? 'border-purple-500 bg-purple-50/40 ring-2 ring-purple-500/20 dark:border-purple-500 dark:bg-purple-950/20'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="font-mono text-xs font-bold text-purple-600 dark:text-purple-400">
                          {rel.numero_protocolo}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {rel.data.split('-').reverse().join('/')} · Turno {rel.turno}
                        </h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 justify-end">
                        {rel.excluido_em && <BadgeExcluido em={rel.excluido_em} />}
                        <StatusPortariaBadge status={rel.status} />
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 pt-2 dark:border-slate-800/80">
                      <span className="truncate max-w-[140px]">Vig: {rel.vigilante_principal}</span>
                      <div className="flex items-center gap-1.5">
                        {achadosPorLivro.has(rel.id) && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                            title="Lançamentos com o termo buscado"
                          >
                            <Search className="h-2.5 w-2.5" aria-hidden="true" />
                            {achadosPorLivro.get(rel.id)}
                          </span>
                        )}
                        {countNoPatio > 0 && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            {countNoPatio} no pátio
                          </span>
                        )}
                        <span className="font-bold text-purple-600 dark:text-purple-400">
                          {countOcorrencias} reg
                        </span>
                        {rel.excluido_em ? (
                          podeEditarRegistroPortaria(user, rel) && (
                            <RestaurarButton onClick={() => handleRestaurarPlantao(rel)} />
                          )
                        ) : (
                          podeEditarRegistroPortaria(user, rel) && (
                            <button aria-label="Excluir este plantão"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setItemParaExcluir(rel);
                              }}
                              className="rounded-lg p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                              title="Excluir este plantão"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
    </>
  );

  /**
   * Entrega de material: entradas (veículo, visitante, veículo leve) e Outro registro.
   * Marcada, exige NF verificada e foto da(s) nota(s).
   */
  const blocoEntrega = entregaAplicavel ? (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
      <div className="flex items-start gap-2.5">
        <input
          type="checkbox"
          id={`${idForm}-entrega`}
          checked={formOcorrencia.entrega_material}
          onChange={(e) => setFormOcorrencia((prev) => ({
            ...prev,
            entrega_material: e.target.checked,
            nf_verificada: e.target.checked ? prev.nf_verificada : false,
            // PRC (refeitório) já vem com "Não"; o resto a portaria responde.
            vai_almoxarifado: e.target.checked ? (empresaSemFichaCega(prev.empresa) ? false : null) : null,
          }))}
          className="mt-0.5 h-4 w-4 cursor-pointer rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
        />
        <label htmlFor={`${idForm}-entrega`} className="cursor-pointer text-xs text-emerald-950 dark:text-emerald-100">
          <span className="flex items-center gap-1.5 font-bold">
            <Package className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            É entrega de material?
          </span>
          <span className="mt-0.5 block text-[11px] text-emerald-800 dark:text-emerald-300">
            Marque quando chegar material para a fábrica. Depois diga se vai para o Almoxarifado: se sim, ele recebe a ficha cega para conferir, com as fotos.
          </span>
        </label>
      </div>

      {formOcorrencia.entrega_material && (
        <div className="space-y-3 border-t border-emerald-200 pt-3 dark:border-emerald-900/60">
          <fieldset>
            <legend className="text-xs font-bold text-emerald-950 dark:text-emerald-100">
              Vai para o Almoxarifado? <span className="text-rose-600">*</span>
            </legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup">
              {([
                { valor: true, rotulo: 'Sim', ajuda: 'Abre a ficha cega no almoxarifado' },
                { valor: false, rotulo: 'Não', ajuda: 'Fica só no livro, com a NF' },
              ] as const).map((op) => {
                const ativo = formOcorrencia.vai_almoxarifado === op.valor;
                return (
                  <button
                    key={op.rotulo}
                    type="button"
                    role="radio"
                    aria-checked={ativo}
                    onClick={() => setFormOcorrencia((prev) => ({ ...prev, vai_almoxarifado: op.valor }))}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      ativo
                        ? 'border-emerald-600 bg-emerald-100 ring-2 ring-emerald-500/20 dark:border-emerald-500 dark:bg-emerald-900/40'
                        : 'border-emerald-200 bg-white hover:border-emerald-400 dark:border-emerald-900/60 dark:bg-slate-900'
                    }`}
                  >
                    <span className="block text-xs font-bold text-emerald-950 dark:text-emerald-100">{op.rotulo}</span>
                    <span className="block text-[11px] text-emerald-800 dark:text-emerald-300">{op.ajuda}</span>
                  </button>
                );
              })}
            </div>
            {formOcorrencia.vai_almoxarifado === false && empresaSemFichaCega(formOcorrencia.empresa) && (
              <p className="mt-1 text-[11px] text-emerald-800 dark:text-emerald-300">Entrega da PRC (refeitório) — já marcada como "Não".</p>
            )}
          </fieldset>
          <div className="flex items-start gap-2.5">
            <input
              type="checkbox"
              id={`${idForm}-nf`}
              checked={formOcorrencia.nf_verificada}
              onChange={(e) => setFormOcorrencia((prev) => ({ ...prev, nf_verificada: e.target.checked }))}
              className="mt-0.5 h-4 w-4 cursor-pointer rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
            />
            <label htmlFor={`${idForm}-nf`} className="cursor-pointer text-xs font-bold text-emerald-950 dark:text-emerald-100">
              Confirmo que a nota fiscal foi verificada <span className="text-rose-600">*</span>
            </label>
          </div>
          <FotosOcorrenciaCampo
            titulo="Foto da(s) nota(s) fiscal(is)"
            ajuda="Opcional no lançamento — pode anexar agora ou depois editando o registro (inclusive por outro aparelho)."
            tom="emerald"
            salvas={fotosNfSalvas}
            novas={fotosNfNovas}
            onAdicionar={adicionarFotosNf}
            onRemoverSalva={(id) => setFotosNfSalvas((prev) => prev.filter((f) => f.id !== id))}
            onRemoverNova={(key) => setFotosNfNovas((prev) => descartarNova(prev, key))}
            onAbrir={abrirFotos}
          />
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-12 lg:space-y-6">
      {/* Header */}
      <div data-tour="relatorio-header" className="flex flex-wrap items-start justify-between gap-3 lg:gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('/formularios/portaria')}
            className="group mb-3 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 shadow-xs transition-all hover:border-purple-400 hover:bg-purple-50/50 hover:text-purple-700 hover:shadow-sm active:scale-95 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-purple-500 dark:hover:bg-purple-950/40 dark:hover:text-purple-300"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-1" />
            <span className="hidden sm:inline">Voltar para o Painel da Portaria</span>
            <span className="sm:hidden">Portaria</span>
          </button>
          <div className="flex items-center gap-3">
            <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-purple-600 text-white shadow-sm shadow-purple-500/20 sm:flex">
              <ClipboardList className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h1 className="font-display text-xl font-bold text-slate-900 lg:text-2xl dark:text-slate-50">
                  Relatório de Ocorrências
                </h1>
                <span className="rounded-md bg-purple-50 px-2 py-0.5 font-mono text-xs font-bold text-purple-700 dark:bg-purple-950/60 dark:text-purple-400">
                  FRM.SGP-0010
                </span>
              </div>
              <span className="hidden text-xs font-medium text-slate-500 sm:block dark:text-slate-400">
                Livro Digital de Ocorrências · Entradas, Saídas, Permanência de Visitantes e Rondas com Registro Fotográfico
              </span>
            </div>
          </div>
        </div>

        <div className="grid w-full grid-cols-[1fr_auto] gap-2 sm:flex sm:w-auto sm:items-center sm:gap-2.5">
          {relatorioAtivo && (
            <button
              type="button"
              onClick={() => setPdfPreview({
                // Livro completo do banco: traz a foto antiga (base64) e assina as do Storage.
                gerar: async () => gerarRelatorioPortariaPdf((await api.obterRelatorio(relatorioAtivo.id)) ?? relatorioAtivo),
                titulo: `Livro de Portaria - ${relatorioAtivo.numero_protocolo || relatorioAtivo.data}`,
              })}
              aria-label="Visualizar / exportar livro em PDF"
              className="order-2 inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 sm:order-1 sm:h-auto sm:py-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              <FileDown className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              <span className="hidden sm:inline">Visualizar / Exportar Livro (PDF)</span>
            </button>
          )}

          <button
            type="button"
            onClick={abrirModalOcorrencia}
            className="order-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-purple-500 sm:order-2 sm:h-auto sm:py-2 sm:text-xs"
          >
            <Plus className="h-4 w-4" />
            Nova Ocorrência
          </button>
        </div>
      </div>

      {/* O que chegou e ainda não saiu, de qualquer plantão */}
      {semSaida.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20">
          <button
            type="button"
            onClick={() => setSemSaidaAberto((v) => !v)}
            aria-expanded={semSaidaAberto}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
              <Car className="h-4 w-4" />
              Sem saída registrada ({semSaida.length})
              <span className="hidden text-xs font-medium text-amber-700 sm:inline dark:text-amber-300">
                · o que chega tem que sair: registre a saída quando o veículo ou visitante deixar a fábrica
              </span>
            </span>
            <ChevronRight className={`h-4 w-4 shrink-0 text-amber-700 transition-transform ${semSaidaAberto ? 'rotate-90' : ''}`} />
          </button>
          {semSaidaAberto && (
            <ul className="grid gap-2 px-3 pb-3 sm:grid-cols-2 xl:grid-cols-3">
              {semSaida.map((oc) => {
                const tipo = TIPOS_REGISTRO.find((t) => t.id === oc.tipo_registro);
                const outroDia = oc.relatorio.data !== api.hojeISO();
                return (
                  <li key={oc.id} className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 dark:border-amber-900/50 dark:bg-slate-900">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                        {oc.placa ? <span className="font-mono">{oc.placa}</span> : (oc.nome_pessoa || oc.empresa || tipo?.label || 'Entrada')}
                        {oc.placa && oc.empresa && <span className="font-normal text-slate-500"> · {oc.empresa}</span>}
                      </p>
                      <p className={`mt-0.5 text-xs ${outroDia ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                        <LogIn className="mr-1 inline h-3 w-3" />
                        Entrada {outroDia ? `${oc.relatorio.data.slice(8, 10)}/${oc.relatorio.data.slice(5, 7)} ` : ''}às {String(oc.horario).slice(0, 5)}
                        {tipo && <span className="text-slate-500"> · {tipo.label}</span>}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => abrirModalDarSaida(oc)}
                      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs hover:bg-emerald-500 active:scale-95"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Saída
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Celular: o livro escolhido ocupa a tela; os outros ficam atrás das setas e da lista. */}
      {!loading && relatorioAtivo && (
        <NavegadorRegistros
          tom="purple"
          rotulo={`${rotuloDiaCompleto(relatorioAtivo.data, hojeLivro)} · Turno ${relatorioAtivo.turno}`}
          detalhe={`${(relatorioAtivo.ocorrencias || []).length} registro(s) · ${contarNoPatio(relatorioAtivo)} no pátio · ${relatorioAtivo.numero_protocolo}`}
          onAnterior={livroAnterior ? () => setRelatorioAtivo(livroAnterior) : undefined}
          onProximo={livroSeguinte ? () => setRelatorioAtivo(livroSeguinte) : undefined}
          onHoje={livroDeHoje && relatorioAtivo.data !== hojeLivro ? () => setRelatorioAtivo(livroDeHoje) : undefined}
          rotuloAnterior="Livro anterior"
          rotuloProximo="Livro seguinte"
          rotuloLista={`Todos os livros (${relatorios.length})`}
          onAbrirLista={() => setLivrosAbertos(true)}
        />
      )}

      {/* Main Grid: Left = Shifts / Right = Occurrence Timeline */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Shifts List (só desktop; no celular abre pelo navegador) */}
        <div data-tour="relatorio-livros" className="hidden space-y-3 lg:col-span-4 lg:block">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Livros por Data & Turno
              </h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                {relatorios.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <MostrarExcluidosToggle
                visivel={Boolean(user.roles?.includes('admin'))}
                checked={mostrarExcluidos}
                onChange={setMostrarExcluidos}
              />
            </div>
          </div>

          {painelLivros}
        </div>

        {/* Right Column: Selected Shift Timeline & Ocorrências */}
        <div data-tour="relatorio-ocorrencias-detalhe" className="lg:col-span-8">
          {relatorioAtivo ? (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-col">
              {/* Shift Header Bar — no celular data, turno e protocolo já estão no navegador */}
              <div className="border-b border-slate-100 p-3 sm:p-5 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="hidden font-mono text-xs font-bold text-purple-600 lg:inline dark:text-purple-400">
                        {relatorioAtivo.numero_protocolo}
                      </span>
                      <h2 className="hidden text-lg font-bold text-slate-900 lg:block dark:text-slate-100">
                        Plantão {relatorioAtivo.data.split('-').reverse().join('/')} — Turno {relatorioAtivo.turno}
                      </h2>
                      <StatusPortariaBadge status={relatorioAtivo.status} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>Horário: <strong>{relatorioAtivo.horario_inicio} às {relatorioAtivo.horario_fim}</strong></span>
                      <span>•</span>
                      <span>Portaria: <strong>{relatorioAtivo.vigilante_principal}</strong></span>
                      {relatorioAtivo.vigilante_ronda01 && (
                        <>
                          <span>•</span>
                          <span>Ronda 01: <strong>{relatorioAtivo.vigilante_ronda01}</strong></span>
                        </>
                      )}
                      {relatorioAtivo.vigilante_ronda02 && (
                        <>
                          <span>•</span>
                          <span>Ronda 02: <strong>{relatorioAtivo.vigilante_ronda02}</strong></span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {podeEditarAtivo ? (
                      <>
                        <button
                          type="button"
                          onClick={abrirModalOcorrencia}
                          className="hidden items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-purple-500 lg:inline-flex"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Nova Ocorrência
                        </button>
                        <button aria-label="Excluir livro do período"
                          type="button"
                          onClick={() => setItemParaExcluir(relatorioAtivo)}
                          className="rounded-xl p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                          title="Excluir livro do período"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    ) : (
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {relatorioAtivo && !ehMesmoDiaPortaria(relatorioAtivo)
                          ? 'Somente leitura — dia encerrado'
                          : 'Somente leitura — livro de outro usuário'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Filtros de Categoria — no celular deslizam numa linha só */}
                <div className="no-scrollbar -mx-3 flex min-w-0 items-center gap-1.5 overflow-x-auto px-3 pt-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pt-4 [&>button]:shrink-0 [&>button]:whitespace-nowrap [&>button]:py-2 sm:[&>button]:py-1">
                  {/* Ícones do lucide, não emoji: emoji desenha diferente em cada
                      sistema (Windows × Android) e não segue o tema. */}
                  {[
                    { id: 'TODAS', label: 'Todas as Ocorrências', Icone: null },
                    { id: 'PATIO', label: 'No Pátio (Sem Saída)', Icone: LogIn, cor: 'text-emerald-500' },
                    { id: 'VEICULOS', label: 'Veículos', Icone: Car },
                    { id: 'PESSOAS', label: 'Visitantes & Terceiros', Icone: Users },
                    { id: 'RONDAS', label: 'Rondas', Icone: Shield },
                    { id: 'ALERTAS', label: 'Alertas', Icone: AlertTriangle, cor: 'text-amber-500' },
                  ].map((tab) => {
                    const ativo = filtroCategoria === tab.id;
                    const Icone = tab.Icone;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={ativo}
                        onClick={() => setFiltroCategoria(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                          ativo
                            ? 'bg-purple-600 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {Icone && <Icone className={`h-3.5 w-3.5 shrink-0 ${ativo ? '' : tab.cor ?? ''}`} aria-hidden="true" />}
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Busca no conteúdo dos lançamentos (nome, CPF, placa, empresa, texto) */}
                <div className="pt-3">
                  <label htmlFor={idBuscaConteudo} className="sr-only">Buscar no conteúdo dos registros</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                    <input
                      id={idBuscaConteudo}
                      type="search"
                      value={termoConteudo}
                      onChange={(e) => setTermoConteudo(e.target.value)}
                      placeholder="Buscar nos registros: nome, CPF, placa, empresa, texto…"
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-500 focus:border-purple-500 focus:outline-none sm:text-xs dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                    />
                    {buscandoConteudo && (
                      <button
                        type="button"
                        aria-label="Limpar busca nos registros"
                        onClick={() => setTermoConteudo('')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {buscandoConteudo && (
                    <div className="mt-2 space-y-1.5 text-xs" aria-live="polite">
                      <p className="text-slate-600 dark:text-slate-300">
                        <strong>{ocorrenciasFiltradas.length}</strong> lançamento(s) neste livro
                        {filtroCategoria !== 'TODAS' && ' (no filtro escolhido)'}
                        {' · '}
                        {livrosComAchado.length === 0
                          ? 'nenhum livro carregado tem o termo'
                          : `${livrosComAchado.length} livro(s) com o termo`}
                      </p>
                      {livrosComAchado.some((r) => r.id !== relatorioAtivo.id) && (
                        <div className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                          {livrosComAchado.filter((r) => r.id !== relatorioAtivo.id).map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => setRelatorioAtivo(r)}
                              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 font-semibold text-amber-900 hover:border-amber-400 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                            >
                              {r.data.split('-').reverse().join('/')} · {r.turno}
                              <span className="rounded-full bg-amber-200 px-1.5 text-[10px] font-bold dark:bg-amber-900/70">{achadosPorLivro.get(r.id)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Occurrences Feed */}
              <div className="p-3 sm:p-5 space-y-3.5">
                {ocorrenciasFiltradas.length === 0 && buscandoConteudo ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center dark:border-slate-800 dark:bg-slate-950/30">
                    <Search className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                    <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Nenhum lançamento deste livro tem “{termoConteudo.trim()}”.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTermoConteudo('')}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                      Limpar busca
                    </button>
                  </div>
                ) : ocorrenciasFiltradas.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center dark:border-slate-800 dark:bg-slate-950/30">
                    <ClipboardList className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                    <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Nenhum lançamento registrado neste filtro.
                    </p>
                    <button
                      type="button"
                      onClick={abrirModalOcorrencia}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-purple-500 shadow-sm"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Nova Ocorrência
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ocorrenciasFiltradas.map((oc, index) => {
                      const isBriefing = oc.descricao.includes('[BRIEFING PENDENTE]');
                      const isAlerta = oc.severidade === 'ALERTA' || oc.severidade === 'GRAVE';
                      const tipoObj = TIPOS_REGISTRO.find((t) => t.id === oc.tipo_registro);
                      const temSaidaPendente =
                        (oc.tipo_registro === 'ENTRADA_VEICULO' || oc.tipo_registro === 'VEICULO_LEVE' || oc.tipo_registro === 'ENTRADA_VISITANTE') &&
                        !oc.hora_saida;
                      const controlaSaida = (api.TIPOS_COM_SAIDA as readonly string[]).includes(oc.tipo_registro || '');
                      const permanencia = api.formatarPermanencia(api.minutosDePermanencia(oc.horario, oc.hora_saida));

                      const nFotos = contarFotosOcorrencia(oc);
                      const capa = fotosDaOcorrencia(oc).find((f) => f.url)?.url;

                      return (
                        <div
                          key={oc.id || index}
                          role="button"
                          tabIndex={0}
                          aria-label={`Ver detalhes do lançamento das ${String(oc.horario).slice(0, 5)}`}
                          onClick={() => setOcorrenciaDetalhe(oc)}
                          onKeyDown={(e) => {
                            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              setOcorrenciaDetalhe(oc);
                            }
                          }}
                          className={`group flex cursor-pointer flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
                            isAlerta
                              ? 'border-amber-300 bg-amber-50/30 dark:border-amber-900/60 dark:bg-amber-950/20'
                              : temSaidaPendente
                              ? 'border-emerald-200 bg-emerald-50/20 dark:border-emerald-900/40 dark:bg-emerald-950/10'
                              : 'border-slate-200/90 bg-white hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900'
                          }`}
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            {/* Tag de Horário e Setor */}
                            {controlaSaida ? (
                              <div className="grid shrink-0 grid-cols-1 overflow-hidden rounded-xl border border-purple-200 text-center dark:border-purple-900/60">
                                <div className="bg-purple-100/70 px-2.5 py-1 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                                  <span className="block text-[10px] font-bold uppercase tracking-wide">Entrada</span>
                                  <span className="font-mono text-xs font-bold">{String(oc.horario).slice(0, 5)}</span>
                                </div>
                                <div className={`px-2.5 py-1 ${oc.hora_saida ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`}>
                                  <span className="block text-[10px] font-bold uppercase tracking-wide">Saída</span>
                                  <span className="font-mono text-xs font-bold">{oc.hora_saida ? String(oc.hora_saida).slice(0, 5) : '--:--'}</span>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center justify-center rounded-xl bg-purple-100/70 px-2.5 py-1.5 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 shrink-0">
                                <span className="font-mono text-xs font-bold">{oc.horario}</span>
                                <span className="text-[10px] font-semibold uppercase">{oc.local_setor}</span>
                              </div>
                            )}

                            {/* Conteúdo formatado da Ocorrência */}
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {tipoObj && (
                                  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${tipoObj.badgeCor}`}>
                                    {tipoObj.label}
                                  </span>
                                )}
                                {temSaidaPendente ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 animate-pulse">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                    No Pátio
                                  </span>
                                ) : oc.hora_saida ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    <LogOut className="h-3 w-3 text-slate-500" />
                                    Saiu às {String(oc.hora_saida).slice(0, 5)}{permanencia && ` · ficou ${permanencia}`}
                                  </span>
                                ) : null}

                                {isBriefing && (
                                  <span className="rounded-md bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                                    Briefing de Segurança
                                  </span>
                                )}
                                {oc.entrega_material && (
                                  <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                    oc.nf_verificada
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                  }`}>
                                    <Package className="h-3 w-3" aria-hidden="true" />
                                    Entrega de material{oc.nf_verificada ? ' · NF verificada' : ' · NF não verificada'}
                                  </span>
                                )}
                                {oc.entrega_material && (oc.vai_almoxarifado ?? !empresaSemFichaCega(oc.empresa)) === false && (
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    Não vai ao almoxarifado
                                  </span>
                                )}
                              </div>

                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 break-words leading-relaxed">
                                {destacar(oc.descricao)}
                              </p>

                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                                <span>
                                  Vigilante: <strong className="text-slate-600 dark:text-slate-300">{destacar(oc.vigilante)}</strong>
                                </span>
                                {oc.vigilante_saida && (
                                  <span>
                                    · Saída por: <strong className="text-slate-600 dark:text-slate-300">{oc.vigilante_saida}</strong>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Foto e Ações */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="flex items-center justify-end gap-2 shrink-0 self-end sm:self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800/80"
                          >
                            {/* Miniatura: primeira foto + total (a foto antiga carrega no detalhe) */}
                            {nFotos.total > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const urls = fotosDaOcorrencia(oc).map((f) => f.url).filter(Boolean);
                                  if (urls.length) lightbox.abrir(urls, 0);
                                  else setOcorrenciaDetalhe(oc);
                                }}
                                aria-label={`Ver ${nFotos.total} foto(s) do lançamento`}
                                className="relative group/foto flex h-10 w-10 items-center justify-center rounded-xl overflow-hidden border border-purple-300 bg-slate-100 dark:bg-slate-800 shrink-0 shadow-xs hover:ring-2 hover:ring-purple-500 transition-all"
                              >
                                {capa ? (
                                  <img src={capa} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <Camera className="h-4 w-4 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                                )}
                                {nFotos.total > 1 && (
                                  <span className="absolute bottom-0 right-0 rounded-tl-md bg-black/70 px-1 text-[10px] font-bold text-white">
                                    {nFotos.total}
                                  </span>
                                )}
                              </button>
                            )}

                            {/* Botão Registrar Saída se estiver no pátio */}
                            {temSaidaPendente && (
                              <button
                                type="button"
                                onClick={() => abrirModalDarSaida(oc)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-500 transition-all active:scale-95"
                                title="Dar baixa / Registrar saída"
                              >
                                <LogOut className="h-3.5 w-3.5" />
                                Registrar Saída
                              </button>
                            )}

                            {podeEditarAtivo && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Editar horário do lançamento das ${String(oc.horario).slice(0, 5)}`}
                                  title="Editar horário de entrada"
                                  onClick={() => abrirModalHorario(oc)}
                                  className="p-1.5 text-slate-500 hover:text-purple-600 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-950/50 transition-all"
                                >
                                  <Clock className="h-4 w-4" />
                                </button>
                                <button aria-label="Editar ou reabrir lançamento"
                                  type="button"
                                  onClick={() => { void abrirModalEdicao(oc); }}
                                  className="p-1.5 text-slate-500 hover:text-purple-600 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-950/50 transition-all"
                                  title="Editar ou reabrir lançamento"
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                                <button aria-label="Excluir lançamento"
                                  type="button"
                                  onClick={() => setOcorrenciaParaExcluir(oc)}
                                  className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-all"
                                  title="Excluir lançamento"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white p-16 text-center dark:border-slate-800 dark:bg-slate-900">
              <ClipboardList className="h-10 w-10 text-purple-400 dark:text-purple-500" />
              <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                Livro de Ocorrências da Portaria
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
                Lance entradas de veículos, visitantes, saídas de colaboradores ou rondas patrimoniais com registro fotográfico integrado.
              </p>
              <button
                type="button"
                onClick={abrirModalOcorrencia}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-purple-500"
              >
                <Plus className="h-4 w-4" />
                Nova Ocorrência
              </button>
            </div>
          )}
        </div>
      </div>

      {livrosAbertos && (
        <ListaRegistrosSheet titulo={`Livros por data e turno (${relatorios.length})`} onClose={() => setLivrosAbertos(false)}>
          {Boolean(user.roles?.includes('admin')) && (
            <div className="flex justify-end">
              <MostrarExcluidosToggle visivel checked={mostrarExcluidos} onChange={setMostrarExcluidos} />
            </div>
          )}
          {painelLivros}
        </ListaRegistrosSheet>
      )}

      {/* Modal: Lançar / Editar Ocorrência (Desktop Expandido max-w-4xl) */}
      {modalNovaOcorrencia && (
        <Modal onClose={() => setModalNovaOcorrencia(false)} maxWidth="max-w-4xl">
          <ModalHeader onClose={() => setModalNovaOcorrencia(false)}>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6 w-full">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-400">
                  <ClipboardList className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50">
                    {ocorrenciaEmEdicao ? 'Editar Lançamento no Livro' : 'Novo Lançamento no Livro de Ocorrências'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {ocorrenciaEmEdicao
                      ? (relatorioAtivo ? `Livro ${relatorioAtivo.numero_protocolo} · Turno ${relatorioAtivo.turno}` : 'Livro da ocorrência')
                      : plantaoAberto
                      ? `Será lançado no livro do plantão ${plantaoAberto.data.split('-').reverse().join('/')} · Turno ${plantaoAberto.turno}${plantaoAberto.vigilante_portaria ? ` · ${plantaoAberto.vigilante_portaria}` : ''}`
                      : plantaoAberto === null
                      ? `Nenhum plantão aberto na Passagem de Plantão — vai para o livro de ${api.hojeISO().split('-').reverse().join('/')}`
                      : 'Localizando o plantão em aberto…'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={tourOcorrencia.startTour}
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-semibold text-purple-700 shadow-2xs transition-colors hover:bg-purple-100 dark:border-purple-900/60 dark:bg-purple-950/40 dark:text-purple-300"
                title="Dicas de preenchimento do lançamento"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                Dicas de Preenchimento
              </button>
            </div>
          </ModalHeader>

          <form onSubmit={handleSalvarOcorrencia} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <ModalBody className="space-y-4">
              <AvisoRascunho
                salvoEm={rascunhoOcorrencia.recuperadoEm}
                onDescartar={() => { rascunhoOcorrencia.descartar(); limparFotosForm(); setModalNovaOcorrencia(false); setOcorrenciaEmEdicao(null); }}
              />
              {/* 1. Seleção Visual do Tipo de Lançamento */}
              <div data-tour="relatorio-form-tipo">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  Tipo de Lançamento *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-7 gap-2">
                  {TIPOS_REGISTRO.filter((tipo) => tipo.id !== 'ENTRADA_COLABORADOR').map((tipo) => {
                    // Entrada e Saída de colaborador dividem o cartão "Colaborador";
                    // o sentido é escolhido dentro do formulário (padrão: Saída).
                    const cartaoColaborador = tipo.id === 'SAIDA_COLABORADOR';
                    const Icon = cartaoColaborador ? User : tipo.icon;
                    const isSelected = cartaoColaborador
                      ? ehColaborador(formOcorrencia.tipo_registro)
                      : formOcorrencia.tipo_registro === tipo.id;
                    return (
                      <button
                        key={tipo.id}
                        type="button"
                        onClick={() =>
                          setFormOcorrencia((prev) => ({
                            ...prev,
                            tipo_registro: cartaoColaborador
                              ? (ehColaborador(prev.tipo_registro) ? prev.tipo_registro : 'SAIDA_COLABORADOR')
                              : tipo.id,
                            empresa:
                              cartaoColaborador
                                ? (prev.empresa || 'TEN - TORRES EÓLICAS DO NORDESTE')
                                : prev.empresa,
                          }))
                        }
                        className={`flex flex-col items-start p-2.5 rounded-xl border text-left transition-all ${
                          isSelected
                            ? 'border-purple-600 bg-purple-50 ring-2 ring-purple-500/20 dark:border-purple-500 dark:bg-purple-950/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <span className={`p-1.5 rounded-lg ${tipo.cor} mb-1.5 shrink-0`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                          {cartaoColaborador ? 'Colaborador' : tipo.label}
                        </span>
                        <span className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">
                          {cartaoColaborador ? 'Entrada ou saída (RH)' : tipo.sublabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Horário, Local e Vigilante */}
              <div data-tour="relatorio-form-horario-local" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Horário da Entrada / Evento *
                  </label>
                  <input
                    type="time"
                    required
                    value={formOcorrencia.horario}
                    onChange={(e) => setFormOcorrencia({ ...formOcorrencia, horario: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Local / Posto *
                  </label>
                  <select
                    value={formOcorrencia.local_setor}
                    onChange={(e) => setFormOcorrencia({ ...formOcorrencia, local_setor: e.target.value as PortLocalSetor })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 uppercase"
                  >
                    {SETORES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <VigilanteOperadorAtual nome={formOcorrencia.vigilante} label="Vigilante Responsável" />
                </div>
              </div>

              {/* 3. Formulário Condicional */}
              <div data-tour="relatorio-form-detalhes">
              {tipoAtual.isLivre ? (
                /* CASO A: Ronda Patrimonial, Ocorrência Geral, Outro Registro (Texto Livre + Câmera/Foto) */
                <div className="rounded-2xl border border-purple-200 bg-purple-50/30 p-4 sm:p-5 space-y-4 dark:border-purple-900/40 dark:bg-purple-950/20">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-purple-900 dark:text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4" />
                      <span>Descrição da Ronda / Ocorrência / Registro</span>
                    </h4>
                    {formOcorrencia.tipo_registro === 'OCORRENCIA_GERAL' && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Severidade:</span>
                        <select
                          value={formOcorrencia.severidade}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, severidade: e.target.value as PortSeveridade })}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 uppercase"
                        >
                          <option value="INFO">Informativo</option>
                          <option value="ALERTA">Alerta / Atenção</option>
                          <option value="GRAVE">Grave / Crítico</option>
                        </select>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Texto do Registro / Ocorrência *
                    </label>
                    <textarea
                      rows={4}
                      required
                      placeholder={
                        formOcorrencia.tipo_registro === 'RONDA_PATRIMONIAL'
                          ? 'EX: RONDA PERIMETRAL E VISTORIA DE PORTÕES REALIZADA SEM ALTERAÇÕES.'
                          : 'EX: IDENTIFICADO PORTÃO DA FÁBRICA ABERTO FORA DO HORÁRIO PADRÃO...'
                      }
                      value={formOcorrencia.motivo_observacao}
                      onChange={(e) => setFormOcorrencia({ ...formOcorrencia, motivo_observacao: e.target.value.toUpperCase() })}
                      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs uppercase text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Outro registro também pode ser entrega de material */}
                  {blocoEntrega}
                </div>
              ) : formOcorrencia.tipo_registro === 'VEICULO_LEVE' ? (
                <div className="space-y-4">
                <VeiculoLeveFormFields
                  veiculos={veiculosLeves}
                  carregando={carregandoVeiculosLeves}
                  erro={erroVeiculosLeves}
                  onRecarregar={() => void carregarVeiculosLeves()}
                  veiculoId={formOcorrencia.veiculo_leve_id || ''}
                  modelo={formOcorrencia.veiculo_leve_modelo || ''}
                  placa={formOcorrencia.placa_veiculo}
                  onVeiculoChange={(veiculo) => setFormOcorrencia((prev) => ({
                    ...prev,
                    veiculo_leve_id: veiculo?.id || null,
                    veiculo_leve_modelo: veiculo?.modelo || null,
                    placa_veiculo: veiculo?.placa || '',
                  }))}
                  condutor={{
                    nome: pessoasForm[0]?.nome || '',
                    cpf: pessoasForm[0]?.cpf || '',
                    funcao: pessoasForm[0]?.funcao || '',
                  }}
                  colaboradores={colaboradoresRh}
                  origem={formOcorrencia.condutor_origem}
                  onCondutorChange={(condutor) => setPessoasForm((prev) => [{ ...(prev[0] || { cnh: '' }), ...condutor }])}
                  onCondutorSelecionado={(pessoa) => {
                    setPessoasForm((prev) => [{ nome: pessoa.nome.toUpperCase(), cpf: pessoa.registro, cnh: '', funcao: (pessoa.cargo || '').toUpperCase(), pessoa_id: pessoa.id || null, fara_bafometro: prev[0]?.fara_bafometro }]);
                    setFormOcorrencia((prev) => ({ ...prev, condutor_pessoa_id: pessoa.id, condutor_origem: 'rh_pessoas' }));
                  }}
                  onOrigemChange={(origem) => setFormOcorrencia((prev) => ({ ...prev, condutor_origem: origem, condutor_pessoa_id: origem === 'rh_pessoas' ? prev.condutor_pessoa_id : null }))}
                />
                <CampoFaraBafometro
                  marcado={!!pessoasForm[0]?.fara_bafometro}
                  jaCadastrado={!!pessoasForm[0]?.alcoolemia_teste_id}
                  onChange={(v) => marcarBafometro(0, v)}
                />
                {blocoEntrega}
                </div>
              ) : ehColaborador(formOcorrencia.tipo_registro) ? (
                /* CASO B: Colaborador (TEN) — Entrada ou Saída, integrado à tabela rh_pessoas */
                <div className="space-y-4">
                  {/* Entrada ou Saída */}
                  <div role="group" aria-label="Sentido do lançamento do colaborador" className="grid grid-cols-2 gap-2">
                    {([
                      { id: 'ENTRADA_COLABORADOR', rotulo: 'Entrada', ajuda: 'Chegada ou retorno · pode trazer material', Icone: LogIn },
                      { id: 'SAIDA_COLABORADOR', rotulo: 'Saída', ajuda: 'Saída temporária · aguarda retorno', Icone: LogOut },
                    ] as const).map(({ id, rotulo, ajuda, Icone }) => {
                      const ativo = formOcorrencia.tipo_registro === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={ativo}
                          onClick={() =>
                            setFormOcorrencia((prev) => ({
                              ...prev,
                              tipo_registro: id,
                              // Entrada não tem retorno a registrar; Saída não leva entrega de material.
                              ...(id === 'ENTRADA_COLABORADOR'
                                ? { hora_saida: '' }
                                : { entrega_material: false, nf_verificada: false, vai_almoxarifado: null }),
                            }))
                          }
                          className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-all ${
                            ativo
                              ? id === 'ENTRADA_COLABORADOR'
                                ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-500/20 dark:border-teal-500 dark:bg-teal-950/30'
                                : 'border-amber-600 bg-amber-50 ring-2 ring-amber-500/20 dark:border-amber-500 dark:bg-amber-950/30'
                              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                          }`}
                        >
                          <Icone className={`h-5 w-5 shrink-0 ${id === 'ENTRADA_COLABORADOR' ? 'text-teal-600 dark:text-teal-400' : 'text-amber-600 dark:text-amber-400'}`} aria-hidden="true" />
                          <span>
                            <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">{rotulo}</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">{ajuda}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Autocomplete de Colaboradores do RH */}
                  <div className="relative rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5 sm:p-4 dark:border-amber-900/40 dark:bg-amber-950/20">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-amber-950 dark:text-amber-300">
                        <UserCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        <span>Buscar Colaborador por Nome ou Matrícula (RH_PESSOAS)</span>
                      </label>
                      <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                        {colaboradoresRh.length} colaboradores carregados
                      </span>
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-600 dark:text-amber-400" />
                      <input
                        type="text"
                        placeholder="DIGITE O NOME OU A MATRÍCULA PARA AUTOCOMPLETAR..."
                        value={buscaColaborador}
                        onChange={(e) => {
                          setBuscaColaborador(e.target.value.toUpperCase());
                          setMostrandoSugestoesColab(true);
                        }}
                        onFocus={() => setMostrandoSugestoesColab(true)}
                        className="w-full rounded-xl border border-amber-300 bg-white pl-9 pr-4 py-2.5 text-xs uppercase font-semibold text-slate-900 placeholder:text-amber-500/70 focus:border-amber-500 focus:outline-none dark:border-amber-800 dark:bg-slate-950 dark:text-slate-100"
                      />

                      {/* Dropdown de Sugestões de RH */}
                      {mostrandoSugestoesColab && colaboradoresFiltrados.length > 0 && (
                        <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
                          {colaboradoresFiltrados.map((colab) => (
                            <div
                              key={colab.id || colab.registro}
                              onClick={() => aplicarColaborador(colab)}
                              className="flex items-center justify-between gap-2 rounded-lg p-2.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer transition-colors border-b border-slate-100 last:border-0 dark:border-slate-800"
                            >
                              <div>
                                <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                  <span>{colab.nome}</span>
                                  <span className="font-mono text-[11px] font-bold text-amber-700 bg-amber-100 dark:bg-amber-950 dark:text-amber-300 px-1.5 py-0.5 rounded">
                                    Matrícula: {colab.registro}
                                  </span>
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  Função: {colab.cargo || 'TEN'} · Empresa: TEN
                                </p>
                              </div>
                              <span className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-amber-500">
                                Selecionar
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Dados do Colaborador */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5 space-y-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                      <User className="h-4 w-4 text-amber-600" />
                      Identificação do Colaborador (TEN)
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Matrícula / Registro RH *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="EX: 001234"
                          value={pessoasForm[0]?.cpf || ''}
                          onChange={(e) => handleAlterarPessoa(0, 'cpf', e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Nome Completo *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="NOME DO COLABORADOR..."
                          value={pessoasForm[0]?.nome || ''}
                          onChange={(e) => handleAlterarPessoa(0, 'nome', e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Função / Cargo
                        </label>
                        <input
                          type="text"
                          placeholder="EX: SOLDADOR, OPERADOR..."
                          value={pessoasForm[0]?.funcao || ''}
                          onChange={(e) => handleAlterarPessoa(0, 'funcao', e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Empresa / Unidade
                        </label>
                        <input
                          type="text"
                          list="lista-ocorrencia-empresa"
                          value={formOcorrencia.empresa || 'TEN - TORRES EÓLICAS DO NORDESTE'}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, empresa: e.target.value.toUpperCase() })}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <datalist id="lista-ocorrencia-empresa">
                          {(historicoOcorrencia.empresa || []).map((v) => <option key={v} value={v} />)}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Autorizado por (Gestor / Supervisor / Ambulatório){formOcorrencia.tipo_registro === 'SAIDA_COLABORADOR' ? ' *' : ' (opcional)'}
                        </label>
                        <input
                          type="text"
                          required={formOcorrencia.tipo_registro === 'SAIDA_COLABORADOR'}
                          list="lista-ocorrencia-autorizado_por"
                          placeholder="EX: SUPERVISOR MARCOS, DR. ROBERTO (AMBULATÓRIO)..."
                          value={formOcorrencia.autorizado_por}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, autorizado_por: e.target.value.toUpperCase() })}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <datalist id="lista-ocorrencia-autorizado_por">
                          {(historicoOcorrencia.autorizado_por || []).map((v) => <option key={v} value={v} />)}
                        </datalist>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR'
                          ? 'Motivo da Entrada do Colaborador (opcional)'
                          : 'Motivo da Saída do Colaborador *'}
                      </label>
                      <input
                        type="text"
                        required={formOcorrencia.tipo_registro === 'SAIDA_COLABORADOR'}
                        list="lista-ocorrencia-motivo_observacao"
                        placeholder={formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR'
                          ? 'EX: RETORNO DE SERVIÇO EXTERNO, ENTREGA DE MATERIAL...'
                          : 'EX: CONSULTA MÉDICA, SERVIÇO EXTERNO, PARTICULAR...'}
                        value={formOcorrencia.motivo_observacao}
                        onChange={(e) => setFormOcorrencia({ ...formOcorrencia, motivo_observacao: e.target.value.toUpperCase() })}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <datalist id="lista-ocorrencia-motivo_observacao">
                        {(historicoOcorrencia.motivo_observacao || []).map((v) => <option key={v} value={v} />)}
                      </datalist>

                      {/* Motivos Rápidos */}
                      <div className="mt-2 flex flex-wrap gap-1.5 items-center">
                        <span className="text-[11px] font-semibold text-slate-500 mr-1">Sugestões rápidas:</span>
                        {(formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR'
                          ? MOTIVOS_ENTRADA_COLABORADOR
                          : MOTIVOS_SAIDA_COLABORADOR
                        ).map((motivo) => (
                          <button
                            key={motivo}
                            type="button"
                            onClick={() => setFormOcorrencia((prev) => ({ ...prev, motivo_observacao: motivo }))}
                            className="rounded-lg border border-amber-200 bg-amber-50/80 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300 transition-colors"
                          >
                            {motivo}
                          </button>
                        ))}
                      </div>
                    </div>

                    {formOcorrencia.tipo_registro === 'SAIDA_COLABORADOR' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Horário da Saída da Fábrica *
                        </label>
                        <input
                          type="time"
                          required
                          value={formOcorrencia.horario}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, horario: e.target.value })}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Horário de Retorno (Opcional)
                        </label>
                        <input
                          type="time"
                          value={formOcorrencia.hora_saida}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, hora_saida: e.target.value })}
                          placeholder="Vazio = Aguardando Retorno"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {formOcorrencia.hora_saida ? 'Retorno já registrado' : 'Deixe em branco se o colaborador ainda não retornou'}
                        </p>
                      </div>
                    </div>
                    )}
                  </div>

                  {formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR' && (
                    <CampoFaraBafometro
                      marcado={!!pessoasForm[0]?.fara_bafometro}
                      jaCadastrado={!!pessoasForm[0]?.alcoolemia_teste_id}
                      onChange={(v) => marcarBafometro(0, v)}
                    />
                  )}

                  {/* Entrada pode trazer material: abre a ficha cega do almoxarifado */}
                  {formOcorrencia.tipo_registro === 'ENTRADA_COLABORADOR' && blocoEntrega}
                </div>
              ) : (
                /* CASO C: Entrada de Veículo ou Entrada de Visitante */
                <div className="space-y-4">
                  {/* Autocomplete Histórico */}
                  <div className="relative rounded-2xl border border-purple-200 bg-purple-50/40 p-3 sm:p-3.5 dark:border-purple-900/40 dark:bg-purple-950/20">
                    <div className="flex items-center justify-between mb-1">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-purple-900 dark:text-purple-300">
                        <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        <span>Preenchimento Automático pelo Histórico</span>
                      </label>
                      <span className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold">
                        Busca por Nome, CPF, CNH, Placa ou Empresa
                      </span>
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-purple-500" />
                      <input
                        type="text"
                        placeholder="Comece a digitar para autocompletar..."
                        value={buscaHistorico}
                        onChange={(e) => {
                          setBuscaHistorico(e.target.value.toUpperCase());
                          setMostrandoSugestoes(true);
                        }}
                        onFocus={() => setMostrandoSugestoes(true)}
                        className="w-full rounded-xl border border-purple-200 bg-white pl-8 pr-4 py-2 text-xs uppercase text-slate-900 placeholder:text-purple-400 focus:border-purple-500 focus:outline-none dark:border-purple-800 dark:bg-slate-950 dark:text-slate-100"
                      />

                      {/* Dropdown de Sugestões */}
                      {mostrandoSugestoes && sugestoesHistorico.length > 0 && (
                        <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                          {sugestoesHistorico.map((sug) => (
                            <div
                              key={sug.id || sug.nome}
                              onClick={() => aplicarPerfilHistorico(sug)}
                              className="flex items-center justify-between gap-2 rounded-lg p-2 text-xs hover:bg-purple-50 dark:hover:bg-purple-950/40 cursor-pointer transition-colors"
                            >
                              <div>
                                <p className="font-bold text-slate-900 dark:text-slate-100">
                                  {sug.nome || sug.empresa}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {sug.empresa && `Empresa: ${sug.empresa} · `}
                                  {sug.cnh && `CNH: ${sug.cnh} · `}
                                  {sug.cpf && `CPF: ${sug.cpf} · `}
                                  {sug.placa && `Placa: ${sug.placa}`}
                                </p>
                              </div>
                              <span className="rounded bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-400">
                                Selecionar
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Dados Gerais da Visita / Empresa */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5 space-y-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                      Dados Gerais da Visita / Acesso
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Empresa / Fornecedor / Setor *
                        </label>
                        <input
                          type="text"
                          required
                          list="lista-ocorrencia-empresa"
                          placeholder="EX: PADARIA IDEAL, BAHIA SUL, TEN..."
                          value={formOcorrencia.empresa}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, empresa: e.target.value.toUpperCase() })}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <datalist id="lista-ocorrencia-empresa">
                          {(historicoOcorrencia.empresa || []).map((v) => <option key={v} value={v} />)}
                        </datalist>
                      </div>

                      {formOcorrencia.tipo_registro === 'ENTRADA_VEICULO' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Placa do Veículo *
                          </label>
                          <input
                            type="text"
                            required
                            list="lista-ocorrencia-placa"
                            placeholder="EX: ABC1D23"
                            value={formOcorrencia.placa_veiculo}
                            onChange={(e) => setFormOcorrencia({ ...formOcorrencia, placa_veiculo: e.target.value.toUpperCase() })}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase font-mono font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <datalist id="lista-ocorrencia-placa">
                            {(historicoOcorrencia.placa || []).map((v) => <option key={v} value={v} />)}
                          </datalist>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Autorizado por / Responsável
                        </label>
                        <input
                          type="text"
                          list="lista-ocorrencia-autorizado_por"
                          placeholder="EX: ADEMIR, AMBULATÓRIO..."
                          value={formOcorrencia.autorizado_por}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, autorizado_por: e.target.value.toUpperCase() })}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <datalist id="lista-ocorrencia-autorizado_por">
                          {(historicoOcorrencia.autorizado_por || []).map((v) => <option key={v} value={v} />)}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Horário da Saída (Opcional)
                        </label>
                        <input
                          type="time"
                          value={formOcorrencia.hora_saida}
                          onChange={(e) => setFormOcorrencia({ ...formOcorrencia, hora_saida: e.target.value })}
                          placeholder="Vazio = No Pátio"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {formOcorrencia.hora_saida ? 'Saída já registrada' : 'Deixe em branco para saída pendente'}
                        </p>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Motivo / Observações Adicionais
                      </label>
                      <input
                        type="text"
                        list="lista-ocorrencia-motivo_observacao"
                        placeholder="EX: ENTREGA DE MATERIAIS, MANUTENÇÃO, REUNIÃO..."
                        value={formOcorrencia.motivo_observacao}
                        onChange={(e) => setFormOcorrencia({ ...formOcorrencia, motivo_observacao: e.target.value.toUpperCase() })}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <datalist id="lista-ocorrencia-motivo_observacao">
                        {(historicoOcorrencia.motivo_observacao || []).map((v) => <option key={v} value={v} />)}
                      </datalist>
                    </div>

                    {/* Entrega de material (no lugar do briefing, que foi para Pessoas) */}
                    {blocoEntrega}
                  </div>

                  {/* Lista de Pessoas / Visitantes que Chegaram Juntos */}
                  <div data-tour="relatorio-form-pessoas" className="rounded-2xl border border-purple-200 bg-purple-50/30 p-4 sm:p-5 space-y-3 dark:border-purple-900/40 dark:bg-purple-950/20">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                        <h4 className="text-xs font-bold text-purple-900 dark:text-purple-300 uppercase tracking-wider">
                          Pessoas / Visitantes no Lançamento ({pessoasForm.length})
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={handleAdicionarPessoa}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-purple-500 transition-all active:scale-95"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Adicionar Mais Pessoas</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {pessoasForm.map((pessoa, idx) => (
                        <div
                          key={idx}
                          className="relative rounded-xl border border-purple-100 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                              Pessoa #{idx + 1} {idx === 0 ? '(Principal / Motorista)' : '(Acompanhante)'}
                            </span>
                            {pessoasForm.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoverPessoa(idx)}
                                className="text-slate-500 hover:text-rose-600 text-xs font-bold inline-flex items-center gap-1"
                                title="Remover esta pessoa"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Remover</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="sm:col-span-1">
                              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Nome Completo *
                              </label>
                              <input
                                type="text"
                                required
                                placeholder="NOME DO VISITANTE..."
                                value={pessoa.nome}
                                onChange={(e) => handleAlterarPessoa(idx, 'nome', e.target.value)}
                                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  CPF / Documento
                                </label>
                                <button
                                  type="button"
                                  onClick={() => handleChecarBriefing(idx)}
                                  disabled={checandoBriefing || !pessoa.cpf.trim()}
                                  className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300 inline-flex items-center gap-1 disabled:opacity-40"
                                  title="Checar se o briefing deste CPF está dentro da validade de 6 meses"
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  Checar
                                </button>
                              </div>
                              <input
                                type="text"
                                placeholder="EX: 173019462..."
                                value={pessoa.cpf}
                                onChange={(e) => {
                                  handleAlterarPessoa(idx, 'cpf', e.target.value);
                                  setStatusBriefingPorPessoa((prev) => {
                                    const next = { ...prev };
                                    delete next[idx];
                                    return next;
                                  });
                                }}
                                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              />

                              {/* Feedback visual de validade do Briefing por pessoa com Data e Dias */}
                              {statusBriefingPorPessoa[idx] && (
                                <div className="mt-2">
                                  {statusBriefingPorPessoa[idx].status === 'VALIDO' ? (
                                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/90 p-2 text-[11px] text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                                      <div className="flex items-center justify-between font-bold">
                                        <span className="flex items-center gap-1">
                                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                          Briefing Válido
                                        </span>
                                        <span className="bg-emerald-200/70 dark:bg-emerald-900 px-1.5 py-0.5 rounded text-[10px]">
                                          Restam {statusBriefingPorPessoa[idx].diasRestantes} dia(s)
                                        </span>
                                      </div>
                                      <p className="mt-1 text-emerald-700 dark:text-emerald-400 text-[10px]">
                                        Realizado em: <strong>{statusBriefingPorPessoa[idx].dataRealizacao?.split('-').reverse().join('/')}</strong> (Validade: 6 meses)
                                      </p>
                                    </div>
                                  ) : statusBriefingPorPessoa[idx].status === 'VENCIDO' ? (
                                    <div className="rounded-lg border border-amber-200 bg-amber-50/90 p-2 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                                      <div className="flex items-center justify-between font-bold">
                                        <span className="flex items-center gap-1">
                                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                          Briefing Vencido
                                        </span>
                                        <span className="bg-amber-200/70 dark:bg-amber-900 px-1.5 py-0.5 rounded text-[10px]">
                                          Vencido há {statusBriefingPorPessoa[idx].diasDecorridos} dia(s)
                                        </span>
                                      </div>
                                      <p className="mt-1 text-amber-700 dark:text-amber-400 text-[10px]">
                                        Realizado em: <strong>{statusBriefingPorPessoa[idx].dataRealizacao?.split('-').reverse().join('/')}</strong> — Limite de 6 meses ultrapassado.
                                      </p>
                                      <p className="mt-0.5 font-bold text-[10px] text-amber-800 dark:text-amber-200">
                                        Obrigatório realizar novo treinamento.
                                      </p>
                                    </div>
                                  ) : (
                                    <div className="rounded-lg border border-rose-200 bg-rose-50/90 p-2 text-[11px] text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
                                      <div className="flex items-center justify-between font-bold">
                                        <span className="flex items-center gap-1">
                                          <X className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                                          Nunca Fez Briefing
                                        </span>
                                        <span className="bg-rose-200/70 dark:bg-rose-900 px-1.5 py-0.5 rounded text-[10px]">
                                          Pendente
                                        </span>
                                      </div>
                                      <p className="mt-1 text-rose-700 dark:text-rose-400 text-[10px]">
                                        Nenhum registro anterior na base.
                                      </p>
                                      <p className="mt-0.5 font-bold text-[10px] text-rose-800 dark:text-rose-200">
                                        Obrigatório realizar treinamento institucional.
                                      </p>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            {formOcorrencia.tipo_registro === 'ENTRADA_VEICULO' ? (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                  CNH (se condutor)
                                </label>
                                <input
                                  type="text"
                                  placeholder="EX: 0796390711..."
                                  value={pessoa.cnh}
                                  onChange={(e) => handleAlterarPessoa(idx, 'cnh', e.target.value)}
                                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                />
                              </div>
                            ) : (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                  Função / Cargo
                                </label>
                                <input
                                  type="text"
                                  placeholder="EX: TÉCNICO, AUDITOR..."
                                  value={pessoa.funcao}
                                  onChange={(e) => handleAlterarPessoa(idx, 'funcao', e.target.value)}
                                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                />
                              </div>
                            )}
                          </div>

                          <div className="mt-3">
                            <CampoFaraBafometro
                              compacto
                              nome={pessoa.nome || `pessoa ${idx + 1}`}
                              marcado={!!pessoa.fara_bafometro}
                              jaCadastrado={!!pessoa.alcoolemia_teste_id}
                              onChange={(v) => marcarBafometro(idx, v)}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Briefing de segurança das pessoas acima: marcar + checar validade (6 meses) */}
                    {(formOcorrencia.tipo_registro === 'ENTRADA_VEICULO' || formOcorrencia.tipo_registro === 'ENTRADA_VISITANTE') && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/20 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 flex-1 min-w-[240px]">
                            <input
                              type="checkbox"
                              id="checkFaraBriefing"
                              checked={formOcorrencia.fara_briefing}
                              onChange={(e) => setFormOcorrencia({ ...formOcorrencia, fara_briefing: e.target.checked })}
                              className="mt-0.5 h-4 w-4 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                            />
                            <label htmlFor="checkFaraBriefing" className="cursor-pointer text-xs font-medium text-emerald-900 dark:text-emerald-200">
                              <span className="font-bold">Fará Briefing de Segurança? (Validade: 6 meses)</span>
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                                {formOcorrencia.fara_briefing
                                  ? 'Marcado: Uma sessão de briefing (FRM.SGP-0013) será aberta para colher assinaturas.'
                                  : 'Desmarcado: Visitantes com briefing válido nos últimos 6 meses não precisam refazer.'}
                              </p>
                            </label>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleChecarBriefing()}
                            disabled={checandoBriefing}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-slate-800 transition-all active:scale-95 shrink-0 disabled:opacity-50"
                          >
                            {checandoBriefing ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            )}
                            <span>Checar Validade de Todos</span>
                          </button>
                        </div>

                        {/* Painel de Resumo Inline da Checagem de Validade */}
                        {Object.keys(statusBriefingPorPessoa).length > 0 && (
                          <div className="rounded-xl border border-emerald-300/80 bg-white/90 p-3 text-xs space-y-2 dark:border-emerald-800 dark:bg-slate-900/90 shadow-2xs">
                            <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                              <span className="flex items-center gap-1.5">
                                <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                Relatório de Validade do Briefing (6 meses)
                              </span>
                              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                {Object.values(statusBriefingPorPessoa).some((s) => s.status !== 'VALIDO') ? (
                                  <span className="text-amber-700 font-bold dark:text-amber-400">⚠️ Briefing Obrigatório</span>
                                ) : (
                                  <span className="text-emerald-700 font-bold dark:text-emerald-400">✅ Todos em Dia (Opcional)</span>
                                )}
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              {pessoasForm.map((p, i) => {
                                const st = statusBriefingPorPessoa[i];
                                if (!st) return null;
                                return (
                                  <div
                                    key={i}
                                    className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800"
                                  >
                                    <div>
                                      <strong className="text-slate-900 dark:text-slate-100">{p.nome || `Pessoa #${i + 1}`}</strong>
                                      {p.cpf && <span className="font-mono text-slate-500 ml-1.5">({p.cpf})</span>}
                                      <span className="text-slate-500 dark:text-slate-400 ml-2">
                                        · {st.status === 'NUNCA_REALIZADO' ? (
                                          'Nunca realizou briefing'
                                        ) : (
                                          <>
                                            Realizado em: <strong className="text-slate-700 dark:text-slate-300">{st.dataRealizacao?.split('-').reverse().join('/')}</strong>
                                          </>
                                        )}
                                      </span>
                                    </div>

                                    <div className="shrink-0 font-bold ml-2">
                                      {st.status === 'VALIDO' ? (
                                        <span className="text-emerald-700 dark:text-emerald-400 bg-emerald-100/70 dark:bg-emerald-950 px-2 py-0.5 rounded">
                                          Válido · Restam {st.diasRestantes} dia(s)
                                        </span>
                                      ) : st.status === 'VENCIDO' ? (
                                        <span className="text-amber-800 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950 px-2 py-0.5 rounded">
                                          Vencido há {st.diasDecorridos} dia(s)
                                        </span>
                                      ) : (
                                        <span className="text-rose-700 dark:text-rose-400 bg-rose-100/70 dark:bg-rose-950 px-2 py-0.5 rounded">
                                          Pendente (1º Briefing)
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
              </div>

              {/* 3.2 Fotos do registro — todos os tipos de lançamento */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <FotosOcorrenciaCampo
                  titulo="Fotos do registro"
                  ajuda="Câmera ou galeria. Opcional — pode anexar agora ou depois editando o registro em outro aparelho. As fotos são reduzidas antes de subir."
                  legado={fotoLegado && !fotoLegado.removida ? {
                    url: fotoLegado.url,
                    carregando: fotoLegado.carregando,
                    onRemover: () => setFotoLegado((prev) => (prev ? { ...prev, removida: true } : prev)),
                  } : null}
                  salvas={fotosSalvas}
                  novas={fotosNovas}
                  onAdicionar={adicionarFotos}
                  onRemoverSalva={(id) => setFotosSalvas((prev) => prev.filter((f) => f.id !== id))}
                  onRemoverNova={(key) => setFotosNovas((prev) => descartarNova(prev, key))}
                  onAbrir={abrirFotos}
                />
              </div>

              {/* 4. Prévia do Registro */}
              <div data-tour="relatorio-form-previa" className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Pré-visualização da linha no livro de ocorrências:
                </p>
                <p className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 p-2 rounded-lg border border-slate-100 dark:border-slate-800 break-words">
                  {textoPrevia || 'Preencha os campos para gerar a linha do livro...'}
                </p>
              </div>
            </ModalBody>

            <ModalFooter>
              <button
                type="button"
                onClick={() => setModalNovaOcorrencia(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando}
                data-tour="relatorio-form-salvar"
                className="inline-flex items-center gap-2 rounded-xl bg-purple-600 px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-purple-500 disabled:opacity-50"
              >
                {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {ocorrenciaEmEdicao ? 'Salvar Alterações' : 'Confirmar Lançamento'}
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {/* Modal: Registrar Saída Rápida */}
      {modalRegistrarSaida && ocorrenciaParaSaida && (
        <Modal onClose={() => setModalRegistrarSaida(false)} maxWidth="max-w-lg">
          <ModalHeader onClose={() => setModalRegistrarSaida(false)}>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                <LogOut className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                  Registrar Saída do Pátio
                </h3>
                <p className="text-xs text-slate-500">
                  {ocorrenciaParaSaida.nome_pessoa || ocorrenciaParaSaida.empresa || 'Registro de Entrada'}
                </p>
              </div>
            </div>
          </ModalHeader>

          <form onSubmit={handleSalvarSaidaRapida}>
            <ModalBody className="space-y-4">
              <AvisoRascunho
                salvoEm={rascunhoSaidaRapida.recuperadoEm}
                onDescartar={() => { rascunhoSaidaRapida.descartar(); setModalRegistrarSaida(false); }}
              />
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>Entrada às {ocorrenciaParaSaida.horario}:</strong> {ocorrenciaParaSaida.descricao}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Horário da Saída *
                  </label>
                  <input
                    type="time"
                    required
                    value={formSaidaRapida.hora_saida}
                    onChange={(e) => setFormSaidaRapida({ ...formSaidaRapida, hora_saida: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <VigilanteOperadorAtual nome={formSaidaRapida.vigilante_saida} label="Vigilante de Saída" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Observações da Saída (Opcional)
                </label>
                <input
                  type="text"
                  list="lista-ocorrencia-motivo_observacao-saida"
                  placeholder="EX: SAÍDA NORMAL, INSPEÇÃO REALIZADA SEM ALTERAÇÕES..."
                  value={formSaidaRapida.motivo_observacao}
                  onChange={(e) => setFormSaidaRapida({ ...formSaidaRapida, motivo_observacao: e.target.value.toUpperCase() })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <datalist id="lista-ocorrencia-motivo_observacao-saida">
                  {(historicoOcorrencia.motivo_observacao || []).map((v) => <option key={v} value={v} />)}
                </datalist>
              </div>
            </ModalBody>

            <ModalFooter>
              <button
                type="button"
                onClick={() => setModalRegistrarSaida(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
              >
                {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Confirmar Saída
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {ocorrenciaHorario && (
        <Modal onClose={() => setOcorrenciaHorario(null)} maxWidth="max-w-md">
          <ModalHeader onClose={() => setOcorrenciaHorario(null)}>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-400">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">Editar horário do lançamento</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {ocorrenciaHorario.nome_pessoa || ocorrenciaHorario.empresa || ocorrenciaHorario.placa || 'Lançamento do livro'}
                </p>
              </div>
            </div>
          </ModalHeader>

          <form onSubmit={handleSalvarHorario}>
            <ModalBody className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-xs text-slate-600 dark:text-slate-300 break-words">{ocorrenciaHorario.descricao}</p>
              </div>

              <div className={`grid grid-cols-1 gap-3 ${ocorrenciaHorario.hora_saida ? 'sm:grid-cols-2' : ''}`}>
                <div>
                  <label htmlFor={idHorarioEntrada} className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Horário de entrada *
                  </label>
                  <input
                    id={idHorarioEntrada}
                    type="time"
                    required
                    value={formHorario.entrada}
                    onChange={(e) => setFormHorario((f) => ({ ...f, entrada: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                {ocorrenciaHorario.hora_saida && (
                  <div>
                    <label htmlFor={idHorarioSaida} className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {ocorrenciaHorario.tipo_registro === 'SAIDA_COLABORADOR' ? 'Horário de retorno *' : 'Horário de saída *'}
                    </label>
                    <input
                      id={idHorarioSaida}
                      type="time"
                      required
                      value={formHorario.saida}
                      onChange={(e) => setFormHorario((f) => ({ ...f, saida: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                O horário também é corrigido no texto da linha do livro e no PDF.
              </p>
            </ModalBody>

            <ModalFooter>
              <button
                type="button"
                onClick={() => setOcorrenciaHorario(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando}
                className="inline-flex items-center gap-2 rounded-xl bg-purple-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-purple-500 disabled:opacity-50"
              >
                {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Salvar horário
              </button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {/* Detalhes do lançamento (clique no registro) */}
      {ocorrenciaDetalhe && (() => {
        const oc = ocorrenciaDetalhe;
        const tipo = TIPOS_REGISTRO.find((t) => t.id === oc.tipo_registro);
        const pendente = (api.TIPOS_COM_SAIDA as readonly string[]).includes(oc.tipo_registro || '') && !oc.hora_saida;
        const fechar = () => setOcorrenciaDetalhe(null);
        return (
          <DetalheOcorrenciaModal
            ocorrencia={oc}
            contexto={relatorioAtivo
              ? `Livro ${relatorioAtivo.data.split('-').reverse().join('/')} · Turno ${relatorioAtivo.turno} · ${relatorioAtivo.numero_protocolo}`
              : 'Relatório de Ocorrências'}
            tipoLabel={tipo?.label}
            tipoBadgeCor={tipo?.badgeCor}
            onClose={fechar}
            onEditar={podeEditarAtivo ? () => { fechar(); void abrirModalEdicao(oc); } : undefined}
            onRegistrarSaida={pendente ? () => { fechar(); abrirModalDarSaida(oc); } : undefined}
            onAbrirFotos={(imagens, indice) => lightbox.abrir(imagens, indice)}
          />
        );
      })()}

      {lightbox.elemento}

      {/* ConfirmDialog: Excluir Plantão */}
      {itemParaExcluir && (
        <ConfirmDialog
          titulo="Excluir Relatório de Ocorrências"
          mensagem={`Tem certeza que deseja excluir o plantão ${itemParaExcluir.numero_protocolo} de ${itemParaExcluir.data}? O registro será desativado e arquivado no banco de dados com a marcação de quem e quando foi excluído.`}
          confirmarLabel="Sim, Excluir Plantão"
          cancelarLabel="Cancelar"
          variante="perigo"
          onConfirmar={handleExcluirPlantao}
          onCancelar={() => setItemParaExcluir(null)}
        />
      )}

      {/* ConfirmDialog: Excluir Ocorrência Individual */}
      {ocorrenciaParaExcluir && (
        <ConfirmDialog
          titulo="Remover Lançamento de Ocorrência"
          mensagem={`Deseja realmente remover o lançamento das ${ocorrenciaParaExcluir.horario} ("${ocorrenciaParaExcluir.descricao}")?`}
          confirmarLabel="Remover Registro"
          cancelarLabel="Cancelar"
          variante="perigo"
          onConfirmar={handleExcluirOcorrencia}
          onCancelar={() => setOcorrenciaParaExcluir(null)}
        />
      )}
      {tour.isOpen && (
        <TourSpotlight
          steps={PORTARIA_RELATORIO_TOUR_STEPS}
          stepIndex={tour.stepIndex}
          onNext={tour.next}
          onBack={tour.back}
          onClose={tour.close}
        />
      )}
      {tourOcorrencia.isOpen && (
        <TourSpotlight
          steps={PORTARIA_OCORRENCIA_NOVO_TOUR_STEPS}
          stepIndex={tourOcorrencia.stepIndex}
          onNext={tourOcorrencia.next}
          onBack={tourOcorrencia.back}
          onClose={tourOcorrencia.close}
        />
      )}
      {pdfPreview && (
        <PdfPreviewModal
          gerar={pdfPreview.gerar}
          tituloPadrao={pdfPreview.titulo}
          onClose={() => setPdfPreview(null)}
        />
      )}
    </div>
  );
}
