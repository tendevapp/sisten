/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vincular um material a um marco do apontamento por tramo. Consumo por tramo
 * em branco = a tela calcula pelo histórico; preencher só quando o histórico
 * não representa (material novo, troca de especificação).
 */

import React, { useId, useState } from 'react';
import { Factory, Trash2 } from 'lucide-react';
import { MARCOS_PRODUCAO, ROTULO_MARCO, type MarcoProducao, type VinculoConsumo } from '../../../../lib/autonomiaEstoque';
import { desativarVinculoConsumo, salvarVinculoConsumo } from '../../../../lib/autonomiaEstoqueApi';
import { confirmar } from '../../../../lib/confirmar';
import type { ControleEstoqueItem } from '../../../../types';
import Modal, { ModalBody, ModalFooter, ModalHeader } from '../../../ui/Modal';

interface Props {
  vinculo: VinculoConsumo | null;
  itens: ControleEstoqueItem[];
  materiaisVinculados: Set<string>;
  onClose: () => void;
  onSaved: () => void;
}

const campo = 'w-full rounded-lg border px-3 py-2 text-sm';
const estiloCampo = { borderColor: 'var(--hairline)', background: 'var(--surface-card)', color: 'var(--ink-primary)' };

export default function VinculoProducaoModal({ vinculo, itens, materiaisVinculados, onClose, onSaved }: Props) {
  const idMaterial = useId();
  const idLista = useId();
  const idMarco = useId();
  const idConsumo = useId();
  const idObs = useId();
  const [material, setMaterial] = useState(vinculo?.material ?? '');
  const [marco, setMarco] = useState<MarcoProducao>(vinculo?.marco ?? 'liberado_jato');
  const [consumo, setConsumo] = useState(vinculo?.consumo_por_tramo != null ? String(vinculo.consumo_por_tramo).replace('.', ',') : '');
  const [obs, setObs] = useState(vinculo?.observacao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const codigo = material.trim().split(/\s+/)[0] ?? '';
  const encontrado = itens.find(i => i.material === codigo);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (!encontrado) { setErro('Escolha um material da lista do Controle de Estoque.'); return; }
    if (!vinculo && materiaisVinculados.has(codigo)) { setErro('Este material já está vinculado; edite o cartão dele.'); return; }
    const texto = consumo.trim();
    // "1.234,5" (pt-BR) ou "13.5": vírgula presente = ponto é milhar.
    const numero = texto === '' ? null : Number(texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto);
    if (numero !== null && (!Number.isFinite(numero) || numero <= 0)) { setErro('Consumo por tramo deve ser um número maior que zero, ou em branco.'); return; }
    setSalvando(true);
    try {
      await salvarVinculoConsumo({ id: vinculo?.id, material: codigo, marco, consumo_por_tramo: numero, observacao: obs });
      onSaved();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const remover = async () => {
    if (!vinculo) return;
    const ok = await confirmar({
      titulo: 'Remover vínculo com a produção',
      mensagem: `O material ${vinculo.material} deixa de ser projetado pelos tramos. O consumo e o estoque não mudam.`,
      confirmarLabel: 'Remover',
      variante: 'perigo',
    });
    if (!ok) return;
    setSalvando(true);
    try {
      await desativarVinculoConsumo(vinculo.id);
      onSaved();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao remover.');
      setSalvando(false);
    }
  };

  return (
    <Modal onClose={onClose} maxWidth="max-w-lg" ariaLabel="Vínculo do material com a produção" layout="dialog">
      <ModalHeader onClose={onClose}>
        <h2 className="flex items-center gap-2 text-base font-black" style={{ color: 'var(--ink-primary)' }}>
          <Factory className="h-5 w-5" style={{ color: 'var(--brand)' }} aria-hidden="true" />
          {vinculo ? 'Editar vínculo com a produção' : 'Vincular material à produção'}
        </h2>
      </ModalHeader>
      <form onSubmit={salvar} className="flex min-h-0 flex-1 flex-col">
        <ModalBody className="space-y-4">
          <div>
            <label htmlFor={idMaterial} className="mb-1 block text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>Material</label>
            <input
              id={idMaterial}
              list={idLista}
              value={material}
              onChange={e => setMaterial(e.target.value)}
              disabled={!!vinculo}
              placeholder="Código ou descrição"
              className={campo}
              style={estiloCampo}
              autoComplete="off"
            />
            <datalist id={idLista}>
              {itens.slice(0, 4000).map(i => <option key={`${i.centro}-${i.material}`} value={`${i.material} ${i.descricao ?? ''}`} />)}
            </datalist>
            {encontrado && <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>{encontrado.descricao} · {encontrado.umb}</p>}
          </div>

          <div>
            <label htmlFor={idMarco} className="mb-1 block text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>Consumido a cada tramo…</label>
            <select id={idMarco} value={marco} onChange={e => setMarco(e.target.value as MarcoProducao)} className={campo} style={estiloCampo}>
              {MARCOS_PRODUCAO.map(m => <option key={m} value={m}>{ROTULO_MARCO[m]}</option>)}
            </select>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              Marco do apontamento por tramo (Produção › Apontamentos). Escopo e tramos restantes vêm do Controle de Entrega.
            </p>
          </div>

          <div>
            <label htmlFor={idConsumo} className="mb-1 block text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>
              Consumo por tramo ({encontrado?.umb ?? 'unid.'}) — opcional
            </label>
            <input id={idConsumo} inputMode="decimal" value={consumo} onChange={e => setConsumo(e.target.value)} placeholder="Em branco = calcular pelo histórico" className={campo} style={estiloCampo} />
          </div>

          <div>
            <label htmlFor={idObs} className="mb-1 block text-xs font-bold" style={{ color: 'var(--ink-secondary)' }}>Observação</label>
            <textarea id={idObs} value={obs} onChange={e => setObs(e.target.value)} rows={2} className={campo} style={estiloCampo} />
          </div>

          {erro && <p className="text-xs font-bold" role="alert" style={{ color: 'var(--status-critical)' }}>{erro}</p>}
        </ModalBody>
        <ModalFooter>
          {vinculo && (
            <button type="button" onClick={() => void remover()} disabled={salvando}
              className="mr-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50"
              style={{ color: 'var(--status-critical)' }}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remover vínculo
            </button>
          )}
          <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border px-4 py-2 text-xs font-bold" style={{ borderColor: 'var(--hairline)', color: 'var(--ink-secondary)' }}>
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="cursor-pointer rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50" style={{ background: 'var(--brand)' }}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
