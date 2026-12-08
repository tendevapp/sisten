/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * O que os formulários podem gravar sem rede (ver `filaSupabase.ts`):
 * tabelas, RPCs e buckets. Fora desta lista, a gravação vai direto ao
 * servidor e falha sem rede, como sempre — telas administrativas (excluir,
 * exportar, importar SAP, cadastros) não entram de propósito.
 *
 * Os checklists da Qualidade (Expedição e Internos) têm modo offline próprio
 * e não aparecem aqui.
 *
 * Código de registro: quem calcula no cliente (protocolos da Portaria e da
 * ASE, número da Expedição, RNC, Ficha de EPI) calcula offline sobre a lista
 * guardada no aparelho. Se no envio outro aparelho já tiver usado o código,
 * o `unique` do banco recusa e `regenerar` gera outro com a regra do módulo —
 * o mesmo que a tela faria online.
 */

import type { Linha } from './postgrest';

export interface RegraCodigo {
  /** Coluna com unique — o nome aparece na mensagem de violação. */
  coluna: string;
  /** Recebe o corpo gravado (linha, lista ou argumentos da RPC) e devolve o corpo com código novo. */
  regenerar: (dados: any) => Promise<any | null>;
}

/**
 * O mesmo registro criado em dois aparelhos (índice único que não é código
 * gerado): no envio, `mesclar` completa o registro do servidor com o que o
 * aparelho trouxe e devolve o id dele — quem dependia do id provisório
 * (fotos adicionais) passa a apontar para o existente.
 */
export interface RegraDuplicado {
  /** Nome do índice único, como aparece na mensagem de violação. */
  indice: string;
  /** Recebe a linha e quando foi feita no aparelho; devolve o id do registro existente (null = não achou). */
  mesclar: (linha: Linha, feitoEm: string) => Promise<string | null>;
}

export interface ConfigTabela {
  /** Nome do formulário, para o usuário ("Chegada de transportes"). */
  rotulo: string;
  /** O que identifica o registro ("ABC1D23 · Transportadora X"). */
  resumo?: (linha: Linha) => string;
  /** Nome da alteração ("saída") quando o patch diz o que ela é. */
  rotuloAtualizacao?: (patch: Linha) => string | null;
  codigo?: RegraCodigo;
  duplicado?: RegraDuplicado;
}

export interface ConfigRpc {
  rotulo: string;
  resumo?: (args: any) => string;
  /** A RPC cria um registro: o id provisório devolvido à tela vira o real no envio. */
  criaRegistro?: boolean;
  /** O que a tela recebe enquanto a chamada está na fila (mesmo formato do retorno real). */
  respostaProvisoria: (args: any, idProvisorio: string) => unknown;
  codigo?: RegraCodigo;
}

export interface ConfigBucket {
  rotulo: string;
  /**
   * Só estas pastas entram na fila — para bucket compartilhado com telas que
   * não são formulário (o `request-attachments` também guarda anexos das
   * Solicitações). Sem a lista, o bucket inteiro.
   */
  pastas?: string[];
}

/** Marca nas respostas provisórias das RPCs: a tela pode avisar que o servidor ainda não respondeu. */
export const MARCA_OFFLINE = '__offline';

// ---------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------

function campos(...nomes: string[]): (linha: Linha) => string {
  return linha => nomes.map(nome => linha?.[nome]).filter(valor => valor !== null && valor !== undefined && String(valor).trim() !== '').map(String).join(' · ');
}

function saidaSe(coluna: string, valores: string[]): (patch: Linha) => string | null {
  return patch => (valores.includes(String(patch[coluna])) ? 'registro de saída' : null);
}

function porLinha(dados: any, alterar: (linha: Linha) => Promise<Linha>): Promise<any> {
  return Array.isArray(dados) ? Promise.all(dados.map(alterar)) : alterar(dados);
}

function sufixoAleatorio(tamanho: number): string {
  return Math.random().toString(36).slice(2, 2 + tamanho).toUpperCase().padEnd(tamanho, 'X');
}

