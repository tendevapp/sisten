/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Contagem avulsa de um material no Inventário Cíclico — o caminho do QR da
 * etiqueta (cabeçalho) e do botão "Contar" do Cadastro de Itens.
 *
 * O item não precisa estar num inventário planejado: se já há contagem em
 * aberto dele (de qualquer inventário), vai nela; senão entra no inventário
 * "avulso" do dia da pessoa, que é criado na primeira leitura. Assim cada
 * contagem fica num formulário INV de verdade, com quem contou e quando, e
 * passa pela mesma preparação/controle de movimentação da contagem normal.
 */

import type { EstoqueGiro, EstoqueItem, Profile } from '../types';
import { localDb } from '../db/localDb';
import { normalizeCode } from './almoxarifado';
import { chaveMaterial, itemEncerrado, montarCandidatos, type CriterioCurva, type ItemInventario } from './inventarioCiclico';
import {
  adicionarItensInventario, buscarInventario, criarInventario, excluirInventario, listarAvulsosDoDia, listarInventariosAbertos, removerItemInventario, type InventarioRow,
} from './inventarioCiclicoApi';
import { hojeISO } from './recebimentoAlmox';

/**
 * Critério gravado no inventário aberto pela contagem avulsa. As contagens do
 * dia da mesma pessoa vão para o mesmo inventário, em vez de abrir um por item.
 * O texto fica como está: inventários antigos já foram gravados com ele.
 */
export const CRITERIO_QR = 'Leitura de QR da etiqueta';

// Depósitos e critério da última seleção — conveniência do aparelho.
const CHAVE_PREFERENCIAS = 'sisten_inventario_ciclico_selecao';
export interface PreferenciasInventario { depositos: string[]; criterio: CriterioCurva }

export function lerPreferenciasInventario(): PreferenciasInventario {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_PREFERENCIAS) || '{}');
    return {
      depositos: Array.isArray(p.depositos) ? p.depositos : ['0001', '0002'],
      criterio: p.criterio === 'valor' ? 'valor' : 'consumo',
    };
  } catch {
    return { depositos: ['0001', '0002'], criterio: 'consumo' };
  }
}

export function gravarPreferenciasInventario(p: PreferenciasInventario): void {
  try { localStorage.setItem(CHAVE_PREFERENCIAS, JSON.stringify(p)); } catch { /* sem storage: só não lembra */ }
}

/**
 * O inventário avulso de hoje desta pessoa. Só o que ela criou: o admin pode
 * editar o da colega, mas a contagem dele não entra no formulário dela (27/11:
 * caiu no INV da Kemilly e respondeu "já está em contagem").
 *
 * Aberto tem preferência; senão o mais antigo do dia, mesmo concluído — a
 * contagem que confere encerra o item, o banco conclui o inventário, e
 * ignorar o concluído abria um inventário por leitura de QR (03/12: 228 de
 * 1 item). Acrescentar item reabre o inventário.
 */
export function inventarioAvulsoDaPessoa(lista: InventarioRow[], user: Pick<Profile, 'id'>, hoje: string): InventarioRow | undefined {
  const meus = lista.filter((i) => i.criterio === CRITERIO_QR && i.data === hoje && i.criado_por_id === user.id);
  return meus.find((i) => i.status === 'aberto')
    ?? [...meus].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))[0];
}

/** O que esta chamada gravou — para desfazer se a pessoa fechar sem contar. */
export interface CriadoPeloAtalho {
  inventarioId: string;
  /** O inventário foi aberto agora (exclui junto se ficar vazio). */
  inventarioCriado: boolean;
  itemIds: string[];
}

export type ResultadoPreparoContagem =
  /** `inventarios`: só os abertos (a lista inteira pesava ~380 KB por leitura). */
  | { tipo: 'pronto'; inventario: InventarioRow; item: ItemInventario; inventarios: InventarioRow[]; criado: CriadoPeloAtalho | null }
  /** O item está em contagem aberta no inventário de outra pessoa. */
  | { tipo: 'de_outro'; inventario: InventarioRow; inventarios: InventarioRow[] }
  /** Material sem linha na ZL0024 — não há saldo para comparar. */
  | { tipo: 'fora_zl0024' }
  /** Gravação ficou na fila do aparelho (sem rede). */
  | { tipo: 'offline'; inventarios: InventarioRow[] }
  /** A pessoa saiu da tela antes de gravar: nada foi criado. */
  | { tipo: 'cancelado' };

/**
 * Deixa o material pronto para contar e diz em qual item de qual inventário.
 * O item é o material: o saldo comparado soma os depósitos dele, menos os de
 * fora do inventário (0105, 0006, 0090, 0300). O depósito de referência sai da
 * última seleção do aparelho; se o material não está em nenhum deles, do
 * depósito em que tem mais.
 *
 * `continuar` é conferido logo antes de gravar: na rede do pátio a busca dos
 * inventários pode levar mais de um minuto, e quem já saiu da tela não deve
 * ver o item aparecer no inventário depois.
 */
