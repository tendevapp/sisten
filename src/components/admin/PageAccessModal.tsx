/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useId, useMemo, useState } from 'react';
import { RotateCcw, ShieldCheck, ChevronDown, ChevronRight, CheckSquare, Square, Copy } from 'lucide-react';
import { localDb } from '../../db/localDb';
import { Profile } from '../../types';
import {
  canAccessPage,
  canAccessForm,
  canAccessFormGroup,
  formularioExclusivoSeguranca,
  isUserVisualizador,
  userBelongsToSector,
  getPageGroups,
  FORMULARIO_SUBPERMISSOES,
  FORMULARIOS_DETALHADOS,
} from '../../lib/pages';
import Modal, { ModalHeader, ModalBody, ModalFooter } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { confirmar } from '../../lib/confirmar';
import { espelharPageAccess, itensNaoEspelhados, resumoEspelhamento } from '../../lib/espelharAcessos';

interface PageAccessModalProps {
  user: Profile;
  onClose: () => void;
  /** Chamado após qualquer alteração, para o AdminPanel atualizar a lista de perfis. */
  onChanged: () => void;
  /** Usuários de onde dá para espelhar os módulos de acesso. */
  usuarios?: Profile[];
}

export default function PageAccessModal({ user, onClose, onChanged, usuarios = [] }: PageAccessModalProps) {
  const toast = useToast();
  const [pageAccess, setPageAccess] = useState<Record<string, boolean>>(user.page_access || {});
  const isAdmin = user.roles.includes('admin');
  const idBuscaEspelho = useId();
  const idOrigemEspelho = useId();
  const [buscaEspelho, setBuscaEspelho] = useState('');
  const [origemEspelhoId, setOrigemEspelhoId] = useState('');
  const [espelhando, setEspelhando] = useState(false);

  const candidatosEspelho = useMemo(() => {
    const termo = buscaEspelho.trim().toLowerCase();
    return usuarios
      .filter(u => u.id !== user.id && u.status !== 'inativo')
      .filter(u => !termo || u.name.toLowerCase().includes(termo) || (u.email || '').toLowerCase().includes(termo))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [usuarios, user.id, buscaEspelho]);

  const handleEspelhar = async () => {
    const origem = usuarios.find(u => u.id === origemEspelhoId);
    if (!origem) return;
    // Parte do estado atual da tela, que pode ter mudanças ainda não refletidas em `user`.
    const destino = { ...user, page_access: pageAccess };
    const novo = espelharPageAccess(origem, destino);
    const { ganha, perde } = resumoEspelhamento(origem, destino);
    const fora = itensNaoEspelhados(origem, { ...destino, page_access: novo });

    const ok = await confirmar({
      titulo: `Espelhar acessos de ${origem.name}?`,
      mensagem: (
        <div className="space-y-2">
          <p>
            {user.name} passa a ter os mesmos módulos de acesso de {origem.name}. As liberações
            manuais atuais de {user.name} são substituídas.
          </p>
          <p className="font-semibold">
            {ganha === 0 && perde === 0
              ? 'Nenhum módulo muda.'
              : `Ganha ${ganha} ${ganha === 1 ? 'item' : 'itens'} · perde ${perde} ${perde === 1 ? 'item' : 'itens'}.`}
          </p>
          {fora.length > 0 && (
            <p className="text-amber-700 dark:text-amber-400">
              {fora.length === 1 ? 'Este item não é espelhado, porque é restrito' : `Estes ${fora.length} itens não são espelhados, porque são restritos`} a
              pessoa ou setor: {fora.join(', ')}.
            </p>
          )}
        </div>
      ),
      confirmarLabel: 'Espelhar',
    });
    if (!ok) return;

    setEspelhando(true);
    try {
      await localDb.replacePageAccess(user.id, novo, origem.name);
      setPageAccess(novo);
      onChanged();
      setOrigemEspelhoId('');
      setBuscaEspelho('');
      toast.success(`Acessos de ${origem.name} espelhados para ${user.name}.`);
    } catch (e) {
      console.error('Falha ao espelhar módulos de acesso:', e);
      toast.error('Não foi possível espelhar. Tente novamente.');
    } finally {
      setEspelhando(false);
    }
  };
  // Filtra o grupo de subpermissões para exibi-lo aninhado diretamente sob o item "Formulários"
  const groups = getPageGroups().filter(g => g.group !== 'SUBPERMISSÕES DE FORMULÁRIOS');

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    ssma: true,
    ssma_modulo: true,
    almoxarifado: true,
    portaria: true,
    logistica: true,
    rh: true,
  });

  const toggleGroupExpand = (grupoId: string) => {
    setExpandedGroups(prev => ({ ...prev, [grupoId]: !prev[grupoId] }));
  };

  const handleToggle = async (pageId: string, next: boolean) => {
    setPageAccess(prev => ({ ...prev, [pageId]: next }));
    try {
      await localDb.updatePageAccess(user.id, pageId, next);
      onChanged();
    } catch (e) {
      console.error('Falha ao atualizar módulo de acesso:', e);
      toast.error('Não foi possível salvar. Tente novamente.');
    }
  };

  const handleReset = async (pageId: string) => {
    setPageAccess(prev => {
      const next = { ...prev };
      delete next[pageId];
      return next;
    });
    try {
      await localDb.updatePageAccess(user.id, pageId, null);
      onChanged();
    } catch (e) {
      console.error('Falha ao restaurar módulo de acesso:', e);
      toast.error('Não foi possível restaurar. Tente novamente.');
    }
  };

  const handleToggleAllFormGroups = async (habilitar: boolean) => {
    const next = { ...pageAccess };
    for (const sub of FORMULARIO_SUBPERMISSOES) {
      if (habilitar) {
        next[sub.id] = true;
      } else {
        next[sub.id] = false;
      }
    }
    for (const f of FORMULARIOS_DETALHADOS) {
      if (habilitar) {
        next[f.id] = true;
      } else {
        next[f.id] = false;
      }
    }
    setPageAccess(next);
    try {
      for (const sub of FORMULARIO_SUBPERMISSOES) {
        await localDb.updatePageAccess(user.id, sub.id, habilitar);
      }
      for (const f of FORMULARIOS_DETALHADOS) {
        await localDb.updatePageAccess(user.id, f.id, habilitar);
      }
      onChanged();
      toast.success(habilitar ? 'Todos os formulários e grupos liberados.' : 'Todos os formulários e grupos bloqueados.');
    } catch (e) {
      console.error('Falha ao atualizar formulários:', e);
      toast.error('Não foi possível atualizar todos os formulários.');
    }
  };

  const handleToggleGroupForms = async (grupoId: string, habilitar: boolean) => {
    const sub = FORMULARIO_SUBPERMISSOES.find(s => s.grupoId === grupoId);
    const forms = FORMULARIOS_DETALHADOS.filter(f => f.grupoId === grupoId);
    const next = { ...pageAccess };
    if (sub) next[sub.id] = habilitar;
    for (const f of forms) {
      next[f.id] = habilitar;
    }
    setPageAccess(next);
    try {
      if (sub) await localDb.updatePageAccess(user.id, sub.id, habilitar);
      for (const f of forms) {
        await localDb.updatePageAccess(user.id, f.id, habilitar);
      }
      onChanged();
      toast.success(habilitar ? `Formulários de ${sub?.label || grupoId} liberados.` : `Formulários de ${sub?.label || grupoId} bloqueados.`);
    } catch (e) {
      console.error('Falha ao atualizar grupo:', e);
      toast.error('Não foi possível atualizar os formulários do grupo.');
    }
  };

  const handleResetAll = async () => {
    setPageAccess({});
    try {
      await localDb.resetAllPageAccess(user.id);
      onChanged();
      toast.success('Acesso restaurado ao padrão do perfil.');
    } catch (e) {
      console.error('Falha ao restaurar todos os módulos:', e);
      toast.error('Não foi possível restaurar tudo. Tente novamente.');
    }
  };

  const handleToggleAllInGroup = async (groupDef: { group: string; pages: any[] }, habilitar: boolean) => {
    const editablePages = groupDef.pages.filter((p: any) => !p.alwaysAdmin);
    if (editablePages.length === 0) return;

    const next = { ...pageAccess };
    for (const p of editablePages) {
      next[p.id] = habilitar;
    }

    // Se for o módulo SSMA, sincronizar formulários vinculados (demais flags SSMA já estão em editablePages)
    if (groupDef.group === 'SSMA') {
      const subSsma = FORMULARIO_SUBPERMISSOES.find(s => s.grupoId === 'ssma');
      if (subSsma) next[subSsma.id] = habilitar;
      const formsSsma = FORMULARIOS_DETALHADOS.filter(f => f.grupoId === 'ssma');
      for (const f of formsSsma) {
        next[f.id] = habilitar;
      }
    }

    setPageAccess(next);
    try {
      for (const p of editablePages) {
        await localDb.updatePageAccess(user.id, p.id, habilitar);
      }
      if (groupDef.group === 'SSMA') {
        const subSsma = FORMULARIO_SUBPERMISSOES.find(s => s.grupoId === 'ssma');
        if (subSsma) await localDb.updatePageAccess(user.id, subSsma.id, habilitar);
        const formsSsma = FORMULARIOS_DETALHADOS.filter(f => f.grupoId === 'ssma');
        for (const f of formsSsma) {
          await localDb.updatePageAccess(user.id, f.id, habilitar);
        }
      }
      onChanged();
      toast.success(
        habilitar
          ? `Todos os itens do módulo ${groupDef.group} foram selecionados.`
          : `Todos os itens do módulo ${groupDef.group} foram desmarcados.`
      );
    } catch (e) {
      console.error(`Falha ao atualizar módulo ${groupDef.group}:`, e);
      toast.error('Não foi possível salvar as alterações do módulo.');
    }
  };

  const handleResetGroup = async (groupDef: { group: string; pages: any[] }) => {
    const editablePages = groupDef.pages.filter((p: any) => !p.alwaysAdmin);
    if (editablePages.length === 0) return;

    const next = { ...pageAccess };
    for (const p of editablePages) {
      delete next[p.id];
    }
    if (groupDef.group === 'SSMA') {
      delete next['form_ssma'];
      for (const f of FORMULARIOS_DETALHADOS.filter(x => x.grupoId === 'ssma')) {
        delete next[f.id];
      }
    }

    setPageAccess(next);
    try {
      for (const p of editablePages) {
        await localDb.updatePageAccess(user.id, p.id, null);
      }
      if (groupDef.group === 'SSMA') {
        await localDb.updatePageAccess(user.id, 'form_ssma', null);
        for (const f of FORMULARIOS_DETALHADOS.filter(x => x.grupoId === 'ssma')) {
          await localDb.updatePageAccess(user.id, f.id, null);
        }
      }
      onChanged();
      toast.success(`Itens do módulo ${groupDef.group} restaurados ao padrão.`);
    } catch (e) {
      console.error(`Falha ao restaurar módulo ${groupDef.group}:`, e);
      toast.error('Não foi possível restaurar o módulo.');
    }
  };

  return (
    <Modal onClose={onClose} maxWidth="max-w-xl" ariaLabel={`Módulos de acesso — ${user.name}`}>
      <ModalHeader onClose={onClose}>
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">Módulos de acesso</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{user.name} · {user.email}</p>
      </ModalHeader>
      <ModalBody>
        {isAdmin ? (
          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 p-3.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="h-4.5 w-4.5 shrink-0" />
            Administradores têm acesso total a todas as páginas e não podem ser restringidos aqui.
          </div>
        ) : (
          <div className="space-y-5">
            {usuarios.length > 0 && (
              <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Copy className="h-3.5 w-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
                  <h4 className="text-[11px] font-black text-blue-800 dark:text-blue-300 tracking-wider uppercase">
                    Espelhar de outro usuário
                  </h4>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Copia os módulos, formulários e subpermissões de outra pessoa para {user.name}.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor={idBuscaEspelho} className="sr-only">Buscar usuário de origem</label>
                  <input
                    id={idBuscaEspelho}
                    type="search"
                    value={buscaEspelho}
                    onChange={e => setBuscaEspelho(e.target.value)}
                    placeholder="Buscar nome ou e-mail"
                    className="sm:w-40 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                  />
                  <label htmlFor={idOrigemEspelho} className="sr-only">Usuário de origem</label>
                  <select
                    id={idOrigemEspelho}
                    value={origemEspelhoId}
                    onChange={e => setOrigemEspelhoId(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                  >
                    <option value="">
                      {candidatosEspelho.length === 0 ? 'Nenhum usuário encontrado' : `Escolha o usuário (${candidatosEspelho.length})`}
                    </option>
                    {candidatosEspelho.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.name}{u.roles.includes('admin') ? ' (admin)' : ''}{u.email ? ` · ${u.email}` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleEspelhar}
                    disabled={!origemEspelhoId || espelhando}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {espelhando ? 'Espelhando…' : 'Espelhar'}
                  </button>
                </div>
              </div>
            )}

            {groups.map(g => {
              const editablePages = g.pages.filter(p => !p.alwaysAdmin);
              const isSsmaGroup = g.group === 'SSMA';
              const ssmaForms = isSsmaGroup ? FORMULARIOS_DETALHADOS.filter(f => f.grupoId === 'ssma') : [];
              const totalItensGrupo = isSsmaGroup ? editablePages.length + ssmaForms.length : editablePages.length;
              const isSsmaExpanded = expandedGroups['ssma_modulo'] ?? true;

              const renderPageRow = (p: (typeof g.pages)[number]) => {
                const hasOverride = pageAccess[p.id] !== undefined;
                const checked = p.alwaysAdmin ? canAccessPage(user, p.id) : canAccessPage({ ...user, page_access: pageAccess }, p.id);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-2 py-0.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-1 rounded transition-colors">
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!!p.alwaysAdmin}
                        onChange={(e) => handleToggle(p.id, e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 shrink-0 disabled:opacity-40"
                      />
                      <span className="truncate font-medium">{p.label}</span>
                      {!hasOverride && !p.alwaysAdmin && (
                        <span className="text-[10px] text-slate-500 shrink-0">(padrão)</span>
                      )}
                      {p.alwaysAdmin && (
                        <span className="text-[10px] text-slate-500 shrink-0">(não editável)</span>
                      )}
                    </label>
                    {hasOverride && !p.alwaysAdmin && (
                      <button aria-label="Restaurar padrão do perfil"
                        type="button"
                        onClick={() => handleReset(p.id)}
                        title="Restaurar padrão do perfil"
                        className="text-slate-500 hover:text-emerald-700 shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              };

              return (
                <div key={g.group} className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 shadow-2xs">
                  {/* Cabeçalho do Módulo com Ações Rápidas */}
                  <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2 min-w-0">
                      {isSsmaGroup && (
                        <button
                          type="button"
                          onClick={() => toggleGroupExpand('ssma_modulo')}
                          className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                          title={isSsmaExpanded ? 'Recolher opções de SSMA' : 'Abrir opções de SSMA'}
                          aria-label={isSsmaExpanded ? 'Recolher opções de SSMA' : 'Abrir opções de SSMA'}
                        >
                          {isSsmaExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                      )}
                      <h4 className="text-[11px] font-black text-slate-700 dark:text-slate-300 tracking-wider uppercase truncate">
                        {g.group}
                      </h4>
                      <span className="text-[10px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-full shrink-0">
                        {totalItensGrupo} {totalItensGrupo === 1 ? 'item' : 'itens'}
                      </span>
                    </div>

                    {editablePages.length > 0 && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAllInGroup(g, true)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                          title={`Selecionar todos os itens do módulo ${g.group}`}
                        >
                          <CheckSquare className="h-3 w-3" />
                          Selecionar todos
                        </button>
                        <span className="text-slate-200 dark:text-slate-700 text-[10px]">|</span>
                        <button
                          type="button"
                          onClick={() => handleToggleAllInGroup(g, false)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 hover:text-rose-600 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                          title={`Desmarcar todos os itens do módulo ${g.group}`}
                        >
                          <Square className="h-3 w-3" />
                          Desmarcar todos
                        </button>
                        <span className="text-slate-200 dark:text-slate-700 text-[10px]">|</span>
                        <button
                          type="button"
                          onClick={() => handleResetGroup(g)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer"
                          title={`Restaurar itens do módulo ${g.group} para o padrão do perfil`}
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          Padrão
                        </button>
                      </div>
                    )}
                  </div>

                  {isSsmaGroup ? (() => {
                    const ssmaHub = g.pages.find(p => p.id === 'ssma');
                    const ssmaCadastros = g.pages.filter(p => p.id === 'ssma_book_epis' || p.id === 'ssma_epi_por_funcao');
                    const ssmaBiometria = g.pages.filter(p => p.id === 'ssma_biometria' || p.id === 'bio_assinar' || p.id === 'bio_cadastrar');
                    const idsConhecidos = new Set(['ssma', ...ssmaCadastros.map(p => p.id), ...ssmaBiometria.map(p => p.id)]);
                    const ssmaAcoes = g.pages.filter(p => !idsConhecidos.has(p.id));

                    return (
                      <div className="space-y-2">
                        {ssmaHub && renderPageRow(ssmaHub)}

                        {isSsmaExpanded && (
                          <div className="ml-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                            {ssmaCadastros.length > 0 && (
                              <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                                  Cadastros do módulo
                                </p>
                                {ssmaCadastros.map(renderPageRow)}
                              </div>
                            )}

                            {ssmaForms.length > 0 && (
                              <div className="space-y-1 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                                  Formulários de SSMA
                                </p>
                                {ssmaForms.map(form => {
                                  const formHasOverride = pageAccess[form.id] !== undefined;
                                  const exclusivoSeguranca = formularioExclusivoSeguranca(form.id);
                                  const adminComAcesso = exclusivoSeguranca && user.roles.includes('admin');
                                  const foraDaSeguranca = exclusivoSeguranca && user.sector_id !== '13' && !adminComAcesso;
                                  const isFormChecked = canAccessForm({ ...user, page_access: pageAccess }, form.id);

                                  return (
                                    <div
                                      key={form.id}
                                      className="flex items-center justify-between gap-2 py-0.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-1 rounded transition-colors"
                                    >
                                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={isFormChecked}
                                          disabled={foraDaSeguranca || adminComAcesso}
                                          onChange={(e) => handleToggle(form.id, e.target.checked)}
                                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 shrink-0 disabled:opacity-40"
                                        />
                                        <span className="truncate font-medium">{form.label}</span>
                                        {form.codigo && (
                                          <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                                            {form.codigo}
                                          </span>
                                        )}
                                        {foraDaSeguranca ? (
                                          <span className="text-[10px] text-slate-500 shrink-0">(exclusivo da Segurança)</span>
                                        ) : !formHasOverride ? (
                                          <span className="text-[10px] text-slate-500 shrink-0">(padrão)</span>
                                        ) : null}
                                      </label>
                                      {formHasOverride && !foraDaSeguranca && !adminComAcesso && (
                                        <button
                                          aria-label="Restaurar padrão do formulário"
                                          type="button"
                                          onClick={() => handleReset(form.id)}
                                          title="Restaurar padrão do formulário"
                                          className="text-slate-500 hover:text-emerald-700 shrink-0"
                                        >
                                          <RotateCcw className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {ssmaAcoes.length > 0 && (
                              <div className="space-y-1 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                                  Ações e permissões especiais
                                </p>
                                {ssmaAcoes.map(renderPageRow)}
                              </div>
                            )}

                            {ssmaBiometria.length > 0 && (
                              <div className="space-y-1 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                                  Biometria (Ficha de EPI)
                                </p>
                                {ssmaBiometria.map(renderPageRow)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })() : (
                  <div className="space-y-1">
                  {g.pages.map(p => {
                    const hasOverride = pageAccess[p.id] !== undefined;
                    const checked = p.alwaysAdmin ? canAccessPage(user, p.id) : canAccessPage({ ...user, page_access: pageAccess }, p.id);
                    const isFormularios = p.id === 'formularios';

                    return (
                      <div key={p.id} className="space-y-1.5 py-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!!p.alwaysAdmin}
                              onChange={(e) => handleToggle(p.id, e.target.checked)}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 shrink-0 disabled:opacity-40"
                            />
                            <span className="truncate font-medium">{p.label}</span>
                            {!hasOverride && !p.alwaysAdmin && (
                              <span className="text-[10px] text-slate-500 shrink-0">(padrão)</span>
                            )}
                            {p.alwaysAdmin && (
                              <span className="text-[10px] text-slate-500 shrink-0">(não editável)</span>
                            )}
                          </label>
                          {hasOverride && !p.alwaysAdmin && (
                            <button aria-label="Restaurar padrão do perfil"
                              type="button"
                              onClick={() => handleReset(p.id)}
                              title="Restaurar padrão do perfil"
                              className="text-slate-500 hover:text-emerald-700 shrink-0"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Subpermissões aninhadas de Formulários */}
                        {isFormularios && checked && (
                          <div className="ml-5 mt-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/50 space-y-2">
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-1.5 dark:border-slate-800">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Subpermissões de Formulários
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleToggleAllFormGroups(true)}
                                  className="text-[10px] font-semibold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                                >
                                  Liberar todos
                                </button>
                                <span className="text-slate-300 dark:text-slate-700 text-[10px]">·</span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleAllFormGroups(false)}
                                  className="text-[10px] font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                                >
                                  Bloquear todos
                                </button>
                              </div>
                            </div>

                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Selecione os grupos e formulários específicos que este usuário pode acessar no Hub:
                            </p>

                            <div className="space-y-3 pt-1">
                              {FORMULARIO_SUBPERMISSOES.map(sub => {
                                const subHasOverride = pageAccess[sub.id] !== undefined;
                                const formsDoGrupo = FORMULARIOS_DETALHADOS.filter(f => f.grupoId === sub.grupoId);
                                const isGroupExpanded = expandedGroups[sub.grupoId] ?? true;

                                // Verifica status do grupo
                                const isGroupChecked = canAccessFormGroup(
                                  { ...user, page_access: pageAccess },
                                  sub.grupoId
                                );

                                // Conta quantos formulários deste grupo estão ativos para este usuário
                                const formsAtivos = formsDoGrupo.filter(f =>
                                  canAccessForm({ ...user, page_access: pageAccess }, f.id)
                                ).length;

                                return (
                                  <div
                                    key={sub.id}
                                    className="rounded-lg border border-slate-200/90 bg-white/60 p-2 dark:border-slate-800 dark:bg-slate-900/40"
                                  >
                                    {/* Cabeçalho do Grupo */}
                                    <div className="flex items-center justify-between gap-2 py-0.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <button
                                          type="button"
                                          onClick={() => toggleGroupExpand(sub.grupoId)}
                                          className="text-slate-500 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                                          title={isGroupExpanded ? 'Recolher formulários' : 'Expandir formulários'}
                                        >
                                          {isGroupExpanded ? (
                                            <ChevronDown className="h-3.5 w-3.5" />
                                          ) : (
                                            <ChevronRight className="h-3.5 w-3.5" />
                                          )}
                                        </button>
                                        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={isGroupChecked}
                                            onChange={(e) => handleToggle(sub.id, e.target.checked)}
                                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 shrink-0"
                                          />
                                          <span className="font-bold text-slate-900 dark:text-slate-100">
                                            {sub.label}
                                          </span>
                                          <span className="text-[10px] text-slate-500 font-normal hidden sm:inline">
                                            ({formsAtivos}/{formsDoGrupo.length} liberados)
                                          </span>
                                        </label>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleToggleGroupForms(sub.grupoId, true)}
                                          title="Liberar todos os formulários deste setor"
                                          className="text-[10px] font-semibold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 px-1 py-0.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                        >
                                          Liberar grupo
                                        </button>
                                        <span className="text-slate-300 dark:text-slate-700 text-[10px]">·</span>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleGroupForms(sub.grupoId, false)}
                                          title="Bloquear todos os formulários deste setor"
                                          className="text-[10px] font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 px-1 py-0.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                        >
                                          Bloquear
                                        </button>
                                        {subHasOverride && (
                                          <button aria-label="Restaurar padrão do grupo"
                                            type="button"
                                            onClick={() => handleReset(sub.id)}
                                            title="Restaurar padrão do grupo"
                                            className="text-slate-500 hover:text-emerald-700 p-0.5 ml-0.5"
                                          >
                                            <RotateCcw className="h-3 w-3" />
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    {/* Formulários individuais do grupo */}
                                    {isGroupExpanded && formsDoGrupo.length > 0 && (
                                      <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5 pl-4">
                                        {formsDoGrupo.map(form => {
                                          const formHasOverride = pageAccess[form.id] !== undefined;
                                          const exclusivoSeguranca = formularioExclusivoSeguranca(form.id);
                                          const adminComAcesso = exclusivoSeguranca && user.roles.includes('admin');
                                          const foraDaSeguranca = exclusivoSeguranca && user.sector_id !== '13' && !adminComAcesso;
                                          const isFormChecked = canAccessForm(
                                            { ...user, page_access: pageAccess },
                                            form.id
                                          );

                                          let badgeTexto = '';
                                          let badgeCor = 'text-slate-500 dark:text-slate-500';

                                          if (adminComAcesso) {
                                            badgeTexto = user.status === 'ativo' ? '(administrador)' : '(perfil inativo)';
                                          } else if (foraDaSeguranca) {
                                            badgeTexto = '(exclusivo da Segurança)';
                                          } else if (formHasOverride) {
                                            badgeTexto = isFormChecked ? '(liberado manual)' : '(bloqueado manual)';
                                            badgeCor = isFormChecked
                                              ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                              : 'text-rose-600 dark:text-rose-400 font-semibold';
                                          } else if (form.universalParaVisualizador) {
                                            badgeTexto = '(universal - RID)';
                                            badgeCor = 'text-emerald-600 dark:text-emerald-400 font-semibold';
                                          } else if (userBelongsToSector(user, form.setores)) {
                                            badgeTexto = '(padrão - seu setor)';
                                            badgeCor = 'text-emerald-600/90 dark:text-emerald-400/90 font-medium';
                                          } else if (isUserVisualizador(user)) {
                                            badgeTexto = '(bloqueado p/ visualizador)';
                                            badgeCor = 'text-amber-600 dark:text-amber-400';
                                          } else {
                                            badgeTexto = isFormChecked ? '(padrão)' : '(bloqueado)';
                                          }

                                          return (
                                            <div
                                              key={form.id}
                                              className="flex items-center justify-between gap-2 py-0.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-1 rounded transition-colors"
                                            >
                                              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-w-0">
                                                <input
                                                  type="checkbox"
                                                  checked={isFormChecked}
                                                  disabled={foraDaSeguranca || adminComAcesso}
                                                  onChange={(e) => handleToggle(form.id, e.target.checked)}
                                                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 shrink-0"
                                                />
                                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                                  {form.label}
                                                </span>
                                                {form.codigo && (
                                                  <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                                    {form.codigo}
                                                  </span>
                                                )}
                                                <span className={`text-[10px] shrink-0 ${badgeCor}`}>
                                                  {badgeTexto}
                                                </span>
                                              </label>
                                              {formHasOverride && (
                                                <button aria-label="Restaurar padrão do formulário"
                                                  type="button"
                                                  onClick={() => handleReset(form.id)}
                                                  title="Restaurar padrão do formulário"
                                                  className="text-slate-500 hover:text-emerald-700 shrink-0 p-0.5"
                                                >
                                                  <RotateCcw className="h-2.5 w-2.5" />
                                                </button>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}

                                    {/* Opções de visualização para o formulário ASE de Horas Extras */}
                                    {sub.id === 'form_rh' && isGroupChecked && (
                                      <div className="ml-6 my-1.5 rounded-lg border border-slate-200 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60 space-y-2">
                                        <div className="flex items-center justify-between">
                                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Visibilidade no formulário ASE:
                                          </span>
                                          {pageAccess['rh_ase_ver_todas'] !== undefined && (
                                            <button
                                              type="button"
                                              onClick={() => handleReset('rh_ase_ver_todas')}
                                              title="Restaurar padrão do perfil"
                                              className="text-[10px] font-semibold text-slate-500 hover:text-emerald-700 inline-flex items-center gap-1"
                                            >
                                              <RotateCcw className="h-2.5 w-2.5" /> Padrão
                                            </button>
                                          )}
                                        </div>
                                        <div className="space-y-1.5">
                                          <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                            <input
                                              type="radio"
                                              name={`rh_ase_scope_${user.id}`}
                                              checked={
                                                pageAccess['rh_ase_ver_todas'] === false ||
                                                (pageAccess['rh_ase_ver_todas'] === undefined && !['gestor', 'coordenador_suprimentos', 'admin'].some(r => user.roles.includes(r as any)))
                                              }
                                              onChange={() => handleToggle('rh_ase_ver_todas', false)}
                                              className="mt-0.5 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                                            />
                                            <div>
                                              <span className="font-semibold text-slate-800 dark:text-slate-200">Apenas as próprias ASEs</span>
                                              <p className="text-[10px] text-slate-500 dark:text-slate-400">Só mostra nesta tela as solicitações abertas pelo usuário logado.</p>
                                            </div>
                                          </label>
                                          <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                            <input
                                              type="radio"
                                              name={`rh_ase_scope_${user.id}`}
                                              checked={
                                                pageAccess['rh_ase_ver_todas'] === true ||
                                                (pageAccess['rh_ase_ver_todas'] === undefined && ['gestor', 'coordenador_suprimentos', 'admin'].some(r => user.roles.includes(r as any)))
                                              }
                                              onChange={() => handleToggle('rh_ase_ver_todas', true)}
                                              className="mt-0.5 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                                            />
                                            <div>
                                              <span className="font-semibold text-slate-800 dark:text-slate-200">Ver todas as ASEs</span>
                                              <p className="text-[10px] text-slate-500 dark:text-slate-400">Permite visualizar todas as ASEs abertas por todos os usuários e setores.</p>
                                            </div>
                                          </label>
                                        </div>
                                      </div>
                                    )}

                                    {/* Opções de edição para o formulário RID de SSMA */}
                                    {sub.id === 'form_ssma' && isGroupChecked && (
                                      <div className="ml-6 my-1.5 rounded-lg border border-slate-200 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60 space-y-2">
                                        <div className="flex items-center justify-between">
                                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Edição no formulário RID:
                                          </span>
                                          {pageAccess['ssma_rid_editar_todas'] !== undefined && (
                                            <button
                                              type="button"
                                              onClick={() => handleReset('ssma_rid_editar_todas')}
                                              title="Restaurar padrão do perfil"
                                              className="text-[10px] font-semibold text-slate-500 hover:text-emerald-700 inline-flex items-center gap-1"
                                            >
                                              <RotateCcw className="h-2.5 w-2.5" /> Padrão
                                            </button>
                                          )}
                                        </div>
                                        <div className="space-y-1.5">
                                          <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                            <input
                                              type="radio"
                                              name={`ssma_rid_edit_${user.id}`}
                                              checked={
                                                pageAccess['ssma_rid_editar_todas'] === false ||
                                                (pageAccess['ssma_rid_editar_todas'] === undefined && !user.roles.includes('admin'))
                                              }
                                              onChange={() => handleToggle('ssma_rid_editar_todas', false)}
                                              className="mt-0.5 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                                            />
                                            <div>
                                              <span className="font-semibold text-slate-800 dark:text-slate-200">Apenas os próprios RIDs criados (Padrão)</span>
                                              <p className="text-[10px] text-slate-500 dark:text-slate-400">Vê todos os desvios, mas edita, altera status e exclui apenas os que ele mesmo registrou.</p>
                                            </div>
                                          </label>
                                          <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                            <input
                                              type="radio"
                                              name={`ssma_rid_edit_${user.id}`}
                                              checked={
                                                pageAccess['ssma_rid_editar_todas'] === true ||
                                                (pageAccess['ssma_rid_editar_todas'] === undefined && user.roles.includes('admin'))
                                              }
                                              onChange={() => handleToggle('ssma_rid_editar_todas', true)}
                                              className="mt-0.5 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                                            />
                                            <div>
                                              <span className="font-semibold text-slate-800 dark:text-slate-200">Editar todos os RIDs</span>
                                              <p className="text-[10px] text-slate-500 dark:text-slate-400">Permite editar, mudar status, emitir parecer e gerenciar RIDs abertos por qualquer usuário.</p>
                                            </div>
                                          </label>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        {!isAdmin && Object.keys(pageAccess).length > 0 && (
          <button
            type="button"
            onClick={handleResetAll}
            className="text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 mr-auto"
          >
            Restaurar todos
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-bold hover:bg-slate-900 dark:hover:bg-slate-600"
        >
          Fechar
        </button>
      </ModalFooter>
    </Modal>
  );
}