/** Protocolos da Portaria: mesmo prefixo e data, sufixo novo — o que `gerarProtocolo` faz numa colisão online. */
const protocoloPortaria: RegraCodigo = {
  coluna: 'numero_protocolo',
  regenerar: dados => porLinha(dados, async linha => ({
    ...linha,
    numero_protocolo: String(linha.numero_protocolo || '').replace(/-[^-]*$/, '') + `-${sufixoAleatorio(4)}`,
  })),
};

/** ASE-DDMMAA-SETOR-NN: próximo sequencial livre do mesmo prefixo, como `calcularProximoProtocoloAse`. */
const protocoloAse: RegraCodigo = {
  coluna: 'numero_protocolo',
  regenerar: dados => porLinha(dados, async linha => {
    const atual = String(linha.numero_protocolo || '');
    const base = atual.replace(/-\d+$/, '');
    const { supabase } = await import('../../db/supabaseClient');
    const { data } = await supabase.from('rh_ase_solicitacoes').select('numero_protocolo').ilike('numero_protocolo', `${base}%`);
    const padrao = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`, 'i');
    const maior = (data || []).reduce((max: number, row: any) => {
      const m = String(row.numero_protocolo || '').match(padrao);
      return m ? Math.max(max, Number(m[1])) : String(row.numero_protocolo).toUpperCase() === base.toUpperCase() ? Math.max(max, 1) : max;
    }, 0);
    return { ...linha, numero_protocolo: `${base}-${String(maior + 1).padStart(2, '0')}` };
  }),
};

/**
 * ALC-DDMMYY-NN do teste de alcoolemia: o código calculado offline sai da
 * cópia guardada do dia e pode já ter dono no servidor (30/10: dois
 * ALC-301026-01). No envio, pega o próximo índice do dia, como online.
 */
const codigoAlcoolemia: RegraCodigo = {
  coluna: 'codigo_formulario',
  regenerar: dados => porLinha(dados, async linha => {
    const { gerarProximoCodigoAlcoolemia } = await import('../portariaApi');
    return { ...linha, codigo_formulario: await gerarProximoCodigoAlcoolemia(String(linha.data)) };
  }),
};

// ---------------------------------------------------------------------
// Tabelas
// ---------------------------------------------------------------------

const TABELAS: Record<string, ConfigTabela> = {
  // Portaria & Segurança
  port_registro_transportes: {
    rotulo: 'Chegada de transportes',
    resumo: campos('placa', 'empresa', 'motorista'),
    rotuloAtualizacao: saidaSe('status', ['FINALIZADO']),
    codigo: protocoloPortaria,
  },
  port_controle_equipamentos: {
    rotulo: 'Equipamentos de terceiros',
    resumo: campos('nome_empresa', 'funcionario'),
    rotuloAtualizacao: saidaSe('status', ['DEVOLVIDO']),
    codigo: protocoloPortaria,
  },
  port_controle_carretas: {
    rotulo: 'Carretas de chapas',
    resumo: campos('placa_cavalo', 'empresa', 'nome_motorista'),
    rotuloAtualizacao: saidaSe('status', ['FINALIZADO']),
    codigo: protocoloPortaria,
  },
  port_relatorio_portaria: { rotulo: 'Relatório de ocorrências', resumo: campos('numero_protocolo', 'data', 'turno'), codigo: protocoloPortaria },
  port_relatorio_ocorrencias: { rotulo: 'Relatório de ocorrências — ocorrência', resumo: campos('tipo_registro', 'horario', 'nome_pessoa', 'placa', 'descricao') },
  port_briefing_sessoes: { rotulo: 'Briefing de segurança', resumo: campos('numero_protocolo', 'tema_treinamento', 'data'), codigo: protocoloPortaria },
  port_briefing_participantes: { rotulo: 'Briefing de segurança — participante', resumo: campos('nome', 'empresa') },
  port_passagem_plantao: { rotulo: 'Passagem de plantão', resumo: campos('numero_protocolo', 'data', 'turno'), codigo: protocoloPortaria },
  port_alcoolemia_testes: { rotulo: 'Teste de alcoolemia', resumo: campos('codigo_formulario', 'nome', 'resultado'), codigo: codigoAlcoolemia },

  // RH
  rh_ase_solicitacoes: { rotulo: 'ASE — horas extras', resumo: campos('numero_protocolo', 'data_execucao'), codigo: protocoloAse },
  rh_ase_itens: { rotulo: 'ASE — colaborador', resumo: campos('nome', 'registro', 'cargo') },

  // Logística
  expedicao_carregamentos: {
    rotulo: 'Registro de expedição',
    resumo: campos('numero', 'empresa'),
    codigo: {
      coluna: 'numero',
      regenerar: dados => porLinha(dados, async linha => ({ ...linha, numero: `EXP-${new Date().getFullYear()}-${sufixoAleatorio(5)}` })),
    },
  },
  expedicao_tramos: { rotulo: 'Registro de expedição — tramo', resumo: campos('tramo', 'numero_tramo', 'carreta_placa') },
  expedicao_fotos: { rotulo: 'Registro de expedição — foto' },

  // SSMA
  ssma_rid_desvios: { rotulo: 'RID — identificação de desvio', resumo: campos('numero_registro', 'area_desvio', 'nome_informante') },
  ssma_rid_atualizacoes: { rotulo: 'RID — atualização' },

  // Planejamento — o código KZN sai do trigger no banco, no envio.
  plan_kaizen: { rotulo: 'Aqui TEN Melhoria! (Kaizen)', resumo: campos('codigo', 'nome_profissional', 'setor') },

  // Qualidade
  qua_rnc: {
    rotulo: 'RNC — não conformidade',
    resumo: campos('numero_registro', 'fornecedor', 'descricao'),
    codigo: {
      coluna: 'numero_registro',
      regenerar: dados => porLinha(dados, async linha => {
        const { obterProximoNumeroRegistroRnc } = await import('../qualidadeApi');
        return { ...linha, numero_registro: await obterProximoNumeroRegistroRnc(linha.data_emissao as string) };
      }),
    },
  },

  // Almoxarifado (gravações diretas que acompanham as RPCs)
  alm_receb_cargas: { rotulo: 'Recebimento — ficha cega', resumo: campos('codigo', 'transportadora', 'nota_fiscal') },
  alm_receb_conferencias: { rotulo: 'Recebimento — conferência', resumo: campos('codigo') },
  alm_receb_nc: { rotulo: 'Recebimento — não conformidade', resumo: campos('codigo') },
  // O código SEM sai do trigger no banco, no envio. A regularização (doc SAP) não entra: é de escritório.
  alm_solicitacao_extra: { rotulo: 'Solicitação extraordinária de materiais', resumo: campos('codigo', 'tramo', 'projeto') },
  // Cadastro de Itens. O código CAT sai do trigger no envio. O mesmo material
  // cadastrado em dois aparelhos (ou num aparelho com a lista desatualizada):
  // o unique (codigo_sap ativo) recusa o segundo e a fila junta com o que já
  // está no servidor — ver alm_catalogo_mesclar_offline. 27/11: posição e
  // foto novas ficavam presas na fila com "duplicate key".
  alm_catalogo_itens: {
    rotulo: 'Cadastro de Itens',
    resumo: campos('codigo_sap', 'descricao'),
    duplicado: {
      indice: 'uq_alm_catalogo_itens_sap_ativo',
      mesclar: async (linha, feitoEm) => {
        const { supabase } = await import('../../db/supabaseClient');
        const { data, error } = await (supabase as any).rpc('alm_catalogo_mesclar_offline', { p_linha: linha, p_feito_em: feitoEm });
        if (error) throw new Error(error.message);
        return typeof data === 'string' ? data : null;
      },
    },
  },
  alm_catalogo_item_fotos: { rotulo: 'Cadastro de Itens — foto adicional' },

  // Suprimentos — Ava. Fornecedor. Códigos OCF/AVF saem do trigger no banco, no envio.
  sup_aval_ocorrencias: { rotulo: 'Ocorrência de fornecedor', resumo: campos('codigo', 'fornecedor_nome', 'nro_pedido') },
  sup_aval_frm: { rotulo: 'Avaliação de fornecedor (FRM.SUP-0005)', resumo: campos('codigo', 'fornecedor_nome') },
};

// ---------------------------------------------------------------------
// RPCs
// ---------------------------------------------------------------------

const RPCS: Record<string, ConfigRpc> = {
  // Treinamentos: missão concluída na trilha. Idempotente (guarda o melhor
  // resultado), então o reenvio da fila não duplica.
  trein_registrar_missao: {
    rotulo: 'Treinamentos — missão concluída',
    resumo: args => (args?.p_titulo_missao ? `Missão ${args.p_missao} · ${args.p_titulo_missao}` : `Missão ${args?.p_missao ?? ''}`),
    respostaProvisoria: () => ({ [MARCA_OFFLINE]: true }),
  },
  alm_receb_registrar_carga: {
    rotulo: 'Recebimento — ficha cega',
    resumo: args => campos('transportadora', 'nota_fiscal', 'veiculo_placa')(args?.p_carga || {}),
    criaRegistro: true,
    respostaProvisoria: (_args, id) => ({ id, codigo: '', divergencia: false, [MARCA_OFFLINE]: true }),
  },
  alm_receb_registrar_conferencia: {
    rotulo: 'Recebimento — conferência',
    criaRegistro: true,
    respostaProvisoria: (args, id) => ({ id, codigo: '', nc_codigo: null, itens_divergentes: 0, tem_nc: !!args?.p_nc, [MARCA_OFFLINE]: true }),
  },
  alm_receb_registrar_nc: {
    rotulo: 'Recebimento — não conformidade',
    criaRegistro: true,
    respostaProvisoria: (_args, id) => ({ id, codigo: '', [MARCA_OFFLINE]: true }),
  },
  alm_receb_editar_carga: { rotulo: 'Recebimento — edição da ficha cega', respostaProvisoria: () => ({ [MARCA_OFFLINE]: true }) },
  alm_receb_carga_nao_chegou: { rotulo: 'Recebimento — entrega da portaria não chegou', respostaProvisoria: () => ({ [MARCA_OFFLINE]: true }) },
  alm_receb_carga_nao_se_aplica: { rotulo: 'Recebimento — entrega da portaria não se aplica', respostaProvisoria: () => ({ [MARCA_OFFLINE]: true }) },
  alm_receb_editar_conferencia: { rotulo: 'Recebimento — edição da conferência', respostaProvisoria: () => ({ [MARCA_OFFLINE]: true }) },
  alm_receb_editar_nc: { rotulo: 'Recebimento — edição da NC', respostaProvisoria: () => ({ [MARCA_OFFLINE]: true }) },
  // Almoxarifado confirma a devolutiva de Suprimentos na doca. A RPC ignora o
  // que já foi concluído, então o reenvio da fila não duplica.
  sup_receb_pend_executar: {
    rotulo: 'Recebimento — execução da devolutiva',
    resumo: args => `${(args?.p_ids || []).length} pendência(s)`,
    respostaProvisoria: args => ({ concluidas: (args?.p_ids || []).length, [MARCA_OFFLINE]: true }),
  },

  // Ava. Fornecedor: avaliador indicado responde o FRM. Idempotente (pedido já
  // respondido devolve o FRM gravado), então o reenvio da fila não duplica.
  sup_aval_responder_indicacao: {
    rotulo: 'Avaliação de fornecedor (pedido de avaliação)',
    respostaProvisoria: () => ({ frm_id: null, codigo: null, [MARCA_OFFLINE]: true }),
  },

  alm_req_balcao_salvar: {
    rotulo: 'Requisição no balcão',
    resumo: args => campos('colaborador_nome', 'aplicacao', 'aplicacao_pep')(args?.p_req || {}),
    criaRegistro: true,
    respostaProvisoria: (args, id) => ({ ...(args?.p_req || {}), id: args?.p_id || id, codigo: '', [MARCA_OFFLINE]: true }),
  },

  alm_inv_criar: {
    rotulo: 'Inventário cíclico',
    resumo: args => campos('data', 'criterio')(args?.p_inv || {}),
    criaRegistro: true,
    respostaProvisoria: (args, id) => ({ ...(args?.p_inv || {}), id, codigo: '', [MARCA_OFFLINE]: true }),
  },
  alm_inv_adicionar_itens: { rotulo: 'Inventário cíclico — itens', respostaProvisoria: args => (args?.p_itens || []).length },
  alm_inv_registrar_contagem: {
    rotulo: 'Inventário cíclico — contagem',
    resumo: args => (args?.p_quantidade !== undefined ? `quantidade ${args.p_quantidade}` : ''),
    // A comparação com a ZL0024 é do servidor: offline não dá para dizer se confere.
    respostaProvisoria: () => ({ numero: 0, divergente: false, status: 'pendente', pode_recontar: false, saldo_sistema: null, diferenca: null, [MARCA_OFFLINE]: true }),
  },
  alm_inv_encerrar_item: {
    rotulo: 'Inventário cíclico — encerrar item',
    respostaProvisoria: () => ({ status: 'divergente', saldo_sistema: null, diferenca: null, alerta: '', [MARCA_OFFLINE]: true }),
  },
  // Inventário auditado (o fluxo atual). A contagem, que é o trabalho no
  // pátio, sobe pela fila. Criar e acrescentar itens: na tela do Inventário a
  // reserva exclusiva (alm_inv_definir_reserva) é online e já barra sem rede;
  // o atalho "Contar" do Cadastro de Itens não usa reserva e, sem rede, põe o
  // item na fila do inventário avulso — a contagem abre depois de sincronizar.
  // Se outra pessoa pegou o item antes, o servidor recusa e aparece na fila.
  alm_inv_criar_auditado: {
    rotulo: 'Inventário cíclico',
    resumo: args => campos('data', 'criterio')(args?.p_inv || {}),
    criaRegistro: true,
    respostaProvisoria: (args, id) => ({ ...(args?.p_inv || {}), id, codigo: '', [MARCA_OFFLINE]: true }),
  },
  alm_inv_adicionar_reservados: { rotulo: 'Inventário cíclico — itens', respostaProvisoria: args => (args?.p_itens || []).length },
  alm_inv_registrar_contagem_auditada: {
    rotulo: 'Inventário cíclico — contagem',
    resumo: args => (args?.p_quantidade !== undefined ? `quantidade ${args.p_quantidade}` : ''),
    // A comparação com a ZL0024 é do servidor: offline não dá para dizer se confere.
    respostaProvisoria: () => ({ numero: 0, divergente: false, status: 'pendente', pode_recontar: false, saldo_sistema: null, diferenca: null, [MARCA_OFFLINE]: true }),
  },
  alm_inv_encerrar_auditado: {
    rotulo: 'Inventário cíclico — encerrar item',
    respostaProvisoria: () => ({ status: 'divergente', saldo_sistema: null, diferenca: null, alerta: '', [MARCA_OFFLINE]: true }),
  },

  ssma_ficha_epi_criar: {
    rotulo: 'Ficha de EPI',
    resumo: args => campos('codigo', 'nome', 'registro')(args?.p_ficha || {}),
    criaRegistro: true,
    respostaProvisoria: (_args, id) => id,
    codigo: {
      coluna: 'codigo',
      regenerar: async args => {
        const { proximoCodigoFicha } = await import('../ssmaFichaEpiApi');
        return { ...args, p_ficha: { ...args.p_ficha, codigo: await proximoCodigoFicha(args.p_ficha.data_entrega) } };
      },
    },
  },
  // Produção — apontamento por tramo. O loteId vem do aparelho e torna o
  // reenvio idempotente; o código APT sai do banco no envio.
  prod_apt_registrar_tramos: {
    rotulo: 'Apontamento de tramo',
    resumo: args => `${(args?.p?.tramoIds || []).length} tramo(s) · ${args?.p?.dataOperacional || ''}`,
    respostaProvisoria: args => ({ id: args?.p?.loteId, codigos: [], [MARCA_OFFLINE]: true }),
  },
  prod_apt_corrigir_evento_tramo: {
    rotulo: 'Apontamento de tramo — correção',
    resumo: args => String(args?.p?.motivo || ''),
    respostaProvisoria: () => ({ id: null, codigo: null, [MARCA_OFFLINE]: true }),
  },
  // Manda o marco a desfazer por tramo: reenviar não volta duas etapas.
  prod_apt_voltar_etapa_tramos: {
    rotulo: 'Apontamento de tramo — voltar etapa',
    resumo: args => `${(args?.p?.tramos || []).length} tramo(s) · ${args?.p?.motivo || ''}`,
    respostaProvisoria: args => ({ desfeitos: (args?.p?.tramos || []).length, pulados: 0, [MARCA_OFFLINE]: true }),
  },

  plan_kaizen_validar: { rotulo: 'Aqui TEN Melhoria! — validação do responsável', respostaProvisoria: () => null },

  // Segurança — ISP, Ronda e Observação. O id vem do aparelho e o banco compara
  // o hash do envio: o reenvio da fila não duplica. Os códigos ISP/RST/OC saem
  // do índice que o banco reserva no envio. Excluir/restaurar ficam fora (escritório).
  ssma_isp_registrar: {
    rotulo: 'Inspeção de SST (ISP)',
    resumo: args => campos('area', 'inspetor')(args?.p_dados || {}),
    respostaProvisoria: args => args?.p_id ?? null,
  },
  ssma_ronda_registrar: {
    rotulo: 'Ronda de Segurança do Trabalho',
    resumo: args => campos('frentes', 'gerente')(args?.p_dados || {}),
    respostaProvisoria: () => null,
  },
  ssma_oc_registrar: {
    rotulo: 'Observação Comportamental',
    resumo: args => campos('local', 'nome')(args?.p_dados || {}),
    respostaProvisoria: () => null,
  },

  ssma_ficha_epi_registrar_devolucao: { rotulo: 'Ficha de EPI — devolução', respostaProvisoria: () => null },
  ssma_ficha_epi_assinar: { rotulo: 'Ficha de EPI — assinatura', respostaProvisoria: () => null },
};

// ---------------------------------------------------------------------
// Buckets (fotos e anexos)
// ---------------------------------------------------------------------

const BUCKETS: Record<string, ConfigBucket> = {
  'expedicao-fotos': { rotulo: 'Registro de expedição — foto' },
  'ssma-desvios': { rotulo: 'RID — foto' },
  'ssma-isp': { rotulo: 'Inspeção de SST (ISP) — foto' },
  'plan-kaizen': { rotulo: 'Aqui TEN Melhoria! — foto' },
  'qua-rnc-evidencias': { rotulo: 'RNC — anexo' },
  'alm-recebimento': { rotulo: 'Recebimento — foto' },
  'port-alcoolemia': { rotulo: 'Teste de alcoolemia — foto' },
  'port-ocorrencias': { rotulo: 'Relatório de ocorrências — foto' },
  // Cadastro de Itens: foto principal e adicionais (ver almoxCatalogoApi.ts).
  'request-attachments': { rotulo: 'Cadastro de Itens — foto', pastas: ['almox-catalogo/'] },
};

/** RPCs que só leem (POST por protocolo): a resposta fica guardada como as leituras comuns. */
const RPCS_LEITURA = new Set([
  'alm_receb_po_linhas',
  // Inventário e Cadastro de Itens chamam ao abrir; sem a cópia, a tela não abria sem rede.
  'alm_inv_contexto_auditoria',
  'alm_codigos_epi_book',
  'alm_baixas_pendentes_por_material',
  'alm_ultimo_movimento_por_material',
]);

export function rpcDeLeitura(nome: string): boolean {
  return RPCS_LEITURA.has(nome);
}

export function configTabela(tabela: string): ConfigTabela | undefined {
  return TABELAS[tabela];
}

export function configRpc(nome: string): ConfigRpc | undefined {
  return RPCS[nome];
}

/**
 * Config do bucket para estes arquivos — `undefined` quando o bucket não é de
 * formulário ou algum arquivo está fora das pastas liberadas (vai direto ao
 * servidor). Sem arquivos informados, só confere o bucket.
 */
export function configBucket(bucket: string, arquivos?: string[]): ConfigBucket | undefined {
  const cfg = BUCKETS[bucket];
  if (!cfg || !cfg.pastas || !arquivos) return cfg;
  const limpos = arquivos.map(a => a.replace(/^\/+/, ''));
  if (!limpos.length) return undefined;
  return limpos.every(a => cfg.pastas!.some(p => a.startsWith(p))) ? cfg : undefined;
}

/** Resposta provisória de uma RPC na fila (marcada com `__offline`)? */
export function ehRespostaOffline(valor: unknown): boolean {
  return !!valor && typeof valor === 'object' && (valor as Record<string, unknown>)[MARCA_OFFLINE] === true;
}