export async function prepararContagemDoMaterial(
  codigo: string,
  user: Profile,
  estoque: EstoqueItem[],
  giro: EstoqueGiro[],
  continuar: () => boolean = () => true,
): Promise<ResultadoPreparoContagem> {
  const pref = lerPreferenciasInventario();
  const alvo = normalizeCode(codigo);
  const doMaterialEm = (base: EstoqueItem[]) => {
    const linhas = base.filter((e) => normalizeCode(e.material) === alvo);
    return montarCandidatos(linhas, giro, pref.criterio, pref.depositos)[0]
      ?? montarCandidatos(linhas, giro, pref.criterio, [])[0];
  };
  let candidato = doMaterialEm(estoque);
  // Cópia do aparelho pode ser de antes da última importação: confere no servidor antes de recusar.
  if (!candidato) candidato = doMaterialEm(await localDb.fetchEstoque(true));
  if (!candidato) return { tipo: 'fora_zl0024' };

  const candidatos = [candidato];
  const chaveAlvo = candidato.chave;
  // Qualquer depósito: item aberto antes da contagem por material também serve.
  const doAlvo = (i: ItemInventario) => chaveMaterial(i.material) === chaveAlvo;
  const aberto = (inv: InventarioRow) => inv.status === 'aberto';

  let lista = await listarInventariosAbertos();

  // 1) Já existe contagem em aberto deste item (de qualquer inventário): vai direto a ela.
  for (const inv of lista.filter(aberto)) {
    const item = inv.itens.find((i) => doAlvo(i) && !itemEncerrado(i));
    if (!item) continue;
    return inv.criado_por_id === user.id
      ? { tipo: 'pronto', inventario: inv, item, inventarios: lista, criado: null }
      : { tipo: 'de_outro', inventario: inv, inventarios: lista };
  }

  // 2) Senão, entra no inventário avulso do dia desta pessoa (ou abre um).
  const hoje = hojeISO();
  // A lista só tem os abertos: sem avulso aberto, procura o do dia já concluído.
  const meu = inventarioAvulsoDaPessoa(lista, user, hoje)
    ?? inventarioAvulsoDaPessoa(
      // Sem rede e sem cópia dessa leitura: segue como antes (abre um novo).
      await listarAvulsosDoDia(CRITERIO_QR, user.id, hoje).catch(() => [] as InventarioRow[]),
      user, hoje,
    );
  const itens = candidatos.map((c) => ({ material: c.material, deposito: c.deposito, classe: c.classe }));
  if (!continuar()) return { tipo: 'cancelado' };
  let inventarioId: string;
  let novas: Set<string>;
  if (meu) {
    const faltam = itens.filter((i) => !meu.itens.some((x) => chaveMaterial(x.material) === chaveMaterial(i.material)));
    if (faltam.length > 0) await adicionarItensInventario(meu.id, faltam);
    inventarioId = meu.id;
    novas = new Set(faltam.map((i) => chaveMaterial(i.material)));
  } else {
    const r = await criarInventario({
      data: hoje,
      criterio: CRITERIO_QR,
      observacao: null,
      conferente_nome: user.name,
      criado_por_nome: user.name,
    }, itens);
    inventarioId = r.id;
    novas = new Set(itens.map((i) => chaveMaterial(i.material)));
  }

  lista = await listarInventariosAbertos();
  // Reaberto pelo item novo ele volta na lista; item repetido no dia (já
  // encerrado) deixa o inventário concluído e fora dela: lê direto.
  const inv = lista.find((i) => i.id === inventarioId) ?? (await buscarInventario(inventarioId)) ?? undefined;
  // Se já foi contado e encerrado hoje, devolve o resultado dele.
  const item = inv?.itens.find((i) => doAlvo(i) && !itemEncerrado(i)) ?? inv?.itens.find(doAlvo);
  if (!inv || !item) return { tipo: 'offline', inventarios: lista };
  if (inv.criado_por_id !== user.id) return { tipo: 'de_outro', inventario: inv, inventarios: lista };
  const criado: CriadoPeloAtalho = {
    inventarioId,
    inventarioCriado: !meu,
    itemIds: inv.itens.filter((i) => novas.has(chaveMaterial(i.material))).map((i) => i.id),
  };
  return { tipo: 'pronto', inventario: inv, item, inventarios: lista, criado };
}

/**
 * Fechou a contagem sem enviar: tira do inventário o que o atalho pôs e, se o
 * inventário foi aberto por ele e ficou vazio, exclui. Item com contagem fica.
 */
export async function desfazerAtalhoSemContagem(criado: CriadoPeloAtalho, user: Profile): Promise<void> {
  const inv = await buscarInventario(criado.inventarioId);
  if (!inv) return;
  const semContagem = inv.itens.filter((i) => criado.itemIds.includes(i.id) && i.contagens.length === 0);
  for (const item of semContagem) await removerItemInventario(item.id);
  const restantes = inv.itens.length - semContagem.length;
  if (criado.inventarioCriado && restantes === 0) await excluirInventario(inv.id, user.name);
}
