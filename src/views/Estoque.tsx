/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from 'react';
import {
  Boxes, FileSpreadsheet, AlertCircle, RefreshCw, Filter,
  Package, DollarSign, Layers, Warehouse, ChevronDown, SlidersHorizontal,
  Clock, PackageCheck, ArrowUpDown, MapPin, ChevronRight
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { localDb } from '../db/localDb';
import { Profile, EstoqueItem } from '../types';
import { classifyABC, ClasseAbc, CLASSE_ABC_COR, normalizeCode, descricaoDeposito, formatDeposito, isDepositoInativo, isProjetoItem, ordenarDepositos } from '../lib/almoxarifado';
import { calcularPmmMovimentado, variacaoPmm, type PmmMovimentadoItem } from '../lib/pmmMovimentado';
import { formatBRL, formatQtd, formatDateBR, formatDateTimeBR, formatInt } from '../lib/format';
import {
  TableShell, TableHeadRow, TableBody, SortableTh, Tr, Td, TableSkeleton, TableEmpty, TableFooter,
} from '../components/ui/DataTable';
import MultiSelectFilter from '../components/ui/MultiSelectFilter';
import PlanilhaSapUploadButton from '../components/almoxarifado/PlanilhaSapUploadButton';
import { canAccessPage } from '../lib/pages';
import { casarTokens, normalizarParaBusca } from '../lib/buscaKeywords';
import SearchKeywordsChips from '../components/ui/SearchKeywordsChips';
import FiltrosSheet, { BotaoFiltros, classeCampoFiltro } from '../components/ui/FiltrosSheet';
import EstoqueItemModal from '../components/almoxarifado/EstoqueItemModal';
import { indexarSetoresCompraDireta } from '../lib/estoqueOrigemCompraDireta';
import { separarPosicoes } from '../lib/gembaEndereco';
import { descreverPosicao } from '../lib/gembaLayout';

// Gemba 2D (planta + prateleira com X no lugar) — só baixa quando alguém abre o mapa.
const GembaLocalizacaoModal = lazy(() => import('../components/almoxarifado/gemba/GembaLocalizacaoModal'));

interface EstoqueProps {
  user: Profile;
  onNavigate?: (path: string) => void;
}

// Ordenações oferecidas no celular, onde não há cabeçalho de tabela para clicar.
// `posicao_estoque` em ordem crescente é o roteiro pelo galpão (rua → bloco → andar).
const ORDENS_CELULAR: { valor: string; rotulo: string }[] = [
  { valor: 'material:asc', rotulo: 'Código do material' },
  { valor: 'txt_breve_material:asc', rotulo: 'Descrição (A → Z)' },
  { valor: 'posicao_estoque:asc', rotulo: 'Endereço (roteiro no galpão)' },
  { valor: 'quantidade:desc', rotulo: 'Maior quantidade' },
  { valor: 'valor_total:desc', rotulo: 'Maior valor' },
  { valor: 'valor_total:asc', rotulo: 'Menor valor' },
];

type SortDir = 'asc' | 'desc';

// 'classe_abc' e 'pmm_movimentado' são colunas calculadas na tela: não
// existem em EstoqueItem, saem da curva ABC e da MB51.
type ColumnId = keyof EstoqueItem | 'classe_abc' | 'pmm_movimentado';

interface ColumnOption {
  id: ColumnId;
  label: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  numeric?: boolean;
}

// Ordem de exibição das colunas na tabela. `defaultVisible` controla o subconjunto
// essencial mostrado por padrão; as demais ficam disponíveis em "Personalizar Colunas".
const COLUMNS: (ColumnOption & { defaultVisible: boolean })[] = [
  { id: 'material', label: 'Material', sortable: true, defaultVisible: true },
  { id: 'txt_breve_material', label: 'Descrição', sortable: true, defaultVisible: true },
  { id: 'posicao_estoque', label: 'Pos. Depósito', sortable: true, defaultVisible: true },
  { id: 'classe_abc', label: 'ABC', sortable: true, defaultVisible: true },
  { id: 'deposito', label: 'Depósito', sortable: true, defaultVisible: true },
  { id: 'quantidade', label: 'Quantidade', align: 'right', sortable: true, numeric: true, defaultVisible: true },
  { id: 'umb', label: 'UMB', sortable: true, defaultVisible: true },
  { id: 'preco_medio', label: 'Preço Médio', align: 'right', sortable: true, numeric: true, defaultVisible: true },
  // PMM recalculado pelas entradas da MB51 (ver lib/pmmMovimentado.ts). Fica ao
  // lado do PMM do SAP de propósito: a diferença entre os dois é informação.
  { id: 'pmm_movimentado', label: 'PMM Mov.', align: 'right', sortable: true, numeric: true, defaultVisible: true },
  { id: 'valor_total', label: 'Valor Total', align: 'right', sortable: true, numeric: true, defaultVisible: true },
  { id: 'centro', label: 'Centro', sortable: true, defaultVisible: false },
  { id: 'tipo_material', label: 'Tipo Material', sortable: true, defaultVisible: false },
  { id: 'referencia_fabricante', label: 'Ref. Fabricante', sortable: true, defaultVisible: false },
  { id: 'grp_mercad', label: 'GrpMercad', sortable: true, defaultVisible: false },
  { id: 'class_item', label: 'Class. Item', sortable: true, defaultVisible: false },
  { id: 'grupo_mercadorias', label: 'Grupo Mercadorias', sortable: true, defaultVisible: false },
  { id: 'aplicacao', label: 'Aplicação', sortable: true, defaultVisible: false },
  { id: 'texto_pedido_compra', label: 'Texto Pedido Compra', sortable: true, defaultVisible: false },
  { id: 'empresa', label: 'Empresa', sortable: true, defaultVisible: false },
];

const STORAGE_COLS_KEY = 'sisten_estoque_visible_columns';
const PAGE_SIZE = 50;

// Formatação vem de lib/format.ts. Este arquivo mantinha cópias próprias de
// formatBRL/formatQtd/formatDateTimeBR que criavam um Intl novo por célula —
// caro numa tabela de milhares de linhas.
const formatPreco = formatBRL;

export default function Estoque({ user, onNavigate }: EstoqueProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<EstoqueItem[]>([]);

  // Filtros
  const [searchChips, setSearchChips] = useState<string[]>([]);
  // Depósito aceita seleção múltipla: vazio = todos.
  const [depositoFilter, setDepositoFilter] = useState<Set<string>>(new Set());
  // Item de projeto (código iniciado em 100000) x demais. Mesmo recorte de
  // Movimentações, Dashboards e Consumo Semanal: as duas naturezas têm
  // política de estoque diferente e misturá-las distorce a leitura.
  const [tipoItemFilter, setTipoItemFilter] = useState<'Todos' | 'projeto' | 'consumo'>('Todos');
  const [tipoFilter, setTipoFilter] = useState('Todos');
  const [classFilter, setClassFilter] = useState('Todos');
  const [abcFilter, setAbcFilter] = useState<'Todos' | ClasseAbc>('Todos');
  const [grupoFilter, setGrupoFilter] = useState('Todos');
  const [apenasComSaldo, setApenasComSaldo] = useState(false);
  // 'Todos' | 'todas' (qualquer setor) | id do setor que pediu em compra direta.
  const [compraDiretaFilter, setCompraDiretaFilter] = useState('Todos');

  // Ordenação
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Colunas visíveis (subconjunto essencial por padrão; mescla com preferências salvas).
  const [showColMenu, setShowColMenu] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>(() => {
    const defaults = COLUMNS.reduce((acc, col) => ({ ...acc, [col.id]: col.defaultVisible }), {} as Record<string, boolean>);
    const saved = localStorage.getItem(STORAGE_COLS_KEY);
    if (saved) {
      try { return { ...defaults, ...JSON.parse(saved) }; } catch {}
    }
    return defaults;
  });
  useEffect(() => {
    localStorage.setItem(STORAGE_COLS_KEY, JSON.stringify(visibleColumns));
  }, [visibleColumns]);

  // Linha aberta na ficha de informações (endereço, estoque mínimo, setor solicitante).
  const [itemAberto, setItemAberto] = useState<EstoqueItem | null>(null);
  // Mapa do galpão aberto para um item. `sobreFicha`: aberto de dentro da ficha,
  // então precisa ficar acima dela.
  const [mapa, setMapa] = useState<{ item: EstoqueItem; posicoes: string[]; sobreFicha: boolean } | null>(null);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const podeGemba = canAccessPage(user, 'almox_gemba');

  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  // PMM recalculado pelas entradas da MB51, por material normalizado.
  const [pmmMov, setPmmMov] = useState<Map<string, PmmMovimentadoItem>>(new Map());

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await localDb.fetchEstoque(force);
      setRows(data);
      // A MB51 vem depois e sem travar a tela: ela só alimenta a coluna de PMM
      // movimentado, e a posição de estoque é o que o usuário veio ver.
      localDb.fetchMb51(force)
        .then(movs => setPmmMov(calcularPmmMovimentado(movs)))
        .catch(() => setPmmMov(new Map()));
    } catch (e: any) {
      console.error('Erro ao carregar a posição de estoque:', e);
      setError('Falha ao carregar o estoque. Tente atualizar novamente.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(false); }, [load]);

  // Deep link vindo dos dashboards do almoxarifado: pré-aplica o recorte que o
  // usuário clicou no gráfico.
  useEffect(() => {
    const hash = window.location.hash;
    const qIndex = hash.indexOf('?');
    if (qIndex === -1) return;
    const params = new URLSearchParams(hash.slice(qIndex + 1));

    const deposito = params.get('deposito');
    if (deposito) setDepositoFilter(new Set(deposito.split(',').map(d => d.trim()).filter(Boolean)));

    const tipo = params.get('tipo');
    if (tipo) setTipoFilter(tipo);

    const classe = params.get('classe');
    if (classe) setClassFilter(classe);

    const grupo = params.get('grupo');
    if (grupo) setGrupoFilter(grupo);

    const abc = params.get('abc');
    if (abc === 'A' || abc === 'B' || abc === 'C') setAbcFilter(abc);

    // Material entra na busca já aplicada com chip
    const material = params.get('material');
    if (material) {
      setSearchChips([material]);
    }
  }, []);

  // Data/hora da última importação SAP (planilha ZL0024).
  const lastUpdated = useMemo(() => {
    const sapDate = localDb.getDatasetUpdatedAt('estoque');
    if (sapDate) return sapDate;
    let max = '';
    rows.forEach(r => { if (r.imported_at && r.imported_at > max) max = r.imported_at; });
    return max || null;
  }, [rows]);

  // Classificação sobre a posição inteira, não sobre `filteredRows`: a classe de
  // um material não pode mudar conforme o filtro da tela.
  const mapaAbc = useMemo(() => classifyABC(rows), [rows]);

  // Opções de filtro derivadas dos dados.
  const depositoOptions = useMemo(() => {
    const s = new Set<string>();
    rows.forEach(r => { if (r.deposito) s.add(r.deposito); });
    // Depósitos de Exclusão vão para o fim da lista (ver ordenarDepositos).
    return ordenarDepositos(s);
  }, [rows]);

  const tipoOptions = useMemo(() => {
    const s = new Set<string>();
    rows.forEach(r => { if (r.tipo_material) s.add(r.tipo_material); });
    return Array.from(s).sort();
  }, [rows]);

  const classOptions = useMemo(() => {
    const s = new Set<string>();
    rows.forEach(r => { if (r.class_item) s.add(r.class_item); });
    return Array.from(s).sort();
  }, [rows]);

  const grupoOptions = useMemo(() => {
    const s = new Set<string>();
    rows.forEach(r => { if (r.grupo_mercadorias) s.add(r.grupo_mercadorias); });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [rows]);

  // Material → setores que o pediram em compra direta (solicitações em cache).
  // Depende de `rows` para recalcular depois de um "Atualizar", que também
  // ressincroniza as solicitações.
  const compraDiretaPorMaterial = useMemo(
    () => indexarSetoresCompraDireta(localDb.getRequests(), localDb.getAllRequestItems()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows],
  );

  const setoresCompraDiretaOptions = useMemo(() => {
    const ids = new Set<string>();
    compraDiretaPorMaterial.forEach(s => s.forEach(id => ids.add(id)));
    const nomes = new Map(localDb.getSectors().map(s => [s.id, s.name]));
    return [...ids]
      .map(id => ({ id, nome: nomes.get(id) ?? 'Setor não identificado' }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [compraDiretaPorMaterial]);

  // Filtragem por busca por palavras-chave, depósito, tipo, classificação, ABC, grupo e saldo.
  const filteredRows = useMemo(() => {
    const tokens = searchChips.map(normalizarParaBusca).filter(Boolean);
    return rows.filter(r => {
      if (depositoFilter.size > 0 && !depositoFilter.has(r.deposito)) return false;
      if (tipoItemFilter !== 'Todos') {
        const eProjeto = isProjetoItem(r.material);
        if (tipoItemFilter === 'projeto' && !eProjeto) return false;
        if (tipoItemFilter === 'consumo' && eProjeto) return false;
      }
      if (tipoFilter !== 'Todos' && r.tipo_material !== tipoFilter) return false;
      if (classFilter !== 'Todos' && r.class_item !== classFilter) return false;
      if (abcFilter !== 'Todos' && mapaAbc.get(normalizeCode(r.material)) !== abcFilter) return false;
      if (grupoFilter !== 'Todos' && r.grupo_mercadorias !== grupoFilter) return false;
      if (apenasComSaldo && !((r.quantidade ?? 0) > 0)) return false;
      if (compraDiretaFilter !== 'Todos') {
        const setoresDoMaterial = compraDiretaPorMaterial.get(normalizeCode(r.material));
        if (!setoresDoMaterial) return false;
        if (compraDiretaFilter !== 'todas' && !setoresDoMaterial.has(compraDiretaFilter)) return false;
      }
      if (tokens.length > 0) {
        const hit = casarTokens([
          r.material,
          r.txt_breve_material,
          r.referencia_fabricante,
          r.aplicacao,
          r.texto_pedido_compra,
          r.grupo_mercadorias,
          r.deposito,
          r.posicao_estoque,
        ], tokens);
        if (!hit) return false;
      }
      return true;
    });
  }, [rows, searchChips, depositoFilter, tipoItemFilter, tipoFilter, classFilter, abcFilter, grupoFilter, apenasComSaldo, compraDiretaFilter, compraDiretaPorMaterial, mapaAbc]);

  // Material → todos os endereços dele na ZL0024 (uma linha por depósito, e a
  // célula pode trazer mais de um endereço separado por vírgula).
  const posicoesPorMaterial = useMemo(() => {
    const m = new Map<string, string[]>();
    rows.forEach(r => {
      const pos = separarPosicoes(r.posicao_estoque);
      if (pos.length === 0) return;
      const chave = normalizeCode(r.material);
      const lista = m.get(chave) ?? [];
      pos.forEach(p => { if (!lista.includes(p)) lista.push(p); });
      m.set(chave, lista);
    });
    return m;
  }, [rows]);

  // Endereços da linha primeiro (é a que o usuário tocou), depois os outros do material.
  const posicoesDaLinha = useCallback((r: EstoqueItem): string[] => {
    const daLinha = separarPosicoes(r.posicao_estoque);
    const outras = (posicoesPorMaterial.get(normalizeCode(r.material)) ?? []).filter(p => !daLinha.includes(p));
    return [...daLinha, ...outras];
  }, [posicoesPorMaterial]);

  const abrirMapa = (r: EstoqueItem, sobreFicha = false) =>
    setMapa({ item: r, posicoes: posicoesDaLinha(r), sobreFicha });

  const filtrosLigados =
    (depositoFilter.size > 0 ? 1 : 0)
    + (tipoItemFilter !== 'Todos' ? 1 : 0)
    + (tipoFilter !== 'Todos' ? 1 : 0)
    + (classFilter !== 'Todos' ? 1 : 0)
    + (abcFilter !== 'Todos' ? 1 : 0)
    + (grupoFilter !== 'Todos' ? 1 : 0)
    + (compraDiretaFilter !== 'Todos' ? 1 : 0)
    + (apenasComSaldo ? 1 : 0);

  const limparFiltros = () => {
    setDepositoFilter(new Set());
    setTipoItemFilter('Todos');
    setTipoFilter('Todos');
    setClassFilter('Todos');
    setAbcFilter('Todos');
    setGrupoFilter('Todos');
    setCompraDiretaFilter('Todos');
    setApenasComSaldo(false);
  };

  const pmmMovDe = useCallback(
    (material?: string | null) => pmmMov.get(normalizeCode(material)) ?? null,
    [pmmMov],
  );

  // Ordenação: por coluna quando ativa; caso contrário material asc.
  const sortedRows = useMemo(() => {
    const arr = [...filteredRows];
    const colDef = COLUMNS.find(c => c.id === sortColumn);
    if (sortColumn && colDef) {
      const dir = sortDir === 'asc' ? 1 : -1;
      arr.sort((a, b) => {
        if (sortColumn === 'pmm_movimentado') {
          const va = pmmMovDe(a.material)?.pmm ?? -Infinity;
          const vb = pmmMovDe(b.material)?.pmm ?? -Infinity;
          return (va - vb) * dir;
        }
        if (colDef.numeric) {
          const va = (a[sortColumn as keyof EstoqueItem] as number) ?? -Infinity;
          const vb = (b[sortColumn as keyof EstoqueItem] as number) ?? -Infinity;
          return (va - vb) * dir;
        }
        if (sortColumn === 'classe_abc') {
          const va = mapaAbc.get(normalizeCode(a.material)) || 'C';
          const vb = mapaAbc.get(normalizeCode(b.material)) || 'C';
          return va.localeCompare(vb) * dir;
        }
        if (sortColumn === 'posicao_estoque') {
          // Sem endereço vai para o fim nos dois sentidos: no roteiro pelo
          // galpão ele não tem lugar.
          const va = a.posicao_estoque ?? '';
          const vb = b.posicao_estoque ?? '';
          if (!va || !vb) return va ? -1 : vb ? 1 : 0;
          return va.localeCompare(vb, 'pt-BR', { numeric: true }) * dir;
        }
        if (sortColumn === 'material') {
          return normalizeCode(a.material).localeCompare(normalizeCode(b.material), 'pt-BR', { numeric: true }) * dir;
        }
        const va = String(a[sortColumn as keyof EstoqueItem] ?? '').toLowerCase();
        const vb = String(b[sortColumn as keyof EstoqueItem] ?? '').toLowerCase();
        return va.localeCompare(vb, 'pt-BR', { numeric: true }) * dir;
      });
    } else {
      arr.sort((a, b) => normalizeCode(a.material).localeCompare(normalizeCode(b.material), 'pt-BR', { numeric: true }));
    }
    return arr;
  }, [filteredRows, sortColumn, sortDir, mapaAbc, pmmMovDe]);

  const visibleRows = useMemo(() => sortedRows.slice(0, visibleCount), [sortedRows, visibleCount]);

  // Reinicia a paginação quando filtros/ordenação mudam.
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [searchChips, depositoFilter, tipoItemFilter, tipoFilter, classFilter, abcFilter, grupoFilter, apenasComSaldo, compraDiretaFilter, sortColumn, sortDir]);

  const toggleSort = (col: string) => {
    if (sortColumn === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortColumn(col); setSortDir('asc'); }
  };

  // Ordem atual no formato do seletor do celular ("coluna:sentido").
  const ordemCelular = sortColumn ? `${sortColumn}:${sortDir}` : 'material:asc';
  const ordemCelularConhecida = ORDENS_CELULAR.some(o => o.valor === ordemCelular);
  const escolherOrdemCelular = (valor: string) => {
    const [col, dir] = valor.split(':');
    if (col === 'material' && dir === 'asc') { setSortColumn(null); setSortDir('asc'); return; }
    setSortColumn(col);
    setSortDir(dir as SortDir);
  };

  // KPIs.
  const kpis = useMemo(() => {
    const materiais = new Set<string>();
    let qtd = 0;
    let valor = 0;
    filteredRows.forEach(r => {
      if (r.material) materiais.add(normalizeCode(r.material));
      qtd += r.quantidade || 0;
      valor += r.valor_total || 0;
    });
    return {
      itens: filteredRows.length,
      materiais: materiais.size,
      quantidade: qtd,
      valor,
    };
  }, [filteredRows]);

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return;
    const data = filteredRows.map(r => ({
      'Classe ABC': mapaAbc.get(normalizeCode(r.material)) || 'C',
      'Centro': r.centro ?? '',
      'Depósito': r.deposito ?? '',
      'Descrição do Depósito': descricaoDeposito(r.deposito),
      'Situação do Depósito': r.deposito ? (isDepositoInativo(r.deposito) ? 'Inativo' : 'Ativo') : '',
      'Tipo de Material': r.tipo_material ?? '',
      'Material': r.material ?? '',
      'Referência Fabricante': r.referencia_fabricante ?? '',
      'Descrição': r.txt_breve_material ?? '',
      'Quantidade': r.quantidade ?? '',
      'UMB': r.umb ?? '',
      'Preço Médio': r.preco_medio ?? '',
      'PMM Movimentado': pmmMovDe(r.material)?.pmm ?? '',
      'Entradas na MB51': pmmMovDe(r.material)?.entradas ?? '',
      'Variação PMM Mov. vs SAP (%)': (() => {
        const v = variacaoPmm(r.preco_medio, pmmMovDe(r.material)?.pmm);
        return v === null ? '' : Number((v * 100).toFixed(1));
      })(),
      'Valor Total': r.valor_total ?? '',
      'GrpMercad': r.grp_mercad ?? '',
      'Class. Item': r.class_item ?? '',
      'Grupo de Mercadorias': r.grupo_mercadorias ?? '',
      'Aplicação': r.aplicacao ?? '',
      'Texto Pedido Compra': r.texto_pedido_compra ?? '',
      'Empresa': r.empresa ?? '',
      'Posição Estoque (Depósito)': r.posicao_estoque ?? '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Estoque');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    XLSX.writeFile(wb, `estoque_${timestamp}.xlsx`);
  };

  const renderCell = (r: EstoqueItem, colId: ColumnId) => {
    switch (colId) {
      case 'material':
        // Botão real: é o caminho de teclado/leitor de tela; o clique na linha é só conveniência de mouse.
        return (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setItemAberto(r); }}
            className="font-mono font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap hover:underline cursor-pointer"
            title="Ver informações do item"
          >
            {r.material || '—'}
          </button>
        );
      case 'classe_abc': {
        const classe = mapaAbc.get(normalizeCode(r.material)) || 'C';
        return (
          // Contornado, não preenchido: a rampa ABC tem passos claros (C no
          // tema claro, A no escuro) que não sustentam texto branco em cima.
          <span
            className="inline-block rounded border px-1.5 py-0.5 text-[10px] font-black"
            style={{ borderColor: CLASSE_ABC_COR[classe], color: 'var(--ink-primary)' }}
            title={`Classe ${classe} da curva ABC`}
          >
            {classe}
          </span>
        );
      }
      case 'deposito': {
        // Código e descrição em linhas separadas: a coluna é estreita e o
        // código é o que o usuário procura ao varrer a tabela.
        const desc = descricaoDeposito(r.deposito);
        if (!r.deposito) return '—';
        return (
          <div className="min-w-0" title={formatDeposito(r.deposito)}>
            <span className="font-mono font-bold whitespace-nowrap" style={{ color: 'var(--ink-primary)' }}>{r.deposito}</span>
            {isDepositoInativo(r.deposito) && (
              <span
                className="ml-1 rounded px-1 py-px text-[10px] font-bold uppercase tracking-wide align-middle"
                style={{ background: 'rgba(100,116,139,0.16)', color: 'var(--ink-muted)' }}
              >
                inativo
              </span>
            )}
            {desc && <p className="text-[10px] leading-tight truncate" style={{ color: 'var(--ink-muted)' }}>{desc}</p>}
          </div>
        );
      }
      case 'quantidade':
        return formatQtd(r.quantidade);
      case 'preco_medio':
        return formatPreco(r.preco_medio);
      case 'pmm_movimentado': {
        const p = pmmMovDe(r.material);
        if (!p) {
          return (
            <span
              title="Sem entrada registrada na MB51 desde a reabertura: só existe o PMM contábil do SAP."
              style={{ color: 'var(--ink-muted)' }}
            >
              —
            </span>
          );
        }
        const variacao = variacaoPmm(r.preco_medio, p.pmm);
        const destoa = variacao !== null && Math.abs(variacao) >= 0.2;
        return (
          <span
            className="whitespace-nowrap"
            title={`${p.entradas} entrada(s), ${formatQtd(p.quantidade)} un, ${formatPreco(p.valor)}`
              + (p.ultimaEntrada ? ` · última em ${formatDateBR(p.ultimaEntrada)}` : '')
              + (variacao !== null ? ` · ${variacao > 0 ? '+' : ''}${(variacao * 100).toFixed(1)}% vs PMM do SAP` : '')}
            style={destoa ? { color: 'var(--status-warning)', fontWeight: 700 } : undefined}
          >
            {formatPreco(p.pmm)}
          </span>
        );
      }
      case 'valor_total':
        return <span className="font-bold text-emerald-600 dark:text-emerald-450 whitespace-nowrap">{formatPreco(r.valor_total)}</span>;
      case 'posicao_estoque':
        return r.posicao_estoque ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); abrirMapa(r); }}
            className="inline-flex items-center gap-1 font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 whitespace-nowrap hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            aria-label={`Ver a posição ${r.posicao_estoque} no mapa do almoxarifado`}
            title={descreverPosicao(r.posicao_estoque) ?? 'Ver no mapa do almoxarifado'}
          >
            <MapPin className="h-3 w-3 shrink-0" style={{ color: 'var(--status-critical)' }} aria-hidden="true" />
            {r.posicao_estoque}
          </button>
        ) : '—';
      default:
        return (r[colId as keyof EstoqueItem] as string) || '—';
    }
  };

  // Mesmos controles na trilha do desktop e no painel do celular (largura toda).
  const controlesFiltro = (painel: boolean) => {
    const caixa = (larguraDesktop: string) => (painel ? 'relative w-full' : `relative shrink-0 ${larguraDesktop}`);
    const select = painel
      ? classeCampoFiltro
      : 'w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-300 focus:border-emerald-500 focus:outline-none cursor-pointer appearance-none truncate';
    const icone = painel ? null : <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 pointer-events-none" />;
    return (
      <>
        <MultiSelectFilter
          label="Depósito"
          icon={Warehouse}
          options={depositoOptions}
          selected={depositoFilter}
          onChange={setDepositoFilter}
          renderOption={formatDeposito}
          searchable
          className={painel ? 'w-full' : 'shrink-0 lg:min-w-[140px]'}
          panelClassName="w-80 sm:w-96"
        />
        <div className={caixa('lg:min-w-[140px]')}>
          {icone}
          <select
            value={tipoItemFilter}
            onChange={(e) => setTipoItemFilter(e.target.value as 'Todos' | 'projeto' | 'consumo')}
            className={select}
            aria-label="Natureza do item"
          >
            <option value="Todos">Item: Todos</option>
            <option value="projeto">Projeto (100000…)</option>
            <option value="consumo">Outros</option>
          </select>
        </div>
        <div className={caixa('lg:min-w-[140px]')}>
          {icone}
          <select value={tipoFilter} onChange={(e) => setTipoFilter(e.target.value)} className={select} aria-label="Tipo de material">
            <option value="Todos">Tipo: Todos</option>
            {tipoOptions.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className={caixa('lg:min-w-[140px]')}>
          {icone}
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className={select} aria-label="Classificação do item">
            <option value="Todos">Class. Item: Todos</option>
            {classOptions.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className={caixa('lg:min-w-[140px]')}>
          {icone}
          <select
            value={abcFilter}
            onChange={(e) => setAbcFilter(e.target.value as 'Todos' | ClasseAbc)}
            className={select}
            aria-label="Curva ABC"
          >
            <option value="Todos">Curva ABC: Todas</option>
            <option value="A">Classe A</option>
            <option value="B">Classe B</option>
            <option value="C">Classe C</option>
          </select>
        </div>
        <div className={caixa('lg:min-w-[160px]')}>
          {icone}
          <select value={grupoFilter} onChange={(e) => setGrupoFilter(e.target.value)} className={select} aria-label="Grupo de mercadorias">
            <option value="Todos">Grupo: Todos</option>
            {grupoOptions.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className={caixa('lg:min-w-[180px]')}>
          {icone}
          <select
            value={compraDiretaFilter}
            onChange={(e) => setCompraDiretaFilter(e.target.value)}
            className={select}
            aria-label="Compra direta"
            title="Materiais pedidos em solicitação de compra direta"
          >
            <option value="Todos">Compra direta: Todos</option>
            <option value="todas">Só compra direta (qualquer setor)</option>
            {setoresCompraDiretaOptions.map(s => <option key={s.id} value={s.id}>Setor: {s.nome}</option>)}
          </select>
        </div>
        <label
          className={painel
            ? 'h-11 flex items-center gap-3 px-3 rounded-xl border text-sm font-semibold cursor-pointer select-none'
            : 'h-9 shrink-0 flex items-center gap-2 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap'}
          style={painel ? { borderColor: 'var(--hairline)', color: 'var(--ink-primary)' } : undefined}
        >
          <input
            type="checkbox"
            checked={apenasComSaldo}
            onChange={(e) => setApenasComSaldo(e.target.checked)}
            className={`rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 ${painel ? 'h-5 w-5' : 'h-3.5 w-3.5'}`}
          />
          Apenas com saldo
        </label>
      </>
    );
  };

  return (
    <div className="space-y-4 lg:space-y-6 select-text max-w-[1600px] mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 lg:gap-4 border-b border-slate-100 dark:border-slate-800 pb-4 lg:pb-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl lg:text-2xl font-extrabold text-slate-850 dark:text-slate-50 flex items-center gap-2.5">
            <Boxes className="h-6 w-6 lg:h-7 lg:w-7 text-emerald-600 dark:text-emerald-500" />
            Estoque
          </h2>
          {/* No celular a explicação empurrava a lista para baixo da dobra. */}
          <p className="hidden sm:block text-sm text-slate-555 dark:text-slate-400 mt-1">
            Posição atual de estoque por material e depósito, importada da transação ZL0024. Use os filtros, a busca e as colunas personalizáveis para encontrar itens rapidamente.
          </p>
          {lastUpdated && (
            <p className="text-[11px] text-slate-500 dark:text-slate-500 mt-1.5 flex items-center gap-1 font-medium">
              <Clock className="h-3 w-3" /> {localDb.getDatasetUpdateBadge('estoque')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => load(true)}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-2 border border-slate-200 dark:border-slate-850 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition-all disabled:opacity-50 h-9"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
          </button>
          {canAccessPage(user, 'almox_importar_planilhas') && (
            <PlanilhaSapUploadButton
              sigla="ZL0024"
              descricao="Posição de Estoque — substitui integralmente a carga anterior"
              importar={(rawRows, filename, onProgress) => localDb.importZL0024Raw(rawRows, filename, onProgress)}
              onImportado={() => load(true)}
              className="flex items-center gap-2 px-3 py-2 border border-slate-200 dark:border-slate-850 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition-all disabled:opacity-50 h-9 cursor-pointer"
            />
          )}
          {filteredRows.length > 0 && (
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm h-9 cursor-pointer active:scale-95"
            >
              <FileSpreadsheet className="h-4 w-4" /> Exportar
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      {!loading && !error && rows.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lg:gap-3.5">
          <div className="min-w-0 rounded-xl border border-slate-200/80 dark:border-slate-850 bg-white dark:bg-slate-900 p-3.5 lg:p-4 shadow-xs relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1.5 h-full bg-blue-500 dark:bg-blue-600" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-500 flex items-center gap-1 truncate"><Layers className="h-3 w-3 shrink-0" /> <span className="truncate">Itens em Estoque</span></span>
            <p className="tabular text-xl lg:text-3xl font-black text-slate-800 dark:text-slate-100 mt-1 leading-tight truncate" title={kpis.itens.toLocaleString('pt-BR')}>{kpis.itens.toLocaleString('pt-BR')}</p>
          </div>
          <div className="min-w-0 rounded-xl border border-slate-200/80 dark:border-slate-850 bg-white dark:bg-slate-900 p-3.5 lg:p-4 shadow-xs relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-400 dark:bg-slate-700" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-500 flex items-center gap-1 truncate"><Package className="h-3 w-3 shrink-0" /> <span className="truncate">Materiais</span></span>
            <p className="tabular text-xl lg:text-3xl font-black text-slate-800 dark:text-slate-100 mt-1 leading-tight truncate" title={kpis.materiais.toLocaleString('pt-BR')}>{kpis.materiais.toLocaleString('pt-BR')}</p>
          </div>
          <div className="min-w-0 rounded-xl border border-slate-200/80 dark:border-slate-850 bg-white dark:bg-slate-900 p-3.5 lg:p-4 shadow-xs relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1.5 h-full bg-violet-500 dark:bg-violet-600" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-500 flex items-center gap-1 truncate"><PackageCheck className="h-3 w-3 shrink-0" /> <span className="truncate">Quantidade Total</span></span>
            <p className="tabular text-base sm:text-lg lg:text-xl font-black text-slate-800 dark:text-slate-100 mt-1.5 lg:mt-2 leading-tight truncate" title={formatQtd(kpis.quantidade)}>{formatQtd(kpis.quantidade)}</p>
          </div>
          <div className="min-w-0 rounded-xl border border-slate-200/80 dark:border-slate-850 bg-white dark:bg-slate-900 p-3.5 lg:p-4 shadow-xs relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1.5 h-full bg-emerald-500 dark:bg-emerald-600" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-500 flex items-center gap-1 truncate"><DollarSign className="h-3 w-3 shrink-0" /> <span className="truncate">Valor Total</span></span>
            <p className="tabular text-base sm:text-lg lg:text-xl font-black text-emerald-600 dark:text-emerald-500 mt-1.5 lg:mt-2 leading-tight truncate" title={formatPreco(kpis.valor)}>{formatPreco(kpis.valor)}</p>
          </div>
        </div>
      )}

      {/* Filtros. No celular: busca + botão "Filtros" presos no topo enquanto
          a lista rola, e os filtros num painel (a trilha horizontal escondia
          70% dos controles fora da tela). */}
      <div
        className="rounded-xl border p-2.5 lg:p-4 shadow-xs space-y-3.5 sticky top-2 z-10 backdrop-blur-sm lg:static lg:backdrop-blur-none"
        style={{ borderColor: 'var(--hairline)', background: 'color-mix(in srgb, var(--surface-card) 94%, transparent)' }}
      >
        <div className="flex items-start gap-2">
          <SearchKeywordsChips
            chips={searchChips}
            onChangeChips={setSearchChips}
            accent="emerald"
            className="min-w-0 flex-1"
            ocultarBotaoNoCelular
            placeholder="Material, descrição, endereço, aplicação… (Enter)"
          />
          <BotaoFiltros ativos={filtrosLigados} onClick={() => setFiltrosAbertos(true)} className="lg:hidden" />
        </div>

        <div className="hidden lg:block pt-3.5 border-t border-slate-100 dark:border-slate-800">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-500 mb-2">
            <Filter className="h-3 w-3" /> Filtros
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {controlesFiltro(false)}
          </div>
        </div>
      </div>

      {filtrosAbertos && (
        <FiltrosSheet
          onClose={() => setFiltrosAbertos(false)}
          ativos={filtrosLigados}
          onLimpar={limparFiltros}
          rotuloAplicar={`Ver ${filteredRows.length.toLocaleString('pt-BR')} ite${filteredRows.length === 1 ? 'm' : 'ns'}`}
        >
          <div className="grid gap-3">{controlesFiltro(true)}</div>
        </FiltrosSheet>
      )}


      {/* Loading / erro / vazio */}
      {/* Esqueleto com o número real de colunas visíveis: o spinner centralizado
          que existia aqui trocava de tamanho ao virar tabela e a página saltava. */}
      {loading && (
        <TableSkeleton columns={COLUMNS.filter(c => visibleColumns[c.id]).length || 8} />
      )}

      {!loading && error && (
        <div
          className="flex items-center gap-3.5 p-5 border rounded-xl"
          style={{
            borderColor: 'var(--status-critical)',
            background: 'color-mix(in srgb, var(--status-critical) 8%, transparent)',
            color: 'var(--ink-primary)',
          }}
        >
          <AlertCircle className="h-6 w-6 shrink-0" style={{ color: 'var(--status-critical)' }} />
          <span className="text-sm font-medium">{error}</span>
        </div>
      )}

      {!loading && !error && rows.length === 0 && (
        <TableEmpty
          icon={Boxes}
          title="Nenhum item de estoque encontrado"
          hint={'Importe a posição de estoque (transação ZL0024) na aba "Importar SAP" do painel administrativo.'}
        />
      )}

      {/* Conteúdo */}
      {!loading && !error && rows.length > 0 && (
        <div className="space-y-4">
          {/* A contagem "exibindo X de Y" ficava aqui e no rodapé; agora só no
              rodapé, junto do controle que muda esse número. */}
          <div className="flex items-center justify-between lg:justify-end gap-2 text-xs px-1 font-bold" style={{ color: 'var(--ink-muted)' }}>
            {/* Celular: contagem + ordenação (no desktop é o cabeçalho da tabela). */}
            <span className="lg:hidden tabular whitespace-nowrap">
              {sortedRows.length.toLocaleString('pt-BR')} ite{sortedRows.length === 1 ? 'm' : 'ns'}
            </span>
            <label className="lg:hidden relative min-w-0 flex-1 max-w-[230px]">
              <span className="sr-only">Ordenar por</span>
              <ArrowUpDown className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 pointer-events-none" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
              <select
                value={ordemCelularConhecida ? ordemCelular : '__tabela'}
                onChange={(e) => escolherOrdemCelular(e.target.value)}
                className="w-full h-10 pl-8 pr-3 rounded-xl border text-xs font-bold truncate cursor-pointer"
                style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)', color: 'var(--ink-secondary)' }}
              >
                {!ordemCelularConhecida && <option value="__tabela" disabled>Ordem da tabela</option>}
                {ORDENS_CELULAR.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
              </select>
            </label>

            {/* Personalizar colunas (apenas desktop) */}
            <div className="relative hidden lg:block">
              {showColMenu && (
                <div className="fixed inset-0 z-20" onClick={() => setShowColMenu(false)} />
              )}
              <button
                onClick={() => setShowColMenu(!showColMenu)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-705 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm transition-all z-30 relative cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                <span>Personalizar Colunas</span>
                <ChevronDown className="h-3 w-3 text-slate-500" />
              </button>
              {showColMenu && (
                <div className="absolute right-0 mt-1.5 w-60 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 z-30 p-3 text-left">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Colunas Ativas</span>
                    <button
                      onClick={() => setVisibleColumns(COLUMNS.reduce((acc, col) => ({ ...acc, [col.id]: true }), {}))}
                      className="text-[10px] text-blue-650 hover:underline font-semibold cursor-pointer"
                    >
                      Mostrar Todas
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                    {COLUMNS.map((col) => (
                      <label
                        key={col.id}
                        className="flex items-center space-x-2 px-1.5 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs text-slate-600 dark:text-slate-400 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={!!visibleColumns[col.id]}
                          onChange={(e) => setVisibleColumns(prev => ({ ...prev, [col.id]: e.target.checked }))}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                        />
                        <span className="font-medium">{col.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {sortedRows.length === 0 && (
            <div className="flex items-center gap-3 p-6 border border-amber-200 dark:border-amber-900/50 rounded-xl bg-amber-50/50 dark:bg-amber-955/15 text-amber-800 dark:text-amber-300 text-sm font-semibold">
              <AlertCircle className="h-5 w-5 text-amber-500 shrink-0" />
              Nenhum registro coincide com os critérios e filtros aplicados atualmente.
            </div>
          )}

          {sortedRows.length > 0 && (
            <>
              {/* Mobile: cards (evita scroll horizontal na tabela densa) */}
              <div
                className="lg:hidden rounded-xl border overflow-hidden divide-y"
                style={{ borderColor: 'var(--hairline)', background: 'var(--surface-card)' }}
              >
                {visibleRows.map((r, idx) => {
                  const classe = mapaAbc.get(normalizeCode(r.material)) || 'C';
                  const posicoes = separarPosicoes(r.posicao_estoque);
                  const ondeFica = posicoes.length > 0 ? descreverPosicao(posicoes[0]) : null;
                  const semSaldo = !((r.quantidade ?? 0) > 0);
                  return (
                    // Dois alvos irmãos (não um dentro do outro): o cartão abre a
                    // ficha; a faixa de baixo abre o mapa do galpão.
                    <div key={`m-${r.id}-${idx}`} style={{ borderColor: 'var(--hairline)' }}>
                      <button
                        type="button"
                        onClick={() => setItemAberto(r)}
                        className="block w-full text-left px-4 pt-3.5 pb-2.5 space-y-2 cursor-pointer active:bg-slate-50 dark:active:bg-slate-800/60 transition-colors"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="shrink-0 inline-flex items-center justify-center rounded border w-4 h-4 text-[10px] font-black leading-none"
                            style={{ borderColor: CLASSE_ABC_COR[classe], color: 'var(--ink-primary)' }}
                            title={`Classe ${classe} da curva ABC`}
                          >
                            {classe}
                          </span>
                          <span className="font-mono text-xs font-bold truncate" style={{ color: 'var(--ink-muted)' }}>{r.material || '—'}</span>
                          {r.deposito && (
                            <span
                              className="ml-auto shrink-0 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded"
                              style={{ background: 'var(--surface-raised)', color: 'var(--ink-secondary)' }}
                              title={formatDeposito(r.deposito)}
                            >
                              Dep {r.deposito}
                            </span>
                          )}
                        </span>
                        <span className="block text-sm font-semibold leading-snug line-clamp-2" style={{ color: 'var(--ink-primary)' }}>
                          {r.txt_breve_material || '—'}
                        </span>
                        {/* Saldo em destaque: é o que quem está no pátio veio ver. */}
                        <span className="flex items-end justify-between gap-3">
                          <span className="min-w-0">
                            <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Saldo</span>
                            <span className="tabular text-lg font-black leading-tight" style={{ color: semSaldo ? 'var(--ink-muted)' : 'var(--ink-primary)' }}>
                              {formatQtd(r.quantidade)}
                            </span>
                            <span className="ml-1 text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>{r.umb || ''}</span>
                          </span>
                          <span className="shrink-0 text-right">
                            {r.valor_total !== undefined && (
                              <span className="block tabular text-sm font-bold whitespace-nowrap" style={{ color: 'var(--ink-primary)' }}>
                                {formatPreco(r.valor_total)}
                              </span>
                            )}
                            {r.preco_medio !== undefined && (
                              <span className="block tabular text-[11px] whitespace-nowrap" style={{ color: 'var(--ink-muted)' }}>
                                PMM {formatPreco(r.preco_medio)}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                      <div className="px-3 pb-3">
                        {posicoes.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => abrirMapa(r)}
                            className="flex w-full min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-left cursor-pointer active:bg-slate-50 dark:active:bg-slate-800/60 transition-colors"
                            style={{ borderColor: 'var(--hairline)', background: 'var(--surface-raised)' }}
                            aria-label={`Ver localização de ${r.material ?? 'item'} no mapa do almoxarifado: ${posicoes.join(', ')}`}
                          >
                            <MapPin className="h-4 w-4 shrink-0" style={{ color: 'var(--status-critical)' }} aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="block font-mono text-xs font-bold truncate" style={{ color: 'var(--ink-primary)' }}>
                                {posicoes[0]}
                                {posicoes.length > 1 && <span className="font-sans font-semibold" style={{ color: 'var(--ink-muted)' }}> +{posicoes.length - 1}</span>}
                              </span>
                              {ondeFica && (
                                <span className="block text-[11px] truncate" style={{ color: 'var(--ink-muted)' }}>{ondeFica}</span>
                              )}
                            </span>
                            <span className="shrink-0 inline-flex items-center gap-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                              Ver localização <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          </button>
                        ) : (
                          <p className="flex items-center gap-1.5 px-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Sem endereço na ZL0024{descricaoDeposito(r.deposito) ? ` · ${descricaoDeposito(r.deposito)}` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop: tabela com cabeçalho fixo — a lista chega a milhares
                  de linhas e o cabeçalho rolava para fora da tela. */}
              <div className="hidden lg:block">
                <TableShell>
                  <table className="w-full text-xs">
                    <TableHeadRow>
                      {COLUMNS.map(col => (
                        visibleColumns[col.id] ? (
                          <SortableTh
                            key={col.id}
                            col={col.id}
                            label={col.label}
                            align={col.align}
                            sortColumn={sortColumn}
                            sortDir={sortDir}
                            onSort={toggleSort}
                          />
                        ) : null
                      ))}
                    </TableHeadRow>
                    <TableBody>
                      {visibleRows.map((r, idx) => {
                        const longa = (id: ColumnId) =>
                          id === 'txt_breve_material' || id === 'texto_pedido_compra' || id === 'aplicacao';
                        return (
                          <Tr key={`${r.id}-${idx}`} onClick={() => setItemAberto(r)}>
                            {COLUMNS.map(col => (
                              visibleColumns[col.id] ? (
                                <Td
                                  key={col.id}
                                  align={col.align}
                                  numeric={col.numeric}
                                  truncate={longa(col.id)}
                                  title={longa(col.id) ? String(r[col.id as keyof EstoqueItem] ?? '') : undefined}
                                >
                                  {renderCell(r, col.id)}
                                </Td>
                              ) : null
                            ))}
                          </Tr>
                        );
                      })}
                    </TableBody>
                  </table>
                </TableShell>
              </div>
            </>
          )}

          {sortedRows.length > 0 && (
            <TableFooter
              shown={visibleRows.length}
              total={sortedRows.length}
              loadStep={PAGE_SIZE}
              onLoadMore={visibleCount < sortedRows.length ? () => setVisibleCount(c => c + PAGE_SIZE) : undefined}
            />
          )}
        </div>
      )}

      {itemAberto && (
        <EstoqueItemModal
          item={itemAberto}
          onClose={() => setItemAberto(null)}
          onVerMapa={posicoesDaLinha(itemAberto).length > 0 ? () => abrirMapa(itemAberto, true) : undefined}
        />
      )}

      {mapa && (
        <Suspense fallback={null}>
          <GembaLocalizacaoModal
            material={mapa.item.material ?? ''}
            descricao={mapa.item.txt_breve_material ?? ''}
            posicoes={mapa.posicoes}
            zIndexClassName={mapa.sobreFicha ? 'z-[120]' : undefined}
            onClose={() => setMapa(null)}
            onAbrirGemba={podeGemba && onNavigate && mapa.item.material
              ? () => onNavigate(`/almoxarifado/gemba?item=${encodeURIComponent(mapa.item.material as string)}`)
              : undefined}
          />
        </Suspense>
      )}
    </div>
  );
}
